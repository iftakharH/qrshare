import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, QrCode } from 'lucide-react';

export function QRDisplay({
  value,
  title = 'Scan to connect',
  subtitle = 'Use the other device’s camera — phone or webcam. Either device can send once connected.',
  badge = 'Connect a device',
  copyLabel = 'Copy Connection Link'
}) {
  const canvasRef = useRef(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!canvasRef.current || !value) return;
    QRCode.toCanvas(
      canvasRef.current,
      value,
      {
        width: 232,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#191813', light: '#FFFFFF' }
      },
      (err) => {
        if (err) console.error('Failed to render QR Code:', err);
      }
    );
  }, [value]);

  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable (http / permissions); ignore silently.
    }
  };

  return (
    <div className="surface-card p-4 sm:p-5 relative overflow-hidden">
      <div className="flex items-center justify-between gap-x-3 gap-y-1 flex-wrap">
        <span className="eyebrow inline-flex items-center gap-1.5">
          <QrCode className="w-3.5 h-3.5 text-accent" /> {badge}
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-moss whitespace-nowrap">
          <span className="dot-live text-moss" /> live room
        </span>
      </div>

      <div className="mt-4 text-center">
        <h3 className="font-display text-[1.7rem] leading-none">{title}</h3>
        <p className="mt-2 text-xs text-ink-soft max-w-xs mx-auto leading-relaxed">{subtitle}</p>
      </div>

      <div className="mt-5 flex justify-center">
        <div className="relative bg-white border border-ink p-2.5 rounded-md shadow-hard-sm max-w-full">
          <span className="absolute -top-px -left-px w-4 h-4 border-t-2 border-l-2 border-accent" />
          <span className="absolute -top-px -right-px w-4 h-4 border-t-2 border-r-2 border-accent" />
          <span className="absolute -bottom-px -left-px w-4 h-4 border-b-2 border-l-2 border-accent" />
          <span className="absolute -bottom-px -right-px w-4 h-4 border-b-2 border-r-2 border-accent" />
          {value ? (
            <canvas
              ref={canvasRef}
              role="img"
              aria-label="QR code"
              className="rounded-[2px] block w-full max-w-[216px] h-auto"
            />
          ) : (
            <div className="w-[216px] h-[216px] flex items-center justify-center text-xs text-muted">
              Generating secure link…
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={copy}
        disabled={!value}
        className="mt-5 w-full btn-outline !py-2.5 !text-xs"
      >
        {copied ? (
          <>
            <Check className="w-4 h-4 text-moss" />
            <span className="text-moss font-semibold">Link Copied!</span>
          </>
        ) : (
          <>
            <Copy className="w-4 h-4" />
            <span>{copyLabel}</span>
          </>
        )}
      </button>
    </div>
  );
}
