import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { buildServer } from '../server/app.js';

async function startApp(env) {
  const server = buildServer({ env });
  await new Promise((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve));
  const port = server.httpServer.address().port;
  return {
    ...server,
    base: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.io.close();
        server.httpServer.close(resolve);
      })
  };
}

describe('server app', () => {
  it('refuses to start in production without JWT_SECRET', () => {
    expect(() => buildServer({ env: { NODE_ENV: 'production' } })).toThrow(/JWT_SECRET/);
  });

  it('hardens headers, sets trust proxy and exposes the API', async () => {
    const app = await startApp({
      NODE_ENV: 'production',
      JWT_SECRET: 'test-secret',
      TURN_PROVIDER: 'none'
    });
    try {
      expect(app.app.get('trust proxy')).toBe(1);

      const health = await fetch(`${app.base}/api/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({ status: 'ok' });

      const csp = health.headers.get('content-security-policy') || '';
      expect(csp).toContain("script-src 'self'");
      expect(csp).not.toContain('unsafe-eval');
      expect(csp).toContain("frame-ancestors 'none'");
      expect(health.headers.get('x-content-type-options')).toBe('nosniff');
      expect(health.headers.get('x-powered-by')).toBeNull();

      const roomRes = await fetch(`${app.base}/api/rooms/create`, { method: 'POST' });
      expect(roomRes.status).toBe(200);
      const room = await roomRes.json();
      expect(room.success).toBe(true);
      expect(room.roomId).toMatch(/^[0-9a-f-]{36}$/);
      expect(typeof room.token).toBe('string');

      const turnRes = await fetch(`${app.base}/api/turn-credentials`);
      expect(turnRes.status).toBe(200);
      const turn = await turnRes.json();
      expect(turn.turnEnabled).toBe(false);
      expect(Array.isArray(turn.iceServers)).toBe(true);
      expect(turn.iceServers.length).toBeGreaterThan(0);

      const missing = await fetch(`${app.base}/api/nope`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toMatchObject({ error: 'API route not found' });

      const share = await fetch(`${app.base}/share-target`, {
        method: 'POST',
        redirect: 'manual'
      });
      expect(share.status).toBe(303);
      expect(share.headers.get('location')).toBe('/app?share=unsupported');
    } finally {
      await app.close();
    }
  });

  it('serves the built SPA with fallback routing when dist exists', async () => {
    const distIndex = path.resolve(process.cwd(), 'dist/index.html');
    const hasBuild = fs.existsSync(distIndex);
    const app = await startApp({ NODE_ENV: 'production', JWT_SECRET: 'test-secret' });
    try {
      if (!hasBuild) return;
      const spa = await fetch(`${app.base}/receive/11111111-1111-4111-8111-111111111111`);
      expect(spa.status).toBe(200);
      expect(spa.headers.get('content-type')).toContain('text/html');
      const manifest = await fetch(`${app.base}/manifest.webmanifest`);
      expect(manifest.status).toBe(200);
      const sw = await fetch(`${app.base}/sw.js`);
      expect(sw.status).toBe(200);
      expect(sw.headers.get('cache-control')).toContain('no-cache');
    } finally {
      await app.close();
    }
  });
});
