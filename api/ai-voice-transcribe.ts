import { GoogleGenAI } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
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
    res.status(503).json({ error: 'GEMINI_API_KEY সেট করা নেই।' });
    return;
  }

  const body = parseJsonBody(req.body);
  if (typeof body.audioBase64 !== 'string' || !body.audioBase64.trim()) {
    res.status(400).json({ error: 'ভয়েস অডিও পাওয়া যায়নি।' });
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
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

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
      res.status(422).json({ error: 'কথা স্পষ্ট বোঝা যায়নি।' });
      return;
    }

    res.status(200).json({ transcript });
  } catch (err: unknown) {
    console.error('Vercel voice transcribe error:', err);
    res.status(502).json({ error: 'ভয়েস বুঝতে সমস্যা হয়েছে।' });
  }
}
