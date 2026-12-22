import { describe, it, expect, beforeEach } from 'vitest';
import crypto from 'crypto';
import {
  getIceServers,
  resetTurnCache,
  DEFAULT_STUN_SERVERS
} from '../server/turn.js';

describe('TURN credential adapter', () => {
  beforeEach(() => resetTurnCache());

  it('defaults to STUN-only with no TURN and no billing risk', async () => {
    const res = await getIceServers({ env: {} });
    expect(res.turnEnabled).toBe(false);
    expect(res.degraded).toBe(false);
    expect(res.iceServers).toEqual(DEFAULT_STUN_SERVERS);
  });

  it('degrades gracefully when provider is misconfigured', async () => {
    const res = await getIceServers({ env: { TURN_PROVIDER: 'metered' } });
    expect(res.turnEnabled).toBe(false);
    expect(res.degraded).toBe(true);
    expect(res.iceServers).toEqual(DEFAULT_STUN_SERVERS);
  });

  it('fetches Metered credentials, normalizes urls, appends STUN and caches', async () => {
    let calls = 0;
    let seenUrl = '';
    const fetchImpl = async (url, opts) => {
      calls++;
      seenUrl = url;
      expect(opts.signal).toBeTruthy();
      return {
        ok: true,
        status: 200,
        json: async () => [
          { urls: 'turn:relay.example:80', username: 'u', credential: 'c' },
          { urls: ['turn:relay.example:443?transport=tcp'], username: 'u2', credential: 'c2' },
          { bad: true }
        ]
      };
    };
    const env = {
      TURN_PROVIDER: 'metered',
      METERED_DOMAIN: 'example.metered.live',
      METERED_API_KEY: 'key123'
    };

    const res = await getIceServers({ env, fetchImpl, now: () => 1000 });
    expect(seenUrl).toBe(
      'https://example.metered.live/api/v1/turn/credentials?apiKey=key123'
    );
    expect(res.turnEnabled).toBe(true);
    expect(res.degraded).toBe(false);
    expect(res.iceServers[0]).toEqual({
      urls: ['turn:relay.example:80'],
      username: 'u',
      credential: 'c'
    });
    expect(res.iceServers[1].urls).toEqual(['turn:relay.example:443?transport=tcp']);
    expect(res.iceServers.slice(2)).toEqual(DEFAULT_STUN_SERVERS);

    const res2 = await getIceServers({ env, fetchImpl, now: () => 2000 });
    expect(calls).toBe(1);
    expect(res2.turnEnabled).toBe(true);
  });

  it('degrades to STUN when the provider errors', async () => {
    const fetchImpl = async () => {
      throw new Error('network down');
    };
    const env = {
      TURN_PROVIDER: 'metered',
      METERED_DOMAIN: 'x.metered.live',
      METERED_API_KEY: 'k'
    };
    const res = await getIceServers({ env, fetchImpl, now: () => 1000 });
    expect(res.turnEnabled).toBe(false);
    expect(res.degraded).toBe(true);
    expect(res.iceServers).toEqual(DEFAULT_STUN_SERVERS);
  });

  it('degrades to STUN when the provider returns an unusable payload', async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ nope: true })
    });
    const env = {
      TURN_PROVIDER: 'metered',
      METERED_DOMAIN: 'x',
      METERED_API_KEY: 'k'
    };
    const res = await getIceServers({ env, fetchImpl });
    expect(res.turnEnabled).toBe(false);
    expect(res.degraded).toBe(true);
  });

  it('builds coturn REST credentials with HMAC-SHA1 and expiry', async () => {
    const env = {
      TURN_PROVIDER: 'coturn',
      TURN_URLS: 'turn:a.example:3478, turns:b.example:5349',
      TURN_STATIC_SECRET: 'sekret',
      TURN_TTL_SECONDS: '3600'
    };
    const nowMs = 1_700_000_000_000;
    const res = await getIceServers({ env, now: () => nowMs });
    expect(res.turnEnabled).toBe(true);
    const turn = res.iceServers[0];
    expect(turn.urls).toEqual(['turn:a.example:3478', 'turns:b.example:5349']);
    const expiry = Math.floor(nowMs / 1000) + 3600;
    const expectedUser = `${expiry}:qrshare`;
    const expectedCred = crypto
      .createHmac('sha1', 'sekret')
      .update(expectedUser)
      .digest('base64');
    expect(turn.username).toBe(expectedUser);
    expect(turn.credential).toBe(expectedCred);
  });

  it('supports static coturn username/password', async () => {
    const env = {
      TURN_PROVIDER: 'coturn',
      TURN_URLS: 'turn:a.example:3478',
      TURN_USERNAME: 'user',
      TURN_PASSWORD: 'pass'
    };
    const res = await getIceServers({ env });
    expect(res.turnEnabled).toBe(true);
    expect(res.iceServers[0]).toEqual({
      urls: ['turn:a.example:3478'],
      username: 'user',
      credential: 'pass'
    });
  });
});
