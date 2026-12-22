import {
  ACK_INTERVAL,
  CHUNK_SIZE,
  MAX_FILES,
  MAX_FILE_SIZE,
  MAX_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_TYPE_LENGTH,
  encodeControl,
  parseControl,
  sanitizeFileName,
  validateManifest
} from './protocol.js';

const DEFAULTS = {
  bufferHigh: 8 * 1024 * 1024,
  bufferPollMs: 25,
  progressIntervalMs: 80,
  ackTimeoutMs: 60000,
  resumeTimeoutMs: 15000
};

function defaultNewId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/**
 * Framework-independent transfer engine for a single WebRTC DataChannel.
 *
 * Both directions are independent: a peer can send a batch while receiving one.
 * Control frames are JSON strings; file payloads are raw binary chunks (64 KiB).
 *
 * Wire protocol v1:
 *   resume-state  -> sent on every (re)opened channel: what I have received so far
 *   transfer-start -> { transferId, files: manifest }
 *   file-start     -> { transferId, fileId, name, size, type }
 *   binary chunks  -> raw bytes
 *   ack            -> { transferId, fileId, bytes } (periodic + on completion)
 *   file-complete  -> { transferId, fileId }
 *   cancel / error / text / pair-offer / pair-accepted
 *
 * io interface (provided by the WebRTC hook or a test double):
 *   send(data: string | ArrayBuffer)   throws when the channel is closed
 *   bufferedAmount(): number
 *
 * createSink(meta) -> Promise<Sink> (see sink.js)
 */
export class TransferEngine {
  constructor({ io, createSink, onEvent = () => {}, newId = defaultNewId, now = () => Date.now(), options = {} } = {}) {
    this.io = io;
    this.createSink = createSink;
    this.onEvent = onEvent;
    this.newId = newId;
    this.now = now;
    this.opts = { ...DEFAULTS, ...options };

    this.channelReady = false;
    this.epoch = 0;
    this.seenEpoch = -1;
    this.resumeState = null;
    this.readyWaiters = [];
    this.resumeWaiters = [];
    this.ackWaiter = null;
    this.lastAck = null;

    this.outgoing = [];
    this.lastSent = [];
    this.lastBatchFiles = null;
    this.batchActive = false;
    this.sending = false;
    this.manifestSent = false;

    this.incoming = null;
    this.incomingManifest = null;
    this.lastCompleted = null;

    this.inbox = Promise.resolve();
    this.cancelled = false;
    this.failed = false;
    this.error = null;
    this.lastOutcome = null;

    this.bytesOut = 0;
    this.bytesIn = 0;
    this.speed = { t: now(), out: 0, in: 0, outSpeed: 0, inSpeed: 0 };
    this.lastEmitAt = 0;
  }

  /* ------------------------------ public API ------------------------------ */

  get receivingActive() {
    if (this.incoming) return true;
    if (this.incomingManifest && this.incomingManifest.completed < this.incomingManifest.files.length) {
      return true;
    }
    return false;
  }

  hasActiveWork() {
    return this.outgoing.length > 0 || this.receivingActive;
  }

  getState() {
    if (this.cancelled) return 'cancelled';
    if (this.failed) return 'error';
    if (this.outgoing.length > 0 || this.receivingActive) return 'transferring';
    if (this.lastOutcome === 'completed') return 'completed';
    return 'idle';
  }

