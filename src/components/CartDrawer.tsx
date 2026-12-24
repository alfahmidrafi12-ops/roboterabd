import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Coins,
  Download,
  ExternalLink,
  Gift,
  Loader2,
  LocateFixed,
  Lock,
  LogIn,
  MapPin,
  Minus,
  Plus,
  Printer,
  Radio,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useDrawerExit } from '../hooks/useDrawerExit';
import { t } from '../lib/i18n';
import {
  BD_DELIVERY_ZONES,
  COURIER_PARTNERS,
  calculateCartBulkDiscount,
  getBulkDiscountPercent,
  getBulkUnitPrice,
  getZoneDeliveryQuote,
} from '../lib/makerTools';
import { trackVisitorVisit } from '../lib/visitorTracker';
import {
  checkSpinVoucherOwnershipStatus,
  checkUserPromoRedemption,
  createOrderInFirestore,
  extractReadableOrderError,
  formatPhoneForCheckoutInput,
  MIN_REWARD_REDEEM_POINTS,
  normalizePromoCodeString,
  REWARD_BDT_PER_100_POINTS,
} from '../lib/firebase';
import {
  downloadGiftCardPng,
  generateGiftCardReward,
  markGiftCardRedeemed,
  saveGiftCard,
} from '../lib/giftCard';
import {
  buildOrderReceiptPdf,
  formatReceiptDateTime,
  generateOrderTrackingQrDataUrl,
  triggerPdfDownload,
} from '../lib/receiptPdf';
import {
  playErrorSound,
  playGiftCardRevealSound,
  playSuccessSound,
  playTapSound,
  playVoucherCopySound,
} from '../lib/sound';
import {
  CartItem,
  CourierPartner,
  CustomerRewardBalance,
  GiftCardReward,
  OrderReceipt,
  Product,
  PromoCode,
  SpinVoucher,
  StoreLanguage,
  StoredOrder,
} from '../types/store';
import { AnimatedCartIcon } from './AnimatedCartIcon';
import { BrandLogo } from './BrandLogo';
import { DigitalGiftCard } from './DigitalGiftCard';
import { HardwareArtwork } from './HardwareArtwork';
import { OrderConfirmedHero, OrderSubmittingStage } from './OrderConfirmationHero';
import { PrintReceiptSheet } from './PrintReceiptSheet';

export interface VoiceCheckoutRequest {
  seq: number;
  customerName?: string;
  phone?: string;
  district?: string;
  address?: string;
  courierPartner?: CourierPartner;
  paymentMethod?: string;
  couponCode?: string;
  orderNotes?: string;
  confirmOrder?: boolean;
}

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  cartPulseKey?: number;
  recommendedProducts?: Product[];
  promoCodes?: PromoCode[];
  spinVouchers?: SpinVoucher[];
  userOrders?: StoredOrder[];
  availableGiftCards?: GiftCardReward[];
  rewardBalance?: CustomerRewardBalance | null;
  appliedCoupon: string | null;
  startInCheckout?: boolean;
  voiceCheckoutRequest?: VoiceCheckoutRequest | null;
  user: User | null;
  hasPlacedOrderBefore: boolean;
  language?: StoreLanguage;
  onOpenAuth: () => void;
  onClose: () => void;
  onUpdateQty: (productId: string, variant: string | undefined, delta: number) => void;
  onRemoveItem: (productId: string, variant: string | undefined) => void;
  onQuickAdd?: (product: Product) => void;
  onSelectProduct?: (product: Product) => void;
  onApplyCoupon: (code: string | null) => void;
  onClearCart: () => void;
  onOrderCreated?: (
    orderId: string,
    orderedItems?: Array<{ productId: string; quantity: number }>
  ) => void;
  onGiftCardIssued?: (
    card: GiftCardReward | null,
    redeemedCode?: string,
    orderId?: string
  ) => void;
  onTrackOrder?: (orderId: string) => void;
}

function isValidBdPhone(raw: string): boolean {
  const digits = raw.replace(/[\s\-()]/g, '');
  return /^(\+?880|0)1[3-9]\d{8}$/.test(digits);
}

