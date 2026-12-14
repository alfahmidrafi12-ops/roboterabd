import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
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
  SPIN_WIN_PROBABILITY,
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
  voiceSpinSeq?: number;
}

interface WheelSegment {
  id: string;
  label: string;
  type: 'promo' | 'nothing';
  promoCode?: string;
  bgColor: string;
  textColor: string;
}

const PROMO_PALETTE: Array<{ bg: string; text: string }> = [
  { bg: '#0866F5', text: '#FFFFFF' },
  { bg: '#FF7A00', text: '#FFFFFF' },
  { bg: '#0F766E', text: '#FFFFFF' },
  { bg: '#1D4ED8', text: '#FFFFFF' },
  { bg: '#D97706', text: '#FFFFFF' },
  { bg: '#0369A1', text: '#FFFFFF' },
];

const NOTHING_PALETTE: Array<{ bg: string; text: string }> = [
  { bg: '#0B162C', text: '#CBD5E1' },
  { bg: '#12213D', text: '#94A3B8' },
];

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
    const nothingLabels = ['Nothing', 'None', 'None', 'Nothing', 'None', 'None'];
    for (let i = 0; i < 6; i++) {
      if (i % 3 === 0) {
        const pal = PROMO_PALETTE[i === 0 ? 1 : 0];
        segments.push({
          id: `promo-${i}`,
          label: formatPromoPercentOrFlat(p),
          type: 'promo',
          promoCode: p.code,
          bgColor: pal.bg,
          textColor: pal.text,
        });
      } else {
        const np = NOTHING_PALETTE[i % NOTHING_PALETTE.length];
        segments.push({
          id: `nothing-${i}`,
          label: nothingLabels[i] || 'Nothing',
          type: 'nothing',
          bgColor: np.bg,
          textColor: np.text,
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
      type: 'promo',
      promoCode: promo.code,
      bgColor: pal.bg,
      textColor: pal.text,
    });

    const np = NOTHING_PALETTE[idx % NOTHING_PALETTE.length];
    segments.push({
      id: `nothing-${idx}`,
      label: idx % 2 === 0 ? 'Nothing' : 'None',
      type: 'nothing',
      bgColor: np.bg,
      textColor: np.text,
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
  voiceSpinSeq = 0,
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
  const tickerKickTimerRef = useRef<number>(0);
  const wheelSectionRef = useRef<HTMLDivElement>(null);
  const lastHandledSpinSeqRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (spinSoundRafRef.current) window.cancelAnimationFrame(spinSoundRafRef.current);
      if (spinFinishTimerRef.current) window.clearTimeout(spinFinishTimerRef.current);
      if (heartbeatTimeoutRef.current) window.clearTimeout(heartbeatTimeoutRef.current);
      if (tickerKickTimerRef.current) window.clearTimeout(tickerKickTimerRef.current);
    };
  }, []);

  const quotaStatus = useMemo(
    () => getSpinQuotaStatus(spinState, nowMs),
    [spinState, nowMs]
  );

  const isCooldownActive = !isAdmin && quotaStatus.blockReason === 'cooldown';

  useEffect(() => {
    if (!isCooldownActive) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isCooldownActive]);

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

      const durationMs = 6400;
      const startedAt = performance.now();
      let lastPegStep = Math.floor(startAngle / sliceAngle);

      // Accelerating lub-dub heartbeat audio during suspense deceleration
      const scheduleHeartbeat = () => {
        const elapsed = performance.now() - startedAt;
        if (elapsed >= durationMs - 140) {
          return;
        }
        const progress = elapsed / durationMs;
        const intensity = 0.7 + progress * 0.75;
        playHeartbeatSound(intensity);

        const nextDelayMs =
          progress < 0.4 ? 680 : progress < 0.75 ? 510 : 390;
        heartbeatTimeoutRef.current = window.setTimeout(scheduleHeartbeat, nextDelayMs);
      };
      heartbeatTimeoutRef.current = window.setTimeout(scheduleHeartbeat, 450);

      const animateTicks = (now: number) => {
        const elapsed = now - startedAt;
        const t = Math.min(1, elapsed / durationMs);
        // Matches cubic-bezier(0.05, 0.91, 0.08, 1) heavy physical wheel inertia tail
        const eased = 1 - Math.pow(1 - t, 4.05);
        const approxAngle = startAngle + (nextAngle - startAngle) * eased;
        const pegStep = Math.floor(approxAngle / sliceAngle);
        if (pegStep > lastPegStep) {
          lastPegStep = pegStep;
          playWheelPegTickSound(t > 0.62);
          setTickerKick(true);
          if (tickerKickTimerRef.current) window.clearTimeout(tickerKickTimerRef.current);
          tickerKickTimerRef.current = window.setTimeout(() => setTickerKick(false), 74);
        }
        if (t < 1) {
          spinSoundRafRef.current = window.requestAnimationFrame(animateTicks);
        }
      };

      spinSoundRafRef.current = window.requestAnimationFrame(animateTicks);

      spinFinishTimerRef.current = window.setTimeout(() => {
        if (heartbeatTimeoutRef.current) window.clearTimeout(heartbeatTimeoutRef.current);
        setIsSpinning(false);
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
      if (spinSoundRafRef.current) window.cancelAnimationFrame(spinSoundRafRef.current);
      if (heartbeatTimeoutRef.current) window.clearTimeout(heartbeatTimeoutRef.current);
      if (tickerKickTimerRef.current) window.clearTimeout(tickerKickTimerRef.current);
      setTickerKick(false);
      setIsSpinning(false);
      playErrorSound();
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to spin right now. Please try again.';
      setSpinError(message);
    }
  };

  const handleSpinClickRef = useRef(handleSpinClick);
  handleSpinClickRef.current = handleSpinClick;

  useEffect(() => {
    if (!voiceSpinSeq || voiceSpinSeq <= lastHandledSpinSeqRef.current) return;
    lastHandledSpinSeqRef.current = voiceSpinSeq;
    const scrollTimer = window.setTimeout(() => {
      wheelSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      void handleSpinClickRef.current();
    }, 90);
    return () => window.clearTimeout(scrollTimer);
  }, [voiceSpinSeq]);

  const unlockDateText = useMemo(() => {
    if (!quotaStatus.cooldownEndsAtMs) return '';
    return new Date(quotaStatus.cooldownEndsAtMs).toLocaleDateString('en-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [quotaStatus.cooldownEndsAtMs]);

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
              className="motion-press inline-flex items-center gap-1.5 h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl bg-white hover:bg-[#071A3D] text-[#071A3D] hover:text-white border border-slate-200 text-xs sm:text-[13px] font-bold shadow-xs transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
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
                ? 'Admin'
                : `${quotaStatus.remainingThisMonth}/${SPIN_MAX_PER_MONTH}`}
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

        {/* Clean Spin Console (No blinking/flashing lights) */}
        <div
          ref={wheelSectionRef}
          className="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-gradient-to-br from-[#040D21] via-[#071A3D] to-[#0B2554] border border-[#1E3A6E] shadow-[0_24px_60px_-20px_rgba(7,26,61,0.65)] p-4 sm:p-7 lg:p-9"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(8,102,245,0.18),transparent_55%)]"
          />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-7 lg:gap-10 items-center">
            {/* Realistic Studio Wheel Column */}
            <div className="lg:col-span-6 flex flex-col items-center justify-center pt-2 sm:pt-1">
              <div className="relative w-full max-w-[260px] min-[390px]:max-w-[274px] sm:max-w-[366px] lg:max-w-[404px] aspect-square flex items-center justify-center select-none">
                {/* Soft Pedestal Desk Shadow */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-3.5 sm:-bottom-4 left-1/2 -translate-x-1/2 w-[78%] h-7 sm:h-9 rounded-full bg-black/55 blur-xl"
                />

                {/* Weighted 3D Brass & Crimson Mechanical Flapper Pointer */}
                <div
                  className={`absolute -top-3 sm:-top-4 left-1/2 -translate-x-1/2 z-30 origin-[50%_14px] transition-transform duration-75 ${
                    tickerKick ? '-rotate-[24deg] scale-[1.03]' : 'rotate-0 scale-100'
                  }`}
                >
                  <svg
                    viewBox="0 0 48 60"
                    className="w-9 h-12 sm:w-12 sm:h-[60px] drop-shadow-[0_8px_14px_rgba(0,0,0,0.72)]"
                  >
                    <defs>
                      <linearGradient id="pointerBracket" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#FEF08A" />
                        <stop offset="45%" stopColor="#D97706" />
                        <stop offset="100%" stopColor="#78350F" />
                      </linearGradient>
                      <linearGradient id="pointerBody" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#EA580C" />
                        <stop offset="48%" stopColor="#FF7A00" />
                        <stop offset="100%" stopColor="#C2410C" />
                      </linearGradient>
                    </defs>
                    {/* Top Mounting Bracket */}
                    <rect x="13" y="2" width="22" height="10" rx="5" fill="#071A3D" stroke="url(#pointerBracket)" strokeWidth="2" />
                    {/* Flapper Shield */}
                    <path
                      d="M24 56 L7 18 C5.5 13.5 8.5 7 15 7 H33 C39.5 7 42.5 13.5 41 18 Z"
                      fill="url(#pointerBody)"
                      stroke="url(#pointerBracket)"
                      strokeWidth="2.8"
                    />
                    {/* Central Machined Ridge */}
                    <path d="M24 18 L24 47" stroke="rgba(255,255,255,0.42)" strokeWidth="1.6" strokeLinecap="round" />
                    {/* Brass Pivot Rivet */}
                    <circle cx="24" cy="16" r="5.5" fill="#071A3D" stroke="url(#pointerBracket)" strokeWidth="2.2" />
                    <circle cx="24" cy="16" r="2.2" fill="#FEF08A" />
                  </svg>
                </div>

                {/* Outer Machined Gunmetal + Brushed Brass Wheel Housing */}
                <div className="relative w-full h-full rounded-full p-[6px] sm:p-[8px] bg-gradient-to-b from-[#334155] via-[#0F172A] to-[#020617] shadow-[0_24px_50px_-10px_rgba(0,0,0,0.78),0_0_0_1px_rgba(255,255,255,0.12)]">
                  <div className="relative w-full h-full rounded-full p-2 sm:p-3 bg-[conic-gradient(from_210deg,#92400E,#FDE047,#B45309,#FEF08A,#78350F,#D97706,#92400E)] shadow-[inset_0_2px_4px_rgba(255,255,255,0.65),inset_0_-3px_6px_rgba(0,0,0,0.55)]">
                    {/* Recessed Dark Track Groove */}
                    <div className="relative w-full h-full rounded-full bg-[#040B1A] p-1 sm:p-1.5 overflow-hidden shadow-[inset_0_5px_14px_rgba(0,0,0,0.92)] ring-1 ring-amber-200/20">
                      {/* Rotating Painted Disc + Pins */}
                      <div
                        className="w-full h-full will-change-transform"
                        style={{
                          transform: `rotate(${wheelAngle}deg)`,
                          transition: isSpinning
                            ? 'transform 6.4s cubic-bezier(0.05, 0.91, 0.08, 1)'
                            : 'none',
                        }}
                      >
                        <svg viewBox="0 0 400 400" className="w-full h-full overflow-visible">
                          <defs>
                            <radialGradient id="wheelHubGradSteady" cx="42%" cy="32%" r="68%">
                              <stop offset="0%" stopColor="#FEF9C3" />
                              <stop offset="45%" stopColor="#F59E0B" />
                              <stop offset="88%" stopColor="#B45309" />
                              <stop offset="100%" stopColor="#78350F" />
                            </radialGradient>
                            <radialGradient id="wedgeDepthOverlay" cx="50%" cy="50%" r="50%">
                              <stop offset="22%" stopColor="rgba(255,255,255,0.12)" />
                              <stop offset="68%" stopColor="rgba(255,255,255,0)" />
                              <stop offset="100%" stopColor="rgba(2,6,23,0.34)" />
                            </radialGradient>
                            <radialGradient id="pegMetalGrad" cx="34%" cy="30%" r="66%">
                              <stop offset="0%" stopColor="#FFFFFF" />
                              <stop offset="35%" stopColor="#FEF08A" />
                              <stop offset="75%" stopColor="#D97706" />
                              <stop offset="100%" stopColor="#451A03" />
                            </radialGradient>
                          </defs>

                          {/* Outer Pin Track Ring */}
                          <circle cx="200" cy="200" r="196" fill="#071226" />

                          {wheelSegments.map((seg, idx) => {
                            const startAngle = idx * sliceAngle;
                            const endAngle = (idx + 1) * sliceAngle;
                            const midAngle = startAngle + sliceAngle / 2;
                            const pathD = createWedgePath(200, 200, 189, startAngle, endAngle);
                            const fontSizeMain = wheelSegments.length > 10 ? 16 : wheelSegments.length > 6 ? 18 : 21;

                            return (
                              <g key={seg.id}>
                                <path
                                  d={pathD}
                                  fill={seg.bgColor}
                                  stroke="rgba(255,255,255,0.26)"
                                  strokeWidth="1.4"
                                />
                                <g transform={`translate(200, 200) rotate(${midAngle})`}>
                                  <text
                                    x="0"
                                    y="-124"
                                    textAnchor="middle"
                                    fill={seg.textColor}
                                    fontSize={fontSizeMain}
                                    fontWeight="900"
                                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                                    style={{ filter: 'drop-shadow(0 1px 1.5px rgba(0,0,0,0.45))' }}
                                  >
                                    {seg.label}
                                  </text>
                                </g>
                              </g>
                            );
                          })}

                          {/* Radial Physical Depth & Pinstripe Rings */}
                          <circle cx="200" cy="200" r="189" fill="url(#wedgeDepthOverlay)" pointerEvents="none" />
                          <circle
                            cx="200"
                            cy="200"
                            r="176"
                            fill="none"
                            stroke="rgba(253,224,71,0.34)"
                            strokeWidth="1.2"
                            strokeDasharray="3 4"
                            pointerEvents="none"
                          />
                          <circle
                            cx="200"
                            cy="200"
                            r="189"
                            fill="none"
                            stroke="rgba(254,240,138,0.55)"
                            strokeWidth="2"
                            pointerEvents="none"
                          />

                          {/* 3D Metallic Divider Pins on Boundary Spokes */}
                          {wheelSegments.map((seg, idx) => {
                            const startAngle = idx * sliceAngle;
                            const pegPos = polarToCartesian(200, 200, 186, startAngle);
                            return (
                              <g key={`peg-${seg.id}`}>
                                <circle
                                  cx={pegPos.x + 1}
                                  cy={pegPos.y + 1.5}
                                  r="4.4"
                                  fill="rgba(0,0,0,0.55)"
                                />
                                <circle
                                  cx={pegPos.x}
                                  cy={pegPos.y}
                                  r="4.2"
                                  fill="url(#pegMetalGrad)"
                                  stroke="#040B1A"
                                  strokeWidth="0.9"
                                />
                              </g>
                            );
                          })}

                          {/* Machined Center Brass Collar */}
                          <circle
                            cx="200"
                            cy="200"
                            r="47"
                            fill="#061228"
                            stroke="rgba(254,240,138,0.75)"
                            strokeWidth="2.5"
                          />
                          <circle cx="200" cy="200" r="39" fill="url(#wheelHubGradSteady)" />
                        </svg>
                      </div>

                      {/* Stationary Studio Overhead Glass & Rim Light Overlay (Does NOT Rotate) */}
                      <svg
                        viewBox="0 0 400 400"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 w-full h-full z-10"
                      >
                        <defs>
                          <linearGradient id="wheelStudioSheen" x1="15%" y1="5%" x2="72%" y2="75%">
                            <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
                            <stop offset="32%" stopColor="rgba(255,255,255,0.06)" />
                            <stop offset="56%" stopColor="rgba(255,255,255,0)" />
                            <stop offset="100%" stopColor="rgba(0,0,0,0.22)" />
                          </linearGradient>
                        </defs>
                        <circle cx="200" cy="200" r="196" fill="url(#wheelStudioSheen)" />
                      </svg>

                      {/* Tactile Machined Center Spin Cap */}
                      <button
                        type="button"
                        onClick={handleSpinClick}
                        disabled={isSpinning || (Boolean(user) && !canSpin)}
                        aria-label="Spin wheel"
                        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[54px] h-[54px] sm:w-[70px] sm:h-[70px] rounded-full bg-gradient-to-b from-[#0E2857] to-[#040E21] border-2 border-[#FDE047] text-white flex flex-col items-center justify-center shadow-[0_8px_22px_rgba(0,0,0,0.72),inset_0_1px_2px_rgba(255,255,255,0.3)] hover:scale-105 hover:brightness-110 active:scale-95 disabled:opacity-75 disabled:hover:scale-100 transition-all cursor-pointer z-20"
                      >
                        <RotateCw
                          className={`w-4 h-4 sm:w-5 sm:h-5 text-[#FDE047] ${
                            isSpinning ? 'animate-spin' : ''
                          }`}
                        />
                        <span className="font-mono text-[8px] sm:text-[9px] font-extrabold tracking-widest uppercase text-amber-200 mt-0.5">
                          SPIN
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Minimal Action & Result Column */}
            <div className="lg:col-span-6 space-y-3.5 sm:space-y-4 text-white">
              {/* Minimal 3-Stat Bar */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
                <div className="rounded-xl bg-white/8 border border-white/12 px-2 py-2 sm:p-3">
                  <span className="block text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Spins
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-base font-extrabold text-white tabular-nums">
                    {!user
                      ? `${SPIN_MAX_PER_MONTH}/mo`
                      : isAdmin
                      ? 'Unlimited'
                      : `${quotaStatus.remainingThisMonth}/${SPIN_MAX_PER_MONTH}`}
                  </span>
                </div>

                <div className="rounded-xl bg-white/8 border border-white/12 px-2 py-2 sm:p-3">
                  <span className="block text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Gap
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-base font-extrabold text-[#FDE047] tabular-nums">
                    {isAdmin ? '0d' : `${SPIN_COOLDOWN_DAYS}d`}
                  </span>
                </div>

                <div className="rounded-xl bg-white/8 border border-white/12 px-2 py-2 sm:p-3">
                  <span className="block text-[9.5px] sm:text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Win
                  </span>
                  <span className="mt-0.5 block font-mono text-sm sm:text-base font-extrabold text-[#00CFFF] tabular-nums">
                    {Math.round(SPIN_WIN_PROBABILITY * 100)}%
                  </span>
                </div>
              </div>

              {/* Primary Spin Action or Cooldown Lock */}
              {!user ? (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    onOpenAuth();
                  }}
                  className="motion-press cta-sheen w-full h-12 sm:h-[52px] rounded-xl sm:rounded-2xl bg-gradient-to-r from-[#FF7A00] to-[#F59E0B] hover:from-[#EA580C] hover:to-[#D97706] text-white font-hero text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_14px_30px_-8px_rgba(255,122,0,0.65)] cursor-pointer transition-all"
                >
                  <LogIn className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>Sign In to Spin</span>
                </button>
              ) : canSpin ? (
                <button
                  type="button"
                  onClick={handleSpinClick}
                  disabled={isSpinning}
                  className="motion-press cta-sheen w-full h-12 sm:h-[52px] rounded-xl sm:rounded-2xl bg-gradient-to-r from-[#FF7A00] to-[#F59E0B] hover:from-[#EA580C] hover:to-[#D97706] disabled:opacity-65 text-white font-hero text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_14px_30px_-8px_rgba(255,122,0,0.65)] cursor-pointer transition-all"
                >
                  <RotateCw className={`w-4 h-4 sm:w-5 sm:h-5 ${isSpinning ? 'animate-spin' : ''}`} />
                  <span>{isSpinning ? 'Spinning...' : 'Spin Now'}</span>
                </button>
              ) : (
                <div className="rounded-xl sm:rounded-2xl bg-white/8 border border-amber-400/30 p-3 sm:p-4 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-[#FDE047] shrink-0" />
                    <p className="text-xs sm:text-sm font-bold text-white truncate">
                      {quotaStatus.blockReason === 'monthly_limit'
                        ? 'Monthly limit reached'
                        : `Unlocks ${unlockDateText}`}
                    </p>
                  </div>
                  {quotaStatus.cooldownRemainingMs > 0 && (
                    <div className="font-mono text-xs font-extrabold text-[#FDE047] tabular-nums shrink-0">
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
                      ? 'bg-emerald-500/20 border-emerald-400/55'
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
                        <span className="font-mono text-xs sm:text-sm font-black tracking-wider text-[#FDE047] break-all">
                          {latestResult.voucher.code}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyCode(latestResult.voucher!.code)}
                            className="motion-press min-h-[40px] px-3.5 rounded-xl bg-white/12 hover:bg-white/22 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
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
                            className="motion-press min-h-[40px] px-4 rounded-xl bg-[#0866F5] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center space-y-1">
                      <p className="font-hero text-sm sm:text-base font-bold text-slate-100 leading-snug">
                        আপনার চুদলিংপং ভাগ্য, তাই আপনি কিছু পাননি 😅
                      </p>
                      {!isAdmin && (
                        <p className="font-mono text-[11px] text-slate-400">
                          {SPIN_COOLDOWN_DAYS}d cooldown
                        </p>
                      )}
                    </div>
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
                          className="h-9 sm:h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#071A3D] inline-flex items-center gap-1.5 cursor-pointer"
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
                          className={`flex-1 h-9 sm:h-8 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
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
