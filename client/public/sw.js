/* QRShare service worker: offline shell + Web Share Target handoff. */
const VERSION = 'qrshare-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const INBOX_DB = 'qrshare-inbox';
const INBOX_STORE = 'inbox';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(['/', '/app', '/index.html', '/manifest.webmanifest']))
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('qrshare-') && key !== SHELL_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

function storeShared(request) {
  return new Promise((resolve) => {
    const open = indexedDB.open(INBOX_DB, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(INBOX_STORE)) {
        db.createObjectStore(INBOX_STORE, { keyPath: 'id' });
      }
    };
    open.onerror = () => resolve(false);
    open.onsuccess = async () => {
      const db = open.result;
      try {
        const form = await request.formData();
        const files = form
          .getAll('files')
          .filter((f) => f && typeof f === 'object' && typeof f.size === 'number' && typeof f.name === 'string');
        const text = [form.get('title'), form.get('text'), form.get('url')]
          .filter((v) => typeof v === 'string' && v.trim())
          .join('\n');
        if (!files.length && !text) {
          db.close();
          resolve(false);
          return;
        }
        const tx = db.transaction(INBOX_STORE, 'readwrite');
        tx.objectStore(INBOX_STORE).put({
          id: `share-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          files,
          text,
          createdAt: Date.now()
        });
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
      } catch {
        db.close();
        resolve(false);
      }
    };
  });
}

async function handleShare(request) {
  const ok = await storeShared(request);
  const target = new URL(ok ? '/app?share=inbox' : '/app?share=failed', self.location.origin).href;
  return Response.redirect(target, 303);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/share-target' && request.method === 'POST') {
    event.respondWith(handleShare(request));
    return;
  }

  // API and realtime signaling are always network-only.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io')) {
    return;
  }

  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) {
            const cache = await caches.open(SHELL_CACHE);
            cache.put('/index.html', fresh.clone());
          }
          return fresh;
        } catch {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          return cached || new Response('Offline', { status: 503 });
        }
      })()
    );
    return;
  }

  // Hashed static assets: cache-first, then network (and cache for next time).
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(request, response.clone());
        }
        return response;
      } catch {
        return new Response('Offline', { status: 503 });
      }
    })()
  );
});
