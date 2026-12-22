import { describe, it, expect } from 'vitest';
import { TransferEngine } from '../client/src/lib/transfer.js';
import { encodeControl } from '../client/src/lib/protocol.js';

function makeBytes(length, seed = 1) {
  const out = new Uint8Array(length);
  let x = seed;
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = x & 0xff;
  }
  return out;
}

function makeFile(name, bytes, type = 'application/octet-stream') {
  return {
    name,
    type,
    size: bytes.length,
    slice(start, end) {
      const part = bytes.slice(start, end);
      return {
        async arrayBuffer() {
          return part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength);
        }
      };
    }
  };
}

function joinBytes(chunks) {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function createSinkFactory(registry) {
  return async (meta) => {
    const chunks = [];
    let closed = false;
    let aborted = false;
    const sink = {
      meta,
      kind: 'memory',
      async write(chunk) {
        if (closed || aborted) throw new Error('closed');
        chunks.push(new Uint8Array(chunk));
      },
      async close() {
        closed = true;
      },
      async abort() {
        aborted = true;
        chunks.length = 0;
      },
      async getResult() {
        return { url: `memory://${meta.name}`, persisted: 'blob' };
      },
      getBytes() {
        return joinBytes(chunks);
      },
      isAborted: () => aborted
    };
    registry.set(meta.fileId, sink);
    return sink;
  };
}

function createChannelPair() {
  const state = {
    open: true,
    a: null,
    b: null,
    dropAfterBinaryFromA: null,
    binarySentByA: 0
  };
  const deliver = (target, data) => {
    queueMicrotask(() => {
      if (state.open && target) target.handleIncoming(data);
    });
  };
  const ioA = {
    send(data) {
      if (!state.open) throw new Error('channel closed');
      if (typeof data !== 'string') {
        state.binarySentByA += 1;
        if (
          state.dropAfterBinaryFromA != null &&
          state.binarySentByA >= state.dropAfterBinaryFromA
        ) {
          state.dropAfterBinaryFromA = null;
          drop();
          throw new Error('simulated drop');
        }
      }
      deliver(state.b, data);
    },
    bufferedAmount: () => 0
  };
  const ioB = {
    send(data) {
      if (!state.open) throw new Error('channel closed');
      deliver(state.a, data);
    },
    bufferedAmount: () => 0
  };
  function drop() {
    if (!state.open) return;
    state.open = false;
    queueMicrotask(() => {
      state.a?.onChannelClosed();
      state.b?.onChannelClosed();
    });
  }
  function reconnect() {
    state.open = true;
    state.a?.onChannelReady();
    state.b?.onChannelReady();
  }
  return { state, ioA, ioB, drop, reconnect };
}

function makeSide(name, io, registry, events) {
  const engine = new TransferEngine({
    io,
    createSink: createSinkFactory(registry),
    onEvent: (evt) => {
      events.push({ side: name, ...evt });
      if (evt.type === 'state') {
        events.latest[name] = evt.snapshot;
      }
      if (events.onEvent) events.onEvent(name, evt);
    },
    options: { progressIntervalMs: 0, resumeTimeoutMs: 800, ackTimeoutMs: 2000 }
  });
  events.latest[name] = engine.getSnapshot();
  return engine;
}

function waitFor(predicate, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) return resolve();
      if (Date.now() - started > timeout) return reject(new Error('waitFor timeout'));
      setTimeout(tick, 5);
    };
    tick();
  });
}

function setup() {
  const channel = createChannelPair();
  const registryA = new Map();
  const registryB = new Map();
  const events = [];
  events.latest = {};
  const a = makeSide('a', channel.ioA, registryA, events);
  const b = makeSide('b', channel.ioB, registryB, events);
  channel.state.a = a;
  channel.state.b = b;
  a.onChannelReady();
  b.onChannelReady();
  return { channel, a, b, registryA, registryB, events };
}

