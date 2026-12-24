import { ComponentType, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { AlertTriangle, BellRing, CheckCircle2, MapPin, X } from 'lucide-react';
import { AnimatedCartIcon } from './components/AnimatedCartIcon';
import { BestSellingSection, type DiscoveryTab } from './components/BestSellingSection';
import { BrandPartnersStrip } from './components/BrandPartnersStrip';
import { CategoryCarousel } from './components/CategoryCarousel';
import { FeaturedCarousel } from './components/FeaturedCarousel';
import { Header } from './components/Header';
import { MakerDealsStrip } from './components/MakerDealsStrip';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RecentlyViewedStrip } from './components/RecentlyViewedStrip';
import { ScrollingBannerSection } from './components/ScrollingBannerSection';
import { SectionDivider } from './components/SectionDivider';
import type {
  LiveCartSummaryPayload,
  LivePublicStoreInfoPayload,
  VoiceWebAction,
} from './components/AnimeAiBot';
import type { VoiceCheckoutRequest } from './components/CartDrawer';
import type { ProductModalVoiceCommand } from './components/ProductModal';
import type { LiveScreenState } from './lib/screenContext';
import { initFlyToCartOriginTracking, launchFlyToCart } from './lib/flyToCart';
import { acquireBodyScrollLock } from './utils/scrollLock';

const CHUNK_RETRY_GUARD_KEY = 'robotera_chunk_retry_at';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstErr) {
      await new Promise((resolve) => window.setTimeout(resolve, 400));
      try {
        return await factory();
      } catch {
        if (typeof window !== 'undefined') {
          try {
            const last = Number(sessionStorage.getItem(CHUNK_RETRY_GUARD_KEY) || '0');
            if (Date.now() - last > 15_000) {
              sessionStorage.setItem(CHUNK_RETRY_GUARD_KEY, String(Date.now()));
              window.location.reload();
            }
          } catch {
            // Ignore storage access errors
          }
        }
        throw firstErr;
      }
    }
  });
}

