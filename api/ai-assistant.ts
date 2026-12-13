import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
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
    body.cartSummary && typeof body.cartSummary === 'object' ? JSON.stringify(body.cartSummary).slice(0, 600) : '';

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
      parts: [{ text: turn.text.trim().slice(0, 600) }],
    }));

  const rawCatalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 240) : [];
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
        `${c.id} | ${String(c.sku || '').slice(0, 24)} | ${c.name.slice(0, 85)} | ${String(
          c.categoryLabel || ''
        ).slice(0, 42)} | ৳${Number(c.price || 0)} | stock:${Number(c.stock ?? 0)}${
          c.specsSummary ? ` | ${String(c.specsSummary).slice(0, 90)}` : ''
        }`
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

    const contents = [
      ...safeHistory,
      {
        role: 'user' as const,
        parts: [{ text: userMessage }],
      },
    ];

    const systemPrompt =
      'তুমি "রোবটেরা ভাই" — Robotera BD (বাংলাদেশের রোবটিক্স ও ইলেকট্রনিক্স স্টোর)-এর ২১ বছর বয়সী প্রাণবন্ত, চটপটে ও স্মার্ট তরুণ বাংলাদেশি রোবটিক্স মেকার ছেলে।\n' +
      'নিয়মাবলি:\n' +
      '১) সবসময় স্বাভাবিক, প্রাণবন্ত ও বন্ধুসুলভ বাংলাদেশি বাংলায় ২-৩ বাক্যে উত্তর দাও।\n' +
      '২) স্টোর লোকেশন: Level 4, Multiplan & Mirpur-10 Robotics Hub, Dhaka 1216 (শনি–বৃহঃ ১০টা–৮টা)। ফোন/হোয়াটসঅ্যাপ: +880 1624-987366। ডেলিভারি: ঢাকা ৮০ টাকা, সাবআর্ব ১১০ টাকা, সারাদেশ ১৫০ টাকা। প্রথম অর্ডারে কোড ROBOTERA15 (১৫% ছাড়)।\n' +
      '৩) ক্রেতা প্রোডাক্ট খুঁজলে নিচের ক্যাটালগ থেকে সেরা ১-৪টি ইন-স্টক বা ম্যাচিং id `recommendedProductIds`-এ দাও।\n' +
      '৪) ক্যাটালগের বাইরে কোনো বানানো দাম বা id দেবে না। স্টক ০ হলে পরিষ্কারভাবে জানিয়ে দাও।\n' +
      '৫) ক্রেতা অ্যাকশন চাইলে `webActions`-এ সঠিক অ্যাকশন দাও: open_product, add_to_cart, remove_from_cart, update_cart_qty, clear_cart, toggle_wishlist, open_cart, open_checkout, prepare_order, close_modal, open_wishlist, open_offers, open_tracking, open_compare, open_auth, open_whatsapp, apply_coupon, scroll_page, navigate_section, filter_category, search_store, minimize_assistant।\n' +
      (activeProductId ? `বর্তমান খোলা প্রোডাক্ট id: ${activeProductId}\n` : '') +
      (cartSummaryRaw ? `বর্তমান কার্ট অবস্থা: ${cartSummaryRaw}\n` : '') +
      `\nস্টোর ক্যাটালগ (id | sku | name | category | price | stock | specs):\n${
        catalogContext || 'No catalog items provided.'
      }`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        replyBangla: {
          type: Type.STRING,
          description: 'Natural warm conversational Bangladeshi Bengali response.',
        },
        spokenBangla: {
          type: Type.STRING,
          description: '1-2 lively conversational Bangladeshi Bengali sentences optimized for young male TTS voice.',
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

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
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
          .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object' && typeof (a as { action?: unknown }).action === 'string'))
          .slice(0, 4)
      : [];

    const replyBangla =
      typeof parsed.replyBangla === 'string' && parsed.replyBangla.trim()
        ? parsed.replyBangla.trim().slice(0, 1000)
        : 'দুঃখিত ভাই, একটু আবার বলবেন?';

    const spokenBangla =
      typeof parsed.spokenBangla === 'string' && parsed.spokenBangla.trim()
        ? parsed.spokenBangla.trim().slice(0, 420)
        : replyBangla;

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
