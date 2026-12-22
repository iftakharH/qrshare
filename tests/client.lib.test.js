import { describe, it, expect } from 'vitest';
import {
  encodeControl,
  parseControl,
  sanitizeFileName,
  validateManifest,
  MAX_FILE_SIZE
} from '../client/src/lib/protocol.js';
import {
  derivePairId,
  generatePairSecret,
  hmacProof,
  verifyProof,
  deriveVerificationCode,
  extractFingerprint,
  encodeTextFragment,
  decodeTextFragment
} from '../client/src/lib/crypto.js';
import {
  formatBytes,
  formatDuration,
  formatSpeed
} from '../client/src/lib/format.js';

describe('protocol', () => {
  it('round-trips control frames with a version', () => {
    const encoded = encodeControl({ kind: 'ack', fileId: 'f1', bytes: 10 });
    expect(JSON.parse(encoded).v).toBe(1);
    expect(parseControl(encoded)).toMatchObject({ kind: 'ack', fileId: 'f1', bytes: 10 });
  });

  it('rejects malformed or wrong-version frames', () => {
    expect(parseControl('not json')).toBeNull();
    expect(parseControl('{"kind":"ack"}')).toBeNull();
    expect(parseControl('{"v":2,"kind":"ack"}')).toBeNull();
    expect(parseControl('[]')).toBeNull();
    expect(parseControl(123)).toBeNull();
    expect(parseControl('{"v":1,"kind":5}')).toBeNull();
  });

  it('sanitizes file names (path traversal, control chars, length)', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Windows\\system.ini')).toBe('system.ini');
    expect(sanitizeFileName('bad\u0000name.txt')).toBe('badname.txt');
    expect(sanitizeFileName('')).toBe('file');
    expect(sanitizeFileName('x'.repeat(500)).length).toBe(255);
  });

  it('validates manifests strictly', () => {
    const good = validateManifest([
      { fileId: 'a', name: 'photo.jpg', size: 100, type: 'image/jpeg' },
      { fileId: 'b', name: 'empty.txt', size: 0 }
    ]);
    expect(good).toHaveLength(2);
    expect(good[1].type).toBe('application/octet-stream');

    expect(validateManifest([])).toBeNull();
    expect(validateManifest(null)).toBeNull();
    expect(validateManifest([{ fileId: 'a', name: 'x', size: MAX_FILE_SIZE + 1 }])).toBeNull();
    expect(validateManifest([{ fileId: 'a', name: 'x', size: -1 }])).toBeNull();
    expect(validateManifest([{ fileId: 'a', name: '', size: 1 }])).toBeNull();
    expect(
      validateManifest([
        { fileId: 'a', name: 'x', size: 1 },
        { fileId: 'a', name: 'y', size: 1 }
      ])
    ).toBeNull();
    expect(validateManifest([{ fileId: 'a', name: 'x', size: 1.5 }])).toBeNull();
    expect(
      validateManifest(Array.from({ length: 101 }, (_, i) => ({ fileId: `f${i}`, name: 'x', size: 1 })))
    ).toBeNull();
  });
});

describe('crypto helpers', () => {
  it('derives a stable opaque pairId from the secret', async () => {
    const secret = generatePairSecret();
    expect(secret.length).toBeGreaterThanOrEqual(40);
    const a = await derivePairId(secret);
    const b = await derivePairId(secret);
    expect(a).toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(a).not.toContain(secret);
    const other = await derivePairId(generatePairSecret());
    expect(other).not.toBe(a);
  });

  it('proves knowledge of the pair secret with HMAC', async () => {
    const secret = generatePairSecret();
    const nonce = 'nonce-1';
    const proof = await hmacProof(secret, nonce);
    expect(await verifyProof(secret, nonce, proof)).toBe(true);
    expect(await verifyProof(generatePairSecret(), nonce, proof)).toBe(false);
    expect(await verifyProof(secret, 'nonce-2', proof)).toBe(false);
    expect(await verifyProof(secret, nonce, '')).toBe(false);
  });

  it('derives the same 6-digit verification code regardless of order', async () => {
    const fp1 = 'AA:BB:CC';
    const fp2 = '11:22:33';
    const a = await deriveVerificationCode([fp1, fp2]);
    const b = await deriveVerificationCode([fp2, fp1]);
    expect(a).toBe(b);
    expect(a).toMatch(/^\d{6}$/);
    expect(await deriveVerificationCode(['AA:BB:CC'])).toBeNull();
    expect(await deriveVerificationCode([])).toBeNull();
  });

  it('extracts the DTLS fingerprint from an SDP', () => {
    const sdp = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\na=fingerprint:sha-256 AB:CD:EF:01\r\n';
    expect(extractFingerprint(sdp)).toBe('AB:CD:EF:01');
    expect(extractFingerprint(null)).toBeNull();
    expect(extractFingerprint('no fingerprint here')).toBeNull();
  });

  it('encodes text payloads for QR fragments (unicode safe)', () => {
    const text = 'https://example.com/path?q=1 — বাংলা টেক্সট ✓';
    const encoded = encodeTextFragment(text);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeTextFragment(encoded)).toBe(text);
    expect(decodeTextFragment('%%%not-base64%%%')).toBeNull();
  });
});

describe('format helpers', () => {
  it('formats byte sizes and speeds', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024 * 3)).toBe('3.0 MB');
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB');
    expect(formatSpeed(2.5)).toBe('2.5 MB/s');
    expect(formatSpeed(0.5)).toBe('512 KB/s');
  });

  it('formats ETA durations for progress display', () => {
    expect(formatDuration(0.4)).toBe('<1s');
    expect(formatDuration(34)).toBe('34s');
    expect(formatDuration(125)).toBe('2m 5s');
    expect(formatDuration(120)).toBe('2m');
    expect(formatDuration(3900)).toBe('1h 5m');
    expect(formatDuration(NaN)).toBe('');
    expect(formatDuration(-1)).toBe('');
  });
});
