import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Eye,
  Mic,
  MicOff,
  Minus,
  Monitor,
  MonitorOff,
  Package,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Square,
  Volume2,
  VolumeX,
  X,
  Bot,
} from 'lucide-react';
import {
  askVoiceTurnStreaming,
  buildLiveCatalogPayload,
  decode24kPcmBase64ToFloat32,
  downsampleFloat32To16kPcmBase64,
  getCachedGreetingAudioUrl,
  speakWithBrowserFallback,
  STATIC_GREETING_TEXT,
  stopBrowserFallbackSpeech,
  AiChatHistoryTurn,
} from '../lib/aiAssistant';
import {
  captureVisibleScreenSummary,
  LiveScreenState,
} from '../lib/screenContext';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, Product } from '../types/store';

const TRANSPORT_CACHE_KEY = 'robotera_voice_transport';
const SCREEN_VISION_PREF_KEY = 'robotera_ai_screen_vision_v1';

function isServerlessTransportCached(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(TRANSPORT_CACHE_KEY) === 'serverless';
  } catch {
    return false;
  }
}

function setServerlessTransportCached(isServerless: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (isServerless) {
      sessionStorage.setItem(TRANSPORT_CACHE_KEY, 'serverless');
    } else {
      sessionStorage.removeItem(TRANSPORT_CACHE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

const ANIME_BOT_AVATAR_SRC = '/src/assets/images/anime_robotics_bot_1796983743671.jpg';

const FLOATING_SPEECH_BUBBLES = [
  'কথা বলুন বাংলায়',
  'কিছু খুঁজছেন?',
];

const silentPcmFrameCache = new Map<string, string>();

function getSilent16kPcmBase64(sampleCount: number, sourceSampleRate: number): string {
  const key = `${sampleCount}:${sourceSampleRate}`;
  const cached = silentPcmFrameCache.get(key);
  if (cached) return cached;
  const encoded = downsampleFloat32To16kPcmBase64(new Float32Array(sampleCount), sourceSampleRate);
  if (silentPcmFrameCache.size < 16) {
    silentPcmFrameCache.set(key, encoded);
  }
  return encoded;
}

function encodeFloat32ChunksTo16kWavBase64(chunks: Float32Array[], sourceSampleRate: number): string {
  let totalInput = 0;
  for (const c of chunks) {
    totalInput += c.length;
  }
  const merged = new Float32Array(totalInput);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  let peak = 0;
  for (let i = 0; i < merged.length; i += 2) {
    const abs = Math.abs(merged[i]);
    if (abs > peak) peak = abs;
  }
  const gain = peak > 0.0018 && peak < 0.65 ? Math.min(14, 0.72 / peak) : 1;

  const targetRate = 16000;
  const ratio = sourceSampleRate > 0 ? sourceSampleRate / targetRate : 1;
  const outLen = ratio === 1 ? merged.length : Math.max(1, Math.floor(merged.length / ratio));
  const buffer = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outLen * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outLen * 2, true);

  for (let i = 0; i < outLen; i += 1) {
    let sample = 0;
    if (ratio === 1) {
      sample = merged[i];
    } else {
      const exactIdx = i * ratio;
      const idx0 = Math.floor(exactIdx);
      const idx1 = Math.min(merged.length - 1, idx0 + 1);
      const frac = exactIdx - idx0;
      sample = merged[idx0] * (1 - frac) + merged[idx1] * frac;
    }
    const clamped = Math.max(-1, Math.min(1, sample * gain));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export interface LiveCartSummaryPayload {
  itemCount: number;
  subtotal: number;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    price: number;
  }>;
  userSignedIn: boolean;
  userName?: string;
  userPhone?: string;
}

export interface LivePublicStoreInfoPayload {
  dispatchNote?: string;
  categories?: Array<{ id: string; name: string }>;
  guides?: Array<{ title: string; category: string }>;
  appliedCoupon?: string | null;
}

export type VoiceWebAction =
  | { action: 'open_product'; productId: string; productName?: string }
  | { action: 'add_to_cart'; productId: string; quantity: number; productName?: string }
  | { action: 'remove_from_cart'; productId: string; productName?: string }
  | { action: 'update_cart_qty'; productId: string; quantity: number; productName?: string }
  | { action: 'clear_cart' }
  | { action: 'toggle_wishlist'; productId: string; productName?: string }
  | { action: 'open_cart' }
  | { action: 'open_checkout' }
  | {
      action: 'prepare_order';
      customerName?: string;
      phone?: string;
      district?: string;
      address?: string;
      courierPartner?: string;
      paymentMethod?: string;
      couponCode?: string;
      orderNotes?: string;
      confirmOrder?: boolean;
    }
  | { action: 'close_modal' }
  | { action: 'open_wishlist' }
  | { action: 'open_offers' }
  | { action: 'spin_wheel' }
  | { action: 'open_tracking'; orderId?: string }
  | { action: 'open_compare' }
  | { action: 'open_auth' }
  | { action: 'open_whatsapp' }
  | { action: 'apply_coupon'; couponCode?: string }
  | { action: 'scroll_page'; direction?: string; target?: string; amount?: string }
  | { action: 'navigate_section'; target?: string }
  | { action: 'filter_category'; target?: string }
  | { action: 'sort_catalog'; target?: string }
  | { action: 'filter_availability'; target?: string }
  | { action: 'select_discovery_tab'; target?: string }
  | { action: 'select_product_variant'; variant?: string }
  | { action: 'set_product_qty'; quantity?: number }
  | { action: 'set_product_tab'; target?: string }
  | { action: 'select_product_option'; variant?: string; quantity?: number; target?: string }
  | { action: 'open_guide'; target?: string }
  | { action: 'search_store'; searchQuery?: string }
  | { action: 'minimize_assistant' };

type LiveConnectionState = 'idle' | 'connecting' | 'live' | 'error';
type MicPermissionStatus =
  | 'requesting'
  | 'active'
  | 'denied-iframe'
  | 'denied-browser'
  | 'no-device'
  | 'unsupported';

interface AnimeAiBotProps {
  products: Product[];
  isOpen: boolean;
  hasOverlayOpen?: boolean;
  activeProductId?: string;
  cartSummary?: LiveCartSummaryPayload;
  storeInfo?: LivePublicStoreInfoPayload;
  screenContext?: LiveScreenState;
  onToggle: () => void;
  onClose: () => void;
  onAddToCart: (product: Product, qty: number, selectedVariant?: string) => AddToCartResult;
  onSelectProduct: (product: Product) => void;
  onWebAction?: (action: VoiceWebAction) => void;
}

const MiniProductThumb: React.FC<{ product: Product }> = ({ product }) => {
  const [failed, setFailed] = useState(false);
  if (!product.imageUrl || failed) {
    return (
      <div className="w-full h-full flex items-center justify-center text-slate-400">
        <Package className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={product.imageUrl}
      alt={product.name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-contain"
    />
  );
};

const VOICE_BAR_DELAYS = ['0ms', '140ms', '280ms', '110ms', '220ms'];

export const AnimeAiBot: React.FC<AnimeAiBotProps> = ({
  products,
  isOpen,
  hasOverlayOpen = false,
  activeProductId,
  cartSummary,
  storeInfo,
  screenContext,
  onToggle,
  onClose,
  onAddToCart,
  onSelectProduct,
  onWebAction,
}) => {
  const [connState, setConnState] = useState<LiveConnectionState>('idle');
  const [connErrorHint, setConnErrorHint] = useState('');
  const [micStatus, setMicStatus] = useState<MicPermissionStatus>('requesting');
  const [micPromptStalled, setMicPromptStalled] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [screenVisionEnabled, setScreenVisionEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = localStorage.getItem(SCREEN_VISION_PREF_KEY);
      return saved === null ? true : saved !== '0';
    } catch {
      return true;
    }
  });
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [searchingUi, setSearchingUi] = useState(false);
  const [micDeniedInFrame, setMicDeniedInFrame] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [shownProductIds, setShownProductIds] = useState<string[]>([]);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const [bubbleIndex, setBubbleIndex] = useState(0);
  const [bubbleVisible, setBubbleVisible] = useState(true);
  const [fallbackReplyText, setFallbackReplyText] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const micPulseRingRef = useRef<HTMLSpanElement>(null);
  const minimizedPulseRingRef = useRef<HTMLSpanElement>(null);
  const addTimersRef = useRef<Record<string, number>>({});
  const minimizeTimerRef = useRef<number | null>(null);
  const micStallTimerRef = useRef<number | null>(null);
  const fallbackReplyTimerRef = useRef<number | null>(null);
  const pendingMinimizeRef = useRef(false);
  const greetSentRef = useRef(false);

  // Live audio / WebSocket refs
  const wsRef = useRef<WebSocket | null>(null);
  const voiceTransportRef = useRef<'ws' | 'http'>('ws');
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const audioScheduleChainRef = useRef<Promise<void>>(Promise.resolve());
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const activeOutputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const httpAudioElRef = useRef<HTMLAudioElement | null>(null);
  const httpTurnAbortRef = useRef<AbortController | null>(null);
  const httpTurnSeqRef = useRef(0);
  const httpHistoryRef = useRef<AiChatHistoryTurn[]>([]);
  const pcmPreRollRef = useRef<Float32Array[]>([]);
  const pcmRecordedRef = useRef<Float32Array[]>([]);
  const pcmRecordedSamplesRef = useRef(0);
  const noiseFloorRef = useRef(0.0022);
  const utterancePeakRmsRef = useRef(0);
  const bargeInHitsRef = useRef(0);
  const ttsStreamActiveRef = useRef(false);
  const lastAiSpeechEndAtRef = useRef(0);
  const lastSentScreenStructKeyRef = useRef('');
  const lastSentCatalogDigestRef = useRef('');
  const lastSentCartDigestRef = useRef('');
  const wsPcmBufferRef = useRef<Float32Array[]>([]);
  const wsPcmBufferSamplesRef = useRef(0);
  const wsPreRollRef = useRef<Float32Array[]>([]);
  const wsSpeechOpenRef = useRef(false);
  const speechActiveRef = useRef(false);
  const lastVoiceDetectedAtRef = useRef(0);
  const wsLastVoiceAtRef = useRef(0);
  const speechStartAtRef = useRef(0);
  const httpProcessingRef = useRef(false);
  const nextPlaybackTimeRef = useRef(0);
  const greetHoldUntilRef = useRef(0);
  const aiSpeakingRef = useRef(false);
  const sessionNonceRef = useRef(0);
  const sessionActiveRef = useRef(false);
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastAudioProcAtRef = useRef(0);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const screenVisionEnabledRef = useRef(screenVisionEnabled);
  const productsRef = useRef<Product[]>(products);
  const activeProductIdRef = useRef<string | undefined>(activeProductId);
  const cartSummaryRef = useRef<LiveCartSummaryPayload | undefined>(cartSummary);
  const storeInfoRef = useRef<LivePublicStoreInfoPayload | undefined>(storeInfo);
  const screenContextRef = useRef<LiveScreenState | undefined>(screenContext);
  const onWebActionRef = useRef(onWebAction);
  const onCloseRef = useRef(onClose);

  productsRef.current = products;
  activeProductIdRef.current = activeProductId;
  cartSummaryRef.current = cartSummary;
  storeInfoRef.current = storeInfo;
  screenContextRef.current = screenContext;
  onWebActionRef.current = onWebAction;
  onCloseRef.current = onClose;

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
  }, [speakerMuted]);

  useEffect(() => {
    screenVisionEnabledRef.current = screenVisionEnabled;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(SCREEN_VISION_PREF_KEY, screenVisionEnabled ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
    }
  }, [screenVisionEnabled]);

  // Silent serverless transport detection after idle paint (without burning TTS quota)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      void fetch('/api/health', { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as { mode?: string } | null;
          setServerlessTransportCached(data?.mode === 'serverless');
        })
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  // Cycle short launcher bubbles only when closed
  useEffect(() => {
    if (isOpen) return;
    setBubbleVisible(true);
    let hideTimer: number | null = null;
    const cycleTimer = window.setInterval(() => {
      setBubbleVisible(false);
      hideTimer = window.setTimeout(() => {
        setBubbleIndex((prev) => (prev + 1) % FLOATING_SPEECH_BUBBLES.length);
        setBubbleVisible(true);
      }, 900);
    }, 4800);

    return () => {
      window.clearInterval(cycleTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [isOpen]);

  // Sync catalog + current product + public store info with active Live session only on real changes
  useEffect(() => {
    const ws = wsRef.current;
    if (!isOpen || !ws || ws.readyState !== WebSocket.OPEN) return;
    const digest = `${activeProductId || ''}|${storeInfo?.appliedCoupon || ''}|${products.length}|${products
      .map((p) => `${p.id}:${p.price}:${p.stock}`)
      .join(',')}`;
    if (digest === lastSentCatalogDigestRef.current) return;
    lastSentCatalogDigestRef.current = digest;
    ws.send(
      JSON.stringify({
        type: 'catalog',
        catalog: buildLiveCatalogPayload(products),
        activeProductId: activeProductId || '',
        cartSummary: cartSummaryRef.current,
        storeInfo: storeInfoRef.current,
        screenContext: screenContextRef.current,
      })
    );
  }, [isOpen, products, activeProductId, storeInfo]);

  // Sync live cart state only when items/subtotal/auth genuinely change
  useEffect(() => {
    const ws = wsRef.current;
    if (!isOpen || !cartSummary || !ws || ws.readyState !== WebSocket.OPEN) return;
    const digest = `${cartSummary.itemCount}:${cartSummary.subtotal}:${cartSummary.userSignedIn}:${cartSummary.items
      .map((i) => `${i.name}x${i.quantity}`)
      .join(',')}`;
    if (digest === lastSentCartDigestRef.current) return;
    lastSentCartDigestRef.current = digest;
    ws.send(
      JSON.stringify({
        type: 'cart_sync',
        cartSummary,
      })
    );
  }, [isOpen, cartSummary]);

  const screenStructuralKey = useMemo(() => {
    if (!screenContext) return '';
    return [
      screenContext.restricted ? '1' : '0',
      screenContext.activePage,
      screenContext.activeCategory,
      screenContext.searchQuery,
      screenContext.sortBy,
      screenContext.availabilityFilter,
      screenContext.discoveryTab,
      screenContext.openModal,
      screenContext.selectedProduct?.id || '',
      screenContext.activeGuideTitle || '',
      screenContext.appliedCoupon || '',
      screenContext.cartCount,
    ].join('|');
  }, [screenContext]);

  // Sync structured screenContext JSON ONLY on structural UI transitions (prevents mid-speech Live context updates)
  useEffect(() => {
    if (!isOpen || !screenContext) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (screenStructuralKey === lastSentScreenStructKeyRef.current) return;
    lastSentScreenStructKeyRef.current = screenStructuralKey;
    const summary = captureVisibleScreenSummary(screenContext) || screenContext;
    ws.send(JSON.stringify({ type: 'screen_context', screenContext: summary }));
  }, [isOpen, connState, screenContext, screenStructuralKey]);

  const showFallbackReply = (text: string) => {
    const clean = text.trim();
    if (fallbackReplyTimerRef.current) {
      window.clearTimeout(fallbackReplyTimerRef.current);
      fallbackReplyTimerRef.current = null;
    }
    setFallbackReplyText(clean);
    if (clean) {
      fallbackReplyTimerRef.current = window.setTimeout(() => {
        setFallbackReplyText('');
        fallbackReplyTimerRef.current = null;
      }, 12000);
    }
  };

  const stopQueuedPlayback = () => {
    httpTurnSeqRef.current += 1;
    stopBrowserFallbackSpeech();
    if (httpTurnAbortRef.current) {
      try {
        httpTurnAbortRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      httpTurnAbortRef.current = null;
    }
    if (httpAudioElRef.current) {
      try {
        httpAudioElRef.current.pause();
        httpAudioElRef.current.src = '';
      } catch {
        // Ignore
      }
      httpAudioElRef.current = null;
    }
    activeOutputSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    });
    activeOutputSourcesRef.current.clear();
    if (outputAudioCtxRef.current) {
      nextPlaybackTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextPlaybackTimeRef.current = 0;
    }
    audioScheduleChainRef.current = Promise.resolve();
    ttsStreamActiveRef.current = false;
    lastAiSpeechEndAtRef.current = Date.now();
    aiSpeakingRef.current = false;
    setAiSpeaking(false);
  };

  const hasLiveMicStream = (): boolean => {
    const stream = micStreamRef.current;
    if (!stream) return false;
    return stream.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled);
  };

  const cleanupVoiceSession = (options?: { preserveMic?: boolean }) => {
    const preserveMic = Boolean(options?.preserveMic);
    intentionalCloseRef.current = !preserveMic;
    if (!preserveMic) {
      sessionActiveRef.current = false;
      reconnectAttemptsRef.current = 0;
    }
    sessionNonceRef.current += 1;
    pendingMinimizeRef.current = false;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (minimizeTimerRef.current) {
      window.clearTimeout(minimizeTimerRef.current);
      minimizeTimerRef.current = null;
    }
    if (micStallTimerRef.current) {
      window.clearTimeout(micStallTimerRef.current);
      micStallTimerRef.current = null;
    }
    if (fallbackReplyTimerRef.current) {
      window.clearTimeout(fallbackReplyTimerRef.current);
      fallbackReplyTimerRef.current = null;
    }
    setFallbackReplyText('');
    setMicPromptStalled(false);
    stopQueuedPlayback();

    pcmPreRollRef.current = [];
    pcmRecordedRef.current = [];
    pcmRecordedSamplesRef.current = 0;
    utterancePeakRmsRef.current = 0;
    wsLastVoiceAtRef.current = 0;
    bargeInHitsRef.current = 0;
    speechActiveRef.current = false;
    httpProcessingRef.current = false;
    ttsStreamActiveRef.current = false;

    if (!preserveMic) {
      if (micPulseRingRef.current) {
        micPulseRingRef.current.style.transform = 'scale(1)';
        micPulseRingRef.current.style.opacity = '0.2';
      }
      if (minimizedPulseRingRef.current) {
        minimizedPulseRingRef.current.style.transform = 'scale(1)';
        minimizedPulseRingRef.current.style.opacity = '0.2';
      }

      if (processorRef.current) {
        try {
          processorRef.current.disconnect();
        } catch {
          // Ignore
        }
        processorRef.current.onaudioprocess = null;
        processorRef.current = null;
      }

      if (micSourceRef.current) {
        try {
          micSourceRef.current.disconnect();
        } catch {
          // Ignore
        }
        micSourceRef.current = null;
      }

      if (silentGainRef.current) {
        try {
          silentGainRef.current.disconnect();
        } catch {
          // Ignore
        }
        silentGainRef.current = null;
      }

      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
        micStreamRef.current = null;
      }
    }

    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    setConnState('idle');
    setConnErrorHint('');
    aiSpeakingRef.current = false;
    setAiSpeaking(false);
    setSearchingUi(false);
  };

  const performMinimize = () => {
    pendingMinimizeRef.current = false;
    if (minimizeTimerRef.current) {
      window.clearTimeout(minimizeTimerRef.current);
      minimizeTimerRef.current = null;
    }
    setIsMinimized(true);
  };

  const unlockAudioContext = (ctx: AudioContext | null) => {
    if (!ctx || ctx.state === 'closed') return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock failures
    }
  };

  const ensureInputAudioContext = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!inputAudioCtxRef.current || inputAudioCtxRef.current.state === 'closed') {
      try {
        inputAudioCtxRef.current = new AudioCtx({ sampleRate: 16000 });
      } catch {
        inputAudioCtxRef.current = new AudioCtx();
      }
    }
    if (inputAudioCtxRef.current.state === 'suspended') {
      inputAudioCtxRef.current.resume().catch(() => {});
    }
    return inputAudioCtxRef.current;
  };

  const ensureOutputAudioContext = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
      try {
        outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
      } catch {
        outputAudioCtxRef.current = new AudioCtx();
      }
    }
    unlockAudioContext(outputAudioCtxRef.current);
    return outputAudioCtxRef.current;
  };

  const playHttpDataAudioUrl = async (dataUrl: string, targetNonce: number) => {
    if (speakerMutedRef.current || sessionNonceRef.current !== targetNonce) return;
    stopQueuedPlayback();
    aiSpeakingRef.current = true;
    setAiSpeaking(true);

    const finalizePlayback = () => {
      if (sessionNonceRef.current !== targetNonce) return;
      ttsStreamActiveRef.current = false;
      lastAiSpeechEndAtRef.current = Date.now();
      aiSpeakingRef.current = false;
      setAiSpeaking(false);
      if (pendingMinimizeRef.current) {
        if (minimizeTimerRef.current) window.clearTimeout(minimizeTimerRef.current);
        minimizeTimerRef.current = window.setTimeout(() => {
          performMinimize();
        }, 220);
      }
    };

    try {
      const ctx = ensureOutputAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        const commaIdx = dataUrl.indexOf(',');
        const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx).toLowerCase() : '';
        const rawB64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const binStr = atob(rawB64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i += 1) {
          bytes[i] = binStr.charCodeAt(i);
        }

        const isRiffWav =
          bytes.length >= 4 &&
          bytes[0] === 0x52 &&
          bytes[1] === 0x49 &&
          bytes[2] === 0x46 &&
          bytes[3] === 0x46;

        let audioBuffer: AudioBuffer;
        if (!isRiffWav && (header.includes('l16') || header.includes('pcm') || bytes.length % 2 === 0)) {
          // Raw 24kHz mono signed 16-bit PCM fallback if TTS endpoint returned raw PCM without WAV container
          const rateMatch = /rate=(\d+)/.exec(header);
          const sampleRate = rateMatch ? Math.max(8000, Math.min(48000, Number(rateMatch[1]))) : 24000;
          const sampleCount = Math.floor(bytes.byteLength / 2);
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          const float32 = new Float32Array(sampleCount);
          for (let i = 0; i < sampleCount; i += 1) {
            float32[i] = view.getInt16(i * 2, true) / 0x8000;
          }
          audioBuffer = ctx.createBuffer(1, float32.length, sampleRate);
          audioBuffer.getChannelData(0).set(float32);
        } else {
          audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
        }

        if (sessionNonceRef.current !== targetNonce || speakerMutedRef.current) {
          aiSpeakingRef.current = false;
          setAiSpeaking(false);
          return;
        }
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);
        activeOutputSourcesRef.current.add(source);
        source.onended = () => {
          activeOutputSourcesRef.current.delete(source);
          if (activeOutputSourcesRef.current.size === 0) {
            finalizePlayback();
          }
        };
        source.start(ctx.currentTime + 0.01);
        return;
      }
    } catch {
      // Fallback to HTML5 Audio element below
    }

    try {
      const audio = new Audio(dataUrl);
      httpAudioElRef.current = audio;
      audio.onended = finalizePlayback;
      audio.onerror = finalizePlayback;
      await audio.play();
    } catch {
      finalizePlayback();
    }
  };

  const schedulePcmAudioChunk = (base64Pcm: string, expectedNonce?: number) => {
    if (speakerMutedRef.current) return;
    if (typeof expectedNonce === 'number' && sessionNonceRef.current !== expectedNonce) return;
    const ctx = ensureOutputAudioContext();
    if (!ctx) return;

    const enqueueNow = () => {
      if (speakerMutedRef.current || !sessionActiveRef.current) return;
      if (typeof expectedNonce === 'number' && sessionNonceRef.current !== expectedNonce) return;
      try {
        const float32 = decode24kPcmBase64ToFloat32(base64Pcm);
        if (float32.length === 0) return;

        const buffer = ctx.createBuffer(1, float32.length, 24000);
        buffer.getChannelData(0).set(float32);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.025, nextPlaybackTimeRef.current);
        nextPlaybackTimeRef.current = startAt + buffer.duration;

        activeOutputSourcesRef.current.add(source);
        aiSpeakingRef.current = true;
        setAiSpeaking(true);

        const safetyReleaseMs = Math.max(1200, Math.round((startAt - now + buffer.duration) * 1000) + 700);
        const safetyTimer = window.setTimeout(() => {
          if (activeOutputSourcesRef.current.has(source)) {
            activeOutputSourcesRef.current.delete(source);
            if (activeOutputSourcesRef.current.size === 0 && !ttsStreamActiveRef.current) {
              lastAiSpeechEndAtRef.current = Date.now();
              aiSpeakingRef.current = false;
              setAiSpeaking(false);
            }
          }
        }, safetyReleaseMs);

        source.onended = () => {
          window.clearTimeout(safetyTimer);
          activeOutputSourcesRef.current.delete(source);
          if (activeOutputSourcesRef.current.size === 0 && !ttsStreamActiveRef.current) {
            lastAiSpeechEndAtRef.current = Date.now();
            aiSpeakingRef.current = false;
            setAiSpeaking(false);
            if (pendingMinimizeRef.current) {
              if (minimizeTimerRef.current) {
                window.clearTimeout(minimizeTimerRef.current);
              }
              minimizeTimerRef.current = window.setTimeout(() => {
                performMinimize();
              }, 220);
            }
          }
        };

        source.start(startAt);
      } catch {
        // Ignore malformed audio chunk
      }
    };

    if (ctx.state === 'running') {
      enqueueNow();
      return;
    }

    audioScheduleChainRef.current = audioScheduleChainRef.current.then(async () => {
      if (speakerMutedRef.current || !sessionActiveRef.current) return;
      if (typeof expectedNonce === 'number' && sessionNonceRef.current !== expectedNonce) return;
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => window.setTimeout(resolve, 100)),
        ]);
      }
      enqueueNow();
    });
  };

  // Call getUserMedia SYNCHRONOUSLY as the first step of a user tap with echo cancellation enabled
  const requestMicrophoneAccess = (): Promise<MediaStream> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return Promise.reject(new Error('MIC_UNSUPPORTED'));
    }
    return navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      })
      .catch((err: unknown) => {
        const name = (err as { name?: string })?.name;
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
          return navigator.mediaDevices.getUserMedia({ audio: true });
        }
        throw err;
      });
  };

  const handleMicFailureDiagnostics = async (err: unknown) => {
    if (micStallTimerRef.current) {
      window.clearTimeout(micStallTimerRef.current);
      micStallTimerRef.current = null;
    }
    setMicPromptStalled(false);

    const errObj = err as { name?: string; message?: string };
    const name = errObj?.name || '';
    const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;

    if (errObj?.message === 'MIC_UNSUPPORTED') {
      setMicStatus('unsupported');
      setMicDeniedInFrame(isEmbedded);
      return;
    }

    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      setMicStatus('no-device');
      setMicDeniedInFrame(false);
      return;
    }

    const docWithPolicy = document as unknown as {
      permissionsPolicy?: { allowsFeature?: (f: string) => boolean };
      featurePolicy?: { allowsFeature?: (f: string) => boolean };
    };
    const policyAllowsMic =
      docWithPolicy.permissionsPolicy?.allowsFeature?.('microphone') ??
      docWithPolicy.featurePolicy?.allowsFeature?.('microphone');

    let permState = '';
    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        permState = res.state;
      }
    } catch {
      // Ignore unsupported Permissions API query
    }

    setMicDeniedInFrame(isEmbedded);
    if (isEmbedded && (policyAllowsMic === false || permState !== 'granted')) {
      setMicStatus('denied-iframe');
    } else {
      setMicStatus('denied-browser');
    }
  };

  const attachMicStreamToSession = async (micStream: MediaStream, targetNonce: number) => {
    if (sessionNonceRef.current !== targetNonce) {
      micStream.getTracks().forEach((t) => t.stop());
      return;
    }

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      silentGainRef.current = null;
    }
    if (micStreamRef.current && micStreamRef.current !== micStream) {
      micStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
    }

    const inputCtx = ensureInputAudioContext();
    if (!inputCtx) {
      micStream.getTracks().forEach((t) => t.stop());
      setMicStatus('unsupported');
      return;
    }

    micStreamRef.current = micStream;
    if (inputCtx.state === 'suspended') {
      await inputCtx.resume().catch(() => {});
    }

    const audioTrack = micStream.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = true;
      audioTrack.onended = () => {
        if (!sessionActiveRef.current || intentionalCloseRef.current) return;
        // Track was ended by OS/hardware; re-acquire automatically if permission remains active
        void requestMicrophoneAccess()
          .then((freshStream) => attachMicStreamToSession(freshStream, sessionNonceRef.current))
          .catch((err) => {
            void handleMicFailureDiagnostics(err);
          });
      };
    }

    const source = inputCtx.createMediaStreamSource(micStream);
    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    micSourceRef.current = source;
    processorRef.current = processor;
    silentGainRef.current = silentGain;
    lastAudioProcAtRef.current = Date.now();
    pcmPreRollRef.current = [];
    pcmRecordedRef.current = [];
    pcmRecordedSamplesRef.current = 0;
    wsPcmBufferRef.current = [];
    wsPcmBufferSamplesRef.current = 0;
    wsPreRollRef.current = [];
    wsSpeechOpenRef.current = false;
    noiseFloorRef.current = 0.002;
    bargeInHitsRef.current = 0;
    const preRollMaxFrames = Math.max(3, Math.ceil((inputCtx.sampleRate * 0.28) / 2048));
    const wsSpeechChunkSamples = Math.max(800, Math.round(inputCtx.sampleRate * 0.05));
    const wsIdleChunkSamples = Math.max(1600, Math.round(inputCtx.sampleRate * 0.1));
    const maxHttpSamples = Math.max(Math.floor(inputCtx.sampleRate * 10), 16000 * 10);
    const minHttpSamples = Math.max(Math.floor(inputCtx.sampleRate * 0.28), 4480);

    processor.onaudioprocess = (e) => {
      if (sessionNonceRef.current !== targetNonce) return;
      lastAudioProcAtRef.current = Date.now();
      const samples = e.inputBuffer.getChannelData(0);

      if (micMutedRef.current) {
        pcmPreRollRef.current = [];
        pcmRecordedRef.current = [];
        pcmRecordedSamplesRef.current = 0;
        wsPcmBufferRef.current = [];
        wsPcmBufferSamplesRef.current = 0;
        wsPreRollRef.current = [];
        wsSpeechOpenRef.current = false;
        utterancePeakRmsRef.current = 0;
        speechActiveRef.current = false;
        bargeInHitsRef.current = 0;
        if (micPulseRingRef.current) {
          micPulseRingRef.current.style.transform = 'scale(1)';
          micPulseRingRef.current.style.opacity = '0.14';
        }
        if (minimizedPulseRingRef.current) {
          minimizedPulseRingRef.current.style.transform = 'scale(1)';
          minimizedPulseRingRef.current.style.opacity = '0.14';
        }
        return;
      }

      let sumSq = 0;
      for (let i = 0; i < samples.length; i += 4) {
        sumSq += samples[i] * samples[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, samples.length / 4));
      const scale = 1 + Math.min(0.42, rms * 3.0);
      const opacity = Math.min(0.82, 0.2 + rms * 2.5);
      if (micPulseRingRef.current) {
        micPulseRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        micPulseRingRef.current.style.opacity = opacity.toFixed(2);
      }
      if (minimizedPulseRingRef.current) {
        minimizedPulseRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        minimizedPulseRingRef.current.style.opacity = opacity.toFixed(2);
      }

      if (voiceTransportRef.current === 'http') {
        const now = Date.now();
        const frameCopy = new Float32Array(samples);
        const aiBusySpeaking =
          aiSpeakingRef.current ||
          ttsStreamActiveRef.current ||
          now - lastAiSpeechEndAtRef.current < 160;

        if (!speechActiveRef.current) {
          pcmPreRollRef.current.push(frameCopy);
          if (pcmPreRollRef.current.length > preRollMaxFrames) {
            pcmPreRollRef.current.shift();
          }
          if (!aiBusySpeaking && rms < 0.008) {
            noiseFloorRef.current = Math.min(
              0.006,
              Math.max(0.001, noiseFloorRef.current * 0.94 + rms * 0.06)
            );
          }
        }

        if (now < greetHoldUntilRef.current || httpProcessingRef.current) {
          return;
        }

        // Protect against speaker bleed during TTS/post-speech echo window, while allowing responsive barge-in
        if (aiBusySpeaking) {
          const bargeThreshold = Math.max(0.022, noiseFloorRef.current * 4.0);
          if (rms > bargeThreshold) {
            bargeInHitsRef.current += 1;
            if (bargeInHitsRef.current >= 2) {
              bargeInHitsRef.current = 0;
              stopQueuedPlayback();
              speechActiveRef.current = true;
              utterancePeakRmsRef.current = rms;
              speechStartAtRef.current = now;
              lastVoiceDetectedAtRef.current = now;
              pcmRecordedRef.current = pcmPreRollRef.current.splice(0);
              pcmRecordedSamplesRef.current = pcmRecordedRef.current.reduce(
                (acc, c) => acc + c.length,
                0
              );
              pcmRecordedRef.current.push(frameCopy);
              pcmRecordedSamplesRef.current += frameCopy.length;
            }
          } else {
            bargeInHitsRef.current = 0;
          }
          return;
        }
        bargeInHitsRef.current = 0;

        const speechStartThreshold = Math.max(
          0.0042,
          Math.min(0.012, noiseFloorRef.current * 1.9 + 0.0018)
        );

        if (!speechActiveRef.current) {
          if (rms > speechStartThreshold) {
            speechActiveRef.current = true;
            utterancePeakRmsRef.current = rms;
            speechStartAtRef.current = now;
            lastVoiceDetectedAtRef.current = now;
            pcmRecordedRef.current = pcmPreRollRef.current.splice(0);
            pcmRecordedSamplesRef.current = pcmRecordedRef.current.reduce(
              (acc, c) => acc + c.length,
              0
            );
            pcmRecordedRef.current.push(frameCopy);
            pcmRecordedSamplesRef.current += frameCopy.length;
          }
          return;
        }

        pcmRecordedRef.current.push(frameCopy);
        pcmRecordedSamplesRef.current += frameCopy.length;
        if (rms > utterancePeakRmsRef.current) {
          utterancePeakRmsRef.current = rms;
        }

        const speechContinueThreshold = Math.min(
          0.016,
          Math.max(
            0.0032,
            noiseFloorRef.current * 1.45 + 0.001,
            utterancePeakRmsRef.current * 0.2
          )
        );

        if (rms > speechContinueThreshold) {
          lastVoiceDetectedAtRef.current = now;
        }

        const silenceElapsed = now - lastVoiceDetectedAtRef.current;
        const speechElapsed = now - speechStartAtRef.current;

        if (silenceElapsed > 480 || speechElapsed > 10000 || pcmRecordedSamplesRef.current >= maxHttpSamples) {
          speechActiveRef.current = false;
          utterancePeakRmsRef.current = 0;
          const captured = pcmRecordedRef.current.splice(0);
          const sampleCount = pcmRecordedSamplesRef.current;
          pcmRecordedSamplesRef.current = 0;
          if (
            sampleCount >= minHttpSamples &&
            sessionNonceRef.current === targetNonce &&
            sessionActiveRef.current
          ) {
            const wavBase64 = encodeFloat32ChunksTo16kWavBase64(captured, inputCtx.sampleRate);
            void handleHttpVoiceTurn(wavBase64, 'audio/wav', targetNonce);
          }
        }
        return;
      }

      const activeWs = wsRef.current;
      if (activeWs && activeWs.readyState === WebSocket.OPEN) {
        const now = Date.now();
        const frameCopy = new Float32Array(samples);
        const aiBusySpeakingWs =
          aiSpeakingRef.current || now - lastAiSpeechEndAtRef.current < 220;
        let echoProtected = now < greetHoldUntilRef.current;

        if (!echoProtected && aiBusySpeakingWs) {
          const wsBargeThreshold = Math.max(0.036, noiseFloorRef.current * 5.0);
          if (rms > wsBargeThreshold) {
            bargeInHitsRef.current += 1;
            if (bargeInHitsRef.current < 2) {
              echoProtected = true;
            }
          } else {
            bargeInHitsRef.current = 0;
            echoProtected = true;
          }
        } else {
          bargeInHitsRef.current = 0;
        }

        // Adapt idle noise floor only on true background quiet so soft Bengali speech never raises the gate
        if (!aiBusySpeakingWs && !wsSpeechOpenRef.current && rms < 0.007) {
          noiseFloorRef.current = Math.min(
            0.0045,
            Math.max(0.0008, noiseFloorRef.current * 0.94 + rms * 0.06)
          );
        }

        const wsSpeechThreshold = Math.max(
          0.0042,
          Math.min(0.009, noiseFloorRef.current * 1.9 + 0.0016)
        );

        if (!echoProtected && rms > wsSpeechThreshold) {
          wsLastVoiceAtRef.current = now;
          if (!wsSpeechOpenRef.current) {
            wsSpeechOpenRef.current = true;
            // Flush pre-roll frames so leading consonants are never clipped
            const preRollFrames = wsPreRollRef.current.splice(0);
            for (const pf of preRollFrames) {
              wsPcmBufferRef.current.push(pf);
              wsPcmBufferSamplesRef.current += pf.length;
            }
          }
        }

        const inHangover = now - wsLastVoiceAtRef.current <= 420;
        const justClosedSpeech = wsSpeechOpenRef.current && (echoProtected || !inHangover);
        if (justClosedSpeech) {
          wsSpeechOpenRef.current = false;
        }

        if (!wsSpeechOpenRef.current) {
          wsPreRollRef.current.push(frameCopy);
          if (wsPreRollRef.current.length > preRollMaxFrames) {
            wsPreRollRef.current.shift();
          }
        }

        // Send ~50ms chunks during active speech and flush cleanly with silence tail on end-of-speech
        const liveFrame = wsSpeechOpenRef.current && !echoProtected ? frameCopy : null;
        wsPcmBufferRef.current.push(liveFrame || new Float32Array(samples.length));
        wsPcmBufferSamplesRef.current += samples.length;

        const targetChunkSamples = wsSpeechOpenRef.current ? wsSpeechChunkSamples : wsIdleChunkSamples;
        if (justClosedSpeech || wsPcmBufferSamplesRef.current >= targetChunkSamples) {
          const totalLen = wsPcmBufferSamplesRef.current;
          const chunks = wsPcmBufferRef.current.splice(0);
          wsPcmBufferSamplesRef.current = 0;

          if (!wsSpeechOpenRef.current && !chunks.some((c) => {
            for (let i = 0; i < c.length; i += 8) {
              if (c[i] !== 0) return true;
            }
            return false;
          })) {
            activeWs.send(
              JSON.stringify({
                type: 'audio',
                data: getSilent16kPcmBase64(totalLen, inputCtx.sampleRate),
              })
            );
          } else {
            const merged = new Float32Array(totalLen);
            let offset = 0;
            for (const c of chunks) {
              merged.set(c, offset);
              offset += c.length;
            }
            const base64Audio = downsampleFloat32To16kPcmBase64(merged, inputCtx.sampleRate);
            activeWs.send(JSON.stringify({ type: 'audio', data: base64Audio }));
          }
        }
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);
    if (micStallTimerRef.current) {
      window.clearTimeout(micStallTimerRef.current);
      micStallTimerRef.current = null;
    }
    setMicPromptStalled(false);
    setMicStatus('active');
    setMicDeniedInFrame(false);
  };

  // Watch browser microphone permission changes (mirrors geolocation permission upgrade watcher)
  useEffect(() => {
    if (!isOpen || typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let mounted = true;
    let permStatusObj: PermissionStatus | null = null;

    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((status) => {
        if (!mounted) return;
        permStatusObj = status;
        status.onchange = () => {
          if (!mounted) return;
          if (status.state === 'granted' && sessionActiveRef.current) {
            const targetNonce = sessionNonceRef.current;
            void requestMicrophoneAccess()
              .then((stream) => attachMicStreamToSession(stream, targetNonce))
              .catch(() => {});
          } else if (status.state === 'denied') {
            setMicStatus(window.self !== window.top ? 'denied-iframe' : 'denied-browser');
          }
        };
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (permStatusObj) {
        permStatusObj.onchange = null;
      }
    };
  }, [isOpen]);

  const dispatchHttpWebAction = (raw: Record<string, unknown>) => {
    const action = typeof raw.action === 'string' ? raw.action : '';
    if (!action || action.toLowerCase().includes('admin')) return;
    const rawTarget = typeof raw.target === 'string' ? raw.target : '';
    if (rawTarget.toLowerCase().includes('admin')) return;

    if (action === 'minimize_assistant') {
      pendingMinimizeRef.current = true;
      if (minimizeTimerRef.current) {
        window.clearTimeout(minimizeTimerRef.current);
      }
      minimizeTimerRef.current = window.setTimeout(() => {
        performMinimize();
      }, 2400);
      return;
    }

    if (action === 'open_product' && typeof raw.productId === 'string') {
      onWebActionRef.current?.({ action: 'open_product', productId: raw.productId });
    } else if (action === 'add_to_cart' && typeof raw.productId === 'string') {
      onWebActionRef.current?.({
        action: 'add_to_cart',
        productId: raw.productId,
        quantity: Math.max(1, Number(raw.quantity || 1)),
      });
    } else if (action === 'remove_from_cart' && typeof raw.productId === 'string') {
      onWebActionRef.current?.({ action: 'remove_from_cart', productId: raw.productId });
    } else if (action === 'update_cart_qty' && typeof raw.productId === 'string') {
      onWebActionRef.current?.({
        action: 'update_cart_qty',
        productId: raw.productId,
        quantity: Math.max(1, Number(raw.quantity || 1)),
      });
    } else if (action === 'clear_cart') {
      onWebActionRef.current?.({ action: 'clear_cart' });
    } else if (action === 'toggle_wishlist' && typeof raw.productId === 'string') {
      onWebActionRef.current?.({ action: 'toggle_wishlist', productId: raw.productId });
    } else if (action === 'prepare_order') {
      onWebActionRef.current?.({
        action: 'prepare_order',
        customerName: typeof raw.customerName === 'string' ? raw.customerName : undefined,
        phone: typeof raw.phone === 'string' ? raw.phone : undefined,
        district: typeof raw.district === 'string' ? raw.district : undefined,
        address: typeof raw.address === 'string' ? raw.address : undefined,
        courierPartner: typeof raw.courierPartner === 'string' ? raw.courierPartner : undefined,
        paymentMethod: typeof raw.paymentMethod === 'string' ? raw.paymentMethod : undefined,
        couponCode: typeof raw.couponCode === 'string' ? raw.couponCode : undefined,
        orderNotes: typeof raw.orderNotes === 'string' ? raw.orderNotes : undefined,
        confirmOrder: Boolean(raw.confirmOrder),
      });
    } else if (action === 'open_tracking') {
      onWebActionRef.current?.({
        action: 'open_tracking',
        orderId: typeof raw.orderId === 'string' ? raw.orderId : undefined,
      });
    } else if (action === 'apply_coupon') {
      onWebActionRef.current?.({
        action: 'apply_coupon',
        couponCode: typeof raw.couponCode === 'string' ? raw.couponCode : undefined,
      });
    } else if (action === 'scroll_page') {
      onWebActionRef.current?.({
        action: 'scroll_page',
        direction: typeof raw.direction === 'string' ? raw.direction : undefined,
        target: typeof raw.target === 'string' ? raw.target : undefined,
        amount: typeof raw.amount === 'string' ? raw.amount : undefined,
      });
    } else if (
      action === 'navigate_section' ||
      action === 'filter_category' ||
      action === 'sort_catalog' ||
      action === 'filter_availability' ||
      action === 'select_discovery_tab' ||
      action === 'set_product_tab' ||
      action === 'open_guide'
    ) {
      onWebActionRef.current?.({
        action,
        target: typeof raw.target === 'string' ? raw.target : undefined,
      });
    } else if (action === 'select_product_variant') {
      onWebActionRef.current?.({
        action: 'select_product_variant',
        variant:
          typeof raw.variant === 'string'
            ? raw.variant
            : typeof raw.target === 'string'
            ? raw.target
            : undefined,
      });
    } else if (action === 'set_product_qty') {
      onWebActionRef.current?.({
        action: 'set_product_qty',
        quantity: Number(raw.quantity || 1),
      });
    } else if (action === 'select_product_option') {
      onWebActionRef.current?.({
        action: 'select_product_option',
        variant: typeof raw.variant === 'string' ? raw.variant : undefined,
        quantity: typeof raw.quantity === 'number' ? raw.quantity : undefined,
        target: typeof raw.target === 'string' ? raw.target : undefined,
      });
    } else if (action === 'search_store') {
      onWebActionRef.current?.({
        action: 'search_store',
        searchQuery: typeof raw.searchQuery === 'string' ? raw.searchQuery : undefined,
      });
    } else if (
      action === 'open_cart' ||
      action === 'open_checkout' ||
      action === 'close_modal' ||
      action === 'open_wishlist' ||
      action === 'open_offers' ||
      action === 'spin_wheel' ||
      action === 'open_compare' ||
      action === 'open_auth' ||
      action === 'open_whatsapp'
    ) {
      onWebActionRef.current?.({ action });
    }
  };

  const handleHttpVoiceTurn = async (audioBase64: string, mimeType: string, targetNonce: number) => {
    if (httpProcessingRef.current || sessionNonceRef.current !== targetNonce || !sessionActiveRef.current) {
      return;
    }
    if (httpTurnAbortRef.current) {
      try {
        httpTurnAbortRef.current.abort();
      } catch {
        // Ignore
      }
    }
    const turnSeq = ++httpTurnSeqRef.current;
    const controller = new AbortController();
    httpTurnAbortRef.current = controller;
    const turnTimeoutId = window.setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // Ignore
      }
    }, 9_000);
    httpProcessingRef.current = true;
    setSearchingUi(true);

    try {
      const latestScreen = screenContextRef.current;
      const screenPayload = latestScreen?.restricted
        ? { ...latestScreen, restricted: true }
        : screenVisionEnabledRef.current
        ? captureVisibleScreenSummary(latestScreen)
        : latestScreen || null;

      let replyCommitted = false;
      let streamedTtsStarted = false;
      const commitReply = (reply: {
        emptyAudio?: boolean;
        userTranscript: string;
        replyBangla: string;
        spokenBangla: string;
        recommendedProductIds: string[];
        webActions?: Array<Record<string, unknown>>;
      }) => {
        if (
          replyCommitted ||
          sessionNonceRef.current !== targetNonce ||
          !sessionActiveRef.current ||
          httpTurnSeqRef.current !== turnSeq
        ) {
          return;
        }
        replyCommitted = true;
        httpProcessingRef.current = false;
        setSearchingUi(false);

        if (reply.emptyAudio) {
          return;
        }

        httpHistoryRef.current = [
          ...httpHistoryRef.current.slice(-4),
          { role: 'user', text: reply.userTranscript || '[voice]' },
          { role: 'model', text: reply.replyBangla },
        ];

        if (reply.recommendedProductIds.length > 0) {
          setShownProductIds(reply.recommendedProductIds.slice(0, 4));
        }

        if (Array.isArray(reply.webActions)) {
          for (const act of reply.webActions) {
            dispatchHttpWebAction(act);
          }
        }
      };

      const streamResult = await askVoiceTurnStreaming({
        audioBase64,
        mimeType,
        history: httpHistoryRef.current,
        products: productsRef.current,
        activeProductId: activeProductIdRef.current,
        cartSummary: cartSummaryRef.current,
        storeInfo: storeInfoRef.current,
        screenContext: screenPayload,
        skipTts: speakerMutedRef.current,
        signal: controller.signal,
        onReply: (reply) => {
          if (!reply.emptyAudio && !speakerMutedRef.current && (reply.spokenBangla || reply.replyBangla)) {
            ttsStreamActiveRef.current = true;
          }
          commitReply(reply);
          const preview = (reply.replyBangla || reply.spokenBangla || '').trim();
          if (!reply.emptyAudio && preview) {
            showFallbackReply(preview);
          }
        },
        onPcmChunk: (pcmB64) => {
          if (
            sessionNonceRef.current !== targetNonce ||
            !sessionActiveRef.current ||
            httpTurnSeqRef.current !== turnSeq ||
            speakerMutedRef.current
          ) {
            return;
          }
          streamedTtsStarted = true;
          schedulePcmAudioChunk(pcmB64, targetNonce);
        },
      });

      if (
        sessionNonceRef.current !== targetNonce ||
        !sessionActiveRef.current ||
        httpTurnSeqRef.current !== turnSeq
      ) {
        return;
      }

      const reply = streamResult.reply;
      commitReply(reply);
      ttsStreamActiveRef.current = false;

      if (reply.emptyAudio) {
        return;
      }

      const spokenText = (reply.spokenBangla || reply.replyBangla || '').trim();
      if (
        !speakerMutedRef.current &&
        spokenText &&
        (!streamedTtsStarted || !streamResult.receivedAudio || Boolean(streamResult.ttsFallbackStatus))
      ) {
        showFallbackReply(reply.replyBangla || spokenText);
        aiSpeakingRef.current = true;
        setAiSpeaking(true);
        try {
          await speakWithBrowserFallback(spokenText);
        } finally {
          if (httpTurnSeqRef.current === turnSeq) {
            lastAiSpeechEndAtRef.current = Date.now();
            aiSpeakingRef.current = false;
            setAiSpeaking(false);
          }
        }
      } else if (activeOutputSourcesRef.current.size === 0 && !httpAudioElRef.current) {
        lastAiSpeechEndAtRef.current = Date.now();
        aiSpeakingRef.current = false;
        setAiSpeaking(false);
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        if (sessionNonceRef.current === targetNonce && httpTurnSeqRef.current === turnSeq) {
          showFallbackReply('নেটওয়ার্ক একটু স্লো ছিল ভাই, আবার বলুন।');
        }
        return;
      }
      if (sessionNonceRef.current !== targetNonce || !sessionActiveRef.current) return;
      const errMsg = err instanceof Error ? err.message : '';
      if (errMsg.includes('GEMINI_API_KEY')) {
        setConnErrorHint('API key missing');
        setConnState('error');
      } else {
        showFallbackReply(errMsg || 'একটু পর আবার বলুন ভাই, সংযোগে সাময়িক সমস্যা হয়েছে।');
      }
    } finally {
      window.clearTimeout(turnTimeoutId);
      if (httpTurnAbortRef.current === controller) {
        httpTurnAbortRef.current = null;
      }
      if (sessionNonceRef.current === targetNonce && httpTurnSeqRef.current === turnSeq) {
        setSearchingUi(false);
        httpProcessingRef.current = false;
        ttsStreamActiveRef.current = false;
      }
    }
  };

  const activateHttpVoiceFallback = async (
    targetNonce: number,
    skipGreet: boolean,
    skipHealthCheck = false
  ) => {
    if (sessionNonceRef.current !== targetNonce || !sessionActiveRef.current) return;

    try {
      if (!skipHealthCheck) {
        const healthRes = await fetch('/api/health', { cache: 'no-store' });
        const contentType = healthRes.headers.get('content-type') || '';
        if (!healthRes.ok || !contentType.includes('application/json')) {
          setConnErrorHint('Voice server offline');
          setConnState('error');
          return;
        }
        const healthData = (await healthRes.json().catch(() => null)) as {
          ok?: boolean;
          mode?: string;
        } | null;
        if (!healthData?.ok) {
          setConnErrorHint('Voice server offline');
          setConnState('error');
          return;
        }
        if (healthData.mode === 'serverless') {
          setServerlessTransportCached(true);
        }
      }

      if (sessionNonceRef.current !== targetNonce || !sessionActiveRef.current) return;
      voiceTransportRef.current = 'http';
      setConnErrorHint('');
      setConnState('live');

      if (!skipGreet && !greetSentRef.current && !speakerMutedRef.current) {
        greetSentRef.current = true;
        greetHoldUntilRef.current = Date.now() + 200;
        const greetSeq = ++httpTurnSeqRef.current;
        const cachedGreeting = getCachedGreetingAudioUrl();
        if (cachedGreeting) {
          try {
            await playHttpDataAudioUrl(cachedGreeting, targetNonce);
          } catch {
            showFallbackReply(STATIC_GREETING_TEXT);
          }
        } else {
          // Greet immediately with caption without blocking mic input if browser has no Bengali voice
          showFallbackReply(STATIC_GREETING_TEXT);
          if (sessionNonceRef.current === targetNonce && httpTurnSeqRef.current === greetSeq) {
            void speakWithBrowserFallback(STATIC_GREETING_TEXT);
          }
        }
      }
    } catch {
      if (sessionNonceRef.current !== targetNonce) return;
      setConnErrorHint('Voice server offline');
      setConnState('error');
    }
  };

  const startLiveVoiceSession = (
    preRequestedMicPromise?: Promise<MediaStream>,
    options?: { skipGreet?: boolean }
  ) => {
    const canKeepExistingMic = hasLiveMicStream() && Boolean(processorRef.current);
    cleanupVoiceSession({ preserveMic: canKeepExistingMic });
    intentionalCloseRef.current = false;
    sessionActiveRef.current = true;
    voiceTransportRef.current = 'ws';
    greetSentRef.current = Boolean(options?.skipGreet);
    const myNonce = sessionNonceRef.current;
    setMicDeniedInFrame(false);
    setSearchingUi(false);
    setMicMuted(false);
    micMutedRef.current = false;
    setConnErrorHint('');
    setConnState('connecting');

    if (canKeepExistingMic) {
      setMicPromptStalled(false);
      setMicStatus('active');
      ensureInputAudioContext();
      ensureOutputAudioContext();
    } else {
      setMicPromptStalled(false);
      setMicStatus('requesting');

      micStallTimerRef.current = window.setTimeout(() => {
        if (sessionNonceRef.current === myNonce) {
          setMicPromptStalled(true);
          if (typeof window !== 'undefined' && window.self !== window.top) {
            setMicDeniedInFrame(true);
          }
        }
      }, 1800);

      // Request mic FIRST; unlock both AudioContexts cleanly when pre-requested from user tap
      const micPromise = preRequestedMicPromise || requestMicrophoneAccess();
      void micPromise
        .then((micStream) => {
          ensureOutputAudioContext();
          return attachMicStreamToSession(micStream, myNonce);
        })
        .catch((err) => {
          if (sessionNonceRef.current !== myNonce) return;
          ensureOutputAudioContext();
          void handleMicFailureDiagnostics(err);
        });
    }

    // Fast path: if already known to be serverless (Vercel/Google), skip WebSocket entirely with 0ms wait
    if (isServerlessTransportCached()) {
      void activateHttpVoiceFallback(myNonce, Boolean(options?.skipGreet), true);
      return;
    }

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${wsProtocol}//${window.location.host}/api/live-voice`);
    wsRef.current = ws;

    let sessionReady = false;
    let handedOffToHttp = false;

    const handoffToHttp = (skipHealth = false) => {
      if (sessionNonceRef.current !== myNonce || sessionReady || handedOffToHttp) return;
      handedOffToHttp = true;
      window.clearTimeout(firstConnectTimer);
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch {
        // Ignore
      }
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      void activateHttpVoiceFallback(myNonce, Boolean(options?.skipGreet), skipHealth);
    };

    // Race /api/health in parallel with WS so Vercel serverless fails over in ~100ms instead of waiting for WS timeout
    void fetch('/api/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok || sessionNonceRef.current !== myNonce || sessionReady || handedOffToHttp) return;
        const data = (await res.json().catch(() => null)) as { ok?: boolean; mode?: string } | null;
        if (data?.ok && data.mode === 'serverless') {
          setServerlessTransportCached(true);
          handoffToHttp(true);
        }
      })
      .catch(() => {});

    const firstConnectTimer = window.setTimeout(() => {
      handoffToHttp(false);
    }, 5000);

    ws.onopen = () => {
      if (sessionNonceRef.current !== myNonce || handedOffToHttp) {
        ws.close();
        return;
      }
      const initialProducts = productsRef.current;
      const initialCart = cartSummaryRef.current;
      const initialScreen = screenContextRef.current;
      lastSentCatalogDigestRef.current = `${activeProductIdRef.current || ''}|${
        storeInfoRef.current?.appliedCoupon || ''
      }|${initialProducts.length}|${initialProducts
        .map((p) => `${p.id}:${p.price}:${p.stock}`)
        .join(',')}`;
      lastSentCartDigestRef.current = initialCart
        ? `${initialCart.itemCount}:${initialCart.subtotal}:${initialCart.userSignedIn}:${initialCart.items
            .map((i) => `${i.name}x${i.quantity}`)
            .join(',')}`
        : '';
      lastSentScreenStructKeyRef.current = initialScreen
        ? [
            initialScreen.restricted ? '1' : '0',
            initialScreen.activePage,
            initialScreen.activeCategory,
            initialScreen.searchQuery,
            initialScreen.sortBy,
            initialScreen.availabilityFilter,
            initialScreen.discoveryTab,
            initialScreen.openModal,
            initialScreen.selectedProduct?.id || '',
            initialScreen.activeGuideTitle || '',
            initialScreen.appliedCoupon || '',
            initialScreen.cartCount,
          ].join('|')
        : '';
      ws.send(
        JSON.stringify({
          type: 'init',
          catalog: buildLiveCatalogPayload(initialProducts),
          activeProductId: activeProductIdRef.current || '',
          cartSummary: initialCart,
          storeInfo: storeInfoRef.current,
          screenContext: initialScreen,
        })
      );
    };

    ws.onmessage = (event) => {
      if (sessionNonceRef.current !== myNonce || handedOffToHttp) return;
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          data?: string;
          message?: string;
          productIds?: string[];
          action?: string;
          productId?: string;
          productName?: string;
          quantity?: number;
          variant?: string;
          target?: string;
          direction?: string;
          amount?: string;
          searchQuery?: string;
          couponCode?: string;
          orderId?: string;
          customerName?: string;
          phone?: string;
          district?: string;
          address?: string;
          courierPartner?: string;
          paymentMethod?: string;
          orderNotes?: string;
          confirmOrder?: boolean;
        };

        if (msg.type === 'ready') {
          window.clearTimeout(firstConnectTimer);
          sessionReady = true;
          voiceTransportRef.current = 'ws';
          reconnectAttemptsRef.current = 0;
          setConnErrorHint('');
          setConnState('live');
          if (!greetSentRef.current && ws.readyState === WebSocket.OPEN) {
            greetSentRef.current = true;
            greetHoldUntilRef.current = Date.now() + 200;
            ws.send(JSON.stringify({ type: 'greet' }));
          }
        } else if (msg.type === 'audio' && typeof msg.data === 'string') {
          setSearchingUi(false);
          schedulePcmAudioChunk(msg.data, myNonce);
        } else if (msg.type === 'interrupted') {
          stopQueuedPlayback();
        } else if (msg.type === 'turn_complete') {
          setSearchingUi(false);
          if (pendingMinimizeRef.current && activeOutputSourcesRef.current.size === 0) {
            if (minimizeTimerRef.current) {
              window.clearTimeout(minimizeTimerRef.current);
            }
            minimizeTimerRef.current = window.setTimeout(() => {
              performMinimize();
            }, 220);
          }
        } else if (msg.type === 'products' && Array.isArray(msg.productIds)) {
          setSearchingUi(false);
          const incomingIds = msg.productIds.filter((id) => typeof id === 'string');
          if (incomingIds.length > 0) {
            setShownProductIds(incomingIds.slice(0, 4));
          }
        } else if (msg.type === 'web_action' && typeof msg.action === 'string') {
          if (msg.action.toLowerCase().includes('admin') || (msg.target || '').toLowerCase().includes('admin')) {
            return;
          }
          if (msg.action === 'open_product' && msg.productId) {
            onWebActionRef.current?.({
              action: 'open_product',
              productId: msg.productId,
              productName: msg.productName,
            });
          } else if (msg.action === 'add_to_cart' && msg.productId) {
            onWebActionRef.current?.({
              action: 'add_to_cart',
              productId: msg.productId,
              quantity: Math.max(1, Number(msg.quantity || 1)),
              productName: msg.productName,
            });
          } else if (msg.action === 'remove_from_cart' && msg.productId) {
            onWebActionRef.current?.({
              action: 'remove_from_cart',
              productId: msg.productId,
              productName: msg.productName,
            });
          } else if (msg.action === 'update_cart_qty' && msg.productId) {
            onWebActionRef.current?.({
              action: 'update_cart_qty',
              productId: msg.productId,
              quantity: Math.max(1, Number(msg.quantity || 1)),
              productName: msg.productName,
            });
          } else if (msg.action === 'clear_cart') {
            onWebActionRef.current?.({ action: 'clear_cart' });
          } else if (msg.action === 'toggle_wishlist' && msg.productId) {
            onWebActionRef.current?.({
              action: 'toggle_wishlist',
              productId: msg.productId,
              productName: msg.productName,
            });
          } else if (msg.action === 'prepare_order') {
            onWebActionRef.current?.({
              action: 'prepare_order',
              customerName: msg.customerName,
              phone: msg.phone,
              district: msg.district,
              address: msg.address,
              courierPartner: msg.courierPartner,
              paymentMethod: msg.paymentMethod,
              couponCode: msg.couponCode,
              orderNotes: msg.orderNotes,
              confirmOrder: Boolean(msg.confirmOrder),
            });
          } else if (msg.action === 'open_tracking') {
            onWebActionRef.current?.({
              action: 'open_tracking',
              orderId: msg.orderId,
            });
          } else if (msg.action === 'apply_coupon') {
            onWebActionRef.current?.({
              action: 'apply_coupon',
              couponCode: msg.couponCode,
            });
          } else if (msg.action === 'scroll_page') {
            onWebActionRef.current?.({
              action: 'scroll_page',
              direction: msg.direction,
              target: msg.target,
              amount: msg.amount,
            });
          } else if (
            msg.action === 'open_cart' ||
            msg.action === 'open_checkout' ||
            msg.action === 'close_modal' ||
            msg.action === 'open_wishlist' ||
            msg.action === 'open_offers' ||
            msg.action === 'spin_wheel' ||
            msg.action === 'open_compare' ||
            msg.action === 'open_auth' ||
            msg.action === 'open_whatsapp'
          ) {
            onWebActionRef.current?.({ action: msg.action });
          } else if (
            msg.action === 'navigate_section' ||
            msg.action === 'filter_category' ||
            msg.action === 'sort_catalog' ||
            msg.action === 'filter_availability' ||
            msg.action === 'select_discovery_tab' ||
            msg.action === 'open_guide'
          ) {
            onWebActionRef.current?.({ action: msg.action, target: msg.target });
          } else if (msg.action === 'select_product_option') {
            onWebActionRef.current?.({
              action: 'select_product_option',
              variant: msg.variant,
              quantity: msg.quantity,
              target: msg.target,
            });
          } else if (msg.action === 'search_store') {
            onWebActionRef.current?.({ action: 'search_store', searchQuery: msg.searchQuery });
          } else if (msg.action === 'minimize_assistant') {
            pendingMinimizeRef.current = true;
            if (minimizeTimerRef.current) {
              window.clearTimeout(minimizeTimerRef.current);
            }
            minimizeTimerRef.current = window.setTimeout(() => {
              performMinimize();
            }, 2600);
          }
        } else if (msg.type === 'error') {
          window.clearTimeout(firstConnectTimer);
          const serverErr = typeof msg.message === 'string' ? msg.message : '';
          setConnErrorHint(serverErr.includes('GEMINI_API_KEY') ? 'API key missing' : 'Retry AI');
          setConnState('error');
        } else if (msg.type === 'closed') {
          if (sessionNonceRef.current !== myNonce) return;
          if (sessionActiveRef.current && !intentionalCloseRef.current && ws.readyState === WebSocket.OPEN) {
            // Live Gemini turn/session expired silently; re-attach live session without interrupting mic
            setConnState('connecting');
            if (reconnectTimerRef.current) {
              window.clearTimeout(reconnectTimerRef.current);
            }
            reconnectTimerRef.current = window.setTimeout(() => {
              if (sessionNonceRef.current === myNonce && ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'reconnect',
                    catalog: buildLiveCatalogPayload(productsRef.current),
                    activeProductId: activeProductIdRef.current || '',
                    cartSummary: cartSummaryRef.current,
                    storeInfo: storeInfoRef.current,
                    screenContext: screenContextRef.current,
                  })
                );
              }
            }, 350);
          } else {
            setConnState((prev) => (prev === 'live' ? 'idle' : prev));
          }
        }
      } catch {
        // Ignore malformed server frame
      }
    };

    ws.onerror = () => {
      if (sessionNonceRef.current !== myNonce || handedOffToHttp) return;
      if (!sessionReady) {
        window.clearTimeout(firstConnectTimer);
        handedOffToHttp = true;
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          ws.close();
        } catch {
          // Ignore
        }
        if (wsRef.current === ws) wsRef.current = null;
        void activateHttpVoiceFallback(myNonce, Boolean(options?.skipGreet));
        return;
      }
      setConnState('error');
    };

    ws.onclose = () => {
      window.clearTimeout(firstConnectTimer);
      if (sessionNonceRef.current !== myNonce || handedOffToHttp) return;
      if (!sessionReady && sessionActiveRef.current && !intentionalCloseRef.current) {
        handedOffToHttp = true;
        if (wsRef.current === ws) wsRef.current = null;
        void activateHttpVoiceFallback(myNonce, Boolean(options?.skipGreet));
        return;
      }
      if (sessionActiveRef.current && !intentionalCloseRef.current && reconnectAttemptsRef.current < 3) {
        reconnectAttemptsRef.current += 1;
        setConnState('connecting');
        const delayMs = 600 * reconnectAttemptsRef.current;
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          if (sessionNonceRef.current === myNonce && sessionActiveRef.current && !intentionalCloseRef.current) {
            startLiveVoiceSession(undefined, { skipGreet: sessionReady });
          }
        }, delayMs);
        return;
      }
      if (!sessionReady || sessionActiveRef.current) {
        setConnState('error');
      }
    };
  };

  // Cleanup when closed; auto-start if opened externally
  useEffect(() => {
    if (!isOpen) {
      setIsMinimized(false);
      cleanupVoiceSession({ preserveMic: false });
      setShownProductIds([]);
      return;
    }
    if (!sessionActiveRef.current) {
      startLiveVoiceSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Keep input/output AudioContexts awake across mobile/PWA background switches & UI taps
  useEffect(() => {
    if (!isOpen) return;
    const resumeAudioIfNeeded = () => {
      if (!sessionActiveRef.current) return;
      if (inputAudioCtxRef.current && inputAudioCtxRef.current.state === 'suspended') {
        inputAudioCtxRef.current.resume().catch(() => {});
      }
      if (outputAudioCtxRef.current && outputAudioCtxRef.current.state === 'suspended') {
        unlockAudioContext(outputAudioCtxRef.current);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        resumeAudioIfNeeded();
      }
    };

    const watchdogId = window.setInterval(() => {
      if (!sessionActiveRef.current || micMutedRef.current) return;
      resumeAudioIfNeeded();
      // If processor hasn't fired for >3.5s while stream claims active, re-resume & check track
      if (
        micStreamRef.current &&
        lastAudioProcAtRef.current > 0 &&
        Date.now() - lastAudioProcAtRef.current > 3500
      ) {
        const liveTrack = micStreamRef.current
          .getAudioTracks()
          .find((t) => t.readyState === 'live');
        if (!liveTrack) {
          void requestMicrophoneAccess()
            .then((freshStream) => attachMicStreamToSession(freshStream, sessionNonceRef.current))
            .catch((err) => {
              void handleMicFailureDiagnostics(err);
            });
        }
      }
    }, 2000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pointerdown', resumeAudioIfNeeded, { passive: true });
    return () => {
      window.clearInterval(watchdogId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointerdown', resumeAudioIfNeeded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    const timers = addTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => window.clearTimeout(t));
      cleanupVoiceSession();
      if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
        inputAudioCtxRef.current.close().catch(() => {});
        inputAudioCtxRef.current = null;
      }
      if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== 'closed') {
        outputAudioCtxRef.current.close().catch(() => {});
        outputAudioCtxRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const matchedProducts = useMemo(
    () =>
      shownProductIds
        .map((id) => productById.get(id))
        .filter((p): p is Product => Boolean(p)),
    [shownProductIds, productById]
  );

  useEffect(() => {
    if (!isOpen || isMinimized || hasOverlayOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        performMinimize();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isMinimized, hasOverlayOpen]);

  const handleLauncherPress = () => {
    if (!isOpen) {
      // Call getUserMedia FIRST, then unlock input & output AudioContexts synchronously inside the tap gesture
      const micPromise = requestMicrophoneAccess();
      ensureInputAudioContext();
      ensureOutputAudioContext();
      setIsMinimized(false);
      sessionActiveRef.current = true;
      onToggle();
      startLiveVoiceSession(micPromise);
    } else if (isMinimized) {
      // Restore HUD without interrupting active voice session
      playTapSound();
      ensureInputAudioContext();
      ensureOutputAudioContext();
      setIsMinimized(false);
    } else {
      playTapSound();
      performMinimize();
    }
  };

  const handleAllowMicClick = () => {
    setMicMuted(false);
    micMutedRef.current = false;
    reconnectAttemptsRef.current = 0;
    ensureInputAudioContext();
    ensureOutputAudioContext();

    const ws = wsRef.current;
    const isTransportConnected =
      connState === 'live' && ((ws && ws.readyState === WebSocket.OPEN) || voiceTransportRef.current === 'http');

    if (hasLiveMicStream() && processorRef.current) {
      setMicStatus('active');
      if (isTransportConnected) {
        return;
      }
      startLiveVoiceSession(undefined, { skipGreet: greetSentRef.current });
      return;
    }

    // Request mic FIRST synchronously inside user tap
    const micPromise = requestMicrophoneAccess();
    if (isTransportConnected) {
      const targetNonce = sessionNonceRef.current;
      setMicPromptStalled(false);
      setMicStatus('requesting');
      micStallTimerRef.current = window.setTimeout(() => {
        if (sessionNonceRef.current === targetNonce) {
          setMicPromptStalled(true);
          if (typeof window !== 'undefined' && window.self !== window.top) {
            setMicDeniedInFrame(true);
          }
        }
      }, 1800);
      void micPromise
        .then((stream) => attachMicStreamToSession(stream, targetNonce))
        .catch((err) => {
          if (sessionNonceRef.current !== targetNonce) return;
          void handleMicFailureDiagnostics(err);
        });
      return;
    }
    startLiveVoiceSession(micPromise);
  };

  const handleQuickAdd = (product: Product) => {
    if (product.stock <= 0) return;
    playTapSound();
    onAddToCart(product, 1, product.variants?.[0]);
    setAddedIds((prev) => ({ ...prev, [product.id]: true }));
    if (addTimersRef.current[product.id]) {
      window.clearTimeout(addTimersRef.current[product.id]);
    }
    addTimersRef.current[product.id] = window.setTimeout(() => {
      setAddedIds((prev) => ({ ...prev, [product.id]: false }));
      delete addTimersRef.current[product.id];
    }, 1400);
  };

  const renderAvatar = (sizeCls: string) => {
    if (avatarFailed) {
      return (
        <div
          className={`${sizeCls} rounded-full bg-gradient-to-br from-[#087BFF] to-[#7C3AED] flex items-center justify-center text-white shrink-0`}
        >
          <Bot className="w-5 h-5" />
        </div>
      );
    }
    return (
      <img
        src={ANIME_BOT_AVATAR_SRC}
        alt="রোবটেরা ভাই"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setAvatarFailed(true)}
        className={`${sizeCls} rounded-full object-cover object-top shrink-0`}
      />
    );
  };

  const isMicUnavailable =
    micStatus === 'denied-iframe' ||
    micStatus === 'denied-browser' ||
    micStatus === 'no-device' ||
    micStatus === 'unsupported';
  const showAllowMicButton = isMicUnavailable || (micStatus === 'requesting' && micPromptStalled);

  return (
    <div
      ref={rootRef}
      className={`fixed bottom-[calc(4.4rem+env(safe-area-inset-bottom))] md:bottom-[86px] right-3 md:right-6 ${
        hasOverlayOpen ? 'z-[65]' : 'z-40'
      } flex flex-col items-end gap-2 font-sans pointer-events-none`}
    >
      {/* Compact Voice-Only HUD when Open and NOT Minimized (keeps running in background when minimized) */}
      {isOpen && !isMinimized && (
        <div
          role="dialog"
          aria-label="ভয়েস অ্যাসিস্ট্যান্ট"
          className="pointer-events-auto animate-pop-in w-[min(calc(100vw-1.5rem),19rem)] md:w-[21.5rem] flex flex-col gap-2"
        >
          {/* Compact Visual Product Strip (only if voice returned matching items) */}
          {matchedProducts.length > 0 && !hasOverlayOpen && (
            <div className="rounded-2xl bg-[#071A3D]/95 backdrop-blur-xl border border-[#38BDF8]/30 p-2 shadow-[0_14px_34px_-10px_rgba(4,15,36,0.75)]">
              <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-[#38BDF8]" />
                <button
                  type="button"
                  onClick={() => setShownProductIds([])}
                  aria-label="Close product strip"
                  className="p-0.5 rounded text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                {matchedProducts.map((product) => {
                  const outOfStock = product.stock <= 0;
                  const justAdded = Boolean(addedIds[product.id]);
                  return (
                    <div
                      key={product.id}
                      className="w-[126px] shrink-0 rounded-xl bg-white p-1.5 text-[#071A3D] flex flex-col gap-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          onSelectProduct(product);
                        }}
                        aria-label={product.name}
                        className="w-full h-14 rounded-lg bg-[#F3F7FC] p-1 overflow-hidden"
                      >
                        <MiniProductThumb product={product} />
                      </button>
                      <p className="text-[11px] font-bold leading-tight line-clamp-1">
                        {product.name}
                      </p>
                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-bold text-[#087BFF] tabular-nums block">
                            ৳{product.price.toLocaleString('en-IN')}
                          </span>
                          {outOfStock && (
                            <span className="block text-[9px] font-bold text-red-600 uppercase leading-none">
                              Out of Stock
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              playTapSound();
                              onSelectProduct(product);
                            }}
                            aria-label="View product"
                            className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 text-[#071A3D] flex items-center justify-center"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={() => handleQuickAdd(product)}
                            aria-label="Add to cart"
                            className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                              outOfStock
                                ? 'bg-slate-100 text-slate-300 cursor-not-allowed'
                                : justAdded
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#087BFF] hover:bg-[#0669DB] text-white'
                            }`}
                          >
                            {justAdded ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <ShoppingCart className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact fallback reply caption shown ONLY when audio playback unavailable or errored */}
          {fallbackReplyText && (
            <div className="rounded-xl bg-[#071A3D]/95 backdrop-blur-xl border border-[#38BDF8]/35 px-3 py-2 text-white shadow-[0_12px_28px_-10px_rgba(4,15,36,0.72)] flex items-start justify-between gap-2">
              <p className="text-[12px] leading-snug text-slate-100 font-medium">
                {fallbackReplyText}
              </p>
              <button
                type="button"
                onClick={() => showFallbackReply('')}
                aria-label="Close message"
                className="p-0.5 rounded text-slate-400 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Compact Floating Voice Orb + Equalizer Capsule */}
          <div
            onPointerDown={() => {
              ensureInputAudioContext();
              ensureOutputAudioContext();
            }}
            className="rounded-2xl bg-[#071A3D]/95 backdrop-blur-xl text-white border border-[#38BDF8]/40 px-3 py-2.5 shadow-[0_18px_42px_-10px_rgba(4,15,36,0.78)] flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2.5">
              {/* Avatar + Reactive Voice Ring */}
              <div className="relative shrink-0">
                <span
                  ref={micPulseRingRef}
                  className={`pointer-events-none absolute -inset-1 rounded-full border-2 transition-transform duration-75 ${
                    aiSpeaking ? 'border-emerald-400' : 'border-[#38BDF8]'
                  }`}
                  style={{ opacity: aiSpeaking ? 0.55 : 0.2 }}
                />
                <div
                  className={`relative p-[2px] rounded-full ${
                    aiSpeaking
                      ? 'bg-gradient-to-br from-[#34D399] to-[#38BDF8]'
                      : 'bg-gradient-to-br from-[#38BDF8] to-[#7C3AED]'
                  }`}
                >
                  {renderAvatar('w-10 h-10 bg-[#071A3D]')}
                </div>
              </div>

              {/* Pure Animated Voice Wave Equalizer */}
              <div className="flex-1 min-w-0 flex items-center justify-center gap-1 h-8 px-1">
                {VOICE_BAR_DELAYS.map((delay, idx) => {
                  const activeAnim =
                    connState === 'connecting' ||
                    aiSpeaking ||
                    searchingUi ||
                    (connState === 'live' && micStatus === 'active' && !micMuted);
                  const barHeight =
                    aiSpeaking
                      ? idx === 2
                        ? 'h-7'
                        : idx % 2 === 1
                        ? 'h-5'
                        : 'h-3.5'
                      : connState === 'live' && micStatus === 'active' && !micMuted
                      ? idx === 2
                        ? 'h-5'
                        : 'h-3.5'
                      : 'h-2';
                  return (
                    <span
                      key={delay}
                      style={{ animationDelay: delay }}
                      className={`w-1.5 rounded-full transition-all duration-150 ${barHeight} ${
                        aiSpeaking
                          ? 'bg-emerald-400 animate-pulse'
                          : activeAnim
                          ? 'bg-[#38BDF8] animate-pulse'
                          : 'bg-slate-600'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Compact Icon Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                {aiSpeaking && (
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      stopQueuedPlayback();
                    }}
                    aria-label="Stop speaking"
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    ensureInputAudioContext();
                    ensureOutputAudioContext();
                    if (micStatus !== 'active' || !hasLiveMicStream()) {
                      handleAllowMicClick();
                      return;
                    }
                    if (connState === 'error' || connState === 'idle') {
                      handleAllowMicClick();
                      return;
                    }
                    if (connState === 'connecting') {
                      setMicMuted(false);
                      micMutedRef.current = false;
                      return;
                    }
                    setMicMuted((prev) => {
                      const next = !prev;
                      micMutedRef.current = next;
                      return next;
                    });
                  }}
                  aria-label={
                    micStatus !== 'active'
                      ? 'Allow microphone'
                      : micMuted
                      ? 'Unmute microphone'
                      : 'Mute microphone'
                  }
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                    connState === 'error' || isMicUnavailable
                      ? 'bg-amber-500 hover:bg-amber-400 text-[#071A3D]'
                      : micMuted
                      ? 'bg-slate-700 text-slate-300'
                      : 'bg-[#087BFF] hover:bg-[#1E8BFF] text-white shadow-[0_4px_14px_-2px_rgba(8,123,255,0.65)]'
                  }`}
                >
                  {micMuted || isMicUnavailable ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setScreenVisionEnabled((prev) => !prev);
                  }}
                  aria-label={
                    screenVisionEnabled ? 'Disable screen vision' : 'Enable screen vision'
                  }
                  title={
                    screenContext?.restricted
                      ? 'Admin screen hidden'
                      : screenVisionEnabled
                      ? 'Screen Vision On'
                      : 'Screen Vision Off'
                  }
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                    screenContext?.restricted
                      ? 'bg-red-500/20 text-red-300'
                      : screenVisionEnabled
                      ? 'bg-[#38BDF8]/20 text-[#38BDF8] hover:bg-[#38BDF8]/30'
                      : 'bg-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {screenVisionEnabled && !screenContext?.restricted ? (
                    <Monitor className="w-4 h-4" />
                  ) : (
                    <MonitorOff className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    if (!speakerMuted) {
                      stopQueuedPlayback();
                    } else {
                      ensureOutputAudioContext();
                    }
                    setSpeakerMuted((prev) => !prev);
                  }}
                  aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                    !speakerMuted
                      ? 'bg-white/15 text-[#7DD3FC] hover:bg-white/25'
                      : 'bg-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {speakerMuted ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    performMinimize();
                  }}
                  aria-label="Minimize voice assistant"
                  title="Minimize"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-[#38BDF8]/30 text-slate-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setIsMinimized(false);
                    cleanupVoiceSession();
                    onClose();
                  }}
                  aria-label="Close voice assistant"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-red-500/80 text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Compact 1-tap Allow Mic / Retry / Open Tab / Checkout Action Strip */}
            {(showAllowMicButton || connState === 'error' || (cartSummary && cartSummary.itemCount > 0)) && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-white/10">
                <div className="flex items-center gap-1.5">
                  {showAllowMicButton && (
                    <button
                      type="button"
                      onClick={handleAllowMicClick}
                      className="h-7 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#071A3D] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Mic className="w-3 h-3" />
                      <span>Allow Mic</span>
                    </button>
                  )}
                  {connState === 'error' && (
                    <button
                      type="button"
                      onClick={handleAllowMicClick}
                      className="h-7 px-2.5 rounded-lg bg-[#087BFF] hover:bg-[#1E8BFF] text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{connErrorHint || 'Retry AI'}</span>
                    </button>
                  )}
                  {showAllowMicButton && micDeniedInFrame && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-7 px-2.5 rounded-lg bg-[#087BFF] hover:bg-[#1E8BFF] text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>New Tab</span>
                    </a>
                  )}
                </div>

                {cartSummary && cartSummary.itemCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      onWebActionRef.current?.({ action: 'open_checkout' });
                    }}
                    className="ml-auto h-7 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ShoppingCart className="w-3 h-3 shrink-0" />
                    <span className="font-mono tabular-nums">
                      {cartSummary.itemCount} • ৳{cartSummary.subtotal.toLocaleString('en-IN')}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Launcher + Short Idle Bubble (docked active voice orb when minimized) */}
      <div className="relative flex items-center justify-end pointer-events-auto">
        {isOpen && isMinimized && fallbackReplyText && (
          <div className="animate-pop-in absolute bottom-full right-0 mb-2 md:mb-3 w-[min(calc(100vw-2rem),18rem)] rounded-xl bg-[#071A3D]/95 backdrop-blur-xl border border-[#38BDF8]/40 px-3 py-2 text-white shadow-[0_12px_28px_-10px_rgba(4,15,36,0.72)] flex items-start justify-between gap-2">
            <p className="text-[12px] leading-snug text-slate-100 font-medium">
              {fallbackReplyText}
            </p>
            <button
              type="button"
              onClick={() => showFallbackReply('')}
              aria-label="Close message"
              className="p-0.5 rounded text-slate-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!isOpen && !isMinimized && bubbleVisible && (
          <button
            type="button"
            onClick={handleLauncherPress}
            className="animate-pop-in absolute bottom-full right-0 mb-2 md:mb-3 w-max whitespace-nowrap max-w-[calc(100vw-2rem)] px-3 py-1.5 md:px-4 md:py-2 rounded-xl md:rounded-2xl rounded-br-xs bg-white text-[#071A3D] border border-[#087BFF]/35 shadow-[0_10px_24px_-8px_rgba(7,26,61,0.26)] text-left group hover:border-[#087BFF] transition-colors"
          >
            <span className="block text-xs md:text-[15px] font-bold leading-tight text-[#071A3D] group-hover:text-[#087BFF]">
              {FLOATING_SPEECH_BUBBLES[bubbleIndex]}
            </span>
            <span
              aria-hidden="true"
              className="absolute -bottom-1 right-3.5 md:right-5 w-2.5 h-2.5 md:w-3 md:h-3 rotate-45 bg-white border-r border-b border-[#087BFF]/35"
            />
          </button>
        )}

        <div className="relative">
          {isOpen && isMinimized && (
            <span
              ref={minimizedPulseRingRef}
              className={`pointer-events-none absolute -inset-1.5 rounded-full border-2 transition-transform duration-75 ${
                aiSpeaking
                  ? 'border-emerald-400 animate-ping'
                  : connState === 'error'
                  ? 'border-amber-400'
                  : 'border-[#38BDF8]'
              }`}
              style={{ opacity: aiSpeaking ? 0.6 : 0.28 }}
            />
          )}

          <button
            type="button"
            onClick={handleLauncherPress}
            aria-expanded={isOpen && !isMinimized}
            aria-label={
              isOpen && isMinimized
                ? 'মিনিমাইজড ভয়েস AI প্যানেল খুলুন'
                : isOpen
                ? 'ভয়েস AI মিনিমাইজ করুন'
                : 'রোবটেরা ভাই ভয়েস AI চালু করুন'
            }
            className={`group relative w-12 h-12 md:w-16 md:h-16 rounded-full p-[2.5px] bg-gradient-to-br ${
              isOpen && isMinimized && aiSpeaking
                ? 'from-[#34D399] via-[#087BFF] to-[#38BDF8]'
                : 'from-[#38BDF8] via-[#087BFF] to-[#7C3AED]'
            } shadow-[0_10px_24px_-6px_rgba(8,123,255,0.52)] hover:brightness-105 md:hover:-translate-y-0.5 active:scale-95 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] focus-visible:ring-offset-2 ${
              isOpen && !isMinimized
                ? 'ring-2 ring-[#087BFF]/40'
                : isOpen && isMinimized
                ? 'ring-2 ring-emerald-400/70'
                : ''
            }`}
          >
            <span className="relative w-full h-full rounded-full overflow-hidden bg-[#071A3D] flex items-center justify-center ring-1 ring-white/80">
              {isOpen && !isMinimized ? (
                <Minus className="w-5 h-5 md:w-6 md:h-6 text-white animate-spring-pop" />
              ) : (
                renderAvatar('w-full h-full')
              )}
            </span>
            {(!isOpen || isMinimized) && (
              <span
                className={`pointer-events-none absolute -top-1 -right-1 w-4 h-4 md:w-5 md:h-5 rounded-full bg-[#071A3D] border ${
                  isOpen && isMinimized
                    ? connState === 'error' || isMicUnavailable
                      ? 'border-amber-400 text-amber-400'
                      : micMuted
                      ? 'border-slate-400 text-slate-400'
                      : 'border-emerald-400 text-emerald-400 animate-pulse'
                    : 'border-[#38BDF8] text-[#38BDF8]'
                } flex items-center justify-center shadow-xs`}
              >
                {isOpen && isMinimized && (micMuted || isMicUnavailable) ? (
                  <MicOff className="w-2.5 h-2.5 md:w-3 md:h-3" />
                ) : (
                  <Mic className="w-2.5 h-2.5 md:w-3 md:h-3" />
                )}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
