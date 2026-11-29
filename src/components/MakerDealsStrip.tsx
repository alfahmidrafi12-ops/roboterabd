import React, { useEffect, useMemo, useState } from 'react';
import { Clock, ShoppingCart, Tag, Zap } from 'lucide-react';
import { t } from '../lib/i18n';
import { isWatermarkedUrl } from '../data/brandMedia';
import { AddToCartResult, Product, StoreLanguage } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';

interface MakerDealsStripProps {
  products: Product[];
  language?: StoreLanguage;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity?: number) => AddToCartResult | void;
}

function getTimeLeftInWeeklyCycle(): { days: string; hours: string; mins: string; secs: string } {
  const now = new Date();
  // Weekly cycle resets every Sunday 23:59:59 UTC+6 (approximate consistent 7-day cycle)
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

export const MakerDealsStrip: React.FC<MakerDealsStripProps> = ({
  products,
  language = 'en',
  onSelectProduct,
  onAddToCart,
}) => {
  const [countdown, setCountdown] = useState(getTimeLeftInWeeklyCycle);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown(getTimeLeftInWeeklyCycle());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const dealProducts = useMemo(() => {
    const withDiscount = products.filter(
      (p) => p.stock > 0 && p.originalPrice && p.originalPrice > p.price
    );
    const pool = withDiscount.length >= 4
      ? withDiscount
      : [
          ...withDiscount,
          ...products.filter((p) => p.stock > 0 && !withDiscount.some((d) => d.id === p.id)),
        ];
    return pool.slice(0, 4);
  }, [products]);

  if (dealProducts.length === 0) return null;

  return (
    <section id="maker-deals" className="py-10 bg-slate-50 border-y border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#0866F5] flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              {t(language, 'section.weeklyDealsKicker')}
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#071A3D] mt-1">
              {t(language, 'section.weeklyDealsTitle')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              {t(language, 'section.weeklyDealsSub')}
            </p>
          </div>

          <div className="inline-flex items-center gap-2.5 bg-white border border-slate-200 rounded-md px-3.5 py-2 self-start md:self-auto">
            <Clock className="w-4 h-4 text-[#0866F5]" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Cycle Ends
            </span>
            <span className="font-mono text-sm font-bold text-[#071A3D] tabular-nums">
              {countdown.days}d : {countdown.hours}h : {countdown.mins}m : {countdown.secs}s
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {dealProducts.map((product) => {
            const hasImage = product.imageUrl && !isWatermarkedUrl(product.imageUrl);
            const discountPct =
              product.originalPrice && product.originalPrice > product.price
                ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
                : 0;

            return (
              <div
                key={product.id}
                className="group bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between hover:border-[#0866F5]/60 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <span className="text-[10px] font-mono font-semibold text-slate-500 uppercase">
                      {product.sku}
                    </span>
                    {discountPct > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                        <Tag className="w-2.5 h-2.5" />
                        -{discountPct}%
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-50 text-[#0866F5] border border-blue-200 rounded">
                        LAB PICK
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectProduct(product)}
                    className="w-full text-left focus:outline-none"
                  >
                    <div className="h-32 w-full bg-slate-50 border border-slate-100 rounded flex items-center justify-center overflow-hidden mb-3">
                      {hasImage ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-2 group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <HardwareArtwork kind={product.artwork} className="w-24 h-24" />
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#071A3D] line-clamp-2 group-hover:text-[#0866F5] transition-colors">
                      {product.name}
                    </h3>
                  </button>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-base font-extrabold text-[#071A3D] font-mono tabular-nums">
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#071A3D] hover:bg-[#0866F5] text-white text-xs font-semibold transition-colors cursor-pointer"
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
};
