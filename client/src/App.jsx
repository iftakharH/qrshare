import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { decodeTextFragment } from './lib/crypto.js';

const Landing = lazy(() => import('./pages/Landing.jsx').then((m) => ({ default: m.Landing })));
const Home = lazy(() => import('./pages/Home.jsx').then((m) => ({ default: m.Home })));
const Join = lazy(() => import('./pages/Join.jsx').then((m) => ({ default: m.Join })));
const TextPage = lazy(() => import('./pages/TextPage.jsx').then((m) => ({ default: m.TextPage })));
const LegalPage = lazy(() => import('./pages/Legal.jsx').then((m) => ({ default: m.LegalPage })));

function PageLoader() {
  return (
    <div className="min-h-screen bg-paper flex items-center justify-center">
      <div className="flex items-center gap-3 text-ink-soft">
        <span className="w-4 h-4 rounded-full border-2 border-ink/20 border-t-accent animate-spin" />
        <span className="font-mono text-[10px] uppercase tracking-[0.18em]">Loading QRShare…</span>
      </div>
    </div>
  );
}

const LEGAL_ROUTES = {
  '/terms': 'terms',
  '/privacy': 'privacy',
  '/cookies': 'cookies',
  '/contact': 'contact'
};

function readLocation() {
  return { path: window.location.pathname, hash: window.location.hash };
}

function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="inline-flex items-center justify-center w-9 h-9 bg-ink text-paper rounded-[6px] border border-ink shadow-hard-sm group-hover:-translate-y-0.5 transition-transform">
        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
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
        <span className="mt-1 font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
          Transfer
        </span>
      </span>
    </span>
  );
}

export default function App() {
  const [loc, setLoc] = useState(readLocation);
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    const onPop = () => setLoc(readLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const navigate = (to) => {
    window.history.pushState({}, '', to);
    setLoc(readLocation());
  };

  const normalizedPath = loc.path.replace(/\/+$/, '') || '/';
  const textMatch = /^#t=(.+)$/.exec(loc.hash || '');
  const textRoute = !!textMatch;
  const textValue = textMatch ? decodeTextFragment(textMatch[1]) : null;
  const isLanding = !textRoute && normalizedPath === '/';
  const isReceiver = normalizedPath.startsWith('/receive/');
  const isAppHome = !textRoute && normalizedPath === '/app';
  const legalType = textRoute ? null : LEGAL_ROUTES[normalizedPath] || null;
  const roomId = isReceiver ? normalizedPath.slice('/receive/'.length).split('/')[0] : null;

  const install = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {
      // ignore
    }
    setInstallPrompt(null);
  };

  if (isLanding) {
    return (
      <Suspense fallback={<PageLoader />}>
        <Landing
          onOpenApp={() => navigate('/app')}
          installPrompt={installPrompt}
          onInstall={install}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col justify-between selection:bg-accent selection:text-surface">
      <header className="sticky top-0 z-40 bg-paper/90 backdrop-blur-sm border-b border-ink/10">
        <div className="max-w-6xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <a
            href="/app"
            onClick={(e) => {
              e.preventDefault();
              navigate('/app');
            }}
            className="group flex-shrink-0"
          >
            <BrandMark />
          </a>

          <nav className="hidden min-[720px]:flex items-center gap-7 text-sm font-medium text-ink-soft">
            <a className="hover:text-ink transition-colors" href="/app#transfer">Transfer</a>
            <a className="hover:text-ink transition-colors" href="/app#devices">Devices</a>
            <a className="hover:text-ink transition-colors" href="/app#activity">Activity</a>
          </nav>

          <div className="flex items-center gap-2.5">
            {installPrompt && (
              <button type="button" onClick={install} className="btn-ink !px-3.5 !py-2 !text-xs">
                <Download className="w-3.5 h-3.5" />
                <span>Install app</span>
              </button>
            )}
            {isAppHome && (
              <a
                href="/#how"
                className="hidden sm:inline-flex text-sm font-medium text-ink-soft hover:text-ink transition-colors"
              >
                How it works
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <Suspense
          fallback={
            <div className="py-24 flex items-center justify-center gap-3 text-ink-soft">
              <span className="w-4 h-4 rounded-full border-2 border-ink/20 border-t-accent animate-spin" />
              <span className="font-mono text-[10px] uppercase tracking-[0.18em]">Loading…</span>
            </div>
          }
        >
          {textRoute ? (
            <TextPage text={textValue} />
          ) : legalType ? (
            <LegalPage type={legalType} />
          ) : isReceiver && roomId ? (
            <Join roomId={roomId} />
          ) : (
            <Home />
          )}
        </Suspense>
      </main>

      <footer className="border-t border-ink/10 py-5 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted">
          <span>© 2027 QRShare</span>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <a className="hover:text-ink transition-colors" href="/#how">How it works</a>
            <a className="hover:text-ink transition-colors" href="/terms">Terms</a>
            <a className="hover:text-ink transition-colors" href="/privacy">Privacy</a>
            <a className="hover:text-ink transition-colors" href="/cookies">Cookies</a>
            <a className="hover:text-ink transition-colors" href="/contact">Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
