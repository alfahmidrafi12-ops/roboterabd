import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';

const API_RATE_WINDOW_MS = 60_000;
const API_RATE_MAX_REQUESTS = 60;
const MAX_RATE_BUCKET_ENTRIES = 5_000;

interface RateBucket {
  count: number;
  resetAt: number;
}

const apiRateBuckets = new Map<string, RateBucket>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function apiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = getClientIp(req);
  const existing = apiRateBuckets.get(key);

  if (!existing || now >= existing.resetAt) {
    if (apiRateBuckets.size >= MAX_RATE_BUCKET_ENTRIES) {
      for (const [k, v] of apiRateBuckets) {
        if (now >= v.resetAt) apiRateBuckets.delete(k);
        if (apiRateBuckets.size < MAX_RATE_BUCKET_ENTRIES) break;
      }
      if (apiRateBuckets.size >= MAX_RATE_BUCKET_ENTRIES) {
        const oldestKey = apiRateBuckets.keys().next().value;
        if (oldestKey) apiRateBuckets.delete(oldestKey);
      }
    }
    apiRateBuckets.set(key, { count: 1, resetAt: now + API_RATE_WINDOW_MS });
    next();
    return;
  }

  if (existing.count >= API_RATE_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
    return;
  }

  existing.count += 1;
  next();
}

const PRODUCTION_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com https://*.google.com",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.google.com https://www.recaptcha.net https://api.ipify.org https://ipinfo.io https://www.cloudflare.com https://ipwho.is https://free.freeipapi.com https://get.geojs.io https://ipapi.co https://photon.komoot.io",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://www.recaptcha.net https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com https://drive.google.com https://www.loom.com https://streamable.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join('; ');

function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)'
  );
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    res.setHeader('Content-Security-Policy', PRODUCTION_CSP);
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  }
  next();
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);
  app.use('/api', apiRateLimiter);
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const fallbackHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir, { extensions: ['html'], dotfiles: 'ignore' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const normalizedRel = path.posix
        .normalize(req.path || '/')
        .replace(/^\/+/, '')
        .replace(/^(\.\.(\/|\\|$))+/, '');
      const candidateHtml = normalizedRel
        ? path.resolve(distDir, normalizedRel, 'index.html')
        : fallbackHtml;
      const isConfined =
        candidateHtml === fallbackHtml || candidateHtml.startsWith(`${distDir}${path.sep}`);
      const targetHtml =
        isConfined && fs.existsSync(candidateHtml) ? candidateHtml : fallbackHtml;

      if (fs.existsSync(targetHtml)) {
        res.sendFile(targetHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ error: 'Internal server error.' });
      return;
    }
    res.status(500).send('Unable to process request.');
  });

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Robotera BD full-stack server running at http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Robotera BD server:', err);
  process.exit(1);
});
