import { GoogleGenAI, Type } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => { json: (body: unknown) => void };
}

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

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
      // Ignore invalid JSON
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
      error: 'Photo search is not configured yet. Please set GEMINI_API_KEY.',
    });
    return;
  }

  const body = parseJsonBody(req.body);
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
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as { id?: unknown }).id === 'string' &&
                typeof (item as { name?: unknown }).name === 'string'
            )
        )
    : [];

  const validIds = new Set(catalogItems.map((c) => c.id));
  const catalogContext = catalogItems
    .map(
      (c) =>
        `${c.id} | ${String(c.sku || '').slice(0, 32)} | ${c.name.slice(0, 90)} | ${String(
          c.categoryLabel || ''
        ).slice(0, 48)}`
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
          { inlineData: { mimeType, data: rawBase64 } },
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
          'Identify the visible component accurately and return matchedProductIds strictly from the provided catalog IDs.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            identifiedComponent: { type: Type.STRING },
            categoryHint: { type: Type.STRING },
            searchKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            matchedProductIds: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidenceNote: { type: Type.STRING },
          },
          required: ['identifiedComponent', 'categoryHint', 'searchKeywords', 'matchedProductIds', 'confidenceNote'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      identifiedComponent?: unknown;
      categoryHint?: unknown;
      searchKeywords?: unknown;
      matchedProductIds?: unknown;
      confidenceNote?: unknown;
    };

    res.status(200).json({
      identifiedComponent:
        typeof parsed.identifiedComponent === 'string' && parsed.identifiedComponent.trim()
          ? parsed.identifiedComponent.trim().slice(0, 90)
          : 'Electronics Component',
      categoryHint: typeof parsed.categoryHint === 'string' ? parsed.categoryHint.trim().slice(0, 60) : '',
      searchKeywords: Array.isArray(parsed.searchKeywords)
        ? parsed.searchKeywords.filter((k): k is string => typeof k === 'string').slice(0, 6)
        : [],
      matchedProductIds: Array.isArray(parsed.matchedProductIds)
        ? parsed.matchedProductIds.filter((id): id is string => typeof id === 'string' && validIds.has(id)).slice(0, 10)
        : [],
      confidenceNote:
        typeof parsed.confidenceNote === 'string' ? parsed.confidenceNote.trim().slice(0, 180) : '',
    });
  } catch (err: unknown) {
    console.error('Vercel photo search error:', err);
    res.status(502).json({
      error: 'Unable to analyze this photo right now. Please try another clear photo.',
    });
  }
}
