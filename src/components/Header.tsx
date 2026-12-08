import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Cpu,
  Heart,
  Menu,
  Radio,
  RotateCcw,
  Search,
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
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activePage?: 'shop' | 'track';
  language?: StoreLanguage;
  categories?: CategoryItem[];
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [cartPulsing, setCartPulsing] = useState(false);
  const [barHeight, setBarHeight] = useState<number | null>(null);
  const prevPulseKeyRef = useRef(cartPulseKey);
  const dropdownRef = useRef<HTMLDivElement>(null);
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
    if (!categoriesOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setCategoriesOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCategoriesOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [categoriesOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [searchOpen]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onNavigateSection('best-selling');
    setSearchOpen(false);
  };

  const hasActiveSearchFilters = Boolean(
    searchQuery.trim() ||
      minPrice.trim() ||
      maxPrice.trim() ||
      availabilityFilter !== 'all' ||
      compatibleMcus.length > 0
  );

  const handleKeywordChip = (keyword: string) => {
    const tokens = searchQuery.trim().split(/\s+/).filter(Boolean);
    const exists = tokens.some((t) => t.toLowerCase() === keyword.toLowerCase());
    if (exists) {
      onSearchChange(tokens.filter((t) => t.toLowerCase() !== keyword.toLowerCase()).join(' '));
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
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-[background-color,box-shadow] duration-200 ${
          scrolled
            ? 'bg-white/95 backdrop-blur-xl shadow-[0_6px_24px_-16px_rgba(7,26,61,0.14)]'
            : 'bg-white/90 backdrop-blur-xl'
        }`}
      >
        <div
          ref={barRef}
          className={`w-full border-b transition-colors duration-200 ${
            scrolled ? 'border-slate-200/90' : 'border-slate-200/75'
          }`}
        >
          <div className="max-w-[1440px] mx-auto px-2 md:px-6 lg:px-8 h-12 md:h-16 flex items-center justify-between gap-1.5 md:gap-4 xl:gap-5 2xl:gap-8">
        {/* Zone 1: Menu Trigger + Condensed Mobile / Full Desktop Brand Lockup */}
        <div className="flex items-center gap-0.5 md:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Open department categories menu"
            className="motion-press group w-7 h-7 md:w-auto md:h-auto p-0 md:p-2 md:-ml-1.5 inline-flex items-center justify-center rounded-lg md:rounded-xl text-[#071A3D] hover:text-[#087BFF] hover:bg-[#F3F7FC] border border-transparent hover:border-slate-200/80 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF]"
          >
            <Menu className="motion-icon-tilt w-4 h-4 md:w-5 md:h-5" />
          </button>

          <a
            href="/"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onGoHome();
            }}
            className="font-hero text-[12px] min-[390px]:text-[13px] md:text-[17px] xl:text-[18px] font-extrabold tracking-tight text-[#071A3D] whitespace-nowrap shrink-0 flex items-center gap-1 md:gap-2 group"
          >
            <BrandLogo
              size="sm"
              className="motion-icon-tilt !w-[22px] !h-[22px] md:!w-8 md:!h-8 shadow-[0_3px_10px_-3px_rgba(7,26,61,0.22)] group-hover:border-[#087BFF]/60 transition-colors"
            />
            <span className="inline-flex items-center md:items-baseline gap-0.5 md:gap-1 whitespace-nowrap">
              <span>ROBOTERA</span>
              <span className="text-[#087BFF] font-mono text-[10px] md:text-[13px] font-bold tracking-wider">
                BD
              </span>
            </span>
          </a>
        </div>

        {/* Zone 2: Clean Single-Line Navigation Links + Interactive Categories Dropdown */}
        <nav className="hidden lg:flex items-center gap-3 xl:gap-5 2xl:gap-7 text-[12px] xl:text-[13px] font-semibold text-[#334155] shrink-0">
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setCategoriesOpen((prev) => !prev)}
              aria-expanded={categoriesOpen}
              className={`inline-flex items-center gap-1 py-1.5 whitespace-nowrap shrink-0 transition-colors ${
                categoriesOpen ? 'text-[#087BFF]' : 'hover:text-[#071A3D]'
              }`}
            >
              <span>{t(language, 'nav.categories')}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  categoriesOpen ? 'rotate-180 text-[#087BFF]' : ''
                }`}
              />
            </button>

            {categoriesOpen && (
              <div className="animate-slide-down absolute left-0 top-full mt-2.5 w-[560px] max-h-[calc(100dvh-5rem)] overflow-y-auto bg-white rounded-2xl border border-slate-200/90 shadow-[0_24px_56px_-18px_rgba(7,26,61,0.22)] p-4 z-50">
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100">
                  <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#64748B]">
                    Hardware Departments
                  </span>
                  <a
                    href="/shop"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      setCategoriesOpen(false);
                      onSelectCategory?.('all');
                    }}
                    className="text-xs font-semibold text-[#087BFF] hover:underline inline-flex items-center gap-1"
                  >
                    <span>View All Hardware</span>
                    <ArrowRight className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {visibleCategories.map((cat, idx) => (
                    <a
                      key={cat.id}
                      href={`/category/${encodeURIComponent(cat.id)}`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        setCategoriesOpen(false);
                        if (onSelectCategory) {
                          onSelectCategory(cat.id);
                        } else {
                          onNavigateSection('categories');
                        }
                      }}
                      style={{ '--stagger-delay': `${Math.min(idx * 24, 220)}ms` } as React.CSSProperties}
                      className="animate-form-stagger motion-row group flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#F3F7FC] border border-transparent hover:border-slate-200/90 text-left transition-all"
                    >
                      <div className="w-10 h-10 rounded-lg bg-[#F5F8FC] border border-slate-200/80 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                        <HardwareArtwork
                          kind={cat.artwork}
                          imageUrl={cat.imageUrl}
                          alt={cat.name}
                          fit="contain"
                          className="thumb-hover-zoom w-full h-full"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#071A3D] group-hover:text-[#087BFF] truncate transition-colors">
                          {cat.name}
                        </p>
                        <p className="text-[11px] font-mono text-[#64748B] truncate">
                          {cat.countLabel}
                        </p>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>

          {[
            { label: t(language, 'nav.shop'), href: '/shop', action: () => onNavigateSection('best-selling'), active: false },
            { label: t(language, 'nav.newArrivals'), href: '/just-arrived', action: () => onNavigateSection('just-arrived'), active: false },
            { label: t(language, 'nav.makerHub'), href: '/#maker-hub', action: () => onNavigateSection('maker-hub'), active: false },
            { label: t(language, 'nav.guides'), href: '/guides', action: () => onNavigateSection('lab-guides'), active: false },
            { label: t(language, 'nav.trackOrder'), href: '/track-order', action: onOpenTracking, active: activePage === 'track' },
          ].map((navItem) => (
            <a
              key={navItem.href}
              href={navItem.href}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                navItem.action();
              }}
              className={`nav-link-glide relative py-1.5 whitespace-nowrap shrink-0 transition-colors ${
                navItem.active
                  ? 'text-[#087BFF] font-semibold after:!scale-x-100'
                  : 'hover:text-[#071A3D]'
              }`}
            >
              <span>{navItem.label}</span>
            </a>
          ))}
        </nav>

        {/* Zone 3: Install App, Compact Mobile Utility Grid (Search + Account + Cart) */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] md:flex items-center justify-end flex-1 md:flex-none gap-1 md:gap-1.5 min-w-0 md:shrink-0">
          <PWAInstallButton variant="header" />

          <button
            type="button"
            onClick={() => {
              playTapSound();
              setSearchOpen((prev) => !prev);
            }}
            aria-label="Toggle product search"
            aria-expanded={searchOpen}
            className={`motion-press group w-full max-w-[144px] justify-self-end md:w-auto md:flex-none min-w-[34px] md:max-w-none h-7 md:h-10 px-2 md:px-3.5 rounded-lg md:rounded-xl inline-flex items-center justify-center min-[350px]:justify-start md:justify-center gap-1 md:gap-2 border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
              searchOpen || hasActiveSearchFilters
                ? 'text-[#087BFF] bg-[#EFF6FF] border-[#087BFF]/45'
                : 'bg-[#F3F7FC] hover:bg-[#E7EFFA] border-slate-200/90 text-[#071A3D]'
            }`}
          >
            {searchOpen ? (
              <X className="w-3.5 h-3.5 md:w-[18px] md:h-[18px] shrink-0" />
            ) : (
              <Search className="motion-icon-tilt w-3.5 h-3.5 md:w-[18px] md:h-[18px] text-[#087BFF] md:text-current shrink-0" />
            )}
            <span className="hidden min-[350px]:inline md:hidden text-[11px] font-medium text-[#64748B] truncate">
              Search
            </span>
            <span className="hidden xl:inline 2xl:hidden text-xs font-medium text-[#475569]">
              {t(language, 'nav.search')}
            </span>
            <span className="hidden 2xl:inline text-xs font-medium text-[#475569]">
              Search ESP32, LiDAR...
            </span>
            <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded-md bg-white border border-slate-200/90 font-mono text-[10px] font-bold text-[#64748B] shadow-2xs">
              ⌘K
            </kbd>
          </button>

          <div className="grid grid-flow-col auto-cols-max items-center gap-0.5 md:flex md:items-center md:gap-1.5 bg-[#F3F7FC]/90 md:bg-transparent border border-slate-200/80 md:border-transparent rounded-lg md:rounded-none p-0.5 md:p-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                onOpenWishlist();
              }}
              aria-label={`Saved items (${wishlistCount})`}
              className="group/heart motion-press relative w-6 h-6 md:w-auto md:h-auto p-0 md:p-2.5 inline-flex items-center justify-center rounded-md md:rounded-xl text-[#071A3D] hover:text-[#087BFF] hover:bg-white md:hover:bg-[#F3F7FC] transition-all duration-200 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF]"
            >
              <Heart className={`icon-hover-beat w-3.5 h-3.5 md:w-5 md:h-5 ${wishlistCount > 0 ? 'text-[#087BFF]' : ''}`} />
              {wishlistCount > 0 && (
                <span
                  key={wishlistCount}
                  className="animate-badge-flip absolute -top-0.5 -right-0.5 md:top-1 md:right-1 min-w-[13px] md:min-w-[16px] h-[13px] md:h-4 px-0.5 md:px-1 rounded-full bg-[#087BFF] text-white text-[8.5px] md:text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums"
                >
                  {wishlistCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                playTapSound();
                onOpenAuth();
              }}
              title={
                isSignedIn
                  ? `${loyaltyTier.name} (${Math.max(0, rewardBalance?.availablePoints ?? 0).toLocaleString('en-IN')} pts) — Open account`
                  : 'Sign in to Robotera BD'
              }
              aria-label={
                isSignedIn
                  ? `Open account settings (${loyaltyTier.name})`
                  : 'Sign in to Robotera BD'
              }
              className={`group motion-press relative inline-flex items-center justify-center md:justify-start gap-1.5 rounded-md md:rounded-xl transition-all duration-200 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] ${
                isSignedIn
                  ? 'w-6 h-6 md:w-auto md:h-10 p-0 md:px-2.5 text-[#087BFF] bg-[#EFF6FF] hover:bg-blue-100/80 border border-blue-200/80'
                  : 'w-6 h-6 md:w-auto md:h-auto p-0 md:p-2.5 text-[#071A3D] hover:text-[#087BFF] hover:bg-white md:hover:bg-[#F3F7FC]'
              }`}
            >
              <UserIcon className="motion-icon-tilt w-3.5 h-3.5 md:w-5 md:h-5 shrink-0" />
              {isSignedIn && (
                <>
                  <span
                    aria-hidden="true"
                    className={`md:hidden absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full ring-1 ring-white ${loyaltyTier.dotClass}`}
                  />
                  <span
                    className={`hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10.5px] font-semibold leading-none whitespace-nowrap ${loyaltyTier.pillClass}`}
                  >
                    <LoyaltyTierIcon className={`w-3 h-3 shrink-0 ${loyaltyTier.iconClass}`} />
                    <span>{loyaltyTier.shortLabel}</span>
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                playTapSound();
                onOpenCart();
              }}
              aria-label={`Open shopping cart (${cartCount} items)`}
              className={`cta-sheen motion-press group/cart relative inline-flex items-center gap-1 md:gap-2 px-1.5 md:px-3.5 h-6 md:h-10 rounded-md md:rounded-xl bg-[#071A3D] md:bg-gradient-to-r md:from-[#071A3D] md:via-[#0B2350] md:to-[#0E2E68] hover:from-[#0A224F] hover:to-[#113A82] border text-white text-[11px] md:text-sm font-semibold transition-all duration-300 whitespace-nowrap shrink-0 shadow-[0_4px_12px_-4px_rgba(7,26,61,0.38)] md:shadow-[0_8px_20px_-8px_rgba(7,26,61,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF] focus-visible:ring-offset-2 ${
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
                  className="w-3.5 h-3.5 md:w-[18px] md:h-[18px] transition-colors duration-200"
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
                  className={`relative animate-badge-bounce font-mono text-[9.5px] md:text-[11px] px-1 md:px-1.5 py-0 md:py-0.5 rounded md:rounded-md tabular-nums font-bold ${
                    cartCount > 0
                      ? 'bg-[#087BFF] md:bg-gradient-to-r md:from-[#087BFF] md:to-[#00B8F4] text-white shadow-[0_2px_8px_rgba(0,207,255,0.35)]'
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
          className="ticker-container relative w-full h-6 md:h-9 bg-[#071A3D] text-[#F5F8FF] border-t border-[#16346B]/80 border-b border-[rgba(100,150,255,0.2)] overflow-hidden"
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

      {/* Expandable Live Technical Catalog Search Panel */}
      {searchOpen && (
        <div
          className={`animate-slide-down border-b border-slate-200/90 bg-white/98 backdrop-blur-xl shadow-[0_24px_48px_-16px_rgba(7,26,61,0.16)] overflow-y-auto overscroll-contain ${
            showNewsTicker ? 'max-h-[calc(100dvh-5.5rem)] md:max-h-[calc(100dvh-6.5rem)]' : 'max-h-[calc(100dvh-3.75rem)] md:max-h-[calc(100dvh-4.25rem)]'
          }`}
        >
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-4 space-y-3">
            <form onSubmit={handleSearchSubmit} className="flex flex-col md:flex-row gap-2.5">
              <div className="relative flex-1 flex items-center bg-[#F5F8FC] border border-slate-200/90 rounded-xl px-3.5 h-10 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#087BFF] focus-within:border-[#087BFF] transition-colors">
                <Search className="w-4 h-4 text-[#64748B] shrink-0 mr-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={t(language, 'nav.searchPlaceholder')}
                  autoFocus
                  className="w-full bg-transparent text-base sm:text-sm text-[#071A3D] placeholder:text-slate-400 focus:outline-none"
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

              {/* Price Range & Availability Controls */}
              <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2">
                <div className="col-span-2 sm:col-span-1 flex items-center gap-1 bg-[#F5F8FC] border border-slate-200/90 rounded-xl px-2.5 h-10">
                  <span className="text-[11px] font-semibold text-[#64748B]">৳</span>
                  <input
                    type="number"
                    min={0}
                    value={minPrice}
                    onChange={(e) => onMinPriceChange(e.target.value)}
                    placeholder="Min"
                    aria-label="Minimum price BDT"
                    className="flex-1 min-w-0 sm:w-16 text-base sm:text-xs font-mono text-[#071A3D] bg-transparent focus:outline-none"
                  />
                  <span className="text-slate-300">–</span>
                  <input
                    type="number"
                    min={0}
                    value={maxPrice}
                    onChange={(e) => onMaxPriceChange(e.target.value)}
                    placeholder="Max"
                    aria-label="Maximum price BDT"
                    className="flex-1 min-w-0 sm:w-16 text-base sm:text-xs font-mono text-[#071A3D] bg-transparent focus:outline-none"
                  />
                </div>

                <select
                  value={availabilityFilter}
                  onChange={(e) => onAvailabilityChange(e.target.value as AvailabilityFilter)}
                  aria-label="Filter by availability"
                  className="h-10 px-3 rounded-xl bg-[#F5F8FC] border border-slate-200/90 text-xs font-semibold text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#087BFF]"
                >
                  <option value="all">All Stock</option>
                  <option value="in-stock">In Stock Only</option>
                  <option value="low-stock">Low Stock (1–5)</option>
                  <option value="out-of-stock">Out of Stock</option>
                </select>

                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-[#087BFF] hover:bg-[#0669DB] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <span>View {liveResults.length}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>

            {/* Technical Keyword Chips */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] whitespace-nowrap shrink-0 mr-1">
                  <Cpu className="w-3.5 h-3.5 text-[#087BFF]" />
                  Tech Specs:
                </span>
                {TECH_KEYWORD_CHIPS.map((kw, idx) => {
                  const active = searchQuery
                    .toLowerCase()
                    .split(/\s+/)
                    .includes(kw.toLowerCase());
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => handleKeywordChip(kw)}
                      style={{ '--stagger-delay': `${Math.min(idx * 25, 225)}ms` } as React.CSSProperties}
                      className={`animate-chip-bounce motion-pill px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'animate-spring-pop bg-[#087BFF] border-[#087BFF] text-white'
                          : 'bg-[#F5F8FC] border-slate-200 text-[#071A3D] hover:border-[#087BFF]/60'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {onOpenCommandPalette && (
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setSearchOpen(false);
                      onOpenCommandPalette();
                    }}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#071A3D] hover:bg-[#087BFF] text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                  >
                    <span>Command Hub</span>
                    <kbd className="font-mono text-[10px] text-[#00CFFF]">⌘K</kbd>
                  </button>
                )}
                {hasActiveSearchFilters && (
                  <button
                    type="button"
                    onClick={onClearFilters}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087BFF] hover:underline whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            {onToggleCompatibleMcu && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] whitespace-nowrap shrink-0 mr-1">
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
                      className={`motion-pill px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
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
            )}

            {/* Real-Time Instant Search Suggestions */}
            {hasActiveSearchFilters && (
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-4 py-2 bg-[#F5F8FC] border-b border-slate-100 flex items-center justify-between text-xs text-[#64748B]">
                  <span>
                    Real-time matches:{' '}
                    <strong className="font-mono text-[#071A3D] tabular-nums">
                      {liveResults.length}
                    </strong>
                  </span>
                  {liveResults.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateSection('best-selling');
                        setSearchOpen(false);
                      }}
                      className="font-semibold text-[#087BFF] hover:underline inline-flex items-center gap-1"
                    >
                      <span>Show all in catalog</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {liveResults.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#64748B]">
                    No hardware matched your keywords or price/stock criteria. Try adjusting min/max price or clearing a keyword.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {liveResults.slice(0, 6).map((product, idx) => {
                      const specSnippet = getMatchedSpecBadge(product);
                      const isOut = product.stock <= 0;
                      return (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            onSelectProduct(product);
                          }}
                          style={{ '--stagger-delay': `${idx * 30}ms` } as React.CSSProperties}
                          className="animate-form-stagger motion-row group w-full px-4 py-2.5 flex items-center gap-3 hover:bg-[#F5F8FC] transition-colors text-left"
                        >
                          <div className="w-11 h-11 rounded-lg bg-[#F3F7FC] border border-slate-200/70 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                            <HardwareArtwork
                              kind={product.artwork}
                              imageUrl={product.imageUrl}
                              alt={product.name}
                              className="thumb-hover-zoom w-full h-full"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-xs sm:text-sm font-semibold text-[#071A3D] truncate">
                                {product.name}
                              </p>
                              <span className="hidden sm:inline font-mono text-[10px] text-[#64748B] shrink-0">
                                {product.sku}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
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
            )}
          </div>
        </div>
      )}
      </header>

      <div
        aria-hidden="true"
        className={`w-full shrink-0 ${showNewsTicker ? 'h-[74px] md:h-[103px]' : 'h-[50px] md:h-[67px]'}`}
        style={barHeight !== null ? { height: `${barHeight}px` } : undefined}
      />
    </>
  );
};
