import { Product } from '../types/store';
import type { LiveScreenState } from './screenContext';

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

export interface AiVoiceTurnResponse extends AiAssistantResponse {
  userTranscript: string;
  emptyAudio?: boolean;
}

export interface CompactCatalogEntry {
  id: string;
  sku: string;
  name: string;
  categoryLabel: string;
  price: number;
  originalPrice?: number;
  stock: number;
  variants?: string[];
  specsSummary: string;
}

export const STATIC_GREETING_TEXT =
  'আসসালামু আলাইকুম ভাই! আমি রোবটেরা ভাই, কী লাগবে বলুন?';

const GREETING_AUDIO_CACHE_KEY = 'robotera_ai_greeting_wav_v4';

export function buildLiveCatalogPayload(products: Product[]): CompactCatalogEntry[] {
  return products.slice(0, 260).map((product) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    categoryLabel: product.categoryLabel,
    price: product.price,
    ...(product.originalPrice && product.originalPrice > product.price
      ? { originalPrice: product.originalPrice }
      : {}),
    stock: product.stock,
    ...(product.variants && product.variants.length > 0
      ? { variants: product.variants.slice(0, 4) }
      : {}),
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

export function buildCompactCatalogForQuery(
  products: Product[],
  query: string,
  activeProductId?: string,
  maxItems = 80
): CompactCatalogEntry[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.-]+/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);

  const scored = products.map((product, index) => {
    let score = product.stock > 0 ? 2 : 0;
    if (activeProductId && product.id === activeProductId) {
      score += 40;
    }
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

  // Include ALL catalog items (up to maxItems) so AI never hallucinates missing items/prices,
  // while keeping verbose specs only on top prioritized matches for token speed.
  return scored.slice(0, maxItems).map(({ product }, rank) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    categoryLabel: product.categoryLabel,
    price: product.price,
    ...(product.originalPrice && product.originalPrice > product.price
      ? { originalPrice: product.originalPrice }
      : {}),
    stock: product.stock,
    ...(rank < 45 && product.variants && product.variants.length > 0
      ? { variants: product.variants.slice(0, 3) }
      : {}),
    specsSummary:
      rank < 40
        ? product.specs
            .slice(0, 2)
            .map((s) => `${s.label}:${s.value}`)
            .join(', ')
        : '',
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

export async function askVoiceTurnMultimodal(params: {
  audioBlob: Blob;
  mimeType?: string;
  history: AiChatHistoryTurn[];
  products: Product[];
  activeProductId?: string;
  cartSummary?: unknown;
  storeInfo?: unknown;
  screenContext?: LiveScreenState | null;
  screenImageBase64?: string | null;
  signal?: AbortSignal;
}): Promise<AiVoiceTurnResponse> {
  const audioBase64 = await blobToBase64(params.audioBlob);
  if (!audioBase64) {
    throw new Error('ভয়েস রেকর্ড খালি ছিল, আবার বলুন।');
  }

  const querySeed = [
    params.screenContext?.searchQuery || '',
    params.screenContext?.selectedProduct?.name || '',
    params.screenContext?.activeCategory && params.screenContext.activeCategory !== 'all'
      ? params.screenContext.activeCategory
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const compactCatalog = buildCompactCatalogForQuery(
    params.products,
    querySeed,
    params.activeProductId,
    80
  );

  const response = await fetch('/api/ai-voice-turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      audioBase64,
      mimeType: params.mimeType || params.audioBlob.type || 'audio/wav',
      history: params.history.slice(-4),
      catalog: compactCatalog,
      activeProductId: params.activeProductId,
      cartSummary: params.cartSummary,
      storeInfo: params.storeInfo,
      screenContext: params.screenContext,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'ভয়েস বুঝতে সাময়িক সমস্যা হয়েছে, আবার বলুন।';
    throw new Error(errMsg);
  }

  if (payload?.emptyAudio) {
    return {
      userTranscript: '',
      emptyAudio: true,
      replyBangla: '',
      spokenBangla: '',
      recommendedProductIds: [],
      followUpSuggestions: [],
      webActions: [],
    };
  }

  const replyBangla =
    typeof payload.replyBangla === 'string' && payload.replyBangla.trim()
      ? payload.replyBangla.trim()
      : 'জি ভাই, বলুন কীভাবে সাহায্য করতে পারি?';

  return {
    userTranscript:
      typeof payload.userTranscript === 'string' ? payload.userTranscript.trim() : '',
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
      ? payload.webActions.filter((a: unknown): a is Record<string, unknown> =>
          Boolean(a && typeof a === 'object')
        )
      : [],
  };
}

function normalizeVoiceTurnPayload(payload: Record<string, unknown>): AiVoiceTurnResponse {
  if (payload?.emptyAudio) {
    return {
      userTranscript: '',
      emptyAudio: true,
      replyBangla: '',
      spokenBangla: '',
      recommendedProductIds: [],
      followUpSuggestions: [],
      webActions: [],
    };
  }
  const replyBangla =
    typeof payload.replyBangla === 'string' && payload.replyBangla.trim()
      ? payload.replyBangla.trim()
      : 'জি ভাই, বলুন কীভাবে সাহায্য করতে পারি?';
  return {
    userTranscript:
      typeof payload.userTranscript === 'string' ? payload.userTranscript.trim() : '',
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
      ? payload.webActions.filter((a: unknown): a is Record<string, unknown> =>
          Boolean(a && typeof a === 'object')
        )
      : [],
  };
}

export async function askVoiceTurnStreaming(params: {
  audioBlob?: Blob;
  audioBase64?: string;
  mimeType?: string;
  history: AiChatHistoryTurn[];
  products: Product[];
  activeProductId?: string;
  cartSummary?: unknown;
  storeInfo?: unknown;
  screenContext?: LiveScreenState | null;
  skipTts?: boolean;
  signal?: AbortSignal;
  onReply: (reply: AiVoiceTurnResponse) => void;
  onPcmChunk: (pcmBase64: string) => void;
}): Promise<{ reply: AiVoiceTurnResponse; receivedAudio: boolean; ttsFallbackStatus?: number }> {
  const audioBase64 =
    typeof params.audioBase64 === 'string' && params.audioBase64
      ? params.audioBase64
      : params.audioBlob
      ? await blobToBase64(params.audioBlob)
      : '';
  if (!audioBase64) {
    throw new Error('ভয়েস রেকর্ড খালি ছিল, আবার বলুন।');
  }

  const querySeed = [
    params.screenContext?.searchQuery || '',
    params.screenContext?.selectedProduct?.name || '',
    params.screenContext?.activeCategory && params.screenContext.activeCategory !== 'all'
      ? params.screenContext.activeCategory
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const compactCatalog = buildCompactCatalogForQuery(
    params.products,
    querySeed,
    params.activeProductId,
    40
  );

  const response = await fetch('/api/ai-voice-turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      audioBase64,
      mimeType: params.mimeType || params.audioBlob?.type || 'audio/wav',
      history: params.history.slice(-3),
      catalog: compactCatalog,
      activeProductId: params.activeProductId,
      cartSummary: params.cartSummary,
      storeInfo: params.storeInfo,
      screenContext: params.screenContext,
      stream: true,
      skipTts: Boolean(params.skipTts),
    }),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'ভয়েস বুঝতে সাময়িক সমস্যা হয়েছে, আবার বলুন।';
    throw new Error(errMsg);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') || !response.body) {
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const reply = normalizeVoiceTurnPayload(payload);
    params.onReply(reply);
    return { reply, receivedAudio: false };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let lineBuffer = '';
  let parsedReply: AiVoiceTurnResponse | null = null;
  let receivedAudio = false;
  let ttsFallbackStatus: number | undefined;

  const handleParsedLine = (line: string) => {
    if (!line) return;
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      if (obj.type === 'reply') {
        parsedReply = normalizeVoiceTurnPayload(obj);
        params.onReply(parsedReply);
      } else if (obj.type === 'tts_pcm' && typeof obj.pcmBase64 === 'string' && obj.pcmBase64.length > 0) {
        receivedAudio = true;
        params.onPcmChunk(obj.pcmBase64);
      } else if (obj.type === 'tts_fallback') {
        ttsFallbackStatus = Number(obj.status || 502);
      }
    } catch {
      // Ignore malformed partial line
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    lineBuffer += decoder.decode(value, { stream: true });
    let idx = lineBuffer.indexOf('\n');
    while (idx >= 0) {
      const line = lineBuffer.slice(0, idx).trim();
      lineBuffer = lineBuffer.slice(idx + 1);
      handleParsedLine(line);
      idx = lineBuffer.indexOf('\n');
    }
  }
  handleParsedLine(lineBuffer.trim());

  if (!parsedReply) {
    throw new Error('ভয়েস বুঝতে সাময়িক সমস্যা হয়েছে, আবার বলুন।');
  }
  return { reply: parsedReply, receivedAudio, ttsFallbackStatus };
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

export async function synthesizeBanglaSpeechStreaming(
  text: string,
  onPcmChunk: (pcmBase64: string) => void,
  onFallbackDataUrl?: (dataUrl: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;

  const response = await fetch('/api/ai-tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ text: trimmed, stream: true }),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'বাংলা ভয়েস তৈরি করা যায়নি।';
    throw new Error(`TTS_${response.status}:${errMsg}`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') || !response.body) {
    const payload = await response.json().catch(() => ({}));
    const b64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64 : '';
    const mime = typeof payload?.mimeType === 'string' ? payload.mimeType : 'audio/wav';
    if (b64 && onFallbackDataUrl) {
      onFallbackDataUrl(`data:${mime};base64,${b64}`);
    }
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let lineBuffer = '';
  let receivedAudio = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    lineBuffer += decoder.decode(value, { stream: true });

    let newlineIdx = lineBuffer.indexOf('\n');
    while (newlineIdx >= 0) {
      const line = lineBuffer.slice(0, newlineIdx).trim();
      lineBuffer = lineBuffer.slice(newlineIdx + 1);
      if (line) {
        try {
          const parsed = JSON.parse(line) as { pcmBase64?: string; error?: string };
          if (typeof parsed.pcmBase64 === 'string' && parsed.pcmBase64.length > 0) {
            receivedAudio = true;
            onPcmChunk(parsed.pcmBase64);
          } else if (typeof parsed.error === 'string' && !receivedAudio) {
            throw new Error(parsed.error);
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
      newlineIdx = lineBuffer.indexOf('\n');
    }
  }

  const tail = lineBuffer.trim();
  if (tail) {
    try {
      const parsed = JSON.parse(tail) as { pcmBase64?: string; error?: string };
      if (typeof parsed.pcmBase64 === 'string' && parsed.pcmBase64.length > 0) {
        receivedAudio = true;
        onPcmChunk(parsed.pcmBase64);
      } else if (typeof parsed.error === 'string' && !receivedAudio) {
        throw new Error(parsed.error);
      }
    } catch (tailErr) {
      if (tailErr instanceof Error && !tailErr.message.includes('JSON')) {
        throw tailErr;
      }
    }
  }

  if (!receivedAudio) {
    throw new Error('TTS_EMPTY_STREAM');
  }
}

export function stopBrowserFallbackSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore cancel errors
  }
}

export function speakWithBrowserFallback(text: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve(false);
  }
  const clean = text
    .replace(/[*_`#>~]+/g, '')
    .replace(/৳\s*/g, 'টাকা ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const voices = synth.getVoices();
      const bnVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('bn-bd')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('bn'));

      if (!bnVoice) {
        // Without an installed Bengali voice, browser speechSynthesis stalls or cannot read Bengali script cleanly
        resolve(false);
        return;
      }

      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = bnVoice.lang || 'bn-BD';
      utter.voice = bnVoice;
      utter.rate = 1.08;
      utter.pitch = 1.0;

      let settled = false;
      let startCheckTimer = 0;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(guard);
        if (startCheckTimer) window.clearTimeout(startCheckTimer);
        resolve(ok);
      };

      const maxWaitMs = Math.min(5500, Math.max(2200, clean.length * 85));
      const guard = window.setTimeout(() => {
        try {
          synth.cancel();
        } catch {
          // Ignore cancel error
        }
        done(true);
      }, maxWaitMs);

      startCheckTimer = window.setTimeout(() => {
        if (!settled && !synth.speaking && !synth.pending) {
          done(false);
        }
      }, 450);

      utter.onend = () => done(true);
      utter.onerror = () => done(false);
      synth.speak(utter);
    } catch {
      resolve(false);
    }
  });
}

export function getCachedGreetingAudioUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = localStorage.getItem(GREETING_AUDIO_CACHE_KEY);
    return val && val.startsWith('data:audio/') && val.length > 200 ? val : null;
  } catch {
    return null;
  }
}

export function saveCachedGreetingAudioUrl(dataUrl: string): void {
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:audio/')) return;
  try {
    if (dataUrl.length < 450_000) {
      localStorage.setItem(GREETING_AUDIO_CACHE_KEY, dataUrl);
    }
  } catch {
    // Ignore storage quota errors
  }
}

let greetingPrewarmInFlight = false;

export async function prewarmAiGreetingCache(): Promise<void> {
  if (typeof window === 'undefined' || greetingPrewarmInFlight) return;
  if (getCachedGreetingAudioUrl()) return;
  greetingPrewarmInFlight = true;
  try {
    const dataUrl = await synthesizeBanglaSpeech(STATIC_GREETING_TEXT);
    saveCachedGreetingAudioUrl(dataUrl);
  } catch {
    // Silent background prewarm failure is harmless
  } finally {
    greetingPrewarmInFlight = false;
  }
}

export async function askBengaliAiAssistant(params: {
  message: string;
  history: AiChatHistoryTurn[];
  products: Product[];
  activeProductId?: string;
  cartSummary?: unknown;
  storeInfo?: unknown;
  screenContext?: LiveScreenState | null;
  screenImageBase64?: string | null;
}): Promise<AiAssistantResponse> {
  const trimmed = params.message.trim();
  if (!trimmed) {
    throw new Error('দয়া করে আপনার প্রশ্ন লিখুন।');
  }

  const compactCatalog = buildCompactCatalogForQuery(
    params.products,
    trimmed,
    params.activeProductId,
    55
  );

  const response = await fetch('/api/ai-assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: trimmed,
      history: params.history.slice(-4),
      catalog: compactCatalog,
      activeProductId: params.activeProductId,
      cartSummary: params.cartSummary,
      storeInfo: params.storeInfo,
      screenContext: params.screenContext,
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
      ? payload.webActions.filter((a: unknown): a is Record<string, unknown> =>
          Boolean(a && typeof a === 'object')
        )
      : [],
  };
}
