import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  EndSensitivity,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  StartSensitivity,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';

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
  "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' ws: wss: https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.google.com https://www.recaptcha.net https://api.ipify.org https://ipinfo.io https://www.cloudflare.com https://ipwho.is https://free.freeipapi.com https://get.geojs.io https://ipapi.co https://photon.komoot.io",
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
    'camera=(), microphone=*, payment=(), usb=(), geolocation=(self)'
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
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/aac',
  'audio/x-m4a',
]);

let cachedAiKey = '';
let sharedAiClient: GoogleGenAI | null = null;
let sharedTtsAiClient: GoogleGenAI | null = null;
let sharedLiveAiClient: GoogleGenAI | null = null;
const ttsAudioCache = new Map<string, string>();
const ttsPcmStreamCache = new Map<string, string[]>();
let expressFlashLiteBlockedUntil = 0;
let expressHydrogenBlockedUntil = 0;
let expressLiteTtsBlockedUntil = 0;
let expressFlashTtsBlockedUntil = 0;

function tryParseJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(trimmed.slice(start, end + 1));
        return sliced && typeof sliced === 'object' && !Array.isArray(sliced)
          ? (sliced as Record<string, unknown>)
          : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}

const VOICE_STYLE_PROMPT =
  'Upbeat, crisp, warm 21-year-old Bangladeshi young male robotics engineer from Dhaka speaking lively conversational Bengali at a brisk natural pace, clear pronunciation of English tech terms';

function isBlockedAdminAction(act: Record<string, unknown>): boolean {
  const actionStr = String(act.action || '').toLowerCase();
  const targetStr = String(act.target || '').toLowerCase();
  return actionStr.includes('admin') || targetStr.includes('admin');
}

function getGeminiClients(apiKey: string): {
  ai: GoogleGenAI;
  ttsAi: GoogleGenAI;
  liveAi: GoogleGenAI;
} {
  if (!sharedAiClient || !sharedTtsAiClient || !sharedLiveAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    sharedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    sharedTtsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    sharedLiveAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { ai: sharedAiClient, ttsAi: sharedTtsAiClient, liveAi: sharedLiveAiClient };
}

interface CatalogSearchEntry {
  id: string;
  sku?: string;
  name: string;
  categoryLabel?: string;
  price?: number;
  originalPrice?: number;
  stock?: number;
  variants?: string[];
  specsSummary?: string;
}

const BENGALI_HARDWARE_SYNONYMS: Array<[RegExp, string[]]> = [
  [/ব্যাটারি|battery|লিপো|lipo|18650|পাওয়ার/iu, ['battery', 'lipo', '18650', 'li-ion', 'cell', 'power', 'zop']],
  [/চার্জার|charger|bms|বিএমএস|tp4056/iu, ['charger', 'bms', 'tp4056', 'balance', '4s']],
  [/মোটর|motor|ড্রাইভার|driver|সার্ভো|servo|ব্রাশলেস|brushless|স্টেপার|stepper/iu, ['motor', 'driver', 'servo', 'mg996r', 'nema', 'stepper', 'bts7960', 'l298n', 'tb6612', 'esc', 'brushless', 'dc', 'gear']],
  [/সেন্সর|sensor|লাইন|line|ফলোয়ার|follower|আল্ট্রাসনিক|ultrasonic|লাইডার|lidar|ir|imu|gyro/iu, ['sensor', 'ir', 'ultrasonic', 'hc-sr04', 'hcsr04', 'lidar', 'rplidar', 'bno085', 'imu', 'dht', 'tof']],
  [/আরডুইনো|arduino|উনো|uno|ন্যানো|nano|মেগা|mega|stm32|রাস্পবেরি|raspberry|jetson|জেটসন/iu, ['arduino', 'uno', 'nano', 'mega', 'ch340', 'atmega', 'stm32', 'raspberry', 'pi', 'jetson', 'orin']],
  [/esp|ইএসপি|ওয়াইফাই|wifi|ব্লুটুথ|bluetooth|nodemcu|iot/iu, ['esp32', 'esp8266', 'nodemcu', 'wifi', 'bluetooth', 'cam']],
  [/ড্রোন|drone|ফ্লাইট|flight|প্রপেলার|propeller|esc/iu, ['drone', 'esc', 'brushless', 'propeller', 'flight', 'fpv', 'lipo']],
  [/তার|wire|জাম্পার|jumper|কেবল|cable|ব্রেডবোর্ড|breadboard/iu, ['jumper', 'wire', 'cable', 'breadboard', 'dupont']],
  [/সোল্ডার|solder|আয়রন|iron|ফ্লাক্স|flux|মাল্টিমিটার|multimeter|লজিক|analyzer/iu, ['solder', 'ts101', 'iron', 'flux', 'multimeter', 'logic', 'analyzer', 'tool']],
  [/ডিসপ্লে|display|oled|lcd|স্ক্রিন|screen/iu, ['oled', 'ssd1306', 'lcd', 'display', 'tft', 'i2c']],
  [/রিলে|relay|সুইচ|switch|বাক|buck|ভোল্টেজ|regulator/iu, ['relay', 'buck', 'xl4015', 'boost', 'lm2596', 'regulator']],
  [/রোবট|robot|কিট|kit|কার|car|গাড়ি|প্রজেক্ট|project|আর্ম|arm|মোচি|mochi|রোভার|rover/iu, ['robot', 'kit', 'chassis', 'car', 'rover', 'mecanum', 'arm', '6-dof', 'mochi', 'dasai', 'arduino', 'esp32']],
  [/ওয়্যারলেস|wireless|লরা|lora|ট্রান্সমিটার|rf|nrf24/iu, ['wireless', 'lora', 'sx1278', 'ra-02', 'rf', 'nrf24', 'bluetooth', 'wifi']],
  [/চাকা|wheel|চেসিস|chassis|ফ্রেম|frame|mecanum/iu, ['wheel', 'chassis', 'tire', 'kit', 'mecanum', 'rover']],
];

interface LiveCartSummary {
  itemCount: number;
  subtotal: number;
  items: Array<{ productId: string; name: string; quantity: number; price: number }>;
  userSignedIn: boolean;
  userName?: string;
  userPhone?: string;
}

function normalizeDistrictName(raw: unknown): string {
  const txt = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!txt) return '';
  if (txt.includes('savar') || txt.includes('সাভার') || txt.includes('gazipur') || txt.includes('গাজীপুর')) {
    return 'Gazipur / Savar';
  }
  if (txt.includes('dhaka') || txt.includes('ঢাকা') || txt.includes('mirpur') || txt.includes('uttara') || txt.includes('dhanmondi') || txt.includes('gulshan') || txt.includes('banani') || txt.includes('motijheel') || txt.includes('buet')) {
    return 'Dhaka Metro';
  }
  if (txt.includes('chattogram') || txt.includes('chittagong') || txt.includes('চট্টগ্রাম')) {
    return 'Chattogram';
  }
  if (txt.includes('sylhet') || txt.includes('সিলেট')) {
    return 'Sylhet';
  }
  if (txt.includes('rajshahi') || txt.includes('রাজশাহী')) {
    return 'Rajshahi';
  }
  if (txt.includes('khulna') || txt.includes('খুলনা')) {
    return 'Khulna';
  }
  return 'Outside Dhaka';
}

function normalizePaymentMethodName(raw: unknown): string {
  const txt = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!txt) return '';
  if (txt.includes('bkash') || txt.includes('বিকাশ')) return 'bKash';
  if (txt.includes('nagad') || txt.includes('নগদ')) return 'Nagad';
  if (txt.includes('card') || txt.includes('ssl') || txt.includes('কার্ড')) return 'Card / SSLCommerz';
  if (txt.includes('cod') || txt.includes('cash') || txt.includes('ক্যাশ') || txt.includes('হাতে')) {
    return 'Cash on Delivery';
  }
  return '';
}

function normalizeCourierName(raw: unknown): string {
  const txt = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!txt) return '';
  if (txt.includes('pathao') || txt.includes('পাঠাও')) return 'Pathao';
  if (txt.includes('redx') || txt.includes('রেডএক্স')) return 'RedX';
  if (txt.includes('sundarban') || txt.includes('সুন্দরবন')) return 'Sundarban';
  if (txt.includes('steadfast') || txt.includes('স্টেডফাস্ট')) return 'Steadfast';
  return '';
}

function sanitizeCartSummary(raw: unknown): LiveCartSummary {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items = rawItems
    .slice(0, 30)
    .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
    .map((i) => ({
      productId: String(i.productId || i.id || '').slice(0, 80),
      name: String(i.name || '').slice(0, 100),
      quantity: Math.max(1, Math.round(Number(i.quantity || 1))),
      price: Math.max(0, Number(i.price || 0)),
    }));
  return {
    itemCount: Math.max(0, Math.round(Number(obj.itemCount || 0))),
    subtotal: Math.max(0, Number(obj.subtotal || 0)),
    items,
    userSignedIn: Boolean(obj.userSignedIn),
    userName: typeof obj.userName === 'string' ? obj.userName.slice(0, 100) : '',
    userPhone: typeof obj.userPhone === 'string' ? obj.userPhone.slice(0, 30) : '',
  };
}

interface LivePublicStoreInfo {
  dispatchNote: string;
  categories: string[];
  guides: string[];
  activeProductCount: number;
  inStockCount: number;
  appliedCoupon: string;
}

function sanitizePublicStoreInfo(raw: unknown, catalog: CatalogSearchEntry[]): LivePublicStoreInfo {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawCats = Array.isArray(obj.categories) ? obj.categories : [];
  const rawGuides = Array.isArray(obj.guides) ? obj.guides : [];
  const categories = rawCats
    .slice(0, 16)
    .map((c) => {
      if (typeof c === 'string') return c.trim().slice(0, 60);
      if (c && typeof c === 'object' && typeof (c as { name?: unknown }).name === 'string') {
        return (c as { name: string }).name.trim().slice(0, 60);
      }
      return '';
    })
    .filter(Boolean);
  const guides = rawGuides
    .slice(0, 12)
    .map((g) => {
      if (typeof g === 'string') return g.trim().slice(0, 110);
      if (g && typeof g === 'object' && typeof (g as { title?: unknown }).title === 'string') {
        return (g as { title: string }).title.trim().slice(0, 110);
      }
      return '';
    })
    .filter(Boolean);

  return {
    dispatchNote:
      typeof obj.dispatchNote === 'string' && obj.dispatchNote.trim()
        ? obj.dispatchNote.trim().slice(0, 160)
        : 'Inside Dhaka ৳80 (1-3 Days) · Dhaka Suburbs ৳110 · Outside Dhaka ৳150 (2-4 Days)',
    categories,
    guides,
    activeProductCount: catalog.length,
    inStockCount: catalog.filter((item) => (item.stock ?? 0) > 0).length,
    appliedCoupon:
      typeof obj.appliedCoupon === 'string' ? obj.appliedCoupon.trim().slice(0, 32) : '',
  };
}

function sanitizeCatalogEntries(rawCatalog: unknown): CatalogSearchEntry[] {
  if (!Array.isArray(rawCatalog)) return [];
  return rawCatalog
    .slice(0, 260)
    .filter(
      (item): item is CatalogSearchEntry =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as { id?: unknown }).id === 'string' &&
            typeof (item as { name?: unknown }).name === 'string'
        )
    )
    .map((c) => ({
      id: c.id.slice(0, 80),
      sku: String(c.sku || '').slice(0, 32),
      name: c.name.slice(0, 100),
      categoryLabel: String(c.categoryLabel || '').slice(0, 48),
      price: Number(c.price || 0),
      ...(typeof c.originalPrice === 'number' && c.originalPrice > Number(c.price || 0)
        ? { originalPrice: Number(c.originalPrice) }
        : {}),
      stock: Number(c.stock ?? 0),
      ...(Array.isArray(c.variants) && c.variants.length > 0
        ? { variants: c.variants.slice(0, 4).map((v) => String(v).slice(0, 40)) }
        : {}),
      specsSummary: c.specsSummary ? String(c.specsSummary).slice(0, 120) : '',
    }));
}

