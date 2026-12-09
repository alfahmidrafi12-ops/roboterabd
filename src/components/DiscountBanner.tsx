import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  Lock,
  LogIn,
  ShieldCheck,
  Ticket,
} from 'lucide-react';
import { DEFAULT_PROMO_CODES } from '../data/catalog';
import { checkUserPromoRedemption } from '../lib/firebase';
import { playErrorSound, playSuccessSound, playTapSound } from '../lib/sound';
import { PromoCode } from '../types/store';
import { Reveal } from './Reveal';
import { AnimatedTelemetryCanvas } from './AnimatedTelemetryCanvas';

interface DiscountBannerProps {
  bannerImageUrl?: string;
  promoCodes?: PromoCode[];
  appliedCoupon?: string | null;
  user: User | null;
  hasPlacedOrderBefore: boolean;
  onOpenAuth: () => void;
  onApplyCoupon: (code: string) => void;
  onOpenCart?: () => void;
  onBrowseCatalog?: () => void;
}

const SAMPLE_ORDER_PRESETS = [2000, 4500, 8000, 15000];

function maskPromoCode(code: string): string {
  const clean = code.trim();
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 5)}${'•'.repeat(Math.max(3, clean.length - 5))}`;
}

export const DiscountBanner: React.FC<DiscountBannerProps> = ({
  bannerImageUrl,
  promoCodes = DEFAULT_PROMO_CODES,
  appliedCoupon = null,
  user,
  hasPlacedOrderBefore,
  onOpenAuth,
  onApplyCoupon,
  onOpenCart,
  onBrowseCatalog,
}) => {
  const [name, setName] = useState(user?.displayName || '');
  const [email, setEmail] = useState('');
  const [formError, setFormError] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [alreadyRedeemed, setAlreadyRedeemed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sampleOrderAmount, setSampleOrderAmount] = useState(4500);
  const [showEstimatorMobile, setShowEstimatorMobile] = useState(false);

  const featuredPromo =
    promoCodes.find((p) => p.active && p.firstOrderOnly) ??
    promoCodes.find((p) => p.active && p.code === 'ROBOTERA15') ??
    DEFAULT_PROMO_CODES[0];

  const promoLabel =
    featuredPromo.discountType === 'percent'
      ? `${featuredPromo.discountValue}%`
      : `৳${featuredPromo.discountValue.toLocaleString('en-IN')}`;

  useEffect(() => {
    setFormError('');
    if (!user) {
      setUnlocked(false);
      setAlreadyRedeemed(false);
      setEmail('');
      return;
    }
    if (user.displayName && !name) {
      setName(user.displayName);
    }
    let active = true;
    checkUserPromoRedemption(featuredPromo.code, user.uid, user.email).then((used) => {
      if (active) setAlreadyRedeemed(used);
    });
    return () => {
      active = false;
    };
  }, [user, featuredPromo.code]);

  const isOfferBlocked =
    alreadyRedeemed || (Boolean(featuredPromo.firstOrderOnly) && hasPlacedOrderBefore);

  const isCouponAppliedInCart = Boolean(
    appliedCoupon && appliedCoupon.trim().toUpperCase() === featuredPromo.code.toUpperCase()
  );

  const isUnlockedState = !isOfferBlocked && (unlocked || isCouponAppliedInCart);

  const emailMatchesSignedIn = Boolean(
    user?.email && email.trim().toLowerCase() === user.email.trim().toLowerCase()
  );

  const savingsBreakdown = useMemo(() => {
    const minOrder = featuredPromo.minOrderAmount ?? 0;
    const eligible = sampleOrderAmount >= minOrder;
    if (!eligible) {
      return {
        eligible: false,
        minOrder,
        savings: 0,
        finalTotal: sampleOrderAmount,
      };
    }
    const rawSaving =
      featuredPromo.discountType === 'percent'
        ? Math.round((sampleOrderAmount * featuredPromo.discountValue) / 100)
        : featuredPromo.discountValue;
    const cappedSaving = featuredPromo.maxDiscountAmount
      ? Math.min(rawSaving, featuredPromo.maxDiscountAmount)
      : rawSaving;
    const savings = Math.min(cappedSaving, sampleOrderAmount);
    return {
      eligible: true,
      minOrder,
      savings,
      finalTotal: Math.max(0, sampleOrderAmount - savings),
    };
  }, [sampleOrderAmount, featuredPromo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    setFormError('');

    if (!user || (!user.email && !user.phoneNumber)) {
      playTapSound();
      onOpenAuth();
      return;
    }

    if (isOfferBlocked) {
      playErrorSound();
      setFormError(
        `Promo code ${featuredPromo.code} is limited to 1 use per verified account.`
      );
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      playErrorSound();
      setFormError('Please enter your full name or university club.');
      return;
    }

    if (user.email) {
      const enteredEmail = email.trim().toLowerCase();
      const signedInEmail = user.email.trim().toLowerCase();
      if (!enteredEmail || enteredEmail !== signedInEmail) {
        playErrorSound();
        setFormError(
          'Please enter the exact email address tied to your signed-in account to claim the welcome offer.'
        );
        return;
      }
    }

    setChecking(true);
    try {
      const used = await checkUserPromoRedemption(featuredPromo.code, user.uid, user.email);
      if (used) {
        playErrorSound();
        setAlreadyRedeemed(true);
        setFormError(
          `Promo code ${featuredPromo.code} has already been used by this account or Gmail address.`
        );
        return;
      }
      playSuccessSound();
      setUnlocked(true);
      onApplyCoupon(featuredPromo.code);
    } finally {
      setChecking(false);
    }
  };

  const handleCopy = () => {
    playTapSound();
    navigator.clipboard?.writeText(featuredPromo.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const step1Done = Boolean(user);
  const step2Done = isUnlockedState;
  const step3Done = isUnlockedState;

  return (
    <section
      id="first-order"
      className="cv-section scroll-mt-[108px] bg-[#F4F6FA] md:bg-white min-[1500px]:bg-transparent min-[1500px]:pointer-events-none"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-[#F4F6FA] md:bg-white min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-3 sm:px-6 lg:px-10 py-3.5 sm:py-6">
        <Reveal direction="up">
          {/* Cohesive Navy Offer Claim Card */}
          <div className="relative overflow-hidden rounded-2xl sm:rounded-[22px] bg-gradient-to-br from-[#071A3D] via-[#0B2350] to-[#0E2F6B] text-white border border-[#1E3A6E] shadow-[0_22px_50px_-18px_rgba(7,26,61,0.42)]">
            <AnimatedTelemetryCanvas
              density="compact"
              interactive={false}
              className="absolute inset-0 w-full h-full opacity-35"
            />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-lab-grid-dark opacity-40" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-12 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.18)_0%,rgba(8,123,255,0.08)_46%,transparent_72%)]"
            />

            {bannerImageUrl && bannerImageUrl.trim().length > 0 && (
              <div className="relative z-10 w-full bg-[#F5F8FC] border-b border-slate-200/80">
                <img
                  src={bannerImageUrl.trim()}
                  alt="Promotional Lab Discount Banner"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-auto max-h-[150px] sm:max-h-[220px] object-contain block mx-auto"
                />
              </div>
            )}

            <div className="relative z-10 p-3.5 sm:p-5 lg:p-6 grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 lg:gap-6 items-center">
              {/* LEFT: Value Proposition, Compact Savings Estimator & 3-Step Track */}
              <div className="lg:col-span-6 space-y-2.5 sm:space-y-3.5">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-white/[0.08] border border-white/15 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-[0.14em] text-[#7DD3FC]">
                    <Ticket className="w-3 h-3 text-[#FDE047]" />
                    <span>Exclusive First-Order Offer</span>
                  </div>

                  <h2 className="font-hero text-[20px] sm:text-2xl lg:text-[29px] font-extrabold text-white leading-[1.15] tracking-tight [text-wrap:balance]">
                    Claim{' '}
                    <span className="inline-block bg-[#FDE047] text-[#071A3D] font-mono px-2 py-0.5 rounded-md -rotate-2 mx-0.5 shadow-sm tabular-nums">
                      {promoLabel} OFF
                    </span>{' '}
                    Your First Order
                  </h2>

                  <p className="text-xs sm:text-[13.5px] text-slate-200 leading-snug max-w-xl">
                    Verify your signed-in Gmail or account to unlock your single-use {promoLabel} discount code instantly at checkout.
                  </p>
                </div>

                {/* Mobile Single-Row Collapsible Estimator Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setShowEstimatorMobile((v) => !v);
                  }}
                  aria-expanded={showEstimatorMobile}
                  className="sm:hidden w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#041028]/80 border border-[#1E3A6E] text-left"
                >
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-blue-100">
                    <Calculator className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                    <span>Savings Estimator</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#34D399] tabular-nums">
                    {savingsBreakdown.eligible
                      ? `Save ৳${savingsBreakdown.savings.toLocaleString('en-IN')} on ৳${(
                          sampleOrderAmount / 1000
                        ).toFixed(sampleOrderAmount % 1000 === 0 ? 0 : 1)}k`
                      : `Min ৳${savingsBreakdown.minOrder.toLocaleString('en-IN')}`}
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-300 transition-transform ${
                        showEstimatorMobile ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                </button>

                {/* Compact Live Savings Estimator (expanded on sm+, toggleable on mobile) */}
                <div
                  className={`${
                    showEstimatorMobile ? 'block' : 'hidden'
                  } sm:block rounded-xl bg-[#041028]/80 border border-[#1E3A6E] p-3 sm:p-3.5 space-y-2`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-blue-100">
                      <Calculator className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                      <span>Instant Savings Estimator</span>
                    </div>
                    <div className="flex items-center gap-1 bg-white/[0.06] p-0.5 rounded-lg border border-white/10">
                      {SAMPLE_ORDER_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setSampleOrderAmount(preset);
                          }}
                          className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] font-semibold tabular-nums transition-colors whitespace-nowrap ${
                            sampleOrderAmount === preset
                              ? 'bg-[#087BFF] text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          ৳{preset >= 1000 ? `${preset / 1000}k` : preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <input
                    type="range"
                    aria-label="Simulate cart order subtotal in BDT"
                    min={500}
                    max={25000}
                    step={250}
                    value={sampleOrderAmount}
                    onChange={(e) => setSampleOrderAmount(Number(e.target.value))}
                      className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-white/15 accent-[#38BDF8]"
                  />

                  <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-white/10">
                    <div>
                      <span className="block text-[10px] text-slate-400">Subtotal</span>
                      <span className="font-mono text-xs sm:text-sm font-bold text-white tabular-nums">
                        ৳{sampleOrderAmount.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400">
                        Save ({promoLabel})
                      </span>
                      <span className="font-mono text-xs sm:text-sm font-bold text-[#34D399] tabular-nums">
                        {savingsBreakdown.eligible
                          ? `-৳${savingsBreakdown.savings.toLocaleString('en-IN')}`
                          : `Min ৳${savingsBreakdown.minOrder.toLocaleString('en-IN')}`}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] text-slate-400">You Pay</span>
                      <span className="font-mono text-xs sm:text-sm font-extrabold text-[#FDE047] tabular-nums">
                        ৳{savingsBreakdown.finalTotal.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Compact 3-Step Verification Progress */}
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 pt-2 border-t border-white/10 text-[10.5px] sm:text-xs">
                  {[
                    { num: '01', label: 'Sign In', done: step1Done, active: !step1Done },
                    {
                      num: '02',
                      label: 'Verify Gmail',
                      done: step2Done,
                      active: step1Done && !step2Done && !isOfferBlocked,
                    },
                    { num: '03', label: 'Apply Code', done: step3Done, active: false },
                  ].map((s) => (
                    <div key={s.num} className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center shrink-0 font-mono text-[9.5px] font-bold border transition-colors ${
                          s.done
                            ? 'bg-[#0F766E] border-[#2DD4BF] text-white'
                            : s.active
                            ? 'bg-[#087BFF]/25 border-[#00CFFF] text-[#00CFFF]'
                            : 'bg-white/[0.05] border-white/15 text-slate-400'
                        }`}
                      >
                        {s.done ? <Check className="w-2.5 h-2.5" strokeWidth={2.5} /> : s.num}
                      </span>
                      <span
                        className={`truncate font-medium ${
                          s.done
                            ? 'text-[#2DD4BF]'
                            : s.active
                            ? 'text-white'
                            : 'text-slate-400'
                        }`}
                      >
                        {s.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* RIGHT: Compact Unified Voucher Pass & Verification Panel */}
              <div className="lg:col-span-6">
                <div className="relative rounded-xl sm:rounded-2xl bg-[#041028]/88 backdrop-blur-md border border-[#1E3A6E] overflow-hidden shadow-[0_14px_34px_-12px_rgba(3,10,24,0.65)]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-white/[0.04] to-transparent animate-holo-sweep"
                  />

                  {/* Top Zone: Physical-Grade Pass Strip */}
                  <div className="relative z-10 px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-b border-dashed border-white/15 flex items-center justify-between gap-2.5 bg-[#081C42]/90">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-[9.5px] sm:text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#FDE047]">
                        <Ticket className="w-3 h-3 shrink-0" />
                        <span className="truncate">Welcome Hardware Pass</span>
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
                        <span className="font-hero text-lg sm:text-xl font-extrabold text-white tabular-nums tracking-tight">
                          {promoLabel} OFF
                        </span>
                        <span className="text-[10.5px] sm:text-xs text-slate-300">
                          First order · 1 use
                        </span>
                      </div>
                      {(featuredPromo.minOrderAmount || featuredPromo.maxDiscountAmount) && (
                        <p className="text-[10px] font-mono text-slate-400">
                          {[
                            featuredPromo.minOrderAmount
                              ? `Min ৳${featuredPromo.minOrderAmount.toLocaleString('en-IN')}`
                              : null,
                            featuredPromo.maxDiscountAmount
                              ? `Cap ৳${featuredPromo.maxDiscountAmount.toLocaleString('en-IN')}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 text-right">
                      <span className="block font-mono text-[9px] uppercase tracking-wider text-slate-400 mb-0.5">
                        {isUnlockedState ? 'Unlocked' : 'Voucher'}
                      </span>
                      {isUnlockedState ? (
                        <div className="animate-pop-in inline-flex items-center gap-1.5 rounded-lg bg-white text-[#071A3D] px-2.5 py-1 shadow-[0_8px_20px_-6px_rgba(0,207,255,0.45)]">
                          <span className="font-mono text-xs font-extrabold tracking-wider">
                            {featuredPromo.code}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopy}
                            aria-label="Copy discount code"
                            className="p-0.5 rounded hover:bg-slate-100 text-[#087BFF] transition-colors"
                          >
                            {copied ? (
                              <Check className="w-3.5 h-3.5 text-[#0F766E] animate-icon-pop" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] border border-white/15 px-2.5 py-1 text-slate-200">
                          <Lock className="w-3 h-3 text-[#FDE047]" />
                          <span className="font-mono text-xs font-bold tracking-wider select-none">
                            {maskPromoCode(featuredPromo.code)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bottom Zone: Contextual Verification / Action */}
                  <div className="relative z-10 p-3.5 sm:p-4">
                    {!user ? (
                      <div className="space-y-2.5 sm:space-y-3">
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-[#087BFF]/20 border border-[#38BDF8]/30 flex items-center justify-center shrink-0">
                            <LogIn className="w-4 h-4 text-[#38BDF8]" />
                          </div>
                          <div>
                            <h3 className="font-hero text-sm sm:text-base font-bold text-white leading-tight">
                              Sign In to Unlock {promoLabel} Welcome Offer
                            </h3>
                            <p className="text-xs text-slate-300 mt-0.5 leading-snug">
                              Verify with your Gmail or Robotera account so your discount saves straight to checkout.
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            onOpenAuth();
                          }}
                          className="motion-press cta-sheen w-full h-11 rounded-xl bg-[#FF7A00] hover:bg-[#E06800] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_-6px_rgba(255,122,0,0.52)] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <LogIn className="w-4 h-4 text-white" />
                          <span>Sign In &amp; Claim {promoLabel} Off Now</span>
                        </button>
                      </div>
                    ) : isOfferBlocked ? (
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                            <ShieldCheck className="w-4 h-4 text-slate-200" />
                          </div>
                          <div>
                            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300">
                              Offer Already Claimed
                            </p>
                            <h3 className="font-hero text-sm sm:text-base font-bold text-white mt-0.5 leading-tight">
                              Welcome Benefit Used on Previous Order
                            </h3>
                            <p className="text-xs text-slate-300 mt-0.5 leading-snug">
                              You still earn Maker Reward Points and bulk discounts on every hardware order.
                            </p>
                          </div>
                        </div>

                        {onBrowseCatalog && (
                          <button
                            type="button"
                            onClick={() => {
                              playTapSound();
                              onBrowseCatalog();
                            }}
                            className="motion-press w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <span>Browse Hardware Catalog</span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#00CFFF]" />
                          </button>
                        )}
                      </div>
                    ) : isUnlockedState ? (
                      <div className="animate-pop-in space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 shrink-0 flex items-center justify-center">
                            <svg viewBox="0 0 48 48" className="w-8 h-8" fill="none" aria-hidden="true">
                              <circle
                                cx="24"
                                cy="24"
                                r="20"
                                stroke="#2DD4BF"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                className="animate-circle-draw"
                              />
                              <path
                                d="M15.5 24.5L21.5 30.5L33 18.5"
                                stroke="#FFFFFF"
                                strokeWidth="2.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="animate-check-draw"
                              />
                            </svg>
                          </div>
                          <div>
                            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#2DD4BF]">
                              Offer Active &amp; Applied to Cart
                            </p>
                            <h3 className="font-hero text-sm sm:text-base font-bold text-white mt-0.5 leading-tight">
                              Ready for Checkout, {name || user.displayName || 'Maker'}!
                            </h3>
                            <p className="text-xs text-slate-300 mt-0.5 leading-snug">
                              Code <strong className="font-mono text-white">{featuredPromo.code}</strong> is verified and queued for checkout.
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleCopy}
                            className="motion-press inline-flex items-center justify-center gap-1.5 px-3.5 h-9 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            {copied ? (
                              <Check className="w-3.5 h-3.5 text-[#2DD4BF]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copied ? 'Copied' : 'Copy Code'}</span>
                          </button>

                          {onOpenCart && (
                            <button
                              type="button"
                              onClick={() => {
                                playTapSound();
                                onOpenCart();
                              }}
                              className="motion-press cta-sheen inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-xl bg-[#087BFF] hover:bg-[#0066DB] text-white text-xs font-bold shadow-[0_10px_24px_-8px_rgba(8,123,255,0.6)] transition-colors whitespace-nowrap"
                            >
                              <span>Open Cart</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handleSubmit} className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor="discount-name"
                              className="block text-[11px] font-medium text-slate-200 mb-1"
                            >
                              Name or University Club
                            </label>
                            <input
                              id="discount-name"
                              type="text"
                              required
                              value={name}
                              onChange={(e) => setName(e.target.value)}
                              placeholder="e.g. BUET Robotics Team"
                              className="w-full h-9 sm:h-10 px-3 rounded-lg bg-white text-[#071A3D] text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00CFFF]"
                            />
                          </div>

                          <div>
                            {user.email ? (
                              <>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <label
                                    htmlFor="discount-email"
                                    className="block text-[11px] font-medium text-slate-200"
                                  >
                                    Verify Signed-In Email
                                  </label>
                                  {!emailMatchesSignedIn && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        playTapSound();
                                        setEmail(user.email || '');
                                        if (formError) setFormError('');
                                      }}
                                      className="text-[10.5px] font-semibold text-[#38BDF8] hover:text-[#7DD3FC] transition-colors whitespace-nowrap"
                                    >
                                      Use account email
                                    </button>
                                  )}
                                </div>
                                <div className="relative">
                                  <input
                                    id="discount-email"
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => {
                                      setEmail(e.target.value);
                                      if (formError) setFormError('');
                                    }}
                                    placeholder={user.email}
                                    className="w-full h-9 sm:h-10 pl-3 pr-8 rounded-lg bg-white text-[#071A3D] text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00CFFF]"
                                  />
                                  {emailMatchesSignedIn && (
                                    <Check
                                      aria-label="Matches signed-in email"
                                      className="w-4 h-4 text-[#0F766E] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                    />
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                <span className="block text-[11px] font-medium text-slate-200 mb-1">
                                  Verified Mobile Account
                                </span>
                                <div className="w-full h-9 sm:h-10 px-3 rounded-lg bg-white/10 border border-white/25 text-white text-xs sm:text-sm font-mono flex items-center">
                                  {user.phoneNumber}
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        {formError && (
                          <p className="text-xs text-red-100 bg-red-500/25 border border-red-300/40 rounded-lg px-3 py-1.5">
                            {formError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={checking}
                          className="motion-press cta-sheen w-full h-11 rounded-xl bg-[#FF7A00] hover:bg-[#E06800] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_-6px_rgba(255,122,0,0.52)] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span>
                            {checking
                              ? 'Verifying Eligibility...'
                              : `Claim ${promoLabel} First-Order Discount`}
                          </span>
                          {!checking && <ArrowRight className="w-4 h-4" />}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