  getSnapshot() {
    const activeOut = this.outgoing.map((it) => ({
      fileId: it.fileId,
      name: it.name,
      size: it.size,
      type: it.type,
      status: it.status,
      bytes: it.offset
    }));
    const outgoing = activeOut.length ? activeOut : this.lastSent;

    const incoming = [];
    if (this.incomingManifest) {
      for (const f of this.incomingManifest.files) {
        const done = this.incomingManifest.doneIds.has(f.fileId);
        const cur = this.incoming && this.incoming.fileId === f.fileId ? this.incoming : null;
        incoming.push({
          fileId: f.fileId,
          name: f.name,
          size: f.size,
          type: f.type,
          status: done ? 'done' : cur ? 'sending' : 'pending',
          bytes: done ? f.size : cur ? Math.min(cur.received, f.size) : 0
        });
      }
    }

    const totalOut = outgoing.reduce((s, f) => s + f.size, 0);
    const sentOut = outgoing.reduce((s, f) => s + Math.min(f.bytes, f.size), 0);
    const totalIn = incoming.reduce((s, f) => s + f.size, 0);
    const receivedIn = incoming.reduce((s, f) => s + f.bytes, 0);

    return {
      state: this.getState(),
      error: this.error,
      outgoing,
      incoming,
      outProgress: totalOut > 0 ? Math.min(100, Math.round((sentOut / totalOut) * 100)) : 0,
      inProgress: totalIn > 0 ? Math.min(100, Math.round((receivedIn / totalIn) * 100)) : 0,
      outBytes: sentOut,
      outTotal: totalOut,
      inBytes: receivedIn,
      inTotal: totalIn,
      outSpeed: this.speed.outSpeed || 0,
      inSpeed: this.speed.inSpeed || 0,
      active: this.hasActiveWork()
    };
  }

  sendFiles(files) {
    const list = Array.from(files || []);
    if (!list.length) return { ok: false, error: 'No files selected' };
    if (this.outgoing.length > 0 || this.sending) {
      return { ok: false, error: 'A transfer is already in progress' };
    }
    if (list.length > MAX_FILES) return { ok: false, error: `Too many files (maximum ${MAX_FILES})` };
    for (const f of list) {
      if (!f || typeof f.size !== 'number' || f.size > MAX_FILE_SIZE) {
        return { ok: false, error: `"${(f && f.name) || 'File'}" exceeds the 2 GB limit` };
      }
    }

    this.cancelled = false;
    this.failed = false;
    this.error = null;
    this.lastOutcome = null;
    this.lastAck = null;
    this.lastSent = [];

    const transferId = this.newId();
    this.outgoing = list.map((f) => ({
      transferId,
      fileId: this.newId(),
      file: f,
      name: sanitizeFileName(f.name),
      size: f.size,
      type: f.type || 'application/octet-stream',
      offset: 0,
      status: 'queued',
      fileStarted: false
    }));
    this.lastBatchFiles = this.outgoing.map((it) => ({
      name: it.name,
      size: it.size,
      type: it.type
    }));
    this.manifestSent = false;
    this.batchActive = true;

    this._emit(true);
    if (this.channelReady) this._kick();
    return { ok: true };
  }

  sendText(text) {
    if (typeof text !== 'string' || text.length === 0) return { ok: false, error: 'Text is empty' };
    if (text.length > MAX_TEXT_LENGTH) return { ok: false, error: 'Text is too long' };
    if (!this.channelReady) return { ok: false, error: 'Not connected' };
    const id = this.newId();
    if (!this._sendControl({ kind: 'text', id, text })) {
      return { ok: false, error: 'Connection lost' };
    }
    this.onEvent({ type: 'text', id, text, direction: 'out', ts: this.now() });
    return { ok: true };
  }

  requestPair(secret, label) {
    return this._sendControl({ kind: 'pair-offer', secret, label });
  }

  acceptPair(label) {
    return this._sendControl({ kind: 'pair-accepted', label });
  }

  cancel() {
    if (this.cancelled || this.failed) return;
    if (this.channelReady) {
      this._sendControl({ kind: 'cancel' });
    }
    this._stopCancelled();
  }

  /** Called by the WebRTC hook whenever a channel finishes its handshake. */
  onChannelReady() {
    if (this._dead()) return;
    this.channelReady = true;
    this.epoch += 1;
    const waiters = this.readyWaiters.splice(0);
    for (const w of waiters) w.resolve();
    // Tell the peer what we have received so far for resume.
    this._sendControl({ kind: 'resume-state', ...this._buildResumeState() });
    if (this.outgoing.length > 0) this._kick();
  }

  onChannelClosed() {
    this.channelReady = false;
    if (this.ackWaiter) {
      this.ackWaiter.resolve(false);
    }
    this._emit(true);
  }

  handleIncoming(data) {
    this.inbox = this.inbox
      .then(() => this._processIncoming(data))
      .catch((err) => {
        this._fail(err && err.message ? err.message : 'Protocol error', true);
      });
    return this.inbox;
  }

