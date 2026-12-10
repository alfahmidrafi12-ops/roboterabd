import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Tag, Ticket } from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import { DEFAULT_PROMO_CODES } from '../data/catalog';
import {
  isSafeImageUrl,
  sanitizeSafeExternalHref,
  sanitizeSafeRelativeOrHttpHref,
} from '../lib/security';
import { BannerItem, CategoryId, Product, PromoCode } from '../types/store';
import { playStepTickSound, playTapSound } from '../lib/sound';
import { HardwareArtwork } from './HardwareArtwork';

function resolveBannerLink(raw?: string): { kind: 'external' | 'internal'; href: string } | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  if (
    !/^(https?:\/\/|\/|#)/i.test(candidate) &&
    /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(candidate)
  ) {
    candidate = `https://${candidate}`;
  }
  const external = sanitizeSafeExternalHref(candidate);
  if (external) {
    return { kind: 'external', href: external };
  }
  const internal = sanitizeSafeRelativeOrHttpHref(candidate);
  if (internal && (internal.startsWith('#') || internal.startsWith('/'))) {
    return { kind: 'internal', href: internal };
  }
  return null;
}

interface ScrollingBannerSectionProps {
  banners: BannerItem[];
  promoCodes?: PromoCode[];
  products?: Product[];
  onSelectCategory: (categoryId: CategoryId) => void;
  onSelectProduct?: (product: Product) => void;
  onOpenOffer?: () => void;
}

const AUTO_INTERVAL_MS = 3800;

