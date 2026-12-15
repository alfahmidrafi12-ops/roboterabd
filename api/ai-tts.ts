import { GoogleGenAI } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void; send?: (body: unknown) => void };
  write?: (chunk: string) => boolean;
  end?: () => void;
  headersSent?: boolean;
}

let cachedTtsKey = '';
let sharedTtsAi: GoogleGenAI | null = null;
const wavCache = new Map<string, { audioBase64: string; mimeType: string }>();
const pcmStreamCache = new Map<string, string[]>();
let flashLiteTtsBlockedUntil = 0;
let flashTtsBlockedUntil = 0;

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
      // Ignore invalid JSON
    }
  }
  return {};
}

const VOICE_STYLE_PROMPT =
  'Upbeat, crisp, warm 21-year-old Bangladeshi young male robotics engineer from Dhaka speaking lively conversational Bengali at a brisk natural pace, clear pronunciation of English tech terms';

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
  const wantStream = Boolean(body.stream) && typeof res.write === 'function' && typeof res.end === 'function';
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

  const ttsAi = getTtsClient(apiKey);
  const nowTs = Date.now();
  const ttsModels = (['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const).filter((m) =>
    m === 'gemini-3.8-flash-lite-tts' ? nowTs >= flashLiteTtsBlockedUntil : nowTs >= flashTtsBlockedUntil
  );

  const markTtsCooldown = (model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts', err: unknown) => {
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
        flashLiteTtsBlockedUntil = Date.now() + blockMs;
      } else {
        flashTtsBlockedUntil = Date.now() + blockMs;
      }
    }
  };

  if (wantStream) {
    const cachedChunks = pcmStreamCache.get(cleanText);
    if (cachedChunks && cachedChunks.length > 0) {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      for (const c of cachedChunks) {
        res.write!(JSON.stringify({ pcmBase64: c }) + '\n');
      }
      res.write!(JSON.stringify({ done: true }) + '\n');
      res.end!();
      return;
    }

    if (ttsModels.length === 0) {
      res.status(429).json({ error: 'TTS_QUOTA_EXCEEDED' });
      return;
    }

    let lastErr: unknown = null;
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
        for await (const chunk of stream) {
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const p of parts) {
            const b64 = p?.inlineData?.data;
            if (typeof b64 === 'string' && b64.length > 0) {
              if (!headersWritten) {
                headersWritten = true;
                res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store');
                res.setHeader('X-Content-Type-Options', 'nosniff');
              }
              collected.push(b64);
              res.write!(JSON.stringify({ pcmBase64: b64 }) + '\n');
            }
          }
        }

        if (collected.length > 0) {
          if (pcmStreamCache.size >= 50) {
            const oldest = pcmStreamCache.keys().next().value;
            if (oldest) pcmStreamCache.delete(oldest);
          }
          pcmStreamCache.set(cleanText, collected);
          res.write!(JSON.stringify({ done: true }) + '\n');
          res.end!();
          return;
        }
      } catch (err: unknown) {
        lastErr = err;
        markTtsCooldown(model, err);
        console.error(`Vercel streaming TTS error (${model}):`, err);
        if (headersWritten) {
          try {
            res.write!(JSON.stringify({ error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে।' }) + '\n');
            res.end!();
          } catch {
            // Ignore close failure
          }
          return;
        }
      }
    }

    const errStatus = Number((lastErr as { status?: number })?.status || 0);
    const errMsg = String((lastErr as { message?: string })?.message || '');
    if (errStatus === 429 || errMsg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({ error: 'TTS_QUOTA_EXCEEDED' });
      return;
    }
    res.status(502).json({ error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে।' });
    return;
  }

  const cachedWav = wavCache.get(cleanText);
  if (cachedWav) {
    res.status(200).json(cachedWav);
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
      const rawMime = audioPart?.inlineData?.mimeType || 'audio/wav';
      if (base64Audio && typeof base64Audio === 'string') {
        if (wavCache.size >= 50) {
          const oldest = wavCache.keys().next().value;
          if (oldest) wavCache.delete(oldest);
        }
        const payload = { audioBase64: base64Audio, mimeType: rawMime };
        wavCache.set(cleanText, payload);
        res.status(200).json(payload);
        return;
      }
    } catch (err: unknown) {
      lastUnaryErr = err;
      markTtsCooldown(model, err);
      console.error(`Vercel TTS error (${model}):`, err);
    }
  }

  const errStatus = Number((lastUnaryErr as { status?: number })?.status || 0);
  const errMsg = String((lastUnaryErr as { message?: string })?.message || '');
  if (errStatus === 429 || errMsg.includes('RESOURCE_EXHAUSTED')) {
    res.status(429).json({ error: 'TTS_QUOTA_EXCEEDED' });
    return;
  }
  res.status(502).json({ error: 'বাংলা ভয়েস চালাতে সমস্যা হয়েছে।' });
}
