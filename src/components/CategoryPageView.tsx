import React from 'react';
import { ArrowLeft, ChevronRight, PackageOpen, X } from 'lucide-react';
import { CATEGORY_STUDIO_MEDIA, isWatermarkedUrl } from '../data/brandMedia';
import { isSafeImageUrl } from '../lib/security';
import { playTapSound } from '../lib/sound';
import {
  AddToCartResult,
  CategoryItem,
  Product,
  StoreLanguage,
} from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';
import { ProductCard } from './ProductCard';
import { SmartBannerImage } from './SmartBannerImage';

interface CategoryPageViewProps {
  category: CategoryItem;
  products: Product[];
  language?: StoreLanguage;
  searchQuery?: string;
  wishlistIds: string[];
  compareIds?: string[];
  cartQtyByProductId?: Record<string, number>;
  restockWatchedIds?: string[];
  onBack: () => void;
  onClearSearch?: () => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare?: (productId: string) => void;
  onAddToCart: (product: Product, quantity: number, variant?: string) => AddToCartResult | void;
  onBuyNow?: (product: Product, quantity: number, variant?: string) => void;
  onOpenDetail: (product: Product) => void;
  onRequestRestockAlert?: (product: Product) => void;
}

export const CategoryPageView: React.FC<CategoryPageViewProps> = ({
  category,
  products,
  language = 'en',
  searchQuery = '',
  wishlistIds,
  compareIds = [],
  cartQtyByProductId = {},
  restockWatchedIds = [],
  onBack,
  onClearSearch,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onBuyNow,
  onOpenDetail,
  onRequestRestockAlert,
}) => {
  const customDesktopBannerUrl = category.bannerImageUrl?.trim() || '';
  const hasDesktopCustomBanner = Boolean(
    customDesktopBannerUrl && isSafeImageUrl(customDesktopBannerUrl)
  );
  const customMobileCandidate = category.mobileBannerImageUrl?.trim() || '';
  const hasDedicatedMobileBanner = Boolean(
    customMobileCandidate && isSafeImageUrl(customMobileCandidate)
  );
  const customMobileBannerUrl = hasDedicatedMobileBanner
    ? customMobileCandidate
    : customDesktopBannerUrl;
  const hasMobileCustomBanner = hasDedicatedMobileBanner || hasDesktopCustomBanner;
  const bannerSize = category.bannerSize ?? 'medium';
  const bannerFit = category.bannerFit ?? 'auto';

  const desktopCustomHeightClass =
    bannerSize === 'compact'
      ? 'md:h-[196px] lg:h-[224px]'
      : bannerSize === 'tall'
      ? 'md:h-[320px] lg:h-[380px]'
      : bannerSize === 'natural'
      ? 'md:h-auto'
      : 'md:h-[260px] lg:h-[304px]';

  const fallbackThumbUrl =
    (category.imageUrl?.trim() && !isWatermarkedUrl(category.imageUrl.trim())
      ? category.imageUrl.trim()
      : CATEGORY_STUDIO_MEDIA[category.id]) || undefined;

  return (
    <section
      aria-label={`${category.name} department catalog`}
      className="bg-[#F4F6FA] min-[1500px]:bg-transparent"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-[#F4F6FA] min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-8 sm:pb-16">
        {/* Compact Top Back & Breadcrumb Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5 sm:mb-4">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                onBack();
              }}
              className="motion-press inline-flex items-center gap-1.5 h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl bg-white hover:bg-[#071A3D] text-[#071A3D] hover:text-white border border-slate-200/95 hover:border-[#071A3D] text-xs sm:text-[13px] font-bold shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-[#64748B] min-w-0">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  onBack();
                }}
                className="hover:text-[#087BFF] font-medium transition-colors cursor-pointer shrink-0"
              >
                Home
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-bold text-[#071A3D] truncate">{category.name}</span>
            </nav>
          </div>

          <span className="font-mono text-[11px] sm:text-xs font-bold text-[#475569] tabular-nums shrink-0">
            {products.length} {products.length === 1 ? 'Product' : 'Products'}
          </span>
        </div>

        {/* Configurable Category Banner (Supports Separate PC & Mobile Images) */}
        <div
          className={`relative w-full rounded-2xl overflow-hidden border border-[#1E3A6E]/55 shadow-[0_14px_34px_-16px_rgba(7,26,61,0.4)] mb-6 sm:mb-8 ${
            hasMobileCustomBanner
              ? 'bg-[#061329]'
              : 'min-h-[148px] sm:min-h-[180px] bg-gradient-to-br from-[#061329] via-[#0B2249] to-[#123269]'
          } ${
            hasDesktopCustomBanner
              ? `md:bg-[#061329] ${desktopCustomHeightClass}`
              : 'md:h-[260px] lg:h-[304px] md:bg-gradient-to-br md:from-[#061329] md:via-[#0B2249] md:to-[#123269]'
          }`}
        >
          {hasMobileCustomBanner && (
            <div className="md:hidden w-full">
              <SmartBannerImage
                src={customMobileBannerUrl}
                alt={`${category.name} banner`}
                mode="responsive"
                fitMode={bannerFit}
              />
            </div>
          )}

          {hasDesktopCustomBanner && (
            <div
              className={`hidden md:block w-full ${
                bannerSize === 'natural' ? 'max-h-[440px] overflow-hidden' : 'h-full'
              }`}
            >
              <SmartBannerImage
                src={customDesktopBannerUrl}
                alt={`${category.name} banner`}
                mode={bannerSize === 'natural' ? 'responsive' : 'fixed'}
                fitMode={bannerFit}
              />
            </div>
          )}

          {(!hasMobileCustomBanner || !hasDesktopCustomBanner) && (
            <div
              className={`relative w-full h-full ${
                hasMobileCustomBanner ? 'hidden md:block' : hasDesktopCustomBanner ? 'md:hidden' : 'block'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_36%,rgba(56,189,248,0.22),transparent_58%)]"
              />
              <div className="relative z-10 w-full h-full px-5 sm:px-8 lg:px-12 py-5 sm:py-7 flex items-center justify-between gap-4 sm:gap-8">
                <div className="min-w-0 flex-1 max-w-2xl space-y-1.5 sm:space-y-2.5">
                  <p className="font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.16em] text-[#38BDF8]">
                    Hardware Category
                  </p>
                  <h1 className="font-hero text-xl sm:text-3xl lg:text-[38px] font-extrabold text-white leading-[1.12] tracking-tight">
                    {category.name}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-300/95">
                    {products.length} genuine components ready for lab &amp; project dispatch across Bangladesh.
                  </p>
                </div>

                {(fallbackThumbUrl || (category.artwork && category.artwork !== 'none')) && (
                  <div className="w-24 h-24 sm:w-40 sm:h-40 lg:w-52 lg:h-52 shrink-0 flex items-center justify-center">
                    <HardwareArtwork
                      kind={category.artwork}
                      imageUrl={fallbackThumbUrl}
                      alt={category.name}
                      fit="contain"
                      className="w-full h-full drop-shadow-[0_14px_28px_rgba(0,0,0,0.45)]"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Active Search Hint (only if user typed a search term inside this category) */}
        {searchQuery.trim().length > 0 && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-xs">
            <span className="text-[#475569]">
              Filtered in <strong>{category.name}</strong> for{' '}
              <strong className="text-[#071A3D]">&ldquo;{searchQuery.trim()}&rdquo;</strong>
            </span>
            {onClearSearch && (
              <button
                type="button"
                onClick={onClearSearch}
                className="inline-flex items-center gap-1 text-[#087BFF] hover:underline font-bold cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        )}

        {/* ONLY This Category's Products Grid Below Banner */}
        {products.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-5">
            {products.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                language={language}
                categoryDisplayName={category.name}
                highlightQuery={searchQuery}
                isWishlisted={wishlistIds.includes(product.id)}
                isRestockWatched={restockWatchedIds.includes(product.id)}
                isCompared={compareIds.includes(product.id)}
                compareLimitReached={compareIds.length >= 3}
                inCartQty={cartQtyByProductId[product.id] ?? 0}
                eagerImage={index < 8}
                onToggleWishlist={onToggleWishlist}
                onToggleCompare={onToggleCompare}
                onAddToCart={onAddToCart}
                onBuyNow={onBuyNow}
                onOpenDetail={onOpenDetail}
                onRequestRestockAlert={onRequestRestockAlert}
              />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/90 py-14 px-6 text-center max-w-md mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-[#F4F6FA] border border-slate-200/80 flex items-center justify-center mx-auto text-[#64748B] mb-3">
              <PackageOpen className="w-6 h-6" />
            </div>
            <h2 className="font-hero text-base font-bold text-[#071A3D]">
              No products found in {category.name}
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              {searchQuery.trim()
                ? 'Try clearing the search query to see all items in this category.'
                : 'New inventory is being updated for this category.'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2.5">
              {searchQuery.trim() && onClearSearch && (
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="motion-press h-10 px-4.5 rounded-xl bg-[#087BFF] hover:bg-[#0669DB] text-white text-xs sm:text-[13px] font-bold cursor-pointer"
                >
                  Clear Search
                </button>
              )}
              <button
                type="button"
                onClick={onBack}
                className="motion-press h-10 px-4.5 rounded-xl bg-[#071A3D] hover:bg-[#087BFF] text-white text-xs sm:text-[13px] font-bold cursor-pointer"
              >
                Back to Shop
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