function searchCatalogMatches(
  catalog: CatalogSearchEntry[],
  args: { query?: unknown; maxPrice?: unknown; inStockOnly?: unknown }
): CatalogSearchEntry[] {
  if (catalog.length === 0) return [];
  const rawQuery = typeof args.query === 'string' ? args.query.trim() : '';
  const maxPrice =
    typeof args.maxPrice === 'number' && Number.isFinite(args.maxPrice) && args.maxPrice > 0
      ? args.maxPrice
      : undefined;
  const inStockOnly = Boolean(args.inStockOnly);

  const isGeneralBrowseQuery =
    !rawQuery ||
    /^(সব|সেরা|জনপ্রিয়|ভালো|নতুন|টপ|কিছু|all|top|best|popular|featured|new|trending|products?|items?)$/iu.test(
      rawQuery
    );

  const tokenSet = new Set(
    rawQuery
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s.-]+/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );

  for (const [pattern, expansions] of BENGALI_HARDWARE_SYNONYMS) {
    if (pattern.test(rawQuery)) {
      for (const word of expansions) tokenSet.add(word);
    }
  }

  const tokens = isGeneralBrowseQuery ? [] : Array.from(tokenSet);
  const pool = inStockOnly ? catalog.filter((c) => (c.stock ?? 0) > 0) : catalog;
  const candidatePool = pool.length > 0 ? pool : catalog;

  const scored = candidatePool
    .map((item, idx) => {
      const price = Number(item.price || 0);
      if (maxPrice !== undefined && price > maxPrice) {
        return { item, score: -1, idx };
      }
      let score = (item.stock ?? 0) > 0 ? 1 : 0;
      const nameLower = item.name.toLowerCase();
      const catLower = (item.categoryLabel || '').toLowerCase();
      const skuLower = (item.sku || '').toLowerCase();
      const specLower = (item.specsSummary || '').toLowerCase();
      const combined = `${nameLower} ${catLower} ${skuLower} ${specLower}`;

      if (!isGeneralBrowseQuery && rawQuery && nameLower.includes(rawQuery.toLowerCase())) {
        score += 18;
      }
      for (const tok of tokens) {
        if (nameLower.includes(tok)) score += 9;
        else if (skuLower.includes(tok)) score += 8;
        else if (catLower.includes(tok)) score += 6;
        else if (combined.includes(tok)) score += 4;
      }
      return { item, score, idx };
    })
    .filter((entry) => entry.score >= (tokens.length > 0 ? 3 : 0));

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const top = scored.slice(0, 6).map((s) => s.item);
  if (top.length > 0 || tokens.length > 0) return top;

  const fallbackPool = candidatePool.filter(
    (c) => maxPrice === undefined || Number(c.price || 0) <= maxPrice
  );
  return (fallbackPool.length > 0 ? fallbackPool : candidatePool).slice(0, 4);
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);
  app.use('/api', apiRateLimiter);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/search-by-image', async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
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

  app.post('/api/ai-assistant', async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'AI অ্যাসিস্ট্যান্ট এখন কনফিগার করা নেই। দয়া করে Settings > Secrets-এ GEMINI_API_KEY যোগ করুন।',
      });
      return;
    }

    const body = (req.body || {}) as {
      message?: unknown;
      history?: unknown;
      catalog?: unknown;
      activeProductId?: unknown;
      cartSummary?: unknown;
      storeInfo?: unknown;
      screenContext?: unknown;
      screenImageBase64?: unknown;
    };

    const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!userMessage || userMessage.length > 700) {
      res.status(400).json({
        error: 'দয়া করে আপনার প্রশ্ন বা কী খুঁজছেন তা সংক্ষেপে লিখুন।',
      });
      return;
    }

    const activeProductId =
      typeof body.activeProductId === 'string' ? body.activeProductId.trim().slice(0, 80) : '';
    const cartSummaryRaw =
      body.cartSummary && typeof body.cartSummary === 'object'
        ? JSON.stringify(body.cartSummary).slice(0, 650)
        : '';
    const storeInfoRaw =
      body.storeInfo && typeof body.storeInfo === 'object'
        ? JSON.stringify(body.storeInfo).slice(0, 650)
        : '';
    const screenObj =
      body.screenContext && typeof body.screenContext === 'object'
        ? (body.screenContext as Record<string, unknown>)
        : null;
    const screenRestricted = Boolean(screenObj?.restricted);
    const screenContextRaw = screenObj
      ? screenRestricted
        ? '{"restricted":true}'
        : JSON.stringify(screenObj).slice(0, 1200)
      : '';
    const rawScreenImg =
      !screenRestricted && typeof body.screenImageBase64 === 'string'
        ? body.screenImageBase64.trim()
        : '';
    const safeScreenImg =
      rawScreenImg.length > 100 && rawScreenImg.length < 320_000 ? rawScreenImg : '';

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const safeHistory = rawHistory
      .filter(
        (turn): turn is { role: 'user' | 'model'; text: string } =>
          Boolean(
            turn &&
              typeof turn === 'object' &&
              ((turn as { role?: unknown }).role === 'user' ||
                (turn as { role?: unknown }).role === 'model') &&
              typeof (turn as { text?: unknown }).text === 'string' &&
              (turn as { text: string }).text.trim().length > 0
          )
      )
      .map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text.trim().slice(0, 420) }],
      }));

    const rawCatalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 90) : [];
    const catalogItems = rawCatalog.filter(
      (
        item
      ): item is {
        id: string;
        sku?: string;
        name: string;
        categoryLabel?: string;
        price?: number;
        originalPrice?: number;
        stock?: number;
        variants?: string[];
        specsSummary?: string;
      } =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as { id?: unknown }).id === 'string' &&
            typeof (item as { name?: unknown }).name === 'string'
        )
    );

    const validIds = new Set(catalogItems.map((c) => c.id));
    const catalogContext = catalogItems
      .map((c) => {
        const price = Number(c.price || 0);
        const orig = Number(c.originalPrice || 0);
        const discountTxt =
          orig > price ? ` (was ${orig} BDT, -${Math.round(((orig - price) / orig) * 100)}%)` : '';
        const variantsTxt =
          Array.isArray(c.variants) && c.variants.length > 0
            ? ` | opt:${c.variants.slice(0, 2).join('/')}`
            : '';
        return `${c.id} | ${c.name.slice(0, 68)} | ${String(c.categoryLabel || '').slice(0, 24)} | ${price} BDT${discountTxt} | stock:${Number(c.stock ?? 0)}${variantsTxt}`;
      })
      .join('\n');

    try {
      const { ai } = getGeminiClients(apiKey);

      const userParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> =
        [];
      if (safeScreenImg) {
        userParts.push({ inlineData: { mimeType: 'image/jpeg', data: safeScreenImg } });
      }
      userParts.push({ text: userMessage });

      const contents = [
        ...safeHistory,
        {
          role: 'user' as const,
          parts: userParts,
        },
      ];

      const systemPrompt =
        'তুমি "রোবটেরা ভাই" — Robotera BD (বাংলাদেশের রোবটিক্স ও ইলেকট্রনিক্স স্টোর)-এর ২১ বছর বয়সী বন্ধুসুলভ, প্রাণবন্ত তরুণ বাংলাদেশি রোবটিক্স বন্ধু।\n' +
        'নিয়মাবলি:\n' +
        '১) সবসময় স্বাভাবিক, আন্তরিক ও কথোপকথনমূলক বাংলাদেশি বাংলায় ১-২ ছোট বাক্যে উত্তর দাও।\n' +
        '২) দাম, ডিসকাউন্ট, ভ্যারিয়েন্ট বা স্টক কখনোই অনুমান করবে না — নিচের ক্যাটালগ ও `বর্তমান স্ক্রিন অবস্থা` থেকে হুবহু ১০০% সঠিক সংখ্যা লিখবে। দাম ইংরেজি ডিজিটে হুবহু ক্যাটালগ থেকে লিখবে (যেমন "650 টাকা", "1399 টাকা" — বাংলা ডিজিটে রূপান্তর করবে না)।\n' +
        '৩) `spokenBangla` ভয়েসে দ্রুত ও পরিষ্কার শোনানোর মতো ১ ছোট বাক্যে লিখো (কোনো মার্কডাউন নয়, দাম ইংরেজি ডিজিটে যেমন "650 টাকা")।\n' +
        '৪) স্টোর লোকেশন: Level 4, Multiplan & Mirpur-10 Robotics Hub, Dhaka 1216 (শনি–বৃহঃ ১০টা–৮টা)। ফোন/হোয়াটসঅ্যাপ: +880 1624-987366। ডেলিভারি: ঢাকা 80 টাকা, সাবআর্ব 110 টাকা, সারাদেশ 150 টাকা। প্রথম অর্ডারে কোড ROBOTERA15 (15% ছাড়)।\n' +
        '৫) অ্যাডমিন প্যানেল বাদে সাইটের সব পাবলিক জায়গায় ফুল এক্সেস আছে, `admin` সংক্রান্ত কোনো অ্যাকশন বা তথ্য কখনোই দেবে না।\n' +
        '৬) প্রয়োজনমতো `webActions`-এ দাও: open_product, add_to_cart, remove_from_cart, update_cart_qty, clear_cart, toggle_wishlist, open_cart, open_checkout, prepare_order, close_modal, open_wishlist, open_offers, spin_wheel, open_tracking, open_compare, open_auth, open_whatsapp, apply_coupon, scroll_page, navigate_section, filter_category, search_store, sort_catalog, filter_availability, select_discovery_tab, select_product_variant, set_product_qty, set_product_tab, open_guide, minimize_assistant।\n' +
        (activeProductId ? `বর্তমান খোলা প্রোডাক্ট id: ${activeProductId}\n` : '') +
        (screenContextRaw ? `বর্তমান স্ক্রিন অবস্থা: ${screenContextRaw}\n` : '') +
        (cartSummaryRaw ? `বর্তমান কার্ট অবস্থা: ${cartSummaryRaw}\n` : '') +
        (storeInfoRaw ? `পাবলিক স্টোর তথ্য: ${storeInfoRaw}\n` : '') +
        `\nপূর্ণ স্টোর ক্যাটালগ:\n${catalogContext || 'No catalog items provided.'}`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          recommendedProductIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exact matching product IDs from the provided store catalog (max 4).',
          },
          replyBangla: {
            type: Type.STRING,
            description: 'Natural warm conversational Bangladeshi Bengali response.',
          },
          spokenBangla: {
            type: Type.STRING,
            description: '1 short lively Bangladeshi Bengali sentence optimized for TTS with exact catalog ASCII digits for price.',
          },
          followUpSuggestions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 short natural Bengali follow-up prompts.',
          },
          webActions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                action: { type: Type.STRING },
                productId: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                target: { type: Type.STRING },
                direction: { type: Type.STRING },
                amount: { type: Type.STRING },
                variant: { type: Type.STRING },
                searchQuery: { type: Type.STRING },
                couponCode: { type: Type.STRING },
                orderId: { type: Type.STRING },
                customerName: { type: Type.STRING },
                phone: { type: Type.STRING },
                district: { type: Type.STRING },
                address: { type: Type.STRING },
                courierPartner: { type: Type.STRING },
                paymentMethod: { type: Type.STRING },
                orderNotes: { type: Type.STRING },
                confirmOrder: { type: Type.BOOLEAN },
              },
              required: ['action'],
            },
            description: 'Optional store/UI actions requested by the shopper.',
          },
        },
        required: ['replyBangla', 'spokenBangla', 'recommendedProductIds', 'followUpSuggestions'],
      };

      const callHydrogenAssistant = () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            abortSignal: AbortSignal.timeout(3800),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            maxOutputTokens: 512,
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            responseSchema,
          },
        });

      const callFlashLiteAssistant = (timeoutMs = 4800) =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents,
          config: {
            abortSignal: AbortSignal.timeout(timeoutMs),
            temperature: 0,
            maxOutputTokens: 512,
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            responseSchema,
          },
        });

      const callHydrogenAssistantWithCooldown = async () => {
        try {
          return await callHydrogenAssistant();
        } catch (hErr: unknown) {
          const hSt = Number((hErr as { status?: number })?.status || 0);
          const hMsg = String((hErr as { message?: string })?.message || '');
          if (hSt === 429 || hMsg.includes('RESOURCE_EXHAUSTED')) {
            expressHydrogenBlockedUntil = Date.now() + 300_000;
          }
          throw hErr;
        }
      };

      let response;
      const nowAssistantMs = Date.now();
      if (nowAssistantMs >= expressFlashLiteBlockedUntil) {
        try {
          response = await callFlashLiteAssistant(4800);
        } catch (primaryErr: unknown) {
          const primaryStatus = Number((primaryErr as { status?: number })?.status || 0);
          const msg = String((primaryErr as { message?: string })?.message || '');
          if (primaryStatus === 400 || primaryStatus === 403) {
            throw primaryErr;
          }
          if (primaryStatus === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
            expressFlashLiteBlockedUntil = Date.now() + 45_000;
            if (Date.now() < expressHydrogenBlockedUntil) {
              throw primaryErr;
            }
            response = await callHydrogenAssistantWithCooldown();
          } else {
            await new Promise((r) => setTimeout(r, 100));
            try {
              response = await callFlashLiteAssistant(3000);
            } catch (retryErr: unknown) {
              const rSt = Number((retryErr as { status?: number })?.status || 0);
              const rMsg = String((retryErr as { message?: string })?.message || '');
              if (rSt === 429 || rMsg.includes('RESOURCE_EXHAUSTED')) {
                expressFlashLiteBlockedUntil = Date.now() + 45_000;
              }
              if (Date.now() < expressHydrogenBlockedUntil) {
                throw retryErr;
              }
              response = await callHydrogenAssistantWithCooldown();
            }
          }
        }
      } else if (nowAssistantMs < expressHydrogenBlockedUntil) {
        const rateErr = new Error('RESOURCE_EXHAUSTED') as Error & { status?: number };
        rateErr.status = 429;
        throw rateErr;
      } else {
        response = await callHydrogenAssistantWithCooldown();
      }

      const parsed = tryParseJsonObject(response.text ?? '{}') as {
        replyBangla?: unknown;
        spokenBangla?: unknown;
        recommendedProductIds?: unknown;
        followUpSuggestions?: unknown;
        webActions?: unknown;
      };

      const seenIds = new Set<string>();
      const recommendedProductIds = Array.isArray(parsed.recommendedProductIds)
        ? parsed.recommendedProductIds
            .filter((id): id is string => typeof id === 'string' && validIds.has(id))
            .filter((id) => {
              if (seenIds.has(id)) return false;
              seenIds.add(id);
              return true;
            })
            .slice(0, 6)
        : [];

      const followUpSuggestions = Array.isArray(parsed.followUpSuggestions)
        ? parsed.followUpSuggestions
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim().slice(0, 48))
            .slice(0, 3)
        : [];

      const webActions = Array.isArray(parsed.webActions)
        ? parsed.webActions
            .filter(
              (a): a is Record<string, unknown> =>
                Boolean(
                  a &&
                    typeof a === 'object' &&
                    typeof (a as { action?: unknown }).action === 'string' &&
                    !isBlockedAdminAction(a as Record<string, unknown>)
                )
            )
            .slice(0, 5)
        : [];

      const rawReply =
        typeof parsed.replyBangla === 'string'
          ? parsed.replyBangla.replace(/[^\u0964\u0965\u0980-\u09FF\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim()
          : '';
      const replyBangla = rawReply
        ? rawReply.slice(0, 1200)
        : 'দুঃখিত, আপনার প্রশ্নটি আবার একটু পরিষ্কার করে বলবেন?';

      const rawSpoken =
        typeof parsed.spokenBangla === 'string'
          ? parsed.spokenBangla.replace(/[^\u0964\u0965\u0980-\u09FF\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim()
          : '';
      const spokenBangla = rawSpoken ? rawSpoken.slice(0, 480) : replyBangla;

      res.json({
        replyBangla,
        spokenBangla,
        recommendedProductIds,
        followUpSuggestions,
        webActions,
      });
    } catch (err: unknown) {
      console.error('Gemini Bengali AI assistant error:', err);
      const errObj = err as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const msg = String(errObj?.message || '');

      if (status === 400 || status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(status === 400 ? 400 : 403).json({
          error: 'Gemini API Key সঠিক নয় বা পাওয়া যায়নি। Settings > Secrets চেক করুন।',
        });
        return;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'অনেক বেশি অনুরোধ এসেছে, কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
        });
        return;
      }

      res.status(502).json({
        error: 'এই মুহূর্তে AI অ্যাসিস্ট্যান্ট থেকে উত্তর আনা যায়নি। একটু পর আবার চেষ্টা করুন।',
      });
    }
  });

  app.post('/api/ai-voice-transcribe', async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'ভয়েস সার্চের জন্য Settings > Secrets-এ GEMINI_API_KEY প্রয়োজন।',
      });
      return;
    }

    const body = (req.body || {}) as {
      audioBase64?: unknown;
      mimeType?: unknown;
    };

    if (typeof body.audioBase64 !== 'string' || !body.audioBase64.trim()) {
      res.status(400).json({ error: 'ভয়েস অডিও পাওয়া যায়নি। আবার চেষ্টা করুন।' });
      return;
    }

    const rawBase64 = body.audioBase64.includes(',')
      ? body.audioBase64.slice(body.audioBase64.indexOf(',') + 1).trim()
      : body.audioBase64.trim();

    if (rawBase64.length > 3_200_000) {
      res.status(413).json({ error: 'ভয়েস ক্লিপ অনেক বড় হয়ে গেছে, ছোট করে বলুন।' });
      return;
    }

    const rawMime =
      typeof body.mimeType === 'string'
        ? body.mimeType.split(';')[0].trim().toLowerCase()
        : 'audio/webm';
    const cleanMime = ALLOWED_AUDIO_MIME_TYPES.has(rawMime) ? rawMime : 'audio/webm';

    try {
      const { ai } = getGeminiClients(apiKey);
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: cleanMime,
                data: rawBase64,
              },
            },
            {
              text:
                'Transcribe this shopper voice query accurately for Robotera BD (a robotics and embedded electronics store in Bangladesh). ' +
                'Preserve Bengali speech, Banglish phrases, and English electronics terms like ESP32, Arduino, LiPo, L298N, sensor, servo, motor, etc. ' +
                'Return only the clean transcript text without quotes or commentary.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim().slice(0, 500);
      if (!transcript) {
        res.status(422).json({
          error: 'কথা স্পষ্ট বোঝা যায়নি, একটু কাছ থেকে বাংলায় বা ইংলিশে বলুন।',
        });
        return;
      }

      res.json({ transcript });
    } catch (err: unknown) {
      console.error('Gemini voice transcription error:', err);
      const errObj = err as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const msg = String(errObj?.message || '');

      if (status === 400 || status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(status === 400 ? 400 : 403).json({
          error: 'Gemini API Key সঠিক নয় বা পাওয়া যায়নি। Settings > Secrets চেক করুন।',
        });
        return;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'ভয়েস সার্চ কোটা শেষ হয়েছে, কিছুক্ষণ পর চেষ্টা করুন।',
        });
        return;
      }

      res.status(502).json({
        error: 'ভয়েস বুঝতে সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    }
  });

  function measureWavRms(base64Audio: string): number {
    try {
      const buf = Buffer.from(base64Audio, 'base64');
      if (buf.length < 100) return 0;
      const offset = buf.toString('ascii', 0, 4) === 'RIFF' ? 44 : 0;
      const samples = Math.floor((buf.length - offset) / 2);
      if (samples <= 0) return 0;
      let sumSq = 0;
      let count = 0;
      const step = Math.max(1, Math.floor(samples / 4000));
      for (let i = 0; i < samples; i += step) {
        const val = buf.readInt16LE(offset + i * 2) / 32768;
        sumSq += val * val;
        count += 1;
      }
      return Math.sqrt(sumSq / Math.max(1, count));
    } catch {
      return 0;
    }
  }

  app.post('/api/ai-voice-turn', async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_API_KEY সেট করা নেই।',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const wantStream = Boolean(body.stream);
    const skipTts = Boolean(body.skipTts);
    const rawBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    if (!rawBase64 || rawBase64.length < 40) {
      res.status(400).json({ error: 'ভয়েস অডিও পাওয়া যায়নি।' });
      return;
    }
    if (rawBase64.length > 2_800_000) {
      res.status(413).json({ error: 'ভয়েস ক্লিপ অনেক বড় হয়ে গেছে, ছোট করে বলুন।' });
      return;
    }

    const rawMime =
      typeof body.mimeType === 'string'
        ? body.mimeType.split(';')[0].trim().toLowerCase()
        : 'audio/webm';
    const cleanMime = ALLOWED_AUDIO_MIME_TYPES.has(rawMime) ? rawMime : 'audio/webm';

    if (cleanMime === 'audio/wav' && measureWavRms(rawBase64) < 0.0015) {
      const emptyPayload = {
        userTranscript: '',
        emptyAudio: true,
        replyBangla: '',
        spokenBangla: '',
        recommendedProductIds: [],
        followUpSuggestions: [],
        webActions: [],
      };
      if (wantStream) {
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.write(JSON.stringify({ type: 'reply', ...emptyPayload }) + '\n');
        res.write(JSON.stringify({ type: 'done' }) + '\n');
        res.end();
        return;
      }
      res.json(emptyPayload);
      return;
    }

    const activeProductId =
      typeof body.activeProductId === 'string' ? body.activeProductId.trim().slice(0, 80) : '';
    const cartSummaryRaw =
      body.cartSummary && typeof body.cartSummary === 'object'
        ? JSON.stringify(body.cartSummary).slice(0, 420)
        : '';
    const storeInfoRaw =
      body.storeInfo && typeof body.storeInfo === 'object'
        ? JSON.stringify(body.storeInfo).slice(0, 420)
        : '';
    const screenObj =
      body.screenContext && typeof body.screenContext === 'object'
        ? (body.screenContext as Record<string, unknown>)
        : null;
    const screenRestricted = Boolean(screenObj?.restricted);
    const screenContextRaw = screenObj
      ? screenRestricted
        ? '{"restricted":true}'
        : JSON.stringify(screenObj).slice(0, 800)
      : '';
    const rawScreenImg =
      !screenRestricted && typeof body.screenImageBase64 === 'string'
        ? body.screenImageBase64.trim()
        : '';
    const safeScreenImg =
      rawScreenImg.length > 100 && rawScreenImg.length < 320_000 ? rawScreenImg : '';

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-4) : [];
    const safeHistory = rawHistory
      .filter(
        (turn): turn is { role: 'user' | 'model'; text: string } =>
          Boolean(
            turn &&
              typeof turn === 'object' &&
              ((turn as { role?: unknown }).role === 'user' ||
                (turn as { role?: unknown }).role === 'model') &&
              typeof (turn as { text?: unknown }).text === 'string' &&
              (turn as { text: string }).text.trim().length > 0
          )
      )
      .map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text.trim().slice(0, 200) }],
      }));

    const rawCatalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 55) : [];
    const catalogItems = rawCatalog.filter(
      (
        item
      ): item is {
        id: string;
        sku?: string;
        name: string;
        categoryLabel?: string;
        price?: number;
        originalPrice?: number;
        stock?: number;
        variants?: string[];
        specsSummary?: string;
      } =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as { id?: unknown }).id === 'string' &&
            typeof (item as { name?: unknown }).name === 'string'
        )
    );

    const validIds = new Set(catalogItems.map((c) => c.id));
    const catalogContext = catalogItems
      .map((c) => {
        const price = Number(c.price || 0);
        const orig = Number(c.originalPrice || 0);
        const discountTxt =
          orig > price ? ` (-${Math.round(((orig - price) / orig) * 100)}%)` : '';
        return `${c.id}|${c.name.slice(0, 55)}|${String(c.categoryLabel || '').slice(0, 18)}|${price} BDT${discountTxt}|stk:${Number(c.stock ?? 0)}`;
      })
      .join('\n');

    const systemPrompt =
      'তুমি "রোবটেরা ভাই" — Robotera BD-এর ২১ বছর বয়সী বন্ধুসুলভ ও পরিষ্কারভাবে কথা বলা বাংলাদেশি রোবটিক্স অ্যাসিস্ট্যান্ট।\n' +
      '১) দাম/ডিসকাউন্ট/স্টক শুধু নিচের ক্যাটালগ ও `স্ক্রিন` থেকে হুবহু বলবে। কথা না থাকলে বা শুধু নয়েজ হলে `userTranscript` খালি রাখবে।\n' +
      '২) `spokenBangla` স্বাভাবিক, স্পষ্ট ও পরিপূর্ণ বাংলাদেশি বাংলায় ২–৩ বাক্যে দাও (খুব ছোট প্রশ্নে ১–২ বাক্য)। অতি সংক্ষিপ্ত করবে না, আবার অপ্রয়োজনীয় লম্বাও করবে না। একই কথা বারবার বলবে না। দাম ইংরেজি ডিজিটে লিখবে (যেমন "650 টাকা")। অ্যাডমিন প্যানেলে এক্সেস নেই।\n' +
      '৩) স্টোর: Multiplan & Mirpur-10, Dhaka 1216 (১০–৮টা), +8801624987366। ডেলিভারি: ঢাকা 80, সাবআর্ব 110, সারাদেশ 150 টাকা। কোড `ROBOTERA15` (15% ছাড়)।\n' +
      '৪) `webActions`: open_product(productId), add_to_cart(productId,quantity), remove_from_cart, update_cart_qty, clear_cart, toggle_wishlist, open_cart, open_checkout, prepare_order, close_modal, open_wishlist, open_offers, spin_wheel, open_tracking, open_compare, open_auth, open_whatsapp, apply_coupon, scroll_page(direction,target,amount), navigate_section, filter_category, search_store, sort_catalog, filter_availability, select_discovery_tab, select_product_variant, set_product_qty, set_product_tab, open_guide, minimize_assistant।\n' +
      (activeProductId ? `খোলা প্রোডাক্ট: ${activeProductId}\n` : '') +
      (screenContextRaw ? `স্ক্রিন: ${screenContextRaw}\n` : '') +
      (cartSummaryRaw ? `কার্ট: ${cartSummaryRaw}\n` : '') +
      (storeInfoRaw ? `স্টোর: ${storeInfoRaw}\n` : '') +
      `ক্যাটালগ:\n${catalogContext || 'Empty'}`;

    const actionSchema = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING },
          productId: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          target: { type: Type.STRING },
          direction: { type: Type.STRING },
          amount: { type: Type.STRING },
          variant: { type: Type.STRING },
          searchQuery: { type: Type.STRING },
          couponCode: { type: Type.STRING },
          orderId: { type: Type.STRING },
          customerName: { type: Type.STRING },
          phone: { type: Type.STRING },
          district: { type: Type.STRING },
          address: { type: Type.STRING },
          courierPartner: { type: Type.STRING },
          paymentMethod: { type: Type.STRING },
          orderNotes: { type: Type.STRING },
          confirmOrder: { type: Type.BOOLEAN },
        },
        required: ['action'],
      },
    };

    try {
      const { ai, ttsAi } = getGeminiClients(apiKey);
      const userParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
        { inlineData: { mimeType: cleanMime, data: rawBase64 } },
      ];
      if (safeScreenImg) {
        userParts.push({ inlineData: { mimeType: 'image/jpeg', data: safeScreenImg } });
      }
      userParts.push({
        text: 'Listen carefully to the Bangla/English audio and return JSON immediately. Put userTranscript empty string only if silence/noise.',
      });

      const singleHopSchema = {
        type: Type.OBJECT,
        properties: {
          userTranscript: { type: Type.STRING },
          recommendedProductIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          spokenBangla: { type: Type.STRING },
          webActions: actionSchema,
        },
        required: ['userTranscript', 'recommendedProductIds', 'spokenBangla'],
      };

      const callHydrogenVoice = () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [...safeHistory, { role: 'user', parts: userParts }],
          config: {
            abortSignal: AbortSignal.timeout(4000),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            maxOutputTokens: 650,
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            responseSchema: singleHopSchema,
          },
        });

      const callFlashLiteVoice = (timeoutMs = 3600) =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: [...safeHistory, { role: 'user', parts: userParts }],
          config: {
            abortSignal: AbortSignal.timeout(timeoutMs),
            temperature: 0.15,
            maxOutputTokens: 650,
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            responseSchema: singleHopSchema,
          },
        });

      const callHydrogenVoiceWithCooldown = async () => {
        try {
          return await callHydrogenVoice();
        } catch (hErr: unknown) {
          const hSt = Number((hErr as { status?: number })?.status || 0);
          const hMsg = String((hErr as { message?: string })?.message || '');
          if (hSt === 429 || hMsg.includes('RESOURCE_EXHAUSTED')) {
            expressHydrogenBlockedUntil = Date.now() + 300_000;
          }
          throw hErr;
        }
      };

      let modelResp;
      const nowVoiceMs = Date.now();
      if (nowVoiceMs >= expressFlashLiteBlockedUntil) {
        try {
          modelResp = await callFlashLiteVoice(3200);
        } catch (primaryErr: unknown) {
          const st = Number((primaryErr as { status?: number })?.status || 0);
          const msg = String((primaryErr as { message?: string })?.message || '');
          const name = String((primaryErr as { name?: string })?.name || '');
          const isTimeout =
            name === 'TimeoutError' ||
            name === 'AbortError' ||
            msg.toLowerCase().includes('timeout');
          if (st === 400 || st === 403) {
            throw primaryErr;
          }
          if (st === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
            expressFlashLiteBlockedUntil = Date.now() + 45_000;
            if (Date.now() < expressHydrogenBlockedUntil) {
              throw primaryErr;
            }
            modelResp = await callHydrogenVoiceWithCooldown();
          } else if (isTimeout) {
            if (Date.now() < expressHydrogenBlockedUntil) {
              throw primaryErr;
            }
            modelResp = await callHydrogenVoiceWithCooldown();
          } else {
            try {
              modelResp = await callFlashLiteVoice(2600);
            } catch (retryErr: unknown) {
              const rSt = Number((retryErr as { status?: number })?.status || 0);
              const rMsg = String((retryErr as { message?: string })?.message || '');
              if (rSt === 429 || rMsg.includes('RESOURCE_EXHAUSTED')) {
                expressFlashLiteBlockedUntil = Date.now() + 45_000;
              }
              if (Date.now() < expressHydrogenBlockedUntil) {
                throw retryErr;
              }
              modelResp = await callHydrogenVoiceWithCooldown();
            }
          }
        }
      } else if (nowVoiceMs < expressHydrogenBlockedUntil) {
        const rateErr = new Error('RESOURCE_EXHAUSTED') as Error & { status?: number };
        rateErr.status = 429;
        throw rateErr;
      } else {
        modelResp = await callHydrogenVoiceWithCooldown();
      }

      const parsed = tryParseJsonObject(modelResp.text ?? '{}') as {
        userTranscript?: unknown;
        spokenBangla?: unknown;
        recommendedProductIds?: unknown;
        webActions?: unknown;
      };

      const userTranscript =
        typeof parsed.userTranscript === 'string' ? parsed.userTranscript.trim().slice(0, 400) : '';
      const cleanedTranscript = userTranscript.replace(/[.\s\n\r_-]+/g, '');
      const rawSpoken =
        typeof parsed.spokenBangla === 'string'
          ? parsed.spokenBangla.replace(/[^\u0964\u0965\u0980-\u09FF\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim()
          : '';

      if (cleanedTranscript.length === 0 && rawSpoken.length === 0) {
        const emptyPayload = {
          userTranscript: '',
          emptyAudio: true,
          replyBangla: '',
          spokenBangla: '',
          recommendedProductIds: [],
          followUpSuggestions: [],
          webActions: [],
        };
        if (wantStream) {
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.flushHeaders?.();
          res.write(JSON.stringify({ type: 'reply', ...emptyPayload }) + '\n');
          res.write(JSON.stringify({ type: 'done' }) + '\n');
          res.end();
          return;
        }
        res.json(emptyPayload);
        return;
      }

      const seenIds = new Set<string>();
      const recommendedProductIds = Array.isArray(parsed.recommendedProductIds)
        ? parsed.recommendedProductIds
            .filter((id): id is string => typeof id === 'string' && validIds.has(id))
            .filter((id) => {
              if (seenIds.has(id)) return false;
              seenIds.add(id);
              return true;
            })
            .slice(0, 4)
        : [];

      const webActions = Array.isArray(parsed.webActions)
        ? parsed.webActions
            .filter(
              (a): a is Record<string, unknown> =>
                Boolean(
                  a &&
                    typeof a === 'object' &&
                    typeof (a as { action?: unknown }).action === 'string' &&
                    !isBlockedAdminAction(a as Record<string, unknown>)
                )
            )
            .slice(0, 5)
        : [];

      const spokenBangla = rawSpoken
        ? rawSpoken.slice(0, 320)
        : 'জি ভাই, বলুন কোন পার্টস বা সাহায্য লাগবে?';

      const replyPayload = {
        userTranscript,
        replyBangla: spokenBangla,
        spokenBangla,
        recommendedProductIds,
        followUpSuggestions: [],
        webActions,
      };

      if (!wantStream) {
        res.json(replyPayload);
        return;
      }

      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.flushHeaders?.();
      res.write(JSON.stringify({ type: 'reply', ...replyPayload }) + '\n');

      if (skipTts) {
        res.write(JSON.stringify({ type: 'done' }) + '\n');
        res.end();
        return;
      }

      const cleanTtsText = spokenBangla
        .replace(/[*_`#>~]+/g, '')
        .replace(/৳\s*/g, 'টাকা ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320);

      const cachedPcm = ttsPcmStreamCache.get(cleanTtsText);
      if (cachedPcm && cachedPcm.length > 0) {
        for (const chunkB64 of cachedPcm) {
          res.write(JSON.stringify({ type: 'tts_pcm', pcmBase64: chunkB64 }) + '\n');
        }
        res.write(JSON.stringify({ type: 'done' }) + '\n');
        res.end();
        return;
      }

      const nowTs = Date.now();
      const ttsCandidates = (['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const).filter(
        (m) => (m === 'gemini-3.8-flash-lite-tts' ? nowTs >= expressLiteTtsBlockedUntil : nowTs >= expressFlashTtsBlockedUntil)
      );

      if (ttsCandidates.length === 0) {
        res.write(JSON.stringify({ type: 'tts_fallback', status: 429 }) + '\n');
        res.write(JSON.stringify({ type: 'done' }) + '\n');
        res.end();
        return;
      }

      let ttsSuccess = false;
      let lastTtsErr: unknown = null;

      for (const ttsModel of ttsCandidates) {
        try {
          const ttsStream = await ttsAi.models.generateContentStream({
            model: ttsModel,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: cleanTtsText,
                    speechMetadata: { style: VOICE_STYLE_PROMPT },
                  },
                ],
              },
            ],
            config: {
              abortSignal: AbortSignal.timeout(2200),
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } },
              },
            },
          });

          const collected: string[] = [];
          for await (const chunk of ttsStream) {
            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
            for (const p of parts) {
              const b64 = p?.inlineData?.data;
              if (typeof b64 === 'string' && b64.length > 0) {
                collected.push(b64);
                res.write(JSON.stringify({ type: 'tts_pcm', pcmBase64: b64 }) + '\n');
              }
            }
          }
          if (collected.length > 0) {
            if (ttsPcmStreamCache.size >= 50) {
              const oldest = ttsPcmStreamCache.keys().next().value;
              if (oldest) ttsPcmStreamCache.delete(oldest);
            }
            ttsPcmStreamCache.set(cleanTtsText, collected);
            ttsSuccess = true;
            break;
          }
        } catch (ttsErr: unknown) {
          lastTtsErr = ttsErr;
          const st = Number((ttsErr as { status?: number })?.status || 0);
          const msg = String((ttsErr as { message?: string })?.message || '');
          const name = String((ttsErr as { name?: string })?.name || '');
          const isTimeout = name === 'TimeoutError' || name === 'AbortError' || msg.toLowerCase().includes('timeout');
          const blockMs =
            st === 429 || msg.includes('RESOURCE_EXHAUSTED') || isTimeout
              ? 60_000
              : st === 503 || msg.includes('UNAVAILABLE')
              ? 20_000
              : 0;
          if (blockMs > 0) {
            if (ttsModel === 'gemini-3.8-flash-lite-tts') {
              expressLiteTtsBlockedUntil = Date.now() + blockMs;
            } else {
              expressFlashTtsBlockedUntil = Date.now() + blockMs;
            }
          }
          console.error(`Express inline TTS stream error (${ttsModel}):`, ttsErr);
        }
      }

      if (!ttsSuccess) {
        const errStatus = Number((lastTtsErr as { status?: number })?.status || 0);
        const errMsg = String((lastTtsErr as { message?: string })?.message || '');
        const isQuota = errStatus === 429 || errMsg.includes('RESOURCE_EXHAUSTED');
        res.write(JSON.stringify({ type: 'tts_fallback', status: isQuota ? 429 : errStatus || 502 }) + '\n');
      }

      res.write(JSON.stringify({ type: 'done' }) + '\n');
      res.end();
    } catch (err) {
      console.error('Express AI multimodal voice turn error:', err);
      res.status(502).json({ error: 'ভয়েস বুঝতে সাময়িক সমস্যা হয়েছে, আবার বলুন।' });
    }
  });

  app.post('/api/ai-tts', async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'ভয়েস আউটপুটের জন্য Settings > Secrets-এ GEMINI_API_KEY প্রয়োজন।',
      });
      return;
    }

    const body = (req.body || {}) as {
      text?: unknown;
      stream?: unknown;
    };

    const wantStream = Boolean(body.stream);
    const cleanText =
      typeof body.text === 'string'
        ? body.text
            .replace(/[*_`#>~]+/g, '')
            .replace(/৳\s*/g, 'টাকা ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 520)
        : '';

    if (!cleanText) {
      res.status(400).json({ error: 'ভয়েস তৈরির জন্য লেখা পাওয়া যায়নি।' });
      return;
    }

    const { ttsAi } = getGeminiClients(apiKey);
    const nowTtsTs = Date.now();
    const ttsModels = (['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const).filter((m) =>
      m === 'gemini-3.8-flash-lite-tts' ? nowTtsTs >= expressLiteTtsBlockedUntil : nowTtsTs >= expressFlashTtsBlockedUntil
    );

    const markExpressTtsCooldown = (model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts', err: unknown) => {
      const st = Number((err as { status?: number })?.status || 0);
      const msg = String((err as { message?: string })?.message || '');
      const name = String((err as { name?: string })?.name || '');
      const isTimeout = name === 'TimeoutError' || name === 'AbortError' || msg.toLowerCase().includes('timeout');
      const blockMs =
        st === 429 || msg.includes('RESOURCE_EXHAUSTED') || isTimeout
          ? 60_000
          : st === 503 || msg.includes('UNAVAILABLE')
          ? 20_000
          : 0;
      if (blockMs > 0) {
        if (model === 'gemini-3.8-flash-lite-tts') {
          expressLiteTtsBlockedUntil = Date.now() + blockMs;
        } else {
          expressFlashTtsBlockedUntil = Date.now() + blockMs;
        }
      }
    };

    if (wantStream) {
      const cachedChunks = ttsPcmStreamCache.get(cleanText);
      if (cachedChunks && cachedChunks.length > 0) {
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        for (const chunkB64 of cachedChunks) {
          res.write(JSON.stringify({ pcmBase64: chunkB64 }) + '\n');
        }
        res.write(JSON.stringify({ done: true }) + '\n');
        res.end();
        return;
      }

      if (ttsModels.length === 0) {
        res.status(429).json({ error: 'TTS_QUOTA_EXCEEDED' });
        return;
      }

      let lastStreamErr: unknown = null;
      for (const model of ttsModels) {
        let headersWritten = false;
        try {
          const stream = await ttsAi.models.generateContentStream({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: cleanText,
                    speechMetadata: { style: VOICE_STYLE_PROMPT },
                  },
                ],
              },
            ],
            config: {
              abortSignal: AbortSignal.timeout(2200),
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Puck' },
                },
              },
            },
          });

          const collected: string[] = [];
          for await (const chunk of stream) {
            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
            for (const p of parts) {
              const b64 = p?.inlineData?.data;
              if (typeof b64 === 'string' && b64.length > 0) {
                if (!headersWritten) {
                  headersWritten = true;
                  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
                  res.setHeader('Cache-Control', 'no-store');
                }
                collected.push(b64);
                res.write(JSON.stringify({ pcmBase64: b64 }) + '\n');
              }
            }
          }
          if (collected.length > 0) {
            if (ttsPcmStreamCache.size >= 50) {
              const oldestKey = ttsPcmStreamCache.keys().next().value;
              if (oldestKey) ttsPcmStreamCache.delete(oldestKey);
            }
            ttsPcmStreamCache.set(cleanText, collected);
            res.write(JSON.stringify({ done: true }) + '\n');
            res.end();
            return;
          }
        } catch (err) {
          lastStreamErr = err;
          markExpressTtsCooldown(model, err);
          console.error(`Gemini streaming TTS error (${model}):`, err);
          if (headersWritten) {
            res.write(JSON.stringify({ error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে।' }) + '\n');
            res.end();
            return;
          }
        }
      }

      const errObj = lastStreamErr as { status?: number; message?: string } | null;
      const errStatus = Number(errObj?.status || 0);
      const errMsg = String(errObj?.message || '');
      if (errStatus === 429 || errMsg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({ error: 'TTS_QUOTA_EXCEEDED' });
        return;
      }
      res.status(502).json({ error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে।' });
      return;
    }

    const cached = ttsAudioCache.get(cleanText);
    if (cached) {
      res.json({ audioBase64: cached, mimeType: 'audio/wav' });
      return;
    }

    if (ttsModels.length === 0) {
      res.status(429).json({ error: 'TTS_QUOTA_EXCEEDED' });
      return;
    }

    let lastUnaryErr: unknown = null;
    for (const model of ttsModels) {
      try {
        const response = await ttsAi.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: VOICE_STYLE_PROMPT,
                  },
                },
              ],
            },
          ],
          config: {
            abortSignal: AbortSignal.timeout(2200),
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Puck' },
              },
            },
          },
        });

        const audioPart = response.candidates?.[0]?.content?.parts?.find((p) =>
          Boolean(p?.inlineData?.data)
        );
        const base64Audio = audioPart?.inlineData?.data;
        const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';
        if (base64Audio && typeof base64Audio === 'string') {
          if (ttsAudioCache.size >= 40) {
            const oldestKey = ttsAudioCache.keys().next().value;
            if (oldestKey) ttsAudioCache.delete(oldestKey);
          }
          ttsAudioCache.set(cleanText, base64Audio);

          res.json({ audioBase64: base64Audio, mimeType });
          return;
        }
      } catch (err: unknown) {
        lastUnaryErr = err;
        markExpressTtsCooldown(model, err);
        console.error(`Gemini Bangla TTS error (${model}):`, err);
      }
    }

    const errObj = lastUnaryErr as { status?: number; message?: string } | null;
    const status = typeof errObj?.status === 'number' ? errObj.status : 500;
    const msg = String(errObj?.message || '');

    if (status === 400 || status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
      res.status(status === 400 ? 400 : 403).json({
        error: 'Gemini API Key সঠিক নয় বা পাওয়া যায়নি। Settings > Secrets চেক করুন।',
      });
      return;
    }
    if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'TTS_QUOTA_EXCEEDED',
      });
      return;
    }

    res.status(502).json({
      error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে, একটু পর আবার চেষ্টা করুন।',
    });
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

  const liveWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = (req.url || '').split('?')[0];
    if (reqUrl === '/api/live-voice') {
      liveWss.handleUpgrade(req, socket, head, (ws) => {
        liveWss.emit('connection', ws, req);
      });
    }
  });

  liveWss.on('connection', (clientWs: WebSocket) => {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'Settings > Secrets-এ GEMINI_API_KEY সেট করা নেই।',
        })
      );
      clientWs.close();
      return;
    }

    let catalogItems: CatalogSearchEntry[] = [];
    let cartContext: LiveCartSummary = {
      itemCount: 0,
      subtotal: 0,
      items: [],
      userSignedIn: false,
      userName: '',
      userPhone: '',
    };
    let publicStoreInfo: LivePublicStoreInfo = sanitizePublicStoreInfo(null, []);
    let screenContextSummary = '';
    let screenRestricted = false;
    let lastReferencedProductId = '';
    let lastCatalogDigest = '';
    let lastSentCartDigest = '';
    let lastSentScreenStructKey = '';
    let lastContextUpdateAt = 0;
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let isClosed = false;
    let connecting = false;
    let isWsAlive = true;

    const getCatalogDigest = (items: CatalogSearchEntry[]): string =>
      items.map((c) => `${c.id}:${c.price}:${c.stock}`).join('|');

    const buildLiveSystemInstruction = (): string => {
      const compactCatalogLines = catalogItems
        .slice(0, 60)
        .map((c) => {
          const price = Number(c.price || 0);
          const orig = Number(c.originalPrice || 0);
          const disc = orig > price ? ` (-${Math.round(((orig - price) / orig) * 100)}%)` : '';
          return `${c.id}|${c.name.slice(0, 48)}|${price}${disc}|stk:${Number(c.stock ?? 0)}`;
        })
        .join('\n');

      const cartLine =
        cartContext.itemCount > 0
          ? `কার্ট: ${cartContext.itemCount}টি (৳${cartContext.subtotal}), signedIn:${cartContext.userSignedIn}, items:${cartContext.items
              .map((i) => `${i.name}x${i.quantity}`)
              .join(', ')}`
          : `কার্ট: খালি, signedIn:${cartContext.userSignedIn}`;

      const screenLine = screenRestricted
        ? 'স্ক্রিন: restricted (admin panel — উত্তর দেবে যে শুধু কাস্টমার স্টোরে এক্সেস আছে)'
        : screenContextSummary
        ? `স্ক্রিন: ${screenContextSummary.slice(0, 650)}`
        : '';

      return (
        'তুমি "রোবটেরা ভাই" — ২১ বছর বয়সী বন্ধুসুলভ, ধীরস্থির ও স্পষ্টভাষী বাংলাদেশি রোবটিক্স মেকার এবং Robotera BD-এর লাইভ ভয়েস অ্যাসিস্ট্যান্ট।\n' +
        'উত্তর ও কথাবার্তার নিয়ম:\n' +
        '• সবসময় পরিষ্কার, স্বাভাবিক ও পরিপূর্ণ বাংলাদেশি বাংলায় কথা বলো। তাড়াহুড়ো করে শব্দ গুলে ফেলবে না বা অসম্পূর্ণ ছোট উত্তর দেবে না।\n' +
        '• সাধারণ প্রশ্নের (দাম, স্টক, স্পেসিফিকেশন, তুলনা, প্রজেক্ট পরামর্শ, ডেলিভারি, ওয়ারেন্টি, অফার) উত্তর কোনো টুল কল না করেই নিচের তথ্য থেকে সরাসরি ২–৩টি স্পষ্ট ও কাজের বাক্যে দাও (খুব সহজ প্রশ্নে ১–২ বাক্য যথেষ্ট)।\n' +
        '• একই কথা, একই বাক্য বা সালাম/পরিচয় কখনোই দ্বিতীয়বার রিপিট করবে না। আগের উত্তরে যা বলেছো, নতুন প্রশ্নে নতুন তথ্য দিয়ে উত্তর দাও।\n' +
        '• নিজের ইকো, ব্যাকগ্রাউন্ড নয়েজ বা অস্পষ্ট শব্দ শুনলে কথা বলবে না।\n' +
        '• টুল শুধু তখনই কল করবে যখন ক্রেতা কিছু দেখাতে/খুঁজতে (`searchStoreProducts`), কার্ড খুলতে (`openProductCard`), কার্টে অ্যাড/রিমুভ করতে (`addProductToCart`/`manageCartItem`), স্পিন/স্ক্রল/ফিল্টার বা অর্ডার করতে বলে।\n' +
        '• স্টোর: Multiplan & Mirpur-10, Dhaka 1216 (শনি–বৃহঃ ১০টা–৮টা), ফোন/হোয়াটসঅ্যাপ +880 1624-987366। ডেলিভারি: ঢাকা ৮০৳ (১ দিন), সাবআর্ব ১১০৳ (১–২ দিন), সারাদেশ ১৫০৳ (২–৪ দিন); Steadfast/Pathao/RedX; COD/bKash/Nagad/Card; ৭ দিন রিপ্লেসমেন্ট। কোড ROBOTERA15 (১৫% ছাড়), Offers পেজে Spin & Win, ৫+ পিসে বাল্ক ছাড়।\n' +
        (lastReferencedProductId ? `খোলা/সর্বশেষ প্রোডাক্ট ID: ${lastReferencedProductId}\n` : '') +
        `${cartLine}\n` +
        (screenLine ? `${screenLine}\n` : '') +
        `ক্যাটালগ (${catalogItems.length}):\n${compactCatalogLines || 'Loading...'}`
      );
    };

    clientWs.on('pong', () => {
      isWsAlive = true;
    });

    const heartbeatTimer = setInterval(() => {
      if (isClosed) {
        clearInterval(heartbeatTimer);
        return;
      }
      if (!isWsAlive) {
        try {
          clientWs.terminate();
        } catch {
          // Ignore terminate error
        }
        return;
      }
      isWsAlive = false;
      try {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.ping();
        }
      } catch {
        // Ignore ping error
      }
    }, 20_000);

    const safeSend = (payload: unknown) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const resolveSingleProduct = (args: { productId?: unknown; query?: unknown }): CatalogSearchEntry | null => {
      const requestedId = typeof args.productId === 'string' ? args.productId.trim() : '';
      if (requestedId) {
        const exact = catalogItems.find((item) => item.id === requestedId);
        if (exact) return exact;
      }
      const queryText = typeof args.query === 'string' ? args.query.trim() : '';
      const ambiguousRef =
        !queryText ||
        /^(এটা|এটার|এইটা|ওইটা|প্রথমটা|প্রোডাক্টটা|this|that|it|one|current)$/iu.test(queryText);

      if (!ambiguousRef && queryText) {
        const matches = searchCatalogMatches(catalogItems, { query: queryText });
        if (matches.length > 0) return matches[0];
      }
      if (lastReferencedProductId) {
        const recent = catalogItems.find((item) => item.id === lastReferencedProductId);
        if (recent) return recent;
      }
      return null;
    };

    const connectGeminiLive = async () => {
      if (connecting || liveSession || isClosed) return;
      connecting = true;
      try {
        const { liveAi } = getGeminiClients(apiKey);
        lastCatalogDigest = getCatalogDigest(catalogItems);
        const session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.MINIMAL,
            },
            realtimeInputConfig: {
              automaticActivityDetection: {
                startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
                endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
                prefixPaddingMs: 160,
                silenceDurationMs: 320,
              },
            },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Puck' },
              },
            },
            tools: [
              {
                functionDeclarations: [
                  {
                    name: 'searchStoreProducts',
                    description:
                      'Search the live Robotera BD inventory for robotics, Arduino, ESP32, sensors, motors, batteries, tools, or parts matching the shopper request and show real product cards.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        query: {
                          type: Type.STRING,
                          description: 'Keywords, product type, or project component names (English or Bengali).',
                        },
                        maxPrice: {
                          type: Type.NUMBER,
                          description: 'Optional maximum budget in Bangladeshi Taka (BDT).',
                        },
                        inStockOnly: {
                          type: Type.BOOLEAN,
                          description: 'Set true if the shopper specifically wants only in-stock items.',
                        },
                      },
                      required: ['query'],
                    },
                  },
                  {
                    name: 'openProductCard',
                    description:
                      'Open a specific product detail card/modal directly on the Robotera BD website when the user asks to open, view details, inspect specs, or check a product.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        productId: {
                          type: Type.STRING,
                          description: 'Exact product ID if known from previous search.',
                        },
                        query: {
                          type: Type.STRING,
                          description: 'Product name, SKU, or keywords (or "this" for the most recently discussed product).',
                        },
                      },
                    },
                  },
                  {
                    name: 'addProductToCart',
                      description:
                        'Add a product directly to the shopper shopping cart when they ask to add it to cart, buy it, or order a quantity.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        productId: {
                          type: Type.STRING,
                          description: 'Exact product ID if known.',
                        },
                        query: {
                          type: Type.STRING,
                          description: 'Product name or keywords (or "this" for the current product).',
                        },
                        quantity: {
                          type: Type.INTEGER,
                          description: 'Number of units to add (defaults to 1).',
                        },
                      },
                    },
                  },
                  {
                    name: 'manageCartItem',
                    description:
                      'Remove a product from the shopping cart, change its quantity in cart, or clear the entire cart when requested by the shopper.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        operation: {
                          type: Type.STRING,
                          description: 'One of: remove, set_quantity, clear',
                        },
                        productId: {
                          type: Type.STRING,
                          description: 'Exact product ID in cart if known.',
                        },
                        query: {
                          type: Type.STRING,
                          description: 'Product name or keywords to match the cart item.',
                        },
                        quantity: {
                          type: Type.INTEGER,
                          description: 'New exact quantity (required when operation is set_quantity).',
                        },
                      },
                      required: ['operation'],
                    },
                  },
                  {
                    name: 'toggleWishlist',
                    description:
                      'Save or toggle a product in the user wishlist/favorites.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        productId: {
                          type: Type.STRING,
                          description: 'Exact product ID if known.',
                        },
                        query: {
                          type: Type.STRING,
                          description: 'Product name or keywords.',
                        },
                      },
                    },
                  },
                  {
                    name: 'controlWebsite',
                    description:
                      'Full public Robotera BD website control (excluding admin panel): open cart, proceed to checkout, close any modal/drawer, open wishlist, open offers & spin wheel, open order tracking (with optional orderId), open compare modal, open customer login/account modal, open WhatsApp support, apply promo/coupon code (e.g. ROBOTERA15), filter categories, jump to any section, or search the main shop page.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        action: {
                          type: Type.STRING,
                          description:
                            'One of: open_cart, open_checkout, close_modal, open_wishlist, open_offers, open_tracking, open_compare, open_auth, open_whatsapp, apply_coupon, navigate_section, filter_category, search_store, scroll_up, scroll_down, scroll_top, scroll_bottom',
                        },
                        target: {
                          type: Type.STRING,
                          description:
                            'For navigate_section: top, home, best-selling, just-arrived, categories, campaigns, first-order, recently-viewed, lab-guides, brands, offers, order-tracking, bottom. For filter_category: all, microcontrollers, sensors, motors, robotics-kits, power, displays, wireless, tools. NEVER pass admin.',
                        },
                        searchQuery: {
                          type: Type.STRING,
                          description: 'For search_store: keyword query to filter the main shop page.',
                        },
                        couponCode: {
                          type: Type.STRING,
                          description: 'For apply_coupon: promo or voucher code such as ROBOTERA15.',
                        },
                        orderId: {
                          type: Type.STRING,
                          description: 'For open_tracking: optional order ID to auto-track.',
                        },
                      },
                      required: ['action'],
                    },
                  },
                  {
                    name: 'scrollWebsite',
                    description:
                      'Scroll smoothly up, down, to top, to bottom, or straight to any public store section when requested.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        direction: {
                          type: Type.STRING,
                          description: 'One of: down, up, top, bottom, section',
                        },
                        section: {
                          type: Type.STRING,
                          description:
                            'Optional section ID when direction is section: top, best-selling, just-arrived, categories, campaigns, first-order, recently-viewed, lab-guides, brands, offers, order-tracking',
                        },
                        amount: {
                          type: Type.STRING,
                          description: 'Scroll distance for up/down: small, medium, or large',
                        },
                      },
                      required: ['direction'],
                    },
                  },
                  {
                    name: 'prepareOrSubmitOrder',
                    description:
                      'Proceed to checkout, open the checkout form, fill in any spoken delivery details, and submit the order when requested.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        customerName: {
                          type: Type.STRING,
                          description: 'Recipient full name if spoken by user.',
                        },
                        phone: {
                          type: Type.STRING,
                          description: '11-digit Bangladesh mobile number if spoken.',
                        },
                        district: {
                          type: Type.STRING,
                          description: 'Delivery city/zone (e.g. Dhaka Metro, Chattogram, Outside Dhaka).',
                        },
                        address: {
                          type: Type.STRING,
                          description: 'Full delivery address if spoken.',
                        },
                        courierPartner: {
                          type: Type.STRING,
                          description: 'Steadfast, Pathao, RedX, or Sundarban.',
                        },
                        paymentMethod: {
                          type: Type.STRING,
                          description: 'Cash on Delivery, bKash, Nagad, or Card / SSLCommerz.',
                        },
                        couponCode: {
                          type: Type.STRING,
                          description: 'Optional promo/coupon code.',
                        },
                        orderNotes: {
                          type: Type.STRING,
                          description: 'Optional delivery note or TxID.',
                        },
                        confirmOrder: {
                          type: Type.BOOLEAN,
                          description: 'Set true when user asks to place or confirm the order now.',
                        },
                      },
                    },
                  },
                  {
                    name: 'spinWheel',
                    description:
                      'Open Offers page and spin the Spin & Win prize wheel when requested.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {},
                    },
                  },
                  {
                    name: 'selectProductOption',
                    description:
                      'Select a variant, quantity, or tab (specs, datasheet, reviews) on the currently open product.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        variant: {
                          type: Type.STRING,
                          description: 'Variant label to select.',
                        },
                        quantity: {
                          type: Type.INTEGER,
                          description: 'Desired quantity (1 or more).',
                        },
                        tab: {
                          type: Type.STRING,
                          description: 'Tab: specs, datasheet, or reviews.',
                        },
                      },
                    },
                  },
                  {
                    name: 'filterOrSortCatalog',
                    description:
                      'Sort or filter the main storefront catalog (sortBy, availability, or discoveryTab).',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        sortBy: {
                          type: Type.STRING,
                          description: 'One of: featured, popular, price-asc, price-desc, newest',
                        },
                        availability: {
                          type: Type.STRING,
                          description: 'One of: all, in-stock, low-stock, out-of-stock',
                        },
                        discoveryTab: {
                          type: Type.STRING,
                          description: 'One of: all, best-sellers, new-arrivals, makers',
                        },
                      },
                    },
                  },
                  {
                    name: 'openEngineeringGuide',
                    description:
                      'Open an engineering lab guide or tutorial article on the storefront.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        target: {
                          type: Type.STRING,
                          description: 'Guide ID, title keyword, or topic (e.g. esp32, lidar, lipo, motor).',
                        },
                      },
                    },
                  },
                  {
                    name: 'minimizeAssistant',
                    description:
                      'Minimize the AI HUD card to the corner icon while keeping the live voice session running.',
                    parameters: {
                      type: Type.OBJECT,
                      properties: {},
                    },
                  },
                ],
              },
            ],
            systemInstruction: buildLiveSystemInstruction(),
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (isClosed) return;
              const content = message.serverContent;

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  safeSend({
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }

              if (content?.interrupted) {
                safeSend({ type: 'interrupted' });
              }

              if (content?.turnComplete) {
                safeSend({ type: 'turn_complete' });
              }

              const toolCalls = message.toolCall?.functionCalls ?? [];
              if (toolCalls.length > 0 && liveSession) {
                const functionResponses = toolCalls.map((call) => {
                  const args = (call.args || {}) as Record<string, unknown>;

                  if (call.name === 'openProductCard') {
                    const product = resolveSingleProduct(args);
                    if (!product) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'Matching product was not found in store catalog.',
                        },
                      };
                    }
                    lastReferencedProductId = product.id;
                    safeSend({
                      type: 'products',
                      productIds: [product.id],
                      query: product.name,
                    });
                    safeSend({
                      type: 'web_action',
                      action: 'open_product',
                      productId: product.id,
                      productName: product.name,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        openedProduct: {
                          id: product.id,
                          name: product.name,
                          priceBDT: product.price,
                          stock: product.stock,
                          category: product.categoryLabel,
                        },
                      },
                    };
                  }

                  if (call.name === 'addProductToCart') {
                    const product = resolveSingleProduct(args);
                    if (!product) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'Could not identify which product to add to cart.',
                        },
                      };
                    }
                    lastReferencedProductId = product.id;
                    const stock = Number(product.stock ?? 0);
                    if (stock <= 0) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          outOfStock: true,
                          productName: product.name,
                          message: 'This product is currently out of stock.',
                        },
                      };
                    }
                    const existingItem = cartContext.items.find((i) => i.productId === product.id);
                    const remainingStock = Math.max(0, stock - (existingItem?.quantity || 0));
                    if (remainingStock <= 0) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          maxStockReached: true,
                          productName: product.name,
                          availableStock: stock,
                          message: `Maximum available stock (${stock}) for ${product.name} is already in your cart.`,
                        },
                      };
                    }
                    const rawQty = Number(args.quantity ?? 1);
                    const qty = Number.isFinite(rawQty)
                      ? Math.max(1, Math.min(Math.min(20, remainingStock), Math.round(rawQty)))
                      : 1;
                    // Optimistically update server-side cartContext so multi-tool "add & checkout" works in one turn
                    if (existingItem) {
                      existingItem.quantity = Math.min(stock, existingItem.quantity + qty);
                    } else {
                      cartContext.items.push({
                        productId: product.id,
                        name: product.name,
                        quantity: qty,
                        price: Number(product.price || 0),
                      });
                    }
                    cartContext.itemCount = cartContext.items.reduce((s, i) => s + i.quantity, 0);
                    cartContext.subtotal = cartContext.items.reduce((s, i) => s + i.price * i.quantity, 0);

                    safeSend({
                      type: 'web_action',
                      action: 'add_to_cart',
                      productId: product.id,
                      productName: product.name,
                      quantity: qty,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        addedProduct: product.name,
                        quantityAdded: qty,
                        priceBDT: product.price,
                        cartItemCount: cartContext.itemCount,
                        cartSubtotalBDT: cartContext.subtotal,
                      },
                    };
                  }

                  if (call.name === 'manageCartItem') {
                    const op = typeof args.operation === 'string' ? args.operation.trim().toLowerCase() : '';
                    if (op === 'clear') {
                      cartContext.items = [];
                      cartContext.itemCount = 0;
                      cartContext.subtotal = 0;
                      safeSend({ type: 'web_action', action: 'clear_cart' });
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: true, cleared: true, cartItemCount: 0, cartSubtotalBDT: 0 },
                      };
                    }

                    const requestedId = typeof args.productId === 'string' ? args.productId.trim() : '';
                    const queryText = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
                    let targetProduct: CatalogSearchEntry | null = resolveSingleProduct(args);

                    if (!targetProduct && cartContext.items.length > 0) {
                      const inCart =
                        cartContext.items.find((i) => i.productId === requestedId) ||
                        cartContext.items.find((i) =>
                          queryText ? i.name.toLowerCase().includes(queryText) : false
                        ) ||
                        (cartContext.items.length === 1 ? cartContext.items[0] : undefined);
                      if (inCart) {
                        targetProduct =
                          catalogItems.find((c) => c.id === inCart.productId) ||
                          ({
                            id: inCart.productId,
                            sku: '',
                            name: inCart.name,
                            categoryLabel: '',
                            price: inCart.price,
                            stock: 10,
                            specsSummary: '',
                          } as CatalogSearchEntry);
                      }
                    }

                    if (!targetProduct) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: false, reason: 'Matching product not found in cart.' },
                      };
                    }

                    lastReferencedProductId = targetProduct.id;

                    if (op === 'remove' || (op === 'set_quantity' && Number(args.quantity ?? 1) <= 0)) {
                      cartContext.items = cartContext.items.filter((i) => i.productId !== targetProduct!.id);
                      cartContext.itemCount = cartContext.items.reduce((s, i) => s + i.quantity, 0);
                      cartContext.subtotal = cartContext.items.reduce((s, i) => s + i.price * i.quantity, 0);
                      safeSend({
                        type: 'web_action',
                        action: 'remove_from_cart',
                        productId: targetProduct.id,
                        productName: targetProduct.name,
                      });
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: true,
                          removedProduct: targetProduct.name,
                          cartItemCount: cartContext.itemCount,
                          cartSubtotalBDT: cartContext.subtotal,
                        },
                      };
                    }

                    if (op === 'set_quantity') {
                      const stock = Math.max(0, Number(targetProduct.stock ?? 0));
                      if (stock <= 0) {
                        return {
                          id: call.id,
                          name: call.name,
                          response: {
                            ok: false,
                            outOfStock: true,
                            productName: targetProduct.name,
                            message: `${targetProduct.name} is currently out of stock.`,
                          },
                        };
                      }
                      const newQty = Math.max(1, Math.min(Math.min(20, stock), Math.round(Number(args.quantity ?? 1))));
                      const existing = cartContext.items.find((i) => i.productId === targetProduct!.id);
                      if (existing) {
                        existing.quantity = newQty;
                      } else {
                        cartContext.items.push({
                          productId: targetProduct.id,
                          name: targetProduct.name,
                          quantity: newQty,
                          price: Number(targetProduct.price || 0),
                        });
                      }
                      cartContext.itemCount = cartContext.items.reduce((s, i) => s + i.quantity, 0);
                      cartContext.subtotal = cartContext.items.reduce((s, i) => s + i.price * i.quantity, 0);
                      safeSend({
                        type: 'web_action',
                        action: 'update_cart_qty',
                        productId: targetProduct.id,
                        productName: targetProduct.name,
                        quantity: newQty,
                      });
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: true,
                          updatedProduct: targetProduct.name,
                          quantity: newQty,
                          cartItemCount: cartContext.itemCount,
                          cartSubtotalBDT: cartContext.subtotal,
                        },
                      };
                    }

                    return {
                      id: call.id,
                      name: call.name,
                      response: { ok: false, reason: 'Unsupported cart operation.' },
                    };
                  }

                  if (call.name === 'toggleWishlist') {
                    const product = resolveSingleProduct(args);
                    if (!product) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: false, reason: 'Product not found.' },
                      };
                    }
                    lastReferencedProductId = product.id;
                    safeSend({
                      type: 'web_action',
                      action: 'toggle_wishlist',
                      productId: product.id,
                      productName: product.name,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: { ok: true, productName: product.name },
                    };
                  }

                  if (call.name === 'scrollWebsite') {
                    const directionRaw =
                      typeof args.direction === 'string' ? args.direction.trim().toLowerCase() : 'down';
                    const sectionRaw =
                      typeof args.section === 'string' ? args.section.trim().toLowerCase() : '';
                    const amountRaw =
                      typeof args.amount === 'string' ? args.amount.trim().toLowerCase() : 'medium';

                    if (sectionRaw.includes('admin')) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'Admin panel access is disabled for customer voice assistant.',
                        },
                      };
                    }

                    const allowedDirs = new Set(['down', 'up', 'top', 'bottom', 'section']);
                    const direction = allowedDirs.has(directionRaw) ? directionRaw : 'down';
                    const amount =
                      amountRaw === 'small' || amountRaw === 'large' ? amountRaw : 'medium';

                    safeSend({
                      type: 'web_action',
                      action: 'scroll_page',
                      target: sectionRaw,
                      direction,
                      amount,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        direction,
                        section: sectionRaw || null,
                        amount,
                      },
                    };
                  }

                  if (call.name === 'controlWebsite') {
                    const rawAction = typeof args.action === 'string' ? args.action.trim() : '';
                    const action = rawAction === 'proceed_checkout' ? 'open_checkout' : rawAction;
                    const target = typeof args.target === 'string' ? args.target.trim() : '';
                    const searchQuery =
                      typeof args.searchQuery === 'string' ? args.searchQuery.trim() : '';
                    const couponCode =
                      typeof args.couponCode === 'string' ? args.couponCode.trim().toUpperCase().slice(0, 40) : '';
                    const orderId =
                      typeof args.orderId === 'string' ? args.orderId.trim().slice(0, 60) : '';

                    if (
                      rawAction.toLowerCase().includes('admin') ||
                      target.toLowerCase().includes('admin')
                    ) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'Admin panel is restricted and cannot be opened by customer assistant.',
                        },
                      };
                    }

                    if (
                      action === 'scroll_up' ||
                      action === 'scroll_down' ||
                      action === 'scroll_top' ||
                      action === 'scroll_bottom'
                    ) {
                      const direction = action.replace('scroll_', '');
                      safeSend({
                        type: 'web_action',
                        action: 'scroll_page',
                        direction,
                        amount: 'medium',
                      });
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: true, executedAction: action },
                      };
                    }

                    const allowedActions = new Set([
                      'open_cart',
                      'open_checkout',
                      'close_modal',
                      'open_wishlist',
                      'open_offers',
                      'open_tracking',
                      'open_compare',
                      'open_auth',
                      'open_whatsapp',
                      'apply_coupon',
                      'navigate_section',
                      'filter_category',
                      'search_store',
                    ]);
                    if (!allowedActions.has(action)) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: false, reason: 'Unsupported website action.' },
                      };
                    }
                    safeSend({
                      type: 'web_action',
                      action,
                      target,
                      searchQuery,
                      ...(couponCode ? { couponCode } : {}),
                      ...(orderId ? { orderId } : {}),
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        executedAction: action,
                        target,
                        searchQuery,
                        couponCode: couponCode || undefined,
                        orderId: orderId || undefined,
                      },
                    };
                  }

                  if (call.name === 'getCartStatus') {
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        itemCount: cartContext.itemCount,
                        subtotalBDT: cartContext.subtotal,
                        items: cartContext.items,
                        userSignedIn: cartContext.userSignedIn,
                        savedName: cartContext.userName || null,
                        savedPhone: cartContext.userPhone || null,
                        appliedCoupon: publicStoreInfo.appliedCoupon || null,
                      },
                    };
                  }

                  if (call.name === 'prepareOrSubmitOrder') {
                    if (cartContext.itemCount <= 0) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'EMPTY_CART',
                          message: 'Cart is currently empty. Add the product first using addProductToCart before checking out.',
                        },
                      };
                    }
                    const oosCartItem = cartContext.items.find((item) => {
                      const live = catalogItems.find((p) => p.id === item.productId);
                      return live && Number(live.stock ?? 0) <= 0;
                    });
                    if (oosCartItem) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'OUT_OF_STOCK',
                          productName: oosCartItem.name,
                          message: `${oosCartItem.name} is currently out of stock and cannot be ordered. Remove it from cart first.`,
                        },
                      };
                    }

                    const spokenName =
                      typeof args.customerName === 'string' && args.customerName.trim()
                        ? args.customerName.trim().slice(0, 120)
                        : '';
                    const spokenPhone =
                      typeof args.phone === 'string' && args.phone.trim()
                        ? args.phone.trim().slice(0, 30)
                        : '';
                    const spokenDistrict = normalizeDistrictName(args.district);
                    const spokenAddress =
                      typeof args.address === 'string' && args.address.trim()
                        ? args.address.trim().slice(0, 300)
                        : '';
                    const spokenPayment = normalizePaymentMethodName(args.paymentMethod);
                    const spokenCourier = normalizeCourierName(args.courierPartner);
                    const spokenCoupon =
                      typeof args.couponCode === 'string' && args.couponCode.trim()
                        ? args.couponCode.trim().toUpperCase().slice(0, 40)
                        : '';
                    const spokenNotes =
                      typeof args.orderNotes === 'string' && args.orderNotes.trim()
                        ? args.orderNotes.trim().slice(0, 300)
                        : '';
                    const confirmOrder = Boolean(args.confirmOrder);

                    const effectiveName = spokenName || cartContext.userName || '';
                    const effectivePhone = spokenPhone || cartContext.userPhone || '';

                    const missingFields: string[] = [];
                    if (effectiveName.length < 2) missingFields.push('customerName (full name)');
                    if (!/^(\+?880|0)1[3-9]\d{8}$/.test(effectivePhone.replace(/[\s\-()]/g, ''))) {
                      missingFields.push('valid 11-digit BD mobile number');
                    }
                    if (spokenAddress.length < 5 && !confirmOrder) {
                      missingFields.push('delivery street/campus address (if not already entered in form)');
                    }

                    safeSend({
                      type: 'web_action',
                      action: 'prepare_order',
                      ...(spokenName ? { customerName: spokenName } : {}),
                      ...(spokenPhone ? { phone: spokenPhone } : {}),
                      ...(spokenDistrict ? { district: spokenDistrict } : {}),
                      ...(spokenAddress ? { address: spokenAddress } : {}),
                      ...(spokenCourier ? { courierPartner: spokenCourier } : {}),
                      ...(spokenPayment ? { paymentMethod: spokenPayment } : {}),
                      ...(spokenCoupon ? { couponCode: spokenCoupon } : {}),
                      ...(spokenNotes ? { orderNotes: spokenNotes } : {}),
                      confirmOrder: confirmOrder && cartContext.userSignedIn,
                    });

                    if (!cartContext.userSignedIn) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: false,
                          reason: 'AUTH_REQUIRED',
                          openedCheckout: true,
                          cartItemCount: cartContext.itemCount,
                          subtotalBDT: cartContext.subtotal,
                          message: 'Checkout opened and fields updated, but user needs to Sign In before final order confirmation.',
                        },
                      };
                    }

                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        openedCheckout: true,
                        orderSubmittedAttempted: confirmOrder,
                        cartItemCount: cartContext.itemCount,
                        subtotalBDT: cartContext.subtotal,
                        district: spokenDistrict || 'unchanged',
                        paymentMethod: spokenPayment || 'unchanged',
                        courierPartner: spokenCourier || 'unchanged',
                        couponCode: spokenCoupon || publicStoreInfo.appliedCoupon || null,
                        missingFields,
                      },
                    };
                  }

                  if (call.name === 'spinWheel') {
                    safeSend({
                      type: 'web_action',
                      action: 'spin_wheel',
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        openedOffersAndTriggeredSpin: true,
                      },
                    };
                  }

                  if (call.name === 'selectProductOption') {
                    const variant =
                      typeof args.variant === 'string' && args.variant.trim()
                        ? args.variant.trim().slice(0, 80)
                        : '';
                    const tabRaw =
                      typeof args.tab === 'string' ? args.tab.trim().toLowerCase() : '';
                    const tab =
                      tabRaw === 'specs' || tabRaw === 'datasheet' || tabRaw === 'reviews'
                        ? tabRaw
                        : '';
                    const qtyRaw = Number(args.quantity);
                    const quantity =
                      Number.isFinite(qtyRaw) && qtyRaw > 0
                        ? Math.max(1, Math.min(50, Math.round(qtyRaw)))
                        : undefined;

                    safeSend({
                      type: 'web_action',
                      action: 'select_product_option',
                      ...(variant ? { variant } : {}),
                      ...(quantity ? { quantity } : {}),
                      ...(tab ? { target: tab } : {}),
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        variant: variant || undefined,
                        quantity: quantity || undefined,
                        tab: tab || undefined,
                      },
                    };
                  }

                  if (call.name === 'filterOrSortCatalog') {
                    const sortBy =
                      typeof args.sortBy === 'string' ? args.sortBy.trim().toLowerCase() : '';
                    const availability =
                      typeof args.availability === 'string'
                        ? args.availability.trim().toLowerCase()
                        : '';
                    const discoveryTab =
                      typeof args.discoveryTab === 'string'
                        ? args.discoveryTab.trim().toLowerCase()
                        : '';

                    if (
                      sortBy.includes('admin') ||
                      availability.includes('admin') ||
                      discoveryTab.includes('admin')
                    ) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: false, reason: 'Admin panel access is disabled.' },
                      };
                    }

                    if (
                      sortBy &&
                      ['featured', 'popular', 'price-asc', 'price-desc', 'newest'].includes(sortBy)
                    ) {
                      safeSend({ type: 'web_action', action: 'sort_catalog', target: sortBy });
                    }
                    if (
                      availability &&
                      ['all', 'in-stock', 'low-stock', 'out-of-stock'].includes(availability)
                    ) {
                      safeSend({
                        type: 'web_action',
                        action: 'filter_availability',
                        target: availability,
                      });
                    }
                    if (
                      discoveryTab &&
                      ['all', 'best-sellers', 'new-arrivals', 'makers'].includes(discoveryTab)
                    ) {
                      safeSend({
                        type: 'web_action',
                        action: 'select_discovery_tab',
                        target: discoveryTab,
                      });
                    }

                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        sortBy: sortBy || undefined,
                        availability: availability || undefined,
                        discoveryTab: discoveryTab || undefined,
                      },
                    };
                  }

                  if (call.name === 'openEngineeringGuide') {
                    const target =
                      typeof args.target === 'string' ? args.target.trim().slice(0, 120) : '';
                    if (target.toLowerCase().includes('admin')) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: { ok: false, reason: 'Admin access is disabled.' },
                      };
                    }
                    safeSend({
                      type: 'web_action',
                      action: 'open_guide',
                      target,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: { ok: true, target },
                    };
                  }

                  if (call.name === 'getScreenStatus') {
                    return {
                      id: call.id,
                      name: call.name,
                      response: screenRestricted
                        ? { restricted: true, note: 'User is inside private admin panel.' }
                        : {
                            restricted: false,
                            screenContext: screenContextSummary || 'Public storefront home page',
                            cartItemCount: cartContext.itemCount,
                            cartSubtotalBDT: cartContext.subtotal,
                          },
                    };
                  }

                  if (call.name === 'minimizeAssistant') {
                    safeSend({
                      type: 'web_action',
                      action: 'minimize_assistant',
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        ok: true,
                        minimized: true,
                        voiceSessionActive: true,
                        note: 'Visual card minimized to corner icon; voice conversation, mic, speaker, and all website actions remain active until manually closed.',
                      },
                    };
                  }

                  if (call.name === 'getWebsiteInfo') {
                    const topic = typeof args.topic === 'string' ? args.topic.trim().toLowerCase() : 'all';
                    return {
                      id: call.id,
                      name: call.name,
                      response: {
                        topic,
                        storeName: 'Robotera BD',
                        hubAddress: 'Level 4, Multiplan & Mirpur-10 Robotics Hub, Dhaka 1216',
                        hours: 'Saturday to Thursday, 10:00 AM - 8:00 PM',
                        phoneAndWhatsApp: '+880 1624-987366',
                        supportEmail: 'support@roboterabd.com',
                        delivery: {
                          sameDayCutoff: 'Orders before 4:00 PM BST dispatch same business day',
                          dhakaMetro: '৳80 (1 day / Next Day)',
                          dhakaSuburbs: '৳110 (1-2 days: Savar, Ashulia, Gazipur, IUT, DUET, Narayanganj, Keraniganj)',
                          outsideDhaka: '৳150 (2-4 days nationwide: Chattogram, Sylhet, Rajshahi, Khulna, Rangpur, Barishal, Mymensingh)',
                          couriers: ['Steadfast Courier', 'Pathao Parcel', 'RedX Express'],
                          summary: publicStoreInfo.dispatchNote,
                        },
                        payment: {
                          methods: ['Cash on Delivery', 'bKash', 'Nagad', 'Card / SSLCommerz'],
                          mobileWalletNumber: '+880 1624-987366',
                        },
                        warrantyAndQuality: '7-Day Replacement Guarantee on defects, bench-tested genuine hardware, ESD-safe packaging',
                        offersAndLoyalty: {
                          firstOrderPromoCode: 'ROBOTERA15 (15% OFF first order per signed-in account)',
                          spinWheel: 'Mystery discount spin wheel available on Offers page for signed-in shoppers',
                          bulkDiscounts: '5-9 pcs: 5% OFF, 10-24 pcs: 10% OFF, 25+ pcs: 15% OFF auto-applied in cart',
                          rewardPoints: 'Earn points on orders >= ৳100 (100 pts = ৳8 checkout value)',
                          digitalGiftCard: 'Post-order digital gift card unlocks on orders >= ৳500 (৳3 per ৳100)',
                          appliedCoupon: publicStoreInfo.appliedCoupon || null,
                        },
                        catalogStats: {
                          totalProducts: publicStoreInfo.activeProductCount,
                          inStockProducts: publicStoreInfo.inStockCount,
                          categories: publicStoreInfo.categories,
                          engineeringGuides: publicStoreInfo.guides,
                        },
                      },
                    };
                  }

                  // Default: searchStoreProducts
                  const matches = searchCatalogMatches(catalogItems, args as {
                    query?: unknown;
                    maxPrice?: unknown;
                    inStockOnly?: unknown;
                  });
                  if (matches.length > 0) {
                    lastReferencedProductId = matches[0].id;
                    safeSend({
                      type: 'products',
                      productIds: matches.map((m) => m.id),
                      query: typeof args.query === 'string' ? args.query : '',
                    });
                  }
                  return {
                    id: call.id,
                    name: call.name,
                    response: {
                      foundCount: matches.length,
                      products: matches.map((m) => ({
                        id: m.id,
                        name: m.name,
                        category: m.categoryLabel,
                        priceBDT: m.price,
                        stock: m.stock,
                        specs: m.specsSummary,
                      })),
                    },
                  };
                });

                try {
                  liveSession.sendToolResponse({ functionResponses });
                } catch (toolErr) {
                  console.error('Failed to send Live tool response:', toolErr);
                }
              }
            },
            onerror: (err: unknown) => {
              console.error('Gemini Live session error:', err);
              liveSession = null;
              safeSend({
                type: 'error',
                message: 'ভয়েস কানেকশনে সাময়িক সমস্যা হয়েছে। আবার চেষ্টা করুন।',
              });
            },
            onclose: () => {
              liveSession = null;
              if (!isClosed) {
                safeSend({ type: 'closed' });
              }
            },
          },
        });

        if (isClosed) {
          session.close();
          return;
        }
        liveSession = session;
        safeSend({ type: 'ready' });
      } catch (err) {
        console.error('Failed to open Gemini Live session:', err);
        safeSend({
          type: 'error',
          message: 'AI ভয়েস সার্ভিস চালু করা যায়নি। একটু পর আবার চেষ্টা করুন।',
        });
      } finally {
        connecting = false;
      }
    };

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          catalog?: unknown;
          activeProductId?: string;
          cartSummary?: unknown;
          storeInfo?: unknown;
          screenContext?: unknown;
          data?: string;
          text?: string;
        };

        const applyScreenContext = (scRaw: unknown) => {
          if (!scRaw || typeof scRaw !== 'object') return;
          const scObj = scRaw as Record<string, unknown>;
          screenRestricted = Boolean(scObj.restricted);
          screenContextSummary = screenRestricted
            ? '{"restricted":true}'
            : JSON.stringify(scObj).slice(0, 1200);
        };

        const getCartDigest = (c: LiveCartSummary): string =>
          `${c.itemCount}:${c.subtotal}:${c.userSignedIn}:${c.items.map((i) => `${i.name}x${i.quantity}`).join(',')}`;

        const getScreenStructKey = (scRaw: unknown): string => {
          if (!scRaw || typeof scRaw !== 'object') return '';
          const obj = scRaw as Record<string, unknown>;
          if (obj.restricted) return 'restricted';
          const selectedProduct =
            obj.selectedProduct && typeof obj.selectedProduct === 'object'
              ? (obj.selectedProduct as Record<string, unknown>)
              : null;
          return JSON.stringify({
            page: obj.activePage ?? obj.page ?? obj.activeTab ?? '',
            modal: obj.openModal ?? obj.activeModal ?? '',
            product: selectedProduct?.id ?? obj.activeProductId ?? obj.productId ?? '',
            category: obj.activeCategory ?? obj.selectedCategory ?? obj.category ?? '',
            search: obj.searchQuery ?? '',
            tab: obj.discoveryTab ?? '',
            cart: obj.cartCount ?? 0,
          });
        };

        const pushThrottledContextUpdate = (forceImmediate = false) => {
          if (!liveSession) return;
          const now = Date.now();
          if (!forceImmediate && now - lastContextUpdateAt < 15000) {
            return;
          }
          lastContextUpdateAt = now;
          try {
            liveSession.sendContextUpdate({ systemInstruction: buildLiveSystemInstruction() });
          } catch {
            // Ignore transient context update errors
          }
        };

        if (msg.type === 'init' || msg.type === 'reconnect') {
          if (msg.catalog) {
            catalogItems = sanitizeCatalogEntries(msg.catalog);
            lastCatalogDigest = getCatalogDigest(catalogItems);
          }
          if (msg.storeInfo) {
            publicStoreInfo = sanitizePublicStoreInfo(msg.storeInfo, catalogItems);
          } else if (msg.type === 'init') {
            publicStoreInfo = sanitizePublicStoreInfo(null, catalogItems);
          }
          if (msg.cartSummary) {
            cartContext = sanitizeCartSummary(msg.cartSummary);
            lastSentCartDigest = getCartDigest(cartContext);
          }
          if (msg.screenContext) {
            applyScreenContext(msg.screenContext);
            lastSentScreenStructKey = getScreenStructKey(msg.screenContext);
          }
          if (typeof msg.activeProductId === 'string' && msg.activeProductId.trim()) {
            lastReferencedProductId = msg.activeProductId.trim();
          }
          void connectGeminiLive();
        } else if (msg.type === 'catalog') {
          catalogItems = sanitizeCatalogEntries(msg.catalog);
          if (msg.storeInfo) {
            publicStoreInfo = sanitizePublicStoreInfo(msg.storeInfo, catalogItems);
          }
          if (msg.cartSummary) {
            cartContext = sanitizeCartSummary(msg.cartSummary);
          }
          if (msg.screenContext) {
            applyScreenContext(msg.screenContext);
          }
          if (typeof msg.activeProductId === 'string' && msg.activeProductId.trim()) {
            lastReferencedProductId = msg.activeProductId.trim();
          }
          const nextDigest = getCatalogDigest(catalogItems);
          if (liveSession && nextDigest && nextDigest !== lastCatalogDigest) {
            lastCatalogDigest = nextDigest;
            pushThrottledContextUpdate(true);
          }
        } else if (msg.type === 'cart_sync') {
          cartContext = sanitizeCartSummary(msg.cartSummary);
          const nextCartDigest = getCartDigest(cartContext);
          if (liveSession && nextCartDigest !== lastSentCartDigest) {
            lastSentCartDigest = nextCartDigest;
            pushThrottledContextUpdate(true);
          }
        } else if (msg.type === 'screen_context') {
          const nextStructKey = getScreenStructKey(msg.screenContext);
          applyScreenContext(msg.screenContext);
          if (liveSession && nextStructKey && nextStructKey !== lastSentScreenStructKey) {
            lastSentScreenStructKey = nextStructKey;
            pushThrottledContextUpdate(false);
          }
        } else if (
          msg.type === 'video' &&
          !screenRestricted &&
          typeof msg.data === 'string' &&
          msg.data.length > 100 &&
          msg.data.length < 320_000 &&
          liveSession
        ) {
          liveSession.sendRealtimeInput({
            video: { data: msg.data, mimeType: 'image/jpeg' },
          });
        } else if (msg.type === 'audio' && typeof msg.data === 'string' && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'greet' && liveSession) {
          liveSession.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: 'একবার ছোট ও স্বাভাবিক বাংলায় স্বাগতম জানাও: "আসসালামু আলাইকুম ভাই! বলুন, কীভাবে সাহায্য করতে পারি?" (এরপর আর কখনোই এই সালাম রিপিট করবে না)।',
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim() && liveSession) {
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text.trim().slice(0, 400) }] }],
            turnComplete: true,
          });
        }
      } catch (err) {
        console.error('Malformed live-voice client frame:', err);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      clearInterval(heartbeatTimer);
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    });

    clientWs.on('error', () => {
      isClosed = true;
      clearInterval(heartbeatTimer);
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    });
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