describe('TransferEngine', () => {
  it('sends a single file and receives exact bytes', async () => {
    const { a, b, registryB } = setup();
    const bytes = makeBytes(10000, 7);
    expect(a.sendFiles([makeFile('hello.bin', bytes)]).ok).toBe(true);
    await waitFor(() => b.getState() === 'completed');
    const received = b.getSnapshot().incoming;
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ name: 'hello.bin', size: 10000, status: 'done' });
    const sink = [...registryB.values()][0];
    expect(Buffer.from(sink.getBytes()).equals(Buffer.from(bytes))).toBe(true);
  });

  it('sends multiple files queued, including empty files, in order', async () => {
    const { a, b, registryB } = setup();
    const f1 = makeBytes(5000, 1);
    const f2 = new Uint8Array(0);
    const f3 = makeBytes(200000, 3);
    expect(
      a.sendFiles([makeFile('a.bin', f1), makeFile('empty.txt', f2), makeFile('c.bin', f3)]).ok
    ).toBe(true);
    await waitFor(() => b.getState() === 'completed');
    const incoming = b.getSnapshot().incoming;
    expect(incoming.map((f) => f.name)).toEqual(['a.bin', 'empty.txt', 'c.bin']);
    expect(incoming.every((f) => f.status === 'done')).toBe(true);
    const sinks = [...registryB.values()];
    expect(Buffer.from(sinks[0].getBytes()).equals(Buffer.from(f1))).toBe(true);
    expect(sinks[1].getBytes().length).toBe(0);
    expect(Buffer.from(sinks[2].getBytes()).equals(Buffer.from(f3))).toBe(true);
    await waitFor(() => a.getState() === 'completed');
    expect(a.getSnapshot().outProgress).toBe(100);
  });

  it('allows simultaneous bidirectional transfers', async () => {
    const { a, b, registryA, registryB } = setup();
    const fromA = makeBytes(150000, 11);
    const fromB = makeBytes(130000, 13);
    expect(a.sendFiles([makeFile('from-a.bin', fromA)]).ok).toBe(true);
    expect(b.sendFiles([makeFile('from-b.bin', fromB)]).ok).toBe(true);
    await waitFor(() => a.getState() === 'completed' && b.getState() === 'completed');
    expect(
      Buffer.from([...registryB.values()][0].getBytes()).equals(Buffer.from(fromA))
    ).toBe(true);
    expect(
      Buffer.from([...registryA.values()][0].getBytes()).equals(Buffer.from(fromB))
    ).toBe(true);
  });

  it('resumes after a mid-transfer channel drop without corruption', async () => {
    const { a, b, channel, registryB } = setup();
    const bytes = makeBytes(700000, 21); // ~11 chunks of 64 KiB
    // Drop after 3 binary chunks have been sent from A.
    channel.state.dropAfterBinaryFromA = 3;
    expect(a.sendFiles([makeFile('resume.bin', bytes)]).ok).toBe(true);

    await waitFor(() => channel.state.open === false);
    // While closed, the sender must not mark the transfer complete.
    await new Promise((r) => setTimeout(r, 30));
    expect(b.getState()).toBe('transferring');
    expect(a.getState()).toBe('transferring');

    channel.reconnect();
    await waitFor(() => b.getState() === 'completed', 5000);
    await waitFor(() => a.getState() === 'completed', 5000);

    const sink = [...registryB.values()][0];
    expect(sink.getBytes().length).toBe(bytes.length);
    expect(Buffer.from(sink.getBytes()).equals(Buffer.from(bytes))).toBe(true);
  });

  it('resumes a multi-file batch after drop between files (lost ack path)', async () => {
    const { a, b, channel, registryB } = setup();
    const f1 = makeBytes(1000, 5);
    const f2 = makeBytes(200000, 6);
    channel.state.dropAfterBinaryFromA = 1; // drop right after first file's only chunk
    expect(a.sendFiles([makeFile('one.bin', f1), makeFile('two.bin', f2)]).ok).toBe(true);
    await waitFor(() => channel.state.open === false);
    channel.reconnect();
    await waitFor(() => b.getState() === 'completed' && a.getState() === 'completed', 5000);
    const sinks = [...registryB.values()];
    expect(sinks).toHaveLength(2);
    expect(Buffer.from(sinks[0].getBytes()).equals(Buffer.from(f1))).toBe(true);
    expect(Buffer.from(sinks[1].getBytes()).equals(Buffer.from(f2))).toBe(true);
  });

  it('cancels a transfer locally and tells the peer', async () => {
    const { a, b, channel } = setup();
    const bytes = makeBytes(400000, 31);
    channel.state.dropAfterBinaryFromA = null;
    // Slow it down: after starting, cancel almost immediately.
    a.sendFiles([makeFile('big.bin', bytes)]);
    b.cancel();
    await waitFor(
      () => a.getState() === 'cancelled' || b.getState() === 'cancelled',
      2000
    );
    expect(b.getState()).toBe('cancelled');
    await waitFor(() => a.getState() === 'cancelled', 2000);
  });

  it('rejects an invalid manifest and surfaces an error', async () => {
    const { b, events } = setup();
    await b.handleIncoming(
      encodeControl({
        kind: 'transfer-start',
        transferId: 't1',
        files: [{ fileId: 'x', name: 'evil', size: 10 * 1024 * 1024 * 1024 }]
      })
    );
    expect(b.getState()).toBe('error');
    expect(b.getSnapshot().error).toMatch(/manifest/i);
    expect(events.some((e) => e.type === 'error')).toBe(true);
  });

  it('rejects binary data that exceeds the declared file size', async () => {
    const { b } = setup();
    await b.handleIncoming(
      encodeControl({ kind: 'transfer-start', transferId: 't1', files: [{ fileId: 'f1', name: 'x', size: 5, type: 'text/plain' }] })
    );
    await b.handleIncoming(
      encodeControl({ kind: 'file-start', transferId: 't1', fileId: 'f1', name: 'x', size: 5, type: 'text/plain' })
    );
    await b.handleIncoming(new Uint8Array(6).buffer);
    expect(b.getState()).toBe('error');
    expect(b.getSnapshot().error).toMatch(/exceeds/i);
  });

  it('delivers text messages and pair control events', async () => {
    const { a, b, events } = setup();
    expect(a.sendText('hello from a').ok).toBe(true);
    await waitFor(() => events.some((e) => e.type === 'text' && e.side === 'b'));
    const evt = events.find((e) => e.type === 'text' && e.side === 'b');
    expect(evt.text).toBe('hello from a');
    expect(evt.direction).toBe('in');

    expect(a.requestPair('secret-abcdefghijklmnopqrstuvwxyz012345', 'Windows PC')).toBe(true);
    await waitFor(() => events.some((e) => e.type === 'pair-offer' && e.side === 'b'));
    expect(b.acceptPair('Android phone')).toBe(true);
    await waitFor(() => events.some((e) => e.type === 'pair-accepted' && e.side === 'a'));
    const offer = events.find((e) => e.type === 'pair-offer' && e.side === 'b');
    expect(offer).toMatchObject({ secret: 'secret-abcdefghijklmnopqrstuvwxyz012345', label: 'Windows PC' });
  });

  it('rejects sending while a batch is already active', async () => {
    const { a } = setup();
    expect(a.sendFiles([makeFile('one.bin', makeBytes(1000))]).ok).toBe(true);
    const second = a.sendFiles([makeFile('two.bin', makeBytes(1000))]);
    expect(second.ok).toBe(false);
  });
});
