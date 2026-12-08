import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  Bell,
  Check,
  Cpu,
  Eye,
  Heart,
  Layers,
  Star,
  X,
} from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import {
  getBulkUnitPrice,
  isProductCompatibleWithMcu,
  MCU_COMPATIBILITY_PLATFORMS,
} from '../lib/makerTools';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, Product } from '../types/store';
import { AnimatedCartIcon } from './AnimatedCartIcon';
import { HardwareArtwork } from './HardwareArtwork';

interface QuickViewModalProps {
  product: Product;
  categoryLabel: string;
  activeImageUrl?: string;
  activePrice: number;
  activeOriginalPrice?: number;
  activeVariantLabel?: string;
  isWishlisted: boolean;
  isOutOfStock: boolean;
  isLowStock: boolean;
  isAtCartLimit: boolean;
  inCartQty: number;
  isRestockWatched?: boolean;
  onClose: () => void;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (product: Product, quantity: number, variant?: string) => AddToCartResult | void;
  onOpenFullDetail: (product: Product) => void;
  onRequestRestockAlert?: (product: Product) => void;
}

export const QuickViewModal: React.FC<QuickViewModalProps> = ({
  product,
  categoryLabel,
  activeImageUrl,
  activePrice,
  activeOriginalPrice,
  activeVariantLabel,
  isWishlisted,
  isOutOfStock,
  isLowStock,
  isAtCartLimit,
  inCartQty,
  isRestockWatched = false,
  onClose,
  onToggleWishlist,
  onAddToCart,
  onOpenFullDetail,
  onRequestRestockAlert,
}) => {
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  const rawImg = (activeImageUrl || product.imageUrl || '').trim();
  const hasImage = Boolean(rawImg) && !isWatermarkedUrl(rawImg);
  const hasDiscount = Boolean(activeOriginalPrice && activeOriginalPrice > activePrice);
  const discountPct =
    hasDiscount && activeOriginalPrice
      ? Math.round(((activeOriginalPrice - activePrice) / activeOriginalPrice) * 100)
      : null;
  const hasRatings = product.rating > 0 && product.reviews > 0;
  const specsToShow = product.specs.slice(0, 6);
  const compatibleMcus = MCU_COMPATIBILITY_PLATFORMS.filter((mcu) =>
    isProductCompatibleWithMcu(product, mcu.id)
  ).slice(0, 4);

  const handleQuickAdd = () => {
    if (isOutOfStock) return;
    playTapSound();
    const res = onAddToCart(product, 1, activeVariantLabel);
    if (!res || res.addedQty > 0) {
      setJustAdded(true);
      window.setTimeout(() => setJustAdded(false), 1200);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Frosted Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-fade-in fixed inset-0 bg-[#050B18]/65 backdrop-blur-[3px]"
      />

      {/* Compact Quick View Specs Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Quick view specs for ${product.name}`}
        className="animate-drawer-up sm:animate-pop-in relative z-10 w-full sm:max-w-[520px] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200/95 shadow-[0_28px_64px_-16px_rgba(5,11,24,0.48)] overflow-hidden max-h-[88dvh] flex flex-col"
      >
        {/* Top Navy Header Strip */}
        <div className="bg-[#071A3D] text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-3 border-b border-[#16366E] shrink-0">
          <div className="animate-slide-tilt-in flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#087BFF]/25 border border-[#00CFFF]/35 font-mono text-[10px] font-bold uppercase tracking-wider text-[#38BDF8] shrink-0">
              <Eye className="w-3 h-3" />
              <span>Quick View</span>
            </span>
            <span className="font-mono text-[11px] text-slate-300 truncate">{product.sku}</span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isOutOfStock
                    ? 'bg-rose-400'
                    : isLowStock
                    ? 'bg-amber-400 animate-telemetry-led'
                    : 'bg-emerald-400 animate-telemetry-led'
                }`}
              />
              <span className={isOutOfStock ? 'text-rose-200' : isLowStock ? 'text-amber-200' : 'text-emerald-200'}>
                {isOutOfStock
                  ? 'Out of Stock'
                  : isLowStock
                  ? `${product.stock} Left`
                  : 'In Stock'}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              playTapSound();
              onClose();
            }}
            aria-label="Close quick view"
            className="motion-press w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white inline-flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Brief Specs Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4">
          {/* Product Identity & Price Summary */}
          <div className="flex items-start gap-3.5">
            <div className="animate-media-flip w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-[#F7FAFE] border border-slate-200/80 p-2 flex items-center justify-center shrink-0 overflow-hidden">
              {hasImage ? (
                <img
                  src={rawImg}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <HardwareArtwork kind={product.artwork} className="w-14 h-14" />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#087BFF] truncate">
                  {categoryLabel}
                </span>
                {hasRatings && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#071A3D] shrink-0">
                    <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                    <span className="tabular-nums">{product.rating.toFixed(1)}</span>
                    <span className="text-[#64748B] font-normal tabular-nums">
                      ({product.reviews})
                    </span>
                  </span>
                )}
              </div>

              <h3 className="font-hero text-[15px] sm:text-base font-extrabold text-[#071A3D] leading-snug line-clamp-2 mt-0.5">
                {product.name}
              </h3>

              <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-lg font-extrabold text-[#071A3D] tabular-nums">
                  ৳{activePrice.toLocaleString('en-IN')}
                </span>
                {hasDiscount && activeOriginalPrice && (
                  <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
                    ৳{activeOriginalPrice.toLocaleString('en-IN')}
                  </span>
                )}
                {discountPct && discountPct > 0 && (
                  <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#087BFF] border border-[#087BFF]/20 tabular-nums">
                    Save {discountPct}%
                  </span>
                )}
              </div>

              {!isOutOfStock && product.stock >= 5 && (
                <p className="mt-0.5 font-mono text-[10.5px] font-medium text-emerald-700 tabular-nums">
                  5+ pcs lab bulk: ৳{getBulkUnitPrice(activePrice, 5).toLocaleString('en-IN')}/ea
                </p>
              )}
            </div>
          </div>

          {/* Concise Hardware Summary */}
          {product.shortDesc && (
            <p
              style={{ '--stagger-delay': '40ms' } as React.CSSProperties}
              className="animate-form-stagger text-xs sm:text-[13px] text-[#475569] leading-relaxed bg-[#F8FAFD] border border-slate-200/75 rounded-xl px-3.5 py-2.5"
            >
              {product.shortDesc}
            </p>
          )}

          {/* Staggered Technical Specs Summary */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#071A3D]">
                <Cpu className="w-3.5 h-3.5 text-[#087BFF]" />
                <span>Brief Specifications</span>
              </span>
              {product.specs.length > specsToShow.length && (
                <span className="font-mono text-[10px] text-[#64748B]">
                  Showing {specsToShow.length} of {product.specs.length}
                </span>
              )}
            </div>

            {specsToShow.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {specsToShow.map((spec, idx) => (
                  <div
                    key={`${spec.label}-${idx}`}
                    style={{ '--stagger-delay': `${Math.min(60 + idx * 35, 240)}ms` } as React.CSSProperties}
                    className="animate-form-stagger spec-row-hover rounded-xl border border-slate-200/85 bg-white px-3 py-2 min-w-0"
                  >
                    <p className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#64748B] truncate">
                      {spec.label}
                    </p>
                    <p className="text-xs font-bold text-[#071A3D] truncate mt-0.5">
                      {spec.value}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64748B] italic">
                Standard lab-tested component ready for robotics & embedded prototyping.
              </p>
            )}
          </div>

          {/* MCU Compatibility / Variant Quick Pills */}
          {(compatibleMcus.length > 0 || (product.variants && product.variants.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {compatibleMcus.map((mcu, idx) => (
                <span
                  key={mcu.id}
                  style={{ '--stagger-delay': `${idx * 30}ms` } as React.CSSProperties}
                  className="animate-chip-bounce inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EFF6FF] border border-[#087BFF]/20 text-[10.5px] font-semibold text-[#071A3D]"
                >
                  <Layers className="w-3 h-3 text-[#087BFF]" />
                  <span>{mcu.shortLabel}</span>
                </span>
              ))}
              {product.variants?.slice(0, 3).map((variant, idx) => (
                <span
                  key={variant}
                  style={{ '--stagger-delay': `${(compatibleMcus.length + idx) * 30}ms` } as React.CSSProperties}
                  className="animate-chip-bounce inline-flex items-center px-2 py-1 rounded-lg bg-[#F5F8FC] border border-slate-200 text-[10.5px] font-mono font-semibold text-[#475569]"
                >
                  {variant}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Sticky Footer Quick Actions */}
        <div className="px-4 sm:px-5 py-3 bg-[#F8FAFD] border-t border-slate-200/90 flex items-center gap-2 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
          <button
            type="button"
            onClick={() => {
              playTapSound();
              onToggleWishlist(product.id);
            }}
            aria-pressed={isWishlisted}
            aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
            className={`motion-press w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              isWishlisted
                ? 'bg-[#071A3D] border-[#071A3D] text-white'
                : 'bg-white border-slate-200 text-[#64748B] hover:text-[#087BFF] hover:border-[#087BFF]/50'
            }`}
          >
            <Heart
              key={isWishlisted ? 'saved' : 'unsaved'}
              className={`w-4 h-4 ${isWishlisted ? 'fill-current animate-heart-pop' : ''}`}
            />
          </button>

          {isOutOfStock ? (
            <button
              type="button"
              onClick={() => {
                playTapSound();
                onClose();
                if (onRequestRestockAlert) {
                  onRequestRestockAlert(product);
                } else {
                  onOpenFullDetail(product);
                }
              }}
              className="motion-press flex-1 h-10 px-3 rounded-xl bg-[#071A3D] hover:bg-[#087BFF] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Bell className="w-3.5 h-3.5 text-[#00CFFF]" />
              <span>{isRestockWatched ? 'Alert Active' : 'Notify When Ready'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleQuickAdd}
              className={`cta-sheen motion-press flex-1 h-10 px-3 rounded-xl text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-all ${
                justAdded
                  ? 'animate-spring-pop bg-[#071A3D] text-white'
                  : isAtCartLimit
                  ? 'bg-slate-200 text-[#071A3D]'
                  : 'bg-[#087BFF] hover:bg-[#0669DB] text-white shadow-[0_6px_16px_-6px_rgba(8,123,255,0.45)]'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="w-3.5 h-3.5 animate-icon-pop text-[#00CFFF]" />
                  <span>Added to Cart</span>
                </>
              ) : isAtCartLimit ? (
                <span>Max in Cart ({inCartQty})</span>
              ) : (
                <>
                  <AnimatedCartIcon className="w-3.5 h-3.5" />
                  <span>Add to Cart</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playTapSound();
              onClose();
              onOpenFullDetail(product);
            }}
            className="motion-press h-10 px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200/90 hover:border-[#087BFF]/50 text-[#071A3D] hover:text-[#087BFF] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <span>Full Specs</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
