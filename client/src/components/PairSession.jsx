import React, { useEffect, useRef } from 'react';
import { X, Smartphone } from 'lucide-react';
import { useWebRTC } from '../hooks/useWebRTC.js';
import { TransferView } from './TransferView.jsx';

/**
 * A session between two already-paired devices (no QR needed).
 * Outgoing: we open the connection. Incoming: we answer the buffered offer.
 */
export function PairSession({ socket, record, initialSignal, initialBuffer = null, onClose }) {
  const rtc = useWebRTC({
    socket,
    mode: 'pair',
    pair: record,
    initialSignal,
    initialBuffer
  });
  const startedRef = useRef(false);
  const { connect } = rtc;

  useEffect(() => {
    if (!initialSignal && !startedRef.current) {
      startedRef.current = true;
      connect();
    }
  }, [initialSignal, connect]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-lg bg-ink text-paper flex items-center justify-center shadow-hard-sm">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <p className="eyebrow">Saved device</p>
            <h2 className="mt-1 font-display text-3xl leading-none break-words">{record.label}</h2>
            <p className="mt-1 text-xs text-ink-soft">
              Paired device · one-tap transfer
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="btn-outline !py-2 !px-3 !text-xs"
        >
          <X className="w-3.5 h-3.5" /> Close
        </button>
      </div>

      <TransferView rtc={rtc} pairMode allowPairing={false} />
    </div>
  );
}
