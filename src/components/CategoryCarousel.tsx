import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Image as ImageIcon } from 'lucide-react';
import { CATEGORY_STUDIO_MEDIA, isWatermarkedUrl } from '../data/brandMedia';
import { playTapSound } from '../lib/sound';
import { CategoryId, CategoryItem } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';

interface CategoryCarouselProps {
  categories: CategoryItem[];
  activeCategory: CategoryId;
  onSelectCategory: (id: CategoryId) => void;
}

const DESKTOP_INITIAL_COUNT = 14; // 7 per row x max 2 rows

function resolveCategoryPhoto(category: CategoryItem): string | null {
  const custom = category.imageUrl?.trim();
  if (custom && !isWatermarkedUrl(custom)) {
    return custom;
  }
  if (CATEGORY_STUDIO_MEDIA[category.id]) {
    return CATEGORY_STUDIO_MEDIA[category.id];
  }
  if (category.artwork && category.artwork !== 'none' && CATEGORY_STUDIO_MEDIA[category.artwork]) {
    return CATEGORY_STUDIO_MEDIA[category.artwork];
  }
  return null;
}

export const CategoryCarousel: React.FC<CategoryCarouselProps> = React.memo(({
  categories,
  activeCategory,
  onSelectCategory,
}) => {
  const visibleCategories = useMemo(
    () => categories.filter((c) => c.active !== false),
    [categories]
  );
  const [showAll, setShowAll] = useState(false);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (
      activeCategory !== 'all' &&
      visibleCategories.slice(DESKTOP_INITIAL_COUNT).some((c) => c.id === activeCategory)
    ) {
      setShowAll(true);
    }
  }, [activeCategory, visibleCategories]);

  if (visibleCategories.length === 0) return null;

  const displayedCategories = showAll
    ? visibleCategories
    : visibleCategories.slice(0, DESKTOP_INITIAL_COUNT);
  const remainingCount = Math.max(0, visibleCategories.length - DESKTOP_INITIAL_COUNT);

  return (
    <section
      id="categories"
      aria-label="Shop by category"
      className="hidden md:block scroll-mt-[120px] bg-[#F4F6FA] min-[1500px]:bg-transparent"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-[#F4F6FA] min-[1500px]:border-x min-[1500px]:border-slate-200/90 md:px-6 lg:px-8 pt-1 pb-6">
        <div className="flex items-center justify-between gap-3 mb-3.5">
          <h2 className="font-hero text-[18px] lg:text-[20px] font-extrabold text-[#071A3D] tracking-tight">
            Shop by Category
          </h2>
          {activeCategory !== 'all' && (
            <button
              type="button"
              onClick={() => {
                playTapSound();
                onSelectCategory('all');
              }}
              className="animate-spring-pop motion-press px-3 py-1 rounded-full bg-[#FDE047] hover:bg-[#FACC15] text-[#071A3D] text-[11.5px] font-extrabold transition-colors cursor-pointer"
            >
              Show all
            </button>
          )}
        </div>

        <div className="grid grid-cols-7 gap-2.5 lg:gap-3.5">
          {displayedCategories.map((category, idx) => {
            const isSelected = activeCategory === category.id;
            const resolvedPhoto = resolveCategoryPhoto(category);
            const imgSrc = brokenIds[category.id] ? null : resolvedPhoto;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => {
                  playTapSound();
                  onSelectCategory(isSelected ? 'all' : category.id);
                }}
                style={{ '--stagger-delay': `${Math.min(idx * 24, 240)}ms` } as React.CSSProperties}
                className={`animate-stagger-scale motion-card-rich motion-press group rounded-2xl border p-2 lg:p-2.5 flex flex-col items-center text-center transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                  isSelected
                    ? 'bg-[#071A3D] border-[#071A3D] text-white shadow-[0_12px_24px_-12px_rgba(7,26,61,0.45)]'
                    : 'bg-white border-slate-200/95 hover:border-[#071A3D]/40 text-[#071A3D] shadow-[0_2px_10px_-6px_rgba(7,26,61,0.08)] hover:shadow-[0_12px_24px_-12px_rgba(7,26,61,0.16)]'
                }`}
              >
                <div
                  className={`w-full aspect-[4/3] rounded-xl overflow-hidden flex items-center justify-center p-2 shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-white/10 border border-white/10'
                      : 'bg-[#F1F5F9]/85 border border-slate-200/60'
                  }`}
                >
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={category.name}
                      referrerPolicy="no-referrer"
                      loading={idx < 7 ? 'eager' : 'lazy'}
                      decoding="async"
                      onError={() => {
                        if (!brokenIds[category.id]) {
                          setBrokenIds((prev) => ({ ...prev, [category.id]: true }));
                        }
                      }}
                      className="w-full h-full object-contain object-center transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : category.artwork && category.artwork !== 'none' ? (
                    <HardwareArtwork
                      kind={category.artwork}
                      alt={category.name}
                      fit="contain"
                      className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-400" strokeWidth={1.6} />
                  )}
                </div>

                <span
                  className={`mt-2 text-[11px] lg:text-[12px] font-bold leading-snug line-clamp-2 ${
                    isSelected ? 'text-[#FDE047]' : 'text-[#071A3D] group-hover:text-[#087BFF]'
                  }`}
                >
                  {category.name}
                </span>
              </button>
            );
          })}
        </div>

        {remainingCount > 0 && (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                setShowAll((prev) => !prev);
              }}
              aria-expanded={showAll}
              className="motion-press inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#071A3D] border border-slate-200 hover:border-[#071A3D] text-xs font-bold text-[#071A3D] hover:text-white shadow-2xs transition-colors cursor-pointer"
            >
              <span>{showAll ? 'Show less' : `Show more (${remainingCount})`}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  showAll ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
        )}
      </div>
    </section>
  );
});

CategoryCarousel.displayName = 'CategoryCarousel';
