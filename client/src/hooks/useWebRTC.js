import { useCallback, useEffect, useRef, useState } from 'react';
import { TransferEngine } from '../lib/transfer.js';
import { createFileSink, removeOPFSEntries } from '../lib/sink.js';
import { encodeControl, parseControl } from '../lib/protocol.js';
import {
  derivePairId,
  deriveVerificationCode,
  extractFingerprint,
  generatePairSecret,
  hmacProof,
  randomNonce,
  verifyProof
} from '../lib/crypto.js';
import { addHistory, getDeviceLabel, savePair } from '../lib/storage.js';
import { useIceServers } from './useIceServers.js';

const CONNECT_TIMEOUT_MS = 15000;
const RECONNECT_DELAY_MS = 700;
const MAX_RECONNECT_ATTEMPTS = 4;

const EMPTY_SNAPSHOT = {
  state: 'idle',
  error: null,
  outgoing: [],
  incoming: [],
  outProgress: 0,
  inProgress: 0,
  outBytes: 0,
  outTotal: 0,
  inBytes: 0,
  inTotal: 0,
  outSpeed: 0,
  inSpeed: 0,
  active: false
};

function newSessionId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function notifyHistoryChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('qrshare:history-changed'));
  }
}

/**
 * Symmetric WebRTC session hook for one peer connection.
 *
 * Modes:
 *  - 'room': owner/guest room via Socket.io (guest is the default offerer; either
 *    side can retry with an offer; either side can send files or text)
 *  - 'pair': paired-device session signaled over the opaque pair channel, with
 *    HMAC authentication of the peer before any data is accepted
 */
