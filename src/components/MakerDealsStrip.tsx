import React, { useEffect, useMemo, useState } from 'react';
import { Clock, ShoppingCart, Tag, Zap } from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import { t } from '../lib/i18n';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, Product, StoreLanguage } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';
import { Reveal } from './Reveal';

interface MakerDealsStripProps {
  products: Product[];
  language?: StoreLanguage;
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
    <div className="inline-flex items-center gap-3 bg-[#071A3D] text-white border border-[#1B3E78] rounded-xl px-4 py-2.5 self-start md:self-auto shadow-[0_10px_24px_-12px_rgba(7,26,61,0.45)]">
      <Clock className="w-4 h-4 text-[#00CFFF] shrink-0" />
      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-blue-200">
        Cycle Ends
      </span>
      <span className="font-mono text-sm font-extrabold text-white tabular-nums tracking-tight">
        {countdown.days}d : {countdown.hours}h : {countdown.mins}m : {countdown.secs}s
      </span>
    </div>
  );
});
DealCycleTimer.displayName = 'DealCycleTimer';

export const MakerDealsStrip: React.FC<MakerDealsStripProps> = React.memo(({
  products,
  language = 'en',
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
      id="maker-deals"
      className="scroll-mt-[108px] bg-[#F3F7FC] min-[1500px]:bg-transparent min-[1500px]:pointer-events-none"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-gradient-to-b from-[#F5F8FC] via-white to-[#F5F8FC] min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-4 sm:px-6 lg:px-10 py-11 sm:py-14 border-y border-slate-200/80">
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
                className="motion-card-rich group bg-white border border-slate-200/90 hover:border-[#087BFF]/70 rounded-2xl p-4 flex flex-col justify-between shadow-[0_4px_16px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_20px_38px_-14px_rgba(8,123,255,0.18)]"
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

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      onSelectProduct(product);
                    }}
                    className="w-full text-left focus:outline-none"
                  >
                    <div className="card-shine card-scan relative h-36 w-full bg-[#F7FAFE] border border-slate-100 rounded-xl flex items-center justify-center overflow-hidden mb-3">
                      {hasImage ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="eager"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-2.5 group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <HardwareArtwork kind={product.artwork} className="w-24 h-24" />
                      )}
                    </div>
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
                    onClick={() => onAddToCart(product, 1)}
                    className="cta-sheen motion-press inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#087BFF] hover:bg-[#0669DB] text-white text-xs font-bold uppercase tracking-wider transition-colors shadow-[0_6px_14px_-6px_rgba(8,123,255,0.45)] cursor-pointer"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Add</span>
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
