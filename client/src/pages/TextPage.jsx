import React, { useState } from 'react';
import { Copy, Check, ArrowLeft } from 'lucide-react';

/**
 * Offline text/link view decoded from the URL fragment (#t=...).
 * The fragment never reaches the server.
 */
export function TextPage({ text }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (text == null) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-5 pt-4">
      <div className="text-center space-y-3">
        <p className="eyebrow flex items-center justify-center gap-2">
          <span className="inline-block w-6 h-px bg-ink" />
          Shared text / link
          <span className="inline-block w-6 h-px bg-ink" />
        </p>
        <h1 className="font-display text-4xl leading-[0.95]">Scanned from QR</h1>
      </div>

      <div className="surface-card p-5 space-y-4">
        {text == null ? (
          <p className="text-sm text-accent-deep">This QR text link is invalid or corrupted.</p>
        ) : (
          <>
            <p className="text-sm text-ink whitespace-pre-wrap break-words max-h-80 overflow-y-auto rounded-lg bg-paper border border-ink/15 p-4 leading-relaxed">
              {text}
            </p>
            <button type="button" onClick={copy} className="w-full btn-ink !py-2.5 !text-xs">
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied!' : 'Copy text'}
            </button>
          </>
        )}
      </div>

      <div className="text-center">
        <a
          href="/app"
          className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-accent hover:text-accent-deep font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Send a file or text with QRShare
        </a>
      </div>
    </div>
  );
}
