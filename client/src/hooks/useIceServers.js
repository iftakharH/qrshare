import { useEffect, useState } from 'react';

export const DEFAULT_ICE_SERVERS = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const FAILURE_CACHE_MS = 30 * 1000;

let cached = null; // { at, value }

export async function fetchIceServers() {
  const now = Date.now();
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.value;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    let res;
    try {
      res = await fetch('/api/turn-credentials', { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`bad status ${res.status}`);
    const data = await res.json();
    const iceServers =
      Array.isArray(data.iceServers) && data.iceServers.length
        ? data.iceServers
        : DEFAULT_ICE_SERVERS;
    const value = { iceServers, turnEnabled: !!data.turnEnabled };
    cached = { at: now, value };
    return value;
  } catch {
    const value = { iceServers: DEFAULT_ICE_SERVERS, turnEnabled: false };
    cached = { at: now - (CACHE_TTL_MS - FAILURE_CACHE_MS), value };
    return value;
  }
}

export function useIceServers() {
  const [config, setConfig] = useState({
    iceServers: DEFAULT_ICE_SERVERS,
    turnEnabled: false,
    loading: true
  });

  useEffect(() => {
    let alive = true;
    fetchIceServers().then((value) => {
      if (alive) setConfig({ ...value, loading: false });
    });
    return () => {
      alive = false;
    };
  }, []);

  return config;
}
