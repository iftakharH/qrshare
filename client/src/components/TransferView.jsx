import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Zap,
  ShieldCheck,
  Send,
  Copy,
  Check,
  Download,
  RefreshCw,
  Smartphone,
  AlertCircle,
  MessageSquare,
  File as FileIcon,
  Link2
} from 'lucide-react';

import { FileDropzone } from './FileDropzone.jsx';
import { formatBytes, formatDuration, formatSpeed } from '../lib/format.js';

function StatusBadge({ peerStatus, transferState }) {
  if (transferState === 'cancelled') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-paper border border-ink/20 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-soft">
        <XCircle className="w-3 h-3" /> Cancelled
      </span>
    );
  }
  if (peerStatus === 'connected') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-moss/10 border border-moss font-mono text-[10px] uppercase tracking-[0.14em] text-moss">
        <span className="dot-live text-moss" /> Connected
      </span>
    );
  }
  if (peerStatus === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sun/40 border border-ink/30 font-mono text-[10px] uppercase tracking-[0.14em] text-ink">
        <Loader2 className="w-3 h-3 animate-spin" /> Connecting…
      </span>
    );
  }
  if (peerStatus === 'disconnected') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-accent/10 border border-accent font-mono text-[10px] uppercase tracking-[0.14em] text-accent-deep">
        <XCircle className="w-3 h-3" /> Disconnected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-paper border border-ink/20 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-soft">
      <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
      Waiting for the other device…
    </span>
  );
}

function FileRow({ file, active }) {
  const pct = file.size > 0 ? Math.min(100, Math.round((file.bytes / file.size) * 100)) : 100;
  const done = file.status === 'done';
  const pending = file.status === 'pending';
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 text-ink min-w-0 font-medium">
          {done ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-moss flex-shrink-0" />
          ) : pending ? (
            <span className="w-3.5 h-3.5 rounded-[3px] border border-ink/30 flex-shrink-0" />
          ) : (
            <Loader2 className="w-3.5 h-3.5 text-accent animate-spin flex-shrink-0" />
          )}
          <span className="truncate">{file.name}</span>
        </span>
        <span className="font-mono text-[10px] text-muted flex-shrink-0 tabular-nums">
          {formatBytes(file.bytes)} / {formatBytes(file.size)}
        </span>
      </div>
      <div className="w-full h-2 rounded-sm bg-paper overflow-hidden border border-ink/20">
        <div
          className={`h-full transition-all duration-200 ${
            done ? 'bg-moss' : 'bg-accent bar-striped'
          }`}
          style={{ width: `${done ? 100 : active ? pct : 0}%` }}
        />
      </div>
    </li>
  );
}

/**
 * Shared session UI: status, verification code, progress, received files,
 * text messages, file picker + send, cancel / retry / pair controls.
 */
