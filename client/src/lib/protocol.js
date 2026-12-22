export const PROTOCOL_VERSION = 1;

export const CHUNK_SIZE = 64 * 1024; // 64 KiB binary chunks over the DataChannel
export const ACK_INTERVAL = 4 * 1024 * 1024; // send an ack every 4 MiB received
export const MAX_FILE_SIZE = 2 * 1024 * 1024 * 1024; // 2 GiB
export const MAX_FILES = 100;
export const MAX_NAME_LENGTH = 255;
export const MAX_TYPE_LENGTH = 100;
export const MAX_TEXT_LENGTH = 64 * 1024;
export const MAX_QR_TEXT_BYTES = 600; // small enough to scan reliably in a QR code
export const MAX_SIGNAL_CHARS = 256 * 1024;

export function encodeControl(msg) {
  return JSON.stringify({ v: PROTOCOL_VERSION, ...msg });
}

export function parseControl(data) {
  if (typeof data !== 'string' || data.length > MAX_SIGNAL_CHARS) return null;
  let msg;
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return null;
  if (msg.v !== PROTOCOL_VERSION || typeof msg.kind !== 'string') return null;
  return msg;
}

export function sanitizeFileName(name) {
  const base = String(name == null ? 'file' : name)
    .split(/[\\/]/)
    .pop()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return base || 'file';
}

/**
 * Validate a transfer manifest from the wire. Returns a normalized copy or null.
 */
export function validateManifest(files) {
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) return null;
  const out = [];
  const seen = new Set();
  for (const f of files) {
    if (!f || typeof f !== 'object') return null;
    const { fileId, name, size, type } = f;
    if (typeof fileId !== 'string' || !fileId || fileId.length > 64 || seen.has(fileId)) {
      return null;
    }
    if (typeof name !== 'string' || name.length === 0 || name.length > MAX_NAME_LENGTH) {
      return null;
    }
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_SIZE) return null;
    if (type != null && (typeof type !== 'string' || type.length > MAX_TYPE_LENGTH)) {
      return null;
    }
    seen.add(fileId);
    out.push({
      fileId,
      name: sanitizeFileName(name),
      size,
      type: type || 'application/octet-stream'
    });
  }
  return out;
}
