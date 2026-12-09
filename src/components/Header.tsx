import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Camera,
  ChevronDown,
  Cpu,
  Heart,
  Layers,
  Loader2,
  Menu,
  PackageCheck,
  Radio,
  RotateCcw,
  Search,
  Tag,
  User as UserIcon,
  X,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../data/catalog';
import { t } from '../lib/i18n';
import { MCU_COMPATIBILITY_PLATFORMS } from '../lib/makerTools';
import { playTapSound } from '../lib/sound';
import { getLoyaltyTierMeta } from '../lib/loyalty';
import {
  AvailabilityFilter,
  CategoryId,
  CategoryItem,
  CustomerRewardBalance,
  McuCompatibilityId,
  Product,
  StoreLanguage,
} from '../types/store';
import { AnimatedCartIcon } from './AnimatedCartIcon';
import { BrandLogo } from './BrandLogo';
import { HardwareArtwork } from './HardwareArtwork';

export interface HeaderPhotoSearchState {
  active: boolean;
  loading: boolean;
  error: string | null;
  previewUrl: string | null;
  identifiedComponent: string;
  searchKeywords: string[];
  confidenceNote: string;
  matchedCount: number;
}

interface HeaderProps {
  activePage?: 'shop' | 'track';
  language?: StoreLanguage;
  categories?: CategoryItem[];
  activeCategory?: CategoryId;
  categoryCounts?: Record<string, number>;
  cartCount: number;
  cartPulseKey?: number;
  wishlistCount: number;
  isSignedIn: boolean;
  rewardBalance?: CustomerRewardBalance | null;
  searchQuery: string;
  minPrice: string;
  maxPrice: string;
  availabilityFilter: AvailabilityFilter;
  compatibleMcus?: McuCompatibilityId[];
  liveResults: Product[];
  categoryLabels?: Record<string, string>;
  newsTickerEnabled?: boolean;
  newsTickerItems?: string[];
  photoSearchState?: HeaderPhotoSearchState;
  onPhotoSearchFile?: (file: File) => void;
  onClearPhotoSearch?: () => void;
  onSearchChange: (value: string) => void;
  onMinPriceChange: (value: string) => void;
  onMaxPriceChange: (value: string) => void;
  onAvailabilityChange: (value: AvailabilityFilter) => void;
  onToggleCompatibleMcu?: (id: McuCompatibilityId) => void;
  onClearFilters: () => void;
  onSelectCategory?: (categoryId: CategoryId) => void;
  onSelectProduct: (product: Product) => void;
  onOpenSidebar: () => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onOpenAuth: () => void;
  onNavigateSection: (sectionId: string) => void;
  onGoHome: () => void;
  onOpenTracking: () => void;
  onOpenCommandPalette?: () => void;
}

const TECH_KEYWORD_CHIPS = ['3.3V', '5V', 'USB-C', 'UART', 'I2C', 'SPI', 'LiDAR', 'Brushless', 'XT60'];

