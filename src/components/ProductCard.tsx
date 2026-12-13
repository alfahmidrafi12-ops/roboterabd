import React, { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  BellRing,
  Bot,
  Check,
  Cog,
  Cpu,
  GitCompareArrows,
  Heart,
  Monitor,
  Package,
  Radar,
  Radio,
  Wrench,
} from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import {
  combineCartVariant,
  getOptionEffectivePrice,
  getOptionOriginalPrice,
  getProductGalleryOptions,
  getSelectionOptionDisplayLabel,
  isImageSelectionActive,
} from '../lib/productMedia';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, ArtworkKind, Product, StoreLanguage } from '../types/store';
import { AnimatedCartIcon } from './AnimatedCartIcon';
import { HighlightMatch } from './HighlightMatch';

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
  onBuyNow?: (product: Product, quantity: number, variant?: string) => void;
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
        className={`w-full h-full object-cover object-center transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] md:group-hover:scale-[1.04] ${className}`}
      />
    );
  }

  const PlaceholderIcon = getNeutralPlaceholderIcon(product.category, product.artwork);

  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-center select-none px-3 bg-[#F8FAFC]">
      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white border border-slate-200/90 shadow-[0_4px_12px_-6px_rgba(7,26,61,0.08)] flex items-center justify-center text-[#475569] group-hover:text-[#087BFF] transition-colors duration-300">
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
  onBuyNow,
  onOpenDetail,
  onRequestRestockAlert,
}) => {
  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const remainingStock = Math.max(0, product.stock - inCartQty);
  const isAtCartLimit = !isOutOfStock && remainingStock === 0;
  const [activeThumbIdx, setActiveThumbIdx] = useState(0);
  const [priceFlashKey, setPriceFlashKey] = useState(0);
  const [justAdded, setJustAdded] = useState(false);
  const [heartPopKey, setHeartPopKey] = useState(0);
  const timerRef = useRef<number | null>(null);
  const lastAddTsRef = useRef<number>(0);

  const galleryOptions = getProductGalleryOptions(product);
  const selectionModeActive = isImageSelectionActive(product);
  const safeThumbIdx =
    galleryOptions.length > 0 ? Math.min(activeThumbIdx, galleryOptions.length - 1) : 0;
  const activeOption = galleryOptions[safeThumbIdx] ?? null;
  const activeImageUrl = activeOption?.imageUrl || product.imageUrl;
  const activePrice = getOptionEffectivePrice(product, activeOption);
  const activeOriginalPrice = getOptionOriginalPrice(product, activeOption);
  const activeSelectionLabel =
    selectionModeActive && activeOption
      ? getSelectionOptionDisplayLabel(activeOption, safeThumbIdx)
      : undefined;
  const cardVariantForCart = combineCartVariant(activeSelectionLabel, product.variants?.[0]);

  useEffect(() => {
    setActiveThumbIdx(0);
    setPriceFlashKey(0);
  }, [product.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const buildCartPayload = (): Product =>
    selectionModeActive
      ? {
          ...product,
          price: activePrice,
          originalPrice: activeOriginalPrice,
          imageUrl: activeImageUrl || product.imageUrl,
        }
      : product;

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOutOfStock) return;
    const now = Date.now();
    if (now - lastAddTsRef.current < 350) return;
    lastAddTsRef.current = now;

    const result = onAddToCart(buildCartPayload(), 1, cardVariantForCart);
    if (!result || result.addedQty > 0) {
      setJustAdded(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setJustAdded(false), 1200);
    } else {
      setJustAdded(false);
    }
  };

  const handleOrderNow = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOutOfStock) return;
    playTapSound();
    if (onBuyNow) {
      onBuyNow(buildCartPayload(), 1, cardVariantForCart);
    } else {
      handleAdd(e);
    }
  };

  const hasDiscount = Boolean(activeOriginalPrice && activeOriginalPrice > activePrice);
  const discountPct =
    hasDiscount && activeOriginalPrice
      ? Math.round(((activeOriginalPrice - activePrice) / activeOriginalPrice) * 100)
      : null;

  const displayCategory = categoryDisplayName || product.categoryLabel;
  const productHref = `/product/${encodeURIComponent(product.id)}`;

  const handleProductNav = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    playTapSound();
    onOpenDetail(product);
  };

  const handleCardSurfaceClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, label')) return;
    playTapSound();
    onOpenDetail(product);
  };

  const renderCornerBadge = () => {
    if (isOutOfStock) {
      return (
        <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-full bg-red-600 text-white text-[9.5px] sm:text-[10px] font-bold tracking-wide shadow-xs">
          OUT OF STOCK
        </span>
      );
    }
    if (hasDiscount && discountPct && discountPct > 0) {
      return (
        <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#FF7A00] text-white font-bold text-[10.5px] sm:text-xs flex items-center justify-center shadow-sm tabular-nums">
          -{discountPct}%
        </span>
      );
    }
    if (isLowStock) {
      return (
        <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-full bg-[#D97706] text-white text-[9.5px] sm:text-[10px] font-bold tracking-wide shadow-xs">
          LOW STOCK
        </span>
      );
    }
    return null;
  };

  const renderWishlistIconButton = () => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        playTapSound();
        setHeartPopKey((k) => k + 1);
        onToggleWishlist(product.id);
      }}
      aria-pressed={isWishlisted}
      title={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
      aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
      className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors shrink-0 ${
        isWishlisted
          ? 'text-rose-500 bg-rose-50'
          : 'text-slate-400 hover:text-rose-500 hover:bg-slate-100'
      }`}
    >
      <span key={heartPopKey} className={`inline-flex ${heartPopKey > 0 ? 'animate-heart-pop' : ''}`}>
        <Heart className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-current' : ''}`} />
      </span>
    </button>
  );

  const renderNotifyOrOrderButton = (isList = false) =>
    isOutOfStock ? (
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
        className={`w-full rounded-lg font-bold tracking-tight inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98] transition-all cursor-pointer ${
          isList || !compact ? 'h-9 sm:h-10 text-xs sm:text-[13px]' : 'h-8 text-[11px]'
        } ${
          isRestockWatched
            ? 'bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100'
            : 'bg-[#071A3D] hover:bg-[#087BFF] text-white'
        }`}
      >
        {isRestockWatched ? (
          <>
            <BellRing className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
            <span>Alert Set</span>
          </>
        ) : (
          <>
            <Bell className="w-3.5 h-3.5 shrink-0 text-[#38BDF8]" />
            <span>Notify Me</span>
          </>
        )}
      </button>
    ) : (
      <button
        type="button"
        onClick={handleOrderNow}
        className={`w-full rounded-lg bg-[#FF7A00] hover:bg-[#EA6C00] text-white font-bold tracking-tight inline-flex items-center justify-center whitespace-nowrap shadow-[0_4px_12px_-4px_rgba(255,122,0,0.45)] active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A00] ${
          isList || !compact ? 'h-9 sm:h-10 text-xs sm:text-[13px]' : 'h-8 text-[11px]'
        }`}
      >
        {language === 'bn' ? 'এখনই অর্ডার করুন' : 'Order now'}
      </button>
    );

  const renderCartSquareButton = () => (
    <button
      type="button"
      disabled={isOutOfStock}
      onClick={handleAdd}
      aria-label={isOutOfStock ? 'Out of stock' : `Add ${product.name} to cart`}
      title={isOutOfStock ? 'Out of stock' : isAtCartLimit ? `Max in cart (${inCartQty})` : 'Add to cart'}
      className={`relative rounded-lg flex items-center justify-center shrink-0 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
        compact ? 'w-8 h-8' : 'w-8 h-8 sm:w-9 sm:h-9'
      } ${
        isOutOfStock
          ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
          : justAdded
          ? 'animate-spring-pop bg-emerald-600 text-white'
          : isAtCartLimit
          ? 'bg-slate-200 text-[#071A3D]'
          : 'bg-[#0B172A] hover:bg-[#087BFF] text-white cursor-pointer'
      }`}
    >
      {justAdded || isAtCartLimit ? (
        <Check className="w-4 h-4 shrink-0" />
      ) : (
        <AnimatedCartIcon className="w-4 h-4 shrink-0" />
      )}
      {inCartQty > 0 && !isOutOfStock && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#087BFF] text-white font-mono text-[9.5px] font-bold flex items-center justify-center shadow-xs tabular-nums">
          {inCartQty}
        </span>
      )}
    </button>
  );

  if (layout === 'list') {
    return (
      <article
        onClick={handleCardSurfaceClick}
        className="motion-card group relative hover:z-10 w-full min-w-0 cursor-pointer bg-white rounded-xl border border-slate-200/90 hover:border-[#FF7A00]/65 shadow-[0_4px_14px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_14px_28px_-12px_rgba(15,23,42,0.16)] flex flex-col sm:flex-row overflow-hidden"
      >
        {/* Clean Image-Only Frame */}
        <div className="relative bg-[#F8FAFC] border-b sm:border-b-0 sm:border-r border-slate-100 w-full sm:w-48 aspect-square shrink-0 overflow-hidden">
          <a
            href={productHref}
            onClick={handleProductNav}
            aria-label={`View details for ${product.name}`}
            className="block w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#087BFF]"
          >
            <ProductMedia product={product} imageOverride={activeImageUrl} eagerImage={eagerImage} />
          </a>
          {renderCornerBadge()}
        </div>

        {/* Clean Specification & Action Body */}
        <div className="flex-1 p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 min-w-0">
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="font-mono font-bold uppercase tracking-wide text-[#087BFF] shrink-0">
                  {product.sku}
                </span>
                <span className="uppercase font-semibold text-[#64748B] truncate">
                  <HighlightMatch
                    text={displayCategory}
                    query={highlightQuery}
                    markClassName="bg-[#087BFF]/15 text-[#0656B8] rounded-[3px] px-0.5 font-extrabold"
                  />
                </span>
              </div>
              <div className="flex items-center gap-1 sm:hidden">
                {renderWishlistIconButton()}
              </div>
            </div>

            <a
              href={productHref}
              onClick={handleProductNav}
              className="block text-left focus-visible:outline-none focus-visible:underline"
            >
              <h3 className="font-hero text-sm sm:text-[16px] font-bold text-[#0F172A] group-hover:text-[#087BFF] transition-colors line-clamp-2">
                <HighlightMatch text={product.name} query={highlightQuery} />
              </h3>
            </a>

            <p className="text-xs text-[#475569] line-clamp-2">{product.shortDesc}</p>

            <div className="flex items-center gap-2 text-[11px]">
              {isOutOfStock ? (
                <span className="text-red-600 font-semibold">Out of Stock</span>
              ) : isLowStock ? (
                <span className="text-[#D97706] font-semibold tabular-nums">
                  Low Stock ({product.stock} left)
                </span>
              ) : (
                <span className="text-[#0F766E] font-semibold">In Stock</span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 shrink-0 sm:w-52 sm:pl-4 sm:border-l border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                {hasDiscount && activeOriginalPrice && (
                  <span className="block font-mono text-[11px] text-slate-400 line-through tabular-nums">
                    ৳{activeOriginalPrice.toLocaleString('en-IN')}
                  </span>
                )}
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#FACC15] text-[#071A3D] font-mono font-extrabold text-[15px] sm:text-[17px] leading-tight tabular-nums">
                  ৳{activePrice.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="hidden sm:flex items-center gap-1">
                  {onToggleCompare && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCompare(product.id);
                      }}
                      aria-pressed={isCompared}
                      title={isCompared ? 'Comparing' : 'Compare'}
                      aria-label={isCompared ? `Remove ${product.name} from comparison` : `Compare ${product.name}`}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                        isCompared
                          ? 'bg-[#087BFF] border-[#087BFF] text-white'
                          : compareLimitReached
                          ? 'bg-white border-slate-200 text-slate-300'
                          : 'bg-white border-slate-200 text-slate-500 hover:text-[#087BFF]'
                      }`}
                    >
                      <GitCompareArrows className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {renderWishlistIconButton()}
                </div>
                {renderCartSquareButton()}
              </div>
            </div>

            {renderNotifyOrOrderButton(true)}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={handleCardSurfaceClick}
      className="motion-card-rich group relative hover:z-10 w-full min-w-0 cursor-pointer bg-white rounded-xl border border-slate-200/90 hover:border-[#FF7A00]/65 shadow-[0_3px_14px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_16px_30px_-14px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden h-full"
    >
      {/* Pure Image-Only Square Frame (Reference Style) */}
      <div className="relative w-full aspect-square bg-[#F8FAFC] border-b border-slate-100 overflow-hidden shrink-0">
        <a
          href={productHref}
          onClick={handleProductNav}
          aria-label={`View details for ${product.name}`}
          className="block w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#087BFF]"
        >
          <ProductMedia product={product} imageOverride={activeImageUrl} eagerImage={eagerImage} />
        </a>
        {renderCornerBadge()}
      </div>

      {/* Product Body (Gadget Garden Reference Hierarchy) */}
      <div className={`flex flex-col flex-1 min-w-0 ${compact ? 'p-2.5' : 'p-2.5 sm:p-3.5'}`}>
        {/* SKU + Category + Wishlist/Compare */}
        <div className="flex items-center justify-between gap-1.5 mb-1">
          <div className="flex items-center gap-1 min-w-0 truncate text-[10px] sm:text-[11px]">
            <span className="font-mono font-bold uppercase tracking-wide text-[#087BFF] shrink-0">
              {product.sku}
            </span>
            <span className="uppercase font-semibold text-[#64748B] truncate">
              <HighlightMatch
                text={displayCategory}
                query={highlightQuery}
                markClassName="bg-[#087BFF]/15 text-[#0656B8] rounded-[3px] px-0.5 font-extrabold"
              />
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {!compact && onToggleCompare && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCompare(product.id);
                }}
                aria-pressed={isCompared}
                title={isCompared ? 'Comparing' : 'Compare'}
                aria-label={isCompared ? `Remove ${product.name} from comparison` : `Compare ${product.name}`}
                className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                  isCompared
                    ? 'text-[#087BFF] bg-[#EFF6FF]'
                    : compareLimitReached
                    ? 'text-slate-300'
                    : 'text-slate-400 hover:text-[#087BFF] hover:bg-slate-100'
                }`}
              >
                <GitCompareArrows className="w-3.5 h-3.5" />
              </button>
            )}
            {renderWishlistIconButton()}
          </div>
        </div>

        {/* 2-Line Product Title */}
        <a
          href={productHref}
          onClick={handleProductNav}
          className="block text-left focus-visible:outline-none focus-visible:underline"
        >
          <h3
            className={`font-hero font-bold text-[#0F172A] leading-[1.35] line-clamp-2 group-hover:text-[#087BFF] transition-colors duration-200 ${
              compact
                ? 'text-[11.5px] sm:text-[12.5px] min-h-[2rem] sm:min-h-[2.15rem]'
                : 'text-[12.5px] sm:text-[14px] min-h-[2.15rem] sm:min-h-[2.45rem]'
            }`}
          >
            <HighlightMatch text={product.name} query={highlightQuery} />
          </h3>
        </a>

        {/* Variant Option Swatches (only when image-selection variant pricing exists) */}
        {!compact && selectionModeActive && galleryOptions.length > 1 && (
          <div className="mt-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar">
            {galleryOptions.slice(0, 4).map((opt, idx) => {
              const isSelected = idx === safeThumbIdx;
              const optLabel = getSelectionOptionDisplayLabel(opt, idx);
              return (
                <button
                  key={opt.id || idx}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playTapSound();
                    setActiveThumbIdx(idx);
                    setPriceFlashKey((k) => k + 1);
                  }}
                  title={optLabel}
                  className={`w-5 h-5 rounded border overflow-hidden shrink-0 bg-[#F8FAFC] ${
                    isSelected
                      ? 'border-[#FF7A00] ring-1 ring-[#FF7A00]'
                      : 'border-slate-200 opacity-80 hover:opacity-100'
                  }`}
                >
                  <img
                    src={opt.imageUrl}
                    alt={optLabel}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
            {activeSelectionLabel && (
              <span className="text-[10px] font-semibold text-[#087BFF] truncate pl-0.5">
                {activeSelectionLabel}
              </span>
            )}
          </div>
        )}

        {/* Pricing + Action Footer Anchored Cleanly to Bottom */}
        <div className="mt-auto pt-2 flex flex-col">
          {/* Strikethrough Original Price Row */}
          <div className="min-h-[16px] flex items-center gap-1.5">
            {hasDiscount && activeOriginalPrice ? (
              <span className="font-mono text-[11px] text-slate-400 line-through tabular-nums">
                ৳{activeOriginalPrice.toLocaleString('en-IN')}
              </span>
            ) : isOutOfStock ? (
              <span className="text-[10.5px] font-semibold text-red-600">Out of Stock</span>
            ) : isLowStock ? (
              <span className="text-[10.5px] font-semibold text-[#D97706] tabular-nums">
                {product.stock} left
              </span>
            ) : null}
          </div>

          {/* Yellow Highlight Price + Dark Square Cart Icon Button */}
          <div className="mt-1 flex items-center justify-between gap-2">
            <span
              key={priceFlashKey}
              className={`${
                priceFlashKey > 0 ? 'animate-price-flash ' : ''
              }inline-flex items-center px-2 sm:px-2.5 py-0.5 rounded-md bg-[#FACC15] text-[#071A3D] font-mono font-extrabold leading-tight tabular-nums ${
                compact ? 'text-[13px] sm:text-[14.5px]' : 'text-[14px] sm:text-[16px]'
              }`}
            >
              ৳{activePrice.toLocaleString('en-IN')}
            </span>

            {renderCartSquareButton()}
          </div>

          {/* Full-Width Orange Order Now CTA */}
          <div className={compact ? 'mt-2' : 'mt-2.5'}>
            {renderNotifyOrOrderButton(false)}
          </div>
        </div>
      </div>
    </article>
  );
});

ProductCard.displayName = 'ProductCard';
