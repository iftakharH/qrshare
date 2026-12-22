import { sanitizeFileName } from './protocol.js';

// Fallback in-memory Blob is capped to avoid crashing phone tabs (RAM is the limit).
export const BLOB_FALLBACK_LIMIT = 512 * 1024 * 1024;

/**
 * A file sink streams received chunks to durable storage where available:
 *  1. Origin Private File System (streams to disk, no RAM growth; modern browsers)
 *  2. In-memory Blob (size-guarded fallback)
 *
 * Interface: { kind, write(Uint8Array), close(), abort(), getResult() }
 * getResult() -> { url, persisted: 'opfs' | 'blob' }
 */
export async function createFileSink({ name, size, fileId }) {
  const safeName = sanitizeFileName(name);
  const canOPFS = typeof navigator !== 'undefined' && !!(navigator.storage && navigator.storage.getDirectory);
  if (canOPFS) {
    try {
      return await createOPFSSink({ name: safeName, fileId });
    } catch (err) {
      // Some private modes expose the API but reject writes; fall through to Blob.
    }
  }
  if (size > BLOB_FALLBACK_LIMIT) {
    throw new Error(
      'This browser cannot stream large files to disk. Use Chrome, Edge, Firefox or Safari, or send a file under 512 MB.'
    );
  }
  return createBlobSink({ name: safeName });
}

async function createOPFSSink({ name, fileId }) {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('transfers', { create: true });
  const safeId = String(fileId || 'file').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'file';
  const entryName = `${safeId}-${name}`.slice(0, 200);
  const handle = await dir.getFileHandle(entryName, { create: true });
  let writable = await handle.createWritable();
  let closed = false;
  let aborted = false;
  let result = null;

  return {
    kind: 'opfs',
    async write(chunk) {
      if (closed || aborted) throw new Error('Sink is closed');
      await writable.write(chunk);
    },
    async close() {
      if (closed) return;
      closed = true;
      await writable.close();
      const file = await handle.getFile();
      const url = URL.createObjectURL(file);
      result = { url, persisted: 'opfs', name, entryName };
    },
    async abort() {
      if (aborted) return;
      aborted = true;
      try {
        if (!closed) await writable.abort();
      } catch {
        // ignore
      }
      try {
        await dir.removeEntry(entryName);
      } catch {
        // ignore
      }
    },
    async getResult() {
      return result;
    }
  };
}

function createBlobSink({ name }) {
  const chunks = [];
  let closed = false;
  let aborted = false;
  let result = null;

  return {
    kind: 'blob',
    async write(chunk) {
      if (closed || aborted) throw new Error('Sink is closed');
      // Copy the view so callers can reuse their buffer safely.
      chunks.push(new Uint8Array(chunk));
    },
    async close() {
      if (closed) return;
      closed = true;
      const blob = new Blob(chunks, { type: 'application/octet-stream' });
      chunks.length = 0;
      result = { url: URL.createObjectURL(blob), persisted: 'blob', name };
    },
    async abort() {
      aborted = true;
      chunks.length = 0;
    },
    async getResult() {
      return result;
    }
  };
}

/** Best-effort cleanup of OPFS temp entries after a session ends. */
export async function removeOPFSEntries(entryNames) {
  if (!entryNames || !entryNames.length) return;
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('transfers');
    for (const entryName of entryNames) {
      try {
        await dir.removeEntry(entryName);
      } catch {
        // already gone
      }
    }
  } catch {
    // ignore
  }
}
