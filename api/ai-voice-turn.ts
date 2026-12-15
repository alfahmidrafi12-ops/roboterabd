import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
  write?: (chunk: string) => boolean;
  end?: () => void;
}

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
let sharedAi: GoogleGenAI | null = null;
let cachedTtsKey = '';
let sharedTtsAi: GoogleGenAI | null = null;
const inlineTtsPcmCache = new Map<string, string[]>();
let flashLiteBlockedUntil = 0;
let hydrogenBlockedUntil = 0;
let flashLiteTtsBlockedUntil = 0;
let flashTtsBlockedUntil = 0;

const VOICE_STYLE_PROMPT =
  'Upbeat, crisp, warm 21-year-old Bangladeshi young male robotics engineer from Dhaka speaking lively conversational Bengali at a brisk natural pace, clear pronunciation of English tech terms';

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

function getAiClient(apiKey: string): GoogleGenAI {
  if (!sharedAi || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

function getTtsClient(apiKey: string): GoogleGenAI {
  if (!sharedTtsAi || cachedTtsKey !== apiKey) {
    cachedTtsKey = apiKey;
    sharedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedTtsAi;
}

function parseJsonBody(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore malformed JSON string
    }
  }
  return {};
}

function isBlockedAdminAction(act: Record<string, unknown>): boolean {
  const actionStr = String(act.action || '').toLowerCase();
  const targetStr = String(act.target || '').toLowerCase();
  return actionStr.includes('admin') || targetStr.includes('admin');
}

function measureWavRms(base64Audio: string): number {
  try {
    const buf = Buffer.from(base64Audio, 'base64');
    if (buf.length < 100) return 0;
    const offset = buf.toString('ascii', 0, 4) === 'RIFF' ? 44 : 0;
    const samples = Math.floor((buf.length - offset) / 2);
    if (samples <= 0) return 0;
    let sumSq = 0;
    let count = 0;
    const step = Math.max(1, Math.floor(samples / 3000));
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

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error: 'GEMINI_API_KEY সেট করা নেই।',
    });
    return;
  }

  const body = parseJsonBody(req.body);
  const wantStream = Boolean(body.stream) && typeof res.write === 'function' && typeof res.end === 'function';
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

  // Instant 0ms silence rejection on WAV captures before making any AI API call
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
      res.write!(JSON.stringify({ type: 'reply', ...emptyPayload }) + '\n');
      res.write!(JSON.stringify({ type: 'done' }) + '\n');
      res.end!();
      return;
    }
    res.status(200).json(emptyPayload);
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
    'তুমি "রোবটেরা ভাই" (Robotera BD-এর চটপটে ২১ বছর বয়সী বাংলাদেশি রোবটিক্স অ্যাসিস্ট্যান্ট)।\n' +
    '১) দাম/ডিসকাউন্ট/স্টক শুধু নিচের ক্যাটালগ ও `স্ক্রিন` থেকে হুবহু বলবে। কথা না থাকলে `userTranscript` খালি রাখবে।\n' +
    '২) `spokenBangla` মাত্র ১ ছোট চটপটে বাংলা বাক্যে (সর্বোচ্চ ৮–১২ শব্দে) সরাসরি দাও। দাম ইংরেজি ডিজিটে হুবহু ক্যাটালগ থেকে লিখবে (যেমন "650 টাকা", বাংলা ডিজিটে রূপান্তর করবে না)। অ্যাডমিন প্যানেলে এক্সেস নেই।\n' +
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
    const ai = getAiClient(apiKey);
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

    const callHydrogen = () =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [...safeHistory, { role: 'user', parts: userParts }],
        config: {
          abortSignal: AbortSignal.timeout(3800),
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 512,
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: singleHopSchema,
        },
      });

    const callFlashLite = (timeoutMs = 4800) =>
      ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [...safeHistory, { role: 'user', parts: userParts }],
        config: {
          abortSignal: AbortSignal.timeout(timeoutMs),
          temperature: 0,
          maxOutputTokens: 512,
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: singleHopSchema,
        },
      });

    const callHydrogenWithCooldown = async () => {
      try {
        return await callHydrogen();
      } catch (hErr: unknown) {
        const hStatus = Number((hErr as { status?: number })?.status || 0);
        const hMsg = String((hErr as { message?: string })?.message || '');
        if (hStatus === 429 || hMsg.includes('RESOURCE_EXHAUSTED')) {
          hydrogenBlockedUntil = Date.now() + 300_000;
        }
        throw hErr;
      }
    };

    let modelResp;
    const nowMs = Date.now();
    if (nowMs >= flashLiteBlockedUntil) {
      try {
        modelResp = await callFlashLite(4800);
      } catch (primaryErr: unknown) {
        const st = Number((primaryErr as { status?: number })?.status || 0);
        const msg = String((primaryErr as { message?: string })?.message || '');
        if (st === 400 || st === 403) {
          throw primaryErr;
        }
        if (st === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
          flashLiteBlockedUntil = Date.now() + 45_000;
          if (Date.now() < hydrogenBlockedUntil) {
            throw primaryErr;
          }
          modelResp = await callHydrogenWithCooldown();
        } else {
          await new Promise((r) => setTimeout(r, 100));
          try {
            modelResp = await callFlashLite(3000);
          } catch (retryErr: unknown) {
            const rSt = Number((retryErr as { status?: number })?.status || 0);
            const rMsg = String((retryErr as { message?: string })?.message || '');
            if (rSt === 429 || rMsg.includes('RESOURCE_EXHAUSTED')) {
              flashLiteBlockedUntil = Date.now() + 45_000;
            }
            if (Date.now() < hydrogenBlockedUntil) {
              throw retryErr;
            }
            modelResp = await callHydrogenWithCooldown();
          }
        }
      }
    } else if (nowMs < hydrogenBlockedUntil) {
      const rateErr = new Error('RESOURCE_EXHAUSTED') as Error & { status?: number };
      rateErr.status = 429;
      throw rateErr;
    } else {
      modelResp = await callHydrogenWithCooldown();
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
        (res as unknown as { flushHeaders?: () => void }).flushHeaders?.();
        res.write!(JSON.stringify({ type: 'reply', ...emptyPayload }) + '\n');
        res.write!(JSON.stringify({ type: 'done' }) + '\n');
        res.end!();
        return;
      }
      res.status(200).json(emptyPayload);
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
      res.status(200).json(replyPayload);
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    (res as unknown as { flushHeaders?: () => void }).flushHeaders?.();
    res.write!(JSON.stringify({ type: 'reply', ...replyPayload }) + '\n');

    if (skipTts) {
      res.write!(JSON.stringify({ type: 'done' }) + '\n');
      res.end!();
      return;
    }

    const cleanTtsText = spokenBangla
      .replace(/[*_`#>~]+/g, '')
      .replace(/৳\s*/g, 'টাকা ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 320);

    const cachedPcm = inlineTtsPcmCache.get(cleanTtsText);
    if (cachedPcm && cachedPcm.length > 0) {
      for (const chunkB64 of cachedPcm) {
        res.write!(JSON.stringify({ type: 'tts_pcm', pcmBase64: chunkB64 }) + '\n');
      }
      res.write!(JSON.stringify({ type: 'done' }) + '\n');
      res.end!();
      return;
    }

    const nowTs = Date.now();
    const ttsCandidates = (['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const).filter(
      (m) => (m === 'gemini-3.8-flash-lite-tts' ? nowTs >= flashLiteTtsBlockedUntil : nowTs >= flashTtsBlockedUntil)
    );

    if (ttsCandidates.length === 0) {
      res.write!(JSON.stringify({ type: 'tts_fallback', status: 429 }) + '\n');
      res.write!(JSON.stringify({ type: 'done' }) + '\n');
      res.end!();
      return;
    }

    const ttsAi = getTtsClient(apiKey);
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

        const collected: string[] = [];
        for await (const chunk of ttsStream) {
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const p of parts) {
            const b64 = p?.inlineData?.data;
            if (typeof b64 === 'string' && b64.length > 0) {
              collected.push(b64);
              res.write!(JSON.stringify({ type: 'tts_pcm', pcmBase64: b64 }) + '\n');
            }
          }
        }
        if (collected.length > 0) {
          if (inlineTtsPcmCache.size >= 60) {
            const oldest = inlineTtsPcmCache.keys().next().value;
            if (oldest) inlineTtsPcmCache.delete(oldest);
          }
          inlineTtsPcmCache.set(cleanTtsText, collected);
          ttsSuccess = true;
          break;
        }
      } catch (ttsErr: unknown) {
        lastTtsErr = ttsErr;
        const st = Number((ttsErr as { status?: number })?.status || 0);
        const msg = String((ttsErr as { message?: string })?.message || '');
        const isTimeout =
          (ttsErr as { name?: string })?.name === 'TimeoutError' ||
          (ttsErr as { name?: string })?.name === 'AbortError' ||
          msg.toLowerCase().includes('timeout');
        const blockMs =
          st === 429 || msg.includes('RESOURCE_EXHAUSTED') || isTimeout
            ? 60_000
            : st === 503 || msg.includes('UNAVAILABLE')
            ? 20_000
            : 0;
        if (blockMs > 0) {
          if (ttsModel === 'gemini-3.8-flash-lite-tts') {
            flashLiteTtsBlockedUntil = Date.now() + blockMs;
          } else {
            flashTtsBlockedUntil = Date.now() + blockMs;
          }
        }
        console.error(`Vercel inline TTS stream error (${ttsModel}):`, ttsErr);
      }
    }

    if (!ttsSuccess) {
      const errStatus = Number((lastTtsErr as { status?: number })?.status || 0);
      const errMsg = String((lastTtsErr as { message?: string })?.message || '');
      const isQuota = errStatus === 429 || errMsg.includes('RESOURCE_EXHAUSTED');
      res.write!(
        JSON.stringify({
          type: 'tts_fallback',
          status: isQuota ? 429 : errStatus || 502,
        }) + '\n'
      );
    }

    res.write!(JSON.stringify({ type: 'done' }) + '\n');
    res.end!();
  } catch (err: unknown) {
    console.error('Vercel AI multimodal voice turn error:', err);
    const status = Number((err as { status?: number })?.status || 502);
    res.status(status >= 400 && status < 600 ? status : 502).json({
      error: 'ভয়েস বুঝতে সাময়িক সমস্যা হয়েছে, আবার বলুন।',
    });
  }
}
