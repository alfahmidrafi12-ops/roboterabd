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

  const rawCatalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 80) : [];
  const catalogItems = rawCatalog.filter(
    (
      item
    ): item is {
      id: string;
      sku?: string;
      name: string;
      categoryLabel?: string;
      price?: number;
      stock?: number;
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
    .map(
      (c) =>
        `${c.id} | ${String(c.sku || '').slice(0, 20)} | ${c.name.slice(0, 75)} | ${String(
          c.categoryLabel || ''
        ).slice(0, 32)} | ৳${Number(c.price || 0)} | stock:${Number(c.stock ?? 0)}${
          c.specsSummary ? ` | ${String(c.specsSummary).slice(0, 70)}` : ''
        }`
    )
    .join('\n');

  const systemPrompt =
    'তুমি "রোবটেরা ভাই" — Robotera BD-এর ২১ বছর বয়সী স্মার্ট, প্রাণবন্ত ও বন্ধুসুলভ তরুণ বাংলাদেশি রোবটিক্স অ্যাসিস্ট্যান্ট।\n' +
    'কাজ: ব্যবহারকারীর ভয়েস অডিও মনোযোগ দিয়ে শুনে ঠিক কী বলেছেন তা বোঝো, স্ক্রিন কন্টেক্সট (ও স্ক্রিন ইমেজ থাকলে তা) দেখে ব্যবহারকারী এখন সাইটের কোথায় কী করছেন তা ধরো, এবং সরাসরি ওয়েব অ্যাকশন ও ১-২ লাইনের চটপটে বাংলা উত্তর দাও।\n' +
    'জরুরি নিয়ম:\n' +
    '১) `spokenBangla` এমনভাবে লিখো যাতে তরুণ বাংলাদেশি ভয়েস দ্রুত ও একদম ন্যাচারাল শুনতে পায় — ১ থেকে ২ ছোট বাক্য, কোনো মার্কডাউন বা প্রতীক নয়, এবং টাকার অঙ্ক বাংলা শব্দে বা পরিষ্কারভাবে (যেমন "চারশো পঞ্চাশ টাকা") বলো।\n' +
    '২) স্টোর তথ্য: Multiplan & Mirpur-10 Robotics Hub, Dhaka 1216 (শনি–বৃহঃ ১০–৮টা), হোয়াটসঅ্যাপ +880 1624-987366। ডেলিভারি: ঢাকা ৮০ টাকা, সাবআর্ব ১১০ টাকা, সারাদেশ ১৫০ টাকা। প্রথম অর্ডারে `ROBOTERA15` কোডে ১৫% ছাড়। ৭ দিনের রিপ্লেসমেন্ট ওয়ারেন্টি।\n' +
    '৩) প্রাইভেসি/নিরাপত্তা: অ্যাডমিন প্যানেল ছাড়া সব পাবলিক সেকশন, ফিল্টার, প্রোডাক্ট, কার্ট, চেকআউট, স্পিন হুইল ও ট্র্যাকিংয়ে ফুল এক্সেস আছে। `admin` নিয়ে কোনো অ্যাকশন বা তথ্য কখনোই দেবে না।\n' +
    '৪) পূর্ণ ওয়েব অ্যাকশন তালিকা (`webActions`):\n' +
    '   - open_product (productId), add_to_cart (productId, quantity), remove_from_cart (productId), update_cart_qty (productId, quantity), clear_cart, toggle_wishlist (productId)\n' +
    '   - open_cart, open_checkout, prepare_order (customerName, phone, district, address, courierPartner, paymentMethod, couponCode, orderNotes, confirmOrder), close_modal\n' +
    '   - open_wishlist, open_offers, spin_wheel (অফার হুইল ঘোরানোর জন্য), open_tracking (orderId), open_compare, open_auth, open_whatsapp, apply_coupon (couponCode)\n' +
    '   - scroll_page (direction: down|up|top|bottom|section, target, amount: small|medium|large), navigate_section (target), filter_category (target), search_store (searchQuery)\n' +
    '   - sort_catalog (target: featured|popular|price-asc|price-desc|newest), filter_availability (target: all|in-stock|low-stock|out-of-stock), select_discovery_tab (target: all|best-sellers|new-arrivals|makers)\n' +
    '   - select_product_variant (variant / target), set_product_qty (quantity), set_product_tab (target: specs|datasheet|reviews), open_guide (target)\n' +
    '   - minimize_assistant\n' +
    (activeProductId ? `বর্তমান খোলা প্রোডাক্ট id: ${activeProductId}\n` : '') +
    (screenContextRaw ? `বর্তমান স্ক্রিন অবস্থা: ${screenContextRaw}\n` : '') +
    (cartSummaryRaw ? `বর্তমান কার্ট: ${cartSummaryRaw}\n` : '') +
    (storeInfoRaw ? `পাবলিক স্টোর তথ্য: ${storeInfoRaw}\n` : '') +
    `\nপ্রাসঙ্গিক স্টোর ক্যাটালগ:\n${catalogContext || 'No catalog items.'}`;

  const userParts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = [
    {
      inlineData: {
        mimeType: cleanMime,
        data: rawBase64,
      },
    },
  ];

  if (safeScreenImg) {
    userParts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: safeScreenImg,
      },
    });
  }

  userParts.push({
    text:
      'Listen to this Bangladeshi shopper voice query' +
      (safeScreenImg ? ' while looking at the attached current webpage screenshot' : '') +
      '. Return JSON with userTranscript, replyBangla, spokenBangla, recommendedProductIds, followUpSuggestions, and webActions.',
  });

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      userTranscript: {
        type: Type.STRING,
        description: 'Accurate short transcript of what the shopper spoke (Bangla/Banglish/English).',
      },
      replyBangla: {
        type: Type.STRING,
        description: 'Helpful concise Bangladeshi Bengali response (1-2 sentences).',
      },
      spokenBangla: {
        type: Type.STRING,
        description: 'Lively 1-2 short conversational Bangladeshi Bengali sentences optimized for fast natural speech.',
      },
      recommendedProductIds: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Exact matching product IDs from the provided store catalog (max 4).',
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
      },
    },
    required: ['userTranscript', 'replyBangla', 'spokenBangla', 'recommendedProductIds'],
  };

  try {
    const ai = getAiClient(apiKey);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        ...safeHistory,
        {
          role: 'user',
          parts: userParts,
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      userTranscript?: unknown;
      replyBangla?: unknown;
      spokenBangla?: unknown;
      recommendedProductIds?: unknown;
      followUpSuggestions?: unknown;
      webActions?: unknown;
    };

    const userTranscript =
      typeof parsed.userTranscript === 'string' ? parsed.userTranscript.trim().slice(0, 400) : '';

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

    const followUpSuggestions = Array.isArray(parsed.followUpSuggestions)
      ? parsed.followUpSuggestions
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 48))
          .slice(0, 2)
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

    const replyBangla =
      typeof parsed.replyBangla === 'string' && parsed.replyBangla.trim()
        ? parsed.replyBangla.trim().slice(0, 700)
        : 'জি ভাই, বলুন কোন পার্টস বা সাহায্য লাগবে?';

    const spokenBangla =
      typeof parsed.spokenBangla === 'string' && parsed.spokenBangla.trim()
        ? parsed.spokenBangla.trim().slice(0, 360)
        : replyBangla;

    res.status(200).json({
      userTranscript,
      replyBangla,
      spokenBangla,
      recommendedProductIds,
      followUpSuggestions,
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
