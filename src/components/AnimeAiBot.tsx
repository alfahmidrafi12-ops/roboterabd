import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Maximize2,
  Mic,
  MicOff,
  Package,
  Radio,
  RotateCcw,
  ShoppingCart,
  Sparkles,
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
  'আপনার AI বন্ধু ✨',
  'কথা বলুন বাংলায়!',
  'পার্টস খুঁজে দেব?',
];

const QUICK_VOICE_TOPICS = [
  'ESP32 বোর্ড খোলো',
  '৫০০ টাকায় মোটর ড্রাইভার দেখাও',
  'কার্টে যোগ ও অর্ডার করতে সাহায্য করো',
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

export type VoiceWebAction =
  | { action: 'open_product'; productId: string; productName?: string }
  | { action: 'add_to_cart'; productId: string; quantity: number; productName?: string }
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
      orderNotes?: string;
      confirmOrder?: boolean;
    }
  | { action: 'close_modal' }
  | { action: 'open_wishlist' }
  | { action: 'open_offers' }
  | { action: 'open_tracking' }
  | { action: 'navigate_section'; target?: string }
  | { action: 'filter_category'; target?: string }
  | { action: 'search_store'; searchQuery?: string };

type LiveConnectionState = 'idle' | 'connecting' | 'live' | 'error';

interface VoiceTurnItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  productIds?: string[];
  actionNote?: string;
  isError?: boolean;
}

