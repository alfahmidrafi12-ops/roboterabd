import React, { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  BellRing,
  Bot,
  Check,
  Cog,
  Cpu,
  Eye,
  GitCompareArrows,
  Heart,
  Minus,
  Monitor,
  Package,
  Plus,
  Radar,
  Radio,
  Star,
  Wrench,
  ZoomIn,
} from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import { t } from '../lib/i18n';
import { getBulkUnitPrice } from '../lib/makerTools';
import {
  combineCartVariant,
  getOptionEffectivePrice,
  getOptionOriginalPrice,
  getProductGalleryOptions,
  getProductPriceRange,
  getSelectionOptionDisplayLabel,
  isImageSelectionActive,
} from '../lib/productMedia';
import { playStepTickSound, playTapSound } from '../lib/sound';
import { AddToCartResult, ArtworkKind, Product, StoreLanguage } from '../types/store';
import { AnimatedCartIcon } from './AnimatedCartIcon';
import { HighlightMatch } from './HighlightMatch';
import { QuickViewModal } from './QuickViewModal';

interface ProductCardProps {
  product: Product;
  categoryDisplayName?: string;
  highlightQuery?: string;
  isWishlisted: boolean;
  isRestockWatched?: boolean;
  isCompared?: boolean;
  compareLimitReached?: boolean;
  inCartQty?: number;
  layout?: 'grid' | 'list';
  compact?: boolean;
  language?: StoreLanguage;
  eagerImage?: boolean;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare?: (productId: string) => void;
  onAddToCart: (product: Product, quantity: number, variant?: string) => AddToCartResult | void;
  onOpenDetail: (product: Product) => void;
  onRequestRestockAlert?: (product: Product) => void;
}

function getNeutralPlaceholderIcon(category: string, artwork: ArtworkKind) {
  if (category === 'microcontrollers' || ['esp32', 'arduino', 'raspberry-pi', 'stm32'].includes(artwork)) {
    return Cpu;
  }
  if (category === 'sensors' || ['lidar', 'ultrasonic', 'imu'].includes(artwork)) {
    return Radar;
  }
  if (category === 'motors' || ['servo', 'stepper', 'brushless', 'driver'].includes(artwork)) {
    return Cog;
  }
  if (category === 'robotics-kits' || ['arm', 'rover'].includes(artwork)) {
    return Bot;
  }
  if (category === 'power' || ['lipo', 'bms', 'buck'].includes(artwork)) {
    return BatteryCharging;
  }
  if (category === 'displays' || artwork === 'oled') {
    return Monitor;
  }
  if (category === 'wireless' || artwork === 'lora') {
    return Radio;
  }
  if (category === 'tools' || ['soldering', 'analyzer'].includes(artwork)) {
    return Wrench;
  }
  return Package;
}

interface ProductMediaProps {
  product: Product;
  imageOverride?: string;
  className?: string;
  eagerImage?: boolean;
}

