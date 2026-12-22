import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  ArrowUpRight,
  Download,
  Lock,
  Check,
  Plus,
  Smartphone,
  Laptop,
  ImageUp
} from 'lucide-react';

const TICKER_ITEMS = [
  'Direct device-to-device',
  'End-to-end encrypted',
  'No accounts',
  'No cloud copy',
  'Resume on drops',
  'Pair once — one-tap after',
  'Phone ↔ PC',
  'Text & links too',
  '2 GB per file',
  'Installable app'
];

const STEPS = [
  {
    label: 'Scan the QR',
    title: 'Point. Scan. Connected.',
    body: 'Open QRShare on one device and scan its QR code with the other. On a PC, the same scanner uses your webcam — or you upload a screenshot of the QR code. No app store, no signup.'
  },
  {
    label: 'Send anything',
    title: 'Files, folders of files, or a link.',
    body: 'Queue up to 100 files (2 GB each) or send text and links. Either side can send on the same connection — phone to PC, PC to phone, both at once.'
  },
  {
    label: 'Verify & go',
    title: 'Compare 6 digits. That’s the whole setup.',
    body: 'Both devices show the same code derived from the encrypted connection. Pair once and next time you just tap the device in “My Devices”.'
  }
];

const FEATURES = [
  {
    no: '01',
    title: 'Two-way by design',
    body: 'Whoever scans the QR can send, too. One room covers phone → PC, PC → phone, and both at once.',
    span: 'md:col-span-3',
    dark: true
  },
  {
    no: '02',
    title: 'Big files, streamed to disk',
    body: 'Chunks go straight to the browser’s private file system — no 2 GB blob sitting in phone memory. Speed, progress and time left included.',
    span: 'md:col-span-3'
  },
  {
    no: '03',
    title: 'Resumes after drops',
    body: 'Receiver reports its byte offset; sender picks up from there.',
    span: 'md:col-span-2'
  },
  {
    no: '04',
    title: 'Pair once',
    body: 'Save a device; it shows online in My Devices for one-tap sending.',
    span: 'md:col-span-2'
  },
  {
    no: '05',
    title: 'Text & links',
    body: 'Send notes over the channel, or embed short text inside a QR.',
    span: 'md:col-span-2'
  },
  {
    no: '06',
    title: 'Any camera. Or no camera.',
    body: 'Phone camera, PC webcam, or upload a QR screenshot. Works across Chrome, Edge, Firefox and Safari.',
    span: 'md:col-span-3'
  },
  {
    no: '07',
    title: 'Installs like an app',
    body: 'Add to home screen for an offline shell, and share files into QRShare from the system share menu on Chrome.',
    span: 'md:col-span-3'
  }
];

const FAQS = [
  {
    q: 'Is QRShare really free?',
    a: 'Yes — it is completely free. No accounts, no ads, no paid plans.'
  },
  {
    q: 'Do I need to install an app?',
    a: 'No. It works right in your browser. You can optionally install it for a home-screen icon and the share menu.'
  },
  {
    q: 'How do files move without being uploaded?',
    a: 'Your two devices connect directly and send files straight to each other. Nothing is stored on our servers.'
  },
  {
    q: 'Can I scan QR codes with my PC?',
    a: 'Yes. Use your webcam, or upload a screenshot of the QR code instead.'
  },
  {
    q: 'Will it work on mobile data?',
    a: 'Usually, yes. If your mobile network blocks the connection, put both devices on the same Wi-Fi.'
  },
  {
    q: 'What are the limits?',
    a: 'Up to 2 GB per file, 100 files at a time, and rooms close after 30 minutes of inactivity.'
  },
  {
    q: 'Which devices and browsers work?',
    a: 'Phones, tablets and computers with a modern browser such as Chrome, Edge, Firefox or Safari.'
  }
];

