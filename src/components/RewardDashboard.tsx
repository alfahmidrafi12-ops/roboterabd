import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  History,
  RefreshCw,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  calculateRewardValueBdt,
  ensureCustomerRewardBalance,
  getRewardTierName,
  MIN_ORDER_FOR_REWARD_BDT,
  MIN_REWARD_REDEEM_POINTS,
  REWARD_BDT_PER_100_POINTS,
  REWARD_POINTS_PER_1000_BDT,
  subscribeCustomerRewardBalance,
  subscribeCustomerRewardTransactions,
} from '../lib/firebase';
import { getLoyaltyTierMeta } from '../lib/loyalty';
import { playTapSound } from '../lib/sound';
import {
  CustomerRewardBalance,
  RewardTransaction,
  RewardTransactionStatus,
  RewardTransactionType,
} from '../types/store';

interface RewardDashboardProps {
  user: User;
}

const LOYALTY_TIERS = [
  { name: 'Circuit Starter', minPoints: 0 },
  { name: 'Lab Builder', minPoints: 1000 },
  { name: 'Robotics Pro', minPoints: 5000 },
  { name: 'Autonomous Pioneer', minPoints: 10000 },
] as const;

const TX_TYPE_LABELS: Record<RewardTransactionType, string> = {
  earned: 'Order Reward',
  redeemed: 'Checkout Redemption',
  welcome_bonus: 'Welcome Bonus',
  first_order_bonus: 'First Order Bonus',
  referral_bonus: 'Referral Bonus',
  campaign_bonus: 'Campaign Bonus',
  birthday_bonus: 'Birthday Bonus',
  manual_add: 'Admin Bonus',
  manual_deduct: 'Admin Adjustment',
  expired: 'Points Expired',
  reversed: 'Order Reversal',
};

const STATUS_BADGE_CONFIG: Record<
  RewardTransactionStatus,
  { cls: string; icon: React.ComponentType<{ className?: string }> }
> = {
  Earned: {
    cls: 'bg-teal-50 text-[#0F766E] border-teal-200',
    icon: CheckCircle2,
  },
  Pending: {
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Clock,
  },
  Redeemed: {
    cls: 'bg-blue-50 text-[#0866F5] border-blue-200',
    icon: ArrowUpRight,
  },
  Expired: {
    cls: 'bg-slate-100 text-slate-600 border-slate-300',
    icon: History,
  },
  Reversed: {
    cls: 'bg-red-50 text-red-700 border-red-200',
    icon: RotateCcw,
  },
};

function formatTxDate(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null) {
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('en-BD', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return new Date((ts as { seconds: number }).seconds * 1000).toLocaleString('en-BD', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    }
  }
  return 'Recent';
}

