import { Award, Cpu, Sparkles, Zap } from 'lucide-react';
import React from 'react';
import { CustomerRewardBalance } from '../types/store';

export type LoyaltyTierId = 'starter' | 'builder' | 'pro' | 'pioneer';

export interface LoyaltyTierBadgeMeta {
  id: LoyaltyTierId;
  name: string;
  shortLabel: string;
  minPoints: number;
  nextTierName: string | null;
  nextTierMinPoints: number | null;
  icon: React.ComponentType<{ className?: string }>;
  pillClass: string;
  iconClass: string;
  dotClass: string;
  passBadgeClass: string;
}

export const LOYALTY_TIER_DEFINITIONS: readonly LoyaltyTierBadgeMeta[] = [
  {
    id: 'starter',
    name: 'Circuit Starter',
    shortLabel: 'Starter',
    minPoints: 0,
    nextTierName: 'Lab Builder',
    nextTierMinPoints: 1000,
    icon: Cpu,
    pillClass:
      'bg-[#F1F5F9] text-[#334155] border-slate-200/95 shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
    iconClass: 'text-[#0866F5]',
    dotClass: 'bg-[#0866F5]',
    passBadgeClass:
      'bg-white/95 text-[#0866F5] border-blue-200/90 shadow-[0_2px_8px_-3px_rgba(8,102,245,0.18)]',
  },
  {
    id: 'builder',
    name: 'Lab Builder',
    shortLabel: 'Builder',
    minPoints: 1000,
    nextTierName: 'Robotics Pro',
    nextTierMinPoints: 5000,
    icon: Award,
    pillClass:
      'bg-[#EFF6FF] text-[#0057E7] border-blue-200/90 shadow-[0_2px_6px_-2px_rgba(8,102,245,0.16)]',
    iconClass: 'text-[#0866F5]',
    dotClass: 'bg-[#0866F5]',
    passBadgeClass:
      'bg-gradient-to-r from-[#EFF6FF] to-[#E0F2FE] text-[#0057E7] border-blue-300/80 shadow-[0_3px_10px_-4px_rgba(8,102,245,0.28)]',
  },
  {
    id: 'pro',
    name: 'Robotics Pro',
    shortLabel: 'Pro',
    minPoints: 5000,
    nextTierName: 'Autonomous Pioneer',
    nextTierMinPoints: 10000,
    icon: Zap,
    pillClass:
      'bg-[#ECFDF5] text-[#0F766E] border-teal-200/95 shadow-[0_2px_6px_-2px_rgba(15,118,110,0.16)]',
    iconClass: 'text-[#0F766E]',
    dotClass: 'bg-[#0F766E]',
    passBadgeClass:
      'bg-gradient-to-r from-[#ECFDF5] to-[#E6FFFA] text-[#0F766E] border-teal-300/85 shadow-[0_3px_10px_-4px_rgba(15,118,110,0.28)]',
  },
  {
    id: 'pioneer',
    name: 'Autonomous Pioneer',
    shortLabel: 'Pioneer',
    minPoints: 10000,
    nextTierName: null,
    nextTierMinPoints: null,
    icon: Sparkles,
    pillClass:
      'bg-gradient-to-r from-[#FFFBEB] to-[#EEF2FF] text-[#92400E] border-amber-300/90 shadow-[0_2px_8px_-3px_rgba(217,119,6,0.25)]',
    iconClass: 'text-[#D97706]',
    dotClass: 'bg-[#D97706]',
    passBadgeClass:
      'bg-gradient-to-r from-[#FFFBEB] via-[#FEF3C7] to-[#EEF2FF] text-[#92400E] border-amber-300/90 shadow-[0_4px_12px_-4px_rgba(217,119,6,0.34)]',
  },
] as const;

export function getLoyaltyTierMeta(
  balance?: CustomerRewardBalance | null
): LoyaltyTierBadgeMeta {
  const lifetime = Math.max(0, Number(balance?.lifetimeEarned) || 0);
  const available = Math.max(0, Number(balance?.availablePoints) || 0);
  const effectivePts = Math.max(lifetime, available);

  let computed = LOYALTY_TIER_DEFINITIONS[0];
  for (let i = LOYALTY_TIER_DEFINITIONS.length - 1; i >= 0; i--) {
    if (effectivePts >= LOYALTY_TIER_DEFINITIONS[i].minPoints) {
      computed = LOYALTY_TIER_DEFINITIONS[i];
      break;
    }
  }

  const named = balance?.tierName?.trim();
  if (named) {
    const matchedByName = LOYALTY_TIER_DEFINITIONS.find(
      (tier) => tier.name.toLowerCase() === named.toLowerCase()
    );
    if (matchedByName && matchedByName.minPoints >= computed.minPoints) {
      return matchedByName;
    }
  }

  return computed;
}
