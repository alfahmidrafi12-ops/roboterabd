import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Gift,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  MIN_REWARD_REDEEM_POINTS,
  REWARD_BDT_PER_100_POINTS,
  calculateRewardValueBdt,
  cancelCustomerOrderInFirestore,
  extractReadableOrderError,
  getRewardTierName,
  isPrimaryAdminUser,
  resendVerificationEmail,
  resetUserPassword,
  signInAdminWithGoogle,
  signInWithEmail,
  signOutAdmin,
  signUpWithEmail,
  subscribeCustomerRewardBalance,
  subscribeMyAdminRecord,
  subscribeUserOrders,
} from '../lib/firebase';
import { downloadGiftCardPng } from '../lib/giftCard';
import { getLoyaltyTierMeta } from '../lib/loyalty';
import {
  buildOrderReceiptPdf,
  storedOrderToReceipt,
  triggerPdfDownload,
} from '../lib/receiptPdf';
import { playErrorSound, playTapSound, playVoucherCopySound } from '../lib/sound';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import {
  AdminUser,
  CustomerRewardBalance,
  GiftCardReward,
  OrderStatus,
  Product,
  StoredOrder,
} from '../types/store';
import { DigitalGiftCard } from './DigitalGiftCard';
import { HardwareArtwork } from './HardwareArtwork';
import { RewardDashboard } from './RewardDashboard';
import { BrandLogo } from './BrandLogo';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthModalProps {
  isOpen: boolean;
  user: User | null;
  giftCards?: GiftCardReward[];
  products?: Product[];
  rewardBalance?: CustomerRewardBalance | null;
  onClose: () => void;
  onOpenAdmin: () => void;
  onTrackOrder?: (orderId: string) => void;
}

const ORDER_STATUS_BADGE: Record<OrderStatus, string> = {
  Pending: 'bg-amber-100 text-amber-900 border-amber-300',
  Confirmed: 'bg-blue-100 text-[#071A3B] border-blue-300',
  Shipped: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  Delivered: 'bg-teal-100 text-[#0F766E] border-teal-300',
  Cancelled: 'bg-red-100 text-red-800 border-red-300',
};

function formatOrderDate(ts: unknown): string {
  if (!ts) return 'Processing date...';
  if (typeof ts === 'object' && ts !== null) {
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('en-BD', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      });
    }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return new Date((ts as { seconds: number }).seconds * 1000).toLocaleString('en-BD', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      });
    }
  }
  return 'Recent order';
}