  /* ------------------------------ internals ------------------------------ */

  _dead() {
    return this.cancelled || this.failed;
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  _sendRaw(data) {
    this.io.send(data);
  }

  _sendControl(msg) {
    try {
      this._sendRaw(encodeControl(msg));
      return true;
    } catch {
      return false;
    }
  }

  _waitReady() {
    if (this.channelReady) return Promise.resolve();
    if (this._dead()) return Promise.reject(new Error(this.error || 'Transfer cancelled'));
    return new Promise((resolve, reject) => {
      this.readyWaiters.push({ resolve, reject });
    });
  }

  _buildResumeState() {
    if (this.incoming) {
      return {
        transferId: this.incoming.transferId,
        fileId: this.incoming.fileId,
        bytesReceived: this.incoming.received,
        completed: false
      };
    }
    if (this.lastCompleted) {
      return {
        transferId: this.lastCompleted.transferId,
        fileId: this.lastCompleted.fileId,
        bytesReceived: this.lastCompleted.size,
        completed: true
      };
    }
    return { transferId: null, fileId: null, bytesReceived: 0, completed: false };
  }

  _waitFreshResume() {
    if (this.seenEpoch >= this.epoch) return Promise.resolve();
    if (this._dead()) return Promise.reject(new Error(this.error || 'Transfer cancelled'));
    const target = this.epoch;
    return new Promise((resolve, reject) => {
      const entry = { epoch: target, resolve: null, reject: null, timer: null };
      entry.resolve = () => {
        clearTimeout(entry.timer);
        resolve();
      };
      entry.reject = (err) => {
        clearTimeout(entry.timer);
        reject(err);
      };
      entry.timer = setTimeout(() => {
        this.resumeWaiters = this.resumeWaiters.filter((w) => w !== entry);
        if (this.seenEpoch >= target) {
          resolve();
          return;
        }
        const err = new Error('Connection handshake timed out');
        this._fail(err.message);
        reject(err);
      }, this.opts.resumeTimeoutMs);
      this.resumeWaiters.push(entry);
    });
  }

  _applyResumeState(item) {
    const rs = this.resumeState;
    const matches = rs && rs.transferId === item.transferId && rs.fileId === item.fileId;
    if (matches && rs.completed) {
      item.offset = item.size;
      item.fileStarted = true;
      item.status = 'done';
      return;
    }
    if (matches && rs.bytesReceived >= 0 && rs.bytesReceived <= item.size) {
      item.offset = rs.bytesReceived;
      item.fileStarted = rs.bytesReceived > 0;
      item.status = 'sending';
      return;
    }
    // The receiver has no matching progress: restart from byte 0.
    item.offset = 0;
    item.fileStarted = false;
    item.status = 'queued';
  }

  async _syncResume(item) {
    await this._waitFreshResume();
    if (this._dead()) return;
    this._applyResumeState(item);
  }

  _kick() {
    if (this.sending || this._dead()) return;
    this._pump().catch((err) => this._fail(err && err.message ? err.message : 'Transfer failed'));
  }

  _finishItem(item) {
    item.status = 'done';
    item.offset = item.size;
    this.outgoing.shift();
    this.lastSent.push({
      fileId: item.fileId,
      name: item.name,
      size: item.size,
      type: item.type,
      status: 'done',
      bytes: item.size
    });
    this._emit(true);
  }

  async _pump() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.outgoing.length > 0 && !this._dead()) {
        const item = this.outgoing[0];

        await this._waitReady();
        if (this._dead()) break;

        await this._syncResume(item);
        if (this._dead()) break;

        if (item.status === 'done') {
          this._finishItem(item);
          continue;
        }

        if (!this.manifestSent) {
          const manifest = this.outgoing.map((it) => ({
            fileId: it.fileId,
            name: it.name,
            size: it.size,
            type: it.type
          }));
          if (
            !this._sendControl({
              kind: 'transfer-start',
              transferId: item.transferId,
              files: manifest
            })
          ) {
            this.channelReady = false;
            continue;
          }
          this.manifestSent = true;
        }

        if (item.offset === 0 && !item.fileStarted) {
          if (
            !this._sendControl({
              kind: 'file-start',
              transferId: item.transferId,
              fileId: item.fileId,
              name: item.name,
              size: item.size,
              type: item.type
            })
          ) {
            this.channelReady = false;
            continue;
          }
          item.fileStarted = true;
        }

        item.status = 'sending';
        this.lastOutcome = null;
        this._emit(true);

        let dropped = false;
        while (item.offset < item.size && !this._dead()) {
          if (!this.channelReady) {
            dropped = true;
            break;
          }
          if (this.io.bufferedAmount() > this.opts.bufferHigh) {
            await this._sleep(this.opts.bufferPollMs);
            continue;
          }
          const end = Math.min(item.offset + CHUNK_SIZE, item.size);
          const buf = await item.file.slice(item.offset, end).arrayBuffer();
          if (!this.channelReady) {
            dropped = true;
            break;
          }
          if (this._dead()) break;
          let sent = true;
          try {
            this._sendRaw(buf);
          } catch {
            sent = false;
          }
          if (!sent) {
            dropped = true;
            break;
          }
          item.offset = end;
          this.bytesOut += buf.byteLength;
          this._emit(false);
        }
        if (this._dead()) break;
        if (dropped) continue;

        item.status = 'awaiting-ack';
        this._emit(true);
        if (
          !this._sendControl({
            kind: 'file-complete',
            transferId: item.transferId,
            fileId: item.fileId
          })
        ) {
          continue;
        }

        const acked = await this._waitForAck(item);
        if (this._dead()) break;
        if (!acked) continue; // channel dropped while waiting; resync on reopen

        this._finishItem(item);
      }

