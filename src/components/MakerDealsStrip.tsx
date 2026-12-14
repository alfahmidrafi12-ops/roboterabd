import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Heart, ShoppingCart, Tag, Zap } from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import { t } from '../lib/i18n';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, Product, StoreLanguage } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';
import { Reveal } from './Reveal';

interface MakerDealsStripProps {
  products: Product[];
  language?: StoreLanguage;
  wishlistIds?: string[];
  sectionId?: string;
  onToggleWishlist?: (productId: string) => void;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity?: number) => AddToCartResult | void;
}

function getTimeLeftInWeeklyCycle(): { days: string; hours: string; mins: string; secs: string } {
  const now = new Date();
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const elapsed = now.getTime() % weekMs;
  const remaining = Math.max(1000, weekMs - elapsed);

  const days = Math.floor(remaining / (24 * 60 * 60 * 1000));
  const hours = Math.floor((remaining % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const mins = Math.floor((remaining % (60 * 60 * 1000)) / (60 * 1000));
  const secs = Math.floor((remaining % (60 * 1000)) / 1000);

  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    mins: String(mins).padStart(2, '0'),
    secs: String(secs).padStart(2, '0'),
  };
}

const DealCycleTimer: React.FC = React.memo(() => {
  const [countdown, setCountdown] = useState(getTimeLeftInWeeklyCycle);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown(getTimeLeftInWeeklyCycle());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="inline-flex items-center gap-1.5 md:gap-3 bg-[#071A3D] text-white border border-[#1B3E78] rounded-lg md:rounded-xl px-2.5 py-1.5 md:px-4 md:py-2.5 self-start md:self-auto shadow-[0_10px_24px_-12px_rgba(7,26,61,0.45)] shrink-0">
      <Clock className="w-3.5 h-3.5 md:w-4 md:h-4 text-[#00CFFF] shrink-0" />
      <span className="hidden sm:inline font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-blue-200">
        Cycle Ends
      </span>
      <span className="font-mono text-[11px] md:text-sm font-extrabold text-white tabular-nums tracking-tight whitespace-nowrap">
        {countdown.days}d : {countdown.hours}h : {countdown.mins}m : {countdown.secs}s
      </span>
    </div>
  );
});
DealCycleTimer.displayName = 'DealCycleTimer';