const ProductMedia: React.FC<ProductMediaProps> = ({
  product,
  imageOverride,
  className = '',
  eagerImage = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const rawUrl = (imageOverride ?? product.imageUrl)?.trim() || '';
  const hasAuthenticImage = Boolean(rawUrl) && !isWatermarkedUrl(rawUrl) && !imgFailed;

  useEffect(() => {
    setImgFailed(false);
  }, [rawUrl]);

  if (hasAuthenticImage) {
    return (
      <img
        src={rawUrl}
        alt={`${product.name} (${product.sku}) – Robotera BD`}
        loading={eagerImage ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`w-full h-full object-contain object-center transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] md:group-hover:scale-[1.06] ${className}`}
      />
    );
  }

  const PlaceholderIcon = getNeutralPlaceholderIcon(product.category, product.artwork);

  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-center select-none px-3">
      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white border border-slate-200/90 shadow-[0_4px_12px_-6px_rgba(7,26,61,0.08)] flex items-center justify-center text-[#475569] group-hover:text-[#087BFF] group-hover:border-[#087BFF]/35 transition-colors duration-300">
        <PlaceholderIcon className="w-6 h-6 sm:w-7 sm:h-7" strokeWidth={1.5} />
      </div>
      <div className="space-y-0.5">
        <p className="font-mono text-[10px] font-semibold tracking-[0.08em] uppercase text-[#64748B]">
          {product.sku}
        </p>
        <p className="text-[10.5px] font-medium text-slate-400">Image Unavailable</p>
      </div>
    </div>
  );
};

export const ProductCard: React.FC<ProductCardProps> = React.memo(({
  product,
  categoryDisplayName,
  highlightQuery = '',
  isWishlisted,
  isRestockWatched = false,
  isCompared = false,
  compareLimitReached = false,
  inCartQty = 0,
  layout = 'grid',
  compact = false,
  language = 'en',
  eagerImage = false,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onOpenDetail,
  onRequestRestockAlert,
}) => {
  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const remainingStock = Math.max(0, product.stock - inCartQty);
  const isAtCartLimit = !isOutOfStock && remainingStock === 0;
  const maxSelectableQty = isAtCartLimit ? 1 : Math.max(1, remainingStock);
  const [qty, setQty] = useState(1);
  const [activeThumbIdx, setActiveThumbIdx] = useState(0);
  const [thumbPinned, setThumbPinned] = useState(false);
  const [priceFlashKey, setPriceFlashKey] = useState(0);
  const [mediaHovered, setMediaHovered] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [heartPopKey, setHeartPopKey] = useState(0);
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const [touchHolding, setTouchHolding] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lastAddTsRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const holdCueTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  const galleryOptions = getProductGalleryOptions(product);
  const selectionModeActive = isImageSelectionActive(product);
  const priceRange = getProductPriceRange(product);
  const safeThumbIdx =
    galleryOptions.length > 0 ? Math.min(activeThumbIdx, galleryOptions.length - 1) : 0;
  const effectiveIdx =
    !thumbPinned && mediaHovered && galleryOptions.length > 1 && safeThumbIdx === 0
      ? 1
      : safeThumbIdx;
  const activeOption = galleryOptions[effectiveIdx] ?? galleryOptions[safeThumbIdx] ?? null;
  const activeImageUrl = activeOption?.imageUrl || product.imageUrl;
  const activePrice = getOptionEffectivePrice(product, galleryOptions[safeThumbIdx] ?? null);
  const activeOriginalPrice = getOptionOriginalPrice(product, galleryOptions[safeThumbIdx] ?? null);
  const activeSelectionLabel =
    selectionModeActive && galleryOptions[safeThumbIdx]
      ? getSelectionOptionDisplayLabel(galleryOptions[safeThumbIdx], safeThumbIdx)
      : undefined;
  const cardVariantForCart = combineCartVariant(activeSelectionLabel, product.variants?.[0]);

  useEffect(() => {
    setActiveThumbIdx(0);
    setThumbPinned(false);
    setPriceFlashKey(0);
    setMediaHovered(false);
  }, [product.id]);

  useEffect(() => {
    if (!isOutOfStock && qty > maxSelectableQty) {
      setQty(maxSelectableQty);
    }
  }, [isOutOfStock, maxSelectableQty, qty]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
      if (holdCueTimerRef.current) {
        window.clearTimeout(holdCueTimerRef.current);
      }
    };
  }, []);

  const clearLongPressTimers = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (holdCueTimerRef.current) {
      window.clearTimeout(holdCueTimerRef.current);
      holdCueTimerRef.current = null;
    }
    touchStartPosRef.current = null;
    setTouchHolding(false);
  };

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    suppressNextClickRef.current = false;

    if (holdCueTimerRef.current) window.clearTimeout(holdCueTimerRef.current);
    holdCueTimerRef.current = window.setTimeout(() => {
      setTouchHolding(true);
    }, 110);

    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      setTouchHolding(false);
      playTapSound();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
      setQuickViewOpen(true);
    }, 420);
  };

  const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartPosRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartPosRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPressTimers();
    }
  };

  const handleOpenQuickView = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    playTapSound();
    setQuickViewOpen(true);
  };

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOutOfStock) return;
    const now = Date.now();
    if (now - lastAddTsRef.current < 350) return;
    lastAddTsRef.current = now;

    const requestedQty = isAtCartLimit ? 1 : Math.min(qty, maxSelectableQty);
    const cartPayload: Product = selectionModeActive
      ? {
          ...product,
          price: activePrice,
          originalPrice: activeOriginalPrice,
          imageUrl: activeImageUrl || product.imageUrl,
        }
      : product;
    const result = onAddToCart(cartPayload, requestedQty, cardVariantForCart);
    if (!result || result.addedQty > 0) {
      setQty(1);
      setJustAdded(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setJustAdded(false), 1200);
    } else {
      setJustAdded(false);
    }
  };

  const hasDiscount = Boolean(activeOriginalPrice && activeOriginalPrice > activePrice);
  const discountPct =
    hasDiscount && activeOriginalPrice
      ? Math.round(((activeOriginalPrice - activePrice) / activeOriginalPrice) * 100)
      : null;

  const hasRatings = product.rating > 0 && product.reviews > 0;
  const displayCategory = categoryDisplayName || product.categoryLabel;

  const productHref = `/product/${encodeURIComponent(product.id)}`;
  const handleProductNav = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (suppressNextClickRef.current) {
      e.preventDefault();
      suppressNextClickRef.current = false;
      return;
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    playTapSound();
    onOpenDetail(product);
  };

  const handleCardSurfaceClick = (e: React.MouseEvent<HTMLElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, label')) return;
    playTapSound();
    onOpenDetail(product);
  };

  const quickViewOverlayNode = quickViewOpen ? (
    <QuickViewModal
      product={product}
      categoryLabel={displayCategory}
      activeImageUrl={activeImageUrl}
      activePrice={activePrice}
      activeOriginalPrice={activeOriginalPrice}
      activeVariantLabel={cardVariantForCart}
      isWishlisted={isWishlisted}
      isOutOfStock={isOutOfStock}
      isLowStock={isLowStock}
      isAtCartLimit={isAtCartLimit}
      inCartQty={inCartQty}
      isRestockWatched={isRestockWatched}
      onClose={() => setQuickViewOpen(false)}
      onToggleWishlist={onToggleWishlist}
      onAddToCart={onAddToCart}
      onOpenFullDetail={onOpenDetail}
      onRequestRestockAlert={onRequestRestockAlert}
    />
  ) : null;

  const badge = isOutOfStock
    ? { label: 'OUT OF STOCK', cls: 'bg-[#0F172A] text-white' }
    : hasDiscount
    ? { label: 'SALE', cls: 'bg-[#087BFF] text-white' }
    : isLowStock
    ? { label: 'LOW STOCK', cls: 'bg-[#D97706] text-white' }
    : null;

  if (layout === 'list') {
    return (
      <>
      <article
        onClick={handleCardSurfaceClick}
        className="motion-card group relative hover:z-10 w-full min-w-0 cursor-pointer bg-white rounded-2xl border border-slate-200/90 hover:border-[#087BFF]/75 shadow-[0_4px_16px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_16px_32px_-12px_rgba(8,123,255,0.16)] flex flex-col sm:flex-row overflow-hidden"
      >
        {/* Clean Light Product Image Stage */}
        <div
          onTouchStart={handleStageTouchStart}
          onTouchMove={handleStageTouchMove}
          onTouchEnd={clearLongPressTimers}
          onTouchCancel={clearLongPressTimers}
          onContextMenu={(e) => {
            if (touchHolding || suppressNextClickRef.current) e.preventDefault();
          }}
          className={`card-shine card-scan relative bg-[#F7FAFE] border-b sm:border-b-0 sm:border-r border-slate-100 w-full sm:w-56 h-48 sm:h-auto shrink-0 overflow-hidden transition-transform duration-200 ${
            touchHolding ? 'scale-[0.985]' : ''
          }`}
        >
          <a
            href={productHref}
            onClick={handleProductNav}
            aria-label={`View details for ${product.name}`}
            className="w-full h-full p-4 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#087BFF]"
          >
            <div
              key={thumbPinned ? activeImageUrl || 'default' : 'steady'}
              className={`${thumbPinned ? 'animate-media-flip ' : ''}w-full h-full flex items-center justify-center`}
            >
              <ProductMedia product={product} imageOverride={activeImageUrl} eagerImage={eagerImage} />
            </div>
          </a>

          <button
            type="button"
            onClick={handleOpenQuickView}
            aria-label={`Quick view specs for ${product.name}`}
            className={`group/qv motion-press absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 inline-flex items-center gap-1.5 px-3 h-8 rounded-full bg-[#071A3B]/88 hover:bg-[#087BFF] backdrop-blur-md text-white text-[11px] font-semibold tracking-wide border border-white/25 shadow-[0_10px_24px_-8px_rgba(7,26,61,0.5)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
              touchHolding
                ? 'opacity-100 scale-100 pointer-events-auto'
                : 'opacity-0 scale-95 pointer-events-none md:group-hover:opacity-100 md:group-hover:scale-100 md:group-hover:pointer-events-auto md:group-focus-within:opacity-100 md:group-focus-within:scale-100 md:group-focus-within:pointer-events-auto'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-[#38BDF8] group-hover/qv:text-white transition-colors" />
            <span>Quick View</span>
          </button>

          {badge && (
            <span
              className={`pointer-events-none absolute top-3 left-3 text-[10px] font-mono font-bold tracking-[0.06em] px-2 py-0.5 rounded-md transition-transform duration-200 group-hover:scale-105 ${badge.cls}`}
            >
              {badge.label}
            </span>
          )}
        </div>

        {/* Product Specifications & Actions */}
        <div className="flex-1 p-4 sm:p-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 min-w-0">
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
              <span className="font-bold uppercase tracking-wider text-[#087BFF] transition-transform duration-200 group-hover:translate-x-0.5">
                <HighlightMatch
                  text={displayCategory}
                  query={highlightQuery}
                  markClassName="bg-[#087BFF]/15 text-[#0656B8] rounded-[3px] px-0.5 font-extrabold ring-1 ring-inset ring-[#087BFF]/30"
                />
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono transition-colors group-hover:text-[#334155]">{product.sku}</span>
            </div>

            <a
              href={productHref}
              onClick={handleProductNav}
              className="block text-left focus-visible:outline-none focus-visible:underline"
            >
              <h3 className="font-hero text-base sm:text-[17px] font-bold text-[#071A3D] group-hover:text-[#087BFF] transition-all duration-200 group-hover:translate-x-0.5 line-clamp-2">
                <HighlightMatch text={product.name} query={highlightQuery} />
              </h3>
            </a>

            <p className="text-xs sm:text-[13px] text-[#475569] line-clamp-2">{product.shortDesc}</p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1 text-xs text-[#475569]">
              {hasRatings && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <Star className="icon-hover-twinkle w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                    <strong className="text-[#071A3D] tabular-nums">
                      {product.rating.toFixed(1)}
                    </strong>
                    <span className="tabular-nums text-[#64748B]">({product.reviews})</span>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                </>
              )}
              {isOutOfStock ? (
                <span className="text-red-600 font-semibold">Out of Stock</span>
              ) : isLowStock ? (
                <span className="animate-telemetry-led text-[#D97706] font-semibold tabular-nums">
                  Low Stock ({product.stock} left)
                </span>
              ) : (
                <span className="text-[#0F766E] font-semibold">In Stock</span>
              )}
            </div>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0 sm:pl-5 sm:border-l border-slate-100">
            <div className="text-left sm:text-right">
              <div className="flex items-baseline sm:justify-end gap-2">
                <span className="font-mono text-lg sm:text-xl font-extrabold text-[#071A3D] group-hover:text-[#087BFF] transition-colors tabular-nums">
                  ৳{activePrice.toLocaleString('en-IN')}
                </span>
                {hasDiscount && activeOriginalPrice && (
                  <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
                    ৳{activeOriginalPrice.toLocaleString('en-IN')}
                  </span>
                )}
              </div>
              {selectionModeActive && activeSelectionLabel && (
                <p className="text-[11px] font-semibold text-[#087BFF] mt-0.5">
                  {activeSelectionLabel}
                </p>
              )}
              {discountPct && discountPct > 0 && !isOutOfStock && (
                <p className="font-mono text-[11px] font-bold text-[#087BFF] tabular-nums mt-0.5">
                  Save {discountPct}%
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-start sm:justify-end">
              {onToggleCompare && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCompare(product.id);
                  }}
                  aria-pressed={isCompared}
                  aria-label={
                    isCompared
                      ? `Remove ${product.name} from comparison`
                      : `Compare ${product.name}`
                  }
                  className={`motion-press h-9 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                    isCompared
                      ? 'bg-[#087BFF] border-[#087BFF] text-white'
                      : compareLimitReached
                      ? 'bg-white border-slate-200 text-slate-400 hover:border-slate-300 hover:text-[#475569]'
                      : 'bg-white border-slate-200 text-[#475569] hover:text-[#087BFF] hover:border-[#087BFF]/45'
                  }`}
                >
                  {isCompared ? (
                    <Check className="w-3.5 h-3.5 shrink-0 animate-compare-snap" />
                  ) : (
                    <GitCompareArrows className="w-3.5 h-3.5 shrink-0 transition-transform duration-200 group-hover:rotate-12" />
                  )}
                  <span>{isCompared ? 'Comparing' : 'Compare'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playTapSound();
                  setHeartPopKey((k) => k + 1);
                  if (!isWishlisted) setHeartBurstKey((k) => k + 1);
                  onToggleWishlist(product.id);
                }}
                aria-pressed={isWishlisted}
                title={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                className={`group/heart motion-press relative w-9 h-9 rounded-xl flex items-center justify-center border transition-all ${
                  isWishlisted
                    ? 'bg-[#071A3D] border-[#071A3D] text-white'
                    : 'bg-white border-slate-200 text-[#64748B] hover:text-[#087BFF] hover:border-[#087BFF]/45'
                }`}
              >
                {heartBurstKey > 0 && isWishlisted && (
                  <span
                    key={heartBurstKey}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl border-2 border-[#087BFF] animate-heart-burst"
                  />
                )}
                <span
                  key={heartPopKey}
                  className={`inline-flex ${heartPopKey > 0 ? 'animate-heart-pop' : ''}`}
                >
                  <Heart className={`icon-hover-beat w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                </span>
              </button>

              <div className="flex items-center border border-slate-200 rounded-xl bg-[#F8FAFC] h-9">
                <button
                  type="button"
                  disabled={isOutOfStock || isAtCartLimit || qty <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    playStepTickSound(false);
                    setQty((prev) => Math.max(1, prev - 1));
                  }}
                  aria-label="Decrease quantity"
                  className="w-7 h-full flex items-center justify-center text-[#64748B] hover:text-[#071A3D] hover:bg-white active:scale-90 rounded-l-xl transition-all disabled:opacity-35"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span
                  key={qty}
                  className="animate-qty-pop w-6 text-center text-xs font-mono font-bold text-[#071A3D] tabular-nums"
                >
                  {isOutOfStock ? 0 : isAtCartLimit ? 0 : qty}
                </span>
                <button
                  type="button"
                  disabled={isOutOfStock || isAtCartLimit || qty >= maxSelectableQty}
                  onClick={(e) => {
                    e.stopPropagation();
                    playStepTickSound(true);
                    setQty((prev) => Math.min(maxSelectableQty, prev + 1));
                  }}
                  aria-label="Increase quantity"
                  className="w-7 h-full flex items-center justify-center text-[#64748B] hover:text-[#071A3D] hover:bg-white active:scale-90 rounded-r-xl transition-all disabled:opacity-35"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {isOutOfStock ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playTapSound();
                    if (onRequestRestockAlert) {
                      onRequestRestockAlert(product);
                    } else {
                      onOpenDetail(product);
                    }
                  }}
                  className={`h-9 px-3.5 rounded-xl text-[11px] font-bold tracking-[0.04em] uppercase inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.96] transition-all duration-200 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                    isRestockWatched
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-[#071A3D] border-[#071A3D] hover:bg-[#087BFF] hover:border-[#087BFF] text-white'
                  }`}
                >
                  {isRestockWatched ? (
                    <>
                      <BellRing className="w-3.5 h-3.5 shrink-0 text-emerald-600 animate-bell-ring" />
                      <span>Alert Set</span>
                    </>
                  ) : (
                    <>
                      <Bell className="w-3.5 h-3.5 shrink-0 text-[#00CFFF]" />
                      <span>Notify Me</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleAdd}
                  className={`cta-sheen h-9 px-4 rounded-xl text-[11px] font-bold tracking-[0.04em] uppercase inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.96] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                    justAdded
                      ? 'animate-spring-pop bg-[#071A3D] text-white'
                      : isAtCartLimit
                      ? 'bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[#071A3D]'
                      : 'bg-[#087BFF] hover:bg-[#0669DB] text-white shadow-[0_6px_14px_-6px_rgba(8,123,255,0.45)]'
                  }`}
                >
                  {justAdded ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0 animate-icon-pop text-[#00CFFF]" />
                      <span>Added</span>
                    </>
                  ) : isAtCartLimit ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0 text-[#087BFF]" />
                      <span>Max in Cart ({inCartQty})</span>
                    </>
                  ) : (
                    <>
                      <AnimatedCartIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Add to Cart</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </article>
      {quickViewOverlayNode}
      </>
    );
  }

  return (
    <>
    <article
      onClick={handleCardSurfaceClick}
      className={`motion-card-rich group relative hover:z-10 w-full min-w-0 cursor-pointer bg-white border border-slate-200/90 hover:border-[#087BFF]/75 shadow-[0_4px_16px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_20px_38px_-14px_rgba(8,123,255,0.2)] flex flex-col overflow-hidden h-full ${
        compact ? 'rounded-xl' : 'rounded-2xl'
      }`}
    >
      {/* Clean Studio Product Image Area with Dedicated Non-Overlapping Controls */}
      <div
        onMouseEnter={() => setMediaHovered(true)}
        onMouseLeave={() => setMediaHovered(false)}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={clearLongPressTimers}
        onTouchCancel={clearLongPressTimers}
        onContextMenu={(e) => {
          if (touchHolding || suppressNextClickRef.current) e.preventDefault();
        }}
        className={`card-shine card-scan relative bg-[#F7FAFE] border-b border-slate-100 overflow-hidden shrink-0 flex flex-col justify-between transition-transform duration-200 ${
          compact ? 'h-[118px] sm:h-[138px]' : 'h-[150px] sm:h-[188px]'
        } ${touchHolding ? 'scale-[0.985]' : ''}`}
      >
        {/* Top Row: Tag + Wishlist Button (never overlaps photo) */}
        <div className="relative z-10 flex items-center justify-between gap-1.5 px-2 pt-2 shrink-0 min-h-[28px]">
          <div className="min-w-0 flex-1">
            {badge && (
              <span
                className={`pointer-events-none inline-block max-w-full truncate text-[9px] sm:text-[10px] font-mono font-bold tracking-[0.04em] px-1.5 py-0.5 rounded-md ${
                  hasDiscount && !isOutOfStock && discountPct && discountPct > 0
                    ? 'bg-[#FDE047] text-[#071A3D] font-extrabold shadow-xs'
                    : badge.cls
                }`}
              >
                {hasDiscount && !isOutOfStock && discountPct && discountPct > 0
                  ? `-${discountPct}%`
                  : badge.label}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playTapSound();
              setHeartPopKey((k) => k + 1);
              if (!isWishlisted) setHeartBurstKey((k) => k + 1);
              onToggleWishlist(product.id);
            }}
            aria-pressed={isWishlisted}
            title={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
            aria-label={
              isWishlisted
                ? `Remove ${product.name} from wishlist`
                : `Save ${product.name} to wishlist`
            }
            className={`group/heart motion-press relative shrink-0 rounded-full flex items-center justify-center border shadow-xs transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
              compact ? 'w-6 h-6 sm:w-7 sm:h-7' : 'w-6 h-6 sm:w-7 sm:h-7'
            } ${
              isWishlisted
                ? 'bg-[#071A3D] border-[#071A3D] text-white'
                : 'bg-white/95 border-slate-200 text-[#64748B] hover:text-[#087BFF] hover:border-[#087BFF]/50'
            }`}
          >
            {heartBurstKey > 0 && isWishlisted && (
              <React.Fragment key={heartBurstKey}>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#087BFF] animate-heart-burst"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute w-1.5 h-1.5 rounded-full bg-[#00CFFF] animate-heart-spark-tl"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute w-1.5 h-1.5 rounded-full bg-[#087BFF] animate-heart-spark-tr"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute w-1 h-1 rounded-full bg-[#00CFFF] animate-heart-spark-b"
                />
              </React.Fragment>
            )}
            <span
              key={heartPopKey}
              className={`inline-flex ${heartPopKey > 0 ? 'animate-heart-pop' : ''}`}
            >
              <Heart
                className={`icon-hover-beat transition-transform ${
                  compact ? 'w-3 h-3' : 'w-3.5 h-3.5'
                } ${
                  isWishlisted ? 'fill-current' : ''
                }`}
              />
            </span>
          </button>
        </div>

        {/* Centered Photo Viewport */}
        <a
          href={productHref}
          onClick={handleProductNav}
          aria-label={`View details for ${product.name}`}
          className={`relative flex-1 min-h-0 w-full flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#087BFF] ${
            compact ? 'px-2 py-1 sm:px-2.5 sm:py-1.5' : 'px-2.5 py-1 sm:px-4 sm:py-1.5'
          }`}
        >
          <div
            key={thumbPinned ? activeImageUrl || 'default' : 'steady'}
            className={`${thumbPinned ? 'animate-media-flip ' : ''}w-full h-full flex items-center justify-center`}
          >
            <ProductMedia product={product} imageOverride={activeImageUrl} eagerImage={eagerImage} />
          </div>
        </a>

        {!compact && (
          <button
            type="button"
            onClick={handleOpenQuickView}
            aria-label={`Quick view specs for ${product.name}`}
            className={`group/qv motion-press absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 inline-flex items-center gap-1.5 px-3 h-8 rounded-full bg-[#071A3B]/88 hover:bg-[#087BFF] backdrop-blur-md text-white text-[11px] font-semibold tracking-wide border border-white/25 shadow-[0_10px_24px_-8px_rgba(7,26,61,0.5)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] whitespace-nowrap ${
              touchHolding
                ? 'opacity-100 scale-100 pointer-events-auto'
                : 'opacity-0 scale-95 pointer-events-none md:group-hover:opacity-100 md:group-hover:scale-100 md:group-hover:pointer-events-auto md:group-focus-within:opacity-100 md:group-focus-within:scale-100 md:group-focus-within:pointer-events-auto'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-[#38BDF8] group-hover/qv:text-white transition-colors" />
            <span>Quick View</span>
          </button>
        )}

        {/* Bottom Row: Gallery Count + Compare (never overlaps photo) */}
        {!compact && (galleryOptions.length > 1 || onToggleCompare) && (
          <div className="relative z-10 flex items-center justify-between gap-1.5 px-2 pb-1.5 shrink-0 min-h-[24px]">
            <div>
              {galleryOptions.length > 1 && (
                <div className="inline-flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 rounded-md bg-white/95 border border-slate-200/90 text-[9.5px] sm:text-[10px] font-mono font-semibold text-[#071A3D] shadow-2xs tabular-nums">
                  <ZoomIn className="w-2.5 h-2.5 text-[#087BFF]" />
                  <span>
                    {safeThumbIdx + 1}/{galleryOptions.length}
                  </span>
                </div>
              )}
            </div>

            {onToggleCompare && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCompare(product.id);
                }}
                aria-pressed={isCompared}
                title={isCompared ? 'Remove from comparison' : 'Compare'}
                aria-label={
                  isCompared
                    ? `Remove ${product.name} from comparison`
                    : `Compare ${product.name}`
                }
                className={`motion-press h-6 px-1.5 sm:px-2 rounded-md border text-[10px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shadow-2xs transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                  isCompared
                    ? 'bg-[#087BFF] border-[#087BFF] text-white'
                    : compareLimitReached
                    ? 'bg-white/90 border-slate-200 text-slate-400 hover:text-[#475569] hover:border-slate-300'
                    : 'bg-white/95 border-slate-200 text-[#334155] hover:text-[#087BFF] hover:border-[#087BFF]/60'
                }`}
              >
                {isCompared ? (
                  <Check className="w-3 h-3 shrink-0 animate-compare-snap" />
                ) : (
                  <GitCompareArrows className="w-3 h-3 shrink-0 transition-transform duration-200 group-hover:rotate-12" />
                )}
                <span className="hidden sm:inline">{isCompared ? 'Comparing' : 'Compare'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Product Information Hierarchy */}
      <div className={`flex flex-col flex-1 min-w-0 ${compact ? 'p-2 sm:p-2.5' : 'p-2 sm:p-3.5'}`}>
        {/* 1. Category & 3. Model / SKU */}
        <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10.5px] mb-0.5">
          <span className="truncate font-bold uppercase tracking-[0.06em] text-[#087BFF] transition-transform duration-200 group-hover:translate-x-0.5">
            <HighlightMatch
              text={displayCategory}
              query={highlightQuery}
              markClassName="bg-[#087BFF]/15 text-[#0656B8] rounded-[3px] px-0.5 font-extrabold ring-1 ring-inset ring-[#087BFF]/30"
            />
          </span>
          <span className="hidden sm:inline font-mono text-[10px] text-[#64748B] group-hover:text-[#334155] transition-colors shrink-0">
            {product.sku}
          </span>
        </div>

        {/* 2. Readable 2-Line Product Title */}
        <a
          href={productHref}
          onClick={handleProductNav}
          className="block text-left focus-visible:outline-none focus-visible:underline"
        >
          <h3
            className={`font-hero font-bold text-[#071A3D] leading-[1.35] line-clamp-2 group-hover:text-[#087BFF] transition-colors duration-200 ${
              compact
                ? 'text-[11.5px] sm:text-[12.5px] min-h-[2rem] sm:min-h-[2.15rem]'
                : 'text-[12.5px] sm:text-[14px] min-h-[2.15rem] sm:min-h-[2.45rem]'
            }`}
          >
            <HighlightMatch text={product.name} query={highlightQuery} />
          </h3>
        </a>

        {/* 4. Real Ratings & 8. Stock Availability */}
        <div className="mt-1 flex items-center gap-1 overflow-hidden text-[10px] sm:text-[11.5px] text-[#475569] min-h-[1rem]">
          {hasRatings && (
            <>
              <span className="inline-flex items-center gap-0.5 shrink-0">
                <Star className="icon-hover-twinkle w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-500 fill-amber-500 shrink-0" />
                <span className="font-bold text-[#071A3D] tabular-nums">
                  {product.rating.toFixed(1)}
                </span>
                <span className="hidden sm:inline text-[#64748B] tabular-nums">({product.reviews})</span>
              </span>
              <span aria-hidden="true" className="text-slate-300 shrink-0">
                ·
              </span>
            </>
          )}

          {isOutOfStock ? (
            <span className="text-red-600 font-semibold truncate">Out of Stock</span>
          ) : isLowStock ? (
            <span className="animate-telemetry-led text-[#D97706] font-semibold truncate tabular-nums">
              {product.stock} left
            </span>
          ) : (
            <span className="text-[#0F766E] font-semibold truncate">In Stock</span>
          )}
        </div>

        {!compact && product.specs.length > 0 && (
          <p className="hidden sm:block mt-1 font-mono text-[10px] text-[#64748B] truncate">
            {product.specs
              .slice(0, 2)
              .map((s) => s.value)
              .join(' · ')}
          </p>
        )}

        {/* Multi-image Thumbnail Selector Strip (Inline preview & Selection option switcher) */}
        {!compact && galleryOptions.length > 1 && (
          <div className="mt-1.5 space-y-1">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {galleryOptions.slice(0, 4).map((opt, idx) => {
                const isSelected = idx === safeThumbIdx;
                const optLabel = getSelectionOptionDisplayLabel(opt, idx);
                const optPrice = getOptionEffectivePrice(product, opt);
                return (
                  <button
                    key={opt.id || idx}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      playTapSound();
                      setThumbPinned(true);
                      setActiveThumbIdx(idx);
                      setPriceFlashKey((k) => k + 1);
                    }}
                    title={
                      selectionModeActive
                        ? `${optLabel} — ৳${optPrice.toLocaleString('en-IN')}`
                        : `Photo ${idx + 1}`
                    }
                    className={`w-5 h-5 sm:w-6 sm:h-6 rounded border p-0.5 shrink-0 bg-[#F8FAFC] overflow-hidden transition-all ${
                      isSelected
                        ? 'border-[#087BFF] ring-1 ring-[#087BFF]'
                        : 'border-slate-200 hover:border-slate-400 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={opt.imageUrl}
                      alt={optLabel}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </button>
                );
              })}
              {galleryOptions.length > 4 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playTapSound();
                    onOpenDetail(product);
                  }}
                  className="text-[10px] font-mono font-bold text-[#087BFF] hover:underline px-1 shrink-0"
                >
                  +{galleryOptions.length - 4}
                </button>
              )}
            </div>
            {selectionModeActive && activeSelectionLabel && (
              <p className="text-[10px] font-semibold text-[#087BFF] truncate">
                {activeSelectionLabel}
              </p>
            )}
          </div>
        )}

        {/* 5. Prominent BDT Price + 6. Original Price + 7. Discount % */}
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-1.5 flex-wrap">
          <span
            key={priceFlashKey}
            className={`${priceFlashKey > 0 ? 'animate-price-flash ' : ''}inline-block font-mono font-extrabold text-[#071A3D] group-hover:text-[#087BFF] transition-colors tabular-nums ${
              compact ? 'text-[13px] sm:text-[14.5px]' : 'text-[14.5px] sm:text-[16.5px]'
            }`}
          >
            ৳{activePrice.toLocaleString('en-IN')}
          </span>
          {hasDiscount && activeOriginalPrice && (
            <span className="font-mono text-[10.5px] sm:text-xs text-slate-400 line-through tabular-nums">
              ৳{activeOriginalPrice.toLocaleString('en-IN')}
            </span>
          )}
          {!compact && selectionModeActive && priceRange.hasVaryingPrices && (
            <span className="hidden sm:inline font-mono text-[10px] text-[#64748B] tabular-nums">
              (৳{priceRange.min.toLocaleString('en-IN')}–৳{priceRange.max.toLocaleString('en-IN')})
            </span>
          )}
        </div>
        {!compact && !isOutOfStock && product.stock >= 5 && (
          <p className="hidden sm:block mt-0.5 text-[10px] font-mono text-emerald-700 font-medium tabular-nums">
            5+ pcs: ৳{getBulkUnitPrice(activePrice, 5).toLocaleString('en-IN')}/ea
          </p>
        )}

        {/* 9 & 10. Single-Row Quantity Selector + Electric Blue Add to Cart CTA */}
        <div className={`mt-auto flex items-center min-w-0 ${compact ? 'pt-2 gap-1.5' : 'pt-2.5 sm:pt-3.5 gap-1.5 sm:gap-2'}`}>
          {!isOutOfStock && (
            <div
              className={`flex items-center justify-between border border-slate-200 bg-[#F8FAFC] shrink-0 overflow-hidden ${
                compact
                  ? 'rounded-lg sm:rounded-xl h-7 sm:h-9 w-[50px] sm:w-[68px]'
                  : 'rounded-lg sm:rounded-xl h-8 sm:h-10 w-[56px] sm:w-[82px]'
              }`}
            >
              <button
                type="button"
                disabled={isAtCartLimit || qty <= 1}
                onClick={(e) => {
                  e.stopPropagation();
                  playStepTickSound(false);
                  setQty((prev) => Math.max(1, prev - 1));
                }}
                aria-label="Decrease quantity"
                className={`h-full flex items-center justify-center text-[#475569] hover:text-[#071A3D] hover:bg-white active:scale-90 transition-all disabled:opacity-35 disabled:cursor-not-allowed shrink-0 ${
                  compact ? 'w-4 sm:w-6' : 'w-[18px] sm:w-7'
                }`}
              >
                <Minus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              </button>
              <span
                key={qty}
                className="animate-qty-pop flex-1 min-w-0 text-center text-[11px] sm:text-xs font-mono font-bold text-[#071A3D] tabular-nums"
              >
                {isAtCartLimit ? 0 : qty}
              </span>
              <button
                type="button"
                disabled={isAtCartLimit || qty >= maxSelectableQty}
                onClick={(e) => {
                  e.stopPropagation();
                  playStepTickSound(true);
                  setQty((prev) => Math.min(maxSelectableQty, prev + 1));
                }}
                aria-label="Increase quantity"
                className={`h-full flex items-center justify-center text-[#475569] hover:text-[#071A3D] hover:bg-white active:scale-90 transition-all disabled:opacity-35 disabled:cursor-not-allowed shrink-0 ${
                  compact ? 'w-4 sm:w-6 rounded-r-lg sm:rounded-r-xl' : 'w-[18px] sm:w-7 rounded-r-lg sm:rounded-r-xl'
                }`}
              >
                <Plus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              </button>
            </div>
          )}

          {isOutOfStock ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playTapSound();
                if (onRequestRestockAlert) {
                  onRequestRestockAlert(product);
                } else {
                  onOpenDetail(product);
                }
              }}
              className={`flex-1 min-w-0 font-bold tracking-[0.02em] inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap active:scale-[0.98] transition-all duration-200 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                compact
                  ? 'h-7 sm:h-9 px-2 sm:px-2.5 rounded-lg sm:rounded-xl text-[10px] sm:text-[11px]'
                  : 'h-8 sm:h-10 px-2 sm:px-3 rounded-lg sm:rounded-xl text-[10.5px] sm:text-[12px]'
              } ${
                isRestockWatched
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-[#071A3D] border-[#071A3D] hover:bg-[#087BFF] hover:border-[#087BFF] text-white shadow-[0_8px_18px_-8px_rgba(7,26,61,0.5)]'
              }`}
            >
              {isRestockWatched ? (
                <>
                  <BellRing className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 text-emerald-600 animate-bell-ring" />
                  <span className="truncate">Alert Set</span>
                </>
              ) : (
                <>
                  <Bell className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 text-[#00CFFF]" />
                  <span className="sm:hidden">Notify</span>
                  <span className="hidden sm:inline">Notify Me</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAdd}
              className={`cta-sheen flex-1 min-w-0 font-bold tracking-tight inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap active:scale-[0.98] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                compact
                  ? 'h-7 sm:h-9 px-1.5 sm:px-2.5 rounded-lg sm:rounded-xl text-[10px] sm:text-[11px]'
                  : 'h-8 sm:h-10 px-1.5 sm:px-3.5 rounded-lg sm:rounded-xl text-[10.5px] sm:text-[12px]'
              } ${
                justAdded
                  ? 'animate-spring-pop bg-[#071A3D] text-white'
                  : isAtCartLimit
                  ? 'bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[#071A3D]'
                  : 'bg-[#087BFF] hover:bg-[#0669DB] text-white shadow-[0_8px_18px_-6px_rgba(8,123,255,0.48)] hover:shadow-[0_12px_24px_-6px_rgba(8,123,255,0.58)]'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 animate-icon-pop text-[#00CFFF]" />
                  <span>Added</span>
                </>
              ) : isAtCartLimit ? (
                <>
                  <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 text-[#087BFF]" />
                  <span className="sm:hidden">Max</span>
                  <span className="hidden sm:inline">Max ({inCartQty})</span>
                </>
              ) : (
                <>
                  <AnimatedCartIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span className="sm:hidden">{language === 'bn' ? 'যোগ' : 'Add'}</span>
                  <span className="hidden sm:inline">{t(language, 'product.addToCart')}</span>
                  {inCartQty > 0 && (
                    <span className="hidden sm:inline font-mono text-[10.5px] opacity-90">
                      ({inCartQty})
                    </span>
                  )}
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </article>
    {!compact && quickViewOverlayNode}
    </>
  );
});

ProductCard.displayName = 'ProductCard';
