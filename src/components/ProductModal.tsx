import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Heart,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Minus,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Star,
  Trash2,
  Truck,
  Video,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  deleteProductReview,
  submitProductReview,
  subscribeProductReviews,
} from '../lib/firebase';
import { t } from '../lib/i18n';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import {
  BD_DELIVERY_ZONES,
  BULK_PRICING_TIERS,
  COURIER_PARTNERS,
  downloadProductSpecSheet,
  getBulkDiscountPercent,
  getBulkUnitPrice,
  getProductPinoutAndDatasheet,
  getSmartCompatibleAccessories,
  getZoneDeliveryQuote,
} from '../lib/makerTools';
import {
  playAddToCartSound,
  playErrorSound,
  playModalOpenSound,
  playRestockBellSound,
  playStepTickSound,
  playSuccessSound,
  playTapSound,
} from '../lib/sound';
import { resolveProductVideo } from '../lib/video';
import { BrowserNotificationCapability } from '../lib/browserNotifications';
import {
  combineCartVariant,
  getOptionEffectivePrice,
  getOptionOriginalPrice,
  getProductGalleryOptions,
  getSelectionOptionDisplayLabel,
  isImageSelectionActive,
} from '../lib/productMedia';
import { sanitizeSafeExternalHref, sanitizeSafeImageUrl } from '../lib/security';
import {
  AddToCartResult,
  CartItem,
  CourierPartner,
  LocalPriceWatch,
  LocalRestockWatch,
  Product,
  ProductReview,
  StoreLanguage,
  StoredOrder,
} from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';
import { ProductCard } from './ProductCard';

interface ProductModalProps {
  product: Product | null;
  allProducts?: Product[];
  cartItems?: CartItem[];
  categoryDisplayName?: string;
  categoryLabels?: Record<string, string>;
  wishlistIds?: string[];
  restockWatchedIds?: string[];
  isWishlisted: boolean;
  defaultEmail?: string | null;
  watchedAlert?: LocalPriceWatch | null;
  watchedRestock?: LocalRestockWatch | null;
  browserNotifCapability?: BrowserNotificationCapability;
  browserRestockEnabled?: boolean;
  user?: User | null;
  userOrders?: StoredOrder[];
  language?: StoreLanguage;
  zIndexClass?: string;
  onClose: () => void;
  onOpenAuth?: () => void;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (
    product: Product,
    quantity: number,
    variant?: string,
    silentToast?: boolean
  ) => AddToCartResult | void;
  onBuyNow?: (product: Product, quantity: number, variant?: string) => void;
  onSelectProduct?: (product: Product) => void;
  onSubscribePriceDrop?: (product: Product, email: string) => Promise<void>;
  onSubscribeRestock?: (product: Product, email: string) => Promise<void>;
  onEnableBrowserRestock?: () => Promise<boolean>;
  voiceCommand?: ProductModalVoiceCommand | null;
}

export interface ProductModalVoiceCommand {
  seq: number;
  variant?: string;
  quantity?: number;
  tab?: 'specs' | 'datasheet' | 'reviews';
}

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;

