import React from 'react';
import { Heart, History, ShoppingCart } from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import { t } from '../lib/i18n';
import { playTapSound } from '../lib/sound';
import { AddToCartResult, Product, StoreLanguage } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';
import { Reveal } from './Reveal';

interface RecentlyViewedStripProps {
  products: Product[];
  language?: StoreLanguage;
  wishlistIds?: string[];
  onToggleWishlist?: (productId: string) => void;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity?: number) => AddToCartResult | void;
}

export const RecentlyViewedStrip: React.FC<RecentlyViewedStripProps> = ({
  products,
  language = 'en',
  wishlistIds = [],
  onToggleWishlist,
  onSelectProduct,
  onAddToCart,
}) => {
  if (products.length === 0) return null;

  return (
    <section
      id="recently-viewed"
      className="bg-[#F3F7FC] min-[1500px]:bg-transparent"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-white min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-3 sm:px-6 lg:px-10 py-5 sm:py-12 border-t border-slate-200/80">
        <Reveal className="flex items-end justify-between gap-4 pb-3 sm:pb-4 border-b border-slate-100 mb-4 sm:mb-6">
          <div>
            <div className="inline-flex items-center gap-2 mb-1">
              <span className="h-[2px] w-4 bg-[#087BFF]" aria-hidden="true" />
              <p className="font-mono text-[11px] font-bold tracking-[0.16em] uppercase text-[#087BFF] flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                <span>{t(language, 'section.recentlyViewedKicker')}</span>
              </p>
            </div>
            <h2 className="font-hero text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#071A3D]">
              {t(language, 'section.recentlyViewedTitle')}
            </h2>
          </div>
          <span className="font-mono text-xs font-semibold text-[#64748B] tabular-nums">
            {products.length} {products.length === 1 ? 'item' : 'items'}
          </span>
        </Reveal>

        <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 snap-x snap-mandatory no-scrollbar">
          {products.map((product) => {
            const hasImage = product.imageUrl && !isWatermarkedUrl(product.imageUrl);
            const inStock = product.stock > 0;
            return (
              <div
                key={product.id}
                onClick={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('button, a')) return;
                  playTapSound();
                  onSelectProduct(product);
                }}
                className="motion-card-rich group cursor-pointer min-w-[196px] max-w-[220px] sm:min-w-[215px] sm:max-w-[230px] snap-start bg-white border border-slate-200/90 hover:border-[#087BFF]/70 rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between shrink-0 shadow-[0_4px_14px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_16px_30px_-14px_rgba(8,123,255,0.16)]"
              >
                <div>
                  <div className="card-shine card-scan relative h-28 w-full bg-[#F7FAFE] border border-slate-100 rounded-xl overflow-hidden mb-3">
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        onSelectProduct(product);
                      }}
                      aria-label={`View details for ${product.name}`}
                      className="w-full h-full flex items-center justify-center focus:outline-none"
                    >
                      {hasImage ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-2 group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <HardwareArtwork kind={product.artwork} className="w-16 h-16" />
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
                          className={`group/heart motion-press absolute top-2 right-2 z-10 w-8 h-8 sm:w-7 sm:h-7 rounded-full flex items-center justify-center border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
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
                    <p className="text-[10px] font-mono font-semibold text-[#64748B] uppercase tracking-wider">
                      {product.sku}
                    </p>
                    <h3 className="font-hero text-xs sm:text-[13px] font-bold text-[#071A3D] line-clamp-2 mt-0.5 group-hover:text-[#087BFF] transition-colors min-h-[2.2rem]">
                      {product.name}
                    </h3>
                  </button>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-[#071A3D] font-mono tabular-nums">
                    ৳{product.price.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddToCart(product, 1);
                    }}
                    className={`cta-sheen motion-press inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-colors ${
                      inStock
                        ? 'bg-[#071A3D] hover:bg-[#087BFF] text-white cursor-pointer'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <ShoppingCart className="w-3 h-3" />
                    <span>{inStock ? 'Add' : 'OOS'}</span>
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
