export type SortOption = 'featured' | 'popular' | 'price-asc' | 'price-desc' | 'newest';

export type AvailabilityFilter = 'all' | 'in-stock' | 'low-stock' | 'out-of-stock';

export type CategoryId = string;

export type ArtworkKind =
  | 'none'
  | 'esp32'
  | 'arduino'
  | 'raspberry-pi'
  | 'stm32'
  | 'lidar'
  | 'ultrasonic'
  | 'imu'
  | 'servo'
  | 'stepper'
  | 'brushless'
  | 'driver'
  | 'arm'
  | 'rover'
  | 'lipo'
  | 'bms'
  | 'buck'
  | 'oled'
  | 'lora'
  | 'soldering'
  | 'analyzer';

export type BannerTheme = 'navy' | 'cobalt' | 'slate' | 'emerald';

export type BannerFitMode = 'auto' | 'contain' | 'cover';

export type CategoryBannerSize = 'compact' | 'medium' | 'tall' | 'natural';

export type OrderStatus = 'Pending' | 'Confirmed' | 'Shipped' | 'Delivered' | 'Cancelled';

export interface CategoryItem {
  id: string;
  name: string;
  countLabel: string;
  artwork: ArtworkKind;
  imageUrl?: string;
  bannerImageUrl?: string;
  mobileBannerImageUrl?: string;
  bannerSize?: CategoryBannerSize;
  bannerFit?: BannerFitMode;
  order?: number;
  active?: boolean;
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface ProductImageOption {
  id: string;
  imageUrl: string;
  label?: string;
  price?: number;
  originalPrice?: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  categoryLabel: string;
  price: number;
  originalPrice?: number;
  rating: number;
  reviews: number;
  stock: number;
  displayOrder?: number;
  tag?: string;
  isBestSeller?: boolean;
  isJustArrived?: boolean;
  artwork: ArtworkKind;
  imageUrl?: string;
  galleryImages?: ProductImageOption[];
  imageSelectionEnabled?: boolean;
  videoUrl?: string;
  shortDesc: string;
  specs: ProductSpec[];
  variants?: string[];
  lastStockOrderId?: string;
}

export interface BannerItem {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  targetCategory: CategoryId;
  linkUrl?: string;
  theme: BannerTheme;
  artwork: ArtworkKind;
  imageUrl?: string;
  mobileImageUrl?: string;
  order: number;
  active: boolean;
}

export interface SiteImagesConfig {
  id: string;
  heroImageUrl: string;
  heroKicker?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  heroTagline?: string;
  heroDispatchText?: string;
  newsTickerEnabled?: boolean;
  newsTickerItems?: string[];
  promoLeftImageUrl?: string;
  promoTopRightImageUrl?: string;
  promoBottomRightImageUrl?: string;
  discountBannerImageUrl?: string;
  discountBannerMobileImageUrl?: string;
  blogImages?: Record<string, string>;
}

export interface CartItem {
  product: Product;
  quantity: number;
  variant?: string;
}

export interface AddToCartResult {
  addedQty: number;
  maxReached: boolean;
  capped: boolean;
  cartQty: number;
}

export interface OrderLineItem {
  productId: string;
  sku: string;
  name: string;
  price: number;
  quantity: number;
  variant?: string;
}

export interface StoredOrder {
  orderId: string;
  userId?: string;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  paymentMethod: string;
  status: OrderStatus;
  items: OrderLineItem[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  couponCode?: string;
  rewardPointsRedeemed?: number;
  rewardDiscount?: number;
  notes?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface OrderTrackingInfo {
  orderId: string;
  status: OrderStatus;
  district: string;
  paymentMethod: string;
  itemCount: number;
  total: number;
  courierNote?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface BlogEditorialSection {
  heading: string;
  paragraphs?: string[];
  numberedPoints?: Array<{ lead: string; body: string }>;
}

export interface BlogComparisonTable {
  title: string;
  columns: string[];
  rows: Array<{
    cells: string[];
    highlight?: boolean;
  }>;
  caption?: string;
}

export interface BlogChecklistGroup {
  title: string;
  items: Array<{ subtitle: string; detail: string }>;
}

export interface BlogPost {
  id: string;
  title: string;
  category: string;
  date: string;
  readTime: string;
  author: string;
  excerpt: string;
  artwork: ArtworkKind;
  content: string[];
  sections?: BlogEditorialSection[];
  comparisonTable?: BlogComparisonTable;
  checklist?: BlogChecklistGroup;
}

export type PromoDiscountType = 'percent' | 'flat';

export interface PromoCode {
  id: string;
  code: string;
  discountType: PromoDiscountType;
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  firstOrderOnly?: boolean;
  description: string;
  active: boolean;
  updatedAt?: unknown;
}

export interface PromoRedemption {
  id: string;
  code: string;
  redemptionType: 'uid' | 'email';
  userId: string;
  emailLower?: string;
  canonicalEmail?: string;
  orderId: string;
  createdAt: unknown;
}

export type SpinOutcome = 'won' | 'nothing';

export interface SpinState {
  userId: string;
  year: number;
  month: number;
  spinsThisMonth: number;
  lastSpinAt: unknown;
  lastOutcome?: SpinOutcome;
  lastWonVoucherCode?: string;
  totalSpins: number;
  updatedAt?: unknown;
}

export interface SpinVoucher {
  code: string;
  userId: string;
  sourcePromoCode: string;
  discountType: PromoDiscountType;
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  description: string;
  redeemed: boolean;
  redeemedOrderId?: string;
  redeemedAt?: string;
  createdAt: unknown;
}

export interface OrderReceipt {
  orderId: string;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  paymentMethod: string;
  status?: OrderStatus;
  items: CartItem[];
  subtotal: number;
  discount: number;
  couponCode?: string;
  rewardPointsRedeemed?: number;
  rewardDiscount?: number;
  deliveryFee: number;
  total: number;
  notes?: string;
  createdAt: string;
  createdAtIso?: string;
}

export interface PriceAlert {
  id: string;
  productId: string;
  productName: string;
  email: string;
  userId?: string;
  baselinePrice: number;
  notifiedPrice?: number;
  status: 'Active' | 'Notified';
  createdAt: unknown;
  updatedAt: unknown;
}

export interface LocalPriceWatch {
  productId: string;
  productName: string;
  email: string;
  baselinePrice: number;
}

export interface RestockAlert {
  id: string;
  productId: string;
  productName: string;
  email: string;
  userId?: string;
  status: 'Active' | 'Notified';
  notifiedAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface LocalRestockWatch {
  productId: string;
  productName: string;
  email: string;
}

export interface GiftCardReward {
  code: string;
  userId?: string;
  value: number;
  orderId: string;
  recipientName: string;
  issuedAt: string;
  tierLabel: string;
  redeemed: boolean;
  redeemedOrderId?: string;
  redeemedAt?: string;
  createdAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName?: string;
  email?: string;
  phoneNumber?: string;
  providerId?: string;
  emailVerified?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export interface AdminUser {
  uid: string;
  email: string;
  displayName?: string;
  role: 'admin';
  active: boolean;
  addedBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AdminInvite {
  id: string;
  email: string;
  displayName?: string;
  active: boolean;
  addedBy: string;
  claimedUid?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type VisitorPlatform = 'Web' | 'PWA App';
export type VisitorDeviceType = 'Desktop' | 'Mobile' | 'Tablet';
export type VisitorLocationAccuracy = 'IP' | 'GPS';

export interface VisitorLog {
  id: string;
  sessionId: string;
  ip: string;
  ipType?: string;
  area: string;
  city?: string;
  region?: string;
  country: string;
  countryCode?: string;
  postal?: string;
  isp?: string;
  operatorArea?: string;
  operatorLatitude?: number;
  operatorLongitude?: number;
  latitude?: number;
  longitude?: number;
  gpsAccuracyMeters?: number;
  locationAccuracy: VisitorLocationAccuracy;
  timezone?: string;
  localTime?: string;
  platform: VisitorPlatform;
  deviceType: VisitorDeviceType;
  browser?: string;
  os?: string;
  screenSize?: string;
  pagePath: string;
  referrer?: string;
  userId?: string;
  userEmail?: string;
  userPhone?: string;
  userName?: string;
  createdAt: unknown;
}

export type RewardTransactionType =
  | 'earned'
  | 'redeemed'
  | 'welcome_bonus'
  | 'first_order_bonus'
  | 'referral_bonus'
  | 'campaign_bonus'
  | 'birthday_bonus'
  | 'manual_add'
  | 'manual_deduct'
  | 'expired'
  | 'reversed';

export type RewardTransactionStatus =
  | 'Pending'
  | 'Earned'
  | 'Redeemed'
  | 'Expired'
  | 'Reversed';

export interface CustomerRewardBalance {
  userId: string;
  availablePoints: number;
  pendingPoints: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  conversionPointsPerBdt?: number;
  tierName?: string;
  updatedAt: unknown;
  createdAt?: unknown;
}

export interface RewardTransaction {
  id: string;
  userId: string;
  orderId?: string;
  transactionType: RewardTransactionType;
  points: number;
  status: RewardTransactionStatus;
  description: string;
  createdAt: unknown;
  expiresAt?: unknown;
}

export type StoreLanguage = 'en' | 'bn';

export interface BulkPricingTier {
  minQty: number;
  maxQty: number | null;
  discountPercent: number;
  label: string;
}

export interface PinoutPin {
  pin: string;
  name: string;
  functionName: string;
  voltage: string;
  note: string;
}

export interface ProductDatasheetInfo {
  summary: string;
  supplyVoltage: string;
  logicLevel: string;
  typicalCurrent: string;
  safetyWarning: string;
  pins: PinoutPin[];
}

export interface ProductReview {
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
  buildPhotoUrl?: string;
  verifiedPurchase: boolean;
  createdAt: unknown;
}

export type FabQuoteType = '3d-print' | 'pcb';
export type FabQuoteStatus = 'Pending' | 'Reviewed' | 'Quoted' | 'Completed';

export interface FabQuoteRequest {
  id: string;
  quoteType: FabQuoteType;
  userId?: string;
  customerName: string;
  phone: string;
  email?: string;
  institution?: string;
  specSummary: string;
  estimatedBdt: number;
  materialOrLayers: string;
  fileLink?: string;
  notes?: string;
  status: FabQuoteStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export type CourierPartner = 'Steadfast' | 'Pathao' | 'RedX';

export interface BdDeliveryZone {
  id: string;
  name: string;
  fee: number;
  etaDaysMin: number;
  etaDaysMax: number;
  areaType: 'Dhaka Metro' | 'Dhaka Suburbs' | 'Nationwide';
}

export type McuCompatibilityId =
  | 'esp32'
  | 'arduino'
  | 'raspberry-pi'
  | 'stm32'
  | 'jetson';

export interface CampusBuildPreset {
  id: string;
  title: string;
  university: string;
  competition: string;
  summary: string;
  skus: Array<{ sku: string; qty: number; role: string }>;
}

