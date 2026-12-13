import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ExternalLink,
  Eye,
  Mic,
  MicOff,
  Minus,
  Package,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildLiveCatalogPayload,
  decode24kPcmBase64ToFloat32,
  downsampleFloat32To16kPcmBase64,
} from '../lib/aiAssistant';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, Product } from '../types/store';

const ANIME_BOT_AVATAR_SRC = '/src/assets/images/anime_robotics_bot_1796983743671.jpg';

const FLOATING_SPEECH_BUBBLES = [
  'কিছু খুঁজছেন?',
  'বলুন, সাহায্য করছি!',
  'রোবটেরা ভাই ✨',
  'কথা বলুন বাংলায়!',
];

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
  | { action: 'open_tracking'; orderId?: string }
  | { action: 'open_compare' }
  | { action: 'open_auth' }
  | { action: 'open_whatsapp' }
  | { action: 'apply_coupon'; couponCode?: string }
  | { action: 'scroll_page'; direction?: string; target?: string; amount?: string }
  | { action: 'navigate_section'; target?: string }
  | { action: 'filter_category'; target?: string }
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
  onToggle,
  onClose,
  onAddToCart,
  onSelectProduct,
  onWebAction,
}) => {
  const [connState, setConnState] = useState<LiveConnectionState>('idle');
  const [micStatus, setMicStatus] = useState<MicPermissionStatus>('requesting');
  const [micPromptStalled, setMicPromptStalled] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [searchingUi, setSearchingUi] = useState(false);
  const [micDeniedInFrame, setMicDeniedInFrame] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [shownProductIds, setShownProductIds] = useState<string[]>([]);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const [bubbleIndex, setBubbleIndex] = useState(0);
  const [bubbleVisible, setBubbleVisible] = useState(true);

  const rootRef = useRef<HTMLDivElement>(null);
  const micPulseRingRef = useRef<HTMLSpanElement>(null);
  const minimizedPulseRingRef = useRef<HTMLSpanElement>(null);
  const addTimersRef = useRef<Record<string, number>>({});
  const minimizeTimerRef = useRef<number | null>(null);
  const micStallTimerRef = useRef<number | null>(null);
  const pendingMinimizeRef = useRef(false);
  const greetSentRef = useRef(false);

  // Live audio / WebSocket refs
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const activeOutputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlaybackTimeRef = useRef(0);
  const sessionNonceRef = useRef(0);
  const sessionActiveRef = useRef(false);
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastAudioProcAtRef = useRef(0);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const productsRef = useRef<Product[]>(products);
  const activeProductIdRef = useRef<string | undefined>(activeProductId);
  const cartSummaryRef = useRef<LiveCartSummaryPayload | undefined>(cartSummary);
  const storeInfoRef = useRef<LivePublicStoreInfoPayload | undefined>(storeInfo);
  const onWebActionRef = useRef(onWebAction);
  const onCloseRef = useRef(onClose);

  productsRef.current = products;
  activeProductIdRef.current = activeProductId;
  cartSummaryRef.current = cartSummary;
  storeInfoRef.current = storeInfo;
  onWebActionRef.current = onWebAction;
  onCloseRef.current = onClose;

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
  }, [speakerMuted]);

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

  // Sync catalog + current product + public store info with active Live session
  useEffect(() => {
    const ws = wsRef.current;
    if (isOpen && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'catalog',
          catalog: buildLiveCatalogPayload(products),
          activeProductId: activeProductId || '',
          cartSummary: cartSummaryRef.current,
          storeInfo: storeInfoRef.current,
        })
      );
    }
  }, [isOpen, products, activeProductId, storeInfo]);

  // Sync live cart state when items or auth update
  useEffect(() => {
    const ws = wsRef.current;
    if (isOpen && cartSummary && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'cart_sync',
          cartSummary,
        })
      );
    }
  }, [isOpen, cartSummary]);

  const stopQueuedPlayback = () => {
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
    setMicPromptStalled(false);
    stopQueuedPlayback();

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
    if (outputAudioCtxRef.current.state === 'suspended') {
      outputAudioCtxRef.current.resume().catch(() => {});
    }
    return outputAudioCtxRef.current;
  };

  const schedulePcmAudioChunk = (base64Pcm: string) => {
    if (speakerMutedRef.current) return;
    const ctx = ensureOutputAudioContext();
    if (!ctx) return;

    try {
      const float32 = decode24kPcmBase64ToFloat32(base64Pcm);
      if (float32.length === 0) return;

      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.copyToChannel(float32, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.015, nextPlaybackTimeRef.current);
      nextPlaybackTimeRef.current = startAt + buffer.duration;

      activeOutputSourcesRef.current.add(source);
      setAiSpeaking(true);

      source.onended = () => {
        activeOutputSourcesRef.current.delete(source);
        if (activeOutputSourcesRef.current.size === 0) {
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

  // Call getUserMedia SYNCHRONOUSLY as the first step of a user tap (zero prior AudioContext calls!)
  const requestMicrophoneAccess = (): Promise<MediaStream> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return Promise.reject(new Error('MIC_UNSUPPORTED'));
    }
    return navigator.mediaDevices.getUserMedia({ audio: true });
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
    const processor = inputCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    micSourceRef.current = source;
    processorRef.current = processor;
    silentGainRef.current = silentGain;
    lastAudioProcAtRef.current = Date.now();

    processor.onaudioprocess = (e) => {
      if (sessionNonceRef.current !== targetNonce) return;
      lastAudioProcAtRef.current = Date.now();
      const samples = e.inputBuffer.getChannelData(0);

      if (micMutedRef.current) {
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
      const scale = 1 + Math.min(0.45, rms * 3.1);
      const opacity = Math.min(0.85, 0.2 + rms * 2.6);
      if (micPulseRingRef.current) {
        micPulseRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        micPulseRingRef.current.style.opacity = opacity.toFixed(2);
      }
      if (minimizedPulseRingRef.current) {
        minimizedPulseRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        minimizedPulseRingRef.current.style.opacity = opacity.toFixed(2);
      }

      const activeWs = wsRef.current;
      if (activeWs && activeWs.readyState === WebSocket.OPEN) {
        const base64Audio = downsampleFloat32To16kPcmBase64(samples, inputCtx.sampleRate);
        activeWs.send(JSON.stringify({ type: 'audio', data: base64Audio }));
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

  const startLiveVoiceSession = (
    preRequestedMicPromise?: Promise<MediaStream>,
    options?: { skipGreet?: boolean }
  ) => {
    const canKeepExistingMic = hasLiveMicStream() && Boolean(processorRef.current);
    cleanupVoiceSession({ preserveMic: canKeepExistingMic });
    intentionalCloseRef.current = false;
    sessionActiveRef.current = true;
    greetSentRef.current = Boolean(options?.skipGreet);
    const myNonce = sessionNonceRef.current;
    setMicDeniedInFrame(false);
    setSearchingUi(false);
    setMicMuted(false);
    micMutedRef.current = false;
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

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${wsProtocol}//${window.location.host}/api/live-voice`);
    wsRef.current = ws;

    let sessionReady = false;

    ws.onopen = () => {
      if (sessionNonceRef.current !== myNonce) {
        ws.close();
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'init',
          catalog: buildLiveCatalogPayload(productsRef.current),
          activeProductId: activeProductIdRef.current || '',
          cartSummary: cartSummaryRef.current,
          storeInfo: storeInfoRef.current,
        })
      );
    };

    ws.onmessage = (event) => {
      if (sessionNonceRef.current !== myNonce) return;
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          data?: string;
          productIds?: string[];
          action?: string;
          productId?: string;
          productName?: string;
          quantity?: number;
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
          sessionReady = true;
          reconnectAttemptsRef.current = 0;
          setConnState('live');
          if (!greetSentRef.current && ws.readyState === WebSocket.OPEN) {
            greetSentRef.current = true;
            ws.send(JSON.stringify({ type: 'greet' }));
          }
        } else if (msg.type === 'audio' && typeof msg.data === 'string') {
          setSearchingUi(false);
          schedulePcmAudioChunk(msg.data);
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
            msg.action === 'open_compare' ||
            msg.action === 'open_auth' ||
            msg.action === 'open_whatsapp'
          ) {
            onWebActionRef.current?.({ action: msg.action });
          } else if (msg.action === 'navigate_section' || msg.action === 'filter_category') {
            onWebActionRef.current?.({ action: msg.action, target: msg.target });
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
      if (sessionNonceRef.current !== myNonce) return;
      setConnState('error');
    };

    ws.onclose = () => {
      if (sessionNonceRef.current !== myNonce) return;
      if (sessionActiveRef.current && !intentionalCloseRef.current && reconnectAttemptsRef.current < 4) {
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
        outputAudioCtxRef.current.resume().catch(() => {});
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
    return () => {
      window.clearInterval(watchdogId);
      document.removeEventListener('visibilitychange', handleVisibility);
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
    if (hasLiveMicStream() && processorRef.current) {
      setMicStatus('active');
      if (connState === 'live' && ws && ws.readyState === WebSocket.OPEN) {
        return;
      }
      startLiveVoiceSession(undefined, { skipGreet: greetSentRef.current });
      return;
    }

    // Request mic FIRST synchronously inside user tap
    const micPromise = requestMicrophoneAccess();
    if (connState === 'live' && ws && ws.readyState === WebSocket.OPEN) {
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
                        <span className="font-mono text-[11px] font-bold text-[#087BFF] tabular-nums">
                          ৳{product.price.toLocaleString('en-IN')}
                        </span>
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
                    aiSpeaking
                      ? 'border-emerald-400 animate-ping'
                      : 'border-[#38BDF8]'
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
                {connState === 'live' && micStatus === 'active' && !micMuted && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#071A3D]" />
                )}
              </div>

              {/* Pure Animated Voice Wave Equalizer (Zero text log) */}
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
                          ? 'bg-emerald-400 animate-bounce'
                          : searchingUi || connState === 'connecting'
                          ? 'bg-[#38BDF8] animate-pulse'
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
                      <span>Retry AI</span>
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