export function formatAuthErrorMessage(err: unknown): string {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = `${rawCode} ${err instanceof Error ? err.message : String(err)}`;
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  const projectId = firebaseConfig.projectId || 'your Firebase project';

  if (msg.includes('auth/unauthorized-domain')) {
    return `Domain "${host}" is not authorized yet. In Firebase Console (${projectId}) → Authentication → Settings → Authorized domains, add "${host}".`;
  }
  if (msg.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (msg.includes('auth/popup-closed-by-user') || msg.includes('auth/cancelled-popup-request')) {
    return 'Google sign-in popup was closed before finishing. Please try again.';
  }
  if (msg.includes('auth/network-request-failed')) {
    return 'Network error while connecting to authentication service. Check your connection and try again.';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Incorrect email or password. Please try again.';
  }
  if (msg.includes('auth/user-not-found')) {
    return 'No account found with this email. Switch to Create Account to register.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Too many login attempts. Please wait a few minutes and try again.';
  }
  return err instanceof Error ? err.message : String(err);
}

function getUserInitials(user: User): string {
  const source =
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    user.phoneNumber?.replace(/\D/g, '').slice(-2) ||
    'RB';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  user,
  giftCards,
  products = [],
  rewardBalance: externalRewardBalance,
  onClose,
  onOpenAdmin,
  onTrackOrder,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [profileTab, setProfileTab] = useState<'account' | 'rewards' | 'orders' | 'gifts'>('account');
  const [localGiftCards, setLocalGiftCards] = useState<GiftCardReward[]>(() =>
    user ? (giftCards ?? []) : []
  );
  const [localRewardBalance, setLocalRewardBalance] = useState<CustomerRewardBalance | null>(
    () => externalRewardBalance ?? null
  );
  const [copiedGiftCode, setCopiedGiftCode] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const copiedGiftTimerRef = useRef<number | null>(null);

  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [termsExpanded, setTermsExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Order History state for signed-in user
  const [userOrders, setUserOrders] = useState<StoredOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [ordersReloadKey, setOrdersReloadKey] = useState(0);
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [myAdminRecord, setMyAdminRecord] = useState<AdminUser | null>(null);

  useEffect(() => {
    return () => {
      if (copiedGiftTimerRef.current) window.clearTimeout(copiedGiftTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      setLocalGiftCards([]);
      return;
    }
    setLocalGiftCards(giftCards ?? []);
  }, [isOpen, giftCards, user?.uid]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const releaseLock = acquireBodyScrollLock();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      releaseLock();
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !user?.uid) {
      setUserOrders([]);
      setOrdersLoading(false);
      setOrdersError('');
      return;
    }

    setOrdersLoading(true);
    setOrdersError('');

    const unsub = subscribeUserOrders(
      user.uid,
      (orders) => {
        setUserOrders(orders);
        setOrdersLoading(false);
      },
      (err) => {
        console.error('Failed to fetch user order history:', err);
        setOrdersError('Unable to load your order history right now. Please try again.');
        setOrdersLoading(false);
      }
    );

    return () => unsub();
  }, [isOpen, user?.uid, ordersReloadKey]);

  useEffect(() => {
    if (externalRewardBalance !== undefined) {
      setLocalRewardBalance(externalRewardBalance);
      return;
    }
    if (!isOpen || !user?.uid) {
      setLocalRewardBalance(null);
      return;
    }
    return subscribeCustomerRewardBalance(
      user.uid,
      (bal) => setLocalRewardBalance(bal),
      () => {}
    );
  }, [isOpen, user?.uid, externalRewardBalance]);

  useEffect(() => {
    if (!isOpen || !user?.uid || isPrimaryAdminUser(user)) {
      setMyAdminRecord(null);
      return;
    }
    return subscribeMyAdminRecord(user, setMyAdminRecord);
  }, [isOpen, user?.uid, user?.email]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  if (!isOpen) return null;

  const isAdmin =
    isPrimaryAdminUser(user) ||
    Boolean(
      user?.email &&
        myAdminRecord?.active === true &&
        myAdminRecord.email.toLowerCase() === user.email.toLowerCase()
    );
  const activeGiftCards = localGiftCards.filter((c) => !c.redeemed);
  const activeGiftCardsCount = activeGiftCards.length;
  const activeGiftValueBdt = activeGiftCards.reduce((sum, c) => sum + (c.value || 0), 0);
  const primaryActiveGiftCard = activeGiftCards[0] ?? null;
  const effectiveRewardBalance = externalRewardBalance ?? localRewardBalance;
  const availableRewardPoints = Math.max(0, effectiveRewardBalance?.availablePoints ?? 0);
  const pendingRewardPoints = Math.max(0, effectiveRewardBalance?.pendingPoints ?? 0);
  const rewardValueBdt = calculateRewardValueBdt(availableRewardPoints);
  const loyaltyTierMeta = getLoyaltyTierMeta(effectiveRewardBalance);
  const LoyaltyTierIcon = loyaltyTierMeta.icon;
  const rewardTierName = loyaltyTierMeta.name || getRewardTierName(Math.max(0, effectiveRewardBalance?.lifetimeEarned ?? 0));
  const rewardCycleSize = MIN_REWARD_REDEEM_POINTS;
  const rewardCyclePoints =
    availableRewardPoints > 0 && availableRewardPoints % rewardCycleSize === 0
      ? rewardCycleSize
      : availableRewardPoints % rewardCycleSize;
  const rewardCyclePct = Math.min(100, Math.round((rewardCyclePoints / rewardCycleSize) * 100));
  const rewardUnlockedBlocks = Math.floor(availableRewardPoints / rewardCycleSize);
  const nonCancelledOrders = userOrders.filter((o) => o.status !== 'Cancelled');
  const deliveredOrdersCount = userOrders.filter((o) => o.status === 'Delivered').length;
  const totalNonCancelledSpend = nonCancelledOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const latestOrder = userOrders[0] ?? null;
  const isVerifiedAccount = Boolean(user?.emailVerified || user?.phoneNumber);
  const memberSinceLabel = user?.metadata?.creationTime
    ? new Date(user.metadata.creationTime).toLocaleDateString('en-BD', {
        month: 'short',
        year: 'numeric',
      })
    : null;

  const handleCopyGiftCode = (code: string) => {
    playVoucherCopySound();
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedGiftCode(code);
    if (copiedGiftTimerRef.current) window.clearTimeout(copiedGiftTimerRef.current);
    copiedGiftTimerRef.current = window.setTimeout(() => setCopiedGiftCode(null), 1800);
  };

  const handleDownloadOrderPdf = async (order: StoredOrder) => {
    playTapSound();
    setDownloadingReceiptId(order.orderId);
    try {
      const receiptModel = storedOrderToReceipt(order, products);
      const { blob, filename } = await buildOrderReceiptPdf(receiptModel);
      triggerPdfDownload(blob, filename);
    } catch (pdfErr) {
      console.error('Failed to build A4 PDF receipt:', pdfErr);
      playErrorSound();
    } finally {
      setDownloadingReceiptId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (mode === 'signup' && !agreedToTerms) {
      playErrorSound();
      setError(
        'Please read and agree to the Terms & Policies (including GPS, location, and telemetry permissions) before creating an account.'
      );
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        setPassword('');
      } else if (mode === 'signup') {
        await signUpWithEmail(fullName, email, password);
        setPassword('');
        setInfo('Account created! A verification link has been sent to your email.');
      } else {
        await resetUserPassword(email);
        setInfo('Password reset link sent to your email address.');
      }
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    if (mode === 'signup' && !agreedToTerms) {
      playErrorSound();
      setError(
        'Please agree to the Terms & Policies (including GPS, location, and telemetry permissions) before creating an account with Google.'
      );
      return;
    }
    setLoading(true);
    try {
      await signInAdminWithGoogle();
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setError('');
    setInfo('');
    try {
      await resendVerificationEmail();
      setInfo('Verification email sent. Check your inbox and refresh after confirming.');
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    }
  };

  const switchMode = (nextMode: 'login' | 'signup' | 'reset') => {
    playTapSound();
    setMode(nextMode);
    setError('');
    setInfo('');
    setShowPassword(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-5">
      <div
        className="animate-fade-in fixed inset-0 bg-[#0F172A]/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {user ? (
        /* ================= LIGHT, SCULPTED & REFINED MEMBER PORTAL ================= */
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your Robotera BD Account"
          className="animate-auth-sheet sm:animate-auth-modal relative z-10 w-full max-w-[56rem] max-h-[92dvh] sm:max-h-[90dvh] bg-[#F8FAFC] rounded-t-[24px] rounded-b-none sm:rounded-[26px] border border-slate-200/90 shadow-[0_32px_80px_-18px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col font-sans"
        >
          {/* Crisp Top Utility & Tab Header */}
          <header className="px-4 pt-4 pb-3 sm:px-7 sm:pt-5 sm:pb-4 bg-white border-b border-slate-200/80 shrink-0 space-y-3 sm:space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo size="xs" className="border-slate-200/90 shrink-0" />
                <div className="min-w-0 flex items-center gap-2 flex-wrap">
                  <h2 className="font-hero text-sm sm:text-base font-extrabold text-[#071A3B] tracking-[-0.02em] truncate">
                    Robotera Member Account
                  </h2>
                  <span
                    title={`Loyalty Level: ${rewardTierName} (${availableRewardPoints.toLocaleString('en-IN')} pts available)`}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold leading-tight shrink-0 ${loyaltyTierMeta.pillClass}`}
                  >
                    <LoyaltyTierIcon className={`w-3 h-3 shrink-0 ${loyaltyTierMeta.iconClass}`} />
                    <span>{rewardTierName}</span>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdmin();
                    }}
                    className="hidden sm:inline-flex motion-press cta-sheen h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#071A3B] to-[#0B2A5E] hover:from-[#0866F5] hover:to-[#0284C7] text-white text-xs font-semibold items-center gap-1.5 shadow-[0_8px_18px_-8px_rgba(7,26,61,0.42)] transition-all whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Admin Console</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => signOutAdmin()}
                  aria-label="Sign out"
                  title="Sign out"
                  className="motion-press h-9 px-2.5 sm:px-3 rounded-xl border border-slate-200/90 hover:border-slate-300 bg-[#F8FAFC] hover:bg-white text-[#475569] hover:text-[#071A3B] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close account dialog"
                  className="h-9 w-9 rounded-xl border border-slate-200/80 bg-[#F8FAFC] hover:bg-slate-100 text-slate-400 hover:text-[#071A3B] inline-flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Tactile Segmented Navigation Track */}
            <nav
              aria-label="Account sections"
              className="p-1 rounded-2xl bg-[#F1F5F9]/90 border border-slate-200/75 flex items-center gap-1 overflow-x-auto no-scrollbar"
            >
              {(
                [
                  { id: 'account', label: 'Overview', icon: UserIcon, count: null },
                  {
                    id: 'rewards',
                    label: 'Rewards',
                    icon: Award,
                    count: availableRewardPoints > 0 ? availableRewardPoints.toLocaleString('en-IN') : null,
                  },
                  {
                    id: 'orders',
                    label: 'Orders',
                    icon: Package,
                    count: userOrders.length > 0 ? String(userOrders.length) : null,
                  },
                  {
                    id: 'gifts',
                    label: 'Gift Cards',
                    icon: Gift,
                    count: activeGiftCardsCount > 0 ? String(activeGiftCardsCount) : null,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = profileTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setProfileTab(tab.id);
                    }}
                    className={`motion-press flex-1 min-w-fit min-h-[38px] py-2 px-3 sm:px-4 rounded-xl text-xs sm:text-[13px] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                      active
                        ? 'bg-white text-[#071A3B] font-semibold shadow-[0_3px_10px_-3px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70'
                        : 'text-[#64748B] hover:text-[#071A3B] hover:bg-white/50 font-medium'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        active ? 'text-[#0866F5]' : 'text-slate-400'
                      }`}
                    />
                    <span>{tab.label}</span>
                    {tab.count !== null && (
                      <span
                        className={`font-mono text-[10.5px] tabular-nums ${
                          active ? 'text-[#0866F5] font-bold' : 'text-slate-400 font-semibold'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </header>

          {/* Main Scrollable Content Canvas */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-6">
            {profileTab === 'account' ? (
              <div className="space-y-5 animate-tab-enter">
                {/* 1. Sculpted Frosted Pearl-Titanium Member Pass Centerpiece */}
                <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-white via-[#F4F8FF] to-[#E6F0FF] border border-blue-200/90 p-5 sm:p-6 shadow-[0_18px_40px_-20px_rgba(8,102,245,0.28)]">
                  {/* Soft Specular Radial Glow + Delicate Architectural Arc Lines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(8,123,255,0.16)_0%,rgba(14,165,233,0.06)_50%,transparent_72%)]"
                  />
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 320 180"
                    className="pointer-events-none absolute right-0 top-0 h-full w-64 opacity-[0.09]"
                    fill="none"
                  >
                    <circle cx="265" cy="35" r="85" stroke="#0866F5" strokeWidth="1.2" />
                    <circle cx="265" cy="35" r="125" stroke="#0866F5" strokeWidth="0.9" strokeDasharray="4 6" />
                    <path d="M 140 165 H 250 L 295 120" stroke="#0F766E" strokeWidth="1.1" />
                  </svg>

                  <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
                    {/* Member Identity Side */}
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="relative shrink-0">
                        {user.photoURL ? (
                          <img
                            src={user.photoURL}
                            alt={user.displayName || 'Member avatar'}
                            referrerPolicy="no-referrer"
                            className="w-15 h-15 rounded-2xl ring-4 ring-white border border-blue-100 object-cover bg-white shadow-[0_10px_24px_-8px_rgba(8,102,245,0.32)]"
                          />
                        ) : (
                          <div className="w-15 h-15 rounded-2xl ring-4 ring-white bg-gradient-to-br from-[#0866F5] to-[#0284C7] flex items-center justify-center font-hero text-lg font-extrabold text-white shadow-[0_10px_24px_-8px_rgba(8,102,245,0.5)]">
                            {getUserInitials(user)}
                          </div>
                        )}
                        {isVerifiedAccount && (
                          <span
                            title="Verified Account"
                            className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#0F766E] text-white ring-2 ring-white flex items-center justify-center shadow-xs"
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-hero text-lg sm:text-[21px] font-extrabold text-[#071A3B] tracking-[-0.02em] truncate">
                            {user.displayName || (user.phoneNumber ? 'Mobile Member' : 'Engineering Account')}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 ${loyaltyTierMeta.passBadgeClass}`}
                          >
                            <LoyaltyTierIcon className={`w-3 h-3 shrink-0 ${loyaltyTierMeta.iconClass}`} />
                            <span>{rewardTierName}</span>
                          </span>
                        </div>

                        <p className="text-xs text-[#475569] truncate">
                          {[user.email, user.phoneNumber].filter(Boolean).join(' · ') || 'Signed-in Member'}
                        </p>

                        <div className="flex items-center gap-2 text-[11px] text-[#64748B] flex-wrap">
                          <span className={isVerifiedAccount ? 'text-[#0F766E] font-semibold' : 'text-[#C2410C] font-semibold'}>
                            {isVerifiedAccount
                              ? user.phoneNumber && !user.email
                                ? 'Verified Mobile'
                                : 'Verified Account'
                              : 'Verification Pending'}
                          </span>
                          {memberSinceLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">Member since {memberSinceLabel}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Reward Credit Summary Side */}
                    <div className="md:min-w-[245px] md:pl-6 md:border-l md:border-blue-200/70 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11.5px] font-semibold text-[#0866F5]">
                          Reward Wallet
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setProfileTab('rewards');
                          }}
                          className="text-[11.5px] font-semibold text-[#0866F5] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Full Ledger</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="font-mono text-2xl sm:text-[30px] font-extrabold text-[#071A3B] tabular-nums leading-none">
                          {availableRewardPoints.toLocaleString('en-IN')}
                        </span>
                        <span className="text-xs font-semibold text-[#475569]">
                          pts (৳{rewardValueBdt.toLocaleString('en-BD', { maximumFractionDigits: 2 })})
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="h-2 w-full rounded-full bg-white/90 border border-blue-200/70 overflow-hidden">
                          <div
                            style={{ width: `${rewardCyclePct}%` }}
                            className="h-full rounded-full bg-gradient-to-r from-[#0866F5] via-[#0EA5E9] to-[#0F766E] transition-all duration-500"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#475569] tabular-nums">
                          <span>
                            {pendingRewardPoints > 0
                              ? `+${pendingRewardPoints.toLocaleString('en-IN')} pts pending`
                              : rewardUnlockedBlocks > 0
                              ? `${rewardUnlockedBlocks}× ৳${REWARD_BDT_PER_100_POINTS} off ready`
                              : `Next ৳${REWARD_BDT_PER_100_POINTS} checkout discount`}
                          </span>
                          <span className="font-mono font-semibold text-[#071A3B]">
                            {rewardCyclePoints}/{rewardCycleSize}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Quick Stat Trio */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setProfileTab('orders');
                    }}
                    className="motion-card group rounded-2xl bg-white border border-slate-200/90 hover:border-[#0866F5]/60 p-4 text-left shadow-[0_6px_18px_-12px_rgba(15,23,42,0.08)] flex items-center justify-between gap-3 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-[#0866F5] flex items-center justify-center shrink-0">
                        <Package className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-medium text-[#64748B]">Orders</p>
                        <p className="font-mono text-lg font-extrabold text-[#071A3B] tabular-nums leading-tight">
                          {ordersLoading ? '...' : userOrders.length}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {deliveredOrdersCount > 0 ? `${deliveredOrdersCount} delivered` : 'Order history'}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-[#0866F5] group-hover:translate-x-0.5 transition-all shrink-0 hidden sm:block" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setProfileTab('orders');
                    }}
                    className="motion-card group rounded-2xl bg-white border border-slate-200/90 hover:border-[#0284C7]/55 p-4 text-left shadow-[0_6px_18px_-12px_rgba(15,23,42,0.08)] flex items-center justify-between gap-3 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 text-[#0284C7] flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-medium text-[#64748B]">Total Spend</p>
                        <p className="font-mono text-lg font-extrabold text-[#071A3B] tabular-nums leading-tight truncate">
                          ৳{totalNonCancelledSpend.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {nonCancelledOrders.length} {nonCancelledOrders.length === 1 ? 'order' : 'orders'}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-[#0284C7] group-hover:translate-x-0.5 transition-all shrink-0 hidden sm:block" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setProfileTab('gifts');
                    }}
                    className="col-span-2 sm:col-span-1 motion-card group rounded-2xl bg-white border border-slate-200/90 hover:border-[#0F766E]/60 p-4 text-left shadow-[0_6px_18px_-12px_rgba(15,23,42,0.08)] flex items-center justify-between gap-3 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 text-[#0F766E] flex items-center justify-center shrink-0">
                        <Gift className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-medium text-[#64748B]">Gift Cards</p>
                        <p className="font-mono text-lg font-extrabold text-[#071A3B] tabular-nums leading-tight">
                          {activeGiftCardsCount} active
                        </p>
                        <p className="text-[11px] font-mono text-[#0F766E] tabular-nums truncate">
                          ৳{activeGiftValueBdt.toLocaleString('en-IN')} credit
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-[#0F766E] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                </div>

                {/* 3. Balanced 2-Column Latest Order + Account & Perks */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                  {/* Left 7 cols: Latest Order with Product Thumbnails & Connected Stepper */}
                  <div className="md:col-span-7 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-[#64748B]">Latest Order</h4>
                      {userOrders.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setProfileTab('orders');
                          }}
                          className="text-xs font-semibold text-[#0866F5] hover:underline inline-flex items-center gap-1"
                        >
                          <span>View all ({userOrders.length})</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {ordersLoading ? (
                      <div className="rounded-2xl border border-slate-200/85 bg-white p-6 flex items-center justify-center gap-2.5 text-xs text-[#64748B]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#0866F5]" />
                        <span>Syncing recent orders...</span>
                      </div>
                    ) : latestOrder ? (
                      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-4 shadow-[0_8px_22px_-16px_rgba(15,23,42,0.1)]">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold text-[#0866F5]">
                                #{latestOrder.orderId}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${
                                  ORDER_STATUS_BADGE[latestOrder.status] || ORDER_STATUS_BADGE.Pending
                                }`}
                              >
                                {latestOrder.status}
                              </span>
                            </div>
                            <p className="text-xs text-[#64748B] mt-1">
                              {formatOrderDate(latestOrder.createdAt)} · {latestOrder.district}
                            </p>
                          </div>
                          <span className="font-mono text-base font-extrabold text-[#071A3B] tabular-nums shrink-0">
                            ৳{latestOrder.total.toLocaleString('en-IN')}
                          </span>
                        </div>

                        {/* Connected 4-Node Delivery Stepper */}
                        {latestOrder.status !== 'Cancelled' ? (
                          (() => {
                            const stepIdx =
                              latestOrder.status === 'Delivered'
                                ? 3
                                : latestOrder.status === 'Shipped'
                                ? 2
                                : latestOrder.status === 'Confirmed'
                                ? 1
                                : 0;
                            const steps = ['Placed', 'Confirmed', 'Shipped', 'Delivered'];
                            return (
                              <div className="pt-1 pb-0.5">
                                <div className="relative flex items-center justify-between">
                                  <div
                                    aria-hidden="true"
                                    className="absolute left-2.5 right-2.5 top-2.5 h-0.5 bg-slate-200"
                                  />
                                  <div
                                    aria-hidden="true"
                                    style={{ width: `${(stepIdx / 3) * 100}%` }}
                                    className="absolute left-2.5 top-2.5 h-0.5 bg-[#0F766E] transition-all duration-500 max-w-[calc(100%-1.25rem)]"
                                  />
                                  {steps.map((stepLabel, idx) => {
                                    const completed = idx < stepIdx || (idx === stepIdx && latestOrder.status === 'Delivered');
                                    const active = idx === stepIdx && latestOrder.status !== 'Delivered';
                                    return (
                                      <div key={stepLabel} className="relative z-10 flex flex-col items-center gap-1.5">
                                        <span
                                          className={`w-5 h-5 rounded-full flex items-center justify-center border text-[10px] transition-all ${
                                            completed
                                              ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                              : active
                                              ? 'bg-[#0866F5] border-[#0866F5] text-white ring-4 ring-blue-100'
                                              : 'bg-white border-slate-300 text-slate-400'
                                          }`}
                                        >
                                          {completed ? (
                                            <Check className="w-3 h-3 stroke-[3]" />
                                          ) : (
                                            <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-white' : 'bg-slate-300'}`} />
                                          )}
                                        </span>
                                        <span
                                          className={`text-[9.5px] sm:text-[10.5px] whitespace-nowrap ${
                                            completed || active ? 'text-[#071A3B] font-semibold' : 'text-slate-400'
                                          }`}
                                        >
                                          {stepLabel}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()
                        ) : (
                          <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                            This order was cancelled. Earned loyalty points were reversed automatically.
                          </p>
                        )}

                        {/* Product Preview Rows with Real Hardware Thumbnails */}
                        <div className="rounded-xl bg-[#F8FAFC] border border-slate-100 divide-y divide-slate-100 px-3 text-xs text-[#0F172A]">
                          {latestOrder.items.slice(0, 2).map((item, idx) => {
                            const matchedProd = productById.get(item.productId);
                            return (
                              <div
                                key={`${latestOrder.orderId}-${item.productId}-${idx}`}
                                className="py-2.5 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-9 h-9 rounded-lg bg-white border border-slate-200/80 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                                    <HardwareArtwork
                                      kind={matchedProd?.artwork || 'arduino'}
                                      imageUrl={matchedProd?.imageUrl}
                                      alt={item.name}
                                      fit="contain"
                                      className="w-full h-full"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#071A3B] truncate">
                                      {item.name}
                                    </p>
                                    <p className="text-[11px] text-[#64748B]">
                                      Qty {item.quantity}{item.variant ? ` · ${item.variant}` : ''}
                                    </p>
                                  </div>
                                </div>
                                <span className="font-mono font-semibold tabular-nums text-[#071A3B] shrink-0">
                                  ৳{(item.price * item.quantity).toLocaleString('en-IN')}
                                </span>
                              </div>
                            );
                          })}
                          {latestOrder.items.length > 2 && (
                            <p className="py-2 text-[11px] text-[#64748B]">
                              + {latestOrder.items.length - 2} more{' '}
                              {latestOrder.items.length - 2 === 1 ? 'item' : 'items'}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleDownloadOrderPdf(latestOrder)}
                            disabled={downloadingReceiptId === latestOrder.orderId}
                            className="h-9 px-3 rounded-xl border border-slate-200 hover:border-[#0866F5] bg-white hover:bg-slate-50 text-xs font-semibold text-[#071A3B] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
                          >
                            {downloadingReceiptId === latestOrder.orderId ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0866F5]" />
                            ) : (
                              <Download className="w-3.5 h-3.5 text-[#0866F5]" />
                            )}
                            <span>A4 Receipt PDF</span>
                          </button>
                          {onTrackOrder && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onTrackOrder(latestOrder.orderId);
                              }}
                              className="motion-press h-9 px-3.5 rounded-xl bg-[#071A3B] hover:bg-[#0866F5] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              <span>Track Shipment</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-slate-200/85 bg-white p-5 space-y-3 shadow-[0_8px_22px_-16px_rgba(15,23,42,0.08)]">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#0866F5] shrink-0">
                            <Package className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="font-hero text-sm font-bold text-[#071A3B]">
                              Ready for your first build
                            </p>
                            <p className="text-xs text-[#64748B]">
                              Orders of ৳500+ unlock gift cards; ৳1,000+ earn reward points.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={onClose}
                          className="motion-press h-9 px-4 rounded-xl bg-[#0866F5] hover:bg-[#0654CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <span>Browse Hardware Catalog</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right 5 cols: Active Gift Voucher Quick-Copy + Account Security */}
                  <div className="md:col-span-5 space-y-3.5">
                    {primaryActiveGiftCard && (
                      <div className="rounded-2xl bg-gradient-to-br from-[#F0FDF9] via-white to-[#ECFDF5] border border-teal-200/85 p-4 space-y-2.5 shadow-[0_8px_22px_-16px_rgba(15,118,110,0.22)]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E]">
                            <Gift className="w-3.5 h-3.5 shrink-0" />
                            <span>Ready Gift Voucher</span>
                          </span>
                          <span className="font-mono text-sm font-extrabold text-[#071A3B] tabular-nums">
                            ৳{primaryActiveGiftCard.value.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-white border border-teal-200/70 px-3 py-2">
                          <span className="font-mono text-xs font-bold text-[#071A3B] tracking-wider truncate">
                            {primaryActiveGiftCard.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyGiftCode(primaryActiveGiftCard.code)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:text-[#071A3B] shrink-0"
                          >
                            {copiedGiftCode === primaryActiveGiftCard.code ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-[#64748B]">Account Security</h4>
                      <div className="rounded-2xl border border-slate-200/90 bg-white px-4 divide-y divide-slate-100 text-[12.5px] shadow-[0_6px_18px_-14px_rgba(15,23,42,0.08)]">
                        <div className="py-3 flex items-center justify-between gap-3">
                          <span className="text-[#64748B] shrink-0">Member</span>
                          <span className="font-semibold text-[#071A3B] text-right truncate">
                            {user.displayName || (user.phoneNumber ? 'Mobile Member' : 'Engineering Account')}
                          </span>
                        </div>

                        <div className="py-3 flex items-center justify-between gap-3">
                          <span className="text-[#64748B] shrink-0">Contact</span>
                          <span className="font-mono text-xs text-[#071A3B] text-right truncate">
                            {[user.email, user.phoneNumber].filter(Boolean).join(' · ') || 'Signed-in Member'}
                          </span>
                        </div>

                        <div className="py-3 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[#64748B] shrink-0">Status</span>
                            {isVerifiedAccount ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E]">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {user.phoneNumber && !user.email ? 'Verified Mobile' : 'Verified Account'}
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C]">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Pending Verification</span>
                              </span>
                            )}
                          </div>
                          {Boolean(user.email && !user.emailVerified) && (
                            <button
                              type="button"
                              onClick={handleResendVerification}
                              className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F8FAFC] hover:bg-[#071A3B] hover:text-white border border-slate-200 hover:border-[#071A3B] text-[#071A3B] text-xs font-semibold transition-colors"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>Resend Verification Link</span>
                            </button>
                          )}
                        </div>

                        {memberSinceLabel && (
                          <div className="py-3 flex items-center justify-between gap-3">
                            <span className="text-[#64748B] shrink-0">Member Since</span>
                            <span className="font-mono text-xs text-[#071A3B] tabular-nums">
                              {memberSinceLabel}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAdmin();
                        }}
                        className="sm:hidden motion-press cta-sheen w-full h-10 rounded-xl bg-gradient-to-r from-[#071A3B] to-[#0866F5] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>Open Admin Console</span>
                      </button>
                    )}
                  </div>
                </div>

                {info && (
                  <p className="text-xs text-[#0F766E] bg-teal-50 border border-teal-200 rounded-xl p-3 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{info}</span>
                  </p>
                )}
                {error && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </p>
                )}
              </div>
            ) : profileTab === 'rewards' ? (
              <RewardDashboard user={user} />
            ) : profileTab === 'orders' ? (
              <div className="space-y-4 animate-tab-enter">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-hero text-base font-bold text-[#071A3B]">
                      Order History ({userOrders.length})
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      Synced live for {user.email || user.phoneNumber || 'your account'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOrdersReloadKey((k) => k + 1)}
                    disabled={ordersLoading}
                    className="motion-press h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-[#071A3B] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {ordersError && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-1.5">
                      <p>{ordersError}</p>
                      <button
                        type="button"
                        onClick={() => setOrdersReloadKey((k) => k + 1)}
                        className="font-semibold underline hover:no-underline"
                      >
                        Try again
                      </button>
                    </div>
                  </div>
                )}

                {ordersLoading ? (
                  <div className="py-12 flex flex-col items-center justify-center text-center">
                    <Loader2 className="w-6 h-6 text-[#0866F5] animate-spin mb-2.5" />
                    <p className="text-xs font-medium text-[#475569]">
                      Loading your order history...
                    </p>
                  </div>
                ) : userOrders.length === 0 ? (
                  <div className="py-10 px-4 bg-white rounded-2xl border border-slate-200/85 text-center space-y-2.5">
                    <div className="w-11 h-11 mx-auto rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-center text-[#475569]">
                      <Package className="w-5 h-5" />
                    </div>
                    <p className="font-hero text-sm font-bold text-[#071A3B]">
                      No orders found yet
                    </p>
                    <p className="text-xs text-[#64748B] max-w-xs mx-auto leading-relaxed">
                      Purchases completed while signed in to this account are saved here with live
                      dispatch status.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {userOrders.map((order, orderIdx) => {
                      const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
                      const stepIdx =
                        order.status === 'Delivered'
                          ? 3
                          : order.status === 'Shipped'
                          ? 2
                          : order.status === 'Confirmed'
                          ? 1
                          : 0;
                      return (
                        <div
                          key={order.orderId}
                          style={{ animationDelay: `${Math.min(orderIdx, 8) * 45}ms` }}
                          className="animate-cart-enter rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 space-y-3.5 shadow-[0_6px_18px_-14px_rgba(15,23,42,0.08)] hover:border-slate-300 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-mono text-xs font-bold text-[#0866F5] truncate">
                                  #{order.orderId}
                                </p>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold shrink-0 ${
                                    ORDER_STATUS_BADGE[order.status] || ORDER_STATUS_BADGE.Pending
                                  }`}
                                >
                                  {order.status}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#64748B] inline-flex items-center gap-1 mt-1">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{formatOrderDate(order.createdAt)}</span>
                              </p>
                            </div>
                            <span className="font-mono text-base font-extrabold text-[#071A3B] tabular-nums shrink-0">
                              ৳{order.total.toLocaleString('en-IN')}
                            </span>
                          </div>

                          {order.status !== 'Cancelled' && (
                            <div className="grid grid-cols-4 gap-2">
                              {['Placed', 'Confirmed', 'Shipped', 'Delivered'].map((stepLabel, idx) => {
                                const done = idx <= stepIdx;
                                return (
                                  <div key={stepLabel} className="space-y-1">
                                    <div
                                      className={`h-1.5 rounded-full transition-colors ${
                                        done
                                          ? idx === stepIdx && order.status !== 'Delivered'
                                            ? 'bg-[#0866F5]'
                                            : 'bg-[#0F766E]'
                                          : 'bg-slate-200'
                                      }`}
                                    />
                                    <span
                                      className={`block text-[10px] truncate ${
                                        done ? 'text-[#071A3B] font-semibold' : 'text-slate-400'
                                      }`}
                                    >
                                      {stepLabel}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div className="rounded-xl bg-[#F8FAFC] border border-slate-100 divide-y divide-slate-100 px-3 text-xs text-[#0F172A]">
                            {order.items.slice(0, 3).map((item, idx) => {
                              const matchedProd = productById.get(item.productId);
                              return (
                                <div
                                  key={`${order.orderId}-${item.productId}-${idx}`}
                                  className="py-2 flex items-center justify-between gap-2.5"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-white border border-slate-200/80 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                                      <HardwareArtwork
                                        kind={matchedProd?.artwork || 'arduino'}
                                        imageUrl={matchedProd?.imageUrl}
                                        alt={item.name}
                                        fit="contain"
                                        className="w-full h-full"
                                      />
                                    </div>
                                    <span className="truncate font-medium text-[#071A3B]">
                                      {item.quantity}× {item.name}
                                      {item.variant ? ` (${item.variant})` : ''}
                                    </span>
                                  </div>
                                  <span className="font-mono tabular-nums text-[#475569] shrink-0">
                                    ৳{(item.price * item.quantity).toLocaleString('en-IN')}
                                  </span>
                                </div>
                              );
                            })}
                            {order.items.length > 3 && (
                              <p className="py-1.5 text-[11px] text-[#64748B]">
                                + {order.items.length - 3} more{' '}
                                {order.items.length - 3 === 1 ? 'item' : 'items'}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="text-[11px] text-[#64748B]">
                              <span>
                                {itemCount} {itemCount === 1 ? 'unit' : 'units'} · {order.district}
                              </span>
                              <span className="mx-1">·</span>
                              <span>{order.paymentMethod}</span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
                              {(order.rewardPointsRedeemed ?? 0) > 0 && (
                                <span className="font-mono text-[10.5px] font-bold text-[#0866F5] tabular-nums">
                                  -{order.rewardPointsRedeemed} pts (-৳{order.rewardDiscount ?? 0})
                                </span>
                              )}
                              {order.status === 'Pending' &&
                                (confirmCancelOrderId === order.orderId ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={cancellingOrderId === order.orderId}
                                      onClick={async () => {
                                        playTapSound();
                                        setOrdersError('');
                                        setCancellingOrderId(order.orderId);
                                        try {
                                          await cancelCustomerOrderInFirestore(order.orderId);
                                          setConfirmCancelOrderId(null);
                                        } catch (cancelErr) {
                                          playErrorSound();
                                          setOrdersError(
                                            extractReadableOrderError(cancelErr) ||
                                              'Could not cancel order right now.'
                                          );
                                        } finally {
                                          setCancellingOrderId(null);
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-[11px] font-semibold text-white disabled:opacity-60 transition-colors whitespace-nowrap"
                                    >
                                      {cancellingOrderId === order.orderId ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : null}
                                      <span>Confirm Cancel</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={cancellingOrderId === order.orderId}
                                      onClick={() => {
                                        playTapSound();
                                        setConfirmCancelOrderId(null);
                                      }}
                                      className="min-h-[36px] sm:min-h-0 px-3 sm:px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#475569] transition-colors"
                                    >
                                      Keep
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playTapSound();
                                      setOrdersError('');
                                      setConfirmCancelOrderId(order.orderId);
                                    }}
                                    className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[11px] font-semibold text-red-700 transition-colors whitespace-nowrap"
                                  >
                                    <span>Cancel Order</span>
                                  </button>
                                ))}
                              <button
                                type="button"
                                onClick={() => handleDownloadOrderPdf(order)}
                                disabled={downloadingReceiptId === order.orderId}
                                className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-[#0866F5] text-[11px] font-semibold text-[#071A3B] disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                {downloadingReceiptId === order.orderId ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-[#0866F5]" />
                                ) : (
                                  <Download className="w-3 h-3 text-[#0866F5]" />
                                )}
                                <span>A4 PDF</span>
                              </button>
                              {onTrackOrder && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onTrackOrder(order.orderId);
                                  }}
                                  className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded-lg bg-[#071A3B] hover:bg-[#0866F5] text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
                                >
                                  <span>Track</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4 animate-tab-enter">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <h3 className="font-hero text-base font-bold text-[#071A3B]">
                      Digital Gift Cards ({localGiftCards.length})
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Orders of ৳500+ award ৳3 per ৳100 spent, redeemable anytime in your cart.
                    </p>
                  </div>
                  {activeGiftCardsCount > 0 && (
                    <span className="font-mono text-xs font-bold text-[#0866F5] tabular-nums shrink-0">
                      ৳{activeGiftValueBdt.toLocaleString('en-IN')} active
                    </span>
                  )}
                </div>

                {localGiftCards.length === 0 ? (
                  <div className="py-10 px-4 bg-white rounded-2xl border border-slate-200/85 text-center space-y-2.5 shadow-[0_6px_18px_-14px_rgba(15,23,42,0.08)]">
                    <div className="w-11 h-11 mx-auto rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center text-[#0F766E]">
                      <Gift className="w-5 h-5" />
                    </div>
                    <p className="font-hero text-sm font-bold text-[#071A3B]">
                      No gift cards earned yet
                    </p>
                    <p className="text-xs text-[#64748B] max-w-xs mx-auto leading-relaxed">
                      Place orders of ৳500 or more on Robotera BD to unlock a downloadable
                      digital gift card worth ৳3 per ৳100 spent.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {localGiftCards.map((card) => (
                      <DigitalGiftCard
                        key={card.code}
                        card={card}
                        copied={copiedGiftCode === card.code}
                        onCopy={handleCopyGiftCode}
                        onDownload={downloadGiftCardPng}
                        variant="vault"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ================= CLEAN ARCHITECTURAL LOGIN / SIGNUP PORTAL ================= */
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Account Sign In"
          className="animate-auth-sheet md:animate-auth-modal relative z-10 w-full max-w-full sm:max-w-[26.5rem] md:max-w-[52rem] max-h-[92dvh] sm:max-h-[91dvh] bg-white rounded-t-[24px] rounded-b-none sm:rounded-[24px] md:rounded-2xl border border-slate-200/90 shadow-[0_28px_64px_-16px_rgba(3,10,24,0.48)] overflow-hidden flex flex-col md:flex-row font-sans"
        >
          {/* Left Architectural Navy Wing (Desktop & Tablet) */}
          <div className="hidden md:flex md:w-[40%] relative overflow-hidden bg-[#06142E] bg-gradient-to-b from-[#06142E] via-[#071A3D] to-[#0B285C] text-white p-8 flex-col justify-between shrink-0 border-r border-white/10">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-lab-grid-dark opacity-45" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[radial-gradient(circle,rgba(8,123,255,0.28)_0%,transparent_70%)]"
            />

            <div className="relative z-10 space-y-7">
              {/* Brand Lockup */}
              <div className="flex items-center gap-2.5 animate-form-stagger">
                <BrandLogo
                  size="sm"
                  className="border-white/25 shadow-[0_6px_16px_-4px_rgba(8,123,255,0.45)]"
                />
                <span className="font-display text-base font-bold tracking-tight text-white flex items-center gap-1.5">
                  <span>ROBOTERA</span>
                  <span className="bg-white/15 text-[#7DD3FC] text-[10px] font-mono font-bold px-1.5 py-0.5 rounded">
                    BD
                  </span>
                </span>
              </div>

              {/* Crisp Editorial Headline */}
              <div
                key={`wing-copy-${mode}`}
                className="space-y-3 animate-form-stagger"
                style={{ '--stagger-delay': '40ms' } as React.CSSProperties}
              >
                <h2 className="font-display text-[25px] font-bold leading-[1.18] tracking-[-0.02em] text-white [text-wrap:balance]">
                  {mode === 'signup'
                    ? 'Join Bangladesh’s Robotics Engineering Hub.'
                    : mode === 'reset'
                    ? 'Recover Your Member Account.'
                    : 'Welcome Back to Robotera BD.'}
                </h2>
                <p className="text-[13px] text-slate-300/95 leading-relaxed">
                  Manage live courier tracking, earn loyalty reward points, and redeem digital gift cards across 64 districts.
                </p>
              </div>
            </div>

            {/* Minimal Unboxed Value Checklist */}
            <div className="relative z-10 space-y-3 pt-6 border-t border-white/12">
              {[
                {
                  icon: Truck,
                  title: 'Live Steadfast & Pathao Tracking',
                },
                {
                  icon: Award,
                  title: '100 Reward Points per ৳1,000+ Order',
                },
                {
                  icon: Gift,
                  title: 'Digital Gift Cards on ৳500+ Orders',
                },
              ].map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    style={{ '--stagger-delay': `${90 + idx * 45}ms` } as React.CSSProperties}
                    className="group animate-form-stagger flex items-center gap-2.5 text-[12.5px] text-slate-200 font-medium"
                  >
                    <Icon className="motion-icon-tilt w-4 h-4 text-[#38BDF8] shrink-0" />
                    <span>{item.title}</span>
                  </div>
                );
              })}

              <p className="pt-3 border-t border-white/10 font-mono text-[10.5px] text-slate-400 tracking-wide">
                ESD-Verified Dhaka Warehouse · 64 Districts
              </p>
            </div>
          </div>

          {/* Mobile Compact Animated Header (< md) */}
          <div className="md:hidden relative overflow-hidden bg-gradient-to-br from-[#040E22] via-[#071A3D] to-[#0D2E6A] text-white px-4 pt-3.5 pb-6 shrink-0">
            {/* Animated PCB Grid, Ambient Orb, Signal Sweep & Orbital Ring */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-lab-grid-dark animate-blueprint-drift opacity-45"
            />
            <div
              aria-hidden="true"
              className="animate-signal-sweep pointer-events-none absolute top-0 left-0 right-0 h-px z-10"
            />
            <div
              aria-hidden="true"
              className="animate-auth-orb pointer-events-none absolute -top-14 -right-10 w-44 h-44 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.28)_0%,rgba(8,123,255,0.12)_48%,transparent_72%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-7 top-3 w-28 h-28 rounded-full border border-[#38BDF8]/20 animate-spin-slow"
            >
              <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#38BDF8] shadow-[0_0_10px_#38BDF8]" />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-4 top-6 w-[5.5rem] h-[5.5rem] rounded-full border border-dashed border-white/15 animate-spin-reverse-slow"
            />

            {/* Top Bar: Brand + Live TLS Pill + Close */}
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative shrink-0">
                  <BrandLogo
                    size="xs"
                    className="border-white/25 shadow-[0_4px_14px_rgba(8,123,255,0.45)]"
                  />
                </div>
                <span className="font-display text-[13.5px] font-bold tracking-tight text-white flex items-center gap-1.5 truncate">
                  <span>ROBOTERA</span>
                  <span className="bg-white/15 text-[#7DD3FC] text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded">
                    BD
                  </span>
                </span>
                <span className="animate-auth-shield-pulse inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0A224D]/90 border border-[#38BDF8]/30 text-[9.5px] font-mono font-semibold text-[#7DD3FC] shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] animate-pulse" />
                  <span>ESD Auth</span>
                </span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close account dialog"
                className="w-9 h-9 rounded-full text-slate-200 hover:text-white bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-md flex items-center justify-center active:scale-90 transition-all shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Animated Dynamic Mode Headline */}
            <div
              key={`mobile-copy-${mode}`}
              className="relative z-10 mt-3 animate-auth-headline"
            >
              <h3 className="font-display text-[19px] font-bold tracking-[-0.02em] leading-tight text-white">
                {mode === 'login'
                  ? 'Welcome Back, Maker'
                  : mode === 'signup'
                  ? 'Join Robotera BD'
                  : 'Recover Account'}
              </h3>
              <p className="text-[11.5px] text-slate-300/95 mt-0.5 leading-snug">
                {mode === 'login'
                  ? 'Access live courier tracking, reward points & gift cards.'
                  : mode === 'signup'
                  ? 'Create your customer or university robotics club profile.'
                  : 'Enter your registered email to receive a password reset link.'}
              </p>
            </div>

            {/* Compact Staggered Animated Benefit Strip */}
            <div className="relative z-10 mt-2.5 grid grid-cols-3 gap-1.5">
              {[
                { icon: Truck, label: 'Live Track', delay: '45ms' },
                { icon: Award, label: '100+ Pts', delay: '95ms' },
                { icon: Gift, label: 'Gift Cards', delay: '145ms' },
              ].map((chip) => {
                const ChipIcon = chip.icon;
                return (
                  <div
                    key={chip.label}
                    style={{ '--stagger-delay': chip.delay } as React.CSSProperties}
                    className="animate-auth-chip flex items-center justify-center gap-1 rounded-lg bg-white/[0.08] border border-white/12 px-1.5 py-1.5 backdrop-blur-sm"
                  >
                    <ChipIcon className="w-3 h-3 text-[#38BDF8] shrink-0" />
                    <span className="text-[10px] font-semibold text-slate-100 whitespace-nowrap truncate">
                      {chip.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Clean Form Surface */}
          <div className="relative z-10 -mt-3.5 md:mt-0 rounded-t-[20px] md:rounded-none flex-1 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:p-8 overflow-y-auto flex flex-col justify-between bg-white shadow-[0_-10px_24px_-12px_rgba(3,10,24,0.3)] md:shadow-none">
            <div className="space-y-3 md:space-y-5">
              {/* Top Heading + Desktop Close (desktop only; mobile shows animated headline above) */}
              <div className="hidden md:flex items-start justify-between gap-4">
                <div
                  key={`header-${mode}`}
                  className="animate-form-stagger"
                  style={{ '--stagger-delay': '0ms' } as React.CSSProperties}
                >
                  <h3 className="font-display text-[22px] sm:text-2xl font-bold text-[#071A3B] tracking-[-0.02em]">
                    {mode === 'login'
                      ? 'Sign In'
                      : mode === 'signup'
                      ? 'Create Account'
                      : 'Reset Password'}
                  </h3>
                  <p className="text-[13px] text-[#64748B] mt-1">
                    {mode === 'login'
                      ? 'Access your orders, reward points & gift cards.'
                      : mode === 'signup'
                      ? 'Create your customer or university club account.'
                      : 'Enter your registered email to receive a reset link.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close account dialog"
                  className="hidden md:flex p-2 rounded-lg text-slate-400 hover:text-[#071A3B] hover:bg-slate-100 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mode Switch */}
              {mode !== 'reset' && (
                <div className="relative grid grid-cols-2 p-1 bg-[#F1F5F9] border border-slate-200/70 md:border-transparent rounded-xl">
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-[10px] md:rounded-lg bg-white shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                      mode === 'signup' ? 'translate-x-full' : 'translate-x-0'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className={`relative z-10 py-1.5 md:py-2 rounded-lg text-[12.5px] md:text-[13px] font-semibold whitespace-nowrap transition-colors ${
                      mode === 'login' ? 'text-[#071A3B]' : 'text-[#64748B] hover:text-[#071A3B]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`relative z-10 py-1.5 md:py-2 rounded-lg text-[12.5px] md:text-[13px] font-semibold whitespace-nowrap transition-colors ${
                      mode === 'signup' ? 'text-[#071A3B]' : 'text-[#64748B] hover:text-[#071A3B]'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              <form
                key={mode}
                onSubmit={handleSubmit}
                className="space-y-2.5 md:space-y-3.5"
              >
                {mode === 'signup' && (
                  <div
                    className="animate-form-stagger"
                    style={{ '--stagger-delay': '35ms' } as React.CSSProperties}
                  >
                    <label
                      htmlFor="auth-name"
                      className="block text-xs font-semibold text-[#0F172A] mb-1 md:mb-1.5"
                    >
                      Full Name
                    </label>
                    <div className="group flex items-center gap-2.5 h-10.5 md:h-11 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 focus-within:border-[#0866F5] focus-within:ring-3 focus-within:ring-[#0866F5]/14 focus-within:scale-[1.005] transition-all">
                      <UserIcon className="w-4 h-4 text-slate-400 group-focus-within:text-[#0866F5] group-focus-within:scale-110 transition-all duration-200 shrink-0" />
                      <input
                        id="auth-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Md. Rafi / BUET Robotics"
                        className="w-full h-full bg-transparent text-base sm:text-[14px] text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                      />
                      {fullName && (
                        <button
                          type="button"
                          onClick={() => setFullName('')}
                          aria-label="Clear full name"
                          className="p-1 rounded-md text-slate-400 hover:text-[#071A3B] transition-colors shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <>
                    <div
                      className="animate-form-stagger"
                      style={{ '--stagger-delay': '55ms' } as React.CSSProperties}
                    >
                      <label
                        htmlFor="auth-email"
                        className="block text-xs font-semibold text-[#0F172A] mb-1 md:mb-1.5"
                      >
                        Email Address
                      </label>
                      <div className="group flex items-center gap-2.5 h-10.5 md:h-11 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 focus-within:border-[#0866F5] focus-within:ring-3 focus-within:ring-[#0866F5]/14 focus-within:scale-[1.005] transition-all">
                        <Mail className="w-4 h-4 text-slate-400 group-focus-within:text-[#0866F5] group-focus-within:scale-110 transition-all duration-200 shrink-0" />
                        <input
                          id="auth-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full h-full bg-transparent text-base sm:text-[14px] text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                        />
                        {email && (
                          <button
                            type="button"
                            onClick={() => setEmail('')}
                            aria-label="Clear email address"
                            className="p-1 rounded-md text-slate-400 hover:text-[#071A3B] transition-colors shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {mode !== 'reset' && (
                      <div
                        className="animate-form-stagger"
                        style={{ '--stagger-delay': '90ms' } as React.CSSProperties}
                      >
                        <div className="flex items-center justify-between mb-1 md:mb-1.5">
                          <label
                            htmlFor="auth-pass"
                            className="block text-xs font-semibold text-[#0F172A]"
                          >
                            Password
                          </label>
                          {mode === 'login' && (
                            <button
                              type="button"
                              onClick={() => switchMode('reset')}
                              className="text-xs font-semibold text-[#0866F5] hover:underline transition-colors"
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="group flex items-center gap-2.5 h-10.5 md:h-11 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-slate-400 focus-within:border-[#0866F5] focus-within:ring-3 focus-within:ring-[#0866F5]/14 focus-within:scale-[1.005] transition-all">
                          <Lock className="w-4 h-4 text-slate-400 group-focus-within:text-[#0866F5] group-focus-within:scale-110 transition-all duration-200 shrink-0" />
                          <input
                            id="auth-pass"
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Minimum 6 characters"
                            className="w-full h-full bg-transparent text-base sm:text-[14px] text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="p-1 rounded-md text-slate-400 hover:text-[#071A3B] transition-colors shrink-0"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>

                        {mode === 'signup' && password.length > 0 && (() => {
                          const hasMix = /[A-Z]/.test(password) && /[0-9!@#$%^&*]/.test(password);
                          const score =
                            password.length >= 10 && hasMix
                              ? 3
                              : password.length >= 6
                              ? 2
                              : 1;
                          const strengthLabel =
                            score === 3 ? 'Strong password' : score === 2 ? 'Good length' : 'Too short (min 6)';
                          const barColor =
                            score === 3 ? 'bg-emerald-500' : score === 2 ? 'bg-[#0866F5]' : 'bg-amber-500';
                          return (
                            <div className="mt-2 flex items-center justify-between gap-3 animate-slide-down">
                              <div className="flex-1 grid grid-cols-3 gap-1.5">
                                {[1, 2, 3].map((step) => (
                                  <span
                                    key={step}
                                    className={`h-1 rounded-full transition-all duration-300 ${
                                      step <= score ? barColor : 'bg-slate-200'
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className="font-mono text-[10.5px] font-semibold text-[#64748B] shrink-0">
                                {strengthLabel}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </>

                {/* Terms & Policies shown strictly ONLY during Create Account */}
                {mode === 'signup' && (
                  <div
                    className="animate-form-stagger rounded-xl border border-slate-200 bg-[#F8FAFC] p-2.5 md:p-3.5 space-y-2 md:space-y-2.5"
                    style={{ '--stagger-delay': '125ms' } as React.CSSProperties}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#071A3B]">
                        <FileText className="w-3.5 h-3.5 text-[#0866F5] shrink-0" />
                        <span>Terms of Service &amp; Privacy</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setTermsExpanded((prev) => !prev);
                        }}
                        aria-expanded={termsExpanded}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0866F5] hover:underline shrink-0"
                      >
                        <span>{termsExpanded ? 'See less' : 'See more'}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            termsExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {!termsExpanded ? (
                      <p className="text-[11.5px] text-[#475569] leading-relaxed line-clamp-1">
                        By creating a Robotera BD account, you grant browser GPS, IP/area
                        location &amp; device permissions viewable by Admin for order security and
                        delivery verification.
                      </p>
                    ) : (
                      <div className="animate-accordion-reveal max-h-40 overflow-y-auto pr-1 space-y-2.5 text-[11.5px] text-[#475569] leading-relaxed border-t border-slate-200 pt-2.5">
                        <div className="space-y-1">
                          <p className="font-semibold text-[#071A3B] inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#0866F5] shrink-0" />
                            <span>1. GPS Location, IP Telemetry &amp; Admin Visibility</span>
                          </p>
                          <p>
                            When you register or place orders on Robotera BD, you consent
                            to providing browser GPS coordinates (when permitted by your device),
                            public IP address, ISP/network operator details, estimated area/elaka,
                            timezone, browser/OS platform, screen size, and session timestamps.
                            Authorized Robotera BD Admins may inspect these telemetry &amp;
                            location logs inside the Admin Console to verify delivery districts,
                            prevent duplicate-promo abuse, and speed up nationwide courier
                            dispatch.
                          </p>
                        </div>

                        <div className="space-y-1">
                          <p className="font-semibold text-[#071A3B]">
                            2. Account Integrity &amp; Single-Use Promotions
                          </p>
                          <p>
                            Each verified customer account and Gmail address is eligible once for
                            first-order promo campaigns (such as ROBOTERA15). Misuse, automated
                            multi-account farming, or falsified delivery details may lead to order
                            cancellation or reward reversal.
                          </p>
                        </div>

                        <div className="space-y-1">
                          <p className="font-semibold text-[#071A3B]">
                            3. Delivery Zones, Payments &amp; 7-Day Hardware Warranty
                          </p>
                          <p>
                            Inside Dhaka Metro orders deliver in 2–3 days (৳80) and Outside Dhaka in
                            2–4 days (৳150). Components are bench-tested under ESD protocols and
                            carry a 7-day replacement warranty for manufacturing defects (excluding
                            physical damage, reverse polarity, or over-voltage burns).
                          </p>
                        </div>

                        <div className="space-y-1">
                          <p className="font-semibold text-[#071A3B]">
                            4. Digital Gift Cards &amp; Loyalty Reward Points
                          </p>
                          <p>
                            Orders of ৳500 or more (after discounts) earn a Digital Gift Card at ৳3
                            per ৳100 spent. Orders of ৳1,000 or more earn Loyalty Reward Points at
                            100 points per ৳1,000 spent (100 points = ৳8 checkout discount), stay
                            Pending during processing/shipping, credit upon delivery, and
                            automatically reverse on cancelled or refunded orders.
                          </p>
                        </div>

                        <div className="space-y-1">
                          <p className="font-semibold text-[#071A3B]">
                            5. Data Retention &amp; Contact
                          </p>
                          <p>
                            Account and order records are retained securely on Google Firebase. You
                            may revoke browser GPS permission anytime via browser settings or request
                            account/telemetry review at {ADMIN_EMAIL}.
                          </p>
                        </div>
                      </div>
                    )}

                    <label
                      htmlFor="auth-terms-agree"
                      className="flex items-start gap-2.5 pt-1 cursor-pointer select-none"
                    >
                      <input
                        id="auth-terms-agree"
                        type="checkbox"
                        checked={agreedToTerms}
                        onChange={(e) => {
                          playTapSound();
                          setAgreedToTerms(e.target.checked);
                          if (e.target.checked && error.toLowerCase().includes('terms')) {
                            setError('');
                          }
                        }}
                        className="mt-0.5 w-4 h-4 rounded border-slate-400 text-[#0866F5] focus:ring-[#0866F5] shrink-0 cursor-pointer"
                      />
                      <span className="text-[11.5px] font-medium text-[#0F172A] leading-snug">
                        I agree to the Robotera BD Terms &amp; Policies, including GPS, location,
                        and telemetry permissions viewable by Admin.
                      </span>
                    </label>
                  </div>
                )}

                {error && (
                  <div className="animate-slide-down text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2 leading-relaxed">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p>{error}</p>
                      {mode === 'login' && error.toLowerCase().includes('incorrect email or password') && (
                        <p className="text-[11px] text-red-700/90">
                          Already used Google Sign-In or added by an admin? Click{' '}
                          <button
                            type="button"
                            onClick={() => switchMode('reset')}
                            className="font-semibold underline hover:text-red-950"
                          >
                            Forgot password?
                          </button>{' '}
                          to set a password, or use Continue with Google below.
                        </p>
                      )}
                    </div>
                  </div>
                )}
                {info && (
                  <div className="animate-slide-down text-xs text-[#0F766E] bg-teal-50 border border-teal-200 rounded-xl p-3 flex items-start gap-2 leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                    <span>{info}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || (mode === 'signup' && !agreedToTerms)}
                  style={{ '--stagger-delay': '140ms' } as React.CSSProperties}
                  className="animate-form-stagger cta-sheen motion-press group w-full h-10.5 md:h-11 rounded-xl bg-[#0866F5] hover:bg-[#0654CC] active:scale-[0.985] text-white shadow-[0_10px_20px_-8px_rgba(8,102,245,0.45)] transition-all disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed text-[13.5px] md:text-[14px] font-semibold inline-flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Please wait...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {mode === 'reset'
                          ? 'Send Reset Link'
                          : mode === 'login'
                          ? 'Sign In'
                          : 'Create Account'}
                      </span>
                      <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="motion-press w-full h-10.5 md:h-11 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-semibold text-[#071A3B] inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Sign In</span>
                  </button>
                )}
              </form>

              <div className="relative py-0.5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                  <span className="bg-white px-3 text-slate-400 font-medium">or</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading || (mode === 'signup' && !agreedToTerms)}
                style={{ '--stagger-delay': '175ms' } as React.CSSProperties}
                className="animate-form-stagger motion-press w-full h-10.5 md:h-11 rounded-xl bg-white hover:bg-[#F8FAFC] active:scale-[0.985] text-[#0F172A] border border-slate-300 hover:border-slate-400 text-[13px] md:text-[13.5px] font-semibold inline-flex items-center justify-center gap-2.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            </div>

            <p className="mt-3 pt-2.5 md:mt-5 md:pt-3 border-t border-slate-100 text-[10.5px] md:text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0866F5] shrink-0" />
              <span>Secured by Firebase Authentication · Robotera BD</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
