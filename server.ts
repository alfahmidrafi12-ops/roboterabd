import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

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

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);
  app.use('/api', apiRateLimiter);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/search-by-image', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Photo search is not configured yet. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      imageBase64?: unknown;
      mimeType?: unknown;
      catalog?: unknown;
    };

    if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: 'A valid image payload is required for photo search.' });
      return;
    }

    const rawBase64 = body.imageBase64.includes(',')
      ? body.imageBase64.slice(body.imageBase64.indexOf(',') + 1).trim()
      : body.imageBase64.trim();

    if (rawBase64.length > 1_800_000) {
      res.status(413).json({ error: 'Image is too large. Please upload a smaller photo.' });
      return;
    }

    const mimeType =
      typeof body.mimeType === 'string' && ALLOWED_IMAGE_MIME_TYPES.has(body.mimeType)
        ? body.mimeType
        : 'image/jpeg';

    const catalogItems = Array.isArray(body.catalog)
      ? body.catalog
          .slice(0, 180)
          .filter(
            (item): item is { id: string; sku?: string; name: string; categoryLabel?: string } =>
              Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string' && typeof (item as { name?: unknown }).name === 'string')
          )
      : [];

    const validIds = new Set(catalogItems.map((c) => c.id));
    const catalogContext = catalogItems
      .map(
        (c) =>
          `${c.id} | ${String(c.sku || '').slice(0, 32)} | ${c.name.slice(0, 90)} | ${String(c.categoryLabel || '').slice(0, 48)}`
      )
      .join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: rawBase64,
              },
            },
            {
              text:
                `Identify the robotics or electronics hardware product/component shown in this image and match it against our Robotera BD store catalog below.\n` +
                `Catalog entries (format: id | sku | name | category):\n${catalogContext || 'No catalog entries provided.'}`,
            },
          ],
        },
        config: {
          systemInstruction:
            'You are a robotics & embedded electronics catalog matcher for Robotera BD. ' +
            'Identify the visible component, module, sensor, microcontroller, actuator, battery, or tool accurately. ' +
            'Return matchedProductIds sorted by best match (up to 8 IDs taken strictly from the provided catalog IDs; leave empty if nothing matches), ' +
            'a concise identifiedComponent name, a short categoryHint, 2-5 concise technical searchKeywords (e.g. "ESP32", "LiDAR", "Servo", "BMS"), and a 1-sentence confidenceNote.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              identifiedComponent: {
                type: Type.STRING,
                description: 'Specific electronics or robotics component shown in the photo.',
              },
              categoryHint: {
                type: Type.STRING,
                description: 'Most likely hardware category.',
              },
              searchKeywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 5 concise hardware keywords for catalog search.',
              },
              matchedProductIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Exact catalog IDs from the provided list that match the photo.',
              },
              confidenceNote: {
                type: Type.STRING,
                description: 'Brief 1-sentence visual identification summary.',
              },
            },
            required: ['identifiedComponent', 'categoryHint', 'searchKeywords', 'matchedProductIds', 'confidenceNote'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        identifiedComponent?: unknown;
        categoryHint?: unknown;
        searchKeywords?: unknown;
        matchedProductIds?: unknown;
        confidenceNote?: unknown;
      };

      const matchedProductIds = Array.isArray(parsed.matchedProductIds)
        ? parsed.matchedProductIds
            .filter((id): id is string => typeof id === 'string' && validIds.has(id))
            .slice(0, 10)
        : [];

      const searchKeywords = Array.isArray(parsed.searchKeywords)
        ? parsed.searchKeywords
            .filter((kw): kw is string => typeof kw === 'string' && kw.trim().length > 0)
            .map((kw) => kw.trim().slice(0, 36))
            .slice(0, 6)
        : [];

      res.json({
        identifiedComponent:
          typeof parsed.identifiedComponent === 'string' && parsed.identifiedComponent.trim()
            ? parsed.identifiedComponent.trim().slice(0, 90)
            : 'Electronics Component',
        categoryHint:
          typeof parsed.categoryHint === 'string' ? parsed.categoryHint.trim().slice(0, 60) : '',
        searchKeywords,
        matchedProductIds,
        confidenceNote:
          typeof parsed.confidenceNote === 'string'
            ? parsed.confidenceNote.trim().slice(0, 180)
            : '',
      });
    } catch (err: unknown) {
      console.error('Gemini photo search error:', err);
      const errObj = err as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const msg = String(errObj?.message || '');

      if (status === 400 || status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(status === 400 ? 400 : 403).json({
          error: 'Gemini API key is missing or invalid. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Photo search quota reached. Please wait a moment and try again.',
        });
        return;
      }

      res.status(502).json({
        error: 'Unable to analyze this photo right now. Please try another clear photo or keyword search.',
      });
    }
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
    app.use(
      express.static(distDir, {
        extensions: ['html'],
        dotfiles: 'ignore',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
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
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
