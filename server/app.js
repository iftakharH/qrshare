import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { roomCreationLimiter, turnCredentialLimiter } from './rateLimit.js';
import { setupSignaling } from './signaling.js';
import { getIceServers, DEFAULT_STUN_SERVERS } from './turn.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEV_JWT_SECRET = 'qr-share-secret-key-change-in-prod';

export function buildServer({ env = process.env, fetchImpl = fetch } = {}) {
  if (env.NODE_ENV === 'production' && !env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be set in production');
  }
  const JWT_SECRET = env.JWT_SECRET || DEV_JWT_SECRET;

  const app = express();
  const httpServer = createServer(app);

  const corsOrigins = String(env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const io = new Server(httpServer, {
    maxHttpBufferSize: 256 * 1024,
    ...(corsOrigins.length ? { cors: { origin: corsOrigins, methods: ['GET', 'POST'] } } : {})
  });

  // Behind a hosting proxy (Render/Railway) so rate limiting keys the real client IP.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          fontSrc: ["'self'", 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          workerSrc: ["'self'"],
          manifestSrc: ["'self'"],
          mediaSrc: ["'self'", 'blob:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"]
        }
      },
      crossOriginEmbedderPolicy: false
    })
  );

  app.use(express.json({ limit: '16kb' }));

  // Create a crypto-random room with a JWT ownership token
  app.post('/api/rooms/create', roomCreationLimiter, (req, res) => {
    try {
      const roomId = crypto.randomUUID();
      const token = jwt.sign({ roomId, role: 'sender' }, JWT_SECRET, { expiresIn: '30m' });
      res.json({ success: true, roomId, token, expiresInMinutes: 30 });
    } catch {
      res.status(500).json({ error: 'Failed to create session room' });
    }
  });

  // Short-lived ICE servers (TURN when configured, STUN always). Never leaks secrets.
  app.get('/api/turn-credentials', turnCredentialLimiter, async (req, res) => {
    try {
      const result = await getIceServers({ env, fetchImpl });
      res.set('Cache-Control', 'no-store');
      res.json({
        iceServers: result.iceServers,
        turnEnabled: result.turnEnabled,
        degraded: !!result.degraded
      });
    } catch {
      res.json({ iceServers: DEFAULT_STUN_SERVERS, turnEnabled: false, degraded: true });
    }
  });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  setupSignaling(io, { jwtSecret: JWT_SECRET });

  const distPath = path.join(__dirname, '../dist');
  app.use(
    express.static(distPath, {
      setHeaders(res, filePath) {
        const normalized = filePath.replace(/\\/g, '/');
        if (normalized.includes('/assets/')) {
          // Vite emits content-hashed filenames here — safe to cache forever.
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (
          normalized.endsWith('sw.js') ||
          normalized.endsWith('manifest.webmanifest') ||
          normalized.endsWith('.html')
        ) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (/\.(png|jpg|jpeg|svg|ico|webp|woff2?)$/.test(normalized)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      }
    })
  );

  // Share Target fallback when the PWA/service worker isn't installed
  app.post('/share-target', (req, res) => {
    res.redirect(303, '/app?share=unsupported');
  });

  // SPA fallback
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distPath, 'index.html'), (err) => {
      if (err) {
        res.status(503).send('Frontend build not found. Run npm run build.');
      }
    });
  });

  return { app, httpServer, io, jwtSecret: JWT_SECRET };
}
