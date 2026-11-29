import { StoreLanguage } from '../types/store';

export const LANG_STORAGE_KEY = 'robotera_bd_lang_v1';

const DICT = {
  en: {
    // Navigation & Header
    'nav.categories': 'Categories',
    'nav.shop': 'Shop Hardware',
    'nav.newArrivals': 'New Arrivals',
    'nav.makerHub': 'Maker Hub',
    'nav.guides': 'Guides',
    'nav.trackOrder': 'Track Order',
    'nav.account': 'Account',
    'nav.signIn': 'Sign In',
    'nav.admin': 'Admin',
    'nav.search': 'Search',
    'nav.cart': 'Cart',
    'nav.searchPlaceholder': 'Search ESP32, LiDAR, Servo, SKU or Banglish (chaka, tar)...',
    'nav.searchPlaceholderShort': 'Search parts, SKU or Banglish...',

    // Storefront Sections
    'section.weeklyDealsKicker': 'WEEKLY MAKER DROPS',
    'section.weeklyDealsTitle': 'Bench-Tested Hardware Deals',
    'section.weeklyDealsSub': 'Restocked lab essentials with verified savings before the weekly cycle resets.',
    'section.recentlyViewedKicker': 'RECENTLY INSPECTED',
    'section.recentlyViewedTitle': 'Recently Viewed Hardware',
    'section.catalogKicker': 'ENGINEERING INVENTORY',
    'section.catalogTitle': 'Robotics & Embedded Catalog',
    'section.makerHubKicker': 'MAKER ENGINEERING SUITE',
    'section.makerHubTitle': 'BOM Order, Power Calc, Kit Builder & Fab Quotes',
    'section.makerHubSub': 'Everything Bangladesh robotics teams and university labs need — from CSV BOM matching to LiPo sizing, custom PCB quotes, and official lab PDF quotations.',

    // Product Card & Modal
    'product.addToCart': 'Add to Cart',
    'product.buyNow': 'Buy Now',
    'product.outOfStock': 'Out of Stock',
    'product.inStock': 'In Stock',
    'product.lowStock': 'Low Stock',
    'product.quickView': 'Quick View',
    'product.bulkHint': 'Bulk 5+ pcs save up to 15%',
    'product.warrantyBadge': 'Bench-Tested ESD QC · 7-Day DOA Replacement',
    'filter.compatibility': 'Compatibility',
    'filter.allPlatforms': 'All Platforms',

    // Cart Drawer
    'cart.title': 'Your Hardware Cart',
    'cart.emptyTitle': 'Your Workbench Cart is Empty',
    'cart.emptySub': 'Add microcontrollers, sensors, LiPo packs, or import a CSV BOM from the Maker Hub.',
    'cart.shareCart': 'Share Cart Link',
    'cart.copiedLink': 'Cart link copied!',
    'cart.officialQuote': 'Official Lab Quotation (PDF)',
    'cart.bulkSavings': 'University / Bulk Tier Discount',
    'cart.subtotal': 'Hardware Subtotal',
    'cart.deliveryFee': 'Courier Delivery',
    'cart.total': 'Total Payable',
    'cart.proceedCheckout': 'Proceed to Checkout',
    'cart.confirmOrder': 'Confirm Order',
    'cart.courierEtaLabel': 'Courier & District Estimator',
    'cart.qcGuarantee': 'Every board is multimeter/ESD-checked before dispatch. 7-day instant DOA swap from our Dhaka lab.',
  },
  bn: {
    // Navigation & Header
    'nav.categories': 'ক্যাটাগরি',
    'nav.shop': 'সব হার্ডওয়্যার',
    'nav.newArrivals': 'নতুন কালেকশন',
    'nav.makerHub': 'মেকার হাব',
    'nav.guides': 'টিউটোরিয়াল',
    'nav.trackOrder': 'অর্ডার ট্র্যাক',
    'nav.account': 'অ্যাকাউন্ট',
    'nav.signIn': 'সাইন ইন',
    'nav.admin': 'অ্যাডমিন',
    'nav.search': 'খুঁজুন',
    'nav.cart': 'কার্ট',
    'nav.searchPlaceholder': 'ESP32, LiDAR, সার্ভো বা বাংলায় খুঁজুন (তার, চাকা, ব্যাটারি)...',
    'nav.searchPlaceholderShort': 'পার্টস বা SKU খুঁজুন...',

    // Storefront Sections
    'section.weeklyDealsKicker': 'সাপ্তাহিক মেকার অফার',
    'section.weeklyDealsTitle': 'ল্যাব-টেস্টেড হার্ডওয়্যার ডিলস',
    'section.weeklyDealsSub': 'সাপ্তাহিক স্টক রিসেটের আগে ল্যাবের জরুরি কম্পোনেন্টে নিশ্চিত ছাড়।',
    'section.recentlyViewedKicker': 'সম্প্রতি দেখা হয়েছে',
    'section.recentlyViewedTitle': 'রিসেন্টলি ভিউড কম্পোনেন্ট',
    'section.catalogKicker': 'ইঞ্জিনিয়ারিং ইনভেন্টরি',
    'section.catalogTitle': 'রোবোটিক্স ও এমবেডেড ক্যাটালগ',
    'section.makerHubKicker': 'মেকার ইঞ্জিনিয়ারিং টুলস',
    'section.makerHubTitle': 'BOM অর্ডার, পাওয়ার ক্যালকুলেটর, কিট বিল্ডার ও কোটেশন',
    'section.makerHubSub': 'বাংলাদেশের রোবোটিক্স টিম ও বিশ্ববিদ্যালয়ের ল্যাবের সব প্রয়োজন এক জায়গায় — CSV BOM ম্যাচিং, ব্যাটারি হিসাব, থ্রিডি প্রিন্ট/PCB কোট ও অফিশিয়াল PDF কোটেশন।',

    // Product Card & Modal
    'product.addToCart': 'কার্টে যোগ করুন',
    'product.buyNow': 'এখনই কিনুন',
    'product.outOfStock': 'স্টক শেষ',
    'product.inStock': 'স্টকে আছে',
    'product.lowStock': 'স্বল্প স্টক',
    'product.quickView': 'বিস্তারিত দেখুন',
    'product.bulkHint': '৫+ পিসে ১৫% পর্যন্ত বাল্ক ছাড়',
    'product.warrantyBadge': 'ল্যাব-টেস্টেড ESD কিউসি · ৭ দিনের DOA রিপ্লেসমেন্ট',
    'filter.compatibility': 'মাইক্রোকন্ট্রোলার সাপোর্ট',
    'filter.allPlatforms': 'সব প্ল্যাটফর্ম',

    // Cart Drawer
    'cart.title': 'আপনার হার্ডওয়্যার কার্ট',
    'cart.emptyTitle': 'আপনার কার্ট এখনো খালি',
    'cart.emptySub': 'মাইক্রোকন্ট্রোলার, সেন্সর, LiPo ব্যাটারি যোগ করুন অথবা Maker Hub থেকে CSV BOM আপলোড করুন।',
    'cart.shareCart': 'কার্ট লিংক শেয়ার',
    'cart.copiedLink': 'কার্ট লিংক কপি হয়েছে!',
    'cart.officialQuote': 'ল্যাব কোটেশন (PDF)',
    'cart.bulkSavings': 'ইউনিভার্সিটি / বাল্ক ছাড়',
    'cart.subtotal': 'হার্ডওয়্যার সাবটোটাল',
    'cart.deliveryFee': 'কুরিয়ার ডেলিভারি',
    'cart.total': 'মোট পরিশোধযোগ্য',
    'cart.proceedCheckout': 'চেকআউটে যান',
    'cart.confirmOrder': 'অর্ডার কনফার্ম করুন',
    'cart.courierEtaLabel': 'জেলা ও কুরিয়ার ডেলিভারি হিসাব',
    'cart.qcGuarantee': 'ডিসপ্যাচের আগে প্রতিটি বোর্ড ESD ও মাল্টিমিটার টেস্ট করা হয়। ঢাকা ল্যাব থেকে ৭ দিনের DOA রিপ্লেসমেন্ট গ্যারান্টি।',
  },
} as const;

export type TranslationKey = keyof typeof DICT.en;

export function t(lang: StoreLanguage, key: TranslationKey): string {
  return DICT[lang][key] ?? DICT.en[key] ?? key;
}

export function loadStoredLanguage(): StoreLanguage {
  return 'en';
}

export function saveStoredLanguage(_lang: StoreLanguage): void {
  // Storefront runs strictly in English
}