const DISPATCH_STAGES = [
  'Checking inventory',
  'Confirming order',
  'Preparing tracking',
];

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  items,
  cartPulseKey = 0,
  recommendedProducts: _recommendedProducts = [],
  promoCodes = [],
  spinVouchers = [],
  userOrders = [],
  availableGiftCards = [],
  rewardBalance = null,
  appliedCoupon,
  startInCheckout = false,
  voiceCheckoutRequest = null,
  user,
  hasPlacedOrderBefore,
  language = 'en',
  onOpenAuth,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onQuickAdd: _onQuickAdd,
  onSelectProduct: _onSelectProduct,
  onApplyCoupon,
  onClearCart,
  onOrderCreated,
  onGiftCardIssued,
  onTrackOrder,
}) => {
  const [step, setStep] = useState<'cart' | 'checkout' | 'receipt'>('cart');
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [selectedGiftCardCode, setSelectedGiftCardCode] = useState<string | null>(null);
  const [redeemedRewardPoints, setRedeemedRewardPoints] = useState(0);
  const [cartPulsing, setCartPulsing] = useState(false);
  const prevPulseKeyRef = useRef(cartPulseKey);
  const prevUserUidRef = useRef<string | null>(user?.uid ?? null);

  // Courier Selection State (used in checkout)
  const [courierPartner, setCourierPartner] = useState<CourierPartner>('Steadfast');

  // Checkout Form State
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState(
    user?.phoneNumber ? formatPhoneForCheckoutInput(user.phoneNumber) : ''
  );
  const [district, setDistrict] = useState('Dhaka Metro');
  const [address, setAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash on Delivery');
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dispatchStageIdx, setDispatchStageIdx] = useState(0);
  const [pendingOrderId, setPendingOrderId] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [receiptPdf, setReceiptPdf] = useState<{
    blob: Blob;
    url: string;
    filename: string;
  } | null>(null);
  const [receiptQrUrl, setReceiptQrUrl] = useState('');
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [issuedGiftCard, setIssuedGiftCard] = useState<GiftCardReward | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedGiftCode, setCopiedGiftCode] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationNote, setLocationNote] = useState('');

  const wasOpenRef = useRef(isOpen);
  const prefilledNameUidRef = useRef<string | null>(null);
  const prefilledPhoneUidRef = useRef<string | null>(null);
  const copiedIdTimerRef = useRef<number | null>(null);
  const copiedGiftTimerRef = useRef<number | null>(null);
  const giftRevealTimerRef = useRef<number | null>(null);
  const pdfBuildSeqRef = useRef(0);
  const handledVoiceSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (copiedIdTimerRef.current) window.clearTimeout(copiedIdTimerRef.current);
      if (copiedGiftTimerRef.current) window.clearTimeout(copiedGiftTimerRef.current);
      if (giftRevealTimerRef.current) window.clearTimeout(giftRevealTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const activeUrl = receiptPdf?.url;
    return () => {
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [receiptPdf?.url]);

  useEffect(() => {
    if (cartPulseKey <= prevPulseKeyRef.current) {
      prevPulseKeyRef.current = cartPulseKey;
      return;
    }
    prevPulseKeyRef.current = cartPulseKey;
    if (!isOpen) return;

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
  }, [cartPulseKey, isOpen]);

  // Reset user-specific state on account switch/sign-out and prefill verified details once per UID
  useEffect(() => {
    const currentUid = user?.uid ?? null;
    if (prevUserUidRef.current !== currentUid) {
      prevUserUidRef.current = currentUid;
      prefilledNameUidRef.current = null;
      prefilledPhoneUidRef.current = null;
      setSelectedGiftCardCode(null);
      setRedeemedRewardPoints(0);
      setReceipt(null);
      setReceiptPdf(null);
      setReceiptQrUrl('');
      setGeneratingPdf(false);
      setIssuedGiftCard(null);
      setCheckoutError('');
      setCouponError('');
      setStep((prevStep) => (prevStep === 'receipt' ? 'cart' : prevStep));
      setCustomerName(user?.displayName || '');
      setPhone(user?.phoneNumber ? formatPhoneForCheckoutInput(user.phoneNumber) : '');
      if (currentUid && user?.displayName) prefilledNameUidRef.current = currentUid;
      if (currentUid && user?.phoneNumber) prefilledPhoneUidRef.current = currentUid;
      return;
    }

    if (currentUid && user?.displayName && prefilledNameUidRef.current !== currentUid) {
      prefilledNameUidRef.current = currentUid;
      setCustomerName((prev) => prev || user.displayName || '');
    }
    if (currentUid && user?.phoneNumber && prefilledPhoneUidRef.current !== currentUid) {
      prefilledPhoneUidRef.current = currentUid;
      setPhone((prev) =>
        prev || (user.phoneNumber ? formatPhoneForCheckoutInput(user.phoneNumber) : '')
      );
    }
  }, [user?.uid, user?.displayName, user?.phoneNumber]);

  useEffect(() => {
    if (items.length === 0 && step === 'checkout') {
      setStep('cart');
    }
  }, [items.length, step]);

  // Only route to checkout / clear stale receipt on drawer open transitions so "Back to Cart" stays usable
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (!isOpen) return;

    if (justOpened) {
      setCouponError('');
      setCheckoutError('');
      setCopiedId(false);
      if (items.length > 0 && step === 'receipt') {
        setStep(startInCheckout ? 'checkout' : 'cart');
        setReceipt(null);
        setReceiptPdf(null);
        setReceiptQrUrl('');
        setGeneratingPdf(false);
        setIssuedGiftCard(null);
      } else if (startInCheckout && items.length > 0) {
        setStep('checkout');
      }
    }
  }, [isOpen, startInCheckout, items.length, step]);

  useEffect(() => {
    if (!isOpen || !voiceCheckoutRequest || voiceCheckoutRequest.seq <= handledVoiceSeqRef.current) {
      return;
    }
    handledVoiceSeqRef.current = voiceCheckoutRequest.seq;

    if (items.length === 0) return;

    setStep('checkout');
    setCheckoutError('');

    const nextName =
      voiceCheckoutRequest.customerName?.trim() || customerName || user?.displayName || '';
    const nextPhone =
      voiceCheckoutRequest.phone?.trim() ||
      phone ||
      (user?.phoneNumber ? formatPhoneForCheckoutInput(user.phoneNumber) : '');
    const nextDistrict = voiceCheckoutRequest.district?.trim() || district;
    const nextAddress = voiceCheckoutRequest.address?.trim() || address;
    const nextCourier = voiceCheckoutRequest.courierPartner || courierPartner;
    const nextPayment = voiceCheckoutRequest.paymentMethod?.trim() || paymentMethod;
    const nextNotes = voiceCheckoutRequest.orderNotes?.trim() || orderNotes;

    if (voiceCheckoutRequest.customerName?.trim()) setCustomerName(nextName);
    if (voiceCheckoutRequest.phone?.trim()) setPhone(nextPhone);
    if (voiceCheckoutRequest.district?.trim()) setDistrict(nextDistrict);
    if (voiceCheckoutRequest.address?.trim()) setAddress(nextAddress);
    if (voiceCheckoutRequest.courierPartner) setCourierPartner(nextCourier);
    if (voiceCheckoutRequest.paymentMethod?.trim()) setPaymentMethod(nextPayment);
    if (voiceCheckoutRequest.couponCode?.trim()) {
      onApplyCoupon(voiceCheckoutRequest.couponCode.trim().toUpperCase());
    }
    if (voiceCheckoutRequest.orderNotes?.trim()) setOrderNotes(nextNotes);

    if (voiceCheckoutRequest.confirmOrder) {
      void submitCheckoutOrder({
        customerName: nextName,
        phone: nextPhone,
        district: nextDistrict,
        address: nextAddress,
        paymentMethod: nextPayment,
        orderNotes: nextNotes,
        courierPartnerOverride: nextCourier,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, voiceCheckoutRequest, items.length]);

  useEffect(() => {
    if (!isOpen || !appliedCoupon || !user?.uid) return;
    let active = true;
    checkUserPromoRedemption(appliedCoupon, user.uid, user.email).then((alreadyUsed) => {
      if (active && alreadyUsed) {
        onApplyCoupon(null);
        setCouponError(
          `Promo code ${appliedCoupon} was already redeemed with this account or Gmail address.`
        );
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen, appliedCoupon, user?.uid, user?.email, onApplyCoupon]);

  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const matchedPromo = appliedCoupon
    ? promoCodes.find(
        (p) => p.code.toUpperCase() === appliedCoupon.toUpperCase() && p.active
      ) ?? null
    : null;

  const matchedSpinVoucher =
    !matchedPromo && appliedCoupon && user
      ? spinVouchers.find(
          (v) =>
            v.code.toUpperCase() === appliedCoupon.toUpperCase() &&
            v.userId === user.uid &&
            !v.redeemed
        ) ?? null
      : null;

  const isPromoLocallyUsed = matchedPromo
    ? userOrders.some(
        (o) => o.couponCode?.toUpperCase() === matchedPromo.code.toUpperCase()
      )
    : false;

  const isPromoEligible = Boolean(
    user &&
      matchedPromo &&
      !isPromoLocallyUsed &&
      (!matchedPromo.firstOrderOnly || !hasPlacedOrderBefore) &&
      (!matchedPromo.minOrderAmount || subtotal >= matchedPromo.minOrderAmount)
  );

  const isSpinVoucherEligible = Boolean(
    user &&
      matchedSpinVoucher &&
      !matchedSpinVoucher.redeemed &&
      matchedSpinVoucher.userId === user.uid &&
      (!matchedSpinVoucher.minOrderAmount || subtotal >= matchedSpinVoucher.minOrderAmount)
  );

  const effectivePromo = isPromoEligible
    ? matchedPromo
    : isSpinVoucherEligible && matchedSpinVoucher
    ? {
        id: matchedSpinVoucher.code,
        code: matchedSpinVoucher.code,
        discountType: matchedSpinVoucher.discountType,
        discountValue: matchedSpinVoucher.discountValue,
        minOrderAmount: matchedSpinVoucher.minOrderAmount,
        maxDiscountAmount: matchedSpinVoucher.maxDiscountAmount,
        firstOrderOnly: false,
        description: matchedSpinVoucher.description,
        active: true,
      }
    : null;
  const effectiveCoupon = effectivePromo?.code ?? null;

  const unredeemedGiftCards = user
    ? availableGiftCards.filter((c) => !c.redeemed && c.userId === user.uid)
    : [];
  const activeGiftCard =
    !effectivePromo && selectedGiftCardCode
      ? unredeemedGiftCards.find(
          (c) => c.code.toUpperCase() === selectedGiftCardCode.toUpperCase()
        ) ?? null
      : null;

  let promoOrGiftDiscount = 0;
  if (effectivePromo) {
    if (effectivePromo.discountType === 'percent') {
      const rawDiscount = Math.round((subtotal * effectivePromo.discountValue) / 100);
      promoOrGiftDiscount =
        effectivePromo.maxDiscountAmount && effectivePromo.maxDiscountAmount > 0
          ? Math.min(rawDiscount, effectivePromo.maxDiscountAmount)
          : rawDiscount;
    } else {
      promoOrGiftDiscount = Math.round(effectivePromo.discountValue);
    }
    promoOrGiftDiscount = Math.min(subtotal, Math.max(0, promoOrGiftDiscount));
  } else if (activeGiftCard) {
    promoOrGiftDiscount = Math.min(subtotal, Math.max(0, Math.round(activeGiftCard.value)));
  }

  const subtotalAfterPromoOrGift = Math.max(0, subtotal - promoOrGiftDiscount);
  const availableRewardPoints = user
    ? Math.max(0, Math.floor(rewardBalance?.availablePoints ?? 0))
    : 0;
  const maxByBalance = Math.floor(availableRewardPoints / 100) * 100;
  const maxBySubtotal =
    Math.floor(subtotalAfterPromoOrGift / REWARD_BDT_PER_100_POINTS) * 100;
  const maxRedeemableRewardPoints = Math.max(0, Math.min(maxByBalance, maxBySubtotal));

  useEffect(() => {
    if (!user) {
      if (redeemedRewardPoints !== 0) setRedeemedRewardPoints(0);
      return;
    }
    if (redeemedRewardPoints > maxRedeemableRewardPoints) {
      setRedeemedRewardPoints(maxRedeemableRewardPoints);
    }
  }, [user, redeemedRewardPoints, maxRedeemableRewardPoints]);

  const { mounted: drawerMounted, isClosing: drawerClosing } = useDrawerExit(isOpen, 220);

  if (!drawerMounted) return null;

  const appliedRewardPoints =
    user &&
    redeemedRewardPoints >= MIN_REWARD_REDEEM_POINTS &&
    redeemedRewardPoints % 100 === 0
      ? Math.min(redeemedRewardPoints, maxRedeemableRewardPoints)
      : 0;
  const rewardDiscount =
    appliedRewardPoints > 0
      ? Math.round((appliedRewardPoints / 100) * REWARD_BDT_PER_100_POINTS)
      : 0;

  const bulkDiscount = calculateCartBulkDiscount(items);
  const hasMcuSlot = items.some((i) => i.product.category === 'microcontrollers');
  const hasSensorSlot = items.some((i) => i.product.category === 'sensors');
  const hasMotorSlot = items.some(
    (i) => i.product.category === 'motors' || i.product.category === 'robotics-kits'
  );
  const hasPowerSlot = items.some(
    (i) =>
      i.product.category === 'power' ||
      i.product.category === 'tools' ||
      i.product.category === 'components'
  );
  const kitBundleSlots = [
    { label: 'MCU', filled: hasMcuSlot },
    { label: 'Sensor', filled: hasSensorSlot },
    { label: 'Motor', filled: hasMotorSlot },
    { label: 'Power', filled: hasPowerSlot },
  ];
  const kitSlotsFilled = kitBundleSlots.filter((s) => s.filled).length;
  const hasCompleteKitBundle = kitSlotsFilled === 4;
  const kitBundleDiscount = hasCompleteKitBundle
    ? Math.max(0, Math.round((subtotal - bulkDiscount) * 0.08))
    : 0;

  const subtotalAfterKitAndBulk = Math.max(0, subtotal - bulkDiscount - kitBundleDiscount);
  const cappedPromoOrGiftDiscount = Math.min(subtotalAfterKitAndBulk, promoOrGiftDiscount);

  const discount = Math.min(
    subtotal,
    bulkDiscount + kitBundleDiscount + cappedPromoOrGiftDiscount + rewardDiscount
  );
  const discountedSubtotal = Math.max(0, subtotal - discount);
  const deliveryQuote = getZoneDeliveryQuote(district, courierPartner);
  const deliveryFee = items.length > 0 ? deliveryQuote.fee : 0;
  const total = discountedSubtotal + deliveryFee;

  const cartQtyByProductId = new Map<string, number>();
  for (const item of items) {
    cartQtyByProductId.set(
      item.product.id,
      (cartQtyByProductId.get(item.product.id) ?? 0) + item.quantity
    );
  }
  const overStockProductIds = new Set<string>();
  for (const item of items) {
    if (
      item.product.stock > 0 &&
      (cartQtyByProductId.get(item.product.id) ?? 0) > item.product.stock
    ) {
      overStockProductIds.add(item.product.id);
    }
  }
  const hasOutOfStockInCart = items.some((item) => item.product.stock <= 0);
  const hasStockConflictInCart = hasOutOfStockInCart || overStockProductIds.size > 0;

  const stepIndex = step === 'cart' ? 0 : step === 'checkout' ? 1 : 2;
  const stepBarPct = step === 'cart' ? 33 : step === 'checkout' ? 68 : 100;

  const handleCouponSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkingCoupon) return;
    const cleaned = normalizePromoCodeString(couponInput);
    if (!cleaned) {
      playErrorSound();
      setCouponError('Please enter a promo code.');
      return;
    }

    if (!user) {
      playErrorSound();
      setCouponError('Please sign in with your account / Gmail first to apply a promo code.');
      return;
    }

    const localSpinVoucher = spinVouchers.find(
      (v) => v.code.toUpperCase() === cleaned && v.userId === user.uid
    );
    if (localSpinVoucher) {
      if (localSpinVoucher.redeemed) {
        playErrorSound();
        setCouponError(
          `Spin reward code ${localSpinVoucher.code} has already been redeemed once on this account.`
        );
        return;
      }
      if (localSpinVoucher.minOrderAmount && subtotal < localSpinVoucher.minOrderAmount) {
        playErrorSound();
        setCouponError(
          `${localSpinVoucher.code} requires a minimum order of ৳${localSpinVoucher.minOrderAmount.toLocaleString('en-IN')}.`
        );
        return;
      }
      playSuccessSound();
      setSelectedGiftCardCode(null);
      onApplyCoupon(localSpinVoucher.code);
      setCouponError('');
      setCouponInput('');
      return;
    }

    const promo = promoCodes.find((p) => p.code.toUpperCase() === cleaned);
    if (!promo || !promo.active) {
      setCheckingCoupon(true);
      setCouponError('');
      try {
        const spinStatus = await checkSpinVoucherOwnershipStatus(cleaned, user.uid);
        if (spinStatus === 'owned-valid') {
          playSuccessSound();
          setSelectedGiftCardCode(null);
          onApplyCoupon(cleaned);
          setCouponError('');
          setCouponInput('');
          return;
        }
        if (spinStatus === 'owned-redeemed') {
          playErrorSound();
          setCouponError(
            `Spin reward code ${cleaned} has already been used once by your account.`
          );
          return;
        }
        playErrorSound();
        setCouponError(
          cleaned.startsWith('SPN-')
            ? 'This spin promo code is locked to another account or does not exist.'
            : 'Invalid or inactive promo code.'
        );
        return;
      } finally {
        setCheckingCoupon(false);
      }
    }

    if (promo.firstOrderOnly && hasPlacedOrderBefore) {
      playErrorSound();
      setCouponError(`${promo.code} is valid only on your 1st order.`);
      return;
    }

    if (promo.minOrderAmount && subtotal < promo.minOrderAmount) {
      playErrorSound();
      setCouponError(
        `${promo.code} requires a minimum order of ৳${promo.minOrderAmount.toLocaleString('en-IN')}.`
      );
      return;
    }

    if (userOrders.some((o) => o.couponCode?.toUpperCase() === promo.code.toUpperCase())) {
      playErrorSound();
      setCouponError(
        `Promo code ${promo.code} has already been used by your account (1 use per account & Gmail).`
      );
      return;
    }

    setCheckingCoupon(true);
    setCouponError('');
    try {
      const alreadyRedeemed = await checkUserPromoRedemption(
        promo.code,
        user.uid,
        user.email
      );
      if (alreadyRedeemed) {
        playErrorSound();
        setCouponError(
          `Promo code ${promo.code} has already been used by this account or Gmail address (1 use limit).`
        );
        return;
      }
      playSuccessSound();
      setSelectedGiftCardCode(null);
      onApplyCoupon(promo.code);
      setCouponError('');
      setCouponInput('');
    } finally {
      setCheckingCoupon(false);
    }
  };

  const submitCheckoutOrder = async (overrides?: {
    customerName?: string;
    phone?: string;
    district?: string;
    address?: string;
    paymentMethod?: string;
    orderNotes?: string;
    courierPartnerOverride?: CourierPartner;
  }) => {
    if (submitting || items.length === 0) return;

    if (!user) {
      playErrorSound();
      setCheckoutError('Please sign in or create an account before placing an order.');
      onOpenAuth();
      return;
    }

    const trimmedName = (overrides?.customerName ?? customerName).trim();
    const trimmedPhone = (overrides?.phone ?? phone).trim();
    const trimmedAddress = (overrides?.address ?? address).trim();
    const activeDistrict = overrides?.district ?? district;
    const activePaymentMethod = overrides?.paymentMethod ?? paymentMethod;
    const activeNotes = (overrides?.orderNotes ?? orderNotes).trim();
    const activeQuote = getZoneDeliveryQuote(
      activeDistrict,
      overrides?.courierPartnerOverride ?? courierPartner
    );
    const activeDeliveryFee = items.length > 0 ? activeQuote.fee : 0;
    const activeTotal = discountedSubtotal + activeDeliveryFee;

    if (trimmedName.length < 2) {
      playErrorSound();
      setCheckoutError('Please enter your full name.');
      return;
    }
    if (!isValidBdPhone(trimmedPhone)) {
      playErrorSound();
      setCheckoutError('Please enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).');
      return;
    }
    if (trimmedAddress.length < 5) {
      playErrorSound();
      setCheckoutError('Please provide your full street / campus delivery address.');
      return;
    }
    if (hasStockConflictInCart) {
      playErrorSound();
      setCheckoutError(
        hasOutOfStockInCart
          ? 'Please remove out-of-stock items before placing your order.'
          : 'Some items in your cart exceed available stock.'
      );
      return;
    }

    const orderNumber = `RBD-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-4)}`;
    setPendingOrderId(orderNumber);
    setDispatchStageIdx(0);
    setSubmitting(true);
    setCheckoutError('');

    const stageTimer1 = window.setTimeout(() => setDispatchStageIdx(1), 300);
    const stageTimer2 = window.setTimeout(() => setDispatchStageIdx(2), 620);

    try {
      const giftNote = activeGiftCard
        ? `Gift Card Redeemed: ${activeGiftCard.code} (-৳${promoOrGiftDiscount})`
        : '';
      const rewardNote =
        appliedRewardPoints > 0
          ? `Reward Redeemed: -${appliedRewardPoints} pts (-৳${rewardDiscount})`
          : '';
      const combinedNotes = [activeNotes, giftNote, rewardNote]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 300);

      const orderPlacedAt = new Date();
      const formattedTs = formatReceiptDateTime(orderPlacedAt);

      const newReceipt: OrderReceipt = {
        orderId: orderNumber,
        customerName: trimmedName,
        phone: trimmedPhone,
        address: trimmedAddress,
        district: activeDistrict,
        paymentMethod: activePaymentMethod,
        status: 'Pending',
        items: [...items],
        subtotal,
        discount,
        couponCode: effectiveCoupon ?? activeGiftCard?.code ?? undefined,
        rewardPointsRedeemed: appliedRewardPoints > 0 ? appliedRewardPoints : undefined,
        rewardDiscount: rewardDiscount > 0 ? rewardDiscount : undefined,
        deliveryFee: activeDeliveryFee,
        total: activeTotal,
        notes: combinedNotes || undefined,
        createdAt: formattedTs.fullDateTime,
        createdAtIso: formattedTs.isoString,
      };

      const rewardCard = generateGiftCardReward(newReceipt, user.uid);

      const minAnimPromise = new Promise<void>((resolve) => window.setTimeout(resolve, 960));
      const writePromise = createOrderInFirestore(
        {
          orderId: orderNumber,
          customerName: trimmedName,
          phone: trimmedPhone,
          address: trimmedAddress,
          district: activeDistrict,
          paymentMethod: activePaymentMethod,
          status: 'Pending',
          items: items.map((item) => ({
            productId: item.product.id,
            sku: item.product.sku,
            name: item.product.name,
            price: item.product.price,
            quantity: item.quantity,
            variant: item.variant,
          })),
          subtotal,
          discount,
          deliveryFee: activeDeliveryFee,
          total: activeTotal,
          couponCode: effectiveCoupon ?? undefined,
          rewardPointsRedeemed: appliedRewardPoints > 0 ? appliedRewardPoints : undefined,
          rewardDiscount: rewardDiscount > 0 ? rewardDiscount : undefined,
          notes: combinedNotes || undefined,
        },
        {
          earnedGiftCard: rewardCard,
          redeemedGiftCardCode: activeGiftCard?.code,
        }
      );

      await Promise.all([writePromise, minAnimPromise]);

      if (rewardCard) {
        saveGiftCard(rewardCard, user.uid);
      }
      if (activeGiftCard) {
        markGiftCardRedeemed(activeGiftCard.code, orderNumber, user.uid);
      }
      onGiftCardIssued?.(rewardCard, activeGiftCard?.code, orderNumber);

      playSuccessSound();
      if (rewardCard) {
        if (giftRevealTimerRef.current) window.clearTimeout(giftRevealTimerRef.current);
        giftRevealTimerRef.current = window.setTimeout(() => playGiftCardRevealSound(), 240);
      }
      setReceipt(newReceipt);
      setIssuedGiftCard(rewardCard);
      setCopiedGiftCode(false);
      setSelectedGiftCardCode(null);
      setRedeemedRewardPoints(0);
      setStep('receipt');
      setOrderNotes('');
      if (effectiveCoupon) {
        onApplyCoupon(null);
      }
      onOrderCreated?.(
        orderNumber,
        items.map((item) => ({ productId: item.product.id, quantity: item.quantity }))
      );
      onClearCart();

      // Auto-prepare A4 PDF receipt + scannable QR immediately and trigger automatic download
      const seq = ++pdfBuildSeqRef.current;
      setGeneratingPdf(true);
      setReceiptPdf(null);
      setReceiptQrUrl('');
      void Promise.all([
        buildOrderReceiptPdf(newReceipt),
        generateOrderTrackingQrDataUrl(newReceipt.orderId),
      ])
        .then(([{ blob, filename }, qrUrl]) => {
          if (pdfBuildSeqRef.current !== seq) return;
          const url = URL.createObjectURL(blob);
          setReceiptPdf({ blob, url, filename });
          setReceiptQrUrl(qrUrl);
          setGeneratingPdf(false);
          triggerPdfDownload(blob, filename);
        })
        .catch((pdfErr) => {
          console.error('Automatic A4 PDF generation error:', pdfErr);
          if (pdfBuildSeqRef.current === seq) {
            setGeneratingPdf(false);
          }
        });
    } catch (err) {
      console.error('Order submission error:', err);
      playErrorSound();
      const readableMsg = extractReadableOrderError(err);
      const lowerMsg = readableMsg.toLowerCase();
      if (effectiveCoupon && lowerMsg.includes('permission')) {
        setCheckoutError(
          `Promo code ${effectiveCoupon} has already been used by this account or Gmail address (1 use limit). Please remove it or switch accounts.`
        );
      } else if (
        lowerMsg.includes('out of stock') ||
        lowerMsg.includes('available in stock') ||
        lowerMsg.includes('longer available') ||
        lowerMsg.includes('promo code') ||
        lowerMsg.includes('gift card') ||
        lowerMsg.includes('reward') ||
        lowerMsg.includes('authentication') ||
        lowerMsg.includes('cart is empty')
      ) {
        setCheckoutError(readableMsg);
      } else {
        setCheckoutError('Could not submit order. Please check your details and try again.');
      }
    } finally {
      window.clearTimeout(stageTimer1);
      window.clearTimeout(stageTimer2);
      setSubmitting(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCheckoutOrder();
  };

  const handleDownloadReceiptPdf = async () => {
    if (!receipt) return;
    playTapSound();
    if (receiptPdf) {
      triggerPdfDownload(receiptPdf.blob, receiptPdf.filename);
      return;
    }
    setGeneratingPdf(true);
    try {
      const { blob, filename } = await buildOrderReceiptPdf(receipt);
      const url = URL.createObjectURL(blob);
      setReceiptPdf({ blob, url, filename });
      triggerPdfDownload(blob, filename);
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handlePrintA4Sheet = () => {
    if (!receipt) return;
    playTapSound();
    document.body.classList.add('printing-a4-receipt');
    const cleanup = () => {
      document.body.classList.remove('printing-a4-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1500);
    }, 60);
  };

  const handleResetAndClose = () => {
    if (submitting) return;
    pdfBuildSeqRef.current += 1;
    setStep('cart');
    setReceipt(null);
    setReceiptPdf(null);
    setReceiptQrUrl('');
    setGeneratingPdf(false);
    setIssuedGiftCard(null);
    setCopiedGiftCode(false);
    setCheckoutError('');
    setCouponError('');
    onClose();
  };

  const handleCopyOrderId = (id: string) => {
    playTapSound();
    navigator.clipboard?.writeText(id).catch(() => {});
    setCopiedId(true);
    if (copiedIdTimerRef.current) window.clearTimeout(copiedIdTimerRef.current);
    copiedIdTimerRef.current = window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleCopyGiftCode = (code: string) => {
    playVoucherCopySound();
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedGiftCode(true);
    if (copiedGiftTimerRef.current) window.clearTimeout(copiedGiftTimerRef.current);
    copiedGiftTimerRef.current = window.setTimeout(() => setCopiedGiftCode(false), 1800);
  };

  const totalUnitCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className={`${drawerClosing ? 'animate-fade-out' : 'animate-fade-in'} fixed inset-0 bg-[#071A3B]/60 backdrop-blur-[2px]`}
        onClick={handleResetAndClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Shopping cart and checkout"
        className={`${drawerClosing ? 'animate-drawer-out' : 'animate-drawer-in'} relative z-10 w-full max-w-2xl bg-white h-dvh shadow-2xl flex flex-col border-l border-slate-200 overflow-hidden`}
      >
        {/* Drawer Header */}
        <div className="bg-gradient-to-r from-[#F1F5F9] via-[#F5F8FC] to-[#EEF4FF] border-b border-slate-200 shrink-0">
          <div className="px-4 sm:px-6 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 sm:py-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {step === 'checkout' && !submitting && (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setStep('cart');
                  }}
                  aria-label="Back to cart"
                  className="motion-press w-9 h-9 -ml-1.5 rounded-lg text-[#64748B] hover:text-[#101828] hover:bg-white inline-flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              {step === 'cart' && (
                <span
                  className={`relative w-9 h-9 rounded-xl flex items-center justify-center border transition-all duration-200 shadow-sm shrink-0 ${
                    cartPulsing
                      ? 'bg-[#071A3B] border-[#00CFFF] text-[#00CFFF] shadow-[0_0_16px_rgba(0,207,255,0.4)]'
                      : 'bg-gradient-to-br from-[#071A3D] to-[#0E326E] border-[#16366E] text-white'
                  }`}
                >
                  {cartPulsing && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-1.5 rounded-xl bg-[#00CFFF]/25 ring-1 ring-[#00CFFF]/55 animate-cart-pulse-ring"
                    />
                  )}
                  <AnimatedCartIcon
                    className="w-[18px] h-[18px]"
                    pulsing={cartPulsing}
                    hasItems={totalUnitCount > 0}
                    accentColor="#00CFFF"
                  />
                </span>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#071A3B] truncate">
                    {step === 'cart' && t(language, 'cart.title')}
                    {step === 'checkout' && 'Delivery & Payment'}
                    {step === 'receipt' && 'Order Confirmed'}
                  </h2>
                  {step === 'cart' && totalUnitCount > 0 && (
                    <span
                      key={totalUnitCount}
                      className="animate-badge-bounce px-2 py-0.5 rounded-md bg-[#087BFF]/12 border border-[#087BFF]/25 text-[#0866F5] font-mono text-[10.5px] font-bold tabular-nums shrink-0"
                    >
                      {totalUnitCount} {totalUnitCount === 1 ? 'unit' : 'units'}
                    </span>
                  )}
                </div>
                {step === 'cart' && items.length > 0 && (
                  <p className="text-[11px] font-mono text-[#475569] tabular-nums">
                    ৳{subtotal.toLocaleString('en-IN')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {step === 'cart' && items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onClearCart();
                  }}
                  className="motion-press px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#64748B] hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 transition-colors"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={handleResetAndClose}
                disabled={submitting}
                aria-label="Close cart drawer"
                className="motion-press w-9 h-9 rounded-lg text-[#64748B] hover:text-[#101828] hover:bg-white inline-flex items-center justify-center transition-colors disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Step progress shown during checkout/receipt */}
          {step !== 'cart' && (items.length > 0 || step === 'receipt') && (
            <div className="px-5 sm:px-6 pb-3 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider">
                {['01 Cart', '02 Checkout', '03 Confirmed'].map((label, idx) => (
                  <span
                    key={label}
                    className={`transition-colors ${
                      idx === stepIndex
                        ? 'text-[#0866F5]'
                        : idx < stepIndex
                        ? 'text-[#0F766E]'
                        : 'text-slate-400'
                    }`}
                  >
                    {label}
                  </span>
                ))}
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#0866F5] via-[#00B8F4] to-[#0F766E] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform"
                  style={{ transform: `scaleX(${stepBarPct / 100})` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Body Content */}
        {step === 'receipt' && receipt ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
            {/* Multi-Layer Animated Hardware Order Confirmation Hero */}
            <OrderConfirmedHero
              receipt={receipt}
              copiedId={copiedId}
              onCopyOrderId={handleCopyOrderId}
            />

            {/* Auto-Generated A4 PDF Receipt + Tracking QR Ready Card */}
            <div
              className="animate-cart-enter rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-[0_8px_24px_-16px_rgba(7,26,61,0.18)]"
              style={{ animationDelay: '120ms' }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogo size="sm" className="border-slate-200" />
                  <div className="min-w-0">
                    <p className="font-display text-xs sm:text-sm font-bold text-[#071A3B] truncate inline-flex items-center gap-1.5">
                      {generatingPdf && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0866F5]" />}
                      <span>
                        {generatingPdf ? 'Preparing A4 PDF & QR...' : 'Print-Ready A4 Receipt & QR'}
                      </span>
                    </p>
                    <p className="text-[11px] font-mono text-[#475569] truncate">
                      {receiptPdf
                        ? receiptPdf.filename
                        : `Order #${receipt.orderId} · ${receipt.createdAt}`}
                    </p>
                  </div>
                </div>
                {receiptQrUrl ? (
                  <img
                    src={receiptQrUrl}
                    alt={`Tracking QR for ${receipt.orderId}`}
                    className="w-12 h-12 rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                  />
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[#071A3B] border border-slate-200 font-mono text-[10px] font-bold shrink-0">
                    A4 QR
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadReceiptPdf}
                  disabled={generatingPdf}
                  className="h-10 rounded-xl bg-[#071A3B] hover:bg-[#0D2B5E] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  {generatingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#00CFFF]" />
                  )}
                  <span>{generatingPdf ? 'Generating...' : 'Download A4 PDF'}</span>
                </button>
                {receiptPdf ? (
                  <a
                    href={receiptPdf.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 rounded-xl border border-[#0866F5]/30 bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#0866F5] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Preview A4 PDF</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handlePrintA4Sheet}
                    className="h-10 rounded-xl border border-slate-200 bg-white hover:bg-[#F5F8FC] text-[#475569] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print A4 Sheet</span>
                  </button>
                )}
              </div>
            </div>

            {/* Earned Digital Gift Card (when unlocked) */}
            {issuedGiftCard && (
              <DigitalGiftCard
                card={issuedGiftCard}
                copied={copiedGiftCode}
                onCopy={handleCopyGiftCode}
                onDownload={downloadGiftCardPng}
                variant="receipt"
              />
            )}

            <div
              className="animate-cart-enter border border-slate-200 rounded-xl p-4 space-y-1.5 text-xs bg-[#F8FAFC]"
              style={{ animationDelay: '260ms' }}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-[#071A3B] inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#0866F5]" />
                  <span>Recipient &amp; Dispatch Details</span>
                </p>
                <span className="font-mono text-[10px] font-bold text-[#0F766E]">
                  {receipt.district === 'Dhaka Metro' ? '2–3 Days' : '2–4 Days'}
                </span>
              </div>
              <p className="text-[#101828] font-medium">
                {receipt.customerName} · <span className="font-mono">{receipt.phone}</span>
              </p>
              <p className="text-[#475569]">
                {receipt.address}, {receipt.district}
              </p>
              <p className="text-[#475569]">
                Payment: <strong className="text-[#071A3B]">{receipt.paymentMethod}</strong>
              </p>
            </div>

            <div
              className="animate-cart-enter border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden"
              style={{ animationDelay: '320ms' }}
            >
              {receipt.items.map((item) => (
                <div
                  key={`${item.product.id}-${item.variant ?? ''}`}
                  className="p-3.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-[#F8FAFC] border border-slate-200 p-1 shrink-0 flex items-center justify-center overflow-hidden">
                      <HardwareArtwork
                        kind={item.product.artwork}
                        imageUrl={item.product.imageUrl}
                        alt={item.product.name}
                        fit="contain"
                        className="w-full h-full"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-[#071A3B] truncate">{item.product.name}</p>
                      <p className="text-[#64748B] font-mono tabular-nums truncate">
                        {item.product.sku} · Qty {item.quantity} × ৳{item.product.price.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-[#071A3B] shrink-0 tabular-nums">
                    ৳{(item.product.price * item.quantity).toLocaleString('en-IN')}
                  </span>
                </div>
              ))}
              <div className="p-3.5 bg-[#F5F8FC] space-y-1.5 text-xs">
                <div className="flex justify-between text-[#64748B]">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    ৳{receipt.subtotal.toLocaleString('en-IN')}
                  </span>
                </div>
                {receipt.discount > 0 && (
                  <>
                    {receipt.discount - (receipt.rewardDiscount ?? 0) > 0 && (
                      <div className="flex justify-between text-emerald-700 font-medium">
                        <span>Discount ({receipt.couponCode || 'Promo'})</span>
                        <span className="font-mono tabular-nums">
                          -৳{(receipt.discount - (receipt.rewardDiscount ?? 0)).toLocaleString('en-IN')}
                        </span>
                      </div>
                    )}
                    {(receipt.rewardDiscount ?? 0) > 0 && (
                      <div className="flex justify-between text-[#0866F5] font-medium">
                        <span>Reward Points (-{receipt.rewardPointsRedeemed ?? 0} pts)</span>
                        <span className="font-mono tabular-nums">
                          -৳{(receipt.rewardDiscount ?? 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                    )}
                  </>
                )}
                <div className="flex justify-between text-[#64748B]">
                  <span>Delivery ({receipt.district})</span>
                  <span className="font-mono tabular-nums">
                    ৳{receipt.deliveryFee}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-bold text-[#071A3B] pt-1.5 border-t border-slate-200">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">
                    ৳{receipt.total.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            <div
              className="animate-cart-enter grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              style={{ animationDelay: '380ms' }}
            >
              {onTrackOrder && (
                <button
                  type="button"
                  onClick={() => {
                    const id = receipt.orderId;
                    handleResetAndClose();
                    onTrackOrder(id);
                  }}
                  className="group w-full h-11 rounded-xl bg-[#0866F5] hover:bg-[#0654CC] border border-[#0866F5] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Radio className="w-4 h-4 text-[#2DD4BF] animate-pulse" />
                  <span>Track Order Live</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleResetAndClose}
                className="w-full h-11 rounded-xl bg-[#071A3B] hover:bg-[#0D2B5E] border border-[#071A3B] text-white text-sm font-semibold transition-colors"
              >
                Continue Shopping
              </button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-10 bg-white">
            <div className="relative mb-5 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="w-28 h-28 rounded-full bg-[#F8FAFC] border border-slate-200/90"
              />
              <div className="absolute inset-0 flex items-center justify-center">
                <svg
                  viewBox="0 0 96 96"
                  className="w-16 h-16"
                  fill="none"
                  aria-hidden="true"
                >
                  <ellipse cx="49" cy="79" rx="22" ry="3.2" fill="#071A3B" fillOpacity="0.08" />
                  <path
                    d="M27.5 31.5H74.5L68.8 55.2C68.2 57.7 66 59.5 63.4 59.5H36.6C33.9 59.5 31.7 57.6 31.2 55L27.5 31.5Z"
                    fill="#EFF6FF"
                  />
                  <path
                    d="M14 20.5H23.2C24.8 20.5 26.2 21.6 26.5 23.2L31.4 54.4C31.9 57.3 34.4 59.5 37.3 59.5H63.5C66.2 59.5 68.5 57.7 69.2 55.1L74.8 33.4C75.3 31.4 73.8 29.5 71.7 29.5H27.8"
                    stroke="#071A3B"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="38" cy="70.5" r="5.5" fill="#FFFFFF" stroke="#071A3B" strokeWidth="2.6" />
                  <circle cx="38" cy="70.5" r="1.9" fill="#0866F5" />
                  <circle cx="62" cy="70.5" r="5.5" fill="#FFFFFF" stroke="#071A3B" strokeWidth="2.6" />
                  <circle cx="62" cy="70.5" r="1.9" fill="#0866F5" />
                </svg>
              </div>
            </div>

            <h3 className="font-display text-lg font-bold text-[#071A3B]">
              Your cart is empty
            </h3>
          </div>
        ) : step === 'cart' ? (
          <>
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-2.5 sm:space-y-3 bg-[#F8FAFC]/65">
              {/* Complete Kit Bundle (-8%) Progress Indicator */}
              {kitSlotsFilled > 0 && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 transition-colors ${
                    hasCompleteKitBundle
                      ? 'bg-emerald-50/90 border-emerald-200'
                      : 'bg-white border-slate-200/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className={`text-[11px] font-bold ${
                        hasCompleteKitBundle ? 'text-emerald-800' : 'text-[#071A3B]'
                      }`}
                    >
                      {hasCompleteKitBundle
                        ? '8% Kit Bundle unlocked!'
                        : `Add ${4 - kitSlotsFilled} more part type${4 - kitSlotsFilled === 1 ? '' : 's'} for 8% off`}
                    </span>
                    <span className="font-mono text-[10.5px] font-bold tabular-nums text-[#0866F5]">
                      {kitSlotsFilled}/4
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden mb-2">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        hasCompleteKitBundle ? 'bg-emerald-500' : 'bg-[#0866F5]'
                      }`}
                      style={{ width: `${(kitSlotsFilled / 4) * 100}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {kitBundleSlots.map((slot) => (
                      <span
                        key={slot.label}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                          slot.filled
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-[#F8FAFC] border-slate-200 text-[#64748B]'
                        }`}
                      >
                        {slot.filled && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        <span>{slot.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2.5 sm:space-y-3">
                {items.map((item, idx) => {
                  const outOfStock = item.product.stock <= 0;
                  const totalForProd = cartQtyByProductId.get(item.product.id) ?? item.quantity;
                  const overStock = !outOfStock && totalForProd > item.product.stock;
                  const atStockLimit = outOfStock || totalForProd >= item.product.stock;
                  return (
                    <div
                      key={`${item.product.id}-${item.variant ?? ''}`}
                      style={{ animationDelay: `${Math.min(idx * 45, 220)}ms` }}
                      className="animate-cart-enter group rounded-2xl border border-slate-200/90 hover:border-[#087BFF]/45 bg-white p-3 sm:p-4 shadow-[0_4px_14px_-8px_rgba(7,26,61,0.08)] hover:shadow-[0_12px_24px_-12px_rgba(8,123,255,0.16)] transition-all duration-200 flex gap-3 sm:gap-4"
                    >
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[#F5F8FC] border border-slate-200/80 p-1.5 sm:p-2 shrink-0 flex items-center justify-center overflow-hidden">
                        <HardwareArtwork
                          kind={item.product.artwork}
                          imageUrl={item.product.imageUrl}
                          alt={item.product.name}
                          fit="contain"
                          className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#087BFF]">
                              {item.product.sku}
                            </p>
                            <h3 className="font-display text-[13.5px] font-bold text-[#071A3B] leading-snug line-clamp-2 mt-0.5">
                              {item.product.name}
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.product.id, item.variant)}
                            aria-label={`Remove ${item.product.name}`}
                            className="group/del motion-press text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg p-2 shrink-0 transition-colors"
                          >
                            <Trash2 className="w-4 h-4 animate-trash-nudge" />
                          </button>
                        </div>
                        {item.variant && (
                          <p className="text-[11px] text-[#64748B] mt-0.5">{item.variant}</p>
                        )}
                        {outOfStock && (
                          <p className="text-[11px] text-red-600 font-semibold mt-0.5">
                            Out of Stock — remove to checkout
                          </p>
                        )}
                        {overStock && (
                          <p className="text-[11px] text-red-600 font-semibold mt-0.5">
                            Only {item.product.stock} in stock — reduce quantity
                          </p>
                        )}

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center border border-slate-200 rounded-xl bg-[#F5F8FC] h-9 sm:h-8 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.product.id, item.variant, -1)}
                              aria-label="Decrease item quantity"
                              className="motion-press w-8 sm:w-7 h-full flex items-center justify-center text-[#475569] hover:text-[#071A3D] hover:bg-white transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                            </button>
                            <span
                              key={item.quantity}
                              className="animate-qty-pop w-7 text-center text-xs font-mono font-bold text-[#071A3D] tabular-nums"
                            >
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={atStockLimit}
                              onClick={() => onUpdateQty(item.product.id, item.variant, 1)}
                              aria-label="Increase item quantity"
                              className="motion-press w-8 sm:w-7 h-full flex items-center justify-center text-[#475569] hover:text-[#071A3D] hover:bg-white transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                            >
                              <Plus className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                            </button>
                          </div>

                          <div className="text-right">
                            {getBulkDiscountPercent(item.quantity) > 0 ? (
                              <>
                                <span
                                  key={`bulk-${item.quantity}`}
                                  className="animate-price-flash font-mono text-sm font-extrabold text-emerald-700 tabular-nums block leading-tight"
                                >
                                  ৳{(getBulkUnitPrice(item.product.price, item.quantity) * item.quantity).toLocaleString('en-IN')}
                                </span>
                                <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                  ৳{getBulkUnitPrice(item.product.price, item.quantity).toLocaleString('en-IN')}/ea (-{getBulkDiscountPercent(item.quantity)}%)
                                </span>
                              </>
                            ) : (
                              <>
                                <span
                                  key={`std-${item.quantity}`}
                                  className="animate-price-flash font-mono text-sm font-extrabold text-[#071A3B] tabular-nums block leading-tight"
                                >
                                  ৳{(item.product.price * item.quantity).toLocaleString('en-IN')}
                                </span>
                                {item.quantity > 1 && (
                                  <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                    ৳{item.product.price.toLocaleString('en-IN')} each
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Minimal Promo Code Input */}
              <div className="pt-1">
                {effectivePromo ? (
                  <div className="animate-pop-in flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2 text-xs">
                    <span className="text-emerald-800 font-medium">
                      <strong className="font-mono">{effectivePromo.code}</strong> (
                      {effectivePromo.discountType === 'percent'
                        ? `-${effectivePromo.discountValue}%`
                        : `-৳${effectivePromo.discountValue.toLocaleString('en-IN')}`}
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => onApplyCoupon(null)}
                      className="text-emerald-800 hover:underline font-semibold"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleCouponSubmit} className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder="Promo code"
                      className="flex-1 min-w-0 h-10 sm:h-9 px-3 rounded-lg border border-slate-200 bg-white text-base sm:text-xs font-mono uppercase placeholder:normal-case placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[#0866F5]"
                    />
                    <button
                      type="submit"
                      disabled={checkingCoupon}
                      className="motion-press h-10 sm:h-9 px-4 sm:px-3.5 rounded-lg bg-[#071A3B] text-white text-xs font-semibold hover:bg-[#0866F5] disabled:opacity-50 transition-colors shrink-0"
                    >
                      {checkingCoupon ? '...' : 'Apply'}
                    </button>
                  </form>
                )}
                {couponError && <p className="text-xs text-red-600 mt-1.5">{couponError}</p>}

                {/* Compact Gift Card Credit Toggle (when eligible) */}
                {unredeemedGiftCards.length > 0 && (
                  <div className="mt-2">
                    {activeGiftCard ? (
                      <div className="animate-pop-in flex items-center justify-between bg-[#071A3B] text-white rounded-xl px-3.5 py-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <Gift className="w-3.5 h-3.5 text-[#00CFFF] shrink-0" />
                          <span className="truncate font-mono">
                            {activeGiftCard.code} (-৳{promoOrGiftDiscount.toLocaleString('en-IN')})
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setSelectedGiftCardCode(null);
                          }}
                          className="text-sky-300 hover:underline font-semibold shrink-0 ml-2"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playSuccessSound();
                          if (effectivePromo) onApplyCoupon(null);
                          setSelectedGiftCardCode(unredeemedGiftCards[0].code);
                        }}
                        className="w-full rounded-xl bg-white border border-slate-200 hover:border-[#0866F5] px-3 py-2 flex items-center justify-between text-xs text-[#071A3B] transition-colors"
                      >
                        <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                          <Gift className="w-3.5 h-3.5 text-[#0866F5] shrink-0" />
                          <span>Gift Card ({unredeemedGiftCards[0].code})</span>
                        </span>
                        <span className="font-mono font-bold text-[#0866F5] shrink-0">
                          -৳{unredeemedGiftCards[0].value}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Compact Reward Points Toggle (only when redeemable) */}
                {user && maxRedeemableRewardPoints >= MIN_REWARD_REDEEM_POINTS && (
                  <div className="mt-2 rounded-xl border border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#071A3B]">
                      <Coins className="w-3.5 h-3.5 text-[#0866F5]" />
                      <span>{availableRewardPoints.toLocaleString('en-IN')} pts</span>
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={appliedRewardPoints <= 0}
                        onClick={() => {
                          playTapSound();
                          setRedeemedRewardPoints((prev) => Math.max(0, prev - 100));
                        }}
                        aria-label="Decrease redeemed points by 100"
                        className="w-8 h-8 sm:w-6 sm:h-6 rounded-md border border-slate-200 bg-[#F5F8FC] hover:bg-slate-200 text-[#071A3D] font-mono text-xs font-bold disabled:opacity-35"
                      >
                        -
                      </button>
                      <span className="font-mono text-xs font-bold text-[#071A3B] tabular-nums min-w-[3.2rem] text-center">
                        {appliedRewardPoints > 0 ? `-৳${rewardDiscount}` : '0 pts'}
                      </span>
                      <button
                        type="button"
                        disabled={appliedRewardPoints + 100 > maxRedeemableRewardPoints}
                        onClick={() => {
                          playTapSound();
                          setRedeemedRewardPoints((prev) =>
                            Math.min(maxRedeemableRewardPoints, prev + 100)
                          );
                        }}
                        aria-label="Increase redeemed points by 100"
                        className="w-8 h-8 sm:w-6 sm:h-6 rounded-md border border-slate-200 bg-[#F5F8FC] hover:bg-slate-200 text-[#071A3D] font-mono text-xs font-bold disabled:opacity-35"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Minimal Cart Footer Summary */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-[#F5F8FC] space-y-3 shrink-0">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-[#64748B]">
                  <span>{t(language, 'cart.subtotal')}</span>
                  <span className="font-mono tabular-nums text-[#101828]">
                    ৳{subtotal.toLocaleString('en-IN')}
                  </span>
                </div>
                {bulkDiscount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>{t(language, 'cart.bulkSavings')}</span>
                    <span className="font-mono tabular-nums">
                      -৳{bulkDiscount.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                {kitBundleDiscount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Bundle (-8%)</span>
                    <span className="font-mono tabular-nums">
                      -৳{kitBundleDiscount.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                {cappedPromoOrGiftDiscount > 0 && effectivePromo && (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Promo ({effectivePromo.code})</span>
                    <span className="font-mono tabular-nums">
                      -৳{cappedPromoOrGiftDiscount.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                {cappedPromoOrGiftDiscount > 0 && activeGiftCard && (
                  <div className="flex justify-between text-[#0866F5] font-semibold">
                    <span>Gift Card</span>
                    <span className="font-mono tabular-nums">
                      -৳{cappedPromoOrGiftDiscount.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                {rewardDiscount > 0 && (
                  <div className="flex justify-between text-[#0866F5] font-semibold">
                    <span>Points (-{appliedRewardPoints})</span>
                    <span className="font-mono tabular-nums">
                      -৳{rewardDiscount.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#64748B]">
                  <span>Delivery</span>
                  <span className="font-mono tabular-nums text-[#101828]">
                    ৳{deliveryFee}
                  </span>
                </div>
                <div className="flex justify-between text-base font-bold text-[#071A3B] pt-2 border-t border-slate-200">
                  <span>{t(language, 'cart.total')}</span>
                  <span className="font-mono tabular-nums">৳{total.toLocaleString('en-IN')}</span>
                </div>
                {discount > 0 && (
                  <p className="text-[11px] font-semibold text-emerald-700 text-right tabular-nums">
                    You save ৳{discount.toLocaleString('en-IN')} on this order
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={hasStockConflictInCart}
                onClick={() => {
                  playTapSound();
                  setStep('checkout');
                }}
                className="motion-press cta-sheen group w-full h-11 rounded-xl bg-[#0866F5] hover:bg-[#0866F5]/90 border border-[#0866F5] hover:border-[#1685FF] text-white transition-all disabled:bg-slate-300 disabled:border-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <span>
                  {hasOutOfStockInCart
                    ? 'Remove Out-of-Stock Items'
                    : hasStockConflictInCart
                    ? 'Adjust Exceeding Quantities'
                    : 'Proceed to Checkout'}
                </span>
                {!hasStockConflictInCart && (
                  <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                )}
              </button>
              <div className="flex items-center justify-center gap-3 text-[10.5px] font-medium text-[#64748B] pt-0.5">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Genuine parts
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Truck className="w-3.5 h-3.5 text-[#0866F5] shrink-0" />
                  Fast BD delivery
                </span>
              </div>
            </div>
          </>
        ) : !user ? (
          /* Sign-In Gate Before Ordering */
          <div className="animate-pop-in flex-1 flex flex-col items-center justify-center p-7 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-[#EFF6FF] border border-blue-200 text-[#0866F5] flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-xs">
              <h3 className="font-display text-lg font-bold text-[#071A3B]">
                Sign In to Place Order
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                Sign in to save your order receipt and track delivery.
              </p>
            </div>
            <div className="w-full max-w-xs space-y-2.5 pt-2">
              <button
                type="button"
                onClick={onOpenAuth}
                className="w-full h-11 rounded-xl bg-[#0866F5] hover:bg-[#0654CC] text-white transition-colors text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In / Create Account</span>
              </button>
              <button
                type="button"
                onClick={() => setStep('cart')}
                className="w-full h-10 rounded-xl bg-white hover:bg-[#F5F8FC] text-[#071A3B] border border-slate-200 transition-colors text-xs font-semibold"
              >
                Back to Cart
              </button>
            </div>
          </div>
        ) : (
          /* Bangladesh Pre-Order Checkout Step + Embedded Verification Sequence Overlay */
          <form onSubmit={handlePlaceOrder} className="relative flex-1 flex flex-col overflow-hidden">
            {submitting && (
              <OrderSubmittingStage
                pendingOrderId={pendingOrderId}
                stages={DISPATCH_STAGES}
                activeStageIdx={dispatchStageIdx}
              />
            )}

            <div className="animate-slide-down flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 sm:space-y-4 bg-[#FAFBFD]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="chk-name" className="block text-xs font-semibold text-[#101828] mb-1">
                    Full Name
                  </label>
                  <input
                    id="chk-name"
                    type="text"
                    required
                    maxLength={120}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Full name"
                    className="w-full h-11 sm:h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0866F5] transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="chk-phone" className="block text-xs font-semibold text-[#101828] mb-1">
                    Mobile Number
                  </label>
                  <input
                    id="chk-phone"
                    type="tel"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full h-11 sm:h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0866F5] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="chk-district" className="block text-xs font-semibold text-[#101828] mb-1">
                  Zone &amp; Courier
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    id="chk-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-slate-200 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0866F5] transition-colors"
                  >
                    {BD_DELIVERY_ZONES.map((z) => (
                      <option key={z.id} value={z.name}>
                        {z.name} (৳{z.fee})
                      </option>
                    ))}
                  </select>
                  <select
                    value={courierPartner}
                    onChange={(e) => setCourierPartner(e.target.value as CourierPartner)}
                    aria-label="Courier Partner"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-slate-200 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0866F5] transition-colors"
                  >
                    {COURIER_PARTNERS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="chk-address" className="block text-xs font-semibold text-[#101828]">
                    Delivery Address
                  </label>
                  <button
                    type="button"
                    disabled={detectingLocation}
                    onClick={async () => {
                      playTapSound();
                      setDetectingLocation(true);
                      setLocationNote('');
                      try {
                        const res = await trackVisitorVisit(
                          user
                            ? {
                                uid: user.uid,
                                email: user.email,
                                phoneNumber: user.phoneNumber,
                                displayName: user.displayName,
                              }
                            : null,
                          { force: true, requestGps: true }
                        );
                        if (res.area && res.area !== 'Unknown Area') {
                          const detectedArea = res.area;
                          setAddress((prev) => {
                            const trimmed = prev.trim();
                            if (!trimmed) return detectedArea;
                            if (trimmed.toLowerCase().includes(detectedArea.toLowerCase())) {
                              return trimmed;
                            }
                            return `${trimmed} (${detectedArea})`;
                          });
                          const lower = res.area.toLowerCase();
                          if (lower.includes('dhaka') && !lower.includes('savar') && !lower.includes('gazipur')) {
                            setDistrict('Dhaka Metro');
                          } else if (lower.includes('chattogram') || lower.includes('chittagong')) {
                            setDistrict('Chattogram');
                          } else if (lower.includes('sylhet')) {
                            setDistrict('Sylhet');
                          } else if (lower.includes('rajshahi')) {
                            setDistrict('Rajshahi');
                          } else if (lower.includes('khulna')) {
                            setDistrict('Khulna');
                          } else if (lower.includes('gazipur') || lower.includes('savar')) {
                            setDistrict('Gazipur / Savar');
                          }
                          setLocationNote(`Detected: ${res.area}`);
                        } else {
                          setLocationNote('Enter your address manually.');
                        }
                      } catch {
                        setLocationNote('Enter your address manually.');
                      } finally {
                        setDetectingLocation(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0866F5] hover:underline disabled:opacity-60 whitespace-nowrap"
                  >
                    <LocateFixed className={`w-3 h-3 ${detectingLocation ? 'animate-spin' : ''}`} />
                    <span>{detectingLocation ? 'Detecting...' : 'Detect Area'}</span>
                  </button>
                </div>
                <textarea
                  id="chk-address"
                  required
                  rows={2}
                  maxLength={300}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House, Road, Area / Campus Hall"
                  className="w-full p-3 rounded-lg border border-slate-200 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0866F5] transition-colors"
                />
                {locationNote && (
                  <p className="mt-1 text-[11px] text-[#0F766E]">{locationNote}</p>
                )}
              </div>

              <div>
                <p className="block text-xs font-semibold text-[#101828] mb-2">Payment Method</p>
                <div className="grid grid-cols-2 gap-2">
                  {['Cash on Delivery', 'bKash', 'Nagad', 'Card / SSLCommerz'].map((method) => {
                    const selected = paymentMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setPaymentMethod(method);
                        }}
                        className={`motion-press px-3 py-2.5 rounded-lg border text-xs font-semibold text-left transition-all flex items-center justify-between gap-2 ${
                          selected
                            ? 'bg-[#071A3B] border-[#071A3B] text-white'
                            : 'bg-white border-slate-200 text-[#101828] hover:border-[#0866F5]/55'
                        }`}
                      >
                        <span className="truncate">{method}</span>
                        {selected && (
                          <span className="w-2 h-2 rounded-full bg-[#2DD4BF] animate-icon-pop shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(paymentMethod === 'bKash' || paymentMethod === 'Nagad') && (
                <div className="animate-pop-in rounded-xl bg-[#EFF6FF] border border-blue-200 px-3.5 py-2.5 text-xs text-[#475569]">
                  Send <strong className="font-mono text-[#071A3B]">৳{total.toLocaleString('en-IN')}</strong> to{' '}
                  <strong className="font-mono text-[#0866F5]">+880 1624-987366</strong> and enter TxID below.
                </div>
              )}

              <div>
                <label htmlFor="chk-notes" className="block text-xs font-semibold text-[#101828] mb-1">
                  {paymentMethod === 'bKash' || paymentMethod === 'Nagad'
                    ? `${paymentMethod} TxID / Note (Optional)`
                    : 'Order Note (Optional)'}
                </label>
                <input
                  id="chk-notes"
                  type="text"
                  maxLength={300}
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder={
                    paymentMethod === 'bKash' || paymentMethod === 'Nagad'
                      ? 'Transaction ID'
                      : 'Delivery time or landmark'
                  }
                  className="w-full h-11 sm:h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-[#0866F5]"
                />
              </div>
            </div>

            <div className="p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white space-y-3 shrink-0">
              {checkoutError && (
                <p className="animate-pop-in text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {checkoutError}
                </p>
              )}
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-[#64748B]">
                  <span>Items ({totalUnitCount})</span>
                  <span className="font-mono tabular-nums text-[#101828]">
                    ৳{subtotal.toLocaleString('en-IN')}
                  </span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      -৳{discount.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#64748B]">
                  <span>Delivery ({courierPartner})</span>
                  <span className="font-mono tabular-nums text-[#101828]">৳{deliveryFee}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-[#071A3B] pt-1.5 border-t border-slate-200">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">৳{total.toLocaleString('en-IN')}</span>
                </div>
                {discount > 0 && (
                  <p className="text-[11px] font-semibold text-emerald-700 text-right tabular-nums">
                    Total savings: ৳{discount.toLocaleString('en-IN')}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={submitting || hasStockConflictInCart}
                className="motion-press cta-sheen group w-full h-11 rounded-xl bg-[#0866F5] hover:bg-[#0866F5]/90 border border-[#0866F5] hover:border-[#1685FF] text-white transition-all disabled:opacity-60 disabled:cursor-not-allowed text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <span>
                  {submitting
                    ? 'Confirming Order...'
                    : `Confirm Order · ৳${total.toLocaleString('en-IN')}`}
                </span>
                {!submitting && (
                  <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                )}
              </button>
              <p className="text-center text-[10.5px] font-medium text-[#64748B] flex items-center justify-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Cash on Delivery &amp; verified Dhaka dispatch</span>
              </p>
            </div>
          </form>
        )}
      </aside>
      <PrintReceiptSheet receipt={receipt} qrDataUrl={receiptQrUrl} />
    </div>
  );
};
