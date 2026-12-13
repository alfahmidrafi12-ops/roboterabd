import { Product } from '../types/store';

export interface AiChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface AiAssistantResponse {
  replyBangla: string;
  spokenBangla: string;
  recommendedProductIds: string[];
  followUpSuggestions: string[];
  webActions?: Array<Record<string, unknown>>;
}

export interface CompactCatalogEntry {
  id: string;
  sku: string;
  name: string;
  categoryLabel: string;
  price: number;
  stock: number;
  specsSummary: string;
}

export function buildLiveCatalogPayload(products: Product[]): CompactCatalogEntry[] {
  return products.slice(0, 320).map((product) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    categoryLabel: product.categoryLabel,
    price: product.price,
    stock: product.stock,
    specsSummary: product.specs
      .slice(0, 3)
      .map((s) => `${s.label}:${s.value}`)
      .join(', '),
  }));
}

export function downsampleFloat32To16kPcmBase64(
  input: Float32Array,
  sourceSampleRate: number
): string {
  const targetRate = 16000;
  let int16: Int16Array;

  if (!sourceSampleRate || sourceSampleRate === targetRate) {
    int16 = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
  } else {
    const ratio = sourceSampleRate / targetRate;
    const outLength = Math.max(1, Math.floor(input.length / ratio));
    int16 = new Int16Array(outLength);
    for (let i = 0; i < outLength; i += 1) {
      const exactIndex = i * ratio;
      const idx0 = Math.floor(exactIndex);
      const idx1 = Math.min(input.length - 1, idx0 + 1);
      const frac = exactIndex - idx0;
      const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
  }

  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function decode24kPcmBase64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const float32 = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i += 1) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 0x8000;
  }
  return float32;
}

function buildCompactCatalogForQuery(products: Product[], query: string) {
  const tokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.-]+/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);

  const scored = products.map((product, index) => {
    let score = product.stock > 0 ? 1 : 0;
    if (tokens.length > 0) {
      const haystack = `${product.name} ${product.sku} ${product.categoryLabel} ${product.shortDesc} ${product.specs
        .map((s) => `${s.label} ${s.value}`)
        .join(' ')}`.toLowerCase();
      for (const tok of tokens) {
        if (haystack.includes(tok)) {
          score += 5;
        }
      }
    }
    return { product, score, index };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  return scored.slice(0, 240).map(({ product }) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    categoryLabel: product.categoryLabel,
    price: product.price,
    stock: product.stock,
    specsSummary: product.specs
      .slice(0, 3)
      .map((s) => `${s.label}:${s.value}`)
      .join(', '),
  }));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('অডিও ডেটা পড়া যায়নি।'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('অডিও প্রসেস করা যায়নি।'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeVoiceQuery(audioBlob: Blob, mimeType?: string): Promise<string> {
  const audioBase64 = await blobToBase64(audioBlob);
  if (!audioBase64) {
    throw new Error('ভয়েস রেকর্ড খালি ছিল, আবার চেষ্টা করুন।');
  }

  const response = await fetch('/api/ai-voice-transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: mimeType || audioBlob.type || 'audio/webm',
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'আপনার কথা বুঝতে সমস্যা হয়েছে, আবার চেষ্টা করুন।';
    throw new Error(errMsg);
  }

  const transcript = typeof payload?.transcript === 'string' ? payload.transcript.trim() : '';
  if (!transcript) {
    throw new Error('কথা স্পষ্ট বোঝা যায়নি, একটু কাছ থেকে বলুন।');
  }
  return transcript;
}

export async function synthesizeBanglaSpeech(text: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('ভয়েস চালানোর জন্য লেখা পাওয়া যায়নি।');
  }

  const response = await fetch('/api/ai-tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: trimmed }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'বাংলা ভয়েস তৈরি করা যায়নি।';
    throw new Error(errMsg);
  }

  const base64Audio = typeof payload?.audioBase64 === 'string' ? payload.audioBase64 : '';
  const mimeType = typeof payload?.mimeType === 'string' ? payload.mimeType : 'audio/wav';
  if (!base64Audio) {
    throw new Error('ভয়েস অডিও পাওয়া যায়নি।');
  }
  return `data:${mimeType};base64,${base64Audio}`;
}

export async function askBengaliAiAssistant(params: {
  message: string;
  history: AiChatHistoryTurn[];
  products: Product[];
  activeProductId?: string;
  cartSummary?: unknown;
}): Promise<AiAssistantResponse> {
  const trimmed = params.message.trim();
  if (!trimmed) {
    throw new Error('দয়া করে আপনার প্রশ্ন লিখুন।');
  }

  const compactCatalog = buildCompactCatalogForQuery(params.products, trimmed);

  const response = await fetch('/api/ai-assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: trimmed,
      history: params.history.slice(-8),
      catalog: compactCatalog,
      activeProductId: params.activeProductId,
      cartSummary: params.cartSummary,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'AI অ্যাসিস্ট্যান্ট থেকে এই মুহূর্তে উত্তর পাওয়া যায়নি।';
    throw new Error(errMsg);
  }

  const replyBangla =
    typeof payload.replyBangla === 'string' && payload.replyBangla.trim()
      ? payload.replyBangla.trim()
      : 'দুঃখিত, একটু আবার বলবেন?';

  return {
    replyBangla,
    spokenBangla:
      typeof payload.spokenBangla === 'string' && payload.spokenBangla.trim()
        ? payload.spokenBangla.trim()
        : replyBangla,
    recommendedProductIds: Array.isArray(payload.recommendedProductIds)
      ? payload.recommendedProductIds.filter((id: unknown): id is string => typeof id === 'string')
      : [],
    followUpSuggestions: Array.isArray(payload.followUpSuggestions)
      ? payload.followUpSuggestions.filter((s: unknown): s is string => typeof s === 'string')
      : [],
    webActions: Array.isArray(payload.webActions)
      ? payload.webActions.filter((a: unknown): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
      : [],
  };
}