export const Header: React.FC<HeaderProps> = ({
  activePage = 'shop',
  language = 'en',
  categories = [],
  activeCategory = 'all',
  categoryCounts = {},
  cartCount,
  cartPulseKey = 0,
  wishlistCount,
  isSignedIn,
  rewardBalance = null,
  searchQuery,
  minPrice,
  maxPrice,
  availabilityFilter,
  compatibleMcus = [],
  liveResults,
  categoryLabels,
  newsTickerEnabled = true,
  newsTickerItems,
  photoSearchState,
  onPhotoSearchFile,
  onClearPhotoSearch,
  onSearchChange,
  onMinPriceChange,
  onMaxPriceChange,
  onAvailabilityChange,
  onToggleCompatibleMcu,
  onClearFilters,
  onSelectCategory,
  onSelectProduct,
  onOpenSidebar,
  onOpenCart,
  onOpenWishlist,
  onOpenAuth,
  onNavigateSection,
  onGoHome,
  onOpenTracking,
  onOpenCommandPalette,
}) => {
  const loyaltyTier = getLoyaltyTierMeta(rewardBalance);
  const LoyaltyTierIcon = loyaltyTier.icon;
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [desktopSearchFocused, setDesktopSearchFocused] = useState(false);
  const [catalogueIndexOpen, setCatalogueIndexOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [cartPulsing, setCartPulsing] = useState(false);
  const [barHeight, setBarHeight] = useState<number | null>(null);
  const prevPulseKeyRef = useRef(cartPulseKey);
  const desktopSearchBoxRef = useRef<HTMLDivElement>(null);
  const catalogueDropdownRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const visibleCategories = categories.filter((c) => c.active !== false);

  const resolvedTickerItems = (
    newsTickerItems !== undefined
      ? newsTickerItems
      : DEFAULT_SITE_SETTINGS.newsTickerItems || []
  )
    .map((item) => item.trim())
    .filter(Boolean);
  const showNewsTicker = newsTickerEnabled && resolvedTickerItems.length > 0;

  useEffect(() => {
    if (cartPulseKey <= prevPulseKeyRef.current) {
      prevPulseKeyRef.current = cartPulseKey;
      return;
    }
    prevPulseKeyRef.current = cartPulseKey;
    let raf1 = 0;
    let raf2 = 0;
    setCartPulsing(false);
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setCartPulsing(true);
      });
    });
    const timer = window.setTimeout(() => {
      setCartPulsing(false);
    }, 620);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
  }, [cartPulseKey]);

  useEffect(() => {
    let rafId = 0;
    const updateScrollUi = () => {
      rafId = 0;
      const y = window.scrollY;
      const isNowScrolled = y > 10;
      setScrolled((prev) => (prev === isNowScrolled ? prev : isNowScrolled));
      if (progressBarRef.current) {
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const progress = Math.min(1, Math.max(0, y / maxScroll));
        progressBarRef.current.style.transform = `scaleX(${progress})`;
      }
    };
    const onScrollOrResize = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateScrollUi);
      }
    };
    updateScrollUi();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, []);

  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const measure = () => {
      const nextHeight = Math.round(el.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setBarHeight((prev) => (prev === nextHeight ? prev : nextHeight));
      }
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [showNewsTicker]);

  useEffect(() => {
    if (!desktopSearchFocused) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (desktopSearchBoxRef.current && !desktopSearchBoxRef.current.contains(e.target as Node)) {
        setDesktopSearchFocused(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDesktopSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [desktopSearchFocused]);

  useEffect(() => {
    if (!catalogueIndexOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (catalogueDropdownRef.current && !catalogueDropdownRef.current.contains(e.target as Node)) {
        setCatalogueIndexOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCatalogueIndexOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [catalogueIndexOpen]);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileSearchOpen]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onNavigateSection('best-selling');
    setMobileSearchOpen(false);
    setDesktopSearchFocused(false);
  };

  const triggerPhotoPicker = () => {
    playTapSound();
    photoInputRef.current?.click();
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onPhotoSearchFile) return;
    onPhotoSearchFile(file);
    setDesktopSearchFocused(false);
    setMobileSearchOpen(false);
  };

  const hasActiveSearchFilters = Boolean(
    searchQuery.trim() ||
      minPrice.trim() ||
      maxPrice.trim() ||
      availabilityFilter !== 'all' ||
      compatibleMcus.length > 0 ||
      photoSearchState?.active
  );

  const handleKeywordChip = (keyword: string) => {
    const tokens = searchQuery.trim().split(/\s+/).filter(Boolean);
    const exists = tokens.some((tok) => tok.toLowerCase() === keyword.toLowerCase());
    if (exists) {
      onSearchChange(tokens.filter((tok) => tok.toLowerCase() !== keyword.toLowerCase()).join(' '));
    } else {
      onSearchChange([...tokens, keyword].join(' '));
    }
  };

  const getMatchedSpecBadge = (product: Product): string | null => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return product.specs[0] ? `${product.specs[0].label}: ${product.specs[0].value}` : null;
    for (const spec of product.specs) {
      const combined = `${spec.label} ${spec.value}`.toLowerCase();
      if (tokens.some((tok) => combined.includes(tok))) {
        return `${spec.label}: ${spec.value}`;
      }
    }
    return product.specs[0] ? `${product.specs[0].label}: ${product.specs[0].value}` : null;
  };

  return (
    <>
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        onChange={handlePhotoFileChange}
        className="hidden"
        aria-hidden="true"
      />

      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-[background-color,box-shadow] duration-200 ${
          scrolled
            ? 'bg-white/98 backdrop-blur-xl shadow-[0_8px_28px_-16px_rgba(7,26,61,0.16)]'
            : 'bg-white/95 backdrop-blur-xl'
        }`}
      >
        <div
          ref={barRef}
          className={`w-full border-b transition-colors duration-200 ${
            scrolled ? 'border-slate-200/95' : 'border-slate-200/80'
          }`}
        >
          {/* Thicker Header Bar: 64px mobile / 82px desktop */}
          <div className="max-w-[1440px] mx-auto px-3 md:px-6 lg:px-8 h-16 md:h-[82px] flex items-center justify-between gap-2.5 md:gap-5 lg:gap-6">
            {/* Zone 1: Menu Trigger + Brand Lockup */}
            <div className="flex items-center gap-1.5 md:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenSidebar}
                aria-label="Open department categories menu"
                className="motion-press group w-9 h-9 md:w-10 md:h-10 inline-flex items-center justify-center rounded-xl text-[#071A3D] hover:text-[#087BFF] hover:bg-[#F3F7FC] border border-transparent hover:border-slate-200/80 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF]"
              >
                <Menu className="motion-icon-tilt w-5 h-5" />
              </button>

              <a
                href="/"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onGoHome();
                }}
                className="font-hero text-[15px] min-[390px]:text-[16px] md:text-[18px] lg:text-[19px] font-extrabold tracking-tight text-[#071A3D] whitespace-nowrap shrink-0 flex items-center gap-1.5 md:gap-2.5 group"
              >
                <BrandLogo
                  size="sm"
                  className="motion-icon-tilt !w-7 !h-7 md:!w-9 md:!h-9 shadow-[0_3px_10px_-3px_rgba(7,26,61,0.22)] group-hover:border-[#087BFF]/60 transition-colors"
                />
                <span className="inline-flex items-center md:items-baseline gap-0.5 md:gap-1 whitespace-nowrap">
                  <span>ROBOTERA</span>
                  <span className="text-[#087BFF] font-mono text-[11px] md:text-[13px] font-bold tracking-wider">
                    BD
                  </span>
                </span>
              </a>
            </div>

            {/* Zone 2 (Desktop): Full-Width Inline Search + Photo Search Bar */}
            <div ref={desktopSearchBoxRef} className="hidden md:block relative flex-1 min-w-0 max-w-4xl">
              <form
                onSubmit={handleSearchSubmit}
                className={`flex items-center w-full h-11 lg:h-[46px] rounded-xl border bg-white overflow-hidden transition-all duration-200 shadow-[0_2px_10px_-5px_rgba(7,26,61,0.12)] ${
                  desktopSearchFocused || hasActiveSearchFilters
                    ? 'border-[#087BFF] ring-2 ring-[#087BFF]/15'
                    : 'border-slate-300 hover:border-slate-400'
                }`}
              >
                <Search className="w-4 h-4 text-[#64748B] ml-3.5 mr-2.5 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setDesktopSearchFocused(true)}
                  onChange={(e) => {
                    onSearchChange(e.target.value);
                    if (!desktopSearchFocused) setDesktopSearchFocused(true);
                  }}
                  placeholder={t(language, 'nav.searchPlaceholder')}
                  className="flex-1 min-w-0 h-full bg-transparent text-sm text-[#071A3D] placeholder:text-slate-400 focus:outline-none"
                />

                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search query"
                    className="p-1.5 mr-1 text-slate-400 hover:text-[#071A3D] rounded-lg transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                <div className="h-6 w-px bg-slate-200 shrink-0" aria-hidden="true" />

                <button
                  type="button"
                  onClick={triggerPhotoPicker}
                  disabled={photoSearchState?.loading}
                  title="Search by component photo (AI visual match)"
                  className="h-full px-3.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#071A3D] hover:text-[#087BFF] hover:bg-[#F3F7FC] disabled:opacity-65 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {photoSearchState?.loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#087BFF]" />
                  ) : (
                    <Camera className="w-4 h-4 text-[#071A3D]" />
                  )}
                  <span>{photoSearchState?.loading ? 'Scanning...' : 'Photo'}</span>
                </button>

                <button
                  type="submit"
                  className="h-full px-5 lg:px-6 bg-[#071A3D] hover:bg-[#087BFF] text-white text-[13px] font-bold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(language, 'nav.search')}
                </button>
              </form>

              {/* Desktop Floating Search Suggestions & Filters Dropdown */}
              {desktopSearchFocused && (
                <div className="animate-slide-down absolute left-0 right-0 top-full mt-2 bg-white rounded-2xl border border-slate-200/95 shadow-[0_24px_56px_-16px_rgba(7,26,61,0.24)] p-4 space-y-3 z-50 max-h-[calc(100dvh-7.5rem)] overflow-y-auto">
                  {photoSearchState?.active && (
                    <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#EFF6FF] border border-[#087BFF]/25">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {photoSearchState.previewUrl && (
                          <img
                            src={photoSearchState.previewUrl}
                            alt="Uploaded search reference"
                            className="w-10 h-10 rounded-lg object-cover border border-white shadow-xs shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#071A3D] truncate">
                            Photo Match: {photoSearchState.identifiedComponent}
                          </p>
                          <p className="text-[11px] text-[#475569] truncate">
                            {photoSearchState.matchedCount} matched items ·{' '}
                            {photoSearchState.searchKeywords.join(', ')}
                          </p>
                        </div>
                      </div>
                      {onClearPhotoSearch && (
                        <button
                          type="button"
                          onClick={onClearPhotoSearch}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-[#071A3D] hover:text-red-600 shrink-0"
                        >
                          Clear Photo
                        </button>
                      )}
                    </div>
                  )}

                  {photoSearchState?.error && (
                    <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                      {photoSearchState.error}
                    </div>
                  )}

                  {/* Quick Spec Chips + Price / Stock Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pb-1">
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] whitespace-nowrap mr-1">
                        <Cpu className="w-3.5 h-3.5 text-[#087BFF]" />
                        Specs:
                      </span>
                      {TECH_KEYWORD_CHIPS.map((kw) => {
                        const active = searchQuery
                          .toLowerCase()
                          .split(/\s+/)
                          .includes(kw.toLowerCase());
                        return (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => handleKeywordChip(kw)}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-[#087BFF] border-[#087BFF] text-white'
                                : 'bg-[#F5F8FC] border-slate-200 text-[#071A3D] hover:border-[#087BFF]/60'
                            }`}
                          >
                            {kw}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {onOpenCommandPalette && (
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setDesktopSearchFocused(false);
                            onOpenCommandPalette();
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#071A3D] hover:bg-[#087BFF] text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                        >
                          <span>Command Hub</span>
                          <kbd className="font-mono text-[10px] text-[#00CFFF]">⌘K</kbd>
                        </button>
                      )}
                      {hasActiveSearchFilters && (
                        <button
                          type="button"
                          onClick={onClearFilters}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087BFF] hover:underline whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live Catalog Suggestions */}
                  {hasActiveSearchFilters ? (
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <div className="px-3.5 py-2 bg-[#F5F8FC] border-b border-slate-100 flex items-center justify-between text-xs text-[#64748B]">
                        <span>
                          Matching components:{' '}
                          <strong className="font-mono text-[#071A3D] tabular-nums">
                            {liveResults.length}
                          </strong>
                        </span>
                        {liveResults.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setDesktopSearchFocused(false);
                              onNavigateSection('best-selling');
                            }}
                            className="font-semibold text-[#087BFF] hover:underline inline-flex items-center gap-1"
                          >
                            <span>View all in catalog</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {liveResults.length === 0 ? (
                        <div className="p-4 text-center text-xs text-[#64748B]">
                          No hardware matched your query. Try another keyword or clear filters.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                          {liveResults.slice(0, 6).map((product) => {
                            const specSnippet = getMatchedSpecBadge(product);
                            const isOut = product.stock <= 0;
                            return (
                              <button
                                key={product.id}
                                type="button"
                                onClick={() => {
                                  setDesktopSearchFocused(false);
                                  onSelectProduct(product);
                                }}
                                className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-[#F5F8FC] transition-colors text-left"
                              >
                                <div className="w-10 h-10 rounded-lg bg-[#F3F7FC] border border-slate-200/70 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                                  <HardwareArtwork
                                    kind={product.artwork}
                                    imageUrl={product.imageUrl}
                                    alt={product.name}
                                    className="w-full h-full"
                                  />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs sm:text-sm font-semibold text-[#071A3D] truncate">
                                      {product.name}
                                    </p>
                                    <span className="font-mono text-[10px] text-[#64748B] shrink-0">
                                      {product.sku}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#64748B]">
                                    <span>{categoryLabels?.[product.category] || product.categoryLabel}</span>
                                    {specSnippet && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono text-[#087BFF] truncate max-w-[220px]">
                                          {specSnippet}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="font-mono text-xs sm:text-sm font-bold text-[#071A3D] tabular-nums">
                                    ৳{product.price.toLocaleString('en-IN')}
                                  </p>
                                  <p
                                    className={`text-[10px] font-semibold ${
                                      isOut
                                        ? 'text-red-600'
                                        : product.stock <= 5
                                        ? 'text-amber-700'
                                        : 'text-emerald-700'
                                    }`}
                                  >
                                    {isOut ? 'Out of stock' : `${product.stock} in stock`}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    onToggleCompatibleMcu && (
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-slate-100">
                        <span className="text-[11px] font-semibold text-[#64748B] whitespace-nowrap mr-1">
                          {t(language, 'filter.compatibility')}:
                        </span>
                        {MCU_COMPATIBILITY_PLATFORMS.map((platform) => {
                          const active = compatibleMcus.includes(platform.id);
                          return (
                            <button
                              key={platform.id}
                              type="button"
                              onClick={() => {
                                playTapSound();
                                onToggleCompatibleMcu(platform.id);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                                active
                                  ? 'bg-[#071A3D] border-[#071A3D] text-white'
                                  : 'bg-[#F5F8FC] border-slate-200 text-[#071A3D] hover:border-[#087BFF]/60'
                              }`}
                            >
                              {platform.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Zone 3: Mobile Compact Search+Photo + Right-Side Wishlist, Account, Cart */}
            <div className="flex items-center justify-end flex-1 md:flex-none gap-1.5 md:gap-2.5 min-w-0 shrink-0">
              {/* Mobile Compact Search & Photo Trigger */}
              <div className="md:hidden flex items-center gap-1 flex-1 justify-end min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setMobileSearchOpen((prev) => !prev);
                  }}
                  aria-label="Toggle product search"
                  aria-expanded={mobileSearchOpen}
                  className={`motion-press h-9 flex-1 max-w-[150px] px-2.5 rounded-xl inline-flex items-center justify-start gap-1.5 border transition-colors ${
                    mobileSearchOpen || hasActiveSearchFilters
                      ? 'text-[#087BFF] bg-[#EFF6FF] border-[#087BFF]/45'
                      : 'bg-[#F3F7FC] border-slate-200/90 text-[#071A3D]'
                  }`}
                >
                  {mobileSearchOpen ? (
                    <X className="w-4 h-4 shrink-0" />
                  ) : (
                    <Search className="w-4 h-4 text-[#087BFF] shrink-0" />
                  )}
                  <span className="text-[12px] font-medium text-[#64748B] truncate">
                    Search...
                  </span>
                </button>

                <button
                  type="button"
                  onClick={triggerPhotoPicker}
                  disabled={photoSearchState?.loading}
                  aria-label="Search by photo"
                  title="Search by photo"
                  className="motion-press w-9 h-9 rounded-xl bg-[#F3F7FC] border border-slate-200/90 text-[#071A3D] hover:text-[#087BFF] inline-flex items-center justify-center shrink-0"
                >
                  {photoSearchState?.loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#087BFF]" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Action Icons: Wishlist + Account (Desktop) + Cart */}
              <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onOpenWishlist();
                  }}
                  aria-label={`Saved items (${wishlistCount})`}
                  className="group/heart motion-press relative w-9 h-9 md:w-11 md:h-11 inline-flex items-center justify-center rounded-xl text-[#071A3D] hover:text-[#087BFF] bg-[#F3F7FC] md:bg-transparent hover:bg-[#F3F7FC] border border-slate-200/70 md:border-transparent transition-all duration-200 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF]"
                >
                  <Heart
                    className={`icon-hover-beat w-[18px] h-[18px] md:w-5 md:h-5 ${
                      wishlistCount > 0 ? 'text-[#087BFF] fill-[#087BFF]/15' : ''
                    }`}
                  />
                  {wishlistCount > 0 && (
                    <span
                      key={wishlistCount}
                      className="animate-badge-flip absolute -top-1 -right-1 md:top-1 md:right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#087BFF] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums"
                    >
                      {wishlistCount}
                    </span>
                  )}
                </button>

                {/* Account Icon + Label (Desktop Only, Matching Reference Screenshot) */}
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onOpenAuth();
                  }}
                  title={
                    isSignedIn
                      ? `${loyaltyTier.name} (${Math.max(0, rewardBalance?.availablePoints ?? 0).toLocaleString('en-IN')} pts) — Open account`
                      : 'Sign in or view account'
                  }
                  aria-label={
                    isSignedIn
                      ? `Open account settings (${loyaltyTier.name})`
                      : 'My account'
                  }
                  className={`group motion-press relative hidden md:inline-flex items-center gap-1.5 h-11 px-3 rounded-xl border transition-all duration-200 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] cursor-pointer ${
                    isSignedIn
                      ? 'text-[#087BFF] bg-[#EFF6FF] hover:bg-blue-100/80 border-blue-200/80'
                      : 'text-[#071A3D] bg-white hover:bg-[#F3F7FC] border-slate-200/90'
                  }`}
                >
                  <UserIcon className="motion-icon-tilt w-[18px] h-[18px] shrink-0" />
                  {isSignedIn ? (
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-semibold leading-none whitespace-nowrap ${loyaltyTier.pillClass}`}
                    >
                      <LoyaltyTierIcon className={`w-3 h-3 shrink-0 ${loyaltyTier.iconClass}`} />
                      <span>{loyaltyTier.shortLabel}</span>
                    </span>
                  ) : (
                    <span className="text-[13px] font-semibold whitespace-nowrap">My account</span>
                  )}
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {/* Cart Button */}
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onOpenCart();
                  }}
                  aria-label={`Open shopping cart (${cartCount} items)`}
                  className={`cta-sheen motion-press group/cart relative inline-flex items-center gap-1.5 md:gap-2 px-2.5 md:px-4 h-9 md:h-11 rounded-xl bg-[#071A3D] hover:bg-[#0B2554] border text-white text-xs md:text-sm font-semibold transition-all duration-200 whitespace-nowrap shrink-0 shadow-[0_6px_16px_-6px_rgba(7,26,61,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] focus-visible:ring-offset-2 cursor-pointer ${
                    cartPulsing
                      ? 'border-[#00CFFF] shadow-[0_0_22px_rgba(0,207,255,0.4)]'
                      : 'border-[#16366E] hover:border-[#00CFFF]/60'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center transition-transform duration-200 group-hover/cart:scale-110 group-hover/cart:-rotate-6">
                    {cartPulsing && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-2 rounded-full bg-[#00CFFF]/30 ring-1 ring-[#00CFFF]/70 animate-cart-pulse-ring"
                      />
                    )}
                    <AnimatedCartIcon
                      className="w-4 h-4 md:w-[18px] md:h-[18px] transition-colors duration-200"
                      pulsing={cartPulsing}
                      hasItems={cartCount > 0}
                      accentColor="#00CFFF"
                    />
                  </span>
                  <span className="hidden md:inline tracking-tight">{t(language, 'nav.cart')}</span>
                  <span className="relative inline-flex items-center justify-center">
                    {cartCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-md bg-[#00CFFF]/45 animate-badge-beacon"
                      />
                    )}
                    <span
                      key={cartCount}
                      className={`relative animate-badge-bounce font-mono text-[10.5px] md:text-[11px] px-1.5 py-0.5 rounded-md tabular-nums font-bold ${
                        cartCount > 0
                          ? 'bg-[#087BFF] text-white shadow-[0_2px_8px_rgba(0,207,255,0.35)]'
                          : 'bg-white/15 text-white'
                      }`}
                    >
                      {cartCount}
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Desktop Sub-Navigation Bar: Offers + Yellow Catalogue Index + Category Pills + Blog/Track */}
          <div className="hidden md:block w-full border-t border-slate-100 bg-white">
            <div className="max-w-[1440px] mx-auto px-6 lg:px-8 h-11 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onNavigateSection('first-order');
                  }}
                  className="motion-press h-8 px-3.5 rounded-full bg-[#071A3D] hover:bg-[#0B2350] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
                >
                  <Tag className="w-3.5 h-3.5 text-[#FDE047]" />
                  <span>Offers</span>
                </button>

                {/* Yellow Catalogue Index Dropdown Pill */}
                <div ref={catalogueDropdownRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setCatalogueIndexOpen((prev) => !prev);
                    }}
                    aria-expanded={catalogueIndexOpen}
                    className="motion-press h-8 px-3.5 rounded-full bg-[#FDE047] hover:bg-[#FACC15] text-[#071A3D] text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-2xs transition-colors"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Catalogue index</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        catalogueIndexOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {catalogueIndexOpen && (
                    <div className="animate-slide-down absolute left-0 top-full mt-2 w-[540px] max-h-[calc(100dvh-9rem)] overflow-y-auto bg-white rounded-2xl border border-slate-200/95 shadow-[0_24px_56px_-18px_rgba(7,26,61,0.24)] p-4 z-50">
                      <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100">
                        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#64748B]">
                          All Hardware Departments
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCatalogueIndexOpen(false);
                            onSelectCategory?.('all');
                          }}
                          className="text-xs font-semibold text-[#087BFF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>View All</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {visibleCategories.map((cat) => {
                          const catCount = categoryCounts[cat.id];
                          const isSelected = activeCategory === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => {
                                playTapSound();
                                setCatalogueIndexOpen(false);
                                onSelectCategory?.(cat.id);
                              }}
                              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-[#EFF6FF] border-[#087BFF]/50 text-[#071A3D]'
                                  : 'bg-[#F8FAFC] hover:bg-[#F3F7FC] border-slate-200/80 text-[#071A3D]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200/80 p-1 shrink-0 overflow-hidden flex items-center justify-center">
                                  <HardwareArtwork
                                    kind={cat.artwork}
                                    imageUrl={cat.imageUrl}
                                    alt={cat.name}
                                    fit="contain"
                                    className="w-full h-full"
                                  />
                                </div>
                                <span className="text-xs font-semibold truncate">{cat.name}</span>
                              </div>
                              <span className="font-mono text-[11px] font-bold text-[#64748B] tabular-nums shrink-0">
                                {typeof catCount === 'number' ? catCount : cat.countLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Inline Category Pills with Product Counts */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 min-w-0">
                  {visibleCategories.slice(0, 5).map((cat) => {
                    const isSelected = activeCategory === cat.id && activePage === 'shop';
                    const catCount = categoryCounts[cat.id];
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          playTapSound();
                          onSelectCategory?.(isSelected ? 'all' : cat.id);
                        }}
                        className={`motion-pill h-8 px-3 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#071A3D] border-[#071A3D] text-white font-semibold'
                            : 'bg-[#F4F6FA] hover:bg-[#E8EEF6] border-slate-200/80 text-[#071A3D] font-medium'
                        }`}
                      >
                        <span>{cat.name}</span>
                        {typeof catCount === 'number' && (
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              isSelected ? 'text-blue-200' : 'text-[#64748B]'
                            }`}
                          >
                            {catCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Utilities: Guides & Track Order */}
              <div className="flex items-center gap-4 text-xs font-semibold text-[#334155] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onNavigateSection('lab-guides');
                  }}
                  className="inline-flex items-center gap-1.5 hover:text-[#087BFF] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>Guides</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenTracking}
                  className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    activePage === 'track' ? 'text-[#087BFF]' : 'hover:text-[#087BFF]'
                  }`}
                >
                  <PackageCheck className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>Track order</span>
                </button>
              </div>
            </div>
          </div>

          {/* Scroll Reading Progress Hairline Beam */}
          <div
            aria-hidden="true"
            className="pointer-events-none w-full h-[2px] bg-transparent overflow-hidden"
          >
            <div
              ref={progressBarRef}
              className="h-full w-full origin-left bg-gradient-to-r from-[#1677FF] via-[#00C8FF] to-[#1677FF] will-change-transform"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>

          {/* Attached Scrolling News & Announcements Ticker Bar */}
          {showNewsTicker && (
            <div
              aria-label="Store news and hardware updates"
              className="ticker-container relative w-full h-7 md:h-9 bg-[#071A3D] text-[#F5F8FF] border-t border-[#16346B]/80 border-b border-[rgba(100,150,255,0.2)] overflow-hidden"
            >
              <div className="max-w-[1440px] mx-auto h-full flex items-center relative">
                <div className="relative z-10 h-full px-2 md:px-4 bg-[#0A1428] border-r border-[rgba(100,150,255,0.22)] flex items-center gap-1 md:gap-1.5 shrink-0">
                  <span className="relative inline-flex items-center justify-center">
                    <span
                      aria-hidden="true"
                      className="hidden md:block pointer-events-none absolute -inset-1 rounded-full bg-[#00C8FF]/35 animate-radar-ping"
                    />
                    <Radio className="relative w-2.5 h-2.5 md:w-3 md:h-3 text-[#00C8FF] shrink-0" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-[9px] md:text-[10px] font-bold uppercase tracking-[0.1em] md:tracking-[0.14em] text-[#00C8FF] whitespace-nowrap">
                    Updates
                  </span>
                </div>

                <div className="flex-1 min-w-0 overflow-hidden relative h-full flex items-center">
                  <div className="animate-ticker-marquee flex items-center w-max will-change-transform">
                    {[0, 1].map((dupIndex) => (
                      <div
                        key={dupIndex}
                        aria-hidden={dupIndex === 1}
                        className="flex items-center shrink-0"
                      >
                        {resolvedTickerItems.map((item, idx) => (
                          <span
                            key={`${dupIndex}-${idx}`}
                            className="inline-flex items-center gap-2.5 md:gap-3.5 px-2.5 md:px-4 py-0.5 font-sans text-[10.5px] md:text-[12.5px] leading-[1.35] md:leading-[1.6] font-medium text-[#E2ECFF] whitespace-nowrap"
                          >
                            <span>{item}</span>
                            <span className="text-[#00C8FF] font-bold" aria-hidden="true">
                              ·
                            </span>
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-4 md:w-6 bg-gradient-to-r from-[#071A3D] to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-6 md:w-8 bg-gradient-to-l from-[#071A3D] to-transparent"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Expandable Live Technical Catalog Search Panel (Mobile) */}
        {mobileSearchOpen && (
          <div
            className={`md:hidden animate-slide-down border-b border-slate-200/90 bg-white/98 backdrop-blur-xl shadow-[0_24px_48px_-16px_rgba(7,26,61,0.16)] overflow-y-auto overscroll-contain ${
              showNewsTicker ? 'max-h-[calc(100dvh-5.75rem)]' : 'max-h-[calc(100dvh-4rem)]'
            }`}
          >
            <div className="max-w-[1440px] mx-auto px-3.5 py-3.5 space-y-3">
              <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 flex items-center bg-[#F5F8FC] border border-slate-200/90 rounded-xl px-3 h-10 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#087BFF] focus-within:border-[#087BFF] transition-colors">
                    <Search className="w-4 h-4 text-[#64748B] shrink-0 mr-2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.target.value)}
                      placeholder={t(language, 'nav.searchPlaceholder')}
                      autoFocus
                      className="w-full bg-transparent text-base text-[#071A3D] placeholder:text-slate-400 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => onSearchChange('')}
                        aria-label="Clear search query"
                        className="text-slate-400 hover:text-[#071A3D] p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={triggerPhotoPicker}
                    disabled={photoSearchState?.loading}
                    className="h-10 px-3 rounded-xl border border-slate-200 bg-[#F5F8FC] hover:bg-[#EFF6FF] text-[#071A3D] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    {photoSearchState?.loading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#087BFF]" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
                    <span>Photo</span>
                  </button>
                </div>

                {/* Price Range & Availability Controls */}
                <div className="grid grid-cols-2 items-center gap-2">
                  <div className="col-span-2 flex items-center gap-1 bg-[#F5F8FC] border border-slate-200/90 rounded-xl px-2.5 h-9">
                    <span className="text-[11px] font-semibold text-[#64748B]">৳</span>
                    <input
                      type="number"
                      min={0}
                      value={minPrice}
                      onChange={(e) => onMinPriceChange(e.target.value)}
                      placeholder="Min"
                      aria-label="Minimum price BDT"
                      className="flex-1 min-w-0 text-sm font-mono text-[#071A3D] bg-transparent focus:outline-none"
                    />
                    <span className="text-slate-300">–</span>
                    <input
                      type="number"
                      min={0}
                      value={maxPrice}
                      onChange={(e) => onMaxPriceChange(e.target.value)}
                      placeholder="Max"
                      aria-label="Maximum price BDT"
                      className="flex-1 min-w-0 text-sm font-mono text-[#071A3D] bg-transparent focus:outline-none"
                    />
                  </div>

                  <select
                    value={availabilityFilter}
                    onChange={(e) => onAvailabilityChange(e.target.value as AvailabilityFilter)}
                    aria-label="Filter by availability"
                    className="h-9 px-3 rounded-xl bg-[#F5F8FC] border border-slate-200/90 text-xs font-semibold text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#087BFF]"
                  >
                    <option value="all">All Stock</option>
                    <option value="in-stock">In Stock Only</option>
                    <option value="low-stock">Low Stock (1–5)</option>
                    <option value="out-of-stock">Out of Stock</option>
                  </select>

                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[#071A3D] hover:bg-[#087BFF] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>View {liveResults.length}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>

              {/* Technical Keyword Chips */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                  {TECH_KEYWORD_CHIPS.map((kw) => {
                    const active = searchQuery
                      .toLowerCase()
                      .split(/\s+/)
                      .includes(kw.toLowerCase());
                    return (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => handleKeywordChip(kw)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[#087BFF] border-[#087BFF] text-white'
                            : 'bg-[#F5F8FC] border-slate-200 text-[#071A3D]'
                        }`}
                      >
                        {kw}
                      </button>
                    );
                  })}
                </div>
                {hasActiveSearchFilters && (
                  <button
                    type="button"
                    onClick={onClearFilters}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087BFF] shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              {hasActiveSearchFilters && (
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {liveResults.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#64748B]">
                      No hardware matched your search.
                    </div>
                  ) : (
                    liveResults.slice(0, 6).map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => {
                          setMobileSearchOpen(false);
                          onSelectProduct(product);
                        }}
                        className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-[#F5F8FC]"
                      >
                        <div className="w-10 h-10 rounded-lg bg-[#F3F7FC] p-1 shrink-0 overflow-hidden">
                          <HardwareArtwork
                            kind={product.artwork}
                            imageUrl={product.imageUrl}
                            alt={product.name}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[#071A3D] truncate">
                            {product.name}
                          </p>
                          <p className="text-[11px] text-[#64748B] truncate">
                            ৳{product.price.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      <div
        aria-hidden="true"
        className={`w-full shrink-0 ${showNewsTicker ? 'h-[94px] md:h-[120px]' : 'h-[66px] md:h-[84px]'}`}
        style={barHeight !== null ? { height: `${barHeight}px` } : undefined}
      />
    </>
  );
};