interface AnimeAiBotProps {
  products: Product[];
  isOpen: boolean;
  hasOverlayOpen?: boolean;
  activeProductId?: string;
  cartSummary?: LiveCartSummaryPayload;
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
      <div className="w-full h-full flex items-center justify-center text-[#64748B]">
        <Package className="w-5 h-5" />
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

function describeWebActionBangla(msg: {
  action: string;
  productName?: string;
  quantity?: number;
  target?: string;
  searchQuery?: string;
  confirmOrder?: boolean;
}): string {
  switch (msg.action) {
    case 'open_product':
      return `${msg.productName || 'প্রোডাক্ট'} কার্ড খোলা হয়েছে`;
    case 'add_to_cart':
      return `${msg.productName || 'প্রোডাক্ট'} (${msg.quantity || 1}টি) কার্টে যোগ হয়েছে`;
    case 'toggle_wishlist':
      return `${msg.productName || 'প্রোডাক্ট'} উইশলিস্টে আপডেট হয়েছে`;
    case 'open_cart':
      return 'শপিং কার্ট খোলা হয়েছে';
    case 'open_checkout':
      return 'চেকআউট খোলা হয়েছে';
    case 'prepare_order':
      return msg.confirmOrder
        ? 'চেকআউট তথ্য পূরণ করে অর্ডার কনফার্ম করা হচ্ছে'
        : 'চেকআউট ফর্মে আপনার তথ্য বসিয়ে খোলা হয়েছে';
    case 'close_modal':
      return 'পপআপ বন্ধ করা হয়েছে';
    case 'open_wishlist':
      return 'উইশলিস্ট খোলা হয়েছে';
    case 'open_offers':
      return 'অফার ও স্পিন পেজ খোলা হয়েছে';
    case 'open_tracking':
      return 'অর্ডার ট্র্যাকিং পেজ খোলা হয়েছে';
    case 'filter_category':
      return 'ক্যাটাগরি ফিল্টার করা হয়েছে';
    case 'search_store':
      return `"${msg.searchQuery || ''}" স্টোরে খোঁজা হচ্ছে`;
    case 'navigate_section':
      return 'নির্বাচিত সেকশনে যাওয়া হয়েছে';
    default:
      return 'অ্যাকশন সম্পন্ন হয়েছে';
  }
}

export const AnimeAiBot: React.FC<AnimeAiBotProps> = ({
  products,
  isOpen,
  hasOverlayOpen = false,
  activeProductId,
  cartSummary,
  onToggle,
  onClose,
  onAddToCart,
  onSelectProduct,
  onWebAction,
}) => {
  const [turns, setTurns] = useState<VoiceTurnItem[]>([]);
  const [connState, setConnState] = useState<LiveConnectionState>('idle');
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [micDeniedInFrame, setMicDeniedInFrame] = useState(false);
  const [searchingUi, setSearchingUi] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const [bubbleIndex, setBubbleIndex] = useState(0);
  const [bubbleVisible, setBubbleVisible] = useState(true);
  const [userExpandedOverModal, setUserExpandedOverModal] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const listEndRef = useRef<HTMLDivElement>(null);
  const micPulseRingRef = useRef<HTMLSpanElement>(null);
  const addTimersRef = useRef<Record<string, number>>({});

  // Live audio / WebSocket refs
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const activeOutputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlaybackTimeRef = useRef(0);
  const sessionNonceRef = useRef(0);
  const sessionActiveRef = useRef(false);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const activeUserTurnIdRef = useRef<string | null>(null);
  const activeModelTurnIdRef = useRef<string | null>(null);
  const productsRef = useRef<Product[]>(products);
  const activeProductIdRef = useRef<string | undefined>(activeProductId);
  const cartSummaryRef = useRef<LiveCartSummaryPayload | undefined>(cartSummary);
  const onWebActionRef = useRef(onWebAction);

  productsRef.current = products;
  activeProductIdRef.current = activeProductId;
  cartSummaryRef.current = cartSummary;
  onWebActionRef.current = onWebAction;

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
  }, [speakerMuted]);

  // Reset forced expansion whenever modal closes
  useEffect(() => {
    if (!hasOverlayOpen) {
      setUserExpandedOverModal(false);
    }
  }, [hasOverlayOpen]);

  // Cycle friendly Bengali prompt bubbles from launcher button whenever closed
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

  // Keep live session synced with store catalog + currently viewed product
  useEffect(() => {
    const ws = wsRef.current;
    if (isOpen && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'catalog',
          catalog: buildLiveCatalogPayload(products),
          activeProductId: activeProductId || '',
          cartSummary: cartSummaryRef.current,
        })
      );
    }
  }, [isOpen, products, activeProductId]);

  // Keep live session synced when cart items or auth state updates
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

  const cleanupVoiceSession = () => {
    sessionActiveRef.current = false;
    sessionNonceRef.current += 1;
    stopQueuedPlayback();

    if (micPulseRingRef.current) {
      micPulseRingRef.current.style.transform = 'scale(1)';
      micPulseRingRef.current.style.opacity = '0.2';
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

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    activeUserTurnIdRef.current = null;
    activeModelTurnIdRef.current = null;
    setConnState('idle');
    setAiSpeaking(false);
  };

  const ensureOutputAudioContext = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
      outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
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
        }
      };

      source.start(startAt);
    } catch {
      // Ignore malformed audio chunk
    }
  };

  const appendModelActionNote = (note: string) => {
    const existingId = activeModelTurnIdRef.current;
    if (existingId) {
      setTurns((prev) =>
        prev.map((t) => (t.id === existingId ? { ...t, actionNote: note } : t))
      );
    } else {
      const newId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      activeModelTurnIdRef.current = newId;
      setTurns((prev) => [...prev, { id: newId, role: 'model', text: '', actionNote: note }]);
    }
  };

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
        },
      })
      .catch((err) => {
        const name = (err as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw err;
        }
        return navigator.mediaDevices.getUserMedia({ audio: true });
      });
  };

  const startLiveVoiceSession = async (preRequestedMicPromise?: Promise<MediaStream>) => {
    cleanupVoiceSession();
    sessionActiveRef.current = true;
    const myNonce = sessionNonceRef.current;
    setVoiceError(null);
    setMicDeniedInFrame(false);
    setSearchingUi(false);
    setMicMuted(false);
    micMutedRef.current = false;
    setConnState('connecting');

    ensureOutputAudioContext();

    let micStream: MediaStream;
    try {
      micStream = await (preRequestedMicPromise || requestMicrophoneAccess());
    } catch (err) {
      if (sessionNonceRef.current !== myNonce) return;
      const errObj = err as { name?: string; message?: string };
      const name = errObj?.name || '';
      const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;
      setConnState('error');
      if (errObj?.message === 'MIC_UNSUPPORTED') {
        setVoiceError('এই ব্রাউজারে মাইক্রোফোন সাপোর্ট করছে না।');
      } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicDeniedInFrame(isEmbedded);
        setVoiceError(
          isEmbedded
            ? 'প্রিভিউ ফ্রেম মাইক্রোফোন ব্লক করেছে — নিচে থেকে অনুমতি দিন অথবা সরাসরি ট্যাবে খুলুন।'
            : 'ব্রাউজার থেকে মাইক্রোফোন অনুমতি দিন (URL বারের Lock আইকনে গিয়ে Microphone Allow করুন), তারপর নিচে ট্যাপ করুন।'
        );
      } else {
        setVoiceError('মাইক্রোফোন পাওয়া যায়নি। ডিভাইসের মাইক চেক করে আবার চেষ্টা করুন।');
      }
      return;
    }

    if (sessionNonceRef.current !== myNonce) {
      micStream.getTracks().forEach((t) => t.stop());
      return;
    }
    micStreamRef.current = micStream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setConnState('error');
      setVoiceError('এই ডিভাইসে অডিও প্রসেসিং চালু করা যায়নি।');
      return;
    }

    const inputCtx = new AudioCtx({ sampleRate: 16000 });
    inputAudioCtxRef.current = inputCtx;
    if (inputCtx.state === 'suspended') {
      await inputCtx.resume().catch(() => {});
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
        })
      );
    };

    ws.onmessage = (event) => {
      if (sessionNonceRef.current !== myNonce) return;
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          text?: string;
          data?: string;
          productIds?: string[];
          message?: string;
          action?: string;
          productId?: string;
          productName?: string;
          quantity?: number;
          target?: string;
          searchQuery?: string;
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
          setConnState('live');
          setVoiceError(null);
        } else if (msg.type === 'audio' && typeof msg.data === 'string') {
          schedulePcmAudioChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          stopQueuedPlayback();
          activeModelTurnIdRef.current = null;
        } else if (msg.type === 'turn_complete') {
          activeUserTurnIdRef.current = null;
          activeModelTurnIdRef.current = null;
          setSearchingUi(false);
        } else if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
          const delta = msg.text;
          if (!delta) return;
          activeModelTurnIdRef.current = null;
          if (/(খুঁজ|দেখা|আছে|দাম|কত|search|esp|arduino|motor|sensor|battery|খোল|কার্ট)/i.test(delta)) {
            setSearchingUi(true);
          }
          const existingId = activeUserTurnIdRef.current;
          if (existingId) {
            setTurns((prev) =>
              prev.map((t) => (t.id === existingId ? { ...t, text: `${t.text}${delta}` } : t))
            );
          } else {
            const newId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            activeUserTurnIdRef.current = newId;
            setTurns((prev) => [...prev, { id: newId, role: 'user', text: delta }]);
          }
        } else if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
          const delta = msg.text;
          if (!delta) return;
          setSearchingUi(false);
          activeUserTurnIdRef.current = null;
          const existingId = activeModelTurnIdRef.current;
          if (existingId) {
            setTurns((prev) =>
              prev.map((t) => (t.id === existingId ? { ...t, text: `${t.text}${delta}` } : t))
            );
          } else {
            const reuseId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            setTurns((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === 'model' && !last.text.trim()) {
                activeModelTurnIdRef.current = last.id;
                return prev.map((t, idx) =>
                  idx === prev.length - 1 ? { ...t, text: delta } : t
                );
              }
              activeModelTurnIdRef.current = reuseId;
              return [...prev, { id: reuseId, role: 'model', text: delta }];
            });
          }
        } else if (msg.type === 'products' && Array.isArray(msg.productIds)) {
          setSearchingUi(false);
          const incomingIds = msg.productIds.filter((id) => typeof id === 'string');
          if (incomingIds.length === 0) return;
          const existingId = activeModelTurnIdRef.current;
          if (existingId) {
            setTurns((prev) =>
              prev.map((t) => {
                if (t.id !== existingId) return t;
                const merged = Array.from(new Set([...(t.productIds || []), ...incomingIds]));
                return { ...t, productIds: merged };
              })
            );
          } else {
            const newId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            activeModelTurnIdRef.current = newId;
            setTurns((prev) => [
              ...prev,
              { id: newId, role: 'model', text: '', productIds: incomingIds },
            ]);
          }
        } else if (msg.type === 'web_action' && typeof msg.action === 'string') {
          const note = describeWebActionBangla({
            action: msg.action,
            productName: msg.productName,
            quantity: msg.quantity,
            target: msg.target,
            searchQuery: msg.searchQuery,
            confirmOrder: msg.confirmOrder,
          });
          appendModelActionNote(note);

          if (msg.action === 'open_product' && msg.productId) {
            setUserExpandedOverModal(false);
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
          } else if (msg.action === 'toggle_wishlist' && msg.productId) {
            onWebActionRef.current?.({
              action: 'toggle_wishlist',
              productId: msg.productId,
              productName: msg.productName,
            });
          } else if (msg.action === 'prepare_order') {
            setUserExpandedOverModal(false);
            onWebActionRef.current?.({
              action: 'prepare_order',
              customerName: msg.customerName,
              phone: msg.phone,
              district: msg.district,
              address: msg.address,
              courierPartner: msg.courierPartner,
              paymentMethod: msg.paymentMethod,
              orderNotes: msg.orderNotes,
              confirmOrder: Boolean(msg.confirmOrder),
            });
          } else if (
            msg.action === 'open_cart' ||
            msg.action === 'open_checkout' ||
            msg.action === 'close_modal' ||
            msg.action === 'open_wishlist' ||
            msg.action === 'open_offers' ||
            msg.action === 'open_tracking'
          ) {
            if (msg.action !== 'close_modal') {
              setUserExpandedOverModal(false);
            }
            onWebActionRef.current?.({ action: msg.action });
          } else if (msg.action === 'navigate_section' || msg.action === 'filter_category') {
            onWebActionRef.current?.({ action: msg.action, target: msg.target });
          } else if (msg.action === 'search_store') {
            onWebActionRef.current?.({ action: 'search_store', searchQuery: msg.searchQuery });
          }
        } else if (msg.type === 'error') {
          setVoiceError(
            msg.message || 'ভয়েস সার্ভারে সাময়িক সমস্যা হয়েছে। নিচের বাটনে ট্যাপ করে আবার চেষ্টা করুন।'
          );
          setConnState('error');
        } else if (msg.type === 'closed') {
          if (sessionNonceRef.current === myNonce) {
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
      setVoiceError('ভয়েস কানেকশন সংযোগ বিচ্ছিন্ন হয়েছে। আবার মাইক চালু করুন।');
    };

    ws.onclose = () => {
      if (sessionNonceRef.current !== myNonce) return;
      if (!sessionReady) {
        setConnState((prev) => (prev === 'error' ? prev : 'error'));
      }
    };

    // Stream mic audio frames (downsampled to 16kHz Int16 PCM) & drive GPU mic pulse ring
    const source = inputCtx.createMediaStreamSource(micStream);
    const processor = inputCtx.createScriptProcessor(4096, 1, 1);
    micSourceRef.current = source;
    processorRef.current = processor;

    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    processor.onaudioprocess = (e) => {
      if (sessionNonceRef.current !== myNonce) return;
      const samples = e.inputBuffer.getChannelData(0);

      if (micMutedRef.current) {
        if (micPulseRingRef.current) {
          micPulseRingRef.current.style.transform = 'scale(1)';
          micPulseRingRef.current.style.opacity = '0.12';
        }
        return;
      }

      let sumSq = 0;
      for (let i = 0; i < samples.length; i += 4) {
        sumSq += samples[i] * samples[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, samples.length / 4));
      if (micPulseRingRef.current) {
        const scale = 1 + Math.min(0.42, rms * 2.8);
        const opacity = Math.min(0.75, 0.16 + rms * 2.4);
        micPulseRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        micPulseRingRef.current.style.opacity = opacity.toFixed(2);
      }

      if (sessionReady && ws.readyState === WebSocket.OPEN) {
        const base64Audio = downsampleFloat32To16kPcmBase64(samples, inputCtx.sampleRate);
        ws.send(JSON.stringify({ type: 'audio', data: base64Audio }));
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);
  };

  // Cleanup when panel closes; start live voice automatically if opened externally
  useEffect(() => {
    if (!isOpen) {
      cleanupVoiceSession();
      return;
    }
    if (!sessionActiveRef.current) {
      void startLiveVoiceSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    const timers = addTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => window.clearTimeout(t));
      cleanupVoiceSession();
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

  useEffect(() => {
    if (!isOpen) return;
    const raf = window.requestAnimationFrame(() => {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, turns]);

  useEffect(() => {
    if (!isOpen || hasOverlayOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (rootRef.current && target && !rootRef.current.contains(target)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, hasOverlayOpen, onClose]);

  const handleLauncherPress = () => {
    playTapSound();
    if (!isOpen) {
      // Request mic permission synchronously inside the direct user click gesture
      const micPromise = requestMicrophoneAccess();
      ensureOutputAudioContext();
      onToggle();
      void startLiveVoiceSession(micPromise);
    } else {
      cleanupVoiceSession();
      onClose();
    }
  };

  const handleQuickVoiceTopic = (topic: string) => {
    playTapSound();
    ensureOutputAudioContext();
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || connState !== 'live') {
      return;
    }
    setSearchingUi(true);
    activeModelTurnIdRef.current = null;
    activeUserTurnIdRef.current = null;
    setTurns((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: topic },
    ]);
    ws.send(JSON.stringify({ type: 'text', text: topic }));
  };

  const handleResetVoice = () => {
    playTapSound();
    const micPromise = requestMicrophoneAccess();
    setTurns([]);
    setVoiceError(null);
    setSearchingUi(false);
    void startLiveVoiceSession(micPromise);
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
        alt="রোবটেরা AI বন্ধু"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setAvatarFailed(true)}
        className={`${sizeCls} rounded-full object-cover object-top shrink-0`}
      />
    );
  };

  const liveStatusLabel =
    connState === 'connecting'
      ? 'মাইক ও ভয়েস চালু হচ্ছে...'
      : connState === 'error'
      ? 'সংযোগ পুনরায় চালু করুন'
      : aiSpeaking
      ? 'বাংলায় উত্তর দিচ্ছে...'
      : micMuted
      ? 'মাইক মিউট করা'
      : 'শুনছি — সরাসরি কথা বলুন';

  const isMiniOverlayMode = isOpen && hasOverlayOpen && !userExpandedOverModal;

  return (
    <div
      ref={rootRef}
      className={`fixed bottom-[calc(4.4rem+env(safe-area-inset-bottom))] md:bottom-[86px] right-3.5 md:right-6 ${
        hasOverlayOpen ? 'z-[65]' : 'z-40'
      } flex flex-col items-end gap-2 font-sans pointer-events-none`}
    >
      {/* Compact Live-Voice Capsule when a Product Card / Cart modal is open by voice */}
      {isMiniOverlayMode && (
        <div className="pointer-events-auto animate-pop-in flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#071A3D]/95 text-white border border-[#38BDF8]/45 shadow-[0_14px_34px_-8px_rgba(7,26,61,0.55)] backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              playTapSound();
              setUserExpandedOverModal(true);
            }}
            className="flex items-center gap-2 min-w-0 text-left"
          >
            <div className="p-[1.5px] rounded-full bg-gradient-to-br from-[#38BDF8] to-[#A855F7] shrink-0">
              {renderAvatar('w-8 h-8 bg-[#071A3D]')}
            </div>
            <div className="min-w-0">
              <p className="text-[13px] md:text-sm font-bold text-white leading-tight truncate">
                রোবটেরা বন্ধু
              </p>
              <p className="text-xs text-sky-200 truncate">{liveStatusLabel}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              playTapSound();
              ensureOutputAudioContext();
              setMicMuted((prev) => !prev);
            }}
            aria-label={micMuted ? 'মাইক আনমিউট করুন' : 'মাইক মিউট করুন'}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
              micMuted ? 'bg-slate-600 text-white' : 'bg-[#087BFF] text-white'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              playTapSound();
              setUserExpandedOverModal(true);
            }}
            aria-label="ভয়েস চ্যাট বড় করুন"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              playTapSound();
              cleanupVoiceSession();
              onClose();
            }}
            aria-label="ভয়েস AI বন্ধ করুন"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-red-500/80 flex items-center justify-center text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isOpen && !isMiniOverlayMode && (
        <div
          role="dialog"
          aria-label="রোবটেরা বাংলা লাইভ ভয়েস AI বন্ধু"
          className="pointer-events-auto animate-whatsapp-panel-in w-[min(calc(100vw-1.25rem),25rem)] md:w-[29rem] max-h-[min(78dvh,36rem)] md:max-h-[min(82dvh,42rem)] flex flex-col rounded-2xl bg-white text-[#071A3D] border border-[#087BFF]/30 shadow-[0_24px_56px_-12px_rgba(7,26,61,0.34)] overflow-hidden"
        >
          {/* Voice-Only Anime Friend Header */}
          <div className="px-4 py-3 md:px-5 md:py-3.5 bg-gradient-to-r from-[#071A3D] via-[#0B2A63] to-[#087BFF] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
              <div
                className={`relative p-[2px] rounded-full shrink-0 transition-all ${
                  aiSpeaking
                    ? 'bg-gradient-to-br from-[#34D399] to-[#38BDF8] ring-2 ring-[#38BDF8]/60'
                    : 'bg-gradient-to-br from-[#38BDF8] to-[#A855F7]'
                }`}
              >
                {renderAvatar('w-10 h-10 md:w-11 md:h-11 bg-[#071A3D]')}
                {connState === 'live' && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#071A3D]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] md:text-[17px] font-bold text-white leading-tight truncate flex items-center gap-1.5">
                  <span>রোবটেরা বন্ধু</span>
                  <span className="px-1.5 py-0.5 rounded bg-white/15 font-mono text-[10px] md:text-[11px] font-bold tracking-wider uppercase text-[#7DD3FC]">
                    Live Voice
                  </span>
                </p>
                <p className="text-xs md:text-[13px] text-sky-100/95 truncate">{liveStatusLabel}</p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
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
                aria-pressed={!speakerMuted}
                aria-label={speakerMuted ? 'স্পিকার চালু করুন' : 'স্পিকার মিউট করুন'}
                title={speakerMuted ? 'ভয়েস স্পিকার চালু' : 'ভয়েস স্পিকার মিউট'}
                className={`p-1.5 rounded-xl transition-all active:scale-90 ${
                  !speakerMuted
                    ? 'bg-white/20 text-[#7DD3FC] hover:bg-white/30'
                    : 'bg-white/10 text-white/60 hover:text-white'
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
                onClick={handleResetVoice}
                aria-label="নতুন করে কথা শুরু করুন"
                title="নতুন কথোপকথন"
                className="p-1.5 rounded-xl text-white/80 hover:text-white bg-white/10 hover:bg-white/20 active:scale-90 transition-all"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  cleanupVoiceSession();
                  onClose();
                }}
                aria-label="বন্ধ করুন"
                className="p-1.5 rounded-xl text-white/85 hover:text-white bg-white/10 hover:bg-white/20 active:scale-90 transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Voice Conversation & Product Showcase Feed */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-3.5 space-y-3 bg-[#F5F8FC]">
            {turns.length === 0 && (
              <div className="rounded-2xl bg-white border border-slate-200/85 p-4 text-center shadow-2xs space-y-3">
                <div className="mx-auto w-15 h-15 relative flex items-center justify-center">
                  <span
                    className={`absolute inset-0 rounded-full ${
                      connState === 'live' && !micMuted
                        ? 'bg-[#087BFF]/15 animate-ping'
                        : 'bg-slate-200/50'
                    }`}
                  />
                  <div className="relative p-0.5 rounded-full bg-gradient-to-br from-[#38BDF8] to-[#7C3AED]">
                    {renderAvatar('w-14 h-14 bg-white')}
                  </div>
                </div>
                <div>
                  <p className="font-display text-base md:text-lg font-bold text-[#071A3D]">
                    {connState === 'connecting'
                      ? 'আপনার AI বন্ধুর সাথে সংযোগ হচ্ছে...'
                      : 'সরাসরি বাংলায় কথা বলুন!'}
                  </p>
                  <p className="mt-1.5 text-[13px] md:text-[15px] text-[#475569] leading-relaxed">
                    মাইক অটো চালু হয়েছে। রোবটিক্স নিয়ে কথা বলুন, প্রোডাক্ট খুঁজুন, কার্ড ওপেন করুন বা কার্টে যোগ করতে বলুন!
                  </p>
                </div>

                {connState === 'live' && (
                  <div className="pt-1 flex flex-wrap justify-center gap-1.5">
                    {QUICK_VOICE_TOPICS.map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => handleQuickVoiceTopic(topic)}
                        className="px-3 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#087BFF]/25 text-xs md:text-sm font-medium text-[#087BFF] transition-colors"
                      >
                        {topic}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {turns.map((turn) => {
              const isUser = turn.role === 'user';
              const matchedProducts = (turn.productIds || [])
                .map((id) => productById.get(id))
                .filter((p): p is Product => Boolean(p));

              return (
                <div
                  key={turn.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-2`}
                >
                  {turn.text.trim().length > 0 && (
                    <div
                      className={`flex items-end gap-2 max-w-[92%] ${
                        isUser ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {!isUser && (
                        <div className="mb-0.5 p-[1.5px] rounded-full bg-[#38BDF8]/60 shrink-0">
                          {renderAvatar('w-7 h-7 md:w-8 md:h-8 bg-white')}
                        </div>
                      )}
                      <div
                        className={`px-3.5 py-2.5 rounded-2xl text-[13.5px] md:text-[15.5px] leading-relaxed whitespace-pre-wrap ${
                          isUser
                            ? 'bg-[#087BFF] text-white rounded-br-sm shadow-[0_6px_14px_-6px_rgba(8,123,255,0.45)]'
                            : turn.isError
                            ? 'bg-red-50 text-red-700 border border-red-200 rounded-bl-sm'
                            : 'bg-white text-[#071A3D] border border-slate-200/85 rounded-bl-sm shadow-2xs'
                        }`}
                      >
                        {isUser && (
                          <span className="inline-flex items-center mr-1.5 text-sky-100 align-middle">
                            <Mic className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <span>{turn.text}</span>
                      </div>
                    </div>
                  )}

                  {turn.actionNote && (
                    <div className="pl-8">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{turn.actionNote}</span>
                      </span>
                    </div>
                  )}

                  {matchedProducts.length > 0 && (
                    <div className="w-full pl-8 space-y-2">
                      {matchedProducts.map((product) => {
                        const outOfStock = product.stock <= 0;
                        const justAdded = Boolean(addedIds[product.id]);
                        return (
                          <div
                            key={product.id}
                            className="p-2.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs space-y-2"
                          >
                            <div className="flex items-start gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  playTapSound();
                                  onSelectProduct(product);
                                }}
                                aria-label={`${product.name} বিস্তারিত দেখুন`}
                                className="w-14 h-14 rounded-lg bg-[#F3F7FC] border border-slate-100 p-1 shrink-0 overflow-hidden"
                              >
                                <MiniProductThumb product={product} />
                              </button>

                              <div className="flex-1 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    playTapSound();
                                    onSelectProduct(product);
                                  }}
                                  className="block w-full text-left text-[13px] font-bold text-[#071A3D] hover:text-[#087BFF] line-clamp-2 leading-snug"
                                >
                                  {product.name}
                                </button>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-mono font-bold text-[#087BFF] tabular-nums">
                                    ৳{product.price.toLocaleString('en-IN')}
                                  </span>
                                  <span
                                    className={`font-semibold text-[11px] ${
                                      outOfStock ? 'text-red-600' : 'text-emerald-700'
                                    }`}
                                  >
                                    {outOfStock ? 'স্টক শেষ' : 'ইন স্টক'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => {
                                  playTapSound();
                                  onSelectProduct(product);
                                }}
                                className="h-8 px-2.5 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#071A3D] text-xs font-bold inline-flex items-center justify-center transition-colors"
                              >
                                কার্ড দেখুন
                              </button>

                              <button
                                type="button"
                                disabled={outOfStock}
                                onClick={() => handleQuickAdd(product)}
                                className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                                  outOfStock
                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                    : justAdded
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-[#087BFF] hover:bg-[#0669DB] text-white'
                                }`}
                              >
                                {justAdded ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                    <span>কার্টে যোগ!</span>
                                  </>
                                ) : (
                                  <>
                                    <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                                    <span>কার্টে যোগ</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {searchingUi && (
              <div className="flex items-center gap-2 text-[13px] md:text-sm text-[#087BFF] font-semibold pl-1">
                <Sparkles className="w-4 h-4 animate-spin shrink-0" />
                <span>Searching... আপনার জন্য প্রোডাক্ট খুঁজছি</span>
              </div>
            )}

            {aiSpeaking && !searchingUi && (
              <div className="flex items-center gap-2 text-[13px] md:text-sm text-[#087BFF] font-semibold pl-1">
                <Sparkles className="w-4 h-4 animate-pulse shrink-0" />
                <span>রোবটেরা বন্ধু বাংলায় বলছে...</span>
              </div>
            )}

            <div ref={listEndRef} />
          </div>

          {voiceError && (
            <div className="px-3.5 py-2.5 bg-amber-50 border-t border-amber-200 flex flex-col gap-2 text-xs md:text-[13px] text-amber-950">
              <span className="leading-snug font-medium">{voiceError}</span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const micPromise = requestMicrophoneAccess();
                    void startLiveVoiceSession(micPromise);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#087BFF] text-white text-xs font-bold whitespace-nowrap"
                >
                  মাইক্রোফোন অনুমতি দিন
                </button>
                {micDeniedInFrame && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-[#071A3D] text-white text-xs font-bold whitespace-nowrap"
                  >
                    সরাসরি ট্যাবে খুলুন
                  </a>
                )}
              </div>
            </div>
          )}

          {cartSummary && cartSummary.itemCount > 0 && (
            <div className="px-3.5 py-2 bg-[#EFF6FF] border-t border-[#BFDBFE] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0 text-xs text-[#071A3D] flex items-center gap-1.5">
                <ShoppingCart className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
                <span className="truncate font-semibold">
                  কার্টে {cartSummary.itemCount}টি •{' '}
                  <span className="font-mono font-bold text-[#087BFF]">
                    ৳{cartSummary.subtotal.toLocaleString('en-IN')}
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setUserExpandedOverModal(false);
                  onWebActionRef.current?.({ action: 'open_checkout' });
                }}
                className="px-2.5 py-1 rounded-lg bg-[#087BFF] hover:bg-[#0669DB] text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                অর্ডার / চেকআউট
              </button>
            </div>
          )}

          {/* Pure Voice-Only Control Dock (No Text Input Field) */}
          <div className="px-3.5 py-3 md:px-4 md:py-3.5 bg-white border-t border-slate-200/85 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Radio
                className={`w-4 h-4 md:w-5 md:h-5 shrink-0 ${
                  connState === 'live' && !micMuted
                    ? 'text-emerald-600 animate-pulse'
                    : 'text-slate-400'
                }`}
              />
              <div className="min-w-0">
                <p className="text-[13px] md:text-[15px] font-bold text-[#071A3D] truncate">
                  {connState === 'connecting'
                    ? 'মাইক্রোফোন প্রস্তুত হচ্ছে...'
                    : connState === 'error'
                    ? 'মাইক বন্ধ আছে'
                    : micMuted
                    ? 'মাইক মিউট করা'
                    : 'মাইক চালু — সরাসরি কথা বলুন'}
                </p>
                <p className="text-[11.5px] md:text-xs text-[#64748B] truncate">
                  {aiSpeaking
                    ? 'কথা বললে থেমে আপনার কথা শুনবে'
                    : 'প্রোডাক্ট খুলতে বা কার্টে যোগ করতে বলুন'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {aiSpeaking && (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    stopQueuedPlayback();
                  }}
                  aria-label="কথা থামান"
                  className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#071A3D] text-xs md:text-sm font-bold inline-flex items-center gap-1"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>থামান</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  ensureOutputAudioContext();
                  if (connState !== 'live' && connState !== 'connecting') {
                    const micPromise = requestMicrophoneAccess();
                    void startLiveVoiceSession(micPromise);
                    return;
                  }
                  setMicMuted((prev) => !prev);
                }}
                aria-label={micMuted ? 'মাইক আনমিউট করুন' : 'মাইক মিউট করুন'}
                className={`relative w-12 h-12 md:w-13 md:h-13 rounded-full flex items-center justify-center transition-all active:scale-95 shadow-sm ${
                  connState === 'error'
                    ? 'bg-amber-500 text-white'
                    : micMuted
                    ? 'bg-slate-200 text-slate-600'
                    : 'bg-[#087BFF] text-white shadow-[0_6px_16px_-4px_rgba(8,123,255,0.5)]'
                }`}
              >
                <span
                  ref={micPulseRingRef}
                  className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#38BDF8] transition-transform duration-75"
                  style={{ opacity: 0.2 }}
                />
                {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Anime Voice Bot Launcher + Periodic Friendly Bengali Text Bubbles */}
      {!isMiniOverlayMode && (
        <div className="relative flex items-center justify-end pointer-events-auto">
          {!isOpen && bubbleVisible && (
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

          <button
            type="button"
            onClick={handleLauncherPress}
            aria-expanded={isOpen}
            aria-label="রোবটেরা বাংলা ভয়েস AI বন্ধু চালু করুন"
            title="ট্যাপ করে সরাসরি কথা বলুন"
            className={`group relative w-12 h-12 md:w-16 md:h-16 rounded-full p-[2.5px] bg-gradient-to-br from-[#38BDF8] via-[#087BFF] to-[#7C3AED] shadow-[0_10px_24px_-6px_rgba(8,123,255,0.52)] hover:brightness-105 md:hover:-translate-y-0.5 active:scale-95 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] focus-visible:ring-offset-2 ${
              isOpen ? 'ring-2 ring-[#087BFF]/40' : ''
            }`}
          >
            <span className="relative w-full h-full rounded-full overflow-hidden bg-[#071A3D] flex items-center justify-center ring-1 ring-white/80">
              {isOpen ? (
                <X className="w-5 h-5 md:w-6 md:h-6 text-white animate-spring-pop" />
              ) : (
                renderAvatar('w-full h-full')
              )}
            </span>
            {!isOpen && (
              <span className="pointer-events-none absolute -top-1 -right-1 w-4 h-4 md:w-5 md:h-5 rounded-full bg-[#071A3D] border border-[#38BDF8] text-[#38BDF8] flex items-center justify-center shadow-xs">
                <Mic className="w-2.5 h-2.5 md:w-3 md:h-3" />
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
