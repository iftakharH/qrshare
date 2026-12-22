import crypto from 'crypto';

export const DEFAULT_STUN_SERVERS = [
  {
    urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']
  }
];

const DEFAULT_TTL_SECONDS = 60 * 60;
const MAX_TTL_SECONDS = 24 * 60 * 60;
const CACHE_TTL_MS = 10 * 60 * 1000;
const FAILURE_CACHE_MS = 30 * 1000;
const FETCH_TIMEOUT_MS = 3000;

// In-memory cache: { key, at, value }
let cache = null;

export function resetTurnCache() {
  cache = null;
}

function clampTtl(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 60) return DEFAULT_TTL_SECONDS;
  return Math.min(Math.floor(n), MAX_TTL_SECONDS);
}

/**
 * Resolve the TURN configuration from environment variables.
 * Supported values for TURN_PROVIDER:
 *  - "none" (default): STUN only, no relay, no third party, no billing risk
 *  - "metered": Metered Open Relay / TURN REST API (METERED_DOMAIN + METERED_API_KEY)
 *  - "coturn": self-hosted coturn static credentials (TURN_URLS + TURN_USERNAME + TURN_PASSWORD)
 *  - "coturn-rest": self-hosted coturn REST auth (TURN_URLS + TURN_STATIC_SECRET [+ TURN_TTL_SECONDS])
 */
export function getProviderConfig(env = process.env) {
  const provider = String(env.TURN_PROVIDER || 'none').trim().toLowerCase();

  if (provider === 'metered') {
    if (!env.METERED_DOMAIN || !env.METERED_API_KEY) {
      return { provider: 'none', misconfigured: true };
    }
    return { provider, domain: env.METERED_DOMAIN, apiKey: env.METERED_API_KEY };
  }

  if (provider === 'coturn' || provider === 'coturn-rest') {
    const urls = String(env.TURN_URLS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!urls.length) return { provider: 'none', misconfigured: true };

    if (env.TURN_STATIC_SECRET) {
      return {
        provider: 'coturn-rest',
        urls,
        secret: env.TURN_STATIC_SECRET,
        ttl: clampTtl(env.TURN_TTL_SECONDS)
      };
    }
    if (env.TURN_USERNAME && env.TURN_PASSWORD) {
      return {
        provider: 'coturn',
        urls,
        username: env.TURN_USERNAME,
        credential: env.TURN_PASSWORD
      };
    }
    return { provider: 'none', misconfigured: true };
  }

  return { provider: 'none' };
}

function coturnRestCredential(secret, ttlSeconds, nowMs, user = 'qrshare') {
  const expiry = Math.floor(nowMs / 1000) + ttlSeconds;
  const username = `${expiry}:${user}`;
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  return { username, credential };
}

function validIceServers(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const urls = Array.isArray(item.urls)
      ? item.urls.filter((u) => typeof u === 'string' && u.length > 0)
      : typeof item.urls === 'string' && item.urls.length > 0
        ? [item.urls]
        : [];
    if (!urls.length) continue;
    const entry = { urls };
    if (item.username || item.credential) {
      if (typeof item.username !== 'string' || typeof item.credential !== 'string') continue;
      entry.username = item.username;
      entry.credential = item.credential;
    }
    out.push(entry);
  }
  return out.length ? out : null;
}

/**
 * Returns { iceServers, turnEnabled, degraded }.
 * Never throws: on provider failure it degrades to STUN-only.
 */
export async function getIceServers({
  env = process.env,
  fetchImpl = fetch,
  now = () => Date.now()
} = {}) {
  const config = getProviderConfig(env);

  if (config.provider === 'none') {
    return {
      iceServers: DEFAULT_STUN_SERVERS,
      turnEnabled: false,
      degraded: !!config.misconfigured
    };
  }

  const key = JSON.stringify(config);
  if (cache && cache.key === key && now() - cache.at < CACHE_TTL_MS) {
    return cache.value;
  }

  try {
    let turnServers = null;

    if (config.provider === 'metered') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      let res;
      try {
        const url = `https://${config.domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(config.apiKey)}`;
        res = await fetchImpl(url, { signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`TURN provider responded ${res.status}`);
      const json = await res.json();
      turnServers = validIceServers(json);
      if (!turnServers) throw new Error('TURN provider returned no usable ICE servers');
    } else if (config.provider === 'coturn') {
      turnServers = [
        { urls: config.urls, username: config.username, credential: config.credential }
      ];
    } else if (config.provider === 'coturn-rest') {
      const { username, credential } = coturnRestCredential(config.secret, config.ttl, now());
      turnServers = [{ urls: config.urls, username, credential }];
    }

    const value = {
      iceServers: [...turnServers, ...DEFAULT_STUN_SERVERS],
      turnEnabled: true,
      degraded: false
    };
    cache = { key, at: now(), value };
    return value;
  } catch (err) {
    // Degrade to STUN-only and cache the failure briefly so recovery is quick.
    const value = { iceServers: DEFAULT_STUN_SERVERS, turnEnabled: false, degraded: true };
    cache = { key, at: now() - (CACHE_TTL_MS - FAILURE_CACHE_MS), value };
    return value;
  }
}
