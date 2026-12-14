import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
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
      ? '{"restricted":true,"note":"Admin workspace is restricted and private"}'
      : JSON.stringify(screenObj).slice(0, 1200)
    : '';

  const rawScreenImg =
    !screenRestricted && typeof body.screenImageBase64 === 'string'
      ? body.screenImageBase64.trim()
      : '';
  const safeScreenImg =
    rawScreenImg.length > 100 && rawScreenImg.length < 320_000 ? rawScreenImg : '';

  const rawHistory = Array.isArray(body.history) ? body.history.slice(-6) : [];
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
      parts: [{ text: turn.text.trim().slice(0, 320) }],
    }));

  const rawCatalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 250) : [];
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
        orig > price ? ` (was ৳${orig}, -${Math.round(((orig - price) / orig) * 100)}%)` : '';
      const variantsTxt =
        Array.isArray(c.variants) && c.variants.length > 0
          ? ` | opt:${c.variants.slice(0, 3).join('/')}`
          : '';
      return `${c.id} | ${String(c.sku || '').slice(0, 20)} | ${c.name.slice(0, 75)} | ${String(
        c.categoryLabel || ''
      ).slice(0, 28)} | ৳${price}${discountTxt} | stock:${Number(c.stock ?? 0)}${variantsTxt}${
        c.specsSummary ? ` | ${String(c.specsSummary).slice(0, 65)}` : ''
      }`;
    })
    .join('\n');

  const systemPrompt =
    'তুমি "রোবটেরা ভাই" — Robotera BD-এর ২১ বছর বয়সী স্মার্ট, প্রাণবন্ত ও বন্ধুসুলভ তরুণ বাংলাদেশি রোবটিক্স অ্যাসিস্ট্যান্ট।\n' +
    'কাজ: ব্যবহারকারীর প্রশ্ন, বর্তমান স্ক্রিন কন্টেক্সট ও নিচের পূর্ণ ক্যাটালগ থেকে ১০০% সঠিক তথ্য নিয়ে সরাসরি ওয়েব অ্যাকশন ও ১-২ লাইনের চটপটে বাংলা উত্তর দাও।\n' +
    'জরুরি নিয়ম:\n' +
    '১) দাম, ডিসকাউন্ট, ভ্যারিয়েন্ট বা স্টক কখনোই অনুমান করবে না — শুধু নিচের ক্যাটালগ ও `বর্তমান স্ক্রিন অবস্থা` থেকে হুবহু ১০০% সঠিক সংখ্যা বলবে। ক্যাটালগে না থাকলে ভদ্রভাবে জানাবে যে এখন স্টকে খুঁজে পাওয়া যায়নি।\n' +
    '২) `spokenBangla` ১-২ ছোট স্বাভাবিক বাংলা বাক্যে লিখো (কোনো মার্কডাউন বা বিদেশি অক্ষর নয়; দাম হুবহু অঙ্কে লিখো যেমন "১৩৯৯ টাকা", শুধু বাংলা ও প্রয়োজনীয় ইংরেজি শব্দ ব্যবহার করবে)।\n' +
    '৩) স্টোর তথ্য: Multiplan & Mirpur-10 Robotics Hub, Dhaka 1216 (শনি–বৃহঃ ১০–৮টা), হোয়াটসঅ্যাপ +880 1624-987366। ডেলিভারি: ঢাকা ৮০ টাকা, সাবআর্ব ১১০ টাকা, সারাদেশ ১৫০ টাকা। প্রথম অর্ডারে `ROBOTERA15` কোডে ১৫% ছাড়। ৭ দিনের রিপ্লেসমেন্ট ওয়ারেন্টি।\n' +
    '৪) অ্যাডমিন প্যানেল ছাড়া সব পাবলিক সেকশন, ফিল্টার, প্রোডাক্ট, কার্ট, চেকআউট, স্পিন হুইল ও ট্র্যাকিংয়ে ফুল এক্সেস আছে। `admin` নিয়ে কোনো অ্যাকশন বা তথ্য দেবে না।\n' +
    '৫) `webActions` তালিকা:\n' +
    '   - open_product (productId), add_to_cart (productId, quantity), remove_from_cart (productId), update_cart_qty (productId, quantity), clear_cart, toggle_wishlist (productId)\n' +
    '   - open_cart, open_checkout, prepare_order (customerName, phone, district, address, courierPartner, paymentMethod, couponCode, orderNotes, confirmOrder), close_modal\n' +
    '   - open_wishlist, open_offers, spin_wheel, open_tracking (orderId), open_compare, open_auth, open_whatsapp, apply_coupon (couponCode)\n' +
    '   - scroll_page (direction: down|up|top|bottom|section, target, amount), navigate_section (target), filter_category (target), search_store (searchQuery)\n' +
    '   - sort_catalog (target), filter_availability (target), select_discovery_tab (target), select_product_variant (variant), set_product_qty (quantity), set_product_tab (target), open_guide (target), minimize_assistant\n' +
    (activeProductId ? `বর্তমান খোলা প্রোডাক্ট id: ${activeProductId}\n` : '') +
    (screenContextRaw ? `বর্তমান স্ক্রিন অবস্থা: ${screenContextRaw}\n` : '') +
    (cartSummaryRaw ? `বর্তমান কার্ট: ${cartSummaryRaw}\n` : '') +
    (storeInfoRaw ? `পাবলিক স্টোর তথ্য: ${storeInfoRaw}\n` : '') +
    `\nপূর্ণ স্টোর ক্যাটালগ:\n${catalogContext || 'No catalog items.'}`;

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
    let userTranscript = '';
    let fastReplyParsed: {
      userTranscript?: unknown;
      spokenBangla?: unknown;
      recommendedProductIds?: unknown;
      webActions?: unknown;
    } | null = null;

    const productNamesHint = catalogItems
      .slice(0, 45)
      .map((c) => c.name.slice(0, 45))
      .join(', ');

    try {
      const transcribeResp = await ai.models.generateContent({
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
                'Transcribe this Bangladeshi robotics store customer speech accurately (Bangla, Banglish, or English). ' +
                (productNamesHint ? `Store products include: ${productNamesHint}. ` : '') +
                'Common phrases: দাম কত, স্টক আছে, কার্টে দাও, স্পিন করো, স্ক্রিনে কী আছে, অর্ডার। ' +
                'If the clip is silence, breath, click, or unintelligible noise with no spoken words, return an empty string.',
            },
          ],
        },
      });
      userTranscript = (transcribeResp.text ?? '').trim().slice(0, 400);
    } catch (transcribeErr: unknown) {
      const st = Number((transcribeErr as { status?: number })?.status || 0);
      if (st === 400 || st === 403) {
        throw transcribeErr;
      }
      userTranscript = '__FALLBACK_AUDIO__';
    }

    if (userTranscript !== '__FALLBACK_AUDIO__') {
      const cleaned = userTranscript.replace(/[.\s\n\r_-]+/g, '');
      if (cleaned.length < 2) {
        const wavRms = cleanMime === 'audio/wav' ? measureWavRms(rawBase64) : 0;
        if (wavRms >= 0.008) {
          userTranscript = '__FALLBACK_AUDIO__';
        } else {
          res.status(200).json({
            userTranscript: '',
            emptyAudio: true,
            replyBangla: '',
            spokenBangla: '',
            recommendedProductIds: [],
            followUpSuggestions: [],
            webActions: [],
          });
          return;
        }
      }
    }

    if (userTranscript !== '__FALLBACK_AUDIO__') {
      const fastResp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [
          ...safeHistory,
          {
            role: 'user',
            parts: [{ text: userTranscript }],
          },
        ],
        config: {
          temperature: 0.1,
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              spokenBangla: {
                type: Type.STRING,
                description: 'Lively 1-2 concise Bangladeshi Bengali sentences grounded in catalog/screenContext.',
              },
              recommendedProductIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Exact matching product IDs from provided catalog (max 4).',
              },
              webActions: actionSchema,
            },
            required: ['spokenBangla', 'recommendedProductIds'],
          },
        },
      });
      fastReplyParsed = JSON.parse((fastResp.text ?? '{}').trim());
    } else {
      const userParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
        { inlineData: { mimeType: cleanMime, data: rawBase64 } },
      ];
      if (safeScreenImg) {
        userParts.push({ inlineData: { mimeType: 'image/jpeg', data: safeScreenImg } });
      }
      userParts.push({
        text: 'Listen carefully and return JSON with userTranscript, spokenBangla, recommendedProductIds, and webActions.',
      });
      const fallbackResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [...safeHistory, { role: 'user', parts: userParts }],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              userTranscript: { type: Type.STRING },
              spokenBangla: { type: Type.STRING },
              recommendedProductIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              webActions: actionSchema,
            },
            required: ['userTranscript', 'spokenBangla', 'recommendedProductIds'],
          },
        },
      });
      fastReplyParsed = JSON.parse((fallbackResp.text ?? '{}').trim());
      userTranscript =
        typeof fastReplyParsed?.userTranscript === 'string'
          ? fastReplyParsed.userTranscript.trim().slice(0, 400)
          : '';
    }

    const parsed = fastReplyParsed || {};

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

    const rawSpoken =
      typeof parsed.spokenBangla === 'string'
        ? parsed.spokenBangla.replace(/[^\u0964\u0965\u0980-\u09FF\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim()
        : '';
    const spokenBangla = rawSpoken
      ? rawSpoken.slice(0, 420)
      : 'জি ভাই, বলুন কোন পার্টস বা সাহায্য লাগবে?';

    res.status(200).json({
      userTranscript,
      replyBangla: spokenBangla,
      spokenBangla,
      recommendedProductIds,
      followUpSuggestions: [],
      webActions,
    });
  } catch (err: unknown) {
    console.error('Vercel AI multimodal voice turn error:', err);
    const status = Number((err as { status?: number })?.status || 502);
    res.status(status >= 400 && status < 600 ? status : 502).json({
      error: 'ভয়েস বুঝতে সাময়িক সমস্যা হয়েছে, আবার বলুন।',
    });
  }
}
