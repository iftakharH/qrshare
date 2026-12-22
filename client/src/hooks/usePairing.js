import { useCallback, useEffect, useRef, useState } from 'react';
import { deletePair, listPairs } from '../lib/storage.js';

/**
 * Device-local pairing list + Socket.io presence on each opaque pair channel.
 * The server only ever sees pairId (SHA-256 of a device-local secret).
 */
export function usePairing({ socket, isConnected }) {
  const [pairs, setPairs] = useState([]);
  const [online, setOnline] = useState({});
  const [incomingOffer, setIncomingOffer] = useState(null);
  const joinedRef = useRef(new Set());
  const pairsRef = useRef([]);
  // Buffers early ICE candidates for an incoming offer while its session mounts.
  const signalBufferRef = useRef({ sessionId: null, items: [] });

  const refreshPairs = useCallback(async () => {
    const list = await listPairs();
    pairsRef.current = list;
    setPairs(list);
    return list;
  }, []);

  useEffect(() => {
    refreshPairs();
    const onChanged = () => refreshPairs();
    window.addEventListener('qrshare:pairs-changed', onChanged);
    return () => window.removeEventListener('qrshare:pairs-changed', onChanged);
  }, [refreshPairs]);

  useEffect(() => {
    if (!socket || !isConnected) {
      setOnline({});
      joinedRef.current = new Set();
      return undefined;
    }

    const joinMissing = () => {
      for (const p of pairsRef.current) {
        if (!joinedRef.current.has(p.pairId)) {
          joinedRef.current.add(p.pairId);
          socket.emit('pair-join', { pairId: p.pairId });
        }
      }
    };
    refreshPairs().then(() => joinMissing());

    const onPairsChanged = () => {
      refreshPairs().then(() => joinMissing());
    };
    window.addEventListener('qrshare:pairs-changed', onPairsChanged);

    const onPresence = ({ pairId, online: isOnline }) => {
      if (typeof pairId !== 'string') return;
      setOnline((prev) => ({ ...prev, [pairId]: !!isOnline }));
    };

    const onSignal = ({ pairId, signal }) => {
      if (!signal || typeof signal !== 'object') return;
      if (signal.type === 'offer') {
        const record = pairsRef.current.find((p) => p.pairId === pairId);
        if (!record) return;
        signalBufferRef.current = { sessionId: signal.sessionId, items: [] };
        // Ignore offers while a session is already open; Home clears after session ends.
        setIncomingOffer((current) => current || { record, signal });
        return;
      }
      // Buffer non-offer signals that arrive before the session hook is mounted.
      if (
        signalBufferRef.current.sessionId &&
        signal.sessionId === signalBufferRef.current.sessionId &&
        signalBufferRef.current.items.length < 100
      ) {
        signalBufferRef.current.items.push(signal);
      }
    };

    socket.on('pair-presence', onPresence);
    socket.on('pair-signal', onSignal);

    return () => {
      window.removeEventListener('qrshare:pairs-changed', onPairsChanged);
      socket.off('pair-presence', onPresence);
      socket.off('pair-signal', onSignal);
    };
  }, [socket, isConnected, refreshPairs]);

  const removePair = useCallback(
    async (pairId) => {
      await deletePair(pairId);
      setPairs((prev) => prev.filter((p) => p.pairId !== pairId));
      joinedRef.current.delete(pairId);
      setOnline((prev) => ({ ...prev, [pairId]: false }));
      if (socket) socket.emit('pair-leave', { pairId });
    },
    [socket]
  );

  const clearIncomingOffer = useCallback(() => setIncomingOffer(null), []);
  const resetSignalBuffer = useCallback(() => {
    signalBufferRef.current = { sessionId: null, items: [] };
  }, []);

  return {
    pairs,
    online,
    incomingOffer,
    signalBufferRef,
    clearIncomingOffer,
    resetSignalBuffer,
    refreshPairs,
    removePair
  };
}