export const ScrollingBannerSection: React.FC<ScrollingBannerSectionProps> = ({
  banners,
  promoCodes = DEFAULT_PROMO_CODES,
  products = [],
  onSelectCategory,
  onSelectProduct,
  onOpenOffer,
}) => {
  const activeBanners = banners.filter((b) => b.active);
  const count = activeBanners.length;

  const activePromos = useMemo(() => {
    const active = promoCodes.filter((p) => p.active);
    return active.length > 0 ? active : DEFAULT_PROMO_CODES;
  }, [promoCodes]);

  const sideDealProducts = useMemo(() => {
    const withDiscount = products.filter(
      (p) => p.stock > 0 && p.originalPrice && p.originalPrice > p.price
    );
    const pool =
      withDiscount.length >= 2
        ? withDiscount
        : [
            ...withDiscount,
            ...products.filter((p) => p.stock > 0 && !withDiscount.some((d) => d.id === p.id)),
          ];
    return pool.slice(0, 2);
  }, [products]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [cycleKey, setCycleKey] = useState(0);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [offerIdx, setOfferIdx] = useState(0);

  const activeRef = useRef(activeIndex);
  activeRef.current = activeIndex;

  useEffect(() => {
    if (activePromos.length <= 1) return;
    const id = window.setInterval(() => {
      setOfferIdx((prev) => (prev + 1) % activePromos.length);
    }, 4200);
    return () => window.clearInterval(id);
  }, [activePromos.length]);

  useEffect(() => {
    if (activeIndex >= count && count > 0) {
      setActiveIndex(0);
    }
  }, [count, activeIndex]);

  const advanceTo = (targetIdx: number) => {
    if (count <= 1) return;
    const normalized = ((targetIdx % count) + count) % count;
    if (normalized === activeRef.current) return;
    setActiveIndex(normalized);
    setCycleKey((k) => k + 1);
  };

  useEffect(() => {
    if (count <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      advanceTo((activeRef.current + 1) % count);
    }, AUTO_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [count, cycleKey, isPaused]);

  if (count === 0) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0]?.clientX ?? null);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null || count <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX;
    const delta = touchStartX - endX;
    if (Math.abs(delta) > 24) {
      advanceTo(delta > 0 ? activeIndex + 1 : activeIndex - 1);
    }
    setTouchStartX(null);
  };

  const activeBanner = activeBanners[activeIndex] ?? activeBanners[0];
  const resolvedLink = activeBanner ? resolveBannerLink(activeBanner.linkUrl) : null;
  const activeCustomImg = activeBanner?.imageUrl?.trim();
  const hasCustomImg = Boolean(activeCustomImg && isSafeImageUrl(activeCustomImg));

  const currentPromo = activePromos[offerIdx % activePromos.length] ?? activePromos[0];
  const promoBadgeText =
    currentPromo.discountType === 'percent'
      ? `-${currentPromo.discountValue}%`
      : `-৳${currentPromo.discountValue.toLocaleString('en-IN')}`;
  const promoHeadline = currentPromo.firstOrderOnly
    ? 'First-Order Mystery Offer'
    : 'Spin & Win Offer';

  const handleBannerActivate = () => {
    if (!activeBanner) return;
    playTapSound();
    if (resolvedLink?.kind === 'external') {
      window.open(resolvedLink.href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (resolvedLink?.kind === 'internal') {
      const target = resolvedLink.href;
      if (target.startsWith('#')) {
        if (target === '#track' || target.startsWith('#track=')) {
          window.location.hash = target;
          return;
        }
        const el = document.getElementById(target.slice(1));
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        window.location.hash = target;
        return;
      }
      window.location.assign(target);
      return;
    }
    onSelectCategory(activeBanner.targetCategory);
  };

  const handleClaimOffer = () => {
    playTapSound();
    if (onOpenOffer) {
      onOpenOffer();
      return;
    }
    document.getElementById('first-order')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section
      id="campaigns"
      aria-label="Featured campaigns and deals"
      className="cv-section scroll-mt-[120px] bg-[#F4F6FA] min-[1500px]:bg-transparent min-[1500px]:pointer-events-none"
    >
      {/* MOBILE-ONLY SLIM WIDE OFFER STRIP + COMPACT DARK BANNER (< 768px) */}
      <div className="md:hidden relative z-20 pointer-events-auto w-full bg-[#F4F6FA] px-3 pt-3 pb-2.5 space-y-2.5">
        <div
          key={currentPromo.code}
          className="animate-fade-in w-full rounded-xl border-[1.5px] border-[#071A3D] bg-gradient-to-r from-[#FFFBEB] via-[#FEF9C3]/85 to-[#FFF7ED] px-2.5 py-2 flex items-center justify-between gap-2 shadow-[0_6px_18px_-8px_rgba(255,122,0,0.38)]"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#F59E0B] ring-3 ring-[#FF7A00]/20 flex items-center justify-center text-white shrink-0 shadow-xs">
              <Ticket className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-hero text-[12.5px] font-extrabold text-[#071A3D] truncate leading-tight">
                {promoHeadline}
              </p>
              <p className="text-[10.5px] font-medium text-[#475569] truncate leading-tight">
                Spin to unlock secret discount
              </p>
            </div>
          </div>

          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FDE047] border border-[#071A3D]/20 text-[#071A3D] font-mono text-[12px] font-black -rotate-2 shadow-xs tabular-nums shrink-0">
            {promoBadgeText}
          </span>

          <button
            type="button"
            onClick={handleClaimOffer}
            className="motion-press cta-sheen h-8 px-3 rounded-lg bg-[#FF7A00] active:bg-[#E06800] text-white text-[11.5px] font-extrabold whitespace-nowrap shrink-0 shadow-[0_4px_14px_-3px_rgba(255,122,0,0.7)]"
          >
            Claim now
          </button>
        </div>

        {activeBanner && (
          <div
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className={`relative w-full rounded-2xl overflow-hidden border border-[#1E3A6E]/55 shadow-[0_12px_28px_-14px_rgba(7,26,61,0.45)] ${
              hasCustomImg
                ? 'bg-[#061329]'
                : 'min-h-[154px] bg-gradient-to-r from-[#061329] via-[#0B2249] to-[#123269]'
            }`}
          >
            {hasCustomImg ? (
              <button
                type="button"
                onClick={handleBannerActivate}
                aria-label={`${activeBanner.title} — ${activeBanner.ctaLabel}`}
                className="relative z-10 block w-full focus:outline-none"
              >
                <img
                  key={`mob-ban-full-${cycleKey}-${activeBanner.id}`}
                  src={activeCustomImg}
                  alt={activeBanner.title || 'Featured Robotics Campaign'}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="animate-fade-in w-full h-auto block"
                />
              </button>
            ) : (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_82%_32%,rgba(56,189,248,0.2),transparent_58%)]"
                />
                <button
                  type="button"
                  onClick={handleBannerActivate}
                  aria-label={`${activeBanner.title} — ${activeBanner.ctaLabel}`}
                  className="relative z-10 w-full min-h-[154px] px-4 pb-9 pt-3.5 flex items-center justify-between gap-2.5 text-left focus:outline-none"
                >
                  <div
                    key={`mob-ban-txt-${cycleKey}-${activeBanner.id}`}
                    className="animate-fade-in min-w-0 flex-1 pr-1"
                  >
                    <p className="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#38BDF8] truncate mb-0.5">
                      {activeBanner.kicker}
                    </p>
                    <h3 className="font-hero text-[16px] font-extrabold text-white leading-[1.2] line-clamp-2">
                      {activeBanner.title}
                    </h3>
                    {activeBanner.subtitle && (
                      <p className="mt-1 text-[11px] text-slate-300/90 leading-snug line-clamp-2">
                        {activeBanner.subtitle}
                      </p>
                    )}
                  </div>

                  <div
                    key={`mob-ban-img-${cycleKey}-${activeBanner.id}`}
                    className="animate-fade-in w-[108px] h-[96px] shrink-0 flex items-center justify-center"
                  >
                    <HardwareArtwork
                      kind={activeBanner.artwork}
                      imageUrl={activeBanner.imageUrl}
                      alt={activeBanner.title}
                      fit="contain"
                      className="w-full h-full drop-shadow-[0_8px_16px_rgba(0,0,0,0.45)]"
                    />
                  </div>
                </button>
              </>
            )}

            {count > 1 && (
              <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#050E20]/75 backdrop-blur-sm border border-white/10">
                {activeBanners.map((banner, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={banner.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playStepTickSound(idx > activeIndex);
                        advanceTo(idx);
                      }}
                      aria-label={`View campaign ${idx + 1}: ${banner.title}`}
                      aria-current={isActive ? 'true' : undefined}
                      className={`h-1.5 rounded-full transition-all duration-200 ${
                        isActive ? 'w-5 bg-white' : 'w-1.5 bg-white/40'
                      }`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* DESKTOP REFERENCE HERO REPLACEMENT (>= 768px): OFFER STRIP + WIDE BANNER + 2 DEAL CARDS */}
      <div className="hidden md:block relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-[#F4F6FA] min-[1500px]:border-x min-[1500px]:border-slate-200/90 md:px-6 lg:px-8 pt-5 pb-6 space-y-4">
        {/* 1. Full-Width Eye-Catching Offer Strip */}
        <div
          key={`desk-promo-${currentPromo.code}`}
          className="animate-fade-in w-full rounded-xl border-[1.5px] border-[#071A3D] bg-gradient-to-r from-[#FFFBEB] via-[#FEF9C3]/85 to-[#FFF7ED] px-4 py-2.5 flex items-center justify-between gap-4 shadow-[0_8px_22px_-10px_rgba(255,122,0,0.4)]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#F59E0B] ring-4 ring-[#FF7A00]/20 flex items-center justify-center text-white shrink-0 shadow-xs">
              <Ticket className="w-4 h-4" />
            </div>
            <p className="text-sm text-[#071A3D] truncate">
              <strong className="font-hero font-extrabold">{promoHeadline}</strong>
              <span className="mx-2 text-amber-400">·</span>
              <span className="text-xs font-medium text-[#334155]">
                Spin the wheel to reveal a single-use account discount
              </span>
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center px-3 py-1 rounded-md bg-[#FDE047] border border-[#071A3D]/25 text-[#071A3D] font-mono text-xs font-black -rotate-2 shadow-sm tabular-nums">
              {promoBadgeText}
            </span>
            <button
              type="button"
              onClick={handleClaimOffer}
              className="motion-press cta-sheen h-9 px-4 rounded-lg bg-[#FF7A00] hover:bg-[#E06800] text-white text-xs font-extrabold whitespace-nowrap transition-colors shadow-[0_6px_16px_-4px_rgba(255,122,0,0.68)] cursor-pointer inline-flex items-center gap-1.5"
            >
              <span>Claim offer</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 2. Main Row: Wide Banner Carousel Left (8/9 cols) + 2 Stacked Horizontal Deals Right (4/3 cols) */}
        <div className="grid grid-cols-12 gap-4 lg:gap-5 items-stretch md:h-[296px] lg:h-[328px]">
          {/* Left Wide Rounded Banner Carousel */}
          <div
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            className={`${
              sideDealProducts.length > 0 ? 'col-span-8 xl:col-span-9' : 'col-span-12'
            } group relative h-full rounded-2xl overflow-hidden border border-[#1E3A6E]/55 bg-gradient-to-br from-[#061329] via-[#0B2249] to-[#123269] shadow-[0_14px_34px_-16px_rgba(7,26,61,0.42)] flex`}
          >
            {activeBanner && hasCustomImg ? (
              <button
                type="button"
                onClick={handleBannerActivate}
                aria-label={`${activeBanner.title} — ${activeBanner.ctaLabel}`}
                className="relative z-10 block w-full h-full overflow-hidden focus:outline-none cursor-pointer"
              >
                <img
                  key={`desk-ban-full-${cycleKey}-${activeBanner.id}`}
                  src={activeCustomImg}
                  alt={activeBanner.title || 'Featured Robotics Campaign'}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="animate-fade-in w-full h-full object-cover object-center block"
                />
              </button>
            ) : (
              activeBanner && (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_78%_38%,rgba(56,189,248,0.22),transparent_58%)]"
                  />
                  <button
                    type="button"
                    onClick={handleBannerActivate}
                    aria-label={`${activeBanner.title} — ${activeBanner.ctaLabel}`}
                    className="relative z-10 w-full px-8 lg:px-11 py-8 pb-12 flex items-center justify-between gap-8 text-left focus:outline-none cursor-pointer"
                  >
                    <div
                      key={`desk-ban-txt-${cycleKey}-${activeBanner.id}`}
                      className="animate-fade-in max-w-lg space-y-3"
                    >
                      <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[#38BDF8]">
                        {activeBanner.kicker}
                      </p>
                      <h2 className="font-hero text-2xl lg:text-[36px] font-extrabold text-white leading-[1.12] tracking-tight line-clamp-2">
                        {activeBanner.title}
                      </h2>
                      <p className="text-sm lg:text-[15px] text-slate-300 leading-relaxed line-clamp-2">
                        {activeBanner.subtitle}
                      </p>
                      <div className="pt-1">
                        <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-white/30 bg-white/10 group-hover:bg-white/20 text-white text-xs font-bold transition-colors">
                          <span>{activeBanner.ctaLabel || 'Shop now'}</span>
                          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </div>

                    <div
                      key={`desk-ban-img-${cycleKey}-${activeBanner.id}`}
                      className="animate-fade-in w-48 h-48 lg:w-60 lg:h-60 shrink-0 flex items-center justify-center transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                    >
                      <HardwareArtwork
                        kind={activeBanner.artwork}
                        imageUrl={activeBanner.imageUrl}
                        alt={activeBanner.title}
                        fit="contain"
                        className="w-full h-full drop-shadow-[0_14px_28px_rgba(0,0,0,0.45)]"
                      />
                    </div>
                  </button>
                </>
              )
            )}

            {/* Hover Arrows */}
            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playStepTickSound(false);
                    advanceTo(activeIndex - 1);
                  }}
                  aria-label="Previous campaign banner"
                  className="opacity-0 group-hover:opacity-100 transition-opacity absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#050E20]/70 hover:bg-[#087BFF] text-white border border-white/15 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playStepTickSound(true);
                    advanceTo(activeIndex + 1);
                  }}
                  aria-label="Next campaign banner"
                  className="opacity-0 group-hover:opacity-100 transition-opacity absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#050E20]/70 hover:bg-[#087BFF] text-white border border-white/15 flex items-center justify-center backdrop-blur-sm cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                {/* Bottom Centered Floating Dots Pill */}
                <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#050E20]/75 backdrop-blur-md border border-white/10">
                  {activeBanners.map((banner, idx) => {
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={banner.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playStepTickSound(idx > activeIndex);
                          advanceTo(idx);
                        }}
                        aria-label={`View campaign ${idx + 1}: ${banner.title}`}
                        aria-current={isActive ? 'true' : undefined}
                        className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                          isActive ? 'w-6 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'
                        }`}
                      />
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Right Column: 2 Stacked Horizontal Deal Cards */}
          {sideDealProducts.length > 0 && (
            <div className="col-span-4 xl:col-span-3 h-full flex flex-col gap-3.5">
              {sideDealProducts.map((product) => {
                const hasImage = product.imageUrl && !isWatermarkedUrl(product.imageUrl);
                const discountPct =
                  product.originalPrice && product.originalPrice > product.price
                    ? Math.round(
                        ((product.originalPrice - product.price) / product.originalPrice) * 100
                      )
                    : 0;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      if (onSelectProduct) {
                        onSelectProduct(product);
                      } else {
                        onSelectCategory(product.category);
                      }
                    }}
                    className="group flex-1 min-h-0 bg-white rounded-2xl border border-slate-200/95 hover:border-[#087BFF]/70 px-3.5 py-3 lg:px-4 lg:py-3.5 flex items-center gap-3.5 shadow-[0_4px_14px_-8px_rgba(7,26,61,0.09)] hover:shadow-[0_14px_26px_-12px_rgba(8,123,255,0.22)] transition-all duration-200 text-left cursor-pointer"
                  >
                    <div className="w-20 h-20 lg:w-[88px] lg:h-[88px] rounded-xl bg-[#F5F8FC] border border-slate-200/70 p-2 shrink-0 flex items-center justify-center overflow-hidden">
                      <HardwareArtwork
                        kind={product.artwork}
                        imageUrl={hasImage ? product.imageUrl : undefined}
                        alt={product.name}
                        fit="contain"
                        className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>

                    <div className="min-w-0 flex-1 flex flex-col justify-between h-full py-0.5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold tracking-wider text-[#64748B] uppercase">
                            <Tag className="w-3 h-3 text-[#FF7A00]" />
                            DEAL
                          </span>
                          {discountPct > 0 && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#FDE047] text-[#071A3D] font-mono text-[10.5px] font-extrabold leading-none tabular-nums shadow-2xs">
                              -{discountPct}%
                            </span>
                          )}
                        </div>

                        <h3 className="mt-1.5 text-[13px] lg:text-[13.5px] font-bold text-[#071A3D] group-hover:text-[#087BFF] leading-[1.28] line-clamp-2 transition-colors">
                          {product.name}
                        </h3>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="font-mono text-[15px] lg:text-[16px] font-extrabold text-[#071A3D] tabular-nums">
                            ৳{product.price.toLocaleString('en-IN')}
                          </span>
                          {product.originalPrice && product.originalPrice > product.price && (
                            <span className="font-mono text-[11.5px] text-slate-400 line-through tabular-nums">
                              ৳{product.originalPrice.toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#087BFF] group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