export const MakerDealsStrip: React.FC<MakerDealsStripProps> = React.memo(({
  products,
  language = 'en',
  wishlistIds = [],
  sectionId = 'maker-deals',
  onToggleWishlist,
  onSelectProduct,
  onAddToCart,
}) => {
  const dealProducts = useMemo(() => {
    const withDiscount = products.filter(
      (p) => p.stock > 0 && p.originalPrice && p.originalPrice > p.price
    );
    const pool =
      withDiscount.length >= 4
        ? withDiscount
        : [
            ...withDiscount,
            ...products.filter((p) => p.stock > 0 && !withDiscount.some((d) => d.id === p.id)),
          ];
    return pool.slice(0, 4);
  }, [products]);

  if (dealProducts.length === 0) return null;

  return (
    <section
      id={sectionId}
      className="scroll-mt-[108px] bg-[#F4F6FA] md:bg-[#F3F7FC] min-[1500px]:bg-transparent"
    >
      {/* MOBILE-ONLY COMPACT 2-COLUMN DEAL CARDS (< 768px) */}
      <div className="md:hidden relative z-20 pointer-events-auto w-full bg-[#F4F6FA] px-3 pt-1 pb-3.5">
        <div className="grid grid-cols-2 gap-2.5">
          {dealProducts.slice(0, 2).map((product) => {
            const hasImage = product.imageUrl && !isWatermarkedUrl(product.imageUrl);
            const discountPct =
              product.originalPrice && product.originalPrice > product.price
                ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
                : 0;
            const isWishlisted = wishlistIds.includes(product.id);

            return (
              <div
                key={product.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  playTapSound();
                  onSelectProduct(product);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    playTapSound();
                    onSelectProduct(product);
                  }
                }}
                aria-label={`View deal for ${product.name}`}
                className="relative bg-white border border-slate-200/90 rounded-2xl p-2 flex flex-col justify-between gap-2 shadow-[0_3px_12px_-6px_rgba(7,26,61,0.09)] active:scale-[0.985] transition-transform cursor-pointer min-w-0 overflow-hidden"
              >
                <div className="flex items-center justify-between gap-1 px-0.5 shrink-0">
                  <div className="min-w-0">
                    {discountPct > 0 ? (
                      <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full bg-gradient-to-br from-[#FF8A1E] to-[#E55B00] text-white font-mono text-[9.5px] font-extrabold tabular-nums leading-none shadow-xs">
                        -{discountPct}%
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[#071A3D] leading-none">
                        <Tag className="w-2.5 h-2.5 text-[#FF7A00]" />
                        <span>DEAL</span>
                      </span>
                    )}
                  </div>

                  {onToggleWishlist && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTapSound();
                        onToggleWishlist(product.id);
                      }}
                      aria-pressed={isWishlisted}
                      aria-label={
                        isWishlisted
                          ? `Remove ${product.name} from wishlist`
                          : `Save ${product.name} to wishlist`
                      }
                      className={`w-7 h-7 rounded-full flex items-center justify-center border transition-colors shrink-0 ${
                        isWishlisted
                          ? 'bg-[#071A3D] border-[#071A3D] text-white'
                          : 'bg-white border-slate-200 text-[#64748B]'
                      }`}
                    >
                      <Heart
                        key={isWishlisted ? 'saved' : 'unsaved'}
                        className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-current animate-heart-pop' : ''}`}
                      />
                    </button>
                  )}
                </div>

                <div className="h-[112px] w-full rounded-xl bg-[#F8FAFC] border border-slate-100 p-1.5 overflow-hidden">
                  <div className="w-full h-full rounded-lg bg-white border border-slate-200/80 p-1.5 flex items-center justify-center overflow-hidden">
                    {hasImage ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="eager"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full w-auto h-auto object-contain"
                      />
                    ) : (
                      <HardwareArtwork kind={product.artwork} className="w-14 h-14" />
                    )}
                  </div>
                </div>

                <div className="min-w-0 px-0.5 pb-0.5">
                  <h3 className="font-hero text-[11.5px] font-semibold text-[#071A3D] leading-[1.25] line-clamp-2 min-h-[1.8rem]">
                    {product.name}
                  </h3>

                  <div className="mt-1 flex items-baseline gap-1.5 overflow-hidden">
                    <p className="font-mono text-[13px] font-extrabold text-[#071A3D] tabular-nums leading-tight shrink-0">
                      ৳{product.price.toLocaleString('en-IN')}
                    </p>
                    {product.originalPrice && product.originalPrice > product.price && (
                      <span className="font-mono text-[10px] text-slate-400 line-through tabular-nums truncate">
                        ৳{product.originalPrice.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* DESKTOP HARDWARE DEALS (>= 768px) — Unchanged */}
      <div className="hidden md:block relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-gradient-to-b from-[#F5F8FC] via-white to-[#F5F8FC] min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-4 sm:px-6 lg:px-10 py-11 sm:py-14 border-y border-slate-200/80">
        <Reveal className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200/80 mb-7">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 mb-1.5">
              <span className="h-[2px] w-5 bg-[#087BFF]" aria-hidden="true" />
              <p className="font-mono text-[11px] font-bold tracking-[0.16em] uppercase text-[#087BFF] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" />
                <span>{t(language, 'section.weeklyDealsKicker')}</span>
              </p>
            </div>
            <h2 className="font-hero text-2xl sm:text-[30px] font-extrabold tracking-[-0.025em] text-[#071A3D] leading-tight">
              {t(language, 'section.weeklyDealsTitle')}
            </h2>
            <p className="text-xs sm:text-sm text-[#475569] mt-1.5 leading-relaxed">
              {t(language, 'section.weeklyDealsSub')}
            </p>
          </div>

          <DealCycleTimer />
        </Reveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {dealProducts.map((product) => {
            const hasImage = product.imageUrl && !isWatermarkedUrl(product.imageUrl);
            const discountPct =
              product.originalPrice && product.originalPrice > product.price
                ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
                : 0;

            return (
              <div
                key={product.id}
                onClick={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('button, a')) return;
                  playTapSound();
                  onSelectProduct(product);
                }}
                className="motion-card-rich group cursor-pointer bg-white border border-slate-200/90 hover:border-[#087BFF]/70 rounded-2xl p-4 flex flex-col justify-between shadow-[0_4px_16px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_20px_38px_-14px_rgba(8,123,255,0.18)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-[10.5px] font-mono font-semibold text-[#64748B] uppercase tracking-wider">
                      {product.sku}
                    </span>
                    {discountPct > 0 ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold px-2 py-0.5 bg-[#087BFF] text-white rounded-md tabular-nums">
                        <Tag className="w-2.5 h-2.5" />
                        <span>-{discountPct}%</span>
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 bg-[#071A3D] text-[#00CFFF] rounded-md uppercase tracking-wider">
                        LAB PICK
                      </span>
                    )}
                  </div>

                  <div className="card-shine card-scan relative h-36 w-full bg-[#F7FAFE] border border-slate-100 rounded-xl overflow-hidden mb-3">
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        onSelectProduct(product);
                      }}
                      aria-label={`View details for ${product.name}`}
                      className="w-full h-full flex items-center justify-center focus:outline-none p-2 pr-9"
                    >
                      {hasImage ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <HardwareArtwork kind={product.artwork} className="w-24 h-24" />
                      )}
                    </button>
                    {onToggleWishlist && (() => {
                      const isWishlisted = wishlistIds.includes(product.id);
                      return (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playTapSound();
                            onToggleWishlist(product.id);
                          }}
                          aria-pressed={isWishlisted}
                          title={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                          aria-label={
                            isWishlisted
                              ? `Remove ${product.name} from wishlist`
                              : `Save ${product.name} to wishlist`
                          }
                          className={`group/heart motion-press absolute top-2 right-2 z-10 w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                            isWishlisted
                              ? 'bg-[#071A3D] border-[#071A3D] text-white'
                              : 'bg-white/95 border-slate-200 text-[#64748B] hover:text-[#087BFF] hover:border-[#087BFF]/50'
                          }`}
                        >
                          <Heart
                            key={isWishlisted ? 'saved' : 'unsaved'}
                            className={`icon-hover-beat w-3.5 h-3.5 ${isWishlisted ? 'fill-current animate-heart-pop' : ''}`}
                          />
                        </button>
                      );
                    })()}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      onSelectProduct(product);
                    }}
                    className="w-full text-left focus:outline-none"
                  >
                    <h3 className="font-hero text-sm font-bold text-[#071A3D] line-clamp-2 group-hover:text-[#087BFF] transition-colors min-h-[2.45rem]">
                      {product.name}
                    </h3>
                  </button>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-base font-extrabold text-[#071A3D] group-hover:text-[#087BFF] transition-colors font-mono tabular-nums">
                      ৳{product.price.toLocaleString('en-IN')}
                    </div>
                    {product.originalPrice && product.originalPrice > product.price && (
                      <div className="text-[11px] text-slate-400 line-through font-mono tabular-nums">
                        ৳{product.originalPrice.toLocaleString('en-IN')}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddToCart(product, 1);
                    }}
                    className="cta-sheen motion-press inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-[#087BFF] hover:bg-[#0669DB] text-white text-xs font-bold tracking-tight transition-colors shadow-[0_6px_14px_-6px_rgba(8,123,255,0.45)] cursor-pointer whitespace-nowrap"
                  >
                    <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                    <span>{t(language, 'product.addToCart')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
});

MakerDealsStrip.displayName = 'MakerDealsStrip';