function useReveal() {
  useEffect(() => {
    const elements = Array.from(document.querySelectorAll('[data-reveal]'));
    if (!elements.length) return undefined;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      for (const el of elements) el.classList.add('is-in');
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, []);
}

function Brand({ compact = false }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        className={`inline-flex items-center justify-center bg-ink text-paper rounded-[6px] border border-ink shadow-hard-sm ${
          compact ? 'w-8 h-8' : 'w-9 h-9'
        }`}
      >
        <svg viewBox="0 0 24 24" className={compact ? 'w-4 h-4' : 'w-5 h-5'} fill="none" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" stroke="currentColor" strokeWidth="2" />
          <rect x="14" y="3" width="7" height="7" stroke="currentColor" strokeWidth="2" />
          <rect x="3" y="14" width="7" height="7" stroke="currentColor" strokeWidth="2" />
          <rect x="14" y="14" width="3" height="3" fill="currentColor" />
          <rect x="18" y="15" width="3" height="3" fill="currentColor" />
          <rect x="14" y="19" width="3" height="2" fill="currentColor" />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-[17px] font-bold tracking-tight text-ink">
          QRShare<span className="text-accent">.</span>
        </span>
        {!compact && (
          <span className="mt-1 font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
            File transfer
          </span>
        )}
      </span>
    </span>
  );
}