export function useWebRTC({ socket, mode, roomId = null, role = null, pair = null, initialSignal = null, initialBuffer = null }) {
  const { iceServers, turnEnabled } = useIceServers();

  const [peerStatus, setPeerStatus] = useState('waiting'); // waiting|connecting|connected|disconnected
  const [snapshot, setSnapshot] = useState(EMPTY_SNAPSHOT);
  const [receivedFiles, setReceivedFiles] = useState([]);
  const [texts, setTexts] = useState([]);
  const [verificationCode, setVerificationCode] = useState(null);
  const [error, setError] = useState(null);
  const [pairedNotice, setPairedNotice] = useState(null);

  const propsRef = useRef({ socket, mode, roomId, role, pair, initialSignal });
  propsRef.current = { socket, mode, roomId, role, pair, initialSignal };

  const iceConfigRef = useRef(iceServers);
  iceConfigRef.current = iceServers;
  const turnEnabledRef = useRef(turnEnabled);
  turnEnabledRef.current = turnEnabled;
  const peerLabelRef = useRef('Device');
  peerLabelRef.current =
    mode === 'pair'
      ? pair?.label || 'Paired device'
      : role === 'owner'
        ? 'Guest device'
        : 'Host device';

  const pcRef = useRef(null);
  const dcRef = useRef(null);
  const engineRef = useRef(null);
  const eventDispatcherRef = useRef(null);
  const sessionIdRef = useRef(null);
  const isOffererRef = useRef(false);
  const closedByUsRef = useRef(false);
  const peerVerifiedRef = useRef(false);
  const pendingEngineDataRef = useRef([]);
  const pendingCandidatesRef = useRef([]);
  const connectTimerRef = useRef(null);
  const disconnectTimerRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const connectingRef = useRef(false);
  const initiateRef = useRef(null);
  const initialHandledRef = useRef(false);
  const pendingPairRef = useRef(null);
  const autoDownloadedRef = useRef(new Set());
  const tempEntriesRef = useRef([]);
  const objectUrlsRef = useRef([]);

  /* ------------------------- engine (created once) ------------------------- */

  if (!engineRef.current) {
    engineRef.current = new TransferEngine({
      io: {
        send(data) {
          const dc = dcRef.current;
          if (!dc || dc.readyState !== 'open') throw new Error('Data channel is closed');
          dc.send(data);
        },
        bufferedAmount() {
          return (dcRef.current && dcRef.current.bufferedAmount) || 0;
        }
      },
      createSink: createFileSink,
      onEvent: (evt) => {
        if (eventDispatcherRef.current) eventDispatcherRef.current(evt);
      }
    });
  }

  /* --------------------------- pairing handlers --------------------------- */

  const handlePairOffer = useCallback(async ({ secret, label }) => {
    const pairId = await derivePairId(secret);
    const myLabel = await getDeviceLabel();
    await savePair({ pairId, secret, label });
    engineRef.current.acceptPair(myLabel);
    setPairedNotice(label);
  }, []);

  const handlePairAccepted = useCallback(async ({ label }) => {
    const pending = pendingPairRef.current;
    if (!pending) return;
    pendingPairRef.current = null;
    const pairId = await derivePairId(pending.secret);
    await savePair({ pairId, secret: pending.secret, label });
    setPairedNotice(label);
  }, []);

  const handleEngineEvent = useCallback(
    (evt) => {
      switch (evt.type) {
        case 'state': {
          setSnapshot(evt.snapshot);
          break;
        }
        case 'file-received': {
          const file = evt.file;
          if (file.entryName) tempEntriesRef.current.push(file.entryName);
          if (file.url) objectUrlsRef.current.push(file.url);
          setReceivedFiles((prev) => [
            ...prev.filter((f) => f.fileId !== file.fileId),
            file
          ]);
          if (file.url && !autoDownloadedRef.current.has(file.fileId)) {
            autoDownloadedRef.current.add(file.fileId);
            try {
              const a = document.createElement('a');
              a.href = file.url;
              a.download = file.name;
              document.body.appendChild(a);
              a.click();
              a.remove();
            } catch {
              // manual download link remains available
            }
            try {
              navigator.vibrate?.(40);
            } catch {
              // ignore
            }
          }
          addHistory({
            direction: 'received',
            peerLabel: peerLabelRef.current,
            files: [{ name: file.name, size: file.size, type: file.type }],
            status: 'completed'
          }).then(notifyHistoryChanged);
          break;
        }
        case 'completed': {
          if (evt.direction === 'out') {
            addHistory({
              direction: 'sent',
              peerLabel: peerLabelRef.current,
              files: evt.files,
              status: 'completed'
            }).then(notifyHistoryChanged);
          }
          try {
            navigator.vibrate?.(60);
          } catch {
            // ignore
          }
          break;
        }
        case 'error': {
          setError(evt.message);
          break;
        }
        case 'cancelled': {
          if (evt.direction === 'remote') {
            setError('Transfer was cancelled by the other device');
          }
          break;
        }
        case 'text': {
          setTexts((prev) => [
            ...prev,
            { id: evt.id, text: evt.text, direction: evt.direction, ts: evt.ts }
          ]);
          break;
        }
        case 'pair-offer': {
          handlePairOffer(evt);
          break;
        }
        case 'pair-accepted': {
          handlePairAccepted(evt);
          break;
        }
        default:
          break;
      }
    },
    [handlePairAccepted, handlePairOffer]
  );
  eventDispatcherRef.current = handleEngineEvent;

  /* ------------------------------ signaling ------------------------------ */

  const sendSignal = useCallback((type, data) => {
    const current = propsRef.current;
    const s = current.socket;
    if (!s) return;
    if (current.mode === 'room') {
      if (!current.roomId) return;
      if (type === 'offer') s.emit('offer', { roomId: current.roomId, offer: data });
      else if (type === 'answer') s.emit('answer', { roomId: current.roomId, answer: data });
      else if (type === 'ice') s.emit('ice-candidate', { roomId: current.roomId, candidate: data });
    } else if (current.pair) {
      s.emit('pair-signal', {
        pairId: current.pair.pairId,
        signal: { sessionId: sessionIdRef.current, type, data }
      });
    }
  }, []);

  const safeDcSend = useCallback((data) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    try {
      dc.send(data);
      return true;
    } catch {
      return false;
    }
  }, []);

  const computeVerification = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !pc.localDescription || !pc.remoteDescription) return;
    const code = await deriveVerificationCode([
      extractFingerprint(pc.localDescription.sdp),
      extractFingerprint(pc.remoteDescription.sdp)
    ]);
    if (code) setVerificationCode(code);
  }, []);

  const cleanupPeer = useCallback(() => {
    clearTimeout(connectTimerRef.current);
    connectTimerRef.current = null;
    clearTimeout(disconnectTimerRef.current);
    disconnectTimerRef.current = null;
    const dc = dcRef.current;
    if (dc) {
      dc.onopen = null;
      dc.onclose = null;
      dc.onmessage = null;
      dc.onerror = null;
    }
    const pc = pcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.ondatachannel = null;
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    pcRef.current = null;
    dcRef.current = null;
    pendingCandidatesRef.current = [];
    pendingEngineDataRef.current = [];
    peerVerifiedRef.current = false;
    if (engineRef.current.channelReady) {
      engineRef.current.onChannelClosed();
    }
  }, []);

  const initiateRefHolder = initiateRef;

  const scheduleReconnect = useCallback(() => {
    if (closedByUsRef.current || reconnectTimerRef.current) return;
    if (reconnectAttemptsRef.current >= MAX_RECONNECT_ATTEMPTS) {
      setError('Connection lost. Tap Retry to reconnect.');
      return;
    }
    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      if (closedByUsRef.current) return;
      reconnectAttemptsRef.current += 1;
      if (initiateRefHolder.current) initiateRefHolder.current(false);
    }, RECONNECT_DELAY_MS);
  }, [initiateRefHolder]);

  const connectionFailedMessage = useCallback(() => {
    if (!turnEnabledRef.current) {
      return "Couldn't connect directly. Some mobile networks block direct connections — try putting both devices on the same Wi-Fi network.";
    }
    return "Couldn't connect to the other device. Check both devices are online and try again.";
  }, []);

  const armConnectTimeout = useCallback(() => {
    clearTimeout(connectTimerRef.current);
    connectTimerRef.current = setTimeout(() => {
      connectTimerRef.current = null;
      const dc = dcRef.current;
      if (dc && dc.readyState === 'open') return;
      connectingRef.current = false;
      setPeerStatus('disconnected');
      engineRef.current.onChannelClosed();
      if (isOffererRef.current && reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        scheduleReconnect();
      } else {
        setError(connectionFailedMessage());
      }
    }, CONNECT_TIMEOUT_MS);
  }, [connectionFailedMessage, scheduleReconnect]);

  const onChannelClosed = useCallback(() => {
    if (closedByUsRef.current) return;
    clearTimeout(connectTimerRef.current);
    connectTimerRef.current = null;
    connectingRef.current = false;
    setPeerStatus('disconnected');
    engineRef.current.onChannelClosed();
    if (isOffererRef.current) scheduleReconnect();
  }, [scheduleReconnect]);

  const onTransportLost = useCallback(() => {
    if (closedByUsRef.current) return;
    const dc = dcRef.current;
    if (dc && dc.readyState === 'open') return;
    connectingRef.current = false;
    setPeerStatus('disconnected');
    engineRef.current.onChannelClosed();
    if (isOffererRef.current) scheduleReconnect();
  }, [scheduleReconnect]);

  const handleConnectionStateChange = useCallback(
    (pc) => {
      if (pcRef.current !== pc) return;
      const state = pc.connectionState;
      if (state === 'failed' || state === 'closed') {
        onTransportLost();
      } else if (state === 'disconnected') {
        clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = setTimeout(() => {
          disconnectTimerRef.current = null;
          if (
            pcRef.current === pc &&
            (pc.connectionState === 'disconnected' || pc.connectionState === 'failed')
          ) {
            onTransportLost();
          }
        }, 2500);
      } else if (state === 'connected') {
        clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = null;
      }
    },
    [onTransportLost]
  );

  const onChannelOpen = useCallback(async () => {
    clearTimeout(connectTimerRef.current);
    connectTimerRef.current = null;
    reconnectAttemptsRef.current = 0;
    connectingRef.current = false;
    setPeerStatus('connected');
    setError(null);
    const current = propsRef.current;
    if (current.mode === 'pair' && current.pair) {
      peerVerifiedRef.current = false;
      const nonce = randomNonce();
      try {
        const proof = await hmacProof(current.pair.secret, nonce);
        safeDcSend(encodeControl({ kind: 'hello', nonce, proof }));
      } catch {
        setError('Could not authenticate the paired device');
        return;
      }
    } else {
      peerVerifiedRef.current = true;
      computeVerification();
      engineRef.current.onChannelReady();
    }
  }, [computeVerification, safeDcSend]);

  const onChannelMessage = useCallback(
    async (event) => {
      const data = event.data;
      const current = propsRef.current;
      if (current.mode === 'pair' && !peerVerifiedRef.current) {
        const msg = typeof data === 'string' ? parseControl(data) : null;
        if (msg && msg.kind === 'hello') {
          let ok = false;
          try {
            ok = !!(
              typeof msg.nonce === 'string' &&
              current.pair &&
              (await verifyProof(current.pair.secret, msg.nonce, msg.proof))
            );
          } catch {
            // keep ok = false
          }
          if (!ok) {
            setError('Device authentication failed — this is not your paired device.');
            cleanupPeer();
            return;
          }
          peerVerifiedRef.current = true;
          computeVerification();
          engineRef.current.onChannelReady();
          const buffered = pendingEngineDataRef.current.splice(0);
          for (const item of buffered) {
            engineRef.current.handleIncoming(item);
          }
        } else {
          pendingEngineDataRef.current.push(data);
        }
        return;
      }
      engineRef.current.handleIncoming(data);
    },
    [cleanupPeer, computeVerification]
  );

  const attachDataChannel = useCallback(
    (dc) => {
      dcRef.current = dc;
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => {
        onChannelOpen();
      };
      dc.onclose = () => {
        onChannelClosed();
      };
      dc.onerror = () => {};
      dc.onmessage = (event) => {
        onChannelMessage(event);
      };
    },
    [onChannelClosed, onChannelMessage, onChannelOpen]
  );

  const createRTCPeerConnection = useCallback(() => {
    cleanupPeer();
    const pc = new RTCPeerConnection({ iceServers: iceConfigRef.current });
    pcRef.current = pc;
    pc.onicecandidate = (event) => {
      if (event.candidate) sendSignal('ice', event.candidate);
    };
    pc.onconnectionstatechange = () => handleConnectionStateChange(pc);
    pc.ondatachannel = (event) => attachDataChannel(event.channel);
    return pc;
  }, [attachDataChannel, cleanupPeer, handleConnectionStateChange, sendSignal]);

  const flushPendingCandidates = useCallback((pc) => {
    const pending = pendingCandidatesRef.current.splice(0);
    for (const candidate of pending) {
      try {
        pc.addIceCandidate(candidate).catch(() => {});
      } catch {
        // ignore
      }
    }
  }, []);

  const handleRemoteOffer = useCallback(
    async (offer) => {
      if (!offer || typeof offer !== 'object') return;
      isOffererRef.current = false;
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      setError(null);
      const pc = createRTCPeerConnection();
      try {
        await pc.setRemoteDescription(offer);
        flushPendingCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal('answer', pc.localDescription);
        armConnectTimeout();
        computeVerification();
      } catch {
        setError('Failed to accept the connection offer');
        setPeerStatus('disconnected');
      }
    },
    [armConnectTimeout, computeVerification, createRTCPeerConnection, flushPendingCandidates, sendSignal]
  );

  const handleRemoteAnswer = useCallback(
    async (answer) => {
      const pc = pcRef.current;
      if (!pc || !answer || pc.signalingState !== 'have-local-offer') return;
      try {
        await pc.setRemoteDescription(answer);
        flushPendingCandidates(pc);
        computeVerification();
      } catch {
        setError('Failed to complete the connection handshake');
      }
    },
    [computeVerification, flushPendingCandidates]
  );

  const handleRemoteCandidate = useCallback(async (candidate) => {
    const pc = pcRef.current;
    if (!pc || !candidate) return;
    if (pc.remoteDescription && pc.remoteDescription.type) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // ignore stale candidates
      }
    } else {
      pendingCandidatesRef.current.push(candidate);
    }
  }, []);

  const initiate = useCallback(
    async (force = false) => {
      const current = propsRef.current;
      if (!current.socket || closedByUsRef.current) return;
      if (connectingRef.current) return;
      if (current.mode === 'room' && current.role !== 'guest' && !force) return;
      if (current.mode === 'pair' && !current.pair) return;
      connectingRef.current = true;

      if (current.mode === 'room') {
        sessionIdRef.current = 'room';
      } else if (!sessionIdRef.current) {
        sessionIdRef.current = newSessionId();
      }

      isOffererRef.current = true;
      setPeerStatus('connecting');
      setError(null);
      try {
        const pc = createRTCPeerConnection();
        const dc = pc.createDataChannel('transfer', { ordered: true });
        attachDataChannel(dc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal('offer', pc.localDescription);
        armConnectTimeout();
      } catch {
        connectingRef.current = false;
        setPeerStatus('disconnected');
        setError('Failed to start the connection');
      }
    },
    [armConnectTimeout, attachDataChannel, createRTCPeerConnection, sendSignal]
  );
  initiateRef.current = initiate;

  const retry = useCallback(() => {
    reconnectAttemptsRef.current = 0;
    connectingRef.current = false;
    clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
    setError(null);
    if (!sessionIdRef.current && propsRef.current.mode === 'pair') {
      sessionIdRef.current = newSessionId();
    }
    initiate(true);
  }, [initiate]);

  /* --------------------------- socket listeners --------------------------- */

  useEffect(() => {
    if (!socket) return undefined;

    const onOffer = (payload) => {
      if (propsRef.current.mode !== 'room') return;
      if (payload && payload.offer) handleRemoteOffer(payload.offer);
    };
    const onAnswer = (payload) => {
      if (propsRef.current.mode !== 'room') return;
      if (payload && payload.answer) handleRemoteAnswer(payload.answer);
    };
    const onIce = (payload) => {
      if (propsRef.current.mode !== 'room') return;
      if (payload && payload.candidate) handleRemoteCandidate(payload.candidate);
    };
    const onPeerJoined = () => {
      if (propsRef.current.mode === 'room') {
        setPeerStatus((prev) => (prev === 'connected' ? prev : 'connecting'));
      }
    };
    const onPeerDisconnected = () => {
      if (propsRef.current.mode !== 'room') return;
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      setPeerStatus('disconnected');
      engineRef.current.onChannelClosed();
    };
    const onRoomExpired = () => {
      if (propsRef.current.mode !== 'room') return;
      setError('This room expired. Create a new room or rescan a fresh QR code.');
      setPeerStatus('disconnected');
    };
    const onPairSignal = (payload) => {
      const current = propsRef.current;
      if (current.mode !== 'pair' || !current.pair) return;
      if (!payload || payload.pairId !== current.pair.pairId) return;
      const signal = payload.signal;
      if (!signal || typeof signal !== 'object') return;
      if (signal.type === 'offer') {
        if (sessionIdRef.current && signal.sessionId === sessionIdRef.current) {
          handleRemoteOffer(signal.data);
        }
        return;
      }
      if (signal.sessionId !== sessionIdRef.current) return;
      if (signal.type === 'answer') handleRemoteAnswer(signal.data);
      else if (signal.type === 'ice') handleRemoteCandidate(signal.data);
    };

    socket.on('offer', onOffer);
    socket.on('answer', onAnswer);
    socket.on('ice-candidate', onIce);
    socket.on('peer-joined', onPeerJoined);
    socket.on('peer-disconnected', onPeerDisconnected);
    socket.on('room-expired', onRoomExpired);
    socket.on('pair-signal', onPairSignal);

    return () => {
      socket.off('offer', onOffer);
      socket.off('answer', onAnswer);
      socket.off('ice-candidate', onIce);
      socket.off('peer-joined', onPeerJoined);
      socket.off('peer-disconnected', onPeerDisconnected);
      socket.off('room-expired', onRoomExpired);
      socket.off('pair-signal', onPairSignal);
    };
  }, [
    socket,
    handleRemoteAnswer,
    handleRemoteCandidate,
    handleRemoteOffer
  ]);

  /* ------------------------ incoming pair offer ------------------------ */

  useEffect(() => {
    if (mode !== 'pair' || !initialSignal || !socket) return;
    if (initialHandledRef.current) return;
    initialHandledRef.current = true;
    sessionIdRef.current = initialSignal.sessionId;
    setPeerStatus('connecting');
    (async () => {
      await handleRemoteOffer(initialSignal.data);
      // Replay ICE candidates that arrived before this hook mounted.
      const buffered = (initialBuffer && initialBuffer.items ? initialBuffer.items.splice(0) : []).slice();
      for (const signal of buffered) {
        if (signal && signal.type === 'ice') {
          await handleRemoteCandidate(signal.data);
        }
      }
    })();
  }, [mode, initialSignal, initialBuffer, socket, handleRemoteOffer, handleRemoteCandidate]);

  /* ------------------------------ unmount ------------------------------ */

  useEffect(() => {
    closedByUsRef.current = false;
    return () => {
      closedByUsRef.current = true;
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
      cleanupPeer();
      for (const url of objectUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      objectUrlsRef.current = [];
      removeOPFSEntries(tempEntriesRef.current);
      tempEntriesRef.current = [];
    };
  }, [cleanupPeer]);

  /* --------------------- keep screen awake while transferring --------------------- */

  useEffect(() => {
    let sentinel = null;
    let cancelled = false;
    const release = () => {
      try {
        if (sentinel && typeof sentinel.release === 'function') {
          sentinel.release().catch(() => {});
        }
      } catch {
        // ignore
      }
      sentinel = null;
    };
    if (
      snapshot.active &&
      typeof navigator !== 'undefined' &&
      navigator.wakeLock &&
      typeof navigator.wakeLock.request === 'function'
    ) {
      navigator.wakeLock
        .request('screen')
        .then((s) => {
          if (cancelled) {
            try {
              s.release().catch(() => {});
            } catch {
              // ignore
            }
            return;
          }
          sentinel = s;
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      release();
    };
  }, [snapshot.active]);

  /* ------------------------------ actions ------------------------------ */

  const sendFiles = useCallback((files) => {
    const result = engineRef.current.sendFiles(files);
    if (!result.ok) setError(result.error);
    else setError(null);
    return result;
  }, []);

  const sendText = useCallback((text) => {
    const result = engineRef.current.sendText(text);
    if (!result.ok) setError(result.error);
    return result;
  }, []);

  const pairDevice = useCallback(async () => {
    if (propsRef.current.mode === 'pair') return;
    const engine = engineRef.current;
    if (!engine.channelReady) {
      setError('Connect to the other device before pairing');
      return;
    }
    const secret = generatePairSecret();
    const label = await getDeviceLabel();
    pendingPairRef.current = { secret };
    if (!engine.requestPair(secret, label)) {
      pendingPairRef.current = null;
      setError('Could not pair: connection lost');
    }
  }, []);

  const cancelTransfer = useCallback(() => {
    engineRef.current.cancel();
  }, []);

  const clearPairedNotice = useCallback(() => setPairedNotice(null), []);
  const clearError = useCallback(() => setError(null), []);

  return {
    peerStatus,
    snapshot,
    transferState: snapshot.state,
    receivedFiles,
    texts,
    verificationCode,
    error,
    pairedNotice,
    turnEnabled,
    connect: initiate,
    retry,
    sendFiles,
    sendText,
    pairDevice,
    cancelTransfer,
    clearPairedNotice,
    clearError
  };
}