      if (!this._dead() && this.outgoing.length === 0 && this.batchActive) {
        this.batchActive = false;
        this.lastOutcome = 'completed';
        const files = this.lastBatchFiles || [];
        this.lastBatchFiles = null;
        this._emit(true);
        this.onEvent({ type: 'completed', direction: 'out', files });
      }
    } finally {
      this.sending = false;
    }
  }

  _waitForAck(item) {
    if (
      this.lastAck &&
      this.lastAck.fileId === item.fileId &&
      this.lastAck.bytes >= item.size
    ) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const entry = {
        fileId: item.fileId,
        size: item.size,
        resolve: (value) => {
          if (this.ackWaiter === entry) this.ackWaiter = null;
          clearTimeout(entry.timer);
          resolve(value);
        },
        timer: null
      };
      entry.timer = setTimeout(() => {
        entry.resolve(false);
        this._fail('Timed out waiting for the receiver to confirm the file');
      }, this.opts.ackTimeoutMs);
      this.ackWaiter = entry;
    });
  }

  async _processIncoming(data) {
    if (this._dead()) return;
    if (typeof data === 'string') {
      const msg = parseControl(data);
      if (!msg) throw new Error('Invalid control message');
      await this._handleControl(msg);
      return;
    }
    let chunk = null;
    if (data instanceof ArrayBuffer) {
      chunk = new Uint8Array(data);
    } else if (ArrayBuffer.isView(data)) {
      chunk = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    if (!chunk) throw new Error('Unsupported message type');
    const inc = this.incoming;
    if (!inc) return;
    if (inc.received + chunk.byteLength > inc.size) {
      throw new Error('Received data exceeds the declared file size');
    }
    await inc.sink.write(chunk);
    inc.received += chunk.byteLength;
    this.bytesIn += chunk.byteLength;
    if (inc.received - inc.lastAck >= ACK_INTERVAL) {
      inc.lastAck = inc.received;
      this._sendControl({
        kind: 'ack',
        transferId: inc.transferId,
        fileId: inc.fileId,
        bytes: inc.received
      });
    }
    this._emit(false);
  }

  async _handleControl(msg) {
    switch (msg.kind) {
      case 'hello':
        return;

      case 'resume-state': {
        this.resumeState = {
          transferId: typeof msg.transferId === 'string' ? msg.transferId : null,
          fileId: typeof msg.fileId === 'string' ? msg.fileId : null,
          bytesReceived:
            Number.isSafeInteger(msg.bytesReceived) && msg.bytesReceived >= 0
              ? msg.bytesReceived
              : 0,
          completed: !!msg.completed
        };
        this.seenEpoch = this.epoch;
        const pending = this.resumeWaiters;
        this.resumeWaiters = [];
        for (const w of pending) {
          if (w.epoch <= this.seenEpoch) w.resolve();
          else this.resumeWaiters.push(w);
        }
        return;
      }

      case 'ack': {
        if (typeof msg.fileId !== 'string' || !Number.isSafeInteger(msg.bytes) || msg.bytes < 0) {
          return;
        }
        this.lastAck = { fileId: msg.fileId, bytes: msg.bytes };
        const w = this.ackWaiter;
        if (w && w.fileId === msg.fileId && msg.bytes >= w.size) w.resolve(true);
        return;
      }

      case 'transfer-start': {
        const files = validateManifest(msg.files);
        if (!files || typeof msg.transferId !== 'string' || !msg.transferId) {
          throw new Error('Invalid file manifest');
        }
        if (this.incomingManifest && this.incomingManifest.transferId === msg.transferId) {
          return; // duplicate start (e.g. replayed after reconnect)
        }
        if (this.incoming) await this._abortIncoming();
        this.incomingManifest = {
          transferId: msg.transferId,
          files,
          completed: 0,
          doneIds: new Set()
        };
        this.lastOutcome = null;
        this._emit(true);
        return;
      }

      case 'file-start': {
        if (typeof msg.fileId !== 'string' || !msg.fileId || msg.fileId.length > 64) {
          throw new Error('Invalid file frame');
        }
        if (
          typeof msg.size !== 'number' ||
          !Number.isSafeInteger(msg.size) ||
          msg.size < 0 ||
          msg.size > MAX_FILE_SIZE
        ) {
          throw new Error('Invalid file size');
        }
        if (typeof msg.name !== 'string' || msg.name.length === 0 || msg.name.length > MAX_NAME_LENGTH) {
          throw new Error('Invalid file name');
        }
        if (
          msg.type != null &&
          (typeof msg.type !== 'string' || msg.type.length > MAX_TYPE_LENGTH)
        ) {
          throw new Error('Invalid file type');
        }
        const name = sanitizeFileName(msg.name);
        const type = msg.type || 'application/octet-stream';

        if (this.incoming) await this._abortIncoming();

        const sink = await this.createSink({
          fileId: msg.fileId,
          name,
          size: msg.size,
          type,
          transferId: typeof msg.transferId === 'string' ? msg.transferId : null
        });
        this.incoming = {
          transferId: typeof msg.transferId === 'string' ? msg.transferId : null,
          fileId: msg.fileId,
          name,
          size: msg.size,
          type,
          sink,
          received: 0,
          lastAck: 0
        };
        if (!this.incomingManifest) {
          this.incomingManifest = {
            transferId: this.incoming.transferId,
            files: [{ fileId: msg.fileId, name, size: msg.size, type }],
            completed: 0,
            doneIds: new Set()
          };
        }
        this.lastOutcome = null;
        this._emit(true);
        return;
      }

      case 'file-complete': {
        if (!this.incoming) {
          // Duplicate completion after we already finished: re-ack idempotently.
          if (this.lastCompleted && this.lastCompleted.fileId === msg.fileId) {
            this._sendControl({
              kind: 'ack',
              transferId: this.lastCompleted.transferId,
              fileId: msg.fileId,
              bytes: this.lastCompleted.size
            });
          }
          return;
        }
        const inc = this.incoming;
        if (inc.fileId !== msg.fileId) throw new Error('Unexpected file-complete');
        if (inc.received !== inc.size) throw new Error('File ended early');
        await inc.sink.close();
        const result = await inc.sink.getResult();
        this.lastCompleted = { transferId: inc.transferId, fileId: inc.fileId, size: inc.size };
        this.incoming = null;
        this._sendControl({
          kind: 'ack',
          transferId: inc.transferId,
          fileId: inc.fileId,
          bytes: inc.size
        });
        if (this.incomingManifest && !this.incomingManifest.doneIds.has(inc.fileId)) {
          this.incomingManifest.doneIds.add(inc.fileId);
          this.incomingManifest.completed += 1;
        }
        this.onEvent({
          type: 'file-received',
          file: {
            fileId: inc.fileId,
            name: inc.name,
            size: inc.size,
            type: inc.type,
            url: (result && result.url) || null,
            persisted: (result && result.persisted) || null,
            entryName: (result && result.entryName) || null
          }
        });
        if (
          this.incomingManifest &&
          this.incomingManifest.completed >= this.incomingManifest.files.length
        ) {
          this.lastOutcome = 'completed';
          this.onEvent({
            type: 'completed',
            direction: 'in',
            files: this.incomingManifest.files.map((f) => ({
              name: f.name,
              size: f.size,
              type: f.type
            }))
          });
        }
        this._emit(true);
        return;
      }

      case 'cancel': {
        this._stopCancelled(true);
        return;
      }

      case 'error': {
        this._fail(
          typeof msg.message === 'string' && msg.message
            ? msg.message.slice(0, 200)
            : 'The other device reported an error',
          false
        );
        return;
      }

      case 'text': {
        if (typeof msg.text !== 'string' || msg.text.length === 0 || msg.text.length > MAX_TEXT_LENGTH) {
          return;
        }
        this.onEvent({
          type: 'text',
          id: typeof msg.id === 'string' ? msg.id : this.newId(),
          text: msg.text,
          direction: 'in',
          ts: this.now()
        });
        return;
      }

      case 'pair-offer': {
        if (typeof msg.secret !== 'string' || msg.secret.length < 20 || msg.secret.length > 128) return;
        const label = typeof msg.label === 'string' && msg.label ? msg.label.slice(0, 64) : 'Device';
        this.onEvent({ type: 'pair-offer', secret: msg.secret, label });
        return;
      }

      case 'pair-accepted': {
        const label = typeof msg.label === 'string' && msg.label ? msg.label.slice(0, 64) : 'Device';
        this.onEvent({ type: 'pair-accepted', label });
        return;
      }

      default:
        // Unknown control kinds are ignored for forward compatibility.
        return;
    }
  }

  async _abortIncoming() {
    const inc = this.incoming;
    this.incoming = null;
    if (inc && inc.sink && typeof inc.sink.abort === 'function') {
      try {
        await inc.sink.abort();
      } catch {
        // ignore
      }
    }
  }

  _unblockWaiters(error) {
    const err = error instanceof Error ? error : new Error(error || 'Transfer stopped');
    const ready = this.readyWaiters.splice(0);
    for (const w of ready) w.reject(err);
    const resume = this.resumeWaiters.splice(0);
    for (const w of resume) w.reject(err);
    if (this.ackWaiter) this.ackWaiter.resolve(false);
  }

  _stopCancelled(remote = false) {
    if (this.cancelled) return;
    this.cancelled = true;
    this.batchActive = false;
    this.outgoing = [];
    this._abortIncoming();
    this._unblockWaiters(new Error('Transfer cancelled'));
    this._emit(true);
    this.onEvent({ type: 'cancelled', direction: remote ? 'remote' : 'local' });
  }

  _fail(message, notifyPeer = true) {
    if (this._dead()) return;
    this.failed = true;
    this.error = message;
    this.batchActive = false;
    this.outgoing = [];
    if (notifyPeer && this.channelReady) {
      this._sendControl({ kind: 'error', message: String(message || 'Transfer failed').slice(0, 200) });
    }
    this._abortIncoming();
    this._unblockWaiters(new Error(message));
    this._emit(true);
    this.onEvent({ type: 'error', message });
  }

  _sampleSpeed(t) {
    const dt = (t - this.speed.t) / 1000;
    if (dt >= 0.5) {
      this.speed = {
        t,
        out: this.bytesOut,
        in: this.bytesIn,
        outSpeed: (this.bytesOut - this.speed.out) / dt / (1024 * 1024),
        inSpeed: (this.bytesIn - this.speed.in) / dt / (1024 * 1024)
      };
    } else if (this.speed.t === 0) {
      this.speed.t = t;
    }
  }

  _emit(force = false) {
    const t = this.now();
    if (!force && t - this.lastEmitAt < this.opts.progressIntervalMs) return;
    this.lastEmitAt = t;
    this._sampleSpeed(t);
    this.onEvent({ type: 'state', snapshot: this.getSnapshot() });
  }
}