const AdminPanel = lazyWithRetry(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const AuthModal = lazyWithRetry(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const CartDrawer = lazyWithRetry(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const CategoryPageView = lazyWithRetry(() =>
  import('./components/CategoryPageView').then((m) => ({ default: m.CategoryPageView }))
);
const CommandPalette = lazyWithRetry(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const CompareDock = lazyWithRetry(() =>
  import('./components/CompareModal').then((m) => ({ default: m.CompareDock }))
);
const CompareModal = lazyWithRetry(() =>
  import('./components/CompareModal').then((m) => ({ default: m.CompareModal }))
);
const OrderTrackingSection = lazyWithRetry(() =>
  import('./components/OrderTrackingSection').then((m) => ({
    default: m.OrderTrackingSection,
  }))
);
const OffersSpinPage = lazyWithRetry(() =>
  import('./components/OffersSpinPage').then((m) => ({
    default: m.OffersSpinPage,
  }))
);
const ProductModal = lazyWithRetry(() =>
  import('./components/ProductModal').then((m) => ({ default: m.ProductModal }))
);
const SidebarMenu = lazyWithRetry(() =>
  import('./components/SidebarMenu').then((m) => ({ default: m.SidebarMenu }))
);
const WishlistDrawer = lazyWithRetry(() =>
  import('./components/WishlistDrawer').then((m) => ({ default: m.WishlistDrawer }))
);
const AnimeAiBot = lazyWithRetry(() =>
  import('./components/AnimeAiBot').then((m) => ({ default: m.AnimeAiBot }))
);
const WhatsAppButton = lazyWithRetry(() =>
  import('./components/WhatsAppButton').then((m) => ({ default: m.WhatsAppButton }))
);
const ArchitecturalSideRails = lazyWithRetry(() =>
  import('./components/ArchitecturalSideRails').then((m) => ({
    default: m.ArchitecturalSideRails,
  }))
);
const DiscountBanner = lazyWithRetry(() =>
  import('./components/DiscountBanner').then((m) => ({ default: m.DiscountBanner }))
);
const BlogSection = lazyWithRetry(() =>
  import('./components/BlogSection').then((m) => ({ default: m.BlogSection }))
);
const FooterSection = lazyWithRetry(() =>
  import('./components/FooterSection').then((m) => ({ default: m.FooterSection }))
);
import {
  BLOG_POSTS,
  CATEGORIES,
  DEFAULT_BANNERS,
  DEFAULT_PROMO_CODES,
  DEFAULT_SITE_SETTINGS,
  PRODUCTS,
} from './data/catalog';
import {
  createPriceAlert,
  createRestockAlert,
  ensureCustomerRewardBalance,
  isPrimaryAdminUser,
  subscribeAuth,
  subscribeBanners,
  subscribeCategories,
  subscribeCustomerRewardBalance,
  subscribeMyAdminRecord,
  subscribeProducts,
  subscribePromoCodes,
  subscribeResilient,
  subscribeSiteSettings,
  subscribeUserGiftCards,
  subscribeUserOrders,
  subscribeUserSpinState,
  subscribeUserSpinVouchers,
  syncUserProfile,
  testConnection,
} from './lib/firebase';
import {
  clearLegacyGlobalGiftCards,
  markGiftCardRedeemed,
  saveGiftCard,
} from './lib/giftCard';

import {
  decodeSharedCartParam,
  matchesCompatibilityFilter,
  matchesSmartHardwareSearch,
} from './lib/makerTools';
import {
  combineCartVariant,
  getProductGalleryOptions,
  getSelectionOptionDisplayLabel,
  isImageSelectionActive,
} from './lib/productMedia';
import { searchCatalogByPhoto } from './lib/photoSearch';
import { reconcileCartItemsWithCatalog } from './lib/security';
import {
  applyDocumentSeo,
  buildCategorySeo,
  buildGuideSeo,
  buildProductSeo,
  buildSectionSeo,
  HOME_SEO,
} from './lib/seo';
import {
  BrowserNotificationCapability,
  getBrowserNotificationCapability,
  getBrowserRestockEnabledPref,
  requestBrowserRestockPermission,
  sendWishlistRestockBrowserNotification,
  setBrowserRestockEnabledPref,
} from './lib/browserNotifications';
import {
  playAddToCartSound,
  playErrorSound,
  playRestockBellSound,
  playStepTickSound,
  playTapSound,
  playWishlistSound,
} from './lib/sound';
import {
  BrowserGpsSnapshot,
  getBrowserGpsSnapshot,
  subscribeBrowserGpsSnapshot,
  trackVisitorVisit,
} from './lib/visitorTracker';
import {
  AddToCartResult,
  AdminUser,
  AvailabilityFilter,
  BannerItem,
  BlogPost,
  CartItem,
  CategoryId,
  CategoryItem,
  CourierPartner,
  CustomerRewardBalance,
  GiftCardReward,
  LocalPriceWatch,
  LocalRestockWatch,
  McuCompatibilityId,
  Product,
  PromoCode,
  SiteImagesConfig,
  SortOption,
  SpinState,
  SpinVoucher,
  StoredOrder,
} from './types/store';

const STORAGE_CART_KEY = 'robotera_bd_cart_v1';
const STORAGE_WISHLIST_KEY = 'robotera_bd_wishlist_v1';
const STORAGE_LAST_ORDER_KEY = 'robotera_bd_last_order_v1';
const STORAGE_RECENT_ORDERS_KEY = 'robotera_bd_recent_orders_v1';
const STORAGE_PRICE_WATCHES_KEY = 'robotera_bd_price_watches_v1';
const STORAGE_RESTOCK_WATCHES_KEY = 'robotera_bd_restock_watches_v1';
const STORAGE_KNOWN_OOS_KEY = 'robotera_bd_known_oos_v1';
const STORAGE_RECENTLY_VIEWED_KEY = 'robotera_bd_recently_viewed_v1';
const STORAGE_PRODUCTS_CACHE_KEY = 'robotera_bd_products_cache_v1';
const STORAGE_CATEGORIES_CACHE_KEY = 'robotera_bd_categories_cache_v1';
const STORAGE_BANNERS_CACHE_KEY = 'robotera_bd_banners_cache_v1';
const STORAGE_PROMOS_CACHE_KEY = 'robotera_bd_promos_cache_v1';
const STORAGE_SITE_SETTINGS_CACHE_KEY = 'robotera_bd_site_settings_cache_v1';

function readCachedNonEmptyArray<T>(key: string): T[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

function readCachedObject<T extends object>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function writeCachedJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function buildStableSignature(value: unknown): string {
  try {
    return JSON.stringify(value, (key, val) => {
      if (key === 'updatedAt' || key === 'createdAt') return undefined;
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        if (
          'toMillis' in val &&
          typeof (val as { toMillis: () => number }).toMillis === 'function'
        ) {
          return (val as { toMillis: () => number }).toMillis();
        }
        const sorted: Record<string, unknown> = {};
        for (const k of Object.keys(val as Record<string, unknown>).sort()) {
          sorted[k] = (val as Record<string, unknown>)[k];
        }
        return sorted;
      }
      return val;
    });
  } catch {
    return '';
  }
}

function parseTrackingHash(): { isTrack: boolean; orderId: string | null } {
  if (typeof window === 'undefined') return { isTrack: false, orderId: null };
  const hash = window.location.hash;
  if (hash === '#track' || hash.startsWith('#track=')) {
    const rawId = hash.startsWith('#track=') ? decodeURIComponent(hash.slice('#track='.length)) : '';
    return { isTrack: true, orderId: rawId.trim() || null };
  }
  return { isTrack: false, orderId: null };
}

type PublicRouteTarget =
  | { type: 'home' }
  | { type: 'track' }
  | { type: 'offers' }
  | { type: 'section'; sectionId: string }
  | { type: 'category'; categoryId: string }
  | { type: 'product'; productId: string }
  | { type: 'guide'; guideId: string };

function parsePublicPathname(): PublicRouteTarget {
  if (typeof window === 'undefined') return { type: 'home' };
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/track-order') return { type: 'track' };
  if (path === '/offers') return { type: 'offers' };
  if (path === '/shop') return { type: 'section', sectionId: 'best-selling' };
  if (path === '/just-arrived') return { type: 'section', sectionId: 'just-arrived' };
  if (path === '/bundles') return { type: 'category', categoryId: 'robotics-kits' };
  if (path === '/guides') return { type: 'section', sectionId: 'lab-guides' };
  if (path.startsWith('/guides/')) {
    const guideId = decodeURIComponent(path.slice('/guides/'.length)).trim();
    return guideId ? { type: 'guide', guideId } : { type: 'section', sectionId: 'lab-guides' };
  }
  if (path.startsWith('/category/')) {
    const categoryId = decodeURIComponent(path.slice('/category/'.length)).trim();
    return categoryId ? { type: 'category', categoryId } : { type: 'section', sectionId: 'best-selling' };
  }
  if (path.startsWith('/product/')) {
    const productId = decodeURIComponent(path.slice('/product/'.length)).trim();
    return productId ? { type: 'product', productId } : { type: 'section', sectionId: 'best-selling' };
  }
  return { type: 'home' };
}

function getInitialSearchQueryParam(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('q')?.trim() || '';
}

export default function App() {
  const initialTrack = parseTrackingHash();
  const initialPathRoute = parsePublicPathname();
  const [activePage, setActivePage] = useState<'shop' | 'track' | 'offers'>(
    initialTrack.isTrack || initialPathRoute.type === 'track'
      ? 'track'
      : initialPathRoute.type === 'offers'
      ? 'offers'
      : 'shop'
  );
  const [activeCategory, setActiveCategory] = useState<CategoryId>(
    initialPathRoute.type === 'category' ? (initialPathRoute.categoryId as CategoryId) : 'all'
  );
  const [searchQuery, setSearchQuery] = useState(getInitialSearchQueryParam);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [compatibleMcus, setCompatibleMcus] = useState<McuCompatibilityId[]>([]);
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [discoveryTab, setDiscoveryTab] = useState<DiscoveryTab>('all');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarEverOpened, setSidebarEverOpened] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartEverOpened, setCartEverOpened] = useState(false);
  const [wishlistEverOpened, setWishlistEverOpened] = useState(false);
  const [startInCheckout, setStartInCheckout] = useState(false);
  const [voiceCheckoutRequest, setVoiceCheckoutRequest] = useState<VoiceCheckoutRequest | null>(null);
  const voiceCheckoutSeqRef = useRef(0);
  const [voiceSpinSeq, setVoiceSpinSeq] = useState(0);
  const [voiceProductCmd, setVoiceProductCmd] = useState<ProductModalVoiceCommand | null>(null);
  const voiceProductCmdSeqRef = useRef(0);
  const [scrollYPos, setScrollYPos] = useState(0);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [activeGuide, setActiveGuide] = useState<BlogPost | null>(null);
  const [activeSectionPath, setActiveSectionPath] = useState<string>(() => {
    if (typeof window === 'undefined') return '/';
    return window.location.pathname.replace(/\/+$/, '') || '/';
  });
  const [deepLinkProductId, setDeepLinkProductId] = useState<string | null>(
    initialPathRoute.type === 'product' ? initialPathRoute.productId : null
  );
  const [deepLinkGuideId, setDeepLinkGuideId] = useState<string | null>(
    initialPathRoute.type === 'guide' ? initialPathRoute.guideId : null
  );
  const language = 'en' as const;
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_RECENTLY_VIEWED_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved) as string[];
      return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
    } catch {
      return [];
    }
  });
  const sharedCartLoadedRef = useRef(false);
  const cloudSiteInitializedRef = useRef(false);
  const hasSeenCloudProductsRef = useRef(false);
  const hasSeenCloudCategoriesRef = useRef(false);
  const hasSeenCloudBannersRef = useRef(false);
  const hasSeenCloudPromosRef = useRef(false);
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);

  // Live Firestore Data + Store Admin State (hydrate from last cloud cache to avoid 2-pass reload flash)
  const [products, setProducts] = useState<Product[]>(
    () => readCachedNonEmptyArray<Product>(STORAGE_PRODUCTS_CACHE_KEY) ?? PRODUCTS
  );
  const [categories, setCategories] = useState<CategoryItem[]>(
    () => readCachedNonEmptyArray<CategoryItem>(STORAGE_CATEGORIES_CACHE_KEY) ?? CATEGORIES
  );
  const [banners, setBanners] = useState<BannerItem[]>(
    () => readCachedNonEmptyArray<BannerItem>(STORAGE_BANNERS_CACHE_KEY) ?? DEFAULT_BANNERS
  );
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>(
    () => readCachedNonEmptyArray<PromoCode>(STORAGE_PROMOS_CACHE_KEY) ?? DEFAULT_PROMO_CODES
  );
  const [siteSettings, setSiteSettings] = useState<SiteImagesConfig>(() => {
    const cached = readCachedObject<SiteImagesConfig>(STORAGE_SITE_SETTINGS_CACHE_KEY);
    return cached ? { ...DEFAULT_SITE_SETTINGS, ...cached } : DEFAULT_SITE_SETTINGS;
  });

  const productsSigRef = useRef<string>(buildStableSignature(products));
  const categoriesSigRef = useRef<string>(buildStableSignature(categories));
  const bannersSigRef = useRef<string>(buildStableSignature(banners));
  const promosSigRef = useRef<string>(buildStableSignature(promoCodes));
  const siteSettingsSigRef = useRef<string>(buildStableSignature(siteSettings));
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userOrders, setUserOrders] = useState<StoredOrder[]>([]);
  const [adminOpen, setAdminOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [floatingWidget, setFloatingWidget] = useState<'none' | 'whatsapp' | 'ai'>('none');
  const [gpsSnapshot, setGpsSnapshot] = useState<BrowserGpsSnapshot>(() => getBrowserGpsSnapshot());
  const [gpsBarDismissed, setGpsBarDismissed] = useState(false);
  const [requestingGps, setRequestingGps] = useState(false);

  const [recentOrderIds, setRecentOrderIds] = useState<string[]>(() => {
    try {
      const savedList = localStorage.getItem(STORAGE_RECENT_ORDERS_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList) as string[];
        if (Array.isArray(parsed)) return parsed.slice(0, 5);
      }
      const legacy = localStorage.getItem(STORAGE_LAST_ORDER_KEY);
      return legacy ? [legacy] : [];
    } catch {
      return [];
    }
  });
  const [autoTrackOrderId, setAutoTrackOrderId] = useState<string | null>(initialTrack.orderId);

  // Add-to-cart toast & header pulse feedback
  const [toastProduct, setToastProduct] = useState<{
    name: string;
    qty: number;
    status: 'added' | 'capped' | 'max-stock' | 'info';
    stockLimit?: number;
  } | null>(null);
  const [cartPulseTick, setCartPulseTick] = useState(0);
  const toastTimerRef = useRef<number | null>(null);
  const [photoSearchState, setPhotoSearchState] = useState<{
    active: boolean;
    loading: boolean;
    error: string | null;
    previewUrl: string | null;
    identifiedComponent: string;
    searchKeywords: string[];
    matchedProductIds: string[];
    confidenceNote: string;
  }>({
    active: false,
    loading: false,
    error: null,
    previewUrl: null,
    identifiedComponent: '',
    searchKeywords: [],
    matchedProductIds: [],
    confidenceNote: '',
  });

  useEffect(() => {
    if (cartOpen) {
      setCartEverOpened(true);
    }
  }, [cartOpen]);

  useEffect(() => {
    if (sidebarOpen) {
      setSidebarEverOpened(true);
    }
  }, [sidebarOpen]);

  useEffect(() => {
    if (wishlistOpen) {
      setWishlistEverOpened(true);
    }
  }, [wishlistOpen]);

  // Idle-prefetch CartDrawer & ProductModal chunks after initial paint so first interaction is instant
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefetch = () => {
      void import('./components/CartDrawer');
      void import('./components/ProductModal');
      void import('./components/AnimeAiBot');
      void import('./components/WhatsAppButton');
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetch, { timeout: 2200 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 1400);
    return () => window.clearTimeout(timer);
  }, []);

  // Track pointer origin once so Add to Cart launches a smooth fly-to-cart arc
  useEffect(() => {
    return initFlyToCartOriginTracking();
  }, []);

  // Track throttled viewport scroll depth for non-admin AI screen awareness
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastUpdated = 0;
    let timer: number | null = null;
    const updateScroll = () => {
      lastUpdated = Date.now();
      setScrollYPos(Math.round(window.scrollY || 0));
    };
    const onScroll = () => {
      const now = Date.now();
      if (now - lastUpdated >= 400) {
        updateScroll();
      } else if (timer === null) {
        timer = window.setTimeout(() => {
          timer = null;
          updateScroll();
        }, 400);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  // Scroll-reveal observer for storefront [data-scroll-section] blocks
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>('[data-scroll-section]')
    );
    if (sections.length === 0) return;

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduceMotion || typeof IntersectionObserver === 'undefined') {
      sections.forEach((el) => el.classList.add('is-revealed'));
      return;
    }

    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const pending: HTMLElement[] = [];

    for (const el of sections) {
      if (el.classList.contains('is-revealed')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= vh + 40) {
        el.classList.add('is-revealed');
      } else {
        pending.push(el);
      }
    }

    if (pending.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight + 24) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.01, rootMargin: '0px 0px 60px 0px' }
    );

    pending.forEach((el) => observer.observe(el));

    // Also reveal anything scrolled past during fast programmatic jumps
    const revealPassed = () => {
      const currentVh = window.innerHeight || document.documentElement.clientHeight || 0;
      for (const el of pending) {
        if (el.classList.contains('is-revealed')) continue;
        if (el.getBoundingClientRect().top <= currentVh + 40) {
          el.classList.add('is-revealed');
          observer.unobserve(el);
        }
      }
    };

    window.addEventListener('scroll', revealPassed, { passive: true });
    window.addEventListener('resize', revealPassed, { passive: true });

    const safetyTimer = window.setTimeout(() => {
      pending.forEach((el) => el.classList.add('is-revealed'));
    }, 2600);

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', revealPassed);
      window.removeEventListener('resize', revealPassed);
      window.clearTimeout(safetyTimer);
    };
  }, [activePage, activeCategory, searchQuery, photoSearchState.active]);

  // Side-by-side product comparison state (max 3 products)
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareLimitNotice, setCompareLimitNotice] = useState(false);
  const compareNoticeTimerRef = useRef<number | null>(null);

  // Price-drop watches & live alert banner
  const [priceWatches, setPriceWatches] = useState<LocalPriceWatch[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PRICE_WATCHES_KEY);
      return saved ? (JSON.parse(saved) as LocalPriceWatch[]) : [];
    } catch {
      return [];
    }
  });
  const [priceDropNotice, setPriceDropNotice] = useState<{
    product: Product;
    oldPrice: number;
    email: string;
  } | null>(null);

  // Back-in-stock / restock watches, newly restocked IDs, and digital gift cards
  const [restockWatches, setRestockWatches] = useState<LocalRestockWatch[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_RESTOCK_WATCHES_KEY);
      return saved ? (JSON.parse(saved) as LocalRestockWatch[]) : [];
    } catch {
      return [];
    }
  });
  const [knownOosIds, setKnownOosIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KNOWN_OOS_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [justRestockedIds, setJustRestockedIds] = useState<string[]>([]);
  const [restockNotice, setRestockNotice] = useState<{
    product: Product;
    viaEmail?: string;
  } | null>(null);
  const [browserNotifCapability, setBrowserNotifCapability] =
    useState<BrowserNotificationCapability>(() => getBrowserNotificationCapability());
  const [browserRestockEnabled, setBrowserRestockEnabled] = useState<boolean>(() =>
    getBrowserRestockEnabledPref()
  );
  const [browserAlertOfferProduct, setBrowserAlertOfferProduct] =
    useState<Product | null>(null);
  const notifiedBrowserRestockRef = useRef<Record<string, number>>({});
  const [giftCards, setGiftCards] = useState<GiftCardReward[]>([]);
  const [rewardBalance, setRewardBalance] = useState<CustomerRewardBalance | null>(null);
  const [spinState, setSpinState] = useState<SpinState | null>(null);
  const [spinVouchers, setSpinVouchers] = useState<SpinVoucher[]>([]);
  const [delegatedAdminRecord, setDelegatedAdminRecord] = useState<AdminUser | null>(null);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CART_KEY);
      if (!saved) return [];
      return reconcileCartItemsWithCatalog(JSON.parse(saved), products);
    } catch {
      return [];
    }
  });
  const cartItemsRef = useRef<CartItem[]>(cartItems);
  useEffect(() => {
    cartItemsRef.current = cartItems;
  }, [cartItems]);

  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_WISHLIST_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  // Connect Firebase Auth, resilient Firestore live streams, and connection check
  useEffect(() => {
    testConnection();

    const unsubAuth = subscribeAuth((user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    const unsubProducts = subscribeResilient(
      (onError, onHealthy) =>
        subscribeProducts(
          (cloudProducts) => {
            onHealthy();
            if (cloudProducts.length > 0) {
              hasSeenCloudProductsRef.current = true;
              const nextSig = buildStableSignature(cloudProducts);
              if (nextSig && nextSig === productsSigRef.current) return;
              productsSigRef.current = nextSig;
              setProducts(cloudProducts);
              writeCachedJson(STORAGE_PRODUCTS_CACHE_KEY, cloudProducts);
            } else if (hasSeenCloudProductsRef.current) {
              if (productsSigRef.current === '[]') return;
              productsSigRef.current = '[]';
              setProducts([]);
              try {
                localStorage.removeItem(STORAGE_PRODUCTS_CACHE_KEY);
              } catch {
                // Ignore storage errors
              }
            }
          },
          (err) => {
            console.warn('Products sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Products sync error:', err)
    );
    const unsubCategories = subscribeResilient(
      (onError, onHealthy) =>
        subscribeCategories(
          (cloudCategories) => {
            onHealthy();
            if (cloudCategories.length > 0) {
              hasSeenCloudCategoriesRef.current = true;
              const nextSig = buildStableSignature(cloudCategories);
              if (nextSig && nextSig === categoriesSigRef.current) return;
              categoriesSigRef.current = nextSig;
              setCategories(cloudCategories);
              writeCachedJson(STORAGE_CATEGORIES_CACHE_KEY, cloudCategories);
            } else if (hasSeenCloudCategoriesRef.current) {
              if (categoriesSigRef.current === '[]') return;
              categoriesSigRef.current = '[]';
              setCategories([]);
            }
          },
          (err) => {
            console.warn('Categories sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Categories sync error:', err)
    );
    const unsubBanners = subscribeResilient(
      (onError, onHealthy) =>
        subscribeBanners(
          (cloudBanners) => {
            onHealthy();
            if (cloudBanners.length > 0) {
              hasSeenCloudBannersRef.current = true;
              const nextSig = buildStableSignature(cloudBanners);
              if (nextSig && nextSig === bannersSigRef.current) return;
              bannersSigRef.current = nextSig;
              setBanners(cloudBanners);
              writeCachedJson(STORAGE_BANNERS_CACHE_KEY, cloudBanners);
            } else if (hasSeenCloudBannersRef.current || cloudSiteInitializedRef.current) {
              if (bannersSigRef.current === '[]') return;
              bannersSigRef.current = '[]';
              setBanners([]);
            }
          },
          (err) => {
            console.warn('Banners sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Banners sync error:', err)
    );
    const unsubSite = subscribeResilient(
      (onError, onHealthy) =>
        subscribeSiteSettings(
          (cloudSite) => {
            onHealthy();
            if (cloudSite) {
              cloudSiteInitializedRef.current = true;
              const merged = { ...DEFAULT_SITE_SETTINGS, ...cloudSite };
              const nextSig = buildStableSignature(merged);
              if (nextSig && nextSig === siteSettingsSigRef.current) return;
              siteSettingsSigRef.current = nextSig;
              setSiteSettings(merged);
              writeCachedJson(STORAGE_SITE_SETTINGS_CACHE_KEY, merged);
            }
          },
          (err) => {
            console.warn('Site settings sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Site settings sync error:', err)
    );
    const unsubPromos = subscribeResilient(
      (onError, onHealthy) =>
        subscribePromoCodes(
          (cloudPromos) => {
            onHealthy();
            if (cloudPromos.length > 0) {
              hasSeenCloudPromosRef.current = true;
              const nextSig = buildStableSignature(cloudPromos);
              if (nextSig && nextSig === promosSigRef.current) return;
              promosSigRef.current = nextSig;
              setPromoCodes(cloudPromos);
              writeCachedJson(STORAGE_PROMOS_CACHE_KEY, cloudPromos);
            } else if (hasSeenCloudPromosRef.current || cloudSiteInitializedRef.current) {
              if (promosSigRef.current === '[]') return;
              promosSigRef.current = '[]';
              setPromoCodes([]);
            }
          },
          (err) => {
            console.warn('Promo codes sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Promo codes sync error:', err)
    );

    return () => {
      unsubAuth();
      unsubProducts();
      unsubCategories();
      unsubBanners();
      unsubSite();
      unsubPromos();
    };
  }, []);

  // Track signed-in user's orders, UID-scoped gift cards, reward balance, and profile sync
  useEffect(() => {
    clearLegacyGlobalGiftCards();
    if (!authUser?.uid) {
      setUserOrders([]);
      setGiftCards([]);
      setRewardBalance(null);
      setSpinState(null);
      setSpinVouchers([]);
      setDelegatedAdminRecord(null);
      return;
    }

    syncUserProfile(authUser);
    ensureCustomerRewardBalance(authUser.uid);

    const unsubUserOrders = subscribeResilient(
      (onError, onHealthy) =>
        subscribeUserOrders(
          authUser.uid,
          (ordersList) => {
            onHealthy();
            setUserOrders(ordersList);
          },
          (err) => {
            console.warn('User order sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('User order eligibility check error:', err)
    );
    const unsubUserGiftCards = subscribeResilient(
      (onError, onHealthy) =>
        subscribeUserGiftCards(
          authUser.uid,
          (cards) => {
            onHealthy();
            setGiftCards(cards);
          },
          (err) => {
            console.warn('User gift cards sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('User gift cards sync error:', err)
    );
    const unsubRewardBalance = subscribeResilient(
      (onError, onHealthy) =>
        subscribeCustomerRewardBalance(
          authUser.uid,
          (balance) => {
            onHealthy();
            setRewardBalance(balance);
          },
          (err) => {
            console.warn('Reward wallet sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Reward wallet sync error:', err)
    );
    const unsubSpinState = subscribeResilient(
      (onError, onHealthy) =>
        subscribeUserSpinState(
          authUser.uid,
          (state) => {
            onHealthy();
            setSpinState(state);
          },
          (err) => {
            console.warn('Spin quota sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Spin quota sync error:', err)
    );
    const unsubSpinVouchers = subscribeResilient(
      (onError, onHealthy) =>
        subscribeUserSpinVouchers(
          authUser.uid,
          (vouchers) => {
            onHealthy();
            setSpinVouchers(vouchers);
          },
          (err) => {
            console.warn('Spin vouchers sync error (retrying):', err);
            onError(err);
          }
        ),
      (err) => console.error('Spin vouchers sync error:', err)
    );
    const unsubDelegatedAdmin = subscribeMyAdminRecord(authUser, setDelegatedAdminRecord);
    return () => {
      unsubUserOrders();
      unsubUserGiftCards();
      unsubRewardBalance();
      unsubSpinState();
      unsubSpinVouchers();
      unsubDelegatedAdmin();
    };
  }, [authUser]);

  const isStoreAdmin = isPrimaryAdminUser(authUser) || Boolean(delegatedAdminRecord?.active);

  // Capture visitor IP, operator location, and exact user GPS location for admin analytics
  useEffect(() => {
    if (!authReady) return;
    trackVisitorVisit(
      authUser
        ? {
            uid: authUser.uid,
            email: authUser.email,
            phoneNumber: authUser.phoneNumber,
            displayName: authUser.displayName,
          }
        : null,
      { requestGps: true }
    );
  }, [authReady, authUser?.uid]);

  useEffect(() => {
    return subscribeBrowserGpsSnapshot(setGpsSnapshot);
  }, []);

  const handleGrantBrowserGpsClick = () => {
    playTapSound();
    setRequestingGps(true);
    trackVisitorVisit(
      authUser
        ? {
            uid: authUser.uid,
            email: authUser.email,
            phoneNumber: authUser.phoneNumber,
            displayName: authUser.displayName,
          }
        : null,
      { force: true, requestGps: true }
    ).finally(() => {
      setRequestingGps(false);
    });
  };

  const hasPlacedOrderBefore = useMemo(
    () => userOrders.some((o) => o.status !== 'Cancelled'),
    [userOrders]
  );

  useEffect(() => {
    if (!appliedCoupon) return;
    if (!authUser) {
      setAppliedCoupon(null);
      return;
    }
    const upperCoupon = appliedCoupon.toUpperCase();
    const spinVoucherMatch = spinVouchers.find(
      (v) => v.code.toUpperCase() === upperCoupon && v.userId === authUser.uid && !v.redeemed
    );
    if (spinVoucherMatch) {
      return;
    }
    const promo = promoCodes.find(
      (p) => p.code.toUpperCase() === upperCoupon && p.active
    );
    const usedLocally = userOrders.some(
      (o) => o.couponCode?.toUpperCase() === upperCoupon
    );
    if (!promo || usedLocally || (promo.firstOrderOnly && hasPlacedOrderBefore)) {
      setAppliedCoupon(null);
    }
  }, [appliedCoupon, authUser, hasPlacedOrderBefore, promoCodes, spinVouchers, userOrders]);

  // Synchronize persisted cart items with authoritative live catalog prices, images, and stock
  useEffect(() => {
    if (products.length === 0) return;
    setCartItems((prev) => {
      if (prev.length === 0) return prev;
      const next = reconcileCartItemsWithCatalog(prev, products);
      if (buildStableSignature(next) === buildStableSignature(prev)) {
        return prev;
      }
      cartItemsRef.current = next;
      return next;
    });
  }, [products]);

  // Detect live price drops for watched products
  useEffect(() => {
    if (products.length === 0 || priceWatches.length === 0) return;
    let triggered: { product: Product; oldPrice: number; email: string } | null = null;
    let updated = false;

    const nextWatches = priceWatches.map((watch) => {
      const live = products.find((p) => p.id === watch.productId);
      if (live && live.price < watch.baselinePrice) {
        if (!triggered) {
          triggered = { product: live, oldPrice: watch.baselinePrice, email: watch.email };
        }
        updated = true;
        return { ...watch, baselinePrice: live.price, productName: live.name };
      }
      return watch;
    });

    if (updated) {
      setPriceWatches(nextWatches);
    }
    if (triggered) {
      setPriceDropNotice(triggered);
    }
  }, [products, priceWatches]);

  // Sync browser notification permission state on focus / visibility change and listen to SW clicks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncCap = () => {
      const next = getBrowserNotificationCapability();
      setBrowserNotifCapability(next);
      if (next.permission === 'denied') {
        setBrowserRestockEnabled(false);
      }
    };
    window.addEventListener('focus', syncCap);
    document.addEventListener('visibilitychange', syncCap);

    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data as
        | { type?: string; productId?: string; url?: string }
        | undefined;
      if (payload?.type === 'ROBOTERA_NAVIGATE_PRODUCT' && payload.productId) {
        setDeepLinkProductId(payload.productId);
        setWishlistOpen(false);
        setCartOpen(false);
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);

    return () => {
      window.removeEventListener('focus', syncCap);
      document.removeEventListener('visibilitychange', syncCap);
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
    };
  }, []);

  // Detect live back-in-stock transitions for wishlisted or restock-watched items
  useEffect(() => {
    if (products.length === 0) return;

    const watchedOrWishlisted = new Set([
      ...wishlistIds,
      ...restockWatches.map((w) => w.productId),
    ]);

    const currentOosToTrack = products
      .filter((p) => p.stock <= 0 && watchedOrWishlisted.has(p.id))
      .map((p) => p.id);

    const restockedProducts = products.filter(
      (p) =>
        p.stock > 0 &&
        (knownOosIds.includes(p.id) || restockWatches.some((w) => w.productId === p.id))
    );

    const restockedIdSet = new Set(restockedProducts.map((p) => p.id));

    const nextKnownOos = Array.from(
      new Set([...knownOosIds.filter((id) => !restockedIdSet.has(id)), ...currentOosToTrack])
    );

    const knownChanged =
      nextKnownOos.length !== knownOosIds.length ||
      nextKnownOos.some((id, idx) => id !== knownOosIds[idx]);

    if (knownChanged) {
      setKnownOosIds(nextKnownOos);
    }

    if (restockedProducts.length > 0) {
      const firstRestocked = restockedProducts[0];
      const matchedWatch = restockWatches.find((w) => w.productId === firstRestocked.id);
      setJustRestockedIds((prev) => Array.from(new Set([...prev, ...restockedIdSet])));
      setRestockWatches((prev) => prev.filter((w) => !restockedIdSet.has(w.productId)));
      setRestockNotice({ product: firstRestocked, viaEmail: matchedWatch?.email });
      playRestockBellSound();

      // Send native Desktop & Mobile Browser Notifications if permission is granted and enabled
      if (browserRestockEnabled && browserNotifCapability.permission === 'granted') {
        const now = Date.now();
        restockedProducts.slice(0, 3).forEach((restockedItem) => {
          const lastSent = notifiedBrowserRestockRef.current[restockedItem.id] || 0;
          if (now - lastSent < 30000) return;
          notifiedBrowserRestockRef.current[restockedItem.id] = now;
          void sendWishlistRestockBrowserNotification(restockedItem, {
            onOpenProduct: (productId) => {
              const target = products.find((p) => p.id === productId) || restockedItem;
              openProductDetail(target);
            },
          });
        });
      }
    }
  }, [
    products,
    wishlistIds,
    restockWatches,
    knownOosIds,
    browserRestockEnabled,
    browserNotifCapability.permission,
  ]);

  // Secret Admin Access (#admin or ?admin=1 + Ctrl/Cmd+Shift+A) + Dedicated Tracking & Public Sitemap Path Sync
  useEffect(() => {
    const handleRouteSync = () => {
      const searchParams = new URLSearchParams(window.location.search);
      const hashIsAdmin = window.location.hash === '#admin';
      const paramsIsAdmin = searchParams.get('admin') === '1';
      if (hashIsAdmin || paramsIsAdmin) {
        setAdminOpen(true);
      }

      const urlSearchQuery = searchParams.get('q')?.trim() || '';
      if (!hashIsAdmin) {
        setSearchQuery(urlSearchQuery);
      }

      const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
      setActiveSectionPath(cleanPath);

      const trackState = parseTrackingHash();
      const pathRoute = parsePublicPathname();

      if (trackState.isTrack || pathRoute.type === 'track') {
        setActivePage('track');
        if (trackState.orderId) {
          setAutoTrackOrderId(trackState.orderId);
        }
        return;
      }

      if (pathRoute.type === 'offers') {
        setSelectedProduct(null);
        setActiveCategory('all');
        setActivePage('offers');
        return;
      }

      if (!hashIsAdmin) {
        setActivePage('shop');
      }

      if (pathRoute.type === 'category') {
        setSelectedProduct(null);
        setActiveCategory(pathRoute.categoryId as CategoryId);
        window.setTimeout(() => {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }, 40);
      } else if (pathRoute.type === 'section') {
        setSelectedProduct(null);
        setActiveCategory('all');
        window.setTimeout(() => {
          document.getElementById(pathRoute.sectionId)?.scrollIntoView({ behavior: 'auto', block: 'start' });
        }, 80);
      } else if (pathRoute.type === 'guide') {
        setSelectedProduct(null);
        setActiveCategory('all');
        setDeepLinkGuideId(pathRoute.guideId);
        window.setTimeout(() => {
          document.getElementById('lab-guides')?.scrollIntoView({ behavior: 'auto', block: 'start' });
        }, 80);
      } else if (pathRoute.type === 'product') {
        setDeepLinkGuideId(null);
        setActiveGuide(null);
        setDeepLinkProductId(pathRoute.productId);
      } else {
        setDeepLinkGuideId(null);
        setActiveGuide(null);
        setSelectedProduct(null);
        if (cleanPath === '/' || cleanPath === '/shop') {
          setActiveCategory('all');
        }
        if (urlSearchQuery) {
          window.setTimeout(() => {
            document.getElementById('best-selling')?.scrollIntoView({ behavior: 'auto', block: 'start' });
          }, 80);
        }
      }
    };

    handleRouteSync();
    window.addEventListener('hashchange', handleRouteSync);
    window.addEventListener('popstate', handleRouteSync);

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAdminOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('hashchange', handleRouteSync);
      window.removeEventListener('popstate', handleRouteSync);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!deepLinkProductId || products.length === 0) return;
    const match = products.find((p) => p.id === deepLinkProductId);
    if (match) {
      setSelectedProduct(match);
      setRecentlyViewedIds((prev) => [match.id, ...prev.filter((id) => id !== match.id)].slice(0, 8));
      setDeepLinkProductId(null);
    }
  }, [deepLinkProductId, products]);

  // Load shared cart URL parameter (?cart=sku:qty:varIdx,...) once catalog is available
  useEffect(() => {
    if (typeof window === 'undefined' || products.length === 0 || sharedCartLoadedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const cartParam = params.get('cart');
    if (!cartParam) return;

    sharedCartLoadedRef.current = true;
    const decodedItems = decodeSharedCartParam(cartParam, products);
    if (decodedItems.length > 0) {
      setCartItems((prev) => {
        const next = [...prev];
        for (const incoming of decodedItems) {
          const idx = next.findIndex(
            (x) => x.product.id === incoming.product.id && x.variant === incoming.variant
          );
          if (idx >= 0) {
            const combined = Math.min(
              Math.max(1, incoming.product.stock),
              next[idx].quantity + incoming.quantity
            );
            next[idx] = { ...next[idx], quantity: combined };
          } else {
            next.push(incoming);
          }
        }
        cartItemsRef.current = next;
        return next;
      });
      setCartPulseTick((prev) => prev + 1);
      setStartInCheckout(false);
      setCartOpen(true);
    }
    params.delete('cart');
    const qs = params.toString();
    const cleanedUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', cleanedUrl);
  }, [products]);

  // Global Escape key + body scroll lock when any overlay/modal is open
  const hasAnyOverlayOpen = Boolean(
    selectedProduct ||
      cartOpen ||
      wishlistOpen ||
      sidebarOpen ||
      authModalOpen ||
      adminOpen ||
      compareModalOpen ||
      commandPaletteOpen
  );

  useEffect(() => {
    if (!hasAnyOverlayOpen) return;
    setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : prev));
    return acquireBodyScrollLock();
  }, [hasAnyOverlayOpen]);

  const escapeStateRef = useRef({
    adminOpen,
    authModalOpen,
    commandPaletteOpen,
    compareModalOpen,
    selectedProduct,
    cartOpen,
    wishlistOpen,
    sidebarOpen,
  });
  escapeStateRef.current = {
    adminOpen,
    authModalOpen,
    commandPaletteOpen,
    compareModalOpen,
    selectedProduct,
    cartOpen,
    wishlistOpen,
    sidebarOpen,
  };

  useEffect(() => {
    if (!hasAnyOverlayOpen) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const state = escapeStateRef.current;
      if (state.adminOpen) {
        setAdminOpen(false);
        if (window.location.hash === '#admin') {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      } else if (state.authModalOpen) {
        setAuthModalOpen(false);
      } else if (state.commandPaletteOpen) {
        setCommandPaletteOpen(false);
      } else if (state.selectedProduct) {
        closeProductDetail();
      } else if (state.compareModalOpen) {
        setCompareModalOpen(false);
      } else if (state.cartOpen) {
        setCartOpen(false);
        setStartInCheckout(false);
      } else if (state.wishlistOpen) {
        setWishlistOpen(false);
      } else if (state.sidebarOpen) {
        setSidebarOpen(false);
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('keydown', handleEscape);
    };
  }, [hasAnyOverlayOpen]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (compareNoticeTimerRef.current) {
        window.clearTimeout(compareNoticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CART_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [cartItems]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WISHLIST_KEY, JSON.stringify(wishlistIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [wishlistIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RECENT_ORDERS_KEY, JSON.stringify(recentOrderIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentOrderIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRICE_WATCHES_KEY, JSON.stringify(priceWatches));
    } catch {
      // Ignore storage quota errors
    }
  }, [priceWatches]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RESTOCK_WATCHES_KEY, JSON.stringify(restockWatches));
    } catch {
      // Ignore storage quota errors
    }
  }, [restockWatches]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KNOWN_OOS_KEY, JSON.stringify(knownOosIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [knownOosIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RECENTLY_VIEWED_KEY, JSON.stringify(recentlyViewedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentlyViewedIds]);

  const syncPublicUrl = useCallback((targetPath: string) => {
    if (typeof window === 'undefined') return;
    const normalized = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    if (window.location.pathname !== normalized || window.location.hash) {
      window.history.pushState(null, '', normalized);
    }
    setActiveSectionPath(normalized);
  }, []);

  const openProductDetail = useCallback(
    (product: Product) => {
      setSelectedProduct(product);
      setRecentlyViewedIds((prev) => [product.id, ...prev.filter((id) => id !== product.id)].slice(0, 8));
      syncPublicUrl(`/product/${encodeURIComponent(product.id)}`);
    },
    [syncPublicUrl]
  );

  const closeProductDetail = () => {
    setSelectedProduct(null);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/product/')) {
      if (activePage === 'track') {
        syncPublicUrl('/track-order');
      } else if (activePage === 'offers') {
        syncPublicUrl('/offers');
      } else if (activeCategory !== 'all') {
        syncPublicUrl(`/category/${encodeURIComponent(activeCategory)}`);
      } else if (searchQuery.trim()) {
        window.history.pushState(null, '', `/shop?q=${encodeURIComponent(searchQuery.trim())}`);
        setActiveSectionPath('/shop');
      } else if (['/shop', '/just-arrived', '/guides'].includes(activeSectionPath)) {
        syncPublicUrl(activeSectionPath);
      } else {
        syncPublicUrl('/');
      }
    }
  };

  const openTrackingPage = (orderId?: string) => {
    playTapSound();
    setActivePage('track');
    if (orderId) {
      setAutoTrackOrderId(orderId);
      const nextHash = `#track=${encodeURIComponent(orderId)}`;
      window.history.pushState(null, '', `/track-order${nextHash}`);
      setActiveSectionPath('/track-order');
    } else {
      syncPublicUrl('/track-order');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openOffersPage = () => {
    playTapSound();
    setSelectedProduct(null);
    setActiveCategory('all');
    setActivePage('offers');
    syncPublicUrl('/offers');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToSection = (sectionId?: string) => {
    if (sectionId === 'order-tracking') {
      openTrackingPage();
      return;
    }
    if (sectionId === 'offers') {
      openOffersPage();
      return;
    }
    const sectionRouteMap: Record<string, string> = {
      'best-selling': '/shop',
      'just-arrived': '/just-arrived',
      'lab-guides': '/guides',
    };
    const wasOtherView = activePage !== 'shop' || activeCategory !== 'all';
    if (activePage !== 'shop') {
      setActivePage('shop');
    }
    if (activeCategory !== 'all') {
      setActiveCategory('all');
    }
    if (!sectionId) {
      setActiveCategory('all');
      syncPublicUrl('/');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (sectionRouteMap[sectionId]) {
      syncPublicUrl(sectionRouteMap[sectionId]);
    }
    const runScroll = () => {
      let el = document.getElementById(sectionId);
      if ((!el || el.offsetParent === null) && sectionId === 'categories') {
        el = document.getElementById('best-selling');
      }
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    if (wasOtherView) {
      window.setTimeout(runScroll, 60);
    } else {
      runScroll();
    }
  };

  const handleSelectCategory = (categoryId: CategoryId, shouldScroll = true) => {
    playTapSound();
    const wasTrackPage = activePage !== 'shop';
    const wasInCategoryPage = activeCategory !== 'all';
    if (wasTrackPage) {
      setActivePage('shop');
    }
    setActiveCategory(categoryId);
    if (categoryId === 'all') {
      syncPublicUrl('/');
      if (shouldScroll || wasInCategoryPage) {
        window.setTimeout(() => {
          if (wasInCategoryPage) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            document.getElementById('best-selling')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 50);
      }
      return;
    }

    syncPublicUrl(`/category/${encodeURIComponent(categoryId)}`);
    if (shouldScroll) {
      window.setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 40);
    }
  };

  const handleQuickSearch = (term: string) => {
    playTapSound();
    const wasOtherPage = activePage !== 'shop';
    if (wasOtherPage) {
      setActivePage('shop');
    }
    setActiveCategory('all');
    setSearchQuery(term);
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/shop?q=${encodeURIComponent(term)}`);
      setActiveSectionPath('/shop');
    }
    const runScroll = () => {
      const el = document.getElementById('best-selling');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    if (wasOtherPage) {
      window.setTimeout(runScroll, 50);
    } else {
      runScroll();
    }
  };

  const handleToggleCompatibleMcu = (id: McuCompatibilityId) => {
    setCompatibleMcus((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handlePhotoSearchFile = async (file: File) => {
    setPhotoSearchState((prev) => ({
      ...prev,
      active: false,
      loading: true,
      error: null,
    }));
    setActivePage('shop');
    setActiveCategory('all');
    try {
      const { result, previewDataUrl } = await searchCatalogByPhoto(file, products);
      setSearchQuery('');
      setPhotoSearchState({
        active: true,
        loading: false,
        error: null,
        previewUrl: previewDataUrl,
        identifiedComponent: result.identifiedComponent,
        searchKeywords: result.searchKeywords,
        matchedProductIds: result.matchedProductIds,
        confidenceNote: result.confidenceNote,
      });
      window.setTimeout(() => {
        document.getElementById('best-selling')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to analyze the selected photo. Please try again.';
      setPhotoSearchState({
        active: false,
        loading: false,
        error: message,
        previewUrl: null,
        identifiedComponent: '',
        searchKeywords: [],
        matchedProductIds: [],
        confidenceNote: '',
      });
      showAddedToast(message, 0, 'info');
    }
  };

  const handleClearPhotoSearch = () => {
    setPhotoSearchState({
      active: false,
      loading: false,
      error: null,
      previewUrl: null,
      identifiedComponent: '',
      searchKeywords: [],
      matchedProductIds: [],
      confidenceNote: '',
    });
  };

  const handleClearFilters = () => {
    setActiveCategory('all');
    setSearchQuery('');
    setMinPrice('');
    setMaxPrice('');
    setAvailabilityFilter('all');
    setCompatibleMcus([]);
    setSortBy('featured');
    handleClearPhotoSearch();
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/category/') || window.location.search.includes('q='))
    ) {
      syncPublicUrl('/shop');
    }
  };

  const showAddedToast = useCallback(
    (
      name: string,
      qty: number,
      status: 'added' | 'capped' | 'max-stock' | 'info' = 'added',
      stockLimit?: number
    ) => {
      setToastProduct({ name, qty, status, stockLimit });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToastProduct(null);
      }, 3200);
    },
    []
  );

  const handleAddToCart = useCallback(
    (
      product: Product,
      quantity: number,
      variant?: string,
      silentToast = false
    ): AddToCartResult => {
      const chosenVariant = variant ?? product.variants?.[0];
      const currentCart = cartItemsRef.current;
      const existingIndex = currentCart.findIndex(
        (item) => item.product.id === product.id && item.variant === chosenVariant
      );
      const existingVariantQty = existingIndex >= 0 ? currentCart[existingIndex].quantity : 0;
      const totalInCartForProduct = currentCart.reduce(
        (sum, item) => (item.product.id === product.id ? sum + item.quantity : sum),
        0
      );

      if (product.stock <= 0 || quantity <= 0) {
        if (!silentToast && product.stock <= 0) {
          playErrorSound();
          showAddedToast(product.name, 0, 'max-stock', 0);
        }
        return {
          addedQty: 0,
          maxReached: true,
          capped: false,
          cartQty: totalInCartForProduct,
        };
      }

      const remainingStock = Math.max(0, product.stock - totalInCartForProduct);
      const addedQty = Math.min(quantity, remainingStock);
      const nextVariantQty = existingVariantQty + addedQty;
      const nextTotalQty = totalInCartForProduct + addedQty;

      if (addedQty > 0) {
        const nextCart =
          existingIndex >= 0
            ? currentCart.map((item, idx) =>
                idx === existingIndex ? { ...item, product, quantity: nextVariantQty } : item
              )
            : [...currentCart, { product, quantity: nextVariantQty, variant: chosenVariant }];
        cartItemsRef.current = nextCart;
        setCartItems(nextCart);
        if (!silentToast) {
          playAddToCartSound();
          launchFlyToCart(product.imageUrl);
        }
        setCartPulseTick((prev) => prev + 1);
        if (!silentToast) {
          showAddedToast(
            product.name,
            addedQty,
            addedQty < quantity ? 'capped' : 'added',
            product.stock
          );
        }
      } else if (!silentToast) {
        playErrorSound();
        showAddedToast(product.name, 0, 'max-stock', product.stock);
      }

      return {
        addedQty,
        maxReached: nextTotalQty >= product.stock,
        capped: addedQty > 0 && addedQty < quantity,
        cartQty: nextTotalQty,
      };
    },
    [showAddedToast]
  );

  const handleStripAddToCart = useCallback(
    (product: Product, qty = 1) => handleAddToCart(product, qty),
    [handleAddToCart]
  );

  const handleBuyNow = (product: Product, quantity: number, variant?: string) => {
    if (product.stock <= 0) {
      playErrorSound();
      showAddedToast(product.name, 0, 'max-stock', 0);
      return;
    }
    const res = handleAddToCart(product, quantity, variant, true);
    if (res.addedQty <= 0 && res.cartQty <= 0) {
      playErrorSound();
      return;
    }
    playTapSound();
    closeProductDetail();
    setCompareModalOpen(false);
    setStartInCheckout(true);
    setCartEverOpened(true);
    setCartOpen(true);
  };

  const handleUpdateCartQty = (productId: string, variant: string | undefined, delta: number) => {
    const currentCart = cartItemsRef.current;
    const target = currentCart.find(
      (item) => item.product.id === productId && item.variant === variant
    );
    if (!target) return;

    const totalOtherVariantsQty = currentCart.reduce(
      (sum, item) =>
        item.product.id === productId && item.variant !== variant ? sum + item.quantity : sum,
      0
    );

    if (delta > 0) {
      if (target.product.stock <= 0) {
        playErrorSound();
        return;
      }
      const maxForThisLine = Math.max(0, target.product.stock - totalOtherVariantsQty);
      if (target.quantity >= maxForThisLine) {
        playErrorSound();
        return;
      }
      setCartPulseTick((prev) => prev + 1);
    }

    playStepTickSound(delta > 0);
    const nextCart = currentCart
      .map((item) => {
        if (item.product.id === productId && item.variant === variant) {
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (item.product.stock <= 0) return item;
          const maxForThisLine = Math.max(1, item.product.stock - totalOtherVariantsQty);
          return { ...item, quantity: Math.min(maxForThisLine, nextQty) };
        }
        return item;
      })
      .filter((item): item is CartItem => item !== null);
    cartItemsRef.current = nextCart;
    setCartItems(nextCart);
  };

  const handleRemoveCartItem = (productId: string, variant: string | undefined) => {
    playTapSound();
    const nextCart = cartItemsRef.current.filter(
      (item) => !(item.product.id === productId && item.variant === variant)
    );
    cartItemsRef.current = nextCart;
    setCartItems(nextCart);
  };

  const wishlistIdsRef = useRef(wishlistIds);
  wishlistIdsRef.current = wishlistIds;
  const browserNotifCapabilityRef = useRef(browserNotifCapability);
  browserNotifCapabilityRef.current = browserNotifCapability;
  const browserRestockEnabledRef = useRef(browserRestockEnabled);
  browserRestockEnabledRef.current = browserRestockEnabled;
  const browserAlertOfferProductRef = useRef(browserAlertOfferProduct);
  browserAlertOfferProductRef.current = browserAlertOfferProduct;

  const handleToggleWishlist = useCallback((productId: string) => {
    const willAdd = !wishlistIdsRef.current.includes(productId);
    playWishlistSound(willAdd);
    setWishlistIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
    if (willAdd) {
      const targetProd = productsRef.current.find((p) => p.id === productId);
      if (
        targetProd &&
        targetProd.stock <= 0 &&
        browserNotifCapabilityRef.current.supported &&
        browserNotifCapabilityRef.current.permission === 'default' &&
        !browserRestockEnabledRef.current
      ) {
        setBrowserAlertOfferProduct(targetProd);
      }
    } else if (browserAlertOfferProductRef.current?.id === productId) {
      setBrowserAlertOfferProduct(null);
    }
  }, []);

  const handleEnableBrowserRestockAlerts = async (): Promise<boolean> => {
    playTapSound();
    const res = await requestBrowserRestockPermission();
    const cap = getBrowserNotificationCapability();
    setBrowserNotifCapability(cap);
    if (res.granted) {
      setBrowserRestockEnabledPref(true);
      setBrowserRestockEnabled(true);
      setBrowserAlertOfferProduct(null);
      playRestockBellSound();
      const sample =
        wishlistedProducts.find((p) => p.stock <= 0) ||
        wishlistedProducts[0] ||
        products[0];
      if (sample) {
        void sendWishlistRestockBrowserNotification(sample, {
          isTest: true,
          onOpenProduct: (pid) => {
            const match = products.find((p) => p.id === pid);
            if (match) openProductDetail(match);
          },
        });
      }
      return true;
    }
    return false;
  };

  const handleToggleBrowserRestockAlerts = async (nextEnabled: boolean) => {
    if (nextEnabled && browserNotifCapability.permission !== 'granted') {
      await handleEnableBrowserRestockAlerts();
      return;
    }
    playTapSound();
    setBrowserRestockEnabledPref(nextEnabled);
    setBrowserRestockEnabled(nextEnabled);
  };

  const handleSendTestBrowserRestockNotification = async () => {
    playRestockBellSound();
    const sample =
      wishlistedProducts.find((p) => p.stock <= 0) ||
      wishlistedProducts[0] ||
      selectedProduct ||
      products[0];
    if (!sample) return;
    await sendWishlistRestockBrowserNotification(sample, {
      isTest: true,
      onOpenProduct: (pid) => {
        const match = products.find((p) => p.id === pid);
        if (match) openProductDetail(match);
      },
    });
  };

  const compareIdsRef = useRef(compareIds);
  compareIdsRef.current = compareIds;

  const handleToggleCompare = useCallback((productId: string) => {
    if (compareIdsRef.current.includes(productId) || compareIdsRef.current.length < 3) {
      playTapSound();
    }
    setCompareIds((prev) => {
      if (prev.includes(productId)) {
        const next = prev.filter((id) => id !== productId);
        if (next.length === 0) {
          setCompareModalOpen(false);
        }
        setCompareLimitNotice(false);
        return next;
      }
      if (prev.length >= 3) {
        setCompareLimitNotice(true);
        if (compareNoticeTimerRef.current) {
          window.clearTimeout(compareNoticeTimerRef.current);
        }
        compareNoticeTimerRef.current = window.setTimeout(() => {
          setCompareLimitNotice(false);
        }, 3200);
        return prev;
      }
      setCompareLimitNotice(false);
      return [...prev, productId];
    });
  }, []);

  const handleClearCompare = () => {
    setCompareIds([]);
    setCompareLimitNotice(false);
    setCompareModalOpen(false);
  };

  const handleSubscribePriceDrop = async (product: Product, email: string) => {
    await createPriceAlert({
      productId: product.id,
      productName: product.name,
      email,
      baselinePrice: product.price,
    });
    setPriceWatches((prev) => [
      { productId: product.id, productName: product.name, email, baselinePrice: product.price },
      ...prev.filter((w) => w.productId !== product.id),
    ]);
  };

  const handleSubscribeRestock = async (product: Product, email: string) => {
    await createRestockAlert({
      productId: product.id,
      productName: product.name,
      email,
    });
    setRestockWatches((prev) => [
      { productId: product.id, productName: product.name, email, createdAt: Date.now() },
      ...prev.filter((w) => w.productId !== product.id),
    ]);
    setKnownOosIds((prev) => (prev.includes(product.id) ? prev : [...prev, product.id]));
  };

  const categoryLabels = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [categories]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    products.forEach((p) => {
      map[p.category] = (map[p.category] || 0) + 1;
    });
    return map;
  }, [products]);

  const matchesSearchAndFilters = (
    product: Product,
    rawQuery: string,
    parsedMin: number | null,
    parsedMax: number | null
  ): boolean => {
    if (parsedMin !== null && product.price < parsedMin) return false;
    if (parsedMax !== null && product.price > parsedMax) return false;

    if (availabilityFilter === 'in-stock' && product.stock <= 0) return false;
    if (availabilityFilter === 'low-stock' && (product.stock <= 0 || product.stock > 5)) {
      return false;
    }
    if (availabilityFilter === 'out-of-stock' && product.stock > 0) return false;
    if (!matchesCompatibilityFilter(product, compatibleMcus)) return false;

    if (photoSearchState.active) {
      const directHit = photoSearchState.matchedProductIds.includes(product.id);
      const keywordHit = photoSearchState.searchKeywords.some((kw) =>
        matchesSmartHardwareSearch(product, kw)
      );
      if (!directHit && !keywordHit) return false;
    }

    if (!rawQuery.trim()) return true;

    return matchesSmartHardwareSearch(product, rawQuery);
  };

  const liveSearchResults = useMemo(() => {
    const parsedMin = minPrice.trim() !== '' && !Number.isNaN(Number(minPrice)) ? Number(minPrice) : null;
    const parsedMax = maxPrice.trim() !== '' && !Number.isNaN(Number(maxPrice)) ? Number(maxPrice) : null;
    const list = products.filter((p) => matchesSearchAndFilters(p, searchQuery, parsedMin, parsedMax));
    if (photoSearchState.active && photoSearchState.matchedProductIds.length > 0) {
      const rank = new Map(photoSearchState.matchedProductIds.map((id, idx) => [id, idx]));
      return [...list].sort((a, b) => {
        const ra = rank.has(a.id) ? (rank.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(b.id) ? (rank.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    }
    return list;
  }, [products, categoryLabels, searchQuery, minPrice, maxPrice, availabilityFilter, compatibleMcus, photoSearchState]);

  const filteredCatalog = useMemo(() => {
    const parsedMin = minPrice.trim() !== '' && !Number.isNaN(Number(minPrice)) ? Number(minPrice) : null;
    const parsedMax = maxPrice.trim() !== '' && !Number.isNaN(Number(maxPrice)) ? Number(maxPrice) : null;

    const filtered = products.filter((product) => {
      const matchesCategory = activeCategory === 'all' || product.category === activeCategory;
      return matchesCategory && matchesSearchAndFilters(product, searchQuery, parsedMin, parsedMax);
    });

    const sorted = [...filtered];
    if (photoSearchState.active && photoSearchState.matchedProductIds.length > 0 && sortBy === 'featured') {
      const rank = new Map(photoSearchState.matchedProductIds.map((id, idx) => [id, idx]));
      sorted.sort((a, b) => {
        const ra = rank.has(a.id) ? (rank.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(b.id) ? (rank.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return (
          (typeof a.displayOrder === 'number' ? a.displayOrder : Number.MAX_SAFE_INTEGER) -
          (typeof b.displayOrder === 'number' ? b.displayOrder : Number.MAX_SAFE_INTEGER)
        );
      });
      return sorted;
    }

    if (sortBy === 'popular') {
      sorted.sort((a, b) => b.reviews - a.reviews || b.rating - a.rating);
    } else if (sortBy === 'price-asc') {
      sorted.sort((a, b) => a.price - b.price);
    } else if (sortBy === 'price-desc') {
      sorted.sort((a, b) => b.price - a.price);
    } else if (sortBy === 'newest') {
      sorted.sort(
        (a, b) => Number(Boolean(b.isJustArrived)) - Number(Boolean(a.isJustArrived))
      );
    } else {
      sorted.sort(
        (a, b) =>
          (typeof a.displayOrder === 'number' ? a.displayOrder : Number.MAX_SAFE_INTEGER) -
          (typeof b.displayOrder === 'number' ? b.displayOrder : Number.MAX_SAFE_INTEGER)
      );
    }
    return sorted;
  }, [
    products,
    categoryLabels,
    activeCategory,
    compatibleMcus,
    searchQuery,
    minPrice,
    maxPrice,
    availabilityFilter,
    sortBy,
    photoSearchState,
  ]);

  const justArrivedProducts = useMemo(
    () => products.filter((product) => product.isJustArrived),
    [products]
  );

  const wishlistedProducts = useMemo(
    () => products.filter((product) => wishlistIds.includes(product.id)),
    [products, wishlistIds]
  );

  const recentlyViewedProducts = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [products, recentlyViewedIds]
  );

  const comparedProducts = useMemo(
    () =>
      compareIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [products, compareIds]
  );

  const restockWatchedIds = useMemo(
    () => restockWatches.map((w) => w.productId),
    [restockWatches]
  );

  const defaultVariantCartQtyByProductId = useMemo(() => {
    const map: Record<string, number> = {};
    cartItems.forEach((item) => {
      const liveProd = products.find((p) => p.id === item.product.id) ?? item.product;
      const galleryOpts = getProductGalleryOptions(liveProd);
      const firstOptLabel =
        isImageSelectionActive(liveProd) && galleryOpts[0]
          ? getSelectionOptionDisplayLabel(galleryOpts[0], 0)
          : undefined;
      const defaultVariant = combineCartVariant(firstOptLabel, liveProd.variants?.[0]);
      if (item.variant === defaultVariant || item.variant === liveProd.variants?.[0]) {
        map[item.product.id] = (map[item.product.id] ?? 0) + item.quantity;
      }
    });
    return map;
  }, [cartItems, products]);

  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  const liveCartSummary = useMemo<LiveCartSummaryPayload>(() => {
    const subtotal = cartItems.reduce(
      (sum, item) => sum + item.product.price * item.quantity,
      0
    );
    return {
      itemCount: totalCartCount,
      subtotal,
      items: cartItems.slice(0, 12).map((item) => ({
        id: item.product.id,
        name: item.product.name,
        quantity: item.quantity,
        price: item.product.price,
      })),
      userSignedIn: Boolean(authUser),
      userName: authUser?.displayName || undefined,
      userPhone: authUser?.phoneNumber || undefined,
    };
  }, [cartItems, totalCartCount, authUser]);

  const livePublicStoreInfo = useMemo<LivePublicStoreInfoPayload>(() => {
    return {
      dispatchNote: siteSettings.heroDispatchText,
      categories: categories
        .filter((c) => c.active !== false)
        .map((c) => ({ id: c.id, name: c.name })),
      guides: BLOG_POSTS.map((g) => ({ title: g.title, category: g.category })),
      appliedCoupon,
    };
  }, [siteSettings.heroDispatchText, categories, appliedCoupon]);

  const liveScreenContext = useMemo<LiveScreenState>(() => {
    const isAdminRoute =
      typeof window !== 'undefined' &&
      (window.location.hash === '#admin' ||
        new URLSearchParams(window.location.search).get('admin') === '1' ||
        window.location.pathname === '/admin' ||
        window.location.pathname.startsWith('/admin/'));

    if (adminOpen || isAdminRoute) {
      return {
        restricted: true,
        activePage: 'shop',
        activeCategory: 'all',
        searchQuery: '',
        sortBy: 'featured',
        availabilityFilter: 'all',
        discoveryTab: 'all',
        scrollY: 0,
        openModal: 'admin',
        cartCount: 0,
      };
    }

    const openModal: LiveScreenState['openModal'] = authModalOpen
      ? 'auth'
      : cartOpen
      ? startInCheckout
        ? 'checkout'
        : 'cart'
      : selectedProduct
      ? 'product'
      : wishlistOpen
      ? 'wishlist'
      : compareModalOpen
      ? 'compare'
      : activeGuide
      ? 'guide'
      : sidebarOpen
      ? 'sidebar'
      : 'none';

    return {
      restricted: false,
      activePage,
      activeCategory,
      searchQuery,
      sortBy,
      availabilityFilter,
      discoveryTab,
      scrollY: scrollYPos,
      openModal,
      selectedProduct: selectedProduct
        ? {
            id: selectedProduct.id,
            name: selectedProduct.name,
            price: selectedProduct.price,
            stock: selectedProduct.stock,
            variants: selectedProduct.variants,
          }
        : undefined,
      activeGuideTitle: activeGuide?.title,
      appliedCoupon,
      cartCount: totalCartCount,
    };
  }, [
    adminOpen,
    authModalOpen,
    cartOpen,
    startInCheckout,
    selectedProduct,
    wishlistOpen,
    compareModalOpen,
    activeGuide,
    sidebarOpen,
    activePage,
    activeCategory,
    searchQuery,
    sortBy,
    availabilityFilter,
    discoveryTab,
    scrollYPos,
    appliedCoupon,
    totalCartCount,
  ]);

  // Dynamic Google SEO Metadata, Canonical Links & Schema.org JSON-LD Synchronization
  useEffect(() => {
    const pathname =
      typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') || '/' : '/';
    const isPrivatePath = ['/admin', '/login', '/cart', '/checkout', '/account'].some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
    const hasPrivateQueryOrHash =
      typeof window !== 'undefined' &&
      (window.location.hash === '#admin' ||
        new URLSearchParams(window.location.search).get('admin') === '1');
    const isPrivateView =
      adminOpen || authModalOpen || cartOpen || wishlistOpen || isPrivatePath || hasPrivateQueryOrHash;

    if (isPrivateView) {
      applyDocumentSeo({
        ...HOME_SEO,
        title: adminOpen
          ? 'Admin Console | Robotera BD'
          : cartOpen
          ? 'Shopping Cart & Checkout | Robotera BD'
          : authModalOpen
          ? 'Account Sign In | Robotera BD'
          : HOME_SEO.title,
        canonicalPath: '/',
        noIndex: true,
        jsonLd: null,
      });
      return;
    }

    if (selectedProduct) {
      applyDocumentSeo(
        buildProductSeo(
          selectedProduct,
          categoryLabels[selectedProduct.category] || selectedProduct.categoryLabel
        )
      );
      return;
    }

    if (activeGuide) {
      applyDocumentSeo(buildGuideSeo(activeGuide, siteSettings.blogImages?.[activeGuide.id]));
      return;
    }

    if (activePage === 'track') {
      applyDocumentSeo(buildSectionSeo('/track-order'));
      return;
    }

    if (activePage === 'offers') {
      applyDocumentSeo(buildSectionSeo('/offers'));
      return;
    }

    if (activeCategory !== 'all') {
      const catName = categoryLabels[activeCategory] || activeCategory;
      const count = products.filter((p) => p.category === activeCategory).length;
      applyDocumentSeo(buildCategorySeo(activeCategory, catName, count));
      return;
    }

    if (['/shop', '/just-arrived', '/guides'].includes(activeSectionPath)) {
      applyDocumentSeo(buildSectionSeo(activeSectionPath, searchQuery));
      return;
    }

    applyDocumentSeo({
      ...HOME_SEO,
      noIndex: Boolean(searchQuery.trim()),
      jsonLd: null,
    });
  }, [
    adminOpen,
    authModalOpen,
    cartOpen,
    wishlistOpen,
    selectedProduct,
    activeGuide,
    activePage,
    activeCategory,
    activeSectionPath,
    searchQuery,
    categoryLabels,
    products,
    siteSettings.blogImages,
  ]);

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F4F6FA] text-[#071A3D] pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0"
    >
      <Suspense fallback={null}>
        <ArchitecturalSideRails />
      </Suspense>

      <Header
        activePage={activePage}
        language={language}
        categories={categories}
        activeCategory={activeCategory}
        categoryCounts={categoryCounts}
        cartCount={totalCartCount}
        cartPulseKey={cartPulseTick}
        wishlistCount={wishlistedProducts.length}
        isSignedIn={Boolean(authUser)}
        rewardBalance={rewardBalance}
        searchQuery={searchQuery}
        minPrice={minPrice}
        maxPrice={maxPrice}
        availabilityFilter={availabilityFilter}
        compatibleMcus={compatibleMcus}
        liveResults={liveSearchResults}
        categoryLabels={categoryLabels}
        newsTickerEnabled={siteSettings.newsTickerEnabled ?? true}
        newsTickerItems={siteSettings.newsTickerItems}
        photoSearchState={{
          ...photoSearchState,
          matchedCount: liveSearchResults.length,
        }}
        onPhotoSearchFile={handlePhotoSearchFile}
        onClearPhotoSearch={handleClearPhotoSearch}
        onSearchChange={setSearchQuery}
        onMinPriceChange={setMinPrice}
        onMaxPriceChange={setMaxPrice}
        onAvailabilityChange={setAvailabilityFilter}
        onToggleCompatibleMcu={handleToggleCompatibleMcu}
        onClearFilters={handleClearFilters}
        onSelectCategory={handleSelectCategory}
        onSelectProduct={openProductDetail}
        onOpenSidebar={() => setSidebarOpen(true)}
        onOpenCart={() => {
          setStartInCheckout(false);
          setCartOpen(true);
        }}
        onOpenWishlist={() => setWishlistOpen(true)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onNavigateSection={scrollToSection}
        onGoHome={() => scrollToSection()}
        onOpenTracking={() => openTrackingPage()}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      />

      <main className="flex-1">
        {activePage === 'track' ? (
          <div data-scroll-section className="scroll-reveal-section">
            <Suspense
              fallback={
                <div className="min-h-[60vh] flex items-center justify-center text-xs font-mono uppercase tracking-[0.16em] text-[#64748B]">
                  Loading Order Tracker...
                </div>
              }
            >
              <OrderTrackingSection
                recentOrderIds={recentOrderIds}
                userOrders={userOrders}
                products={products}
                isSignedIn={Boolean(authUser)}
                autoTrackOrderId={autoTrackOrderId}
                onBackToStore={() => scrollToSection()}
              />
            </Suspense>
          </div>
        ) : activePage === 'offers' ? (
          <div data-scroll-section className="scroll-reveal-section is-revealed">
            <Suspense
              fallback={
                <div className="min-h-[60vh] flex items-center justify-center text-xs font-mono uppercase tracking-[0.16em] text-[#64748B]">
                  Loading Offers &amp; Spin Wheel...
                </div>
              }
            >
              <OffersSpinPage
                user={authUser}
                isAdmin={isStoreAdmin}
                promoCodes={promoCodes}
                spinState={spinState}
                spinVouchers={spinVouchers}
                appliedCoupon={appliedCoupon}
                voiceSpinSeq={voiceSpinSeq}
                onBack={() => scrollToSection()}
                onOpenAuth={() => setAuthModalOpen(true)}
                onApplyCouponAndOpenCart={(code) => {
                  if (!authUser) {
                    setAuthModalOpen(true);
                    return;
                  }
                  setAppliedCoupon(code);
                  setStartInCheckout(false);
                  setCartOpen(true);
                }}
              />
            </Suspense>
          </div>
        ) : activeCategory !== 'all' ? (
          <div data-scroll-section className="scroll-reveal-section is-revealed">
            <Suspense
              fallback={
                <div className="min-h-[60vh] flex items-center justify-center text-xs font-mono uppercase tracking-[0.16em] text-[#64748B]">
                  Loading Category...
                </div>
              }
            >
              <CategoryPageView
                category={
                  categories.find((c) => c.id === activeCategory) ?? {
                    id: activeCategory,
                    name: categoryLabels[activeCategory] || activeCategory,
                    countLabel: `${filteredCatalog.length} Items`,
                    artwork: 'none',
                  }
                }
                products={filteredCatalog}
                language={language}
                searchQuery={searchQuery}
                wishlistIds={wishlistIds}
                compareIds={compareIds}
                cartQtyByProductId={defaultVariantCartQtyByProductId}
                restockWatchedIds={restockWatchedIds}
                onBack={() => handleSelectCategory('all')}
                onClearSearch={() => setSearchQuery('')}
                onToggleWishlist={handleToggleWishlist}
                onToggleCompare={handleToggleCompare}
                onAddToCart={handleAddToCart}
                onBuyNow={handleBuyNow}
                onOpenDetail={openProductDetail}
                onRequestRestockAlert={openProductDetail}
              />
            </Suspense>
          </div>
        ) : (
          <>
            {(() => {
              const isActiveSearchMode = Boolean(searchQuery.trim() || photoSearchState.active);
              return (
                <>
                  {!isActiveSearchMode &&
                    !gpsBarDismissed &&
                    gpsSnapshot.checked &&
                    !gpsSnapshot.blockedByPolicy &&
                    !gpsSnapshot.isEmbeddedIframe &&
                    gpsSnapshot.state !== 'granted' &&
                    gpsSnapshot.state !== 'unsupported' && (
                      <div className="bg-[#0B162C] text-[#E6EEFF] border-b border-[#1E3A6E]/60">
                        <div className="w-full max-w-[1440px] mx-auto px-3.5 sm:px-8 lg:px-12 py-2 sm:py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] sm:text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <MapPin className="w-3.5 h-3.5 text-[#00C8FF] shrink-0" />
                            <span className="leading-snug">
                              {gpsSnapshot.blockedByPolicy ||
                              (gpsSnapshot.state === 'denied' && gpsSnapshot.isEmbeddedIframe)
                                ? 'Preview frame blocks GPS — open the direct storefront tab to grant browser location.'
                                : gpsSnapshot.state === 'denied'
                                ? 'Browser GPS is blocked — click the lock/site settings icon in your URL bar, set Location to Allow, then retry.'
                                : 'Allow browser GPS for exact Dhaka delivery area & courier dispatch tracking.'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {gpsSnapshot.blockedByPolicy ||
                            (gpsSnapshot.state === 'denied' && gpsSnapshot.isEmbeddedIframe) ? (
                              <a
                                href={typeof window !== 'undefined' ? window.location.href : '/'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="h-7 px-3 rounded-lg bg-[#1677FF] hover:bg-[#2684FF] text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                              >
                                <span>Open Direct Tab</span>
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={handleGrantBrowserGpsClick}
                                disabled={requestingGps}
                                className="h-7 px-3 rounded-lg bg-[#1677FF] hover:bg-[#2684FF] disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                              >
                                <span>
                                  {requestingGps
                                    ? 'Requesting...'
                                    : gpsSnapshot.state === 'denied'
                                    ? 'Retry GPS'
                                    : 'Grant Browser GPS'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setGpsBarDismissed(true)}
                              aria-label="Dismiss location prompt"
                              className="p-1 text-slate-400 hover:text-white rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                  {!isActiveSearchMode && (
                    <>
                      <div data-scroll-section className="scroll-reveal-section is-revealed">
                        <ScrollingBannerSection
                          banners={banners}
                          promoCodes={promoCodes}
                          products={products}
                          onSelectCategory={handleSelectCategory}
                          onSelectProduct={openProductDetail}
                          onOpenOffer={openOffersPage}
                        />
                      </div>

                      <div data-scroll-section className="scroll-reveal-section is-revealed hidden md:block">
                        <CategoryCarousel
                          categories={categories}
                          activeCategory={activeCategory}
                          onSelectCategory={handleSelectCategory}
                        />
                      </div>

                      <div data-scroll-section className="scroll-reveal-section md:hidden">
                        <MakerDealsStrip
                          sectionId="maker-deals-mobile"
                          products={products}
                          language={language}
                          wishlistIds={wishlistIds}
                          onToggleWishlist={handleToggleWishlist}
                          onSelectProduct={openProductDetail}
                          onAddToCart={handleStripAddToCart}
                        />
                      </div>
                    </>
                  )}

            <div data-scroll-section className="scroll-reveal-section">
              <BestSellingSection
                products={filteredCatalog}
                allProducts={products}
                language={language}
                categories={categories}
                activeCategory={activeCategory}
                compatibleMcus={compatibleMcus}
                searchQuery={searchQuery}
                minPrice={minPrice}
                maxPrice={maxPrice}
                availabilityFilter={availabilityFilter}
                sortBy={sortBy}
                wishlistIds={wishlistIds}
                compareIds={compareIds}
                cartQtyByProductId={defaultVariantCartQtyByProductId}
                restockWatchedIds={restockWatchedIds}
                photoSearchState={photoSearchState}
                onClearPhotoSearch={handleClearPhotoSearch}
                onSelectCategory={(catId) => handleSelectCategory(catId, catId !== 'all')}
                onToggleCompatibleMcu={handleToggleCompatibleMcu}
                onClearCompatibleMcus={() => setCompatibleMcus([])}
                onSearchChange={setSearchQuery}
                onMinPriceChange={setMinPrice}
                onMaxPriceChange={setMaxPrice}
                onAvailabilityChange={setAvailabilityFilter}
                onSortChange={setSortBy}
                discoveryTab={discoveryTab}
                onDiscoveryTabChange={setDiscoveryTab}
                onClearFilters={handleClearFilters}
                onToggleWishlist={handleToggleWishlist}
                onToggleCompare={handleToggleCompare}
                onAddToCart={handleAddToCart}
                onBuyNow={handleBuyNow}
                onOpenDetail={openProductDetail}
                onRequestRestockAlert={openProductDetail}
              />
            </div>

            {!isActiveSearchMode && (
              <>
                <div data-scroll-section className="scroll-reveal-section">
                  <SectionDivider
                    indexCode="04"
                    label="Curated Spotlights"
                    fromBg="#FFFFFF"
                    toBg="#E6ECF4"
                    accent="amber"
                  />
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <FeaturedCarousel
                    products={justArrivedProducts}
                    allProducts={products}
                    language={language}
                    categoryLabels={categoryLabels}
                    wishlistIds={wishlistIds}
                    compareIds={compareIds}
                    cartQtyByProductId={defaultVariantCartQtyByProductId}
                    restockWatchedIds={restockWatchedIds}
                    onToggleWishlist={handleToggleWishlist}
                    onToggleCompare={handleToggleCompare}
                    onAddToCart={handleAddToCart}
                    onBuyNow={handleBuyNow}
                    onOpenDetail={openProductDetail}
                    onRequestRestockAlert={openProductDetail}
                  />
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <BrandPartnersStrip onSelectBrand={handleQuickSearch} />
                </div>

                <div data-scroll-section className="scroll-reveal-section hidden md:block">
                  <MakerDealsStrip
                    products={products}
                    language={language}
                    wishlistIds={wishlistIds}
                    onToggleWishlist={handleToggleWishlist}
                    onSelectProduct={openProductDetail}
                    onAddToCart={handleStripAddToCart}
                  />
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <SectionDivider
                    indexCode="05"
                    label="First-Order Benefit"
                    fromBg="#F5F8FC"
                    toBg="#FFFFFF"
                    accent="emerald"
                  />
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <Suspense fallback={<div className="min-h-[240px]" />}>
                    <DiscountBanner
                      bannerImageUrl={siteSettings.discountBannerImageUrl}
                      mobileBannerImageUrl={siteSettings.discountBannerMobileImageUrl}
                      promoCodes={promoCodes}
                      appliedCoupon={appliedCoupon}
                      user={authUser}
                      hasPlacedOrderBefore={hasPlacedOrderBefore}
                      onOpenAuth={() => setAuthModalOpen(true)}
                      onApplyCoupon={(code) => setAppliedCoupon(code)}
                      onOpenCart={() => {
                        setStartInCheckout(false);
                        setCartOpen(true);
                      }}
                      onBrowseCatalog={() => scrollToSection('best-selling')}
                    />
                  </Suspense>
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <RecentlyViewedStrip
                    products={recentlyViewedProducts}
                    language={language}
                    wishlistIds={wishlistIds}
                    onToggleWishlist={handleToggleWishlist}
                    onSelectProduct={openProductDetail}
                    onAddToCart={handleStripAddToCart}
                  />
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <SectionDivider
                    indexCode="06"
                    label="Knowledge Center"
                    fromBg="#FFFFFF"
                    toBg="#F4F6FA"
                    accent="indigo"
                  />
                </div>

                <div data-scroll-section className="scroll-reveal-section">
                  <Suspense fallback={<div className="min-h-[280px]" />}>
                    <BlogSection
                      blogImages={siteSettings.blogImages}
                      initialGuideId={deepLinkGuideId}
                      onActiveGuideChange={setActiveGuide}
                      onGuideClosed={() => {
                        setDeepLinkGuideId(null);
                        setActiveGuide(null);
                        if (window.location.pathname.startsWith('/guides/')) {
                          syncPublicUrl('/guides');
                        }
                      }}
                    />
                  </Suspense>
                </div>
              </>
            )}
                </>
              );
            })()}
          </>
        )}
      </main>

      <div data-scroll-section className="scroll-reveal-section">
        <Suspense fallback={<div className="min-h-[220px] bg-[#060E1F]" />}>
          <FooterSection
            categories={categories}
            language={language}
            onQuickSearch={handleQuickSearch}
            onSelectCategory={handleSelectCategory}
            onNavigateSection={scrollToSection}
            onOpenTracking={() => openTrackingPage()}
            onSecretAdminTrigger={() => setAdminOpen(true)}
          />
        </Suspense>
      </div>

      {/* Interactive Drawers & Modals (Code-Split Lazy Chunks) */}
      <Suspense
        fallback={
          hasAnyOverlayOpen ? (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-50 bg-[#071A3B]/35 backdrop-blur-[1px] flex items-center justify-center"
            >
              <div className="w-9 h-9 rounded-full border-2 border-[#00CFFF] border-t-transparent animate-spin" />
            </div>
          ) : null
        }
      >
        {commandPaletteOpen && (
          <CommandPalette
            isOpen={commandPaletteOpen}
            products={products}
            categories={categories}
            cartCount={totalCartCount}
            wishlistCount={wishlistedProducts.length}
            onClose={() => setCommandPaletteOpen(false)}
            onSelectProduct={openProductDetail}
            onAddToCart={(prod, q) => handleAddToCart(prod, q)}
            onSelectCategory={(catId) => handleSelectCategory(catId)}
            onSelectMcuCompatibility={(mcuId) => {
              setCompatibleMcus([mcuId]);
              scrollToSection('best-selling');
            }}
            onOpenCart={() => {
              setStartInCheckout(false);
              setCartOpen(true);
            }}
            onOpenWishlist={() => setWishlistOpen(true)}
            onOpenTracking={() => openTrackingPage()}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {sidebarEverOpened && (
          <SidebarMenu
            isOpen={sidebarOpen}
            language={language}
            categories={categories}
            activeCategory={activeCategory}
            isSignedIn={Boolean(authUser)}
            rewardBalance={rewardBalance}
            userEmail={authUser?.email}
            userPhone={authUser?.phoneNumber}
            onClose={() => setSidebarOpen(false)}
            onSelectCategory={handleSelectCategory}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenAdmin={() => setAdminOpen(true)}
            onOpenTracking={() => openTrackingPage()}
          />
        )}

        {(() => {
          const activeSelectedProduct = selectedProduct
            ? products.find((p) => p.id === selectedProduct.id) ?? selectedProduct
            : null;
          if (!activeSelectedProduct) return null;
          return (
            <ProductModal
              product={activeSelectedProduct}
              allProducts={products}
              cartItems={cartItems}
              user={authUser}
              userOrders={userOrders}
              language={language}
              categoryDisplayName={
                categoryLabels[activeSelectedProduct.category] ||
                activeSelectedProduct.categoryLabel
              }
              categoryLabels={categoryLabels}
              wishlistIds={wishlistIds}
              restockWatchedIds={restockWatchedIds}
              isWishlisted={wishlistIds.includes(activeSelectedProduct.id)}
              defaultEmail={authUser?.email}
              watchedAlert={
                priceWatches.find((w) => w.productId === activeSelectedProduct.id) ?? null
              }
              watchedRestock={
                restockWatches.find((w) => w.productId === activeSelectedProduct.id) ?? null
              }
              browserNotifCapability={browserNotifCapability}
              browserRestockEnabled={browserRestockEnabled}
              zIndexClass={compareModalOpen ? 'z-[60]' : 'z-50'}
              voiceCommand={voiceProductCmd}
              onClose={closeProductDetail}
              onToggleWishlist={handleToggleWishlist}
              onAddToCart={handleAddToCart}
              onBuyNow={handleBuyNow}
              onSelectProduct={openProductDetail}
              onSubscribePriceDrop={handleSubscribePriceDrop}
              onSubscribeRestock={handleSubscribeRestock}
              onEnableBrowserRestock={handleEnableBrowserRestockAlerts}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          );
        })()}

        {cartEverOpened && (
          <CartDrawer
            isOpen={cartOpen}
            items={cartItems}
            language={language}
            cartPulseKey={cartPulseTick}
            recommendedProducts={products}
            promoCodes={promoCodes}
            spinVouchers={spinVouchers}
            userOrders={userOrders}
            availableGiftCards={giftCards}
            rewardBalance={rewardBalance}
            appliedCoupon={appliedCoupon}
            startInCheckout={startInCheckout}
            voiceCheckoutRequest={voiceCheckoutRequest}
            user={authUser}
            hasPlacedOrderBefore={hasPlacedOrderBefore}
            onOpenAuth={() => setAuthModalOpen(true)}
            onClose={() => {
              setCartOpen(false);
              setStartInCheckout(false);
            }}
            onUpdateQty={handleUpdateCartQty}
            onRemoveItem={handleRemoveCartItem}
            onQuickAdd={(prod) => {
              const res = handleAddToCart(prod, 1, undefined, true);
              if (res.addedQty > 0) {
                playAddToCartSound();
              } else {
                playErrorSound();
              }
            }}
            onSelectProduct={(prod) => {
              setCartOpen(false);
              setStartInCheckout(false);
              openProductDetail(prod);
            }}
            onApplyCoupon={setAppliedCoupon}
            onClearCart={() => {
              cartItemsRef.current = [];
              setCartItems([]);
            }}
            onOrderCreated={(orderId, orderedItems) => {
              setRecentOrderIds((prev) => [orderId, ...prev.filter((id) => id !== orderId)].slice(0, 5));
              try {
                localStorage.setItem(STORAGE_LAST_ORDER_KEY, orderId);
              } catch {
                // Ignore storage errors
              }
              if (Array.isArray(orderedItems) && orderedItems.length > 0) {
                const orderedByProdId = new Map<string, number>();
                for (const entry of orderedItems) {
                  orderedByProdId.set(
                    entry.productId,
                    (orderedByProdId.get(entry.productId) ?? 0) + entry.quantity
                  );
                }
                setProducts((prev) =>
                  prev.map((prod) => {
                    const deducted = orderedByProdId.get(prod.id);
                    if (!deducted) return prod;
                    return { ...prod, stock: Math.max(0, prod.stock - deducted) };
                  })
                );
              }
            }}
            onGiftCardIssued={(newCard, redeemedCode, orderId) => {
              if (!authUser?.uid) return;
              if (newCard) {
                saveGiftCard(newCard, authUser.uid);
              }
              const resolvedOrderId = orderId || newCard?.orderId;
              if (redeemedCode && resolvedOrderId) {
                markGiftCardRedeemed(redeemedCode, resolvedOrderId, authUser.uid);
              }
              setGiftCards((prev) => {
                let next = prev.map((c) =>
                  redeemedCode &&
                  resolvedOrderId &&
                  c.code.toUpperCase() === redeemedCode.toUpperCase()
                    ? { ...c, redeemed: true, redeemedOrderId: resolvedOrderId }
                    : c
                );
                if (newCard && !next.some((c) => c.code === newCard.code)) {
                  next = [newCard, ...next];
                }
                return next;
              });
            }}
            onTrackOrder={(orderId) => {
              openTrackingPage(orderId);
            }}
          />
        )}

        {wishlistEverOpened && (
          <WishlistDrawer
            isOpen={wishlistOpen}
            products={wishlistedProducts}
            restockWatches={restockWatches}
            justRestockedIds={justRestockedIds}
            defaultEmail={authUser?.email}
            browserNotifCapability={browserNotifCapability}
            browserRestockEnabled={browserRestockEnabled}
            onEnableBrowserRestock={handleEnableBrowserRestockAlerts}
            onToggleBrowserRestock={handleToggleBrowserRestockAlerts}
            onSendTestBrowserRestock={handleSendTestBrowserRestockNotification}
            onClose={() => setWishlistOpen(false)}
            onRemove={handleToggleWishlist}
            onMoveToCart={(product) => {
              const res = handleAddToCart(product, 1, undefined, true);
              if (res.addedQty > 0) {
                playAddToCartSound();
              } else {
                playTapSound();
              }
              setWishlistOpen(false);
              setStartInCheckout(false);
              setCartOpen(true);
            }}
            onOpenDetail={(product) => {
              setWishlistOpen(false);
              openProductDetail(product);
            }}
            onSubscribeRestock={handleSubscribeRestock}
          />
        )}

        {authModalOpen && (
          <AuthModal
            isOpen={authModalOpen}
            user={authUser}
            giftCards={giftCards}
            products={products}
            rewardBalance={rewardBalance}
            onClose={() => setAuthModalOpen(false)}
            onOpenAdmin={() => setAdminOpen(true)}
            onTrackOrder={(orderId) => {
              openTrackingPage(orderId);
            }}
          />
        )}

        {adminOpen && (
          <AdminPanel
            isOpen={adminOpen}
            user={authUser}
            products={products}
            categories={categories}
            banners={banners}
            promoCodes={promoCodes}
            siteSettings={siteSettings}
            onViewStorefront={(sectionId?: string) => {
              setAdminOpen(false);
              if (window.location.hash === '#admin') {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
              }
              if (sectionId === 'top') {
                if (activePage !== 'shop') setActivePage('shop');
                window.setTimeout(() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }, 40);
              } else {
                scrollToSection(sectionId);
              }
            }}
            onClose={() => {
              setAdminOpen(false);
              if (window.location.hash === '#admin') {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
              }
            }}
          />
        )}

        {(comparedProducts.length > 0 || compareLimitNotice) && (
          <CompareDock
            products={comparedProducts}
            isVisible={
              activePage === 'shop' &&
              !compareModalOpen &&
              !cartOpen &&
              !wishlistOpen &&
              !adminOpen &&
              !authModalOpen &&
              !sidebarOpen &&
              !selectedProduct
            }
            limitNotice={compareLimitNotice}
            onRemoveProduct={handleToggleCompare}
            onClearAll={handleClearCompare}
            onOpenModal={() => setCompareModalOpen(true)}
          />
        )}

        {compareModalOpen && (
          <CompareModal
            isOpen={compareModalOpen}
            products={comparedProducts}
            categoryLabels={categoryLabels}
            cartQtyByProductId={defaultVariantCartQtyByProductId}
            onClose={() => setCompareModalOpen(false)}
            onRemoveProduct={handleToggleCompare}
            onClearAll={handleClearCompare}
            onAddToCart={handleAddToCart}
            onQuickViewProduct={openProductDetail}
            onBrowseCatalog={() => scrollToSection('best-selling')}
          />
        )}
      </Suspense>

      {/* Unified Bottom-Left Notification Toast Stack (No Overlapping Alerts) */}
      {(restockNotice || priceDropNotice || browserAlertOfferProduct || toastProduct) && !cartOpen && (
        <div
          aria-live="polite"
          className="fixed bottom-[calc(4.4rem+env(safe-area-inset-bottom))] md:bottom-6 left-3 right-[4.5rem] sm:right-auto sm:left-6 z-40 sm:w-[390px] flex flex-col gap-2 pointer-events-none"
        >
          {browserAlertOfferProduct && (
            <div
              role="status"
              className="pointer-events-auto animate-toast-slide bg-[#071A3D] text-white rounded-xl shadow-2xl border border-[#00CFFF]/45 p-3.5 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative shrink-0">
                  <span aria-hidden="true" className="animate-bell-sonar absolute inset-0 rounded-full border border-[#00CFFF]/60" />
                  <BellRing className="animate-bell-ring w-5 h-5 text-[#00CFFF]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">
                    Saved Out-of-Stock Item
                  </p>
                  <p className="text-[11px] text-blue-200 truncate">
                    Get a desktop/mobile browser alert when {browserAlertOfferProduct.name} restocks?
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void handleEnableBrowserRestockAlerts();
                  }}
                  className="cta-sheen motion-press px-2.5 py-1.5 rounded-lg bg-[#00CFFF] hover:bg-cyan-300 text-slate-950 text-[11px] font-bold whitespace-nowrap"
                >
                  Enable Alerts
                </button>
                <button
                  type="button"
                  onClick={() => setBrowserAlertOfferProduct(null)}
                  aria-label="Dismiss browser notification prompt"
                  className="p-1 text-blue-200 hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {restockNotice && (
            <div
              role="status"
              className="pointer-events-auto animate-toast-slide bg-gradient-to-r from-[#062E2B] via-[#063A3B] to-[#072B47] text-white rounded-xl shadow-2xl border border-cyan-400/45 p-3.5 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="animate-bell-ring w-5 h-5 text-cyan-300 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">
                    Back in Stock: {restockNotice.product.name}
                  </p>
                  <p className="text-[11px] text-cyan-200 truncate">
                    {restockNotice.product.stock} units available · ৳
                    {restockNotice.product.price.toLocaleString('en-IN')}
                    {restockNotice.viaEmail ? ` · Alerted ${restockNotice.viaEmail}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    handleAddToCart(restockNotice.product, 1, undefined, true);
                    setRestockNotice(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[11px] font-bold whitespace-nowrap"
                >
                  Add to Cart
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    openProductDetail(restockNotice.product);
                    setRestockNotice(null);
                  }}
                  className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold whitespace-nowrap"
                >
                  View
                </button>
                <button
                  type="button"
                  onClick={() => setRestockNotice(null)}
                  aria-label="Dismiss restock alert"
                  className="p-1 text-cyan-200 hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {priceDropNotice && (
            <div
              role="status"
              className="pointer-events-auto animate-toast-slide bg-emerald-950 text-white rounded-xl shadow-2xl border border-emerald-500/40 p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">
                    Price Drop: {priceDropNotice.product.name}
                  </p>
                  <p className="text-[11px] text-emerald-200 tabular-nums">
                    Now ৳{priceDropNotice.product.price.toLocaleString('en-IN')} (was ৳
                    {priceDropNotice.oldPrice.toLocaleString('en-IN')})
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    openProductDetail(priceDropNotice.product);
                    setPriceDropNotice(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap"
                >
                  View
                </button>
                <button
                  type="button"
                  onClick={() => setPriceDropNotice(null)}
                  aria-label="Dismiss price drop alert"
                  className="p-1 text-emerald-300 hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {toastProduct && (
            <div
              key={`${toastProduct.name}-${toastProduct.qty}-${toastProduct.status}`}
              role="status"
              className="pointer-events-auto animate-toast-slide bg-[#071A3B] text-white rounded-xl shadow-2xl border border-white/15 p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {toastProduct.status === 'added' || toastProduct.status === 'info' ? (
                  <CheckCircle2 className="animate-icon-pop w-5 h-5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="animate-spring-pop w-5 h-5 text-amber-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{toastProduct.name}</p>
                  <p className="text-[11px] text-slate-300">
                    {toastProduct.status === 'info'
                      ? 'Robotera BD Storefront'
                      : toastProduct.status === 'max-stock'
                      ? `Max available stock (${toastProduct.stockLimit ?? 0}) already in cart`
                      : toastProduct.status === 'capped'
                      ? `Added ${toastProduct.qty} ${toastProduct.qty === 1 ? 'unit' : 'units'} (max stock reached)`
                      : `Added ${toastProduct.qty} ${toastProduct.qty === 1 ? 'unit' : 'units'} to cart`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setToastProduct(null);
                    setStartInCheckout(false);
                    setCartOpen(true);
                  }}
                  className="motion-press cta-sheen px-2.5 py-1.5 rounded-lg bg-[#0866F5] hover:bg-[#0866F5]/90 border border-[#1685FF]/40 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <AnimatedCartIcon className="w-3.5 h-3.5" hasItems />
                  <span>View Cart</span>
                </button>
                <button
                  type="button"
                  onClick={() => setToastProduct(null)}
                  aria-label="Dismiss cart notification"
                  className="p-1 text-slate-400 hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Offline Connectivity Status */}
      <OfflineIndicator />

      {/* Native-Style Mobile Bottom Navigation */}
      <MobileBottomNav
        activePage={activePage}
        isSignedIn={Boolean(authUser)}
        isWhatsAppOpen={floatingWidget === 'whatsapp'}
        onGoHome={() => {
          setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : prev));
          scrollToSection();
        }}
        onOpenDepartments={() => {
          setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : prev));
          setSidebarOpen(true);
        }}
        onTrackOrder={() => {
          setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : prev));
          openTrackingPage();
        }}
        onOpenWhatsApp={() =>
          setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : 'whatsapp'))
        }
        onOpenAuth={() => {
          setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : prev));
          setAuthModalOpen(true);
        }}
      />

      {/* Anime Bengali Gemini AI Parts Finder & Voice Store Controller */}
      <Suspense fallback={null}>
        <AnimeAiBot
        products={products}
        isOpen={floatingWidget === 'ai'}
        hasOverlayOpen={hasAnyOverlayOpen}
        activeProductId={selectedProduct?.id}
        cartSummary={liveCartSummary}
        storeInfo={livePublicStoreInfo}
        screenContext={liveScreenContext}
        onToggle={() => setFloatingWidget((prev) => (prev === 'ai' ? 'none' : 'ai'))}
        onClose={() => setFloatingWidget((prev) => (prev === 'ai' ? 'none' : prev))}
        onAddToCart={handleAddToCart}
        onSelectProduct={(product) => {
          setCartOpen(false);
          setWishlistOpen(false);
          openProductDetail(product);
        }}
        onWebAction={(cmd: VoiceWebAction) => {
          if (cmd.action === 'open_product') {
            const target = products.find((p) => p.id === cmd.productId);
            if (target) {
              playTapSound();
              setCartOpen(false);
              setWishlistOpen(false);
              setCompareModalOpen(false);
              openProductDetail(target);
            }
          } else if (cmd.action === 'add_to_cart') {
            const target = products.find((p) => p.id === cmd.productId);
            if (target) {
              handleAddToCart(target, cmd.quantity || 1, target.variants?.[0]);
            }
          } else if (cmd.action === 'remove_from_cart') {
            playTapSound();
            const nextCart = cartItemsRef.current.filter(
              (item) => item.product.id !== cmd.productId
            );
            cartItemsRef.current = nextCart;
            setCartItems(nextCart);
          } else if (cmd.action === 'update_cart_qty') {
            const nextCart = cartItemsRef.current.map((item) => {
              if (item.product.id !== cmd.productId) return item;
              if (item.product.stock <= 0) return item;
              const maxCap = Math.max(1, item.product.stock);
              return {
                ...item,
                quantity: Math.max(1, Math.min(maxCap, Math.round(cmd.quantity || 1))),
              };
            });
            playStepTickSound(true);
            cartItemsRef.current = nextCart;
            setCartItems(nextCart);
          } else if (cmd.action === 'clear_cart') {
            playTapSound();
            cartItemsRef.current = [];
            setCartItems([]);
          } else if (cmd.action === 'toggle_wishlist') {
            const target = products.find((p) => p.id === cmd.productId);
            if (target) {
              handleToggleWishlist(target.id);
            }
          } else if (cmd.action === 'open_cart') {
            playTapSound();
            closeProductDetail();
            setWishlistOpen(false);
            setStartInCheckout(false);
            setCartEverOpened(true);
            setCartOpen(true);
          } else if (cmd.action === 'open_checkout') {
            const cartBlocked = cartItemsRef.current.some((item) => item.product.stock <= 0);
            if (cartBlocked) {
              playErrorSound();
            } else {
              playTapSound();
            }
            closeProductDetail();
            setWishlistOpen(false);
            setStartInCheckout(!cartBlocked);
            setCartEverOpened(true);
            setCartOpen(true);
          } else if (cmd.action === 'prepare_order') {
            const cartBlocked = cartItemsRef.current.some((item) => item.product.stock <= 0);
            if (cartBlocked) {
              playErrorSound();
              closeProductDetail();
              setWishlistOpen(false);
              setCompareModalOpen(false);
              setStartInCheckout(false);
              setCartEverOpened(true);
              setCartOpen(true);
              return;
            }
            playTapSound();
            closeProductDetail();
            setWishlistOpen(false);
            setCompareModalOpen(false);
            voiceCheckoutSeqRef.current += 1;
            const validCourier =
              cmd.courierPartner === 'Steadfast' ||
              cmd.courierPartner === 'Pathao' ||
              cmd.courierPartner === 'RedX' ||
              cmd.courierPartner === 'Sundarban'
                ? (cmd.courierPartner as CourierPartner)
                : undefined;
            setVoiceCheckoutRequest({
              seq: voiceCheckoutSeqRef.current,
              customerName: cmd.customerName,
              phone: cmd.phone,
              district: cmd.district,
              address: cmd.address,
              courierPartner: validCourier,
              paymentMethod: cmd.paymentMethod,
              couponCode: cmd.couponCode,
              orderNotes: cmd.orderNotes,
              confirmOrder: Boolean(cmd.confirmOrder),
            });
            setStartInCheckout(true);
            setCartEverOpened(true);
            setCartOpen(true);
          } else if (cmd.action === 'close_modal') {
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            setAuthModalOpen(false);
            setSidebarOpen(false);
          } else if (cmd.action === 'open_wishlist') {
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setCompareModalOpen(false);
            setWishlistOpen(true);
          } else if (cmd.action === 'open_offers') {
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            openOffersPage();
          } else if (cmd.action === 'spin_wheel') {
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            setAuthModalOpen(false);
            setSidebarOpen(false);
            const alreadyOffers = activePage === 'offers';
            if (!alreadyOffers) {
              openOffersPage();
            }
            window.setTimeout(
              () => setVoiceSpinSeq((prev) => prev + 1),
              alreadyOffers ? 0 : 120
            );
          } else if (cmd.action === 'open_tracking') {
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            openTrackingPage(cmd.orderId);
          } else if (cmd.action === 'open_compare') {
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(true);
          } else if (cmd.action === 'open_auth') {
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            setAuthModalOpen(true);
          } else if (cmd.action === 'open_whatsapp') {
            playTapSound();
            setFloatingWidget('whatsapp');
          } else if (cmd.action === 'apply_coupon') {
            playTapSound();
            if (cmd.couponCode?.trim()) {
              setAppliedCoupon(cmd.couponCode.trim().toUpperCase());
              setStartInCheckout(false);
              setCartEverOpened(true);
              setCartOpen(true);
            }
          } else if (cmd.action === 'scroll_page') {
            playTapSound();
            const dir = (cmd.direction || 'down').toLowerCase();
            const target = (cmd.target || '').toLowerCase();
            if (target.includes('admin')) return;

            if (dir === 'top' || target === 'top' || target === 'home') {
              if (activePage !== 'shop') {
                scrollToSection();
              } else {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            } else if (dir === 'bottom' || target === 'bottom' || target === 'footer') {
              window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
            } else if (dir === 'up') {
              const step =
                cmd.amount === 'small'
                  ? Math.round(window.innerHeight * 0.45)
                  : cmd.amount === 'large'
                  ? Math.round(window.innerHeight * 1.15)
                  : Math.round(window.innerHeight * 0.78);
              window.scrollBy({ top: -step, behavior: 'smooth' });
            } else if (dir === 'section' && target) {
              closeProductDetail();
              setCartOpen(false);
              setWishlistOpen(false);
              setCompareModalOpen(false);
              scrollToSection(target);
            } else {
              const step =
                cmd.amount === 'small'
                  ? Math.round(window.innerHeight * 0.45)
                  : cmd.amount === 'large'
                  ? Math.round(window.innerHeight * 1.15)
                  : Math.round(window.innerHeight * 0.78);
              window.scrollBy({ top: step, behavior: 'smooth' });
            }
          } else if (cmd.action === 'navigate_section') {
            const safeTarget = (cmd.target || '').trim().toLowerCase();
            if (safeTarget.includes('admin')) return;
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            if (safeTarget === 'bottom' || safeTarget === 'footer') {
              window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
            } else {
              scrollToSection(!safeTarget || safeTarget === 'home' || safeTarget === 'top' ? undefined : safeTarget);
            }
          } else if (cmd.action === 'filter_category') {
            if ((cmd.target || '').toLowerCase().includes('admin')) return;
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            handleSelectCategory(cmd.target || 'all');
          } else if (cmd.action === 'sort_catalog') {
            playTapSound();
            const raw = (cmd.target || '').trim().toLowerCase();
            const resolvedSort: SortOption =
              raw === 'price-asc' || raw.includes('low')
                ? 'price-asc'
                : raw === 'price-desc' || raw.includes('high')
                ? 'price-desc'
                : raw === 'popular'
                ? 'popular'
                : raw === 'newest' || raw.includes('new')
                ? 'newest'
                : 'featured';
            setSortBy(resolvedSort);
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            if (activePage !== 'shop' || activeCategory !== 'all') {
              scrollToSection('best-selling');
            } else {
              document.getElementById('best-selling')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          } else if (cmd.action === 'filter_availability') {
            playTapSound();
            const raw = (cmd.target || '').trim().toLowerCase();
            const resolvedAvail: AvailabilityFilter =
              raw === 'in-stock' || raw.includes('in')
                ? 'in-stock'
                : raw === 'low-stock' || raw.includes('low')
                ? 'low-stock'
                : raw === 'out-of-stock' || raw.includes('out')
                ? 'out-of-stock'
                : 'all';
            setAvailabilityFilter(resolvedAvail);
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            if (activePage !== 'shop' || activeCategory !== 'all') {
              scrollToSection('best-selling');
            } else {
              document.getElementById('best-selling')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          } else if (cmd.action === 'select_discovery_tab') {
            playTapSound();
            const raw = (cmd.target || '').trim().toLowerCase();
            const resolvedTab: DiscoveryTab =
              raw === 'best-sellers' || raw.includes('best')
                ? 'best-sellers'
                : raw === 'new-arrivals' || raw.includes('new')
                ? 'new-arrivals'
                : raw === 'makers' || raw.includes('top') || raw.includes('rated') || raw.includes('maker')
                ? 'makers'
                : 'all';
            setDiscoveryTab(resolvedTab);
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            if (activePage !== 'shop' || activeCategory !== 'all') {
              scrollToSection('best-selling');
            } else {
              document.getElementById('best-selling')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          } else if (
            cmd.action === 'select_product_variant' ||
            cmd.action === 'set_product_qty' ||
            cmd.action === 'set_product_tab' ||
            cmd.action === 'select_product_option'
          ) {
            if (!selectedProduct) return;
            playTapSound();
            const rawTab = 'target' in cmd ? (cmd.target || '').trim().toLowerCase() : '';
            const resolvedTab =
              rawTab === 'specs' || rawTab === 'specifications'
                ? 'specs'
                : rawTab === 'datasheet' || rawTab === 'pinout'
                ? 'datasheet'
                : rawTab === 'reviews'
                ? 'reviews'
                : undefined;
            voiceProductCmdSeqRef.current += 1;
            setVoiceProductCmd({
              seq: voiceProductCmdSeqRef.current,
              variant: 'variant' in cmd ? cmd.variant : undefined,
              quantity: 'quantity' in cmd ? cmd.quantity : undefined,
              tab: resolvedTab,
            });
          } else if (cmd.action === 'open_guide') {
            const needle = (cmd.target || '').trim().toLowerCase();
            if (needle.includes('admin')) return;
            playTapSound();
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            const matchedGuide =
              (needle
                ? BLOG_POSTS.find(
                    (g) =>
                      g.id.toLowerCase() === needle ||
                      g.title.toLowerCase().includes(needle) ||
                      g.category.toLowerCase().includes(needle)
                  )
                : null) ?? BLOG_POSTS[0];
            if (matchedGuide) {
              scrollToSection('lab-guides');
              setDeepLinkGuideId(null);
              window.setTimeout(() => {
                setDeepLinkGuideId(matchedGuide.id);
                setActiveGuide(matchedGuide);
              }, 35);
            }
          } else if (cmd.action === 'search_store') {
            closeProductDetail();
            setCartOpen(false);
            setWishlistOpen(false);
            setCompareModalOpen(false);
            if (cmd.searchQuery) {
              handleQuickSearch(cmd.searchQuery);
            }
          } else if (cmd.action === 'minimize_assistant') {
            setFloatingWidget('none');
          }
        }}
      />
      </Suspense>

      {/* Floating WhatsApp Support Button (Desktop launcher + Mobile sheet via bottom nav) */}
      <Suspense fallback={null}>
        <WhatsAppButton
          isOpen={floatingWidget === 'whatsapp'}
          onToggle={() => setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : 'whatsapp'))}
          onClose={() => setFloatingWidget((prev) => (prev === 'whatsapp' ? 'none' : prev))}
        />
      </Suspense>
    </div>
  );
}
