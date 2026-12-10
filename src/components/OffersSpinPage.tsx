import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Gift,
  Lock,
  LogIn,
  RotateCw,
} from 'lucide-react';
import { DEFAULT_PROMO_CODES } from '../data/catalog';
import {
  executeOfferSpin,
  getSpinQuotaStatus,
  SPIN_COOLDOWN_DAYS,
  SPIN_MAX_PER_MONTH,
} from '../lib/firebase';
import {
  playErrorSound,
  playGiftCardRevealSound,
  playHeartbeatSound,
  playSuccessSound,
  playTapSound,
  playVoucherCopySound,
  playWheelPegTickSound,
} from '../lib/sound';
import { PromoCode, SpinState, SpinVoucher } from '../types/store';

interface OffersSpinPageProps {
  user: User | null;
  isAdmin?: boolean;
  promoCodes: PromoCode[];
  spinState: SpinState | null;
  spinVouchers: SpinVoucher[];
  appliedCoupon: string | null;
  onBack: () => void;
  onOpenAuth: () => void;
  onApplyCouponAndOpenCart: (code: string) => void;
}

interface WheelSegment {
  id: string;
  label: string;
  subLabel: string;
  type: 'promo' | 'nothing';
  promoCode?: string;
  bgColor: string;
  textColor: string;
  accentColor: string;
}

const PROMO_PALETTE: Array<{ bg: string; text: string; accent: string }> = [
  { bg: '#0866F5', text: '#FFFFFF', accent: '#DBEAFE' },
  { bg: '#FF7A00', text: '#FFFFFF', accent: '#FEF3C7' },
  { bg: '#0F766E', text: '#FFFFFF', accent: '#CCFBF1' },
  { bg: '#1D4ED8', text: '#FFFFFF', accent: '#DBEAFE' },
  { bg: '#D97706', text: '#FFFFFF', accent: '#FEF3C7' },
  { bg: '#0369A1', text: '#FFFFFF', accent: '#E0F2FE' },
];

const NOTHING_PALETTE: Array<{ bg: string; text: string; accent: string }> = [
  { bg: '#0B162C', text: '#CBD5E1', accent: '#475569' },
  { bg: '#12213D', text: '#94A3B8', accent: '#475569' },
];

const RIM_BULB_COUNT = 24;

function formatPromoPercentOrFlat(
  promo: Pick<PromoCode, 'discountType' | 'discountValue'>
): string {
  return promo.discountType === 'percent'
    ? `${promo.discountValue}%`
    : `৳${promo.discountValue.toLocaleString('en-IN')}`;
}

function formatPromoValueFull(
  promo: Pick<PromoCode, 'discountType' | 'discountValue'>
): string {
  return promo.discountType === 'percent'
    ? `${promo.discountValue}% OFF`
    : `৳${promo.discountValue.toLocaleString('en-IN')} OFF`;
}

function formatCountdown(remainingMs: number): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds };
}

/**
 * Build wheel segments showing ONLY % / ৳ discount values (never exposing promo code names)
 * interleaved with Nothing / None wedges.
 */