function StepVisual({ step }) {
  if (step === 0) {
    return (
      <div key="s0" className="panel-in h-full flex flex-col justify-between gap-5">
        <div className="flex items-center justify-between">
          <span className="eyebrow">Camera feed — any device</span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-moss uppercase tracking-widest">
            <span className="dot-live text-moss" /> scanning
          </span>
        </div>
        <div className="relative mx-auto w-44 h-44 bg-white border border-ink rounded-lg p-3 shadow-hard-sm">
          <div className="grid grid-cols-7 grid-rows-7 gap-1 w-full h-full">
            {[
              '1110111',
              '1010101',
              '1110111',
              '0001010',
              '1101111',
              '1010010',
              '1110111'
            ]
              .join('')
              .split('')
              .map((on, i) => (
                <span key={i} className={on === '1' ? 'bg-ink rounded-[1px]' : ''} />
              ))}
          </div>
          <span className="scanline" />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="kbd-stamp inline-flex items-center gap-1.5">
            <Smartphone className="w-3 h-3" /> Phone camera
          </span>
          <span className="kbd-stamp inline-flex items-center gap-1.5">
            <Laptop className="w-3 h-3" /> PC webcam
          </span>
          <span className="kbd-stamp inline-flex items-center gap-1.5">
            <ImageUp className="w-3 h-3" /> QR screenshot
          </span>
        </div>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div key="s1" className="panel-in h-full flex flex-col justify-between gap-5">
        <div className="flex items-center justify-between">
          <span className="eyebrow">Outgoing batch — preview</span>
          <span className="font-mono text-[10px] text-muted">3 files · 891 MB</span>
        </div>
        <div className="space-y-4">
          {[
            { name: 'holiday-video.mp4', meta: '842 MB · 72% · 3.1 MB/s', pct: 72 },
            { name: 'contract.pdf', meta: '1.2 MB · done', pct: 100, done: true },
            { name: 'photos.zip', meta: '48 MB · 45% · ~12s left', pct: 45 }
          ].map((row) => (
            <div key={row.name} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-semibold text-ink min-w-0">
                  <span
                    className={`inline-block w-2 h-2 rounded-[2px] border border-ink ${
                      row.done ? 'bg-moss' : 'bg-accent'
                    }`}
                  />
                  <span className="truncate">{row.name}</span>
                </span>
                <span className="font-mono text-[10px] text-muted flex-shrink-0">{row.meta}</span>
              </div>
              <div className="h-2 rounded-sm border border-ink/20 bg-paper overflow-hidden">
                <div
                  className={`h-full ${row.done ? 'bg-moss' : 'bg-accent bar-striped'}`}
                  style={{ width: `${row.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="font-mono text-[10px] text-muted">
          Illustration of the transfer view — not live data.
        </p>
      </div>
    );
  }
  return (
    <div key="s2" className="panel-in h-full flex flex-col justify-between gap-5">
      <div className="flex items-center justify-between">
        <span className="eyebrow">Handshake complete</span>
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-moss uppercase tracking-widest">
          <span className="dot-live text-moss" /> connected
        </span>
      </div>
      <div className="rounded-xl border border-ink bg-paper p-5 text-center shadow-hard-sm">
        <p className="eyebrow">Compare this code on both devices</p>
        <p className="mt-2 font-mono text-4xl font-bold tracking-[0.28em] text-ink">482913</p>
      </div>
      <ul className="space-y-2 text-sm text-ink-soft">
        {[
          'Code derived from your encrypted connection',
          'Pair saved locally — future sends are one tap',
          'Nothing stored on the server'
        ].map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Check className="w-4 h-4 text-moss mt-0.5 flex-shrink-0" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <div className="self-start -rotate-2 border-2 border-accent text-accent px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] font-bold">
        Paired ✓
      </div>
    </div>
  );
}

export function Landing({ onOpenApp, installPrompt, onInstall }) {
  useReveal();
  const [step, setStep] = useState(0);
  const canvasRef = useRef(null);

  const handleTabKeyDown = (event) => {
    let next = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (step + 1) % STEPS.length;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (step - 1 + STEPS.length) % STEPS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = STEPS.length - 1;
    if (next === null) return;
    event.preventDefault();
    setStep(next);
    const el = document.getElementById(`how-tab-${next}`);
    if (el) el.focus();
  };

  useEffect(() => {
    if (!canvasRef.current) return;
    const target = `${window.location.origin}/app`;
    QRCode.toCanvas(
      canvasRef.current,
      target,
      {
        width: 144,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#191813', light: '#FFFFFF' }
      },
      () => {}
    );
  }, []);

  return (
    <div className="min-h-screen bg-paper text-ink">
      {/* ticker */}
      <div className="marquee bg-ink text-paper border-b border-ink select-none" aria-hidden="true">
        <div className="marquee-track py-2">
          {[0, 1].map((copy) => (
            <div key={copy} className="flex items-center shrink-0" aria-hidden={copy === 1}>
              {TICKER_ITEMS.map((item) => (
                <span
                  key={`${copy}-${item}`}
                  className="font-mono text-[10px] uppercase tracking-[0.2em] px-5 whitespace-nowrap flex items-center gap-5"
                >
                  {item}
                  <span className="text-accent">✦</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* nav */}
      <header className="sticky top-0 z-40 bg-paper/90 backdrop-blur-sm border-b border-ink/15">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            aria-label="QRShare home"
          >
            <Brand />
          </a>
          <nav className="hidden md:flex items-center gap-7 font-mono text-[11px] uppercase tracking-[0.15em] text-ink-soft">
            <a className="hover:text-accent transition-colors" href="#how">How it works</a>
            <a className="hover:text-accent transition-colors" href="#features">Features</a>
            <a className="hover:text-accent transition-colors" href="#privacy">Privacy</a>
            <a className="hover:text-accent transition-colors" href="#faq">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={onInstall}
                className="hidden sm:inline-flex btn-quiet !py-2 !text-xs"
              >
                <Download className="w-3.5 h-3.5" /> Install
              </button>
            )}
            <button type="button" onClick={onOpenApp} className="btn-ink !px-4 !py-2 !text-xs">
              Open the app <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* hero */}
        <section className="relative overflow-hidden border-b border-ink/15">
          <div className="absolute inset-0 blueprint opacity-40 pointer-events-none" />
          <div className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-12 sm:pt-16 pb-14 sm:pb-20 grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
            <div>
              <p className="eyebrow flex items-center gap-2">
                <span className="inline-block w-6 h-px bg-ink" />
                Instant cross-device transfer
              </p>
              <h1 className="mt-5 font-display text-[2.65rem] sm:text-[4rem] lg:text-[4.8rem] leading-[0.98]">
                Send it across.
                <br />
                <span className="text-accent">Don’t upload it.</span>
              </h1>
              <p className="mt-6 text-base sm:text-lg text-ink-soft leading-relaxed max-w-xl">
                QRShare moves files and links straight between your phone and computer over an
                encrypted connection. Scan once, pick a file, done — no account, no app
                store, and no cloud copy left behind.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row gap-3">
                <button type="button" onClick={onOpenApp} className="btn-accent !py-3.5 !px-6 !text-base">
                  Start a transfer <ArrowRight className="w-4 h-4" />
                </button>
                <a href="#how" className="btn-outline !py-3.5 !px-6 !text-base">
                  See how it works
                </a>
              </div>
              <dl className="mt-10 grid grid-cols-3 max-w-md border-t border-ink/15 pt-5 gap-4">
                {[
                  ['2 GB', 'per file'],
                  ['100', 'files a batch'],
                  ['$0', 'no account']
                ].map(([value, label]) => (
                  <div key={label}>
                    <dt className="font-mono text-xl font-bold text-ink">{value}</dt>
                    <dd className="mt-0.5 text-[11px] text-muted">{label}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* hero card with real QR */}
            <div className="relative max-w-md w-full mx-auto lg:mx-0 lg:justify-self-end">
              <div className="absolute -top-3 -right-2 rotate-3 bg-sun border border-ink px-3 py-1 font-mono text-[10px] uppercase tracking-[0.15em] shadow-hard-sm z-10">
                This QR is real — try it
              </div>
              <div className="surface-card p-5 sm:p-6 shadow-hard transition-transform duration-300 lg:-rotate-1 lg:hover:rotate-0">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
                  <span>Device handshake</span>
                  <span className="inline-flex items-center gap-1.5 text-moss">
                    <span className="dot-live text-moss" /> ready
                  </span>
                </div>
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-4 text-center sm:text-left">
                  <div className="bg-white p-2 border border-ink rounded-md shadow-hard-sm flex-shrink-0 self-center">
                    <canvas
                      ref={canvasRef}
                      role="img"
                      aria-label="QR code that opens QRShare"
                      className="block w-40 h-40 sm:w-36 sm:h-36"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-3xl leading-none">
                      Scan to
                      <br />
                      <em className="text-accent">connect</em>
                    </p>
                    <p className="mt-2 text-xs text-ink-soft leading-relaxed">
                      Point your phone camera at this code to open QRShare instantly on this
                      network.
                    </p>
                  </div>
                </div>
                <div className="mt-5 border-t border-dashed border-ink/25 pt-4">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
                    <span>This device</span>
                    <span>Their device</span>
                  </div>
                  <div className="relative mt-2 h-9 rounded-md border border-ink/20 bg-paper/70 overflow-hidden">
                    <div className="absolute inset-x-4 top-1/2 border-t border-dashed border-ink/30" />
                    <span className="packet" style={{ animationDelay: '0s' }} />
                    <span className="packet" style={{ animationDelay: '0.9s' }} />
                    <span className="packet" style={{ animationDelay: '1.8s' }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" /> End-to-end encrypted
                    </span>
                    <span>peer → peer</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* interactive how it works */}
        <section id="how" className="border-b border-ink/15">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
            <div className="max-w-2xl reveal" data-reveal>
              <p className="eyebrow">01 — How it works</p>
              <h2 className="mt-3 font-display text-4xl sm:text-5xl leading-[0.95] tracking-[-0.01em]">
                Three steps between two devices.
                <em className="text-accent"> Zero detours.</em>
              </h2>
              <p className="mt-4 text-ink-soft leading-relaxed">
                Pick a step — the picture changes with it. This is the whole flow, nothing
                hidden behind a login screen.
              </p>
            </div>

            <div className="mt-10 grid md:grid-cols-[0.92fr_1.08fr] gap-6 items-stretch">
              <div
                className="flex flex-col gap-3"
                role="tablist"
                aria-label="How QRShare works"
                onKeyDown={handleTabKeyDown}
              >
                {STEPS.map((s, i) => {
                  const active = step === i;
                  return (
                    <button
                      key={s.label}
                      id={`how-tab-${i}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls="how-panel"
                      tabIndex={active ? 0 : -1}
                      onClick={() => setStep(i)}
                      className={`text-left rounded-xl border p-5 transition-all duration-200 ${
                        active
                          ? 'bg-ink text-paper border-ink shadow-hard -translate-y-0.5'
                          : 'bg-surface text-ink border-ink/15 hover:border-ink/60'
                      }`}
                    >
                      <span
                        className={`font-mono text-[10px] uppercase tracking-[0.18em] ${
                          active ? 'text-sun' : 'text-muted'
                        }`}
                      >
                        Step 0{i + 1} — {s.label}
                      </span>
                      <span className="mt-1.5 block font-display text-2xl sm:text-[1.7rem] leading-tight">
                        {s.title}
                      </span>
                      {active && (
                        <span className="mt-2 block text-sm leading-relaxed opacity-80">
                          {s.body}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                id="how-panel"
                className="surface-card p-5 sm:p-7 min-h-[360px] flex flex-col"
                role="tabpanel"
                aria-labelledby={`how-tab-${step}`}
              >
                <StepVisual step={step} />
              </div>
            </div>
          </div>
        </section>

        {/* features */}
        <section id="features" className="border-b border-ink/15">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 reveal" data-reveal>
              <div className="max-w-xl">
                <p className="eyebrow">02 — What’s inside</p>
                <h2 className="mt-3 font-display text-4xl sm:text-5xl leading-[0.95] tracking-[-0.01em]">
                  Small tool. <em className="text-accent">Serious plumbing.</em>
                </h2>
              </div>
              <p className="text-sm text-ink-soft max-w-xs leading-relaxed">
                Everything here exists so a transfer either works the first time, or recovers
                cleanly when the network misbehaves.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-6 gap-4">
              {FEATURES.map((f, i) => (
                <article
                  key={f.no}
                  data-reveal
                  style={{ '--reveal-delay': `${i * 60}ms` }}
                  className={`reveal rounded-xl border p-5 sm:p-6 transition-all duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 ${
                    f.dark
                      ? 'bg-ink text-paper border-ink shadow-hard hover:shadow-hard-lg'
                      : 'bg-surface border-ink/15 shadow-hard-sm hover:shadow-hard hover:border-ink'
                  } ${f.span}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-[10px] uppercase tracking-[0.2em] ${
                        f.dark ? 'text-sun' : 'text-muted'
                      }`}
                    >
                      {f.no}
                    </span>
                    {f.dark && (
                      <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.15em]">
                        <Smartphone className="w-3.5 h-3.5" />
                        <span className="text-accent">↔</span>
                        <Laptop className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <h3 className="mt-4 font-display text-2xl leading-tight">{f.title}</h3>
                  <p className={`mt-2 text-sm leading-relaxed ${f.dark ? 'text-paper/75' : 'text-ink-soft'}`}>
                    {f.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* privacy receipt */}
        <section id="privacy" className="border-b border-ink/15 relative overflow-hidden">
          <div className="absolute inset-0 blueprint opacity-30 pointer-events-none" />
          <div className="relative max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24 grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
            <div data-reveal className="reveal">
              <p className="eyebrow">03 — Privacy by architecture</p>
              <h2 className="mt-3 font-display text-4xl sm:text-5xl leading-[0.95] tracking-[-0.01em]">
                A private pipe,
                <br />
                <em className="text-accent">not a cloud drive.</em>
              </h2>
              <p className="mt-5 text-ink-soft leading-relaxed max-w-xl">
                QRShare doesn’t store your files. The server introduces the two devices and
                gets out of the way — no database, no account system, no cloud copy to leak.
              </p>
              <ul className="mt-7 space-y-3">
                {[
                  'File bytes and text travel directly between the two browsers over an encrypted connection',
                  'The server only helps the two devices find each other — nothing is stored',
                  'Compare the 6-digit code derived from both devices’ encrypted connection',
                  'Saved devices and history stay on your device and can be cleared anytime',
                  'Rooms are disposable and expire after 30 minutes of inactivity',
                  'Free to use — no accounts, no tracking, no paid tiers'
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-ink-soft">
                    <span className="mt-1.5 inline-block w-2 h-2 rounded-[2px] bg-accent border border-ink flex-shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* receipt card */}
            <div data-reveal className="reveal lg:justify-self-end w-full max-w-sm">
              <div className="bg-surface border border-ink shadow-hard rounded-md p-6 rotate-1 hover:rotate-0 transition-transform duration-300">
                <div className="flex items-center justify-between border-b border-dashed border-ink/30 pb-3">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
                    Transmission receipt
                  </span>
                  <span className="font-mono text-[10px] text-muted">#00482</span>
                </div>
                <dl className="mt-4 space-y-3 text-xs">
                  {[
                    ['From', 'this device'],
                    ['To', 'their browser'],
                    ['Route', 'Encrypted, direct'],
                    ['Server saw', 'room ID + signaling only'],
                    ['Server stored', 'nothing']
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-4">
                      <dt className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
                        {k}
                      </dt>
                      <dd className="text-right font-medium text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-5 border-t border-dashed border-ink/30 pt-4 text-center">
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                    Verification code
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em]">482913</p>
                </div>
                <div className="mt-5 flex items-center justify-between">
                  <span className="font-mono text-[10px] text-muted">zero uploads</span>
                  <span className="-rotate-2 border-2 border-moss text-moss px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em]">
                    Paired
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24 grid lg:grid-cols-[0.8fr_1.2fr] gap-10">
            <div data-reveal className="reveal">
              <p className="eyebrow">04 — Good questions</p>
              <h2 className="mt-3 font-display text-4xl sm:text-5xl leading-[0.95] tracking-[-0.01em]">
                Asked before
                <br />
                <em className="text-accent">you had to.</em>
              </h2>
              <p className="mt-4 text-sm text-ink-soft leading-relaxed max-w-xs">
                Still curious? The legal pages cover the formal details.
              </p>
            </div>
            <div data-reveal className="reveal divide-y divide-ink/15 border-y border-ink/15">
              {FAQS.map(({ q, a }) => (
                <details key={q} className="group py-4">
                  <summary className="flex items-center justify-between gap-4 cursor-pointer text-base sm:text-lg font-semibold text-ink hover:text-accent transition-colors">
                    <span>{q}</span>
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-ink/25 group-open:bg-ink group-open:text-paper group-open:border-ink transition-colors flex-shrink-0">
                      <Plus className="w-3.5 h-3.5 transition-transform group-open:rotate-45" />
                    </span>
                  </summary>
                  <p className="pt-3 pr-8 text-sm text-ink-soft leading-relaxed">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-paper border-t border-ink/15">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <Brand compact />
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted text-center">
              © 2027 QRShare — simple, private file transfer
            </p>
            <button
              type="button"
              onClick={onOpenApp}
              className="text-accent hover:text-accent-deep font-mono text-[10px] uppercase tracking-[0.12em] font-semibold inline-flex items-center gap-1"
            >
              Open app <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-soft border-t border-ink/10 pt-4"
          >
            <a className="hover:text-accent" href="#how">How it works</a>
            <a className="hover:text-accent" href="/terms">Terms</a>
            <a className="hover:text-accent" href="/privacy">Privacy</a>
            <a className="hover:text-accent" href="/cookies">Cookies</a>
            <a className="hover:text-accent" href="/contact">Contact</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
