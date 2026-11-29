import React from 'react';
import { History, ShoppingCart } from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import { t } from '../lib/i18n';
import { AddToCartResult, Product, StoreLanguage } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';

interface RecentlyViewedStripProps {
  products: Product[];
  language?: StoreLanguage;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity?: number) => AddToCartResult | void;
}

export const RecentlyViewedStrip: React.FC<RecentlyViewedStripProps> = ({
  products,
  language = 'en',
  onSelectProduct,
  onAddToCart,
}) => {
  if (products.length === 0) return null;

  return (
    <section id="recently-viewed" className="py-10 bg-white border-t border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between gap-4 mb-5">
          <div>
            <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#0866F5] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" />
              {t(language, 'section.recentlyViewedKicker')}
            </p>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#071A3D] mt-0.5">
              {t(language, 'section.recentlyViewedTitle')}
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {products.length} {products.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
          {products.map((product) => {
            const hasImage = product.imageUrl && !isWatermarkedUrl(product.imageUrl);
            const inStock = product.stock > 0;
            return (
              <div
                key={product.id}
                className="min-w-[205px] max-w-[220px] snap-start bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-col justify-between shrink-0 hover:border-[#0866F5]/60 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectProduct(product)}
                  className="text-left focus:outline-none group"
                >
                  <div className="h-24 w-full bg-white border border-slate-100 rounded flex items-center justify-center overflow-hidden mb-2.5">
                    {hasImage ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain p-1.5 group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <HardwareArtwork kind={product.artwork} className="w-16 h-16" />
                    )}
                  </div>
                  <p className="text-[10px] font-mono text-slate-500">{product.sku}</p>
                  <h3 className="text-xs font-bold text-[#071A3D] line-clamp-2 mt-0.5 group-hover:text-[#0866F5] transition-colors">
                    {product.name}
                  </h3>
                </button>

                <div className="mt-2.5 pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#071A3D] font-mono tabular-nums">
                    ৳{product.price.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={() => onAddToCart(product, 1)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      inStock
                        ? 'bg-[#071A3D] hover:bg-[#0866F5] text-white cursor-pointer'
                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <ShoppingCart className="w-3 h-3" />
                    {inStock ? 'Add' : 'OOS'}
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
