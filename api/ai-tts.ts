import { GoogleGenAI } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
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
  const cleanText =
    typeof body.text === 'string'
      ? body.text.replace(/[*_`#>~]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 650)
      : '';

  if (!cleanText) {
    res.status(400).json({ error: 'ভয়েস তৈরির জন্য লেখা পাওয়া যায়নি।' });
    return;
  }

  try {
    const ttsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style:
                  'Energetic, confident, friendly 21-year-old Bangladeshi young male robotics companion speaking natural conversational Bengali smoothly',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Fenrir' },
          },
        },
      },
    });

    const audioPart = response.candidates?.[0]?.content?.parts?.find((p) =>
      Boolean(p?.inlineData?.data)
    );
    const base64Audio = audioPart?.inlineData?.data;
    const rawMime = audioPart?.inlineData?.mimeType || 'audio/wav';
    if (!base64Audio || typeof base64Audio !== 'string') {
      res.status(502).json({ error: 'এই মুহূর্তে বাংলা ভয়েস তৈরি করা যায়নি।' });
      return;
    }

    res.status(200).json({ audioBase64: base64Audio, mimeType: rawMime });
  } catch (err: unknown) {
    console.error('Vercel TTS error:', err);
    res.status(502).json({ error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে।' });
  }
}