function getCompatibilitySummary(product: Product): string[] {
  const specsText = product.specs.map((s) => `${s.label} ${s.value}`).join(' ').toLowerCase();
  const notes: string[] = [];

  if (specsText.includes('3.3v')) {
    notes.push('Compatible with 3.3V logic boards (ESP32, Raspberry Pi, STM32).');
  } else if (specsText.includes('5v')) {
    notes.push('Compatible with 5V TTL systems (Arduino Uno/Mega) and level-shifted 3.3V MCUs.');
  } else {
    notes.push('Standard maker & university robotics breadboard/chassis mounting compatible.');
  }

  if (specsText.includes('i2c') || specsText.includes('spi') || specsText.includes('uart')) {
    notes.push('Supports standard serial bus protocols (I2C / SPI / UART) with open-source libraries.');
  } else if (specsText.includes('xt60') || product.category === 'power') {
    notes.push('Verify polarity and discharge C-rating before connecting to ESCs or buck regulators.');
  } else if (product.category === 'motors' || product.category === 'robotics-kits') {
    notes.push('Recommended to power actuators from an isolated regulated rail rather than MCU pins.');
  }

  return notes;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  product,
  allProducts = [],
  cartItems = [],
  categoryDisplayName,
  categoryLabels = {},
  wishlistIds = [],
  restockWatchedIds = [],
  isWishlisted,
  defaultEmail,
  watchedAlert,
  watchedRestock,
  browserNotifCapability,
  browserRestockEnabled = false,
  user = null,
  userOrders = [],
  language = 'en',
  zIndexClass = 'z-50',
  onClose,
  onOpenAuth,
  onToggleWishlist,
  onAddToCart,
  onBuyNow,
  onSelectProduct,
  onSubscribePriceDrop,
  onSubscribeRestock,
  onEnableBrowserRestock,
  voiceCommand = null,
}) => {
  const [qty, setQty] = useState(1);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState<string | undefined>(undefined);
  const [mediaTab, setMediaTab] = useState<'image' | 'video'>('image');
  const [isHoverZooming, setIsHoverZooming] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [zoomLightboxOpen, setZoomLightboxOpen] = useState(false);
  const [lightboxScale, setLightboxScale] = useState(1.5);
  const [lightboxPan, setLightboxPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [engineeringTab, setEngineeringTab] = useState<'specs' | 'datasheet' | 'reviews'>('specs');
  const [etaZone, setEtaZone] = useState<string>('Dhaka Metro');
  const [etaCourier, setEtaCourier] = useState<CourierPartner>('Steadfast');
  const [reviewsList, setReviewsList] = useState<ProductReview[]>([]);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewTitle, setReviewTitle] = useState<string>('');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewPhotoUrl, setReviewPhotoUrl] = useState<string>('');
  const [reviewBusy, setReviewBusy] = useState<boolean>(false);
  const [reviewMsg, setReviewMsg] = useState<string>('');
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [alertEmail, setAlertEmail] = useState('');
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertError, setAlertError] = useState('');
  const [alertSuccess, setAlertSuccess] = useState('');
  const [restockOpen, setRestockOpen] = useState(false);
  const [restockEmail, setRestockEmail] = useState('');
  const [restockBusy, setRestockBusy] = useState(false);
  const [restockError, setRestockError] = useState('');
  const [restockSuccess, setRestockSuccess] = useState('');
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [bundleAdded, setBundleAdded] = useState(false);
  const [showBulkTiers, setShowBulkTiers] = useState(false);
  const [showDeliveryEstimator, setShowDeliveryEstimator] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const engineeringTabsRef = useRef<HTMLDivElement | null>(null);
  const lastHandledVoiceCmdSeqRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  const scheduleTimer = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  };

  const clearScheduledTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearScheduledTimers();
  }, []);

  const resolvedVideo = useMemo(
    () => resolveProductVideo(product?.videoUrl),
    [product?.videoUrl]
  );

  const galleryOptions = useMemo(
    () => (product ? getProductGalleryOptions(product) : []),
    [product]
  );

  useEffect(() => {
    clearScheduledTimers();
    if (product) {
      playModalOpenSound();
      setQty(1);
      setSelectedImageIndex(0);
      setSelectedVariant(product.variants?.[0]);
      setMediaTab('image');
      setIsHoverZooming(false);
      setZoomLightboxOpen(false);
      setLightboxScale(1.5);
      setLightboxPan({ x: 0, y: 0 });
      setEngineeringTab('specs');
      setReviewMsg('');
      setReviewTitle('');
      setReviewComment('');
      setReviewPhotoUrl('');
      setNotifyOpen(false);
      setAlertError('');
      setAlertSuccess('');
      setRestockOpen(product.stock <= 0);
      setRestockError('');
      setRestockSuccess('');
      setBundleAdded(false);
      setShowBulkTiers(false);
      setShowDeliveryEstimator(false);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    }
  }, [product?.id]);

  const productOpen = Boolean(product);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const zoomLightboxOpenRef = useRef(zoomLightboxOpen);
  zoomLightboxOpenRef.current = zoomLightboxOpen;

  useEffect(() => {
    if (!productOpen) return;
    const releaseLock = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !zoomLightboxOpenRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseLock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [productOpen]);

  useEffect(() => {
    if (selectedImageIndex >= galleryOptions.length && galleryOptions.length > 0) {
      setSelectedImageIndex(0);
    }
  }, [galleryOptions.length, selectedImageIndex]);

  useEffect(() => {
    if (!zoomLightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomLightboxOpen(false);
      } else if (e.key === 'ArrowRight' && galleryOptions.length > 1) {
        setSelectedImageIndex((prev) => (prev + 1) % galleryOptions.length);
        setLightboxPan({ x: 0, y: 0 });
      } else if (e.key === 'ArrowLeft' && galleryOptions.length > 1) {
        setSelectedImageIndex((prev) => (prev - 1 + galleryOptions.length) % galleryOptions.length);
        setLightboxPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomLightboxOpen, galleryOptions.length]);

  useEffect(() => {
    if (!product?.id) {
      setReviewsList([]);
      return;
    }
    const unsub = subscribeProductReviews(
      product.id,
      (list) => setReviewsList(list),
      () => setReviewsList([])
    );
    return () => unsub();
  }, [product?.id]);

  useEffect(() => {
    if (product) {
      setAlertEmail(watchedAlert?.email || defaultEmail || '');
      setRestockEmail(watchedRestock?.email || defaultEmail || '');
    }
  }, [product?.id, defaultEmail, watchedAlert?.email, watchedRestock?.email]);

  const selectionModeActive = Boolean(product && isImageSelectionActive(product));
  const safeImageIndex =
    galleryOptions.length > 0 ? Math.min(selectedImageIndex, galleryOptions.length - 1) : 0;
  const activeImageOption = galleryOptions[safeImageIndex] ?? null;
  const activeImageUrl = activeImageOption?.imageUrl || product?.imageUrl;
  const activeBasePrice = product
    ? getOptionEffectivePrice(product, activeImageOption)
    : 0;
  const activeOriginalPrice = product
    ? getOptionOriginalPrice(product, activeImageOption)
    : undefined;
  const activeSelectionLabel =
    selectionModeActive && activeImageOption
      ? getSelectionOptionDisplayLabel(activeImageOption, safeImageIndex)
      : undefined;

  const activeTextVariant = selectedVariant ?? product?.variants?.[0];
  const activeVariant = combineCartVariant(activeSelectionLabel, activeTextVariant);

  const currentVariantInCartQty = useMemo(() => {
    if (!product) return 0;
    return (
      cartItems.find(
        (item) => item.product.id === product.id && item.variant === activeVariant
      )?.quantity ?? 0
    );
  }, [cartItems, product, activeVariant]);

  const remainingForModal = product
    ? Math.max(0, product.stock - currentVariantInCartQty)
    : 0;
  const maxSelectableModalQty = remainingForModal > 0 ? remainingForModal : 1;

  useEffect(() => {
    if (product && product.stock > 0 && qty > maxSelectableModalQty) {
      setQty(maxSelectableModalQty);
    }
  }, [product?.stock, maxSelectableModalQty, qty]);

  useEffect(() => {
    if (!product || !voiceCommand || voiceCommand.seq <= lastHandledVoiceCmdSeqRef.current) {
      return;
    }
    lastHandledVoiceCmdSeqRef.current = voiceCommand.seq;

    if (voiceCommand.variant) {
      const needle = voiceCommand.variant.trim().toLowerCase();
      if (needle) {
        if (product.variants && product.variants.length > 0) {
          const matchedVariant =
            product.variants.find((v) => v.toLowerCase() === needle) ||
            product.variants.find((v) => v.toLowerCase().includes(needle)) ||
            product.variants.find((v) => needle.includes(v.toLowerCase()));
          if (matchedVariant) {
            setSelectedVariant(matchedVariant);
          }
        }
        if (galleryOptions.length > 0) {
          const matchedOptIdx = galleryOptions.findIndex((opt, idx) => {
            const label = getSelectionOptionDisplayLabel(opt, idx).toLowerCase();
            const raw = (opt.label || '').toLowerCase();
            return (
              label === needle ||
              label.includes(needle) ||
              needle.includes(label) ||
              (raw && (raw === needle || raw.includes(needle)))
            );
          });
          if (matchedOptIdx >= 0) {
            setMediaTab('image');
            setSelectedImageIndex(matchedOptIdx);
          }
        }
      }
    }

    if (typeof voiceCommand.quantity === 'number' && Number.isFinite(voiceCommand.quantity) && product.stock > 0) {
      const targetQty = Math.max(1, Math.min(maxSelectableModalQty, Math.round(voiceCommand.quantity)));
      setQty(targetQty);
    }

    if (
      voiceCommand.tab === 'specs' ||
      voiceCommand.tab === 'datasheet' ||
      voiceCommand.tab === 'reviews'
    ) {
      setEngineeringTab(voiceCommand.tab);
      window.setTimeout(() => {
        engineeringTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [voiceCommand, product, galleryOptions, maxSelectableModalQty]);

  const smartCompanions = useMemo(() => {
    if (!product || allProducts.length === 0) return [];
    return getSmartCompatibleAccessories(product, allProducts);
  }, [product, allProducts]);

  const relatedAndPaired = useMemo(() => {
    if (!product || allProducts.length === 0) return { related: [] as Product[], paired: [] as Product[] };
    const others = allProducts.filter((p) => p.id !== product.id && p.stock > 0);
    const sameCat = others.filter((p) => p.category === product.category).slice(0, 3);
    const complementary = smartCompanions.map((c) => c.product).slice(0, 3);
    return {
      related: sameCat.length > 0 ? sameCat : others.slice(0, 3),
      paired: complementary.length > 0 ? complementary : others.filter((p) => p.category !== product.category).slice(0, 3),
    };
  }, [product, allProducts, smartCompanions]);

  if (!product) return null;

  const isOutOfStock = product.stock <= 0;
  const isAtCartLimit = !isOutOfStock && remainingForModal === 0;
  const hasDiscount = Boolean(activeOriginalPrice && activeOriginalPrice > activeBasePrice);
  const discountPct =
    hasDiscount && activeOriginalPrice
      ? Math.round(((activeOriginalPrice - activeBasePrice) / activeOriginalPrice) * 100)
      : null;

  const compatibilityNotes = getCompatibilitySummary(product);
  const datasheet = getProductPinoutAndDatasheet(product);
  const deliveryQuote = getZoneDeliveryQuote(etaZone, etaCourier);
  const bulkDiscountPct = getBulkDiscountPercent(qty);
  const activeUnitPrice = getBulkUnitPrice(activeBasePrice, qty);
  const cartProductPayload: Product = {
    ...product,
    price: activeBasePrice,
    originalPrice: activeOriginalPrice,
    imageUrl: activeImageUrl || product.imageUrl,
  };
  const verifiedBuyerForProduct = Boolean(
    user &&
      userOrders.some((ord) =>
        ord.items.some((item) => item.productId === product.id || item.sku === product.sku)
      )
  );

  const handleCompressReviewPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      file.type.toLowerCase() === 'image/svg+xml' ||
      file.name.toLowerCase().endsWith('.svg')
    ) {
      setReviewMsg('SVG images are not allowed. Please attach a PNG, JPG, or WebP photo.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        setReviewPhotoUrl(compressed);
      };
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth?.();
      return;
    }
    if (reviewTitle.trim().length < 2 || reviewComment.trim().length < 4) {
      setReviewMsg('Please enter a short review title and feedback.');
      return;
    }
    setReviewBusy(true);
    setReviewMsg('');
    try {
      await submitProductReview({
        productId: product.id,
        authorName: user.displayName || user.email?.split('@')[0] || 'Maker',
        rating: reviewRating,
        title: reviewTitle,
        comment: reviewComment,
        buildPhotoUrl: reviewPhotoUrl || undefined,
        verifiedPurchase: verifiedBuyerForProduct,
      });
      setReviewTitle('');
      setReviewComment('');
      setReviewPhotoUrl('');
      setReviewRating(5);
      setReviewMsg('Review published with live community feed.');
      playSuccessSound();
    } catch (err) {
      setReviewMsg(err instanceof Error ? err.message : 'Unable to post review.');
      playErrorSound();
    } finally {
      setReviewBusy(false);
    }
  };

  const pairedTotal = relatedAndPaired.paired.reduce((sum, item) => sum + item.price, 0);

  const modalCartQtyByProductId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cartItems) {
      map[item.product.id] = (map[item.product.id] ?? 0) + item.quantity;
    }
    return map;
  }, [cartItems]);

  const handleAddAllPaired = () => {
    if (relatedAndPaired.paired.length === 0) return;
    let addedCount = 0;
    relatedAndPaired.paired.forEach((item) => {
      const res = onAddToCart(item, 1, undefined, true);
      if (!res || res.addedQty > 0) {
        addedCount += 1;
      }
    });
    if (addedCount > 0) {
      playAddToCartSound();
      setBundleAdded(true);
      scheduleTimer(() => {
        setBundleAdded(false);
      }, 1600);
    } else {
      playErrorSound();
    }
  };

  const handlePriceDropSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubscribePriceDrop || alertBusy) return;
    const trimmed = alertEmail.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      playErrorSound();
      setAlertError('Please enter a valid email address.');
      return;
    }

    setAlertBusy(true);
    setAlertError('');
    setAlertSuccess('');
    try {
      await onSubscribePriceDrop(product, trimmed);
      playSuccessSound();
      setAlertSuccess(
        `Price alert active for ${trimmed}. You'll be notified if ${product.name} drops below ৳${product.price.toLocaleString('en-IN')}.`
      );
      setNotifyOpen(false);
    } catch (err) {
      console.error('Price alert subscription error:', err);
      playErrorSound();
      setAlertError('Could not save price alert right now. Please try again.');
    } finally {
      setAlertBusy(false);
    }
  };

  const handleRestockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubscribeRestock || restockBusy) return;
    const trimmed = restockEmail.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      playErrorSound();
      setRestockError('Please enter a valid email address.');
      return;
    }

    setRestockBusy(true);
    setRestockError('');
    setRestockSuccess('');
    try {
      await onSubscribeRestock(product, trimmed);
      playRestockBellSound();
      setRestockSuccess(
        `Restock alert active for ${trimmed}. You'll receive a dashboard & email notification when ${product.name} is back in stock.`
      );
      setRestockOpen(false);
    } catch (err) {
      console.error('Restock alert subscription error:', err);
      playErrorSound();
      setRestockError('Could not save restock alert right now. Please try again.');
    } finally {
      setRestockBusy(false);
    }
  };

  const cleanMobileDescription = (product.shortDesc || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .trim();

  const deliveryEtaPanel = (
    <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5 text-xs text-[#64748B]">
      <div className="grid grid-cols-2 gap-2">
        <select
          value={etaZone}
          onChange={(e) => setEtaZone(e.target.value)}
          aria-label="Select Bangladesh District"
          className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-2.5 py-2 text-base sm:text-[11px] font-medium text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#087BFF]/30"
        >
          {BD_DELIVERY_ZONES.map((z) => (
            <option key={z.id} value={z.name}>
              {z.name} (৳{z.fee})
            </option>
          ))}
        </select>
        <select
          value={etaCourier}
          onChange={(e) => setEtaCourier(e.target.value as CourierPartner)}
          aria-label="Select Courier Partner"
          className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-2.5 py-2 text-base sm:text-[11px] font-medium text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#087BFF]/30"
        >
          {COURIER_PARTNERS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>{deliveryQuote.dispatchNote}</span>
        <span className="inline-flex items-center gap-1 text-[#071A3D] font-medium">
          <ShieldCheck className="w-3.5 h-3.5 text-[#0D9488]" />
          <span>{t(language, 'product.warrantyBadge')}</span>
        </span>
      </div>
    </div>
  );

  const whatsAppOrderUrl = `https://wa.me/8801624987366?text=${encodeURIComponent(
    `Hello Robotera BD, I want to order ${product.name} (${product.sku})${
      activeVariant ? ` — ${activeVariant}` : ''
    } x${isOutOfStock ? 1 : qty} (৳${activeUnitPrice.toLocaleString('en-IN')}).`
  )}`;
  const earnedMakerPoints = Math.max(1, Math.round(activeUnitPrice / 100));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      className={`animate-fade-in fixed inset-0 ${zIndexClass} w-full h-[100dvh] bg-[#F4F6FA] flex flex-col overflow-hidden`}
    >
      {/* Full-Width Top Navigation & Breadcrumb Bar */}
      <header className="w-full bg-white border-b border-slate-200/80 shrink-0">
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 md:py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="motion-press inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#F4F6FA] hover:bg-[#071A3D] text-[#071A3D] hover:text-white border border-slate-200/90 text-xs font-semibold shrink-0 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span>Back</span>
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#64748B] min-w-0">
              <button
                type="button"
                onClick={onClose}
                className="hidden sm:inline hover:text-[#071A3D] transition-colors shrink-0 cursor-pointer"
              >
                Home
              </button>
              <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-300 shrink-0" />
              <span className="font-medium text-[#087BFF] truncate shrink-0 max-w-[140px] sm:max-w-xs">
                {categoryDisplayName || product.categoryLabel}
              </span>
              <ChevronRight className="hidden md:inline w-3.5 h-3.5 text-slate-300 shrink-0" />
              <span className="hidden md:inline text-[#071A3D] font-medium truncate">
                {product.name}
              </span>
            </nav>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#64748B] hover:text-[#071A3D] hover:bg-[#F4F6FA] shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden"
      >
        <div className="w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-10 py-4 sm:py-7 lg:py-8 pb-8 space-y-5 lg:space-y-8">
          {/* Primary 2-Column Full-Screen Product Showcase */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
            {/* Left Column: Clean Framed White Gallery Card + Bottom Thumbnails */}
            <div className="lg:col-span-6 lg:sticky lg:top-6 space-y-3.5">
              {resolvedVideo && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-white border border-slate-200/80 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setMediaTab('image');
                    }}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      mediaTab === 'image'
                        ? 'bg-[#071A3D] text-white'
                        : 'text-[#64748B] hover:text-[#071A3D]'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setMediaTab('video');
                    }}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      mediaTab === 'video'
                        ? 'bg-[#071A3D] text-white'
                        : 'text-[#64748B] hover:text-[#071A3D]'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Demo</span>
                  </button>
                </div>
              )}

              {mediaTab === 'video' && resolvedVideo ? (
                <div key="video-stage" className="animate-catalog-morph rounded-2xl border border-slate-200/90 overflow-hidden bg-slate-950 shadow-sm">
                  {resolvedVideo.kind === 'iframe' ? (
                    <div className="aspect-video w-full">
                      <iframe
                        src={resolvedVideo.embedUrl}
                        title={`${product.name} demonstration video`}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        className="w-full h-full border-0"
                      />
                    </div>
                  ) : resolvedVideo.kind === 'video' ? (
                    <div className="aspect-video w-full bg-black">
                      <video
                        src={resolvedVideo.src}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="aspect-video w-full p-5 flex flex-col items-center justify-center text-center bg-[#071A3B] text-white space-y-3">
                      <div className="w-12 h-12 rounded-full bg-[#087BFF] flex items-center justify-center">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold">Product Video Demo</p>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Watch this hardware demonstration in your player
                        </p>
                      </div>
                      {sanitizeSafeExternalHref(resolvedVideo.originalUrl) && (
                        <a
                          href={sanitizeSafeExternalHref(resolvedVideo.originalUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-[#071A3B] text-xs font-bold hover:bg-blue-50 transition-colors"
                        >
                          <span>Open Demo Video</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-5 shadow-[0_6px_24px_-14px_rgba(7,26,61,0.12)]">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="font-mono text-[11px] font-bold text-[#087BFF]">
                      {product.sku}
                    </span>
                    {discountPct && discountPct > 0 && !isOutOfStock && (
                      <span className="font-mono text-[11px] font-extrabold text-[#071A3D] bg-[#FDE047] px-2 py-0.5 rounded-md tabular-nums">
                        -{discountPct}%
                      </span>
                    )}
                  </div>

                  <div
                    onMouseEnter={() => {
                      if (activeImageUrl) setIsHoverZooming(true);
                    }}
                    onMouseLeave={() => {
                      setIsHoverZooming(false);
                      setZoomOrigin({ x: 50, y: 50 });
                    }}
                    onMouseMove={(e) => {
                      if (!activeImageUrl) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
                      const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
                      setZoomOrigin({ x, y });
                    }}
                    onClick={() => {
                      if (activeImageUrl) {
                        playTapSound();
                        setLightboxScale(1.6);
                        setLightboxPan({ x: 0, y: 0 });
                        setZoomLightboxOpen(true);
                      }
                    }}
                    className={`group bg-[#F8FAFC] rounded-xl border border-slate-100 ${
                      activeImageUrl
                        ? 'p-3.5 sm:p-6 min-h-[210px] sm:min-h-[340px] lg:min-h-[440px] cursor-zoom-in'
                        : 'p-5 sm:p-6 aspect-square'
                    } flex items-center justify-center relative overflow-hidden`}
                  >
                    <div
                      key={`pdp-img-${safeImageIndex}`}
                      style={
                        activeImageUrl && isHoverZooming
                          ? {
                              transform: 'scale(2.1)',
                              transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                            }
                          : undefined
                      }
                      className="animate-media-flip w-full h-full flex items-center justify-center transition-transform duration-150 ease-out"
                    >
                      <HardwareArtwork
                        kind={product.artwork}
                        imageUrl={activeImageUrl}
                        alt={
                          activeSelectionLabel
                            ? `${product.name} — ${activeSelectionLabel}`
                            : product.name
                        }
                        fit="contain"
                        className={
                          activeImageUrl
                            ? 'w-full h-auto max-h-[240px] sm:max-h-[320px] lg:max-h-[420px]'
                            : 'w-full h-full'
                        }
                      />
                    </div>

                    {/* Photo Index Counter Bottom Left (Like Reference 1/5) */}
                    {galleryOptions.length > 0 && (
                      <span className="pointer-events-none absolute bottom-3 left-3 z-10 px-2 py-0.5 rounded-md bg-[#071A3D]/85 text-white font-mono text-[10.5px] font-bold tabular-nums">
                        {safeImageIndex + 1}/{galleryOptions.length}
                      </span>
                    )}

                    {/* Clean Zoom Pill Bottom Right */}
                    {activeImageUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTapSound();
                          setLightboxScale(1.75);
                          setLightboxPan({ x: 0, y: 0 });
                          setZoomLightboxOpen(true);
                        }}
                        aria-label="Open full-screen zoom viewer"
                        className="motion-press absolute bottom-3 right-3 z-10 h-8 px-2.5 rounded-lg bg-white/95 hover:bg-[#071A3D] text-[#071A3D] hover:text-white border border-slate-200/90 inline-flex items-center gap-1.5 text-[11px] font-semibold shadow-xs transition-colors cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Zoom</span>
                      </button>
                    )}

                    {galleryOptions.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playStepTickSound(false);
                            setSelectedImageIndex(
                              (prev) => (prev - 1 + galleryOptions.length) % galleryOptions.length
                            );
                          }}
                          aria-label="Previous product photo"
                          className="absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 z-10 w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-white/95 hover:bg-[#071A3D] text-[#071A3D] hover:text-white border border-slate-200 flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playStepTickSound(true);
                            setSelectedImageIndex((prev) => (prev + 1) % galleryOptions.length);
                          }}
                          aria-label="Next product photo"
                          className="absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2 z-10 w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-white/95 hover:bg-[#071A3D] text-[#071A3D] hover:text-white border border-slate-200 flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Crisp Thumbnail Row */}
              {(galleryOptions.length > 1 || resolvedVideo) && (
                <div
                  role="tablist"
                  aria-label="Product media gallery"
                  className="flex items-center gap-2 overflow-x-auto pb-0.5"
                >
                  {galleryOptions.map((opt, idx) => {
                    const isThumbSelected = mediaTab === 'image' && idx === safeImageIndex;
                    const optPrice = getOptionEffectivePrice(product, opt);
                    const optLabel = getSelectionOptionDisplayLabel(opt, idx);
                    return (
                      <button
                        key={opt.id || idx}
                        type="button"
                        role="tab"
                        aria-selected={isThumbSelected}
                        onClick={() => {
                          playTapSound();
                          setMediaTab('image');
                          setSelectedImageIndex(idx);
                        }}
                        className={`motion-press shrink-0 w-16 p-1 rounded-xl border text-center transition-all cursor-pointer ${
                          isThumbSelected
                            ? 'bg-white border-[#071A3D] ring-1 ring-[#071A3D]'
                            : 'bg-white border-slate-200/90 hover:border-slate-300'
                        }`}
                      >
                        <div className="w-full aspect-square rounded-lg bg-[#F8FAFC] p-0.5 flex items-center justify-center overflow-hidden">
                          <img
                            src={opt.imageUrl}
                            alt={`${product.name} ${optLabel}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        {selectionModeActive && (
                          <p className="mt-1 font-mono text-[9.5px] font-bold text-[#071A3D] truncate tabular-nums">
                            ৳{optPrice.toLocaleString('en-IN')}
                          </p>
                        )}
                      </button>
                    );
                  })}

                  {resolvedVideo && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mediaTab === 'video'}
                      onClick={() => {
                        playTapSound();
                        setMediaTab('video');
                      }}
                      className={`motion-press shrink-0 w-16 p-1 rounded-xl border text-center transition-all cursor-pointer ${
                        mediaTab === 'video'
                          ? 'bg-[#071A3D] border-[#071A3D] text-white'
                          : 'bg-white border-slate-200/90 text-[#071A3D] hover:border-[#071A3D]'
                      }`}
                    >
                      <div className="w-full aspect-square rounded-lg bg-[#071A3D] flex items-center justify-center text-white">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Clean Editorial Title + Dark-Framed Purchase Card */}
            <div className="lg:col-span-6 flex flex-col min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span className="font-mono font-bold text-[#087BFF]">{product.sku}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <strong className="text-[#071A3D] tabular-nums">{product.rating.toFixed(1)}</strong>
                  <span className="tabular-nums">({product.reviews})</span>
                </span>
              </div>

              <h2
                id="pdp-title"
                className="mt-1.5 font-hero text-xl sm:text-[28px] font-extrabold text-[#071A3D] leading-[1.18] tracking-tight"
              >
                {product.name}
              </h2>

              <p className="mt-2.5 text-[13.5px] sm:text-sm text-[#475569] leading-relaxed">
                {cleanMobileDescription}
              </p>

              {/* Framed Purchase Box (Inspired by PC Reference Screenshot) */}
              <div className="mt-4 rounded-2xl border-[1.5px] border-[#071A3D] bg-white p-4 sm:p-5 space-y-3.5 shadow-[0_8px_24px_-14px_rgba(7,26,61,0.16)]">
                {/* Yellow Price Badge + Strikethrough */}
                <div className="flex items-center gap-3 flex-wrap">
                  <span
                    key={`${safeImageIndex}-${activeUnitPrice}`}
                    className="animate-price-flash inline-block font-mono text-2xl sm:text-[26px] font-extrabold text-[#071A3D] bg-[#FDE047] px-2.5 py-0.5 rounded-md -rotate-1 shadow-xs tabular-nums"
                  >
                    ৳{activeUnitPrice.toLocaleString('en-IN')}
                  </span>

                  {(hasDiscount && activeOriginalPrice) || bulkDiscountPct > 0 ? (
                    <span className="font-mono text-sm text-slate-400 line-through tabular-nums">
                      ৳
                      {(bulkDiscountPct > 0
                        ? activeBasePrice
                        : activeOriginalPrice ?? activeBasePrice
                      ).toLocaleString('en-IN')}
                    </span>
                  ) : null}

                  {bulkDiscountPct > 0 && (
                    <span className="font-mono text-[11px] font-extrabold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md tabular-nums">
                      BULK -{bulkDiscountPct}%
                    </span>
                  )}

                  {activeSelectionLabel && (
                    <span className="text-xs font-semibold text-[#087BFF]">
                      · {activeSelectionLabel}
                    </span>
                  )}
                </div>

                {/* Stock Dot + Maker Reward Points */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isOutOfStock
                          ? 'bg-red-500'
                          : product.stock <= 5
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                    />
                    <span
                      className={
                        isOutOfStock
                          ? 'text-red-600'
                          : product.stock <= 5
                          ? 'text-amber-700 tabular-nums'
                          : 'text-[#0F766E] tabular-nums'
                      }
                    >
                      {isOutOfStock
                        ? 'Out of stock'
                        : product.stock <= 5
                        ? `Only ${product.stock} left in stock`
                        : `In stock (${product.stock} units)`}
                    </span>
                  </div>

                  {!isOutOfStock && (
                    <p className="text-[#475569] flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#FF7A00] shrink-0" />
                      <span>
                        Earn <strong className="text-[#071A3D]">{earnedMakerPoints} Maker points</strong> with this order
                      </span>
                    </p>
                  )}
                </div>

                {/* Selectable Image Options (If Selection Mode ON) */}
                {selectionModeActive && (
                  <div className="pt-1">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <p className="text-xs font-semibold text-[#071A3D]">
                        Option: <span className="text-[#087BFF]">{activeSelectionLabel}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {galleryOptions.map((opt, idx) => {
                        const isChosen = idx === safeImageIndex;
                        const optPrice = getOptionEffectivePrice(product, opt);
                        const optLabel = getSelectionOptionDisplayLabel(opt, idx);
                        return (
                          <button
                            key={opt.id || idx}
                            type="button"
                            onClick={() => {
                              playTapSound();
                              setMediaTab('image');
                              setSelectedImageIndex(idx);
                            }}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isChosen
                                ? 'bg-[#F3F7FC] border-[#071A3D] ring-1 ring-[#071A3D]'
                                : 'bg-white border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <img
                              src={opt.imageUrl}
                              alt={optLabel}
                              referrerPolicy="no-referrer"
                              className="w-6 h-6 rounded object-contain bg-white"
                            />
                            <span className="text-xs font-semibold text-[#071A3D]">{optLabel}</span>
                            <span className="font-mono text-[10.5px] font-bold text-[#087BFF] tabular-nums">
                              ৳{optPrice.toLocaleString('en-IN')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Text Variant Selector Pills (Like Reference Colour Selector) */}
                {product.variants && product.variants.length > 0 && (
                  <div className="pt-0.5">
                    <p className="text-xs text-[#64748B] mb-1.5">
                      Configuration: <strong className="text-[#071A3D]">{selectedVariant}</strong>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {product.variants.map((variant) => {
                        const active = selectedVariant === variant;
                        return (
                          <button
                            key={variant}
                            type="button"
                            onClick={() => {
                              playTapSound();
                              setSelectedVariant(variant);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                              active
                                ? 'bg-white border-[#071A3D] ring-1 ring-[#071A3D] text-[#071A3D]'
                                : 'bg-[#F8FAFC] border-slate-200 text-[#475569] hover:border-slate-300'
                            }`}
                          >
                            {variant}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Row 1: Quantity Stepper + Dark Add to Cart */}
                <div className="flex items-center gap-2.5 pt-1">
                  <div className="flex items-center border border-slate-300 rounded-xl bg-white h-11 shrink-0">
                    <button
                      type="button"
                      disabled={isOutOfStock || isAtCartLimit || qty <= 1}
                      onClick={() => {
                        playStepTickSound(false);
                        setQty((prev) => Math.max(1, prev - 1));
                      }}
                      aria-label="Decrease quantity"
                      className="motion-press w-9 h-full flex items-center justify-center text-[#64748B] hover:text-[#071A3D] disabled:opacity-35 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span
                      key={qty}
                      className="animate-qty-pop w-8 text-center font-mono text-sm font-bold text-[#071A3D] tabular-nums"
                    >
                      {isOutOfStock || isAtCartLimit ? 0 : qty}
                    </span>
                    <button
                      type="button"
                      disabled={isOutOfStock || isAtCartLimit || qty >= maxSelectableModalQty}
                      onClick={() => {
                        playStepTickSound(true);
                        setQty((prev) => Math.min(maxSelectableModalQty, prev + 1));
                      }}
                      aria-label="Increase quantity"
                      className="motion-press w-9 h-full flex items-center justify-center text-[#64748B] hover:text-[#071A3D] disabled:opacity-35 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => {
                      if (isOutOfStock) return;
                      const requested = isAtCartLimit
                        ? 1
                        : Math.min(qty, maxSelectableModalQty);
                      const res = onAddToCart(cartProductPayload, requested, activeVariant);
                      if (!res || res.addedQty > 0) {
                        onClose();
                      }
                    }}
                    className={`motion-press cta-sheen flex-1 min-w-0 h-11 px-4 rounded-xl transition-all disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                      isOutOfStock
                        ? ''
                        : isAtCartLimit
                        ? 'bg-slate-100 hover:bg-slate-200 text-[#071A3D]'
                        : 'bg-[#071A3D] hover:bg-[#0B2350] text-white'
                    }`}
                  >
                    {isAtCartLimit ? (
                      <>
                        <Check className="w-4 h-4 shrink-0 text-[#087BFF]" />
                        <span className="truncate">Max in Cart ({currentVariantInCartQty})</span>
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="w-4 h-4 shrink-0" />
                        <span className="truncate">{isOutOfStock ? 'Out of Stock' : 'Add to cart'}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Row 2: Full-Width Vibrant Orange Buy Now CTA */}
                {onBuyNow && !isOutOfStock && (
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      const requested = isAtCartLimit
                        ? 1
                        : Math.min(qty, maxSelectableModalQty);
                      onBuyNow(cartProductPayload, requested, activeVariant);
                    }}
                    className="motion-press cta-sheen w-full h-11 rounded-xl bg-[#FF7A00] hover:bg-[#E06800] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_8px_20px_-8px_rgba(255,122,0,0.55)] transition-colors cursor-pointer"
                  >
                    <span>Buy now</span>
                  </button>
                )}

                {/* Row 3: Save to Wishlist + Order on WhatsApp (WhatsApp order disabled when Out of Stock) */}
                <div className={isOutOfStock ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-2 gap-2.5'}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isWishlisted) {
                        setHeartBurstKey((k) => k + 1);
                      }
                      onToggleWishlist(product.id);
                    }}
                    className={`group/heart motion-press relative h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      isWishlisted
                        ? 'bg-[#071A3D] border-[#071A3D] text-white'
                        : 'bg-white border-slate-300 text-[#071A3D] hover:border-[#071A3D]'
                    }`}
                  >
                    {heartBurstKey > 0 && isWishlisted && (
                      <span
                        key={heartBurstKey}
                        aria-hidden="true"
                        className="animate-heart-burst pointer-events-none absolute inset-0 rounded-xl border-2 border-[#087BFF]"
                      />
                    )}
                    <Heart className={`icon-hover-beat w-3.5 h-3.5 ${isWishlisted ? 'fill-current animate-icon-pop' : ''}`} />
                    <span className="truncate">{isWishlisted ? 'Saved' : 'Save item'}</span>
                  </button>

                  {!isOutOfStock && (
                    <a
                      href={whatsAppOrderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="motion-press h-10 px-3 rounded-xl border border-slate-300 bg-white hover:border-[#16A34A] hover:text-[#15803D] text-xs font-semibold text-[#071A3D] inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                      <span className="truncate">Order on WhatsApp</span>
                    </a>
                  )}
                </div>

                {/* Out of Stock Alerts */}
                {isOutOfStock && (
                  <div className="pt-1 space-y-2">
                    {onEnableBrowserRestock &&
                      browserNotifCapability?.supported &&
                      browserNotifCapability.permission !== 'denied' && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isWishlisted) {
                              setHeartBurstKey((k) => k + 1);
                              onToggleWishlist(product.id);
                            }
                            if (
                              !browserRestockEnabled ||
                              browserNotifCapability.permission !== 'granted'
                            ) {
                              await onEnableBrowserRestock();
                            } else {
                              playRestockBellSound();
                            }
                          }}
                          className={`motion-press w-full h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                            isWishlisted &&
                            browserRestockEnabled &&
                            browserNotifCapability.permission === 'granted'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-[#F8FAFC] hover:bg-slate-100 border-slate-200 text-[#071A3D]'
                          }`}
                        >
                          <BellRing
                            className={`w-3.5 h-3.5 ${
                              isWishlisted &&
                              browserRestockEnabled &&
                              browserNotifCapability.permission === 'granted'
                                ? 'text-emerald-600 animate-bell-ring'
                                : 'text-[#087BFF]'
                            }`}
                          />
                          <span>
                            {isWishlisted &&
                            browserRestockEnabled &&
                            browserNotifCapability.permission === 'granted'
                              ? 'Browser Push Restock Alert Active'
                              : 'Enable Browser Restock Alert'}
                          </span>
                        </button>
                      )}

                    {onSubscribeRestock && (restockSuccess ? (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{restockSuccess}</span>
                      </div>
                    ) : watchedRestock && !restockOpen ? (
                      <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs text-[#071A3B] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <BellRing className="w-4 h-4 text-emerald-600 shrink-0 animate-bell-ring" />
                          <span className="truncate font-medium">
                            Restock alert active for {watchedRestock.email}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setRestockOpen(true);
                          }}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0"
                        >
                          Update email
                        </button>
                      </div>
                    ) : !restockOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setRestockOpen(true);
                        }}
                        className="w-full h-10 rounded-xl bg-[#071A3D] hover:bg-[#087BFF] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <Bell className="w-3.5 h-3.5 text-[#FDE047]" />
                        <span>Notify Me When Back in Stock</span>
                      </button>
                    ) : (
                      <form
                        onSubmit={handleRestockSubmit}
                        className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="restock-alert-email"
                            className="text-xs font-semibold text-[#071A3D] flex items-center gap-1.5 min-w-0"
                          >
                            <Bell className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
                            <span className="truncate">Email alert when restocked</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setRestockOpen(false);
                              setRestockError('');
                            }}
                            aria-label="Cancel restock alert"
                            className="text-slate-400 hover:text-slate-700 p-0.5 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            id="restock-alert-email"
                            type="email"
                            required
                            maxLength={120}
                            value={restockEmail}
                            onChange={(e) => setRestockEmail(e.target.value)}
                            placeholder="Email address"
                            className="flex-1 min-w-0 h-10 sm:h-9 px-3 rounded-lg bg-white border border-slate-200 text-base sm:text-xs text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#087BFF]"
                          />
                          <button
                            type="submit"
                            disabled={restockBusy}
                            className="h-10 sm:h-9 px-4 rounded-lg bg-[#071A3D] hover:bg-[#087BFF] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                          >
                            {restockBusy ? 'Saving...' : 'Notify Me'}
                          </button>
                        </div>

                        {restockError && (
                          <p className="text-[11px] text-red-600 font-medium">{restockError}</p>
                        )}
                      </form>
                    ))}
                  </div>
                )}
              </div>

              {/* Clean 3-Line Delivery, Warranty & Optional Bulk/Price Controls Below Framed Card */}
              <div className="mt-4 space-y-2 text-xs text-[#475569]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Cash on delivery: pay when it arrives</span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Truck className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
                    <span>
                      {etaZone} · <strong className="font-mono text-[#071A3D]">৳{deliveryQuote.fee}</strong> ({deliveryQuote.etaWindowLabel})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setShowDeliveryEstimator((v) => !v);
                    }}
                    className="text-[11px] font-semibold text-[#087BFF] hover:underline cursor-pointer"
                  >
                    {showDeliveryEstimator ? 'Hide' : 'Change zone'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RotateCcw className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                    <span className="underline decoration-slate-300 underline-offset-2">
                      7-day hardware replacement warranty
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {!isOutOfStock && (
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setShowBulkTiers((v) => !v);
                        }}
                        className="text-[11px] font-semibold text-[#071A3D] hover:text-[#087BFF] cursor-pointer"
                      >
                        {showBulkTiers ? 'Hide bulk' : 'Bulk pricing'}
                      </button>
                    )}
                    {!isOutOfStock && onSubscribePriceDrop && !notifyOpen && !alertSuccess && !watchedAlert && (
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setNotifyOpen(true);
                        }}
                        className="text-[11px] font-semibold text-[#64748B] hover:text-[#087BFF] cursor-pointer"
                      >
                        Price alert
                      </button>
                    )}
                  </div>
                </div>

                {showDeliveryEstimator && deliveryEtaPanel}

                {!isOutOfStock && showBulkTiers && (
                  <div className="pt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {BULK_PRICING_TIERS.map((tier) => {
                      const tierUnit = getBulkUnitPrice(activeBasePrice, tier.minQty);
                      const isActiveTier =
                        qty >= tier.minQty && (tier.maxQty === null || qty <= tier.maxQty);
                      return (
                        <button
                          key={tier.minQty}
                          type="button"
                          onClick={() => {
                            if (tier.minQty <= maxSelectableModalQty) {
                              playStepTickSound(true);
                              setQty(tier.minQty);
                            }
                          }}
                          className={`p-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            isActiveTier
                              ? 'bg-[#071A3D] border-[#071A3D] text-white'
                              : 'bg-white border-slate-200 text-[#071A3D] hover:border-slate-300'
                          }`}
                        >
                          <p className={`text-[10px] font-semibold ${isActiveTier ? 'text-slate-300' : 'text-slate-500'}`}>
                            {tier.maxQty ? `${tier.minQty}–${tier.maxQty} pcs` : `${tier.minQty}+ pcs`}
                          </p>
                          <p className="font-mono text-xs font-bold tabular-nums mt-0.5">
                            ৳{tierUnit.toLocaleString('en-IN')}
                            {tier.discountPercent > 0 && (
                              <span className={`ml-1 text-[10px] ${isActiveTier ? 'text-[#FDE047]' : 'text-emerald-700'}`}>
                                -{tier.discountPercent}%
                              </span>
                            )}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {!isOutOfStock && onSubscribePriceDrop && (alertSuccess ? (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{alertSuccess}</span>
                  </div>
                ) : watchedAlert && !notifyOpen ? (
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-xs text-[#071A3D] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <BellRing className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
                      <span className="truncate">
                        Price alert below ৳{watchedAlert.baselinePrice.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setNotifyOpen(true);
                      }}
                      className="text-[11px] font-semibold text-[#087BFF] hover:underline whitespace-nowrap shrink-0"
                    >
                      Update
                    </button>
                  </div>
                ) : notifyOpen ? (
                  <form
                    onSubmit={handlePriceDropSubmit}
                    className="p-3 rounded-xl bg-white border border-slate-200 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="price-drop-email"
                        className="text-xs font-semibold text-[#071A3D] flex items-center gap-1.5 min-w-0"
                      >
                        <Bell className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
                        <span className="truncate">
                          Notify if below ৳{product.price.toLocaleString('en-IN')}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifyOpen(false);
                          setAlertError('');
                        }}
                        aria-label="Cancel price alert"
                        className="text-slate-400 hover:text-slate-700 p-0.5 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        id="price-drop-email"
                        type="email"
                        required
                        maxLength={120}
                        value={alertEmail}
                        onChange={(e) => setAlertEmail(e.target.value)}
                        placeholder="Email address"
                        className="flex-1 min-w-0 h-10 sm:h-9 px-3 rounded-lg bg-[#F8FAFC] border border-slate-200 text-base sm:text-xs text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#087BFF]"
                      />
                      <button
                        type="submit"
                        disabled={alertBusy}
                        className="h-10 sm:h-9 px-3.5 rounded-lg bg-[#071A3D] hover:bg-[#087BFF] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                      >
                        {alertBusy ? 'Saving...' : 'Set Alert'}
                      </button>
                    </div>
                    {alertError && (
                      <p className="text-[11px] text-red-600 font-medium">{alertError}</p>
                    )}
                  </form>
                ) : null)}
              </div>
            </div>
          </div>

          {/* Clean Tabbed Specifications, Pinout & Reviews Card */}
          <div
            ref={engineeringTabsRef}
            className="bg-white rounded-2xl border border-slate-200/75 p-4 sm:p-6"
          >
            <div className="flex items-center gap-5 sm:gap-7 mb-5 border-b border-slate-200/80 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setEngineeringTab('specs')}
                className={`relative pb-2.5 inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  engineeringTab === 'specs'
                    ? 'text-[#071A3D]'
                    : 'text-[#64748B] hover:text-[#071A3D]'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 text-[#087BFF]" />
                <span>Specifications</span>
                {engineeringTab === 'specs' && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#087BFF]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setEngineeringTab('datasheet')}
                className={`relative pb-2.5 inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  engineeringTab === 'datasheet'
                    ? 'text-[#071A3D]'
                    : 'text-[#64748B] hover:text-[#071A3D]'
                }`}
              >
                <FileText className="w-3.5 h-3.5 text-[#087BFF]" />
                <span>Pinout &amp; Datasheet</span>
                {engineeringTab === 'datasheet' && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#087BFF]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setEngineeringTab('reviews')}
                className={`relative pb-2.5 inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  engineeringTab === 'reviews'
                    ? 'text-[#071A3D]'
                    : 'text-[#64748B] hover:text-[#071A3D]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#087BFF]" />
                <span>Reviews ({reviewsList.length})</span>
                {engineeringTab === 'reviews' && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#087BFF]" />
                )}
              </button>
            </div>

            {engineeringTab === 'specs' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                {product.specs.length > 0 && (
                  <div className="md:col-span-7">
                    <h3 className="font-display text-sm font-bold text-[#071A3B] mb-3 flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-[#0866F5]" />
                      <span>Technical Specifications</span>
                    </h3>
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-slate-200">
                          {product.specs.map((spec, idx) => (
                            <tr
                              key={spec.label}
                              className={`spec-row-hover ${idx % 2 === 0 ? 'bg-[#F5F8FC]' : 'bg-white'}`}
                            >
                              <th
                                scope="row"
                                className="px-4 py-2.5 text-left font-medium text-[#64748B] w-2/5"
                              >
                                {spec.label}
                              </th>
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#101828] break-words">
                                {spec.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className={product.specs.length > 0 ? 'md:col-span-5' : 'md:col-span-12'}>
                  <h3 className="font-display text-sm font-bold text-[#071A3B] mb-3 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#0866F5]" />
                    <span>Compatibility &amp; Integration</span>
                  </h3>
                  <ul className="bg-[#F5F8FC] rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs text-[#64748B]">
                    {compatibilityNotes.map((note, idx) => (
                      <li key={idx} className="motion-row rounded-lg px-1.5 py-1 flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0866F5] shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {engineeringTab === 'datasheet' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#071A3B]">
                      {product.sku} Interactive Pinout &amp; Electrical Limits
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">{datasheet.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadProductSpecSheet(product)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#071A3B] hover:bg-[#0866F5] text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Spec Sheet (.txt)</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#F5F8FC] border border-slate-200">
                    <span className="text-[10px] uppercase font-bold text-slate-500">Supply Voltage</span>
                    <p className="font-mono font-bold text-[#071A3B] mt-0.5">{datasheet.supplyVoltage}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F5F8FC] border border-slate-200">
                    <span className="text-[10px] uppercase font-bold text-slate-500">Logic Level</span>
                    <p className="font-mono font-bold text-[#071A3B] mt-0.5">{datasheet.logicLevel}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F5F8FC] border border-slate-200">
                    <span className="text-[10px] uppercase font-bold text-slate-500">Current Draw</span>
                    <p className="font-mono font-bold text-[#071A3B] mt-0.5">{datasheet.typicalCurrent}</p>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{datasheet.safetyWarning}</span>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-[10px] uppercase text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Pin</th>
                        <th className="px-3 py-2">Signal Name</th>
                        <th className="px-3 py-2">Function</th>
                        <th className="px-3 py-2">Voltage / Bus</th>
                        <th className="px-3 py-2">Wiring Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {datasheet.pins.map((p) => (
                        <tr key={`${p.pin}-${p.name}`} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono font-bold text-[#0866F5] whitespace-nowrap">{p.pin}</td>
                          <td className="px-3 py-2 font-semibold text-[#071A3B]">{p.name}</td>
                          <td className="px-3 py-2 text-slate-700">{p.functionName}</td>
                          <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">{p.voltage}</td>
                          <td className="px-3 py-2 text-slate-600">{p.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {engineeringTab === 'reviews' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-3">
                  {reviewsList.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#F5F8FC] border border-slate-200 text-xs text-slate-600">
                      No community build reviews posted yet for {product.sku}. Share your wiring feedback or project build photo!
                    </div>
                  ) : (
                    reviewsList.map((rev) => (
                      <div key={rev.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-xs text-[#071A3B]">{rev.authorName}</span>
                              {rev.verifiedPurchase && (
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  Verified Buyer
                                </span>
                              )}
                              <span className="inline-flex items-center text-amber-500">
                                {Array.from({ length: rev.rating }).map((_, idx) => (
                                  <Star key={idx} className="w-3 h-3 fill-amber-500" />
                                ))}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-[#071A3B] mt-1">{rev.title}</p>
                          </div>
                          {user && user.uid === rev.userId && (
                            <button
                              type="button"
                              onClick={() => deleteProductReview(rev.id)}
                              aria-label="Delete review"
                              className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{rev.comment}</p>
                        {sanitizeSafeImageUrl(rev.buildPhotoUrl) && (
                          <img
                            src={sanitizeSafeImageUrl(rev.buildPhotoUrl)}
                            alt={rev.title}
                            referrerPolicy="no-referrer"
                            className="h-32 w-auto rounded-lg border border-slate-200 object-cover mt-2"
                          />
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="lg:col-span-5">
                  <form onSubmit={handleReviewSubmit} className="p-4 rounded-xl bg-[#F5F8FC] border border-slate-200 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#071A3B]">
                      Write a Build Review
                    </h4>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((starVal) => (
                        <button
                          key={starVal}
                          type="button"
                          onClick={() => setReviewRating(starVal)}
                          className="p-1.5 sm:p-0.5 cursor-pointer"
                          aria-label={`Rate ${starVal} stars`}
                        >
                          <Star
                            className={`w-5 h-5 ${
                              starVal <= reviewRating ? 'text-amber-500 fill-amber-500' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={reviewTitle}
                      onChange={(e) => setReviewTitle(e.target.value)}
                      placeholder="Review headline"
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-base sm:text-xs bg-white"
                    />
                    <textarea
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      rows={3}
                      placeholder="Share your experience with this part..."
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-base sm:text-xs bg-white"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-[#071A3B] cursor-pointer">
                        <Camera className="w-3.5 h-3.5 text-[#0866F5]" />
                        <span>{reviewPhotoUrl ? 'Photo Attached' : 'Attach Build Photo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                          onChange={handleCompressReviewPhoto}
                          className="hidden"
                        />
                      </label>
                      {reviewPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => setReviewPhotoUrl('')}
                          className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    {reviewMsg && <p className="text-[11px] font-medium text-[#0866F5]">{reviewMsg}</p>}

                    <button
                      type="submit"
                      disabled={reviewBusy}
                      className="w-full py-2 rounded-lg bg-[#071A3B] hover:bg-[#0866F5] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {user ? (reviewBusy ? 'Publishing...' : 'Post Verified Review') : 'Sign In to Post Review'}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>

          {/* Frequently Bought Together & Related Hardware (Clean Compact Cards) */}
          {(relatedAndPaired.paired.length > 0 || relatedAndPaired.related.length > 0) && (
            <div className="space-y-4">
              {relatedAndPaired.paired.length > 0 && (
                <section aria-label="Compatible Accessories" className="bg-white rounded-2xl border border-slate-200/75 p-4 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h3 className="font-hero text-sm sm:text-[15px] font-bold text-[#071A3D] tracking-tight">
                        Works With This
                      </h3>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Compatible hardware &amp; power accessories
                      </p>
                    </div>
                    {relatedAndPaired.paired.length > 1 && (
                      <button
                        type="button"
                        onClick={handleAddAllPaired}
                        className={`cta-sheen motion-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          bundleAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#071A3D] hover:bg-[#087BFF] text-white'
                        }`}
                      >
                        {bundleAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Added All</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>
                              Add All · ৳{pairedTotal.toLocaleString('en-IN')}
                            </span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                    {relatedAndPaired.paired.map((item) => (
                      <ProductCard
                        key={`pair-${item.id}`}
                        product={item}
                        compact
                        language={language}
                        categoryDisplayName={categoryLabels[item.category] || item.categoryLabel}
                        isWishlisted={wishlistIds.includes(item.id)}
                        isRestockWatched={restockWatchedIds.includes(item.id)}
                        inCartQty={modalCartQtyByProductId[item.id] ?? 0}
                        onToggleWishlist={onToggleWishlist}
                        onAddToCart={onAddToCart}
                        onBuyNow={onBuyNow}
                        onOpenDetail={(nextProd) => onSelectProduct?.(nextProd)}
                        onRequestRestockAlert={(nextProd) => onSelectProduct?.(nextProd)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {relatedAndPaired.related.length > 0 && (
                <section aria-label="Related Components" className="bg-white rounded-2xl border border-slate-200/75 p-4 sm:p-6">
                  <div className="flex items-center justify-between gap-3 mb-3.5">
                    <div>
                      <h3 className="font-hero text-sm sm:text-[15px] font-bold text-[#071A3D] tracking-tight">
                        Related Components
                      </h3>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Same category hardware
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                    {relatedAndPaired.related.map((item) => (
                      <ProductCard
                        key={`rel-${item.id}`}
                        product={item}
                        compact
                        language={language}
                        categoryDisplayName={categoryLabels[item.category] || item.categoryLabel}
                        isWishlisted={wishlistIds.includes(item.id)}
                        isRestockWatched={restockWatchedIds.includes(item.id)}
                        inCartQty={modalCartQtyByProductId[item.id] ?? 0}
                        onToggleWishlist={onToggleWishlist}
                        onAddToCart={onAddToCart}
                        onBuyNow={onBuyNow}
                        onOpenDetail={(nextProd) => onSelectProduct?.(nextProd)}
                        onRequestRestockAlert={(nextProd) => onSelectProduct?.(nextProd)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Sticky Bottom Purchase Bar (< 1024px) */}
      {!zoomLightboxOpen && (
        <div className="animate-drawer-up lg:hidden border-t border-slate-200/90 bg-white/[0.98] px-3.5 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] shadow-[0_-10px_28px_-12px_rgba(7,26,61,0.18)] flex items-center gap-2.5 shrink-0">
          <div className="min-w-0 pr-0.5 shrink-0 max-w-[116px]">
            <p className="font-mono text-[15px] font-extrabold text-[#071A3D] leading-none tabular-nums">
              ৳{(activeUnitPrice * (isOutOfStock || isAtCartLimit ? 1 : qty)).toLocaleString('en-IN')}
            </p>
            <p className="text-[10px] font-semibold truncate mt-1 leading-none">
              {isOutOfStock ? (
                <span className="text-red-600">Out of stock</span>
              ) : product.stock <= 5 ? (
                <span className="text-amber-700">Only {product.stock} left</span>
              ) : (
                <span className="text-[#64748B]">
                  {activeSelectionLabel || `In stock · Qty ${isAtCartLimit ? currentVariantInCartQty : qty}`}
                </span>
              )}
            </p>
          </div>

          <div className="flex-1 flex items-center gap-2 min-w-0">
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => {
                if (isOutOfStock) return;
                const requested = isAtCartLimit ? 1 : Math.min(qty, maxSelectableModalQty);
                const res = onAddToCart(cartProductPayload, requested, activeVariant);
                if (!res || res.addedQty > 0) {
                  onClose();
                }
              }}
              className={`motion-press cta-sheen flex-1 min-w-0 h-11 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:bg-slate-200 disabled:text-slate-500 ${
                isOutOfStock
                  ? ''
                  : isAtCartLimit
                  ? 'bg-slate-100 text-[#071A3D] border border-slate-200'
                  : 'bg-[#071A3D] text-white'
              }`}
            >
              {isAtCartLimit ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
                  <span className="truncate">In Cart ({currentVariantInCartQty})</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{isOutOfStock ? 'Out of Stock' : 'Add to cart'}</span>
                </>
              )}
            </button>

            {onBuyNow && !isOutOfStock && (
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  const requested = isAtCartLimit ? 1 : Math.min(qty, maxSelectableModalQty);
                  onBuyNow(cartProductPayload, requested, activeVariant);
                }}
                className="motion-press cta-sheen h-11 px-4 rounded-xl bg-[#FF7A00] hover:bg-[#E06800] text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-[0_6px_16px_-6px_rgba(255,122,0,0.55)]"
              >
                Buy now
              </button>
            )}
          </div>
        </div>
      )}

      {/* High-Resolution Product Zoom Lightbox */}
      {zoomLightboxOpen && activeImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Product image zoom viewer"
          className="fixed inset-0 z-[80] bg-[#040B1A]/95 backdrop-blur-md flex flex-col"
        >
          <div className="px-3.5 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-white shrink-0">
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{product.name}</p>
              <p className="font-mono text-[11px] text-slate-300 tabular-nums truncate">
                {galleryOptions.length > 1
                  ? `Photo ${safeImageIndex + 1} of ${galleryOptions.length}`
                  : 'Studio View'}
                {activeSelectionLabel ? ` · ${activeSelectionLabel} (৳${activeBasePrice.toLocaleString('en-IN')})` : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setLightboxScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))));
                  if (lightboxScale - 0.5 <= 1) setLightboxPan({ x: 0, y: 0 });
                }}
                aria-label="Zoom out"
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs font-bold w-12 text-center tabular-nums">
                {Math.round(lightboxScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setLightboxScale((s) => Math.min(3.5, Number((s + 0.5).toFixed(2))))}
                aria-label="Zoom in"
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLightboxScale(1);
                  setLightboxPan({ x: 0, y: 0 });
                }}
                aria-label="Reset zoom"
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomLightboxOpen(false)}
                aria-label="Close zoom viewer"
                className="ml-1 w-9 h-9 rounded-lg bg-white text-[#071A3B] hover:bg-slate-200 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.25 : -0.25;
              setLightboxScale((prev) => {
                const next = Math.min(3.5, Math.max(1, Number((prev + delta).toFixed(2))));
                if (next <= 1) setLightboxPan({ x: 0, y: 0 });
                return next;
              });
            }}
            onPointerDown={(e) => {
              if (lightboxScale <= 1) return;
              dragStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                panX: lightboxPan.x,
                panY: lightboxPan.y,
              };
            }}
            onPointerMove={(e) => {
              if (!dragStartRef.current || lightboxScale <= 1) return;
              const dx = e.clientX - dragStartRef.current.x;
              const dy = e.clientY - dragStartRef.current.y;
              setLightboxPan({
                x: dragStartRef.current.panX + dx,
                y: dragStartRef.current.panY + dy,
              });
            }}
            onPointerUp={() => {
              dragStartRef.current = null;
            }}
            onPointerLeave={() => {
              dragStartRef.current = null;
            }}
            className={`relative flex-1 overflow-hidden flex items-center justify-center p-4 sm:p-8 select-none ${
              lightboxScale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
            }`}
          >
            {galleryOptions.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedImageIndex(
                      (prev) => (prev - 1 + galleryOptions.length) % galleryOptions.length
                    );
                    setLightboxPan({ x: 0, y: 0 });
                  }}
                  aria-label="Previous zoomed photo"
                  className="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedImageIndex((prev) => (prev + 1) % galleryOptions.length);
                    setLightboxPan({ x: 0, y: 0 });
                  }}
                  aria-label="Next zoomed photo"
                  className="absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <img
              src={activeImageUrl}
              alt={product.name}
              referrerPolicy="no-referrer"
              draggable={false}
              onClick={() => {
                if (!dragStartRef.current) {
                  setLightboxScale((s) => (s < 2 ? 2 : 1));
                  if (lightboxScale >= 2) setLightboxPan({ x: 0, y: 0 });
                }
              }}
              style={{
                transform: `translate(${lightboxPan.x}px, ${lightboxPan.y}px) scale(${lightboxScale})`,
              }}
              className="max-w-full max-h-full object-contain rounded-xl bg-white p-2 shadow-2xl transition-transform duration-150 ease-out"
            />
          </div>

          {galleryOptions.length > 1 && (
            <div className="px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/10 flex items-center justify-center gap-2 overflow-x-auto shrink-0">
              {galleryOptions.map((opt, idx) => {
                const isSelected = idx === safeImageIndex;
                const optLabel = getSelectionOptionDisplayLabel(opt, idx);
                const optPrice = getOptionEffectivePrice(product, opt);
                return (
                  <button
                    key={opt.id || idx}
                    type="button"
                    onClick={() => {
                      setSelectedImageIndex(idx);
                      setLightboxPan({ x: 0, y: 0 });
                    }}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-xl border text-left transition-all shrink-0 ${
                      isSelected
                        ? 'bg-[#0866F5] border-[#00CFFF] text-white'
                        : 'bg-white/10 border-white/15 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    <img
                      src={opt.imageUrl}
                      alt={optLabel}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-md object-contain bg-white p-0.5 shrink-0"
                    />
                    {selectionModeActive && (
                      <div className="pr-1">
                        <p className="text-[11px] font-bold leading-tight">{optLabel}</p>
                        <p className="font-mono text-[10px] font-bold tabular-nums opacity-90">
                          ৳{optPrice.toLocaleString('en-IN')}
                        </p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
