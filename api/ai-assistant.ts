import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
}

let cachedAiKey = '';
let sharedAi: GoogleGenAI | null = null;
let flashLiteBlockedUntil = 0;
let hydrogenBlockedUntil = 0;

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
      // Ignore invalid JSON string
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
      error: 'AI অ্যাসিস্ট্যান্ট এখন কনফিগার করা নেই। GEMINI_API_KEY সেট করুন।',
    });
    return;
  }

  const body = parseJsonBody(req.body);
  const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!userMessage || userMessage.length > 700) {
    res.status(400).json({ error: 'দয়া করে আপনার প্রশ্ন সংক্ষেপে বলুন।' });
    return;
  }

  const activeProductId =
    typeof body.activeProductId === 'string' ? body.activeProductId.trim().slice(0, 80) : '';
  const cartSummaryRaw =
    body.cartSummary && typeof body.cartSummary === 'object' ? JSON.stringify(body.cartSummary).slice(0, 650) : '';
  const storeInfoRaw =
    body.storeInfo && typeof body.storeInfo === 'object' ? JSON.stringify(body.storeInfo).slice(0, 650) : '';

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
    const ai = getAiClient(apiKey);
    const userParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> =
      [];
    if (safeScreenImg) {
      userParts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: safeScreenImg,
        },
      });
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
      'তুমি "রোবটেরা ভাই" — Robotera BD (বাংলাদেশের রোবটিক্স ও ইলেকট্রনিক্স স্টোর)-এর ২১ বছর বয়সী প্রাণবন্ত, চটপটে ও স্মার্ট তরুণ বাংলাদেশি রোবটিক্স মেকার ছেলে।\n' +
      'নিয়মাবলি:\n' +
      '১) সবসময় স্বাভাবিক, প্রাণবন্ত ও বন্ধুসুলভ বাংলাদেশি বাংলায় ১-২ ছোট বাক্যে উত্তর দাও।\n' +
      '২) দাম, ডিসকাউন্ট, ভ্যারিয়েন্ট বা স্টক কখনোই অনুমান করবে না — নিচের ক্যাটালগ ও `বর্তমান স্ক্রিন অবস্থা` থেকে হুবহু ১০০% সঠিক সংখ্যা লিখবে। দাম ইংরেজি ডিজিটে হুবহু ক্যাটালগ থেকে লিখবে (যেমন "650 টাকা", "1399 টাকা" — বাংলা ডিজিটে রূপান্তর করবে না)।\n' +
      '৩) `spokenBangla` ভয়েসে দ্রুত ও পরিষ্কার শোনানোর মতো ১ ছোট বাক্যে লিখো (কোনো মার্কডাউন নয়, দাম ইংরেজি ডিজিটে যেমন "650 টাকা")।\n' +
      '৪) স্টোর লোকেশন: Level 4, Multiplan & Mirpur-10 Robotics Hub, Dhaka 1216 (শনি–বৃহঃ ১০টা–৮টা)। ফোন/হোয়াটসঅ্যাপ: +880 1624-987366। ডেলিভারি: ঢাকা 80 টাকা, সাবআর্ব 110 টাকা, সারাদেশ 150 টাকা। প্রথম অর্ডারে কোড ROBOTERA15 (15% ছাড়)।\n' +
      '৫) অ্যাডমিন প্যানেল বাদে সাইটের সব পাবলিক জায়গায় ফুল এক্সেস আছে, তবে `admin` সংক্রান্ত কোনো অ্যাকশন বা তথ্য কখনোই দেবে না।\n' +
      '৬) প্রয়োজনমতো `webActions`-এ সঠিক অ্যাকশন দাও: open_product, add_to_cart, remove_from_cart, update_cart_qty, clear_cart, toggle_wishlist, open_cart, open_checkout, prepare_order, close_modal, open_wishlist, open_offers, spin_wheel, open_tracking, open_compare, open_auth, open_whatsapp, apply_coupon, scroll_page, navigate_section, filter_category, search_store, sort_catalog, filter_availability, select_discovery_tab, select_product_variant, set_product_qty, set_product_tab, open_guide, minimize_assistant।\n' +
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
          description: 'Optional UI or store actions requested by the user.',
        },
      },
      required: ['replyBangla', 'spokenBangla', 'recommendedProductIds', 'followUpSuggestions'],
    };

    const callHydrogen = () =>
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

    const callFlashLite = (timeoutMs = 4800) =>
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

    let response;
    const nowMs = Date.now();
    if (nowMs >= flashLiteBlockedUntil) {
      try {
        response = await callFlashLite(4800);
      } catch (primaryErr: unknown) {
        const primaryStatus = Number((primaryErr as { status?: number })?.status || 0);
        const msg = String((primaryErr as { message?: string })?.message || '');
        if (primaryStatus === 400 || primaryStatus === 403) {
          throw primaryErr;
        }
        if (primaryStatus === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
          flashLiteBlockedUntil = Date.now() + 45_000;
          if (Date.now() < hydrogenBlockedUntil) {
            throw primaryErr;
          }
          response = await callHydrogenWithCooldown();
        } else {
          await new Promise((r) => setTimeout(r, 100));
          try {
            response = await callFlashLite(3000);
          } catch (retryErr: unknown) {
            const rSt = Number((retryErr as { status?: number })?.status || 0);
            const rMsg = String((retryErr as { message?: string })?.message || '');
            if (rSt === 429 || rMsg.includes('RESOURCE_EXHAUSTED')) {
              flashLiteBlockedUntil = Date.now() + 45_000;
            }
            if (Date.now() < hydrogenBlockedUntil) {
              throw retryErr;
            }
            response = await callHydrogenWithCooldown();
          }
        }
      }
    } else if (nowMs < hydrogenBlockedUntil) {
      const rateErr = new Error('RESOURCE_EXHAUSTED') as Error & { status?: number };
      rateErr.status = 429;
      throw rateErr;
    } else {
      response = await callHydrogenWithCooldown();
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
          .slice(0, 4)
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
    const replyBangla = rawReply ? rawReply.slice(0, 1000) : 'দুঃখিত ভাই, একটু আবার বলবেন?';

    const rawSpoken =
      typeof parsed.spokenBangla === 'string'
        ? parsed.spokenBangla.replace(/[^\u0964\u0965\u0980-\u09FF\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim()
        : '';
    const spokenBangla = rawSpoken ? rawSpoken.slice(0, 420) : replyBangla;

    res.status(200).json({
      replyBangla,
      spokenBangla,
      recommendedProductIds,
      followUpSuggestions,
      webActions,
    });
  } catch (err: unknown) {
    console.error('Vercel AI assistant error:', err);
    const status = Number((err as { status?: number })?.status || 502);
    res.status(status >= 400 && status < 600 ? status : 502).json({
      error: 'এই মুহূর্তে AI অ্যাসিস্ট্যান্ট থেকে উত্তর আনা যায়নি।',
    });
  }
}
