// Device-local storage (IndexedDB). Nothing here ever leaves the device.

const DB_NAME = 'qrshare';
const DB_VERSION = 1;
const INBOX_DB = 'qrshare-inbox';
const INBOX_STORE = 'inbox';
const HISTORY_LIMIT = 100;

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('pairs')) db.createObjectStore('pairs', { keyPath: 'pairId' });
      if (!db.objectStoreNames.contains('history')) db.createObjectStore('history', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(name, mode, fn) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const store = tx.objectStore(name);
      let result;
      Promise.resolve(fn(store))
        .then((r) => {
          result = r;
        })
        .catch(reject);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}

/* ---------------- pairings ---------------- */

export async function listPairs() {
  try {
    const all = await withStore('pairs', 'readonly', (s) => reqToPromise(s.getAll()));
    return (all || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export async function savePair({ pairId, secret, label }) {
  try {
    await withStore('pairs', 'readwrite', (s) =>
      s.put({
        pairId,
        secret,
        label: label || 'Device',
        createdAt: Date.now()
      })
    );
    notifyPairsChanged();
    return true;
  } catch {
    return false;
  }
}

export async function deletePair(pairId) {
  try {
    await withStore('pairs', 'readwrite', (s) => reqToPromise(s.delete(pairId)));
    notifyPairsChanged();
    return true;
  } catch {
    return false;
  }
}

function notifyPairsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('qrshare:pairs-changed'));
  }
}

/* ---------------- history ---------------- */

export async function addHistory(entry) {
  try {
    const record = {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      createdAt: Date.now(),
      direction: entry.direction === 'received' ? 'received' : 'sent',
      peerLabel: entry.peerLabel || 'Device',
      files: (entry.files || []).map((f) => ({
        name: f.name,
        size: f.size,
        type: f.type || 'application/octet-stream'
      })),
      status: entry.status || 'completed'
    };
    await withStore('history', 'readwrite', (s) => reqToPromise(s.put(record)));
    // Trim to the most recent HISTORY_LIMIT entries.
    const all = await withStore('history', 'readonly', (s) => reqToPromise(s.getAll()));
    if (all && all.length > HISTORY_LIMIT) {
      const sorted = [...all].sort((a, b) => b.createdAt - a.createdAt);
      const extra = sorted.slice(HISTORY_LIMIT);
      await withStore('history', 'readwrite', (s) => {
        for (const item of extra) s.delete(item.id);
      });
    }
    return record;
  } catch {
    return null;
  }
}

export async function listHistory() {
  try {
    const all = await withStore('history', 'readonly', (s) => reqToPromise(s.getAll()));
    return (all || []).sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function clearHistory() {
  try {
    await withStore('history', 'readwrite', (s) => reqToPromise(s.clear()));
    return true;
  } catch {
    return false;
  }
}

/* ---------------- settings ---------------- */

export async function getSetting(key, fallback = null) {
  try {
    const row = await withStore('settings', 'readonly', (s) => reqToPromise(s.get(key)));
    return row ? row.value : fallback;
  } catch {
    return fallback;
  }
}

export async function setSetting(key, value) {
  try {
    await withStore('settings', 'readwrite', (s) => s.put({ key, value }));
    return true;
  } catch {
    return false;
  }
}

export function computeDefaultDeviceLabel() {
  if (typeof navigator === 'undefined') return 'Device';
  const raw = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  const p = String(raw).toLowerCase();
  if (p.includes('win')) return 'Windows PC';
  if (p.includes('mac')) return 'Mac';
  if (p.includes('iphone')) return 'iPhone';
  if (p.includes('ipad')) return 'iPad';
  if (p.includes('android')) return 'Android phone';
  if (p.includes('linux')) return 'Linux device';
  return 'Device';
}

export async function getDeviceLabel() {
  const saved = await getSetting('deviceLabel', null);
  if (typeof saved === 'string' && saved.trim()) return saved.trim().slice(0, 64);
  const label = computeDefaultDeviceLabel();
  setSetting('deviceLabel', label);
  return label;
}

/* ---------------- share-target inbox (written by the service worker) ---------------- */

function openInboxDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(INBOX_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(INBOX_STORE)) {
        db.createObjectStore(INBOX_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function takeShareInbox() {
  const result = { files: [], text: '' };
  if (typeof indexedDB === 'undefined') return result;
  try {
    const db = await openInboxDB();
    try {
      const entries = await new Promise((resolve, reject) => {
        const tx = db.transaction(INBOX_STORE, 'readonly');
        const req = tx.objectStore(INBOX_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      const texts = [];
      for (const entry of entries.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
        if (Array.isArray(entry.files)) {
          for (const f of entry.files) {
            if (f && typeof f === 'object' && typeof f.size === 'number') result.files.push(f);
          }
        }
        if (entry.text) texts.push(String(entry.text));
      }
      result.text = texts.join('\n');
      await new Promise((resolve, reject) => {
        const tx = db.transaction(INBOX_STORE, 'readwrite');
        tx.objectStore(INBOX_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
  return result;
}
