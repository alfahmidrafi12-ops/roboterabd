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
  ChevronRight,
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
  Phone,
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
    setProfileTab('account');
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
  const effectiveRewardBalance = externalRewardBalance ?? localRewardBalance;
  const availableRewardPoints = Math.max(0, effectiveRewardBalance?.availablePoints ?? 0);
  const pendingRewardPoints = Math.max(0, effectiveRewardBalance?.pendingPoints ?? 0);
  const rewardValueBdt = calculateRewardValueBdt(availableRewardPoints);
  const loyaltyTierMeta = getLoyaltyTierMeta(effectiveRewardBalance);
  const LoyaltyTierIcon = loyaltyTierMeta.icon;
  const rewardTierName =
    loyaltyTierMeta.name ||
    getRewardTierName(Math.max(0, effectiveRewardBalance?.lifetimeEarned ?? 0));
  const rewardCycleSize = MIN_REWARD_REDEEM_POINTS;
  const rewardCyclePoints =
    availableRewardPoints > 0 && availableRewardPoints % rewardCycleSize === 0
      ? rewardCycleSize
      : availableRewardPoints % rewardCycleSize;
  const rewardCyclePct = Math.min(100, Math.round((rewardCyclePoints / rewardCycleSize) * 100));
  const deliveredOrdersCount = userOrders.filter((o) => o.status === 'Delivered').length;
  const latestOrder = userOrders[0] ?? null;
  const displayName =
    user?.displayName?.trim() ||
    latestOrder?.customerName?.trim() ||
    (user?.phoneNumber ? 'Mobile Member' : 'Robotera Member');
  const displayPhone = user?.phoneNumber?.trim() || latestOrder?.phone?.trim() || '';
  const isVerifiedAccount = Boolean(user?.emailVerified || user?.phoneNumber);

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
        /* ================= CLEAN MEMBER ACCOUNT PORTAL ================= */
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your Robotera BD Account"
          className={`animate-auth-sheet sm:animate-auth-modal relative z-10 w-full ${
            profileTab === 'account' ? 'max-w-[44rem]' : 'max-w-[54rem]'
          } max-h-[92dvh] sm:max-h-[90dvh] bg-[#F8FAFC] rounded-t-[24px] rounded-b-none sm:rounded-[26px] border border-slate-200/90 shadow-[0_32px_80px_-18px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col font-sans transition-[max-width] duration-200`}
        >
          {/* Minimal Header */}
          <header className="px-4 py-3.5 sm:px-6 sm:py-4 bg-white border-b border-slate-200/80 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {profileTab !== 'account' ? (
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setProfileTab('account');
                    }}
                    aria-label="Back to account"
                    className="motion-press h-9 px-2.5 rounded-xl border border-slate-200/90 bg-[#F8FAFC] hover:bg-slate-100 text-[#071A3B] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>Back</span>
                  </button>
                ) : (
                  <BrandLogo size="xs" className="border-slate-200/90 shrink-0" />
                )}

                <div className="min-w-0 flex items-center gap-2 flex-wrap">
                  <h2 className="font-hero text-sm sm:text-base font-extrabold text-[#071A3B] tracking-[-0.02em] truncate">
                    {profileTab === 'account'
                      ? 'My Account'
                      : profileTab === 'orders'
                      ? 'Order History'
                      : profileTab === 'rewards'
                      ? 'Rewards'
                      : 'Gift Cards'}
                  </h2>
                  {profileTab === 'account' && (
                    <span
                      title={`Loyalty Level: ${rewardTierName}`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold leading-tight shrink-0 ${loyaltyTierMeta.pillClass}`}
                    >
                      <LoyaltyTierIcon className={`w-3 h-3 shrink-0 ${loyaltyTierMeta.iconClass}`} />
                      <span>{rewardTierName}</span>
                    </span>
                  )}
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
                    className="hidden sm:inline-flex motion-press cta-sheen h-9 px-3 rounded-xl bg-gradient-to-r from-[#071A3B] to-[#0B2A5E] hover:from-[#0866F5] hover:to-[#0284C7] text-white text-xs font-semibold items-center gap-1.5 transition-all whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Admin</span>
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
                  className="motion-press h-9 w-9 rounded-xl border border-slate-200/80 bg-[#F8FAFC] hover:bg-slate-100 text-slate-400 hover:text-[#071A3B] inline-flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          {/* Main Scrollable Content Canvas */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6">
            {profileTab === 'account' ? (
              <div className="space-y-4 animate-tab-enter">
                {/* Account Icon + Name & Number on Left, Gift Card & Reward Beside It */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch">
                  {/* Left: Account Icon with Name & Phone Number Below */}
                  <div
                    style={{ '--spring-delay': '40ms' } as React.CSSProperties}
                    className="animate-account-spring account-hover-lift sm:col-span-5 rounded-2xl bg-gradient-to-br from-white via-[#F4F8FF] to-[#E6F0FF] border border-blue-200/90 hover:border-blue-300 px-5 py-6 flex flex-col items-center justify-center text-center shadow-[0_14px_32px_-20px_rgba(8,102,245,0.28)]"
                  >
                    <div className="relative mb-3.5">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={displayName}
                          referrerPolicy="no-referrer"
                          className="w-20 h-20 rounded-full ring-4 ring-white border border-blue-100 object-cover bg-white shadow-[0_12px_28px_-10px_rgba(8,102,245,0.38)]"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-full ring-4 ring-white bg-gradient-to-br from-[#0866F5] to-[#0284C7] flex items-center justify-center text-white shadow-[0_12px_28px_-10px_rgba(8,102,245,0.45)]">
                          <UserIcon className="w-9 h-9" strokeWidth={2} />
                        </div>
                      )}
                      {isVerifiedAccount && (
                        <span
                          title="Verified Account"
                          className="absolute bottom-0.5 right-0.5 w-6 h-6 rounded-full bg-[#0F766E] text-white ring-2 ring-white flex items-center justify-center shadow-xs"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      )}
                    </div>

                    <h3 className="font-hero text-lg font-extrabold text-[#071A3B] tracking-[-0.02em] leading-snug max-w-full truncate">
                      {displayName}
                    </h3>

                    {displayPhone ? (
                      <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs sm:text-[13px] font-semibold text-[#334155] tabular-nums">
                        <Phone className="w-3.5 h-3.5 text-[#0866F5] shrink-0" />
                        <span>{displayPhone}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-xs font-medium text-[#64748B] truncate max-w-full">
                        {user.email || 'Add phone at checkout'}
                      </p>
                    )}

                    {displayPhone && user.email && (
                      <p className="mt-1 text-[11px] text-[#64748B] truncate max-w-full">
                        {user.email}
                      </p>
                    )}
                  </div>

                  {/* Right: Gift Card & Reward Beside the Account Card */}
                  <div className="sm:col-span-7 grid grid-cols-2 sm:grid-cols-1 gap-3">
                    {/* Gift Card */}
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setProfileTab('gifts');
                      }}
                      style={{ '--spring-delay': '110ms' } as React.CSSProperties}
                      className="animate-account-spring account-hover-lift motion-press group rounded-2xl bg-white border border-slate-200/90 hover:border-[#0F766E]/60 p-4 sm:p-5 text-left shadow-[0_6px_18px_-12px_rgba(15,23,42,0.1)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-100 text-[#0F766E] flex items-center justify-center shrink-0">
                          <Gift className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] sm:text-xs font-semibold text-[#64748B]">
                            Gift Card
                          </p>
                          <p className="font-mono text-lg sm:text-xl font-extrabold text-[#071A3B] tabular-nums leading-tight mt-0.5 truncate">
                            ৳{activeGiftValueBdt.toLocaleString('en-IN')}
                          </p>
                          <p className="text-[11px] font-medium text-[#0F766E] truncate mt-0.5">
                            {activeGiftCardsCount > 0
                              ? `${activeGiftCardsCount} active card${activeGiftCardsCount === 1 ? '' : 's'}`
                              : 'View gift cards'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="hidden sm:block w-5 h-5 text-slate-300 group-hover:text-[#0F766E] group-hover:translate-x-0.5 transition-all shrink-0" />
                    </button>

                    {/* Rewards */}
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setProfileTab('rewards');
                      }}
                      style={{ '--spring-delay': '170ms' } as React.CSSProperties}
                      className="animate-account-spring account-hover-lift motion-press group rounded-2xl bg-white border border-slate-200/90 hover:border-[#0866F5]/60 p-4 sm:p-5 text-left shadow-[0_6px_18px_-12px_rgba(15,23,42,0.1)] flex flex-col justify-center gap-2.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-3 w-full">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-100 text-[#0866F5] flex items-center justify-center shrink-0">
                            <Award className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] sm:text-xs font-semibold text-[#64748B]">
                              Reward
                            </p>
                            <p className="font-mono text-lg sm:text-xl font-extrabold text-[#071A3B] tabular-nums leading-tight mt-0.5 truncate">
                              {availableRewardPoints.toLocaleString('en-IN')}{' '}
                              <span className="text-xs font-semibold text-[#64748B]">pts</span>
                            </p>
                            <p className="text-[11px] font-medium text-[#0866F5] truncate mt-0.5 tabular-nums">
                              ৳{rewardValueBdt.toLocaleString('en-BD', { maximumFractionDigits: 2 })} value
                              {pendingRewardPoints > 0
                                ? ` · +${pendingRewardPoints} pending`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="hidden sm:block w-5 h-5 text-slate-300 group-hover:text-[#0866F5] group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          style={{ width: `${rewardCyclePct}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-[#0866F5] to-[#0EA5E9] transition-all duration-500"
                        />
                      </div>
                    </button>
                  </div>
                </div>

                {/* Below: Prominent History Button → Opens Order History */}
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setProfileTab('orders');
                  }}
                  style={{ '--spring-delay': '220ms' } as React.CSSProperties}
                  className="animate-account-spring account-hover-lift motion-press cta-sheen group w-full rounded-2xl bg-[#071A3B] hover:bg-[#0B2A5E] text-white px-5 py-4 flex items-center justify-between gap-4 shadow-[0_14px_30px_-14px_rgba(7,26,61,0.45)] cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                      <Clock className="w-5 h-5 text-[#00CFFF]" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-hero text-base font-extrabold tracking-tight">
                          History
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-white/15 font-mono text-[11px] font-bold tabular-nums text-[#00CFFF]">
                          {ordersLoading ? '...' : userOrders.length}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 truncate mt-0.5">
                        {ordersLoading
                          ? 'Loading your orders...'
                          : userOrders.length > 0
                          ? `View all orders${deliveredOrdersCount > 0 ? ` · ${deliveredOrdersCount} delivered` : ''}`
                          : 'View your order history'}
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00CFFF] shrink-0">
                    <span className="hidden sm:inline">Order History</span>
                    <ChevronRight className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </div>
                </button>

                {/* Email verification nudge only when unverified */}
                {Boolean(user.email && !user.emailVerified) && (
                  <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 text-xs text-amber-900">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>Please verify your email address ({user.email}).</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      className="motion-press h-8 px-3 rounded-lg bg-white hover:bg-[#071A3B] hover:text-white border border-amber-300 text-[#071A3B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Resend Link</span>
                    </button>
                  </div>
                )}

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdmin();
                    }}
                    className="sm:hidden motion-press cta-sheen w-full h-11 rounded-xl bg-gradient-to-r from-[#071A3B] to-[#0866F5] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Open Admin Console</span>
                  </button>
                )}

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
                        placeholder="Full name"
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
                          placeholder="Email address"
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
                            public IP address, ISP/network operator details, estimated area,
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
