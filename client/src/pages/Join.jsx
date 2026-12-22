import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, AlertCircle, ArrowLeft } from 'lucide-react';
import { useSocket } from '../hooks/useSocket.js';
import { useWebRTC } from '../hooks/useWebRTC.js';
import { TransferView } from '../components/TransferView.jsx';

/**
 * Guest page: opened by scanning the sender's QR (/receive/:roomId).
 * Joins the room, opens the WebRTC connection, and can both send and receive.
 */
export function Join({ roomId }) {
  const { socket, isConnected } = useSocket();
  const rtc = useWebRTC({ socket, mode: 'room', roomId, role: 'guest' });
  const { connect, peerStatus } = rtc;
  const [joined, setJoined] = useState(false);
  const [serverError, setServerError] = useState(null);
  const attemptsRef = useRef(0);
  const wasReadyRef = useRef(false);

  useEffect(() => {
    if (!socket || !roomId) return undefined;
    let cancelled = false;
    let retryTimer = null;

    const join = () => {
      if (cancelled || !isConnected) return;
      socket.emit('join-room', { roomId, role: 'guest' });
    };

    const onJoined = () => {
      setJoined(true);
      setServerError(null);
      attemptsRef.current = 0;
    };
    const onError = ({ message } = {}) => {
      if (cancelled) return;
      const text = message || 'Could not join this room';
      if (/does not exist/i.test(text) && attemptsRef.current < 10) {
        attemptsRef.current += 1;
        setServerError('Waiting for the sender to come online…');
        retryTimer = setTimeout(join, 1500);
        return;
      }
      setJoined(false);
      setServerError(text);
    };
    const onDisconnect = () => setJoined(false);

    if (isConnected) join();
    socket.on('room-joined', onJoined);
    socket.on('error-msg', onError);
    socket.on('disconnect', onDisconnect);

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      socket.off('room-joined', onJoined);
      socket.off('error-msg', onError);
      socket.off('disconnect', onDisconnect);
    };
  }, [socket, isConnected, roomId]);

  useEffect(() => {
    const ready = joined && isConnected;
    const becameReady = ready && !wasReadyRef.current;
    wasReadyRef.current = ready;
    if (becameReady && peerStatus !== 'connected') {
      connect();
    }
  }, [joined, isConnected, connect, peerStatus]);

  const waiting = serverError && /Waiting/.test(serverError);

  return (
    <div className="max-w-2xl mx-auto space-y-6 pt-1">
      <div className="space-y-2">
        <p className="eyebrow">Device connection</p>
        <h1 className="font-display text-3xl sm:text-4xl leading-tight">
          {joined ? (
            <>
              You’re <span className="text-accent">connected.</span>
            </>
          ) : (
            <>
              Connecting<span className="text-accent">…</span>
            </>
          )}
        </h1>
        <p className="text-sm text-ink-soft max-w-xl leading-relaxed">
          Send files or a message below — or wait for the other device to send something. Your
          files go straight between the two devices.
        </p>
      </div>

      {serverError && !joined ? (
        <div className="surface-card p-8 text-center space-y-4">
          {waiting ? (
            <RefreshCw className="w-7 h-7 animate-spin text-accent mx-auto" />
          ) : (
            <AlertCircle className="w-7 h-7 text-accent-deep mx-auto" />
          )}
          <p className="text-sm text-ink font-semibold">{serverError}</p>
          <p className="text-xs text-ink-soft leading-relaxed">
            {waiting
              ? 'The sender’s room will appear here automatically once they are online.'
              : 'Ask the sender to create a fresh QR code and scan it again.'}
          </p>
          <a href="/app" className="btn-outline !py-2 !px-3 !text-xs inline-flex">
            <ArrowLeft className="w-3.5 h-3.5" /> Open home page
          </a>
        </div>
      ) : (
        <TransferView rtc={rtc} allowPairing />
      )}
    </div>
  );
}
