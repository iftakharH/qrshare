const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function randomNonce() {
  return toBase64Url(randomBytes(16));
}

export function generatePairSecret() {
  return toBase64Url(randomBytes(32));
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return new Uint8Array(digest);
}

export async function sha256Base64Url(text) {
  return toBase64Url(await sha256(text));
}

/** Opaque server-visible id derived from the device-local pair secret. */
export async function derivePairId(secret) {
  return sha256Base64Url(`qrshare-pair-v1|${secret}`);
}

export async function hmacProof(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyProof(secret, message, proof) {
  if (typeof proof !== 'string') return false;
  const expected = await hmacProof(secret, message);
  return timingSafeEqual(expected, proof);
}

/** Both peers derive the same 6-digit code from the sorted DTLS fingerprints. */
export async function deriveVerificationCode(fingerprints) {
  const clean = (fingerprints || [])
    .filter((f) => typeof f === 'string' && f.length > 0)
    .map((f) => f.toUpperCase())
    .sort();
  if (clean.length < 2) return null;
  const digest = await sha256(clean.join('|'));
  const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  return String(view.getUint32(0) % 1000000).padStart(6, '0');
}

export function extractFingerprint(sdp) {
  if (typeof sdp !== 'string') return null;
  const match = /a=fingerprint:sha-256\s+([0-9a-fA-F:]+)/.exec(sdp);
  return match ? match[1].toUpperCase() : null;
}

export function encodeTextFragment(text) {
  return toBase64Url(encoder.encode(text));
}

export function decodeTextFragment(fragment) {
  try {
    return decoder.decode(fromBase64Url(fragment));
  } catch {
    return null;
  }
}