export const RewardDashboard: React.FC<RewardDashboardProps> = ({ user }) => {
  const [balance, setBalance] = useState<CustomerRewardBalance | null>(null);
  const [transactions, setTransactions] = useState<RewardTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [txFilter, setTxFilter] = useState<'all' | RewardTransactionStatus>('all');

  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    setLoading(true);
    setError('');

    ensureCustomerRewardBalance(user.uid).catch(() => {
      // Safe fallback; listeners still mount cleanly
    });

    let balLoaded = false;
    let txLoaded = false;

    const markReady = () => {
      if (active && balLoaded && txLoaded) {
        setLoading(false);
      }
    };

    const unsubBal = subscribeCustomerRewardBalance(
      user.uid,
      (bal) => {
        if (!active) return;
        setBalance(bal);
        balLoaded = true;
        markReady();
      },
      (err) => {
        if (!active) return;
        console.error('Reward balance subscription failed:', err);
        setError('Unable to load your reward balance right now.');
        setLoading(false);
      }
    );

    const unsubTx = subscribeCustomerRewardTransactions(
      user.uid,
      (txs) => {
        if (!active) return;
        setTransactions(txs);
        txLoaded = true;
        markReady();
      },
      (err) => {
        if (!active) return;
        console.error('Reward transactions subscription failed:', err);
        txLoaded = true;
        markReady();
      }
    );

    return () => {
      active = false;
      unsubBal();
      unsubTx();
    };
  }, [user?.uid, reloadKey]);

  const availablePoints = Math.max(0, balance?.availablePoints ?? 0);
  const pendingPoints = Math.max(0, balance?.pendingPoints ?? 0);
  const lifetimeEarned = Math.max(0, balance?.lifetimeEarned ?? 0);
  const lifetimeRedeemed = Math.max(0, balance?.lifetimeRedeemed ?? 0);

  const bdtValue = calculateRewardValueBdt(availablePoints);
  const formattedBdtValue = bdtValue.toLocaleString('en-BD', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  // 100-point (৳8) checkout reward cycle tracker
  const cycleSize = MIN_REWARD_REDEEM_POINTS;
  const currentCyclePoints =
    availablePoints > 0 && availablePoints % cycleSize === 0
      ? cycleSize
      : availablePoints % cycleSize;
  const cyclePct = Math.min(100, Math.round((currentCyclePoints / cycleSize) * 100));
  const pointsNeededForNextReward =
    availablePoints > 0 && availablePoints % cycleSize === 0
      ? 0
      : cycleSize - (availablePoints % cycleSize);
  const unlockedRewardBlocks = Math.floor(availablePoints / cycleSize);

  // Loyalty Tier calculation
  const loyaltyTierMeta = getLoyaltyTierMeta(balance);
  const LoyaltyTierIcon = loyaltyTierMeta.icon;
  const currentTierName = loyaltyTierMeta.name || getRewardTierName(lifetimeEarned);
  const currentTierIdx = Math.max(
    0,
    LOYALTY_TIERS.findIndex((t) => t.name === currentTierName)
  );
  const currentTier = LOYALTY_TIERS[currentTierIdx] ?? LOYALTY_TIERS[0];
  const nextTier = LOYALTY_TIERS[currentTierIdx + 1] ?? null;

  const tierProgressPct = nextTier
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round(
            ((lifetimeEarned - currentTier.minPoints) /
              (nextTier.minPoints - currentTier.minPoints)) *
              100
          )
        )
      )
    : 100;
  const pointsToNextTier = nextTier ? Math.max(0, nextTier.minPoints - lifetimeEarned) : 0;

  const filteredTransactions =
    txFilter === 'all' ? transactions : transactions.filter((t) => t.status === txFilter);

  if (loading) {
    return (
      <div className="space-y-4 animate-tab-enter" aria-busy="true">
        <div className="h-40 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 animate-pulse p-5 flex flex-col justify-between">
          <div className="h-4 w-36 rounded bg-slate-200/70" />
          <div className="h-8 w-44 rounded bg-slate-200" />
          <div className="grid grid-cols-3 gap-3">
            <div className="h-9 rounded-xl bg-white border border-slate-200/70" />
            <div className="h-9 rounded-xl bg-white border border-slate-200/70" />
            <div className="h-9 rounded-xl bg-white border border-slate-200/70" />
          </div>
        </div>
        <div className="h-24 rounded-2xl bg-[#F8FAFC] animate-pulse" />
        <div className="h-28 rounded-2xl bg-[#F8FAFC] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-tab-enter">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              playTapSound();
              setReloadKey((k) => k + 1);
            }}
            className="motion-press font-semibold underline hover:no-underline shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Luminous Pearl-Sapphire Balance Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#F2F7FF] via-white to-[#E8F1FF] border border-blue-200/85 p-5 sm:p-6 shadow-[0_12px_30px_-16px_rgba(8,102,245,0.2)] space-y-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-12 w-48 h-48 rounded-full bg-[radial-gradient(circle,rgba(8,123,255,0.15)_0%,transparent_70%)]"
        />
        <div className="relative z-10 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#0866F5] to-[#0284C7] text-white flex items-center justify-center shadow-[0_8px_20px_-6px_rgba(8,102,245,0.55)] shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${loyaltyTierMeta.passBadgeClass}`}
              >
                <LoyaltyTierIcon className={`w-3 h-3 shrink-0 ${loyaltyTierMeta.iconClass}`} />
                <span>{currentTierName}</span>
              </span>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-3xl sm:text-[34px] font-extrabold tracking-tight text-[#071A3B] tabular-nums leading-none">
                  {availablePoints.toLocaleString('en-IN')}
                </span>
                <span className="text-xs font-semibold text-[#64748B]">
                  Points Available
                </span>
              </div>
            </div>
          </div>

          <div className="px-3.5 py-2 rounded-xl bg-white/95 border border-blue-200/80 text-right shadow-[0_2px_10px_-4px_rgba(8,102,245,0.12)] shrink-0">
            <p className="text-[11px] font-medium text-[#64748B]">Checkout Value</p>
            <p className="font-mono text-base sm:text-lg font-extrabold text-[#0866F5] tabular-nums leading-tight">
              ৳{formattedBdtValue}
            </p>
          </div>
        </div>

        <div className="relative z-10 grid grid-cols-3 divide-x divide-blue-200/60 pt-3.5 border-t border-blue-200/60">
          <div className="pr-3">
            <p className="text-[11px] text-[#64748B] truncate">Pending</p>
            <p className="font-mono text-sm font-bold text-amber-700 tabular-nums mt-0.5">
              {pendingPoints.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="px-3">
            <p className="text-[11px] text-[#64748B] truncate">Lifetime Earned</p>
            <p className="font-mono text-sm font-bold text-[#0F766E] tabular-nums mt-0.5">
              {lifetimeEarned.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="pl-3">
            <p className="text-[11px] text-[#64748B] truncate">Redeemed</p>
            <p className="font-mono text-sm font-bold text-[#071A3B] tabular-nums mt-0.5">
              {lifetimeRedeemed.toLocaleString('en-IN')}
            </p>
          </div>
        </div>
      </div>

      {/* Progress Trackers: Next ৳8 Reward + Loyalty Tier */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-2.5 shadow-[0_4px_16px_-10px_rgba(15,23,42,0.08)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-100 text-[#0866F5] flex items-center justify-center shrink-0">
                <Coins className="w-3.5 h-3.5" />
              </div>
              <p className="font-hero text-xs sm:text-sm font-bold text-[#071A3B] truncate">
                Next ৳{REWARD_BDT_PER_100_POINTS} Reward
              </p>
            </div>
            <span className="font-mono text-[11px] font-bold text-[#0866F5] tabular-nums shrink-0">
              {currentCyclePoints.toLocaleString('en-IN')}/{cycleSize} pts
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0866F5] to-[#0F766E] transition-all duration-500"
              style={{ width: `${cyclePct}%` }}
            />
          </div>

          <p className="text-[11.5px] text-[#64748B]">
            {pointsNeededForNextReward === 0 ? (
              <>
                <strong className="font-mono text-[#0F766E] tabular-nums">
                  {unlockedRewardBlocks} × ৳{REWARD_BDT_PER_100_POINTS}
                </strong>{' '}
                (৳{(unlockedRewardBlocks * REWARD_BDT_PER_100_POINTS).toLocaleString('en-IN')}) ready to redeem at checkout.
              </>
            ) : (
              <>
                <strong className="font-mono text-[#071A3B] tabular-nums">
                  {pointsNeededForNextReward.toLocaleString('en-IN')} more points
                </strong>{' '}
                to unlock ৳{REWARD_BDT_PER_100_POINTS} off.
              </>
            )}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-2.5 shadow-[0_4px_16px_-10px_rgba(15,23,42,0.08)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-teal-50 border border-teal-100 text-[#0F766E] flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
              <p className="font-hero text-xs sm:text-sm font-bold text-[#071A3B] truncate">
                {nextTier ? `${currentTier.name} → ${nextTier.name}` : `Top Tier: ${currentTier.name}`}
              </p>
            </div>
            <span className="font-mono text-[11px] font-bold text-[#0F766E] tabular-nums shrink-0">
              {tierProgressPct}%
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0F766E] to-[#0866F5] transition-all duration-500"
              style={{ width: `${tierProgressPct}%` }}
            />
          </div>

          <p className="text-[11.5px] text-[#64748B]">
            {nextTier
              ? `${pointsToNextTier.toLocaleString('en-IN')} more lifetime points to reach ${nextTier.name}.`
              : 'Maximum Autonomous Pioneer loyalty tier unlocked.'}
          </p>
        </div>
      </div>

      {/* Quiet Loyalty Rules Strip */}
      <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#071A3B]">
          <Cpu className="w-3.5 h-3.5 text-[#0866F5]" />
          <span>Min ৳{MIN_ORDER_FOR_REWARD_BDT.toLocaleString('en-IN')}</span>
        </span>
        <span className="text-[#475569] font-mono tabular-nums">
          {REWARD_POINTS_PER_1000_BDT} pts / ৳1,000
        </span>
        <span className="text-[#475569] font-mono tabular-nums">
          100 pts = ৳{REWARD_BDT_PER_100_POINTS} off
        </span>
        <span className="text-[#0F766E] font-medium">Credited on delivery</span>
      </div>

      {/* Transaction History */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-hero text-sm font-bold text-[#071A3B] inline-flex items-center gap-1.5">
            <History className="w-4 h-4 text-[#0866F5]" />
            <span>Points Ledger</span>
          </h3>

          <div className="flex items-center gap-1.5">
            {(['all', 'Earned', 'Pending', 'Redeemed'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  playTapSound();
                  setTxFilter(status);
                }}
                className={`motion-press px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                  txFilter === status
                    ? 'bg-[#071A3B] border-[#071A3B] text-white'
                    : 'bg-white border-slate-200 text-[#64748B] hover:text-[#071A3B]'
                }`}
              >
                {status === 'all' ? 'All' : status}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                playTapSound();
                setReloadKey((k) => k + 1);
              }}
              aria-label="Refresh reward ledger"
              className="motion-press p-1.5 rounded-lg border border-slate-200 bg-white text-[#64748B] hover:text-[#071A3B] transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="py-8 px-4 bg-[#F8FAFC] rounded-2xl border border-slate-200/85 text-center space-y-2">
            <div className="w-10 h-10 mx-auto rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0866F5]">
              <Sparkles className="w-4 h-4" />
            </div>
            <p className="font-hero text-sm font-bold text-[#071A3B]">
              {transactions.length === 0 ? 'No point transactions yet' : `No ${txFilter.toLowerCase()} entries`}
            </p>
            <p className="text-xs text-[#64748B] max-w-xs mx-auto leading-relaxed">
              Reward points appear as Pending once an order is confirmed and credit to your
              available balance upon delivery.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredTransactions.map((tx) => {
              const cfg = STATUS_BADGE_CONFIG[tx.status] || STATUS_BADGE_CONFIG.Pending;
              const StatusIcon = cfg.icon;
              const isDebit =
                tx.transactionType === 'redeemed' ||
                tx.transactionType === 'manual_deduct' ||
                tx.transactionType === 'expired' ||
                tx.status === 'Reversed';

              return (
                <div
                  key={tx.id}
                  className="rounded-xl border border-slate-300/85 bg-white p-3.5 flex items-start justify-between gap-3 hover:border-[#0866F5]/60 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display text-xs font-bold text-[#071A3B]">
                        {TX_TYPE_LABELS[tx.transactionType] || 'Reward Update'}
                      </span>
                      {tx.orderId && (
                        <span className="font-mono text-[10.5px] font-semibold text-[#0866F5]">
                          #{tx.orderId}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${cfg.cls}`}
                      >
                        <StatusIcon className="w-3 h-3 shrink-0" />
                        <span>{tx.status}</span>
                      </span>
                    </div>
                    <p className="text-xs text-[#334155] leading-snug">{tx.description}</p>
                    <p className="font-mono text-[10px] text-[#64748B]">
                      {formatTxDate(tx.createdAt)}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center gap-0.5 font-mono text-sm font-extrabold tabular-nums ${
                        isDebit
                          ? 'text-red-700'
                          : tx.status === 'Pending'
                          ? 'text-amber-700'
                          : 'text-[#0F766E]'
                      }`}
                    >
                      {isDebit ? (
                        <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {isDebit ? '-' : '+'}
                        {Math.abs(tx.points).toLocaleString('en-IN')}
                      </span>
                    </span>
                    <p className="font-mono text-[10px] text-[#64748B]">pts</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
