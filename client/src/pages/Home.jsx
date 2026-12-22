import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Lock,
  RefreshCw,
  ScanLine,
  Link2,
  History,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  MessageSquare,
  X,
  Copy,
  Check,
  Smartphone,
  ArrowRight
} from 'lucide-react';
import { QRDisplay } from '../components/QRDisplay.jsx';
import { QrScanner } from '../components/QrScanner.jsx';
import { TransferView } from '../components/TransferView.jsx';
import { PairSession } from '../components/PairSession.jsx';
import { useSocket } from '../hooks/useSocket.js';
import { useWebRTC } from '../hooks/useWebRTC.js';
import { usePairing } from '../hooks/usePairing.js';
import { clearHistory, listHistory, takeShareInbox } from '../lib/storage.js';
import { MAX_QR_TEXT_BYTES } from '../lib/protocol.js';
import { decodeTextFragment, encodeTextFragment } from '../lib/crypto.js';
import { formatBytes, formatTime } from '../lib/format.js';

// Free hosts can take up to ~1 minute to wake from idle; keep retrying that long.
const CREATE_ATTEMPTS = 12;

export function Home() {
  const { socket, isConnected } = useSocket();
  const [roomData, setRoomData] = useState(null);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [waking, setWaking] = useState(false);
  const [roomError, setRoomError] = useState(null);
  const createdRef = useRef(false);

  const [pairSession, setPairSession] = useState(null);
  const [history, setHistory] = useState([]);
  const [qrText, setQrText] = useState('');
  const [textQr, setTextQr] = useState(null);
  const [textQrError, setTextQrError] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [copiedResult, setCopiedResult] = useState(false);
  const [sharedFiles, setSharedFiles] = useState(null);
  const [sharedText, setSharedText] = useState('');
  const [shareHint, setShareHint] = useState(null);

  /* ------------------------------ room setup ------------------------------ */

  const createRoom = useCallback(async () => {
    setLoadingRoom(true);
    setRoomError(null);
    setWaking(false);
    for (let attempt = 1; attempt <= CREATE_ATTEMPTS; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        let res;
        try {
          res = await fetch('/api/rooms/create', { method: 'POST', signal: controller.signal });
        } finally {
          clearTimeout(timer);
        }
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          const err = new Error(body.error || `Server error (${res.status})`);
          err.noRetry = res.status === 429 || res.status === 400;
          throw err;
        }
        const data = await res.json();
        if (!data.roomId || !data.token) throw new Error(data.error || 'Invalid room response');
        setRoomData(data);
        setLoadingRoom(false);
        setWaking(false);
        return;
      } catch (err) {
        if (err.noRetry || attempt === CREATE_ATTEMPTS) {
          setRoomError(
            err.name === 'AbortError'
              ? 'The server took too long to respond.'
              : err.message || 'Unable to reach the server'
          );
          setLoadingRoom(false);
          setWaking(false);
          return;
        }
        // Free hosting can take ~1 minute to wake from sleep — retry politely.
        setWaking(true);
        await new Promise((resolve) => setTimeout(resolve, Math.min(1500 * attempt, 5000)));
      }
    }
  }, []);

  useEffect(() => {
    if (createdRef.current) return;
    createdRef.current = true;
    createRoom();
  }, [createRoom]);

  // Join as room owner on connect (and again after any reconnect).
  useEffect(() => {
    if (!socket || !isConnected || !roomData) return;
    socket.emit('join-room', {
      roomId: roomData.roomId,
      token: roomData.token,
      role: 'owner'
    });
  }, [socket, isConnected, roomData]);

  const rtc = useWebRTC({
    socket,
    mode: 'room',
    roomId: roomData ? roomData.roomId : null,
    role: 'owner'
  });

  /* ------------------------------- pairing ------------------------------- */

  const {
    pairs,
    online,
    incomingOffer,
    signalBufferRef,
    clearIncomingOffer,
    resetSignalBuffer,
    removePair
  } = usePairing({
    socket,
    isConnected
  });

  useEffect(() => {
    if (incomingOffer && !pairSession) {
      setPairSession({
        record: incomingOffer.record,
        initialSignal: incomingOffer.signal,
        buffer: signalBufferRef.current
      });
      clearIncomingOffer();
    }
  }, [incomingOffer, pairSession, clearIncomingOffer, signalBufferRef]);

  /* ------------------------------- history ------------------------------- */

  const loadHistory = useCallback(() => {
    listHistory().then(setHistory);
  }, []);

  useEffect(() => {
    loadHistory();
    const onChanged = () => loadHistory();
    window.addEventListener('qrshare:history-changed', onChanged);
    return () => window.removeEventListener('qrshare:history-changed', onChanged);
  }, [loadHistory]);

  /* ---------------------------- share target ---------------------------- */

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const share = params.get('share');
    if (!share) return;
    window.history.replaceState({}, '', window.location.pathname);
    if (share === 'inbox') {
      takeShareInbox().then(({ files, text }) => {
        if (files && files.length) setSharedFiles(files);
        if (text) setSharedText(text);
      });
    } else if (share === 'unsupported') {
      setShareHint(
        'To share files straight from other apps, install QRShare first (browser menu → Install app / Add to Home screen).'
      );
    }
  }, []);

  /* --------------------- close modals with Escape key --------------------- */

  useEffect(() => {
    if (!textQr && !scanResult) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setTextQr(null);
        setScanResult(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [textQr, scanResult]);

  /* ------------------------------ QR scanner ------------------------------ */

  const handleScanResult = useCallback((raw) => {
    setScannerOpen(false);
    if (!raw) return;
    let parsed = null;
    try {
      parsed = new URL(raw);
    } catch {
      // not a URL — treat as plain text below
    }
    if (parsed) {
      if (
        parsed.origin === window.location.origin &&
        parsed.pathname.startsWith('/receive/')
      ) {
        window.location.href = parsed.pathname;
        return;
      }
      if (parsed.hash && parsed.hash.startsWith('#t=')) {
        const text = decodeTextFragment(parsed.hash.slice(3));
        if (text != null) {
          setScanResult({ type: 'text', value: text });
          return;
        }
      }
      setScanResult({ type: 'link', value: raw });
      return;
    }
    if (raw.startsWith('#t=')) {
      const text = decodeTextFragment(raw.slice(3));
      if (text != null) {
        setScanResult({ type: 'text', value: text });
        return;
      }
    }
    setScanResult({ type: 'text', value: raw });
  }, []);

  const copyScanResult = async () => {
    if (!scanResult) return;
    try {
      await navigator.clipboard.writeText(scanResult.value);
      setCopiedResult(true);
      setTimeout(() => setCopiedResult(false), 1500);
    } catch {
      // ignore
    }
  };

  /* ------------------------------- text QR ------------------------------- */

  const pasteQrText = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (typeof value === 'string' && value) setQrText(value);
    } catch {
      // Clipboard read needs permission/support — user can paste manually.
    }
  };

  const generateTextQr = () => {
    const value = qrText.trim();
    if (!value) return;
    const bytes = new TextEncoder().encode(value).length;
    if (bytes > MAX_QR_TEXT_BYTES) {
      setTextQrError(
        `This text is too long for a QR code (${bytes} bytes, max ~${MAX_QR_TEXT_BYTES}). Connect a device and use the message box instead.`
      );
      return;
    }
    setTextQrError(null);
    setTextQr(`${window.location.origin}/#t=${encodeTextFragment(value)}`);
  };

  const receiverUrl = roomData ? `${window.location.origin}/receive/${roomData.roomId}` : '';

  /* --------------------------------- view --------------------------------- */

  if (pairSession) {
    return (
      <PairSession
        socket={socket}
        record={pairSession.record}
        initialSignal={pairSession.initialSignal}
        initialBuffer={pairSession.buffer}
        onClose={() => {
          resetSignalBuffer();
          setPairSession(null);
        }}
      />
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {/* page intro */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight">
            Send &amp; receive files
          </h1>
          <p className="mt-2 text-sm text-ink-soft max-w-xl leading-relaxed">
            Connect two devices with a QR code, then send files or a message. Everything goes
            straight between your devices — nothing is stored on our servers.
          </p>
        </div>
        <a
          href="/#how"
          className="sm:hidden inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-deep whitespace-nowrap self-start"
        >
          How it works <ArrowRight className="w-3.5 h-3.5" />
        </a>
      </div>

      {shareHint && (
        <div className="surface-card p-4 text-xs text-ink-soft flex items-center justify-between gap-3">
          <span>{shareHint}</span>
          <button
            type="button"
            onClick={() => setShareHint(null)}
            className="text-muted hover:text-ink"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loadingRoom ? (
        <div className="surface-card p-12 text-center flex flex-col items-center justify-center space-y-3">
          <RefreshCw className="w-7 h-7 animate-spin text-accent" />
          <p className="text-sm font-semibold text-ink">
            {waking ? 'Waking up the server…' : 'Getting your room ready…'}
          </p>
          {waking && (
            <p className="text-xs text-ink-soft max-w-sm leading-relaxed">
              Free hosting sleeps when idle; the first visit can take up to a minute. Hang tight —
              retrying automatically.
            </p>
          )}
        </div>
      ) : roomError ? (
        <div className="surface-card p-8 text-center space-y-4 max-w-md mx-auto">
          <p className="text-sm font-medium text-accent-deep">{roomError}</p>
          <button type="button" onClick={createRoom} className="btn-ink !px-4 !py-2 !text-xs">
            Try Again
          </button>
        </div>
      ) : (
        <>
          {/* primary workspace */}
          <section
            id="transfer"
            aria-label="Connect and transfer"
            className="grid grid-cols-1 min-[720px]:grid-cols-[minmax(290px,330px)_minmax(0,1fr)] gap-5 lg:gap-6 items-start scroll-mt-24"
          >
            <div className="space-y-3">
              <QRDisplay value={receiverUrl} />
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="w-full btn-outline !py-2.5 !text-xs"
              >
                <ScanLine className="w-4 h-4" /> Scan a QR code
              </button>
              <p className="text-[11px] text-muted text-center leading-relaxed px-1">
                Have a QR code on another screen? Scan it here with your camera or upload a
                screenshot.
              </p>
            </div>

            <div className="min-w-0">
              <TransferView
                rtc={rtc}
                allowPairing
                initialFiles={sharedFiles}
                initialText={sharedText}
              />
            </div>
          </section>

          {/* saved devices */}
          <section id="devices" aria-labelledby="devices-heading" className="scroll-mt-24">
            <div className="surface-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 id="devices-heading" className="text-base font-bold text-ink flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-accent" /> My Devices
                </h2>
                {pairs.length > 0 && (
                  <span className="text-xs text-muted">
                    Open QRShare on a saved device to send in one tap — no QR scan needed.
                  </span>
                )}
              </div>

              {pairs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-ink/20 bg-paper/50 p-5 flex items-start sm:items-center gap-3 text-sm text-ink-soft">
                  <Smartphone className="w-5 h-5 text-muted flex-shrink-0 mt-0.5 sm:mt-0" />
                  <p className="leading-relaxed">
                    No saved devices yet. After your first transfer, tap{' '}
                    <span className="font-semibold text-ink">Pair this device</span> to send files
                    in one tap next time.
                  </p>
                </div>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {pairs.map((pair) => {
                    const isOnline = !!online[pair.pairId];
                    return (
                      <li
                        key={pair.pairId}
                        className="flex items-center gap-2 rounded-lg bg-paper/70 border border-ink/15 p-2.5"
                      >
                        <button
                          type="button"
                          disabled={!isOnline || !socket || !isConnected}
                          onClick={() => setPairSession({ record: pair, initialSignal: null })}
                          className={`flex-1 text-left rounded-md px-2 py-1.5 transition-colors ${
                            isOnline ? 'hover:bg-surface cursor-pointer' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            {isOnline ? (
                              <span className="dot-live text-moss" />
                            ) : (
                              <span className="w-2 h-2 rounded-full bg-line border border-ink/20" />
                            )}
                            <span className="text-xs font-semibold text-ink truncate">
                              {pair.label}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[11px] text-muted">
                            {isOnline ? 'Online · tap to send' : 'Offline — open QRShare on that device'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removePair(pair.pairId)}
                          className="p-2 rounded-md text-muted hover:text-accent-deep hover:bg-accent/10"
                          title="Remove paired device"
                          aria-label={`Remove ${pair.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* secondary tools */}
          <section id="activity" className="grid lg:grid-cols-2 gap-5 scroll-mt-24">
            <div className="surface-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="text-base font-bold text-ink flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-accent" /> Send text or a link by QR
                </h2>
                <button
                  type="button"
                  onClick={pasteQrText}
                  className="font-mono text-[10px] uppercase tracking-[0.12em] font-semibold text-accent hover:text-accent-deep whitespace-nowrap"
                >
                  Paste from clipboard
                </button>
              </div>
              <p className="text-xs text-ink-soft leading-relaxed">
                Turn a short link or note into a QR code — no connected device needed.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={2}
                  value={qrText}
                  onChange={(e) => setQrText(e.target.value)}
                  placeholder="Paste a URL or short text…"
                  className="field flex-1 resize-none"
                />
                <button
                  type="button"
                  onClick={generateTextQr}
                  disabled={!qrText.trim()}
                  className="btn-ink !px-4 !py-2 !text-xs self-end sm:self-stretch"
                >
                  Show QR
                </button>
              </div>
              {textQrError && <p className="text-[11px] text-accent-deep">{textQrError}</p>}
            </div>

            <div className="surface-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-ink flex items-center gap-2">
                  <History className="w-4 h-4 text-accent" /> Recent transfers
                </h2>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await clearHistory();
                      loadHistory();
                    }}
                    className="font-mono text-[10px] uppercase tracking-[0.12em] font-semibold text-muted hover:text-accent-deep"
                  >
                    Clear history
                  </button>
                )}
              </div>
              {history.length === 0 ? (
                <div className="rounded-lg border border-dashed border-ink/20 bg-paper/50 p-5 text-sm text-ink-soft leading-relaxed">
                  Nothing here yet. Completed transfers will show up on this device only.
                </div>
              ) : (
                <ul className="space-y-2">
                  {history.slice(0, 5).map((entry) => {
                    const sent = entry.direction === 'sent';
                    const totalSize = (entry.files || []).reduce((s, f) => s + (f.size || 0), 0);
                    const names = (entry.files || []).map((f) => f.name).join(', ');
                    return (
                      <li
                        key={entry.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-paper/70 border border-ink/15 px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0 border ${
                              sent
                                ? 'bg-accent/10 border-accent/30 text-accent-deep'
                                : 'bg-moss/10 border-moss/30 text-moss'
                            }`}
                          >
                            {sent ? (
                              <ArrowUpRight className="w-4 h-4" />
                            ) : (
                              <ArrowDownLeft className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink truncate">
                              {sent ? 'Sent' : 'Received'} {names || 'files'}
                            </p>
                            <p className="font-mono text-[10px] text-muted">
                              {entry.peerLabel} · {formatBytes(totalSize)} · {formatTime(entry.createdAt)}
                            </p>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="text-[11px] text-muted">
                History is stored on this device only.
              </p>
            </div>
          </section>

          <div className="flex items-center justify-center gap-2 text-xs text-muted pt-1 pb-2 text-center">
            <Lock className="w-3.5 h-3.5 text-moss flex-shrink-0" />
            <span>Your files stay private — rooms close automatically after 30 minutes of inactivity.</span>
          </div>
        </>
      )}

      <QrScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onResult={handleScanResult}
      />

      {textQr && (
        <div
          className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Text QR code"
        >
          <div className="relative w-full max-w-sm max-h-[92vh] overflow-y-auto rounded-xl">
            <QRDisplay
              value={textQr}
              badge="Text / Link"
              title="Scan to read"
              subtitle="Point the other device's camera at this code. The text stays out of the server."
              copyLabel="Copy text link"
            />
            <button
              type="button"
              onClick={() => setTextQr(null)}
              className="absolute top-3 right-3 p-2 rounded-md bg-surface border border-ink text-ink hover:bg-ink hover:text-paper transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {scanResult && (
        <div
          className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Scanned content"
        >
          <div className="bg-surface border border-ink rounded-xl shadow-hard-lg p-5 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl leading-none">Scanned</h3>
              <button
                type="button"
                onClick={() => setScanResult(null)}
                className="p-1.5 rounded-md hover:bg-paper text-ink-soft"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-ink whitespace-pre-wrap break-words max-h-60 overflow-y-auto rounded-lg bg-paper border border-ink/15 p-3">
              {scanResult.value}
            </p>
            <div className="flex gap-2 justify-end">
              {scanResult.type === 'link' && (
                <a
                  href={scanResult.value}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-outline !py-2 !px-3 !text-xs"
                >
                  Open link
                </a>
              )}
              <button
                type="button"
                onClick={copyScanResult}
                className="btn-ink !py-2 !px-3.5 !text-xs"
              >
                {copiedResult ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedResult ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