function buildAnonymousWheelSegments(activePromos: PromoCode[]): WheelSegment[] {
  const promos = activePromos.length > 0 ? activePromos : DEFAULT_PROMO_CODES;
  const segments: WheelSegment[] = [];

  if (promos.length === 1) {
    const p = promos[0];
    const nothingLabels = ['Nothing', 'None', 'Try Again', 'Nothing', 'None', 'Try Again'];
    for (let i = 0; i < 6; i++) {
      if (i % 3 === 0) {
        const pal = PROMO_PALETTE[i === 0 ? 1 : 0];
        segments.push({
          id: `promo-${i}`,
          label: formatPromoPercentOrFlat(p),
          subLabel: 'OFFER',
          type: 'promo',
          promoCode: p.code,
          bgColor: pal.bg,
          textColor: pal.text,
          accentColor: pal.accent,
        });
      } else {
        const np = NOTHING_PALETTE[i % NOTHING_PALETTE.length];
        segments.push({
          id: `nothing-${i}`,
          label: nothingLabels[i] || 'Nothing',
          subLabel: 'No offer',
          type: 'nothing',
          bgColor: np.bg,
          textColor: np.text,
          accentColor: np.accent,
        });
      }
    }
    return segments;
  }

  const cappedPromos = promos.slice(0, 8);
  cappedPromos.forEach((promo, idx) => {
    const pal = PROMO_PALETTE[idx % PROMO_PALETTE.length];
    segments.push({
      id: `promo-${idx}`,
      label: formatPromoPercentOrFlat(promo),
      subLabel: 'OFFER',
      type: 'promo',
      promoCode: promo.code,
      bgColor: pal.bg,
      textColor: pal.text,
      accentColor: pal.accent,
    });

    const np = NOTHING_PALETTE[idx % NOTHING_PALETTE.length];
    segments.push({
      id: `nothing-${idx}`,
      label: idx % 2 === 0 ? 'Nothing' : 'None',
      subLabel: 'No offer',
      type: 'nothing',
      bgColor: np.bg,
      textColor: np.text,
      accentColor: np.accent,
    });
  });

  return segments;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function createWedgePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y} Z`;
}

export const OffersSpinPage: React.FC<OffersSpinPageProps> = ({
  user,
  isAdmin = false,
  promoCodes,
  spinState,
  spinVouchers,
  appliedCoupon,
  onBack,
  onOpenAuth,
  onApplyCouponAndOpenCart,
}) => {
  const activePromos = useMemo(() => {
    const active = promoCodes.filter((p) => p.active);
    return active.length > 0 ? active : DEFAULT_PROMO_CODES;
  }, [promoCodes]);

  const wheelSegments = useMemo(
    () => buildAnonymousWheelSegments(activePromos),
    [activePromos]
  );

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [wheelAngle, setWheelAngle] = useState<number>(0);
  const [isSpinning, setIsSpinning] = useState<boolean>(false);
  const [spinProgress, setSpinProgress] = useState<number>(0);
  const [bulbStep, setBulbStep] = useState<number>(0);
  const [heartbeatBeat, setHeartbeatBeat] = useState<boolean>(false);
  const [tickerKick, setTickerKick] = useState<boolean>(false);
  const [spinError, setSpinError] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<{
    won: boolean;
    wonPromo?: PromoCode;
    voucher?: SpinVoucher;
    timestamp: number;
  } | null>(null);

  const spinSoundRafRef = useRef<number>(0);
  const spinFinishTimerRef = useRef<number>(0);
  const heartbeatTimeoutRef = useRef<number>(0);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    return () => {
      if (spinSoundRafRef.current) window.cancelAnimationFrame(spinSoundRafRef.current);
      if (spinFinishTimerRef.current) window.clearTimeout(spinFinishTimerRef.current);
      if (heartbeatTimeoutRef.current) window.clearTimeout(heartbeatTimeoutRef.current);
    };
  }, []);

  // Subtle rim light shimmer while spinning
  useEffect(() => {
    const timer = window.setInterval(
      () => {
        setBulbStep((prev) => (prev + 1) % 24);
      },
      isSpinning ? 85 : 520
    );
    return () => window.clearInterval(timer);
  }, [isSpinning]);

  const quotaStatus = useMemo(
    () => getSpinQuotaStatus(spinState, nowMs),
    [spinState, nowMs]
  );

  const canSpin = isAdmin || quotaStatus.canSpinNow;

  const countdown = useMemo(
    () => formatCountdown(quotaStatus.cooldownRemainingMs),
    [quotaStatus.cooldownRemainingMs]
  );

  const sliceAngle = 360 / wheelSegments.length;

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      playVoucherCopySound();
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 2200);
    } catch {
      playTapSound();
    }
  };

  const handleSpinClick = async () => {
    if (isSpinning) return;
    setSpinError('');

    if (!user) {
      playTapSound();
      onOpenAuth();
      return;
    }

    if (!canSpin) {
      playErrorSound();
      return;
    }

    setIsSpinning(true);
    setSpinProgress(0);
    setLatestResult(null);
    playTapSound();

    try {
      const outcome = await executeOfferSpin(user.uid, activePromos);

      // Find matching wheel wedges (promo wedge if won, Nothing wedge if missed)
      let targetIndices: number[] = [];
      if (outcome.won && outcome.wonPromo) {
        targetIndices = wheelSegments
          .map((seg, i) => (seg.type === 'promo' && seg.promoCode === outcome.wonPromo?.code ? i : -1))
          .filter((i) => i >= 0);
        if (targetIndices.length === 0) {
          targetIndices = wheelSegments
            .map((seg, i) => (seg.type === 'promo' ? i : -1))
            .filter((i) => i >= 0);
        }
      } else {
        targetIndices = wheelSegments
          .map((seg, i) => (seg.type === 'nothing' ? i : -1))
          .filter((i) => i >= 0);
      }

      const targetIndex =
        targetIndices.length > 0
          ? targetIndices[Math.floor(Math.random() * targetIndices.length)]
          : 0;

      const segmentCenterDeg = (targetIndex + 0.5) * sliceAngle;
      // Near-miss tension: land close to wedge edge on Nothing so pointer barely misses % offer!
      const jitterDeg = outcome.won
        ? (Math.random() - 0.5) * (sliceAngle * 0.35)
        : (Math.random() < 0.5 ? -1 : 1) * sliceAngle * (0.28 + Math.random() * 0.1);

      const desiredMod = (360 - ((segmentCenterDeg + jitterDeg) % 360) + 360) % 360;
      const currentMod = ((wheelAngle % 360) + 360) % 360;
      const deltaMod = (desiredMod - currentMod + 360) % 360;
      const extraTurns = 360 * 10; // 10 high-speed revolutions with dramatic final crawl
      const startAngle = wheelAngle;
      const nextAngle = wheelAngle + extraTurns + deltaMod;

      setWheelAngle(nextAngle);

      const durationMs = 6200;
      const startedAt = performance.now();
      let lastPegStep = Math.floor(startAngle / sliceAngle);

      // Accelerating lub-dub heartbeat loop during suspense deceleration
      const scheduleHeartbeat = () => {
        const elapsed = performance.now() - startedAt;
        if (elapsed >= durationMs - 140) {
          setHeartbeatBeat(false);
          return;
        }
        const progress = elapsed / durationMs;
        const intensity = 0.7 + progress * 0.75;
        playHeartbeatSound(intensity);
        setHeartbeatBeat(true);
        window.setTimeout(() => setHeartbeatBeat(false), 180);

        const nextDelayMs =
          progress < 0.4 ? 680 : progress < 0.75 ? 510 : 390;
        heartbeatTimeoutRef.current = window.setTimeout(scheduleHeartbeat, nextDelayMs);
      };
      heartbeatTimeoutRef.current = window.setTimeout(scheduleHeartbeat, 450);

      const animateTicks = (now: number) => {
        const elapsed = now - startedAt;
        const t = Math.min(1, elapsed / durationMs);
        setSpinProgress(t);
        // Matches cubic-bezier(0.06, 0.92, 0.09, 1) ease-out suspense tail
        const eased = 1 - Math.pow(1 - t, 3.85);
        const approxAngle = startAngle + (nextAngle - startAngle) * eased;
        const pegStep = Math.floor(approxAngle / sliceAngle);
        if (pegStep > lastPegStep) {
          lastPegStep = pegStep;
          playWheelPegTickSound(t > 0.62);
          setTickerKick(true);
          window.setTimeout(() => setTickerKick(false), 68);
        }
        if (t < 1) {
          spinSoundRafRef.current = window.requestAnimationFrame(animateTicks);
        }
      };

      spinSoundRafRef.current = window.requestAnimationFrame(animateTicks);

      spinFinishTimerRef.current = window.setTimeout(() => {
        if (heartbeatTimeoutRef.current) window.clearTimeout(heartbeatTimeoutRef.current);
        setHeartbeatBeat(false);
        setIsSpinning(false);
        setSpinProgress(1);
        setLatestResult({
          won: outcome.won,
          wonPromo: outcome.wonPromo,
          voucher: outcome.voucher,
          timestamp: Date.now(),
        });
        if (outcome.won) {
          playGiftCardRevealSound();
        } else {
          playTapSound();
        }
      }, durationMs + 70);
    } catch (err: unknown) {
      if (heartbeatTimeoutRef.current) window.clearTimeout(heartbeatTimeoutRef.current);
      setHeartbeatBeat(false);
      setIsSpinning(false);
      setSpinProgress(0);
      playErrorSound();
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to spin right now. Please try again.';
      setSpinError(message);
    }
  };

  const unlockDateText = useMemo(() => {
    if (!quotaStatus.cooldownEndsAtMs) return '';
    return new Date(quotaStatus.cooldownEndsAtMs).toLocaleDateString('en-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [quotaStatus.cooldownEndsAtMs]);

  const suspenseStageLabel =
    spinProgress < 0.35
      ? 'Spinning...'
      : spinProgress < 0.72
      ? 'Slowing Down...'
      : 'Hold Your Breath!';

  return (
    <section className="w-full min-h-[72vh] bg-[#F4F6FA] py-3.5 sm:py-6 md:py-8">
      <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 space-y-4 sm:space-y-6">
        {/* Compact Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                onBack();
              }}
              className="motion-press inline-flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-xl bg-white border border-slate-200 hover:border-[#071A3D] text-[#071A3D] text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Store</span>
            </button>
            <h1 className="font-hero text-lg sm:text-2xl font-extrabold text-[#071A3D] tracking-tight">
              Spin &amp; Win
            </h1>
          </div>

          <div className="flex items-center gap-3 text-[11px] sm:text-xs font-mono bg-white border border-slate-200/90 rounded-xl px-3 py-1.5 shadow-2xs">
            <span className="font-bold text-[#071A3D] tabular-nums">
              {!user
                ? `0/${SPIN_MAX_PER_MONTH}`
                : isAdmin
                ? 'Admin · Unlimited'
                : `${quotaStatus.remainingThisMonth}/${SPIN_MAX_PER_MONTH} left`}
            </span>
            <span className="h-3.5 w-px bg-slate-200" />
            <span className="font-bold text-[#0866F5] tabular-nums">
              {!user
                ? 'Sign in'
                : canSpin
                ? 'Ready'
                : quotaStatus.blockReason === 'monthly_limit'
                ? 'Next month'
                : `${countdown.days}d ${String(countdown.hours).padStart(2, '0')}h`}
            </span>
          </div>
        </div>

        {/* High-Tension Spin Console */}
        <div
          className={`relative rounded-2xl sm:rounded-3xl overflow-hidden bg-gradient-to-br from-[#040D21] via-[#071A3D] to-[#0B2554] border shadow-[0_24px_60px_-20px_rgba(7,26,61,0.65)] p-4 sm:p-7 lg:p-9 transition-colors duration-200 ${
            isSpinning && heartbeatBeat
              ? 'border-[#FF7A00]/80'
              : 'border-[#1E3A6E]'
          }`}
        >
          {/* Ambient Backlights reacting to heartbeat */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -top-24 left-1/4 w-[340px] sm:w-[440px] h-[340px] sm:h-[440px] rounded-full blur-[110px] transition-opacity duration-150 ${
              isSpinning && heartbeatBeat
                ? 'bg-[#FF3B30]/35 opacity-100'
                : 'bg-[#0866F5]/22 opacity-80'
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -bottom-24 right-1/5 w-[320px] sm:w-[400px] h-[320px] sm:h-[400px] rounded-full blur-[110px] transition-opacity duration-150 ${
              isSpinning && heartbeatBeat
                ? 'bg-[#FF7A00]/35 opacity-100'
                : 'bg-[#FF7A00]/16 opacity-80'
            }`}
          />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-7 lg:gap-10 items-center">
            {/* Wheel Column: Scaled cleanly for mobile + desktop */}
            <div className="lg:col-span-6 flex flex-col items-center justify-center pt-1 sm:pt-0">
              <div
                className={`relative w-full max-w-[264px] sm:max-w-[350px] lg:max-w-[390px] aspect-square flex items-center justify-center select-none transition-transform duration-150 ${
                  isSpinning && heartbeatBeat ? 'scale-[1.018]' : 'scale-100'
                }`}
              >
                {isSpinning && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute -inset-1.5 sm:-inset-2 rounded-full border-2 transition-all duration-150 ${
                      heartbeatBeat
                        ? 'border-[#FF7A00]/75 shadow-[0_0_48px_rgba(255,122,0,0.65)] scale-[1.03]'
                        : 'border-[#00CFFF]/25 shadow-none scale-100'
                    }`}
                  />
                )}

                {/* Top Mechanical Pointer */}
                <div
                  className={`absolute -top-2.5 sm:-top-3.5 left-1/2 -translate-x-1/2 z-30 origin-top transition-transform duration-75 ${
                    tickerKick ? '-rotate-[18deg] scale-110' : 'rotate-0 scale-100'
                  }`}
                >
                  <svg
                    viewBox="0 0 42 50"
                    className="w-8 h-10 sm:w-11 sm:h-[52px] drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]"
                  >
                    <path
                      d="M21 48L5 14C3.5 10.5 6 4 12 4H30C36 4 38.5 10.5 37 14L21 48Z"
                      fill={isSpinning && spinProgress > 0.65 ? '#EF4444' : '#FF7A00'}
                      stroke="#FFFBEB"
                      strokeWidth="3"
                    />
                    <circle cx="21" cy="14" r="5" fill="#071A3D" stroke="#FDE047" strokeWidth="2" />
                  </svg>
                </div>

                {/* Outer Machined Rim Ring + 24 Chasing Bulbs */}
                <div className="relative w-full h-full rounded-full p-2.5 sm:p-4 bg-gradient-to-b from-[#FDE047] via-[#D97706] to-[#78350F] shadow-[0_0_44px_-10px_rgba(255,122,0,0.5),inset_0_2px_8px_rgba(255,255,255,0.65)]">
                  {Array.from({ length: RIM_BULB_COUNT }).map((_, bIdx) => {
                    const angleDeg = (360 / RIM_BULB_COUNT) * bIdx;
                    const isLit = isSpinning
                      ? (bIdx + bulbStep) % 2 === 0
                      : (bIdx + bulbStep) % 3 === 0;
                    const isLateSuspense = isSpinning && spinProgress > 0.65;
                    return (
                      <span
                        key={bIdx}
                        aria-hidden="true"
                        style={{
                          transform: `rotate(${angleDeg}deg) translateY(-50%)`,
                          transformOrigin: '50% 50%',
                        }}
                        className="pointer-events-none absolute inset-0 flex justify-center pt-[3px] sm:pt-[5px]"
                      >
                        <span
                          className={`w-1.5 h-1.5 sm:w-2.5 sm:h-2.5 rounded-full transition-colors duration-75 ${
                            isLit
                              ? isLateSuspense
                                ? 'bg-[#EF4444] shadow-[0_0_8px_#EF4444]'
                                : 'bg-[#FFFBEB] shadow-[0_0_8px_#FDE047]'
                              : 'bg-[#78350F]/80'
                          }`}
                        />
                      </span>
                    );
                  })}

                  <div className="relative w-full h-full rounded-full bg-[#061228] p-1 sm:p-2 overflow-hidden shadow-inner">
                    <div
                      className="w-full h-full will-change-transform"
                      style={{
                        transform: `rotate(${wheelAngle}deg)`,
                        transition: isSpinning
                          ? 'transform 6.2s cubic-bezier(0.06, 0.92, 0.09, 1)'
                          : 'none',
                      }}
                    >
                      <svg viewBox="0 0 400 400" className="w-full h-full overflow-visible">
                        <defs>
                          <radialGradient id="wheelHubGradThrill" cx="50%" cy="35%" r="65%">
                            <stop offset="0%" stopColor="#FEF08A" />
                            <stop offset="55%" stopColor="#F59E0B" />
                            <stop offset="100%" stopColor="#92400E" />
                          </radialGradient>
                        </defs>

                        {wheelSegments.map((seg, idx) => {
                          const startAngle = idx * sliceAngle;
                          const endAngle = (idx + 1) * sliceAngle;
                          const midAngle = startAngle + sliceAngle / 2;
                          const pathD = createWedgePath(200, 200, 194, startAngle, endAngle);
                          const pegPos = polarToCartesian(200, 200, 187, startAngle);
                          const fontSizeMain = wheelSegments.length > 10 ? 15 : wheelSegments.length > 6 ? 17 : 20;
                          const fontSizeSub = wheelSegments.length > 10 ? 9.5 : 10.5;

                          return (
                            <g key={seg.id}>
                              <path
                                d={pathD}
                                fill={seg.bgColor}
                                stroke="rgba(255,255,255,0.24)"
                                strokeWidth="1.5"
                              />
                              <circle
                                cx={pegPos.x}
                                cy={pegPos.y}
                                r="3.4"
                                fill="#FEF08A"
                                stroke="#071A3D"
                                strokeWidth="1"
                              />
                              <g transform={`translate(200, 200) rotate(${midAngle})`}>
                                <text
                                  x="0"
                                  y="-136"
                                  textAnchor="middle"
                                  fill={seg.textColor}
                                  fontSize={fontSizeMain}
                                  fontWeight="900"
                                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                                >
                                  {seg.label}
                                </text>
                                <text
                                  x="0"
                                  y="-115"
                                  textAnchor="middle"
                                  fill={seg.accentColor}
                                  fontSize={fontSizeSub}
                                  fontWeight="700"
                                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                                >
                                  {seg.subLabel}
                                </text>
                              </g>
                            </g>
                          );
                        })}

                        <circle
                          cx="200"
                          cy="200"
                          r="45"
                          fill="#071A3D"
                          stroke="#FDE047"
                          strokeWidth="3"
                        />
                        <circle cx="200" cy="200" r="33" fill="url(#wheelHubGradThrill)" />
                      </svg>
                    </div>

                    {/* Center Spin Hub Trigger */}
                    <button
                      type="button"
                      onClick={handleSpinClick}
                      disabled={isSpinning || (Boolean(user) && !canSpin)}
                      aria-label="Spin mystery wheel"
                      className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-[#071A3D] border-2 border-[#FDE047] text-white flex flex-col items-center justify-center shadow-[0_6px_22px_rgba(0,0,0,0.65)] hover:scale-105 active:scale-95 disabled:opacity-75 disabled:hover:scale-100 transition-transform cursor-pointer z-20 ${
                        isSpinning && heartbeatBeat ? 'scale-110 border-[#FF7A00]' : ''
                      }`}
                    >
                      <RotateCw
                        className={`w-3.5 h-3.5 sm:w-5 sm:h-5 text-[#FDE047] ${
                          isSpinning ? 'animate-spin' : ''
                        }`}
                      />
                      <span className="font-mono text-[7px] sm:text-[8px] font-extrabold tracking-widest uppercase text-amber-200 mt-0.5">
                        {isSpinning ? 'LIVE' : 'SPIN'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Action & Result Column (Compact copy, immediate mobile CTA) */}
            <div className="lg:col-span-6 space-y-3.5 sm:space-y-4 text-white">
              <div className="text-center lg:text-left space-y-1">
                <h2 className="font-hero text-lg sm:text-2xl font-extrabold leading-tight">
                  Mystery Offer Spin
                </h2>
                <p className="text-xs sm:text-sm text-slate-300">
                  Win to reveal a secret single-use promo code.
                </p>
              </div>

              {/* Compact 3-Stat Bar */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center lg:text-left">
                <div className="rounded-xl sm:rounded-2xl bg-white/8 border border-white/12 px-2.5 py-2 sm:p-3">
                  <span className="block text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    {isAdmin ? 'Mode' : 'Monthly'}
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-lg font-extrabold text-white tabular-nums">
                    {!user
                      ? `${SPIN_MAX_PER_MONTH}/mo`
                      : isAdmin
                      ? 'Unlimited'
                      : `${quotaStatus.remainingThisMonth}/${SPIN_MAX_PER_MONTH}`}
                  </span>
                </div>

                <div className="rounded-xl sm:rounded-2xl bg-white/8 border border-white/12 px-2.5 py-2 sm:p-3">
                  <span className="block text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Cooldown
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-lg font-extrabold text-[#FDE047] tabular-nums">
                    {isAdmin ? 'None' : `${SPIN_COOLDOWN_DAYS} Days`}
                  </span>
                </div>

                <div className="rounded-xl sm:rounded-2xl bg-white/8 border border-white/12 px-2.5 py-2 sm:p-3">
                  <span className="block text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Odds
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-lg font-extrabold text-[#00CFFF] tabular-nums">
                    1% / 99%
                  </span>
                </div>
              </div>

              {/* Live Heartbeat Tension Monitor while Spinning */}
              {isSpinning && (
                <div className="rounded-xl sm:rounded-2xl bg-[#040B1A] border border-[#FF7A00]/45 p-2.5 sm:p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] sm:text-xs font-mono">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#FDE047]">
                      <Activity
                        className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                          heartbeatBeat ? 'text-red-400 scale-125' : 'text-[#FF7A00] scale-100'
                        } transition-transform duration-100`}
                      />
                      <span>{suspenseStageLabel}</span>
                    </span>
                    <span className="text-slate-300 tabular-nums">
                      {Math.round(spinProgress * 100)}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 sm:h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#0866F5] via-[#FF7A00] to-[#EF4444] transition-all duration-100"
                      style={{ width: `${Math.min(100, Math.round(spinProgress * 100))}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Primary Spin Action or Cooldown Lock */}
              {!user ? (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onOpenAuth();
                  }}
                  className="motion-press cta-sheen w-full h-11 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-r from-[#FF7A00] to-[#F59E0B] hover:from-[#EA580C] hover:to-[#D97706] text-white font-hero text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_12px_28px_-8px_rgba(255,122,0,0.65)] cursor-pointer transition-all"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Sign In to Spin</span>
                </button>
              ) : canSpin ? (
                <button
                  type="button"
                  onClick={handleSpinClick}
                  disabled={isSpinning}
                  className="motion-press cta-sheen w-full h-11 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-r from-[#FF7A00] via-[#F97316] to-[#EF4444] hover:from-[#EA580C] hover:to-[#DC2626] disabled:opacity-65 text-white font-hero text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_12px_32px_-8px_rgba(255,122,0,0.72)] cursor-pointer transition-all"
                >
                  <RotateCw className={`w-4 h-4 sm:w-5 sm:h-5 ${isSpinning ? 'animate-spin' : ''}`} />
                  <span>
                    {isSpinning
                      ? 'Spinning...'
                      : isAdmin
                      ? 'Spin Now'
                      : `Spin Now (${quotaStatus.remainingThisMonth} Left)`}
                  </span>
                </button>
              ) : (
                <div className="rounded-xl sm:rounded-2xl bg-white/8 border border-amber-400/30 p-3 sm:p-4 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-[#FDE047] shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-white truncate">
                        {quotaStatus.blockReason === 'monthly_limit'
                          ? 'Monthly Limit Used (2/2)'
                          : '15-Day Cooldown'}
                      </p>
                      <p className="text-[11px] text-slate-300 truncate">
                        {quotaStatus.blockReason === 'monthly_limit'
                          ? 'Available next month'
                          : `Unlocks ${unlockDateText}`}
                      </p>
                    </div>
                  </div>
                  {quotaStatus.cooldownRemainingMs > 0 && (
                    <div className="font-mono text-xs font-extrabold text-[#FDE047] tabular-nums shrink-0 text-right">
                      {countdown.days}d {String(countdown.hours).padStart(2, '0')}h
                    </div>
                  )}
                </div>
              )}

              {spinError && (
                <div className="rounded-xl bg-red-500/15 border border-red-400/35 px-3 py-2 text-xs text-red-200">
                  {spinError}
                </div>
              )}

              {/* Live Spin Outcome Reveal Card (Code Revealed ONLY After Win) */}
              {latestResult && (
                <div
                  className={`animate-pop-in rounded-xl sm:rounded-2xl border p-3.5 sm:p-4 ${
                    latestResult.won && latestResult.voucher
                      ? 'bg-gradient-to-br from-emerald-500/25 via-[#0866F5]/20 to-amber-500/25 border-emerald-400/55 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.5)]'
                      : 'bg-slate-900/80 border-white/15'
                  }`}
                >
                  {latestResult.won && latestResult.voucher ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Gift className="w-4 h-4 text-emerald-300 shrink-0" />
                          <p className="font-hero text-base sm:text-lg font-extrabold text-white truncate">
                            {formatPromoValueFull(latestResult.voucher)} · {latestResult.voucher.sourcePromoCode}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-amber-200 bg-amber-500/20 border border-amber-400/35 px-2 py-0.5 rounded-md shrink-0">
                          <Lock className="w-2.5 h-2.5" />
                          <span>1 Use</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#040D21] border border-white/15 rounded-xl px-3 py-2">
                        <span className="font-mono text-xs sm:text-sm font-black tracking-wider text-[#FDE047]">
                          {latestResult.voucher.code}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyCode(latestResult.voucher!.code)}
                            className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedCode === latestResult.voucher.code ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              playSuccessSound();
                              onApplyCouponAndOpenCart(latestResult.voucher!.code);
                            }}
                            className="h-7 sm:h-8 px-3 rounded-lg bg-[#0866F5] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="font-hero text-sm font-bold text-slate-200 text-center lg:text-left">
                      {isAdmin
                        ? 'Nothing — spin again anytime.'
                        : `Nothing this spin — unlocks in ${SPIN_COOLDOWN_DAYS} days.`}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* User's Won Spin Rewards Locker */}
        {user && spinVouchers.length > 0 && (
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200/90 p-4 sm:p-6 shadow-2xs space-y-3">
            <h2 className="font-hero text-base sm:text-lg font-extrabold text-[#071A3D]">
              Won Promo Codes
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {spinVouchers.map((voucher) => {
                const isApplied = appliedCoupon?.toUpperCase() === voucher.code.toUpperCase();
                return (
                  <div
                    key={voucher.code}
                    className={`rounded-xl sm:rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 ${
                      voucher.redeemed
                        ? 'bg-slate-50 border-slate-200 opacity-75'
                        : 'bg-gradient-to-br from-[#F8FAFF] to-white border-blue-200/80 shadow-2xs'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-extrabold text-[#0866F5]">
                          {formatPromoValueFull(voucher)}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md ${
                            voucher.redeemed
                              ? 'bg-slate-200 text-slate-600'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {voucher.redeemed ? 'Used' : '1 Use Only'}
                        </span>
                      </div>
                      <p className="font-mono text-sm font-black text-[#071A3D] tracking-wide">
                        {voucher.code}
                      </p>
                    </div>

                    {!voucher.redeemed ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyCode(voucher.code)}
                          className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#071A3D] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedCode === voucher.code ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedCode === voucher.code ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playSuccessSound();
                            onApplyCouponAndOpenCart(voucher.code);
                          }}
                          className={`flex-1 h-8 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                            isApplied
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#071A3D] hover:bg-[#0866F5] text-white'
                          }`}
                        >
                          {isApplied ? 'Applied' : 'Apply'}
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] font-mono text-slate-500">
                        Used {voucher.redeemedOrderId ? `#${voucher.redeemedOrderId}` : ''}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