export function TransferView({
  rtc,
  allowPairing = false,
  pairMode = false,
  initialFiles = null,
  initialText = ''
}) {
  const [selected, setSelected] = useState([]);
  const [text, setText] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const initialFilesRef = useRef(null);
  const initialTextRef = useRef(false);

  useEffect(() => {
    if (initialFiles && initialFiles.length && initialFilesRef.current !== initialFiles) {
      initialFilesRef.current = initialFiles;
      setSelected((prev) => [...prev, ...initialFiles].slice(0, 100));
    }
  }, [initialFiles]);

  useEffect(() => {
    if (initialText && !initialTextRef.current) {
      initialTextRef.current = true;
      setText(initialText);
    }
  }, [initialText]);

  useEffect(() => {
    if (!rtc.pairedNotice) return undefined;
    const timer = setTimeout(() => rtc.clearPairedNotice(), 6000);
    return () => clearTimeout(timer);
  }, [rtc.pairedNotice, rtc]);

  const connected = rtc.peerStatus === 'connected';
  const active = rtc.snapshot.active;
  const canSend = connected && !active;
  const outgoing = rtc.snapshot.outgoing;
  const incoming = rtc.snapshot.incoming;

  const handleSend = () => {
    if (!selected.length) return;
    const result = rtc.sendFiles(selected);
    if (result.ok) setSelected([]);
  };

  const handleSendText = () => {
    const value = text.trim();
    if (!value) return;
    const result = rtc.sendText(value);
    if (result.ok) setText('');
  };

  const copyMessage = async (message) => {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopiedId(message.id);
      setTimeout(() => setCopiedId((cur) => (cur === message.id ? null : cur)), 1500);
    } catch {
      // ignore
    }
  };

  const pasteText = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (typeof value === 'string' && value) setText(value);
    } catch {
      // Clipboard read needs permission/support — user can paste manually.
    }
  };

  const outEta =
    rtc.snapshot.active && rtc.snapshot.outSpeed > 0 && rtc.snapshot.outBytes < rtc.snapshot.outTotal
      ? (rtc.snapshot.outTotal - rtc.snapshot.outBytes) / (rtc.snapshot.outSpeed * 1024 * 1024)
      : null;
  const inEta =
    rtc.snapshot.active && rtc.snapshot.inSpeed > 0 && rtc.snapshot.inBytes < rtc.snapshot.inTotal
      ? (rtc.snapshot.inTotal - rtc.snapshot.inBytes) / (rtc.snapshot.inSpeed * 1024 * 1024)
      : null;

  const sendLabel = active
    ? 'Transfer in progress…'
    : connected
      ? `Send ${selected.length} file${selected.length > 1 ? 's' : ''}`
      : 'Connect a device first';

  let statusHint = null;
  if (rtc.peerStatus === 'connected') {
    if (!active) statusHint = 'You’re connected. Send files below, or wait for the other device to send.';
  } else if (rtc.peerStatus === 'connecting') {
    statusHint = 'Setting up a secure connection…';
  } else if (rtc.peerStatus === 'disconnected') {
    statusHint = 'The connection dropped. Retry below — if it doesn’t come back, scan a fresh QR code.';
  } else if (pairMode) {
    statusHint = 'Connecting to your saved device…';
  } else {
    statusHint = 'Waiting for the other device to scan the QR code on this page.';
  }

  return (
    <div className="space-y-5">
      {/* Connection / trust header */}
      <div className="surface-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 eyebrow">
            <ShieldCheck className="w-3.5 h-3.5 text-moss" />
            <span>{pairMode ? 'Saved device · encrypted' : 'Secure connection'}</span>
          </div>
          <StatusBadge peerStatus={rtc.peerStatus} transferState={rtc.transferState} />
        </div>

        {statusHint && !rtc.error && (
          <p className="text-xs text-ink-soft leading-relaxed">{statusHint}</p>
        )}

        {connected && rtc.verificationCode && !pairMode && (
          <div className="rounded-lg bg-paper border border-ink p-4 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="eyebrow">Verification code — both devices must match</p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-ink">
                {rtc.verificationCode}
              </p>
              <p className="mt-1.5 text-[11px] text-muted">
                Make sure the other screen shows the same 6 digits before sending.
              </p>
            </div>
            {allowPairing && (
              <button
                type="button"
                onClick={() => rtc.pairDevice()}
                className="btn-outline !py-2 !px-3 !text-xs"
              >
                <Link2 className="w-3.5 h-3.5" /> Pair this device
              </button>
            )}
          </div>
        )}

        {connected && pairMode && allowPairing && (
          <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-moss">
            ✓ Trusted device — verified automatically
          </div>
        )}

        {rtc.pairedNotice && (
          <div className="rounded-lg bg-moss/10 border border-moss/50 p-3 flex items-center justify-between gap-2 text-xs text-moss">
            <span className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 flex-shrink-0" />
              Paired with {rtc.pairedNotice} — find it under “My Devices” for one-tap sending.
            </span>
            <button
              type="button"
              onClick={rtc.clearPairedNotice}
              className="text-moss/70 hover:text-moss flex-shrink-0"
              aria-label="Dismiss"
            >
              <XCircle className="w-4 h-4" />
            </button>
          </div>
        )}

        {rtc.error && (
          <div className="rounded-lg bg-accent/10 border border-accent/60 p-3 flex items-start justify-between gap-2 text-xs text-accent-deep">
            <span className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{rtc.error}</span>
            </span>
            <button
              type="button"
              onClick={rtc.clearError}
              className="text-accent-deep/70 hover:text-accent-deep flex-shrink-0"
              aria-label="Dismiss error"
            >
              <XCircle className="w-4 h-4" />
            </button>
          </div>
        )}

        {rtc.peerStatus === 'disconnected' && (
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => rtc.retry()}
              className="btn-ink !py-2 !px-3.5 !text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry connection
            </button>
            {rtc.turnEnabled === false && (
              <span className="text-[11px] text-muted">
                Tip: having both devices on the same Wi-Fi gives the most reliable connection.
              </span>
            )}
          </div>
        )}
      </div>

      {/* Active / finished transfers */}
      {(outgoing.length > 0 || incoming.length > 0) && (
        <div className="surface-card p-5 space-y-5">
          {outgoing.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="eyebrow inline-flex items-center gap-1.5 text-ink">
                  <Send className="w-3.5 h-3.5 text-accent" />
                  {active && rtc.snapshot.outBytes < rtc.snapshot.outTotal ? 'Sending' : 'Sent'}
                </span>
                <span className="font-mono text-[10px] text-muted flex items-center gap-2 tabular-nums">
                  {active && rtc.snapshot.outSpeed > 0 && (
                    <span className="flex items-center gap-1 text-accent-deep font-semibold">
                      <Zap className="w-3 h-3" /> {formatSpeed(rtc.snapshot.outSpeed)}
                      {outEta != null && (
                        <span className="text-muted font-normal">
                          · ~{formatDuration(outEta)} left
                        </span>
                      )}
                    </span>
                  )}
                  {rtc.snapshot.outProgress}% · {formatBytes(rtc.snapshot.outBytes)} /{' '}
                  {formatBytes(rtc.snapshot.outTotal)}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-sm bg-paper overflow-hidden border border-ink/25">
                <div
                  className={`h-full transition-all duration-200 ${
                    rtc.snapshot.outProgress >= 100 ? 'bg-moss' : 'bg-accent bar-striped'
                  }`}
                  style={{ width: `${rtc.snapshot.outProgress}%` }}
                />
              </div>
              <ul className="space-y-3 pt-1">
                {outgoing.map((file) => (
                  <FileRow
                    key={file.fileId}
                    file={file}
                    active={rtc.snapshot.active && file.status !== 'done'}
                  />
                ))}
              </ul>
            </div>
          )}

          {incoming.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="eyebrow inline-flex items-center gap-1.5 text-ink">
                  <Download className="w-3.5 h-3.5 text-moss" />
                  {rtc.snapshot.inProgress >= 100 ? 'Received' : 'Receiving'}
                </span>
                <span className="font-mono text-[10px] text-muted flex items-center gap-2 tabular-nums">
                  {active && rtc.snapshot.inSpeed > 0 && (
                    <span className="flex items-center gap-1 text-moss font-semibold">
                      <Zap className="w-3 h-3" /> {formatSpeed(rtc.snapshot.inSpeed)}
                      {inEta != null && (
                        <span className="text-muted font-normal">
                          · ~{formatDuration(inEta)} left
                        </span>
                      )}
                    </span>
                  )}
                  {rtc.snapshot.inProgress}% · {formatBytes(rtc.snapshot.inBytes)} /{' '}
                  {formatBytes(rtc.snapshot.inTotal)}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-sm bg-paper overflow-hidden border border-ink/25">
                <div
                  className={`h-full transition-all duration-200 ${
                    rtc.snapshot.inProgress >= 100 ? 'bg-moss' : 'bg-accent bar-striped'
                  }`}
                  style={{ width: `${rtc.snapshot.inProgress}%` }}
                />
              </div>
              <ul className="space-y-3 pt-1">
                {incoming.map((file) => (
                  <FileRow
                    key={file.fileId}
                    file={file}
                    active={rtc.snapshot.active && file.status !== 'done'}
                  />
                ))}
              </ul>
            </div>
          )}

          {active && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={rtc.cancelTransfer}
                className="btn border-accent/50 text-accent-deep hover:bg-accent hover:text-white px-4 py-2 text-xs"
              >
                Cancel Transfer
              </button>
            </div>
          )}
        </div>
      )}

      {/* Received files */}
      {rtc.receivedFiles.length > 0 && (
        <div className="surface-card p-5 space-y-3">
          <h3 className="eyebrow inline-flex items-center gap-1.5 text-ink">
            <CheckCircle2 className="w-3.5 h-3.5 text-moss" /> Received files
          </h3>
          <ul className="space-y-2">
            {rtc.receivedFiles.map((file) => (
              <li
                key={file.fileId}
                className="flex items-center justify-between gap-3 rounded-lg bg-paper/70 border border-ink/15 px-3 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileIcon className="w-4 h-4 text-moss flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate">{file.name}</p>
                    <p className="font-mono text-[10px] text-muted">{formatBytes(file.size)}</p>
                  </div>
                </div>
                {file.url && (
                  <a
                    href={file.url}
                    download={file.name}
                    className="btn-outline !py-1.5 !px-2.5 !text-[11px] flex-shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" /> Save again
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Text messages */}
      {rtc.texts.length > 0 && (
        <div className="surface-card p-5 space-y-3">
          <h3 className="eyebrow inline-flex items-center gap-1.5 text-ink">
            <MessageSquare className="w-3.5 h-3.5 text-accent" /> Shared text
          </h3>
          <ul className="space-y-2">
            {rtc.texts.map((message) => (
              <li
                key={message.id}
                className={`rounded-lg border px-3 py-2.5 text-xs flex items-start justify-between gap-3 ${
                  message.direction === 'out'
                    ? 'bg-ink text-paper border-ink'
                    : 'bg-paper border-ink/15 text-ink'
                }`}
              >
                <span className="whitespace-pre-wrap break-words min-w-0">{message.text}</span>
                <button
                  type="button"
                  onClick={() => copyMessage(message)}
                  className={`flex-shrink-0 ${
                    message.direction === 'out' ? 'text-paper/60 hover:text-paper' : 'text-muted hover:text-accent-deep'
                  }`}
                  aria-label="Copy text"
                >
                  {copiedId === message.id ? (
                    <Check className="w-3.5 h-3.5 text-moss" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* File send controls */}
      <div className="space-y-3">
        <FileDropzone files={selected} onFilesChange={setSelected} disabled={active} />
        {selected.length > 0 && (
          <button
            type="button"
            onClick={handleSend}
            disabled={!canSend}
            className="btn-accent w-full !py-3.5"
          >
            <Send className="w-4 h-4" />
            {sendLabel}
          </button>
        )}
      </div>

      {/* Text send controls */}
      <div className="surface-card p-4 space-y-2">
        <div className="flex items-center justify-between gap-x-3 gap-y-1 flex-wrap">
          <label className="eyebrow" htmlFor="text-message">
            Send a link or message
          </label>
          <button
            type="button"
            onClick={pasteText}
            className="font-mono text-[10px] uppercase tracking-[0.12em] font-semibold text-accent hover:text-accent-deep whitespace-nowrap"
          >
            Paste from clipboard
          </button>
        </div>
        <div className="flex gap-2 items-stretch">
          <textarea
            id="text-message"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste a link or type a message…"
            className="field flex-1 resize-none"
          />
          <button
            type="button"
            onClick={handleSendText}
            disabled={!connected || !text.trim()}
            className="btn-ink !px-5 !py-2 !text-xs self-stretch"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
