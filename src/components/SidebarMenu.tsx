import React from 'react';
import {
  ChevronRight,
  Cpu,
  LayoutGrid,
  MessageCircle,
  PackageSearch,
  ShieldCheck,
  User as UserIcon,
  UserRound,
  X,
} from 'lucide-react';
import { t } from '../lib/i18n';
import { getLoyaltyTierMeta } from '../lib/loyalty';
import { CategoryId, CategoryItem, CustomerRewardBalance, StoreLanguage } from '../types/store';
import { BrandLogo } from './BrandLogo';
import { HardwareArtwork } from './HardwareArtwork';
import { PWAInstallButton } from './PWAInstallButton';
import { WHATSAPP_URL } from './WhatsAppButton';

interface SidebarMenuProps {
  isOpen: boolean;
  language?: StoreLanguage;
  categories: CategoryItem[];
  activeCategory: CategoryId;
  isSignedIn?: boolean;
  userEmail?: string | null;
  userPhone?: string | null;
  rewardBalance?: CustomerRewardBalance | null;
  onClose: () => void;
  onSelectCategory: (categoryId: CategoryId) => void;
  onOpenAuth: () => void;
  onOpenAdmin: () => void;
  onOpenTracking: () => void;
  onOpenMakerHub?: () => void;
}

export const SidebarMenu: React.FC<SidebarMenuProps> = ({
  isOpen,
  language = 'en',
  categories,
  activeCategory,
  isSignedIn,
  userEmail,
  userPhone,
  rewardBalance = null,
  onClose,
  onSelectCategory,
  onOpenAuth,
  onOpenAdmin,
  onOpenTracking,
  onOpenMakerHub,
}) => {
  if (!isOpen) return null;

  const loyaltyTier = getLoyaltyTierMeta(rewardBalance);
  const LoyaltyTierIcon = loyaltyTier.icon;

  const visibleCategories = categories.filter((c) => c.active !== false);

  const handlePick = (id: CategoryId) => {
    onSelectCategory(id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="animate-fade-in fixed inset-0 bg-[#071A3B]/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="animate-drawer-in-left relative w-[84vw] max-w-[320px] md:w-80 md:max-w-[85vw] bg-white h-full shadow-2xl z-10 border-r border-slate-200 rounded-r-2xl md:rounded-none overflow-hidden">
        {/* MOBILE-ONLY POLISHED DRAWER (< 768px) */}
        <div className="md:hidden flex flex-col h-full">
          {/* Branded Navy Header + Integrated Account Card */}
          <div className="bg-[#071A3B] text-white px-4 pt-4 pb-3.5 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo size="sm" className="border-white/20 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#38BDF8] leading-none mb-1">
                    Robotera BD
                  </p>
                  <h2 className="font-hero text-base font-extrabold text-white leading-none truncate">
                    All Departments
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close departments menu"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-left transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-[#087BFF]/30 border border-[#38BDF8]/30 flex items-center justify-center shrink-0">
                  <UserRound className="w-3.5 h-3.5 text-[#38BDF8]" />
                </span>
                <span className="text-xs font-semibold text-white truncate">
                  {isSignedIn ? userEmail || userPhone || 'My Account' : 'Sign In / Create Account'}
                </span>
              </div>
              {isSignedIn ? (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold shrink-0 ${loyaltyTier.pillClass}`}
                >
                  <LoyaltyTierIcon className={`w-2.5 h-2.5 shrink-0 ${loyaltyTier.iconClass}`} />
                  <span>{loyaltyTier.shortLabel}</span>
                </span>
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              )}
            </button>
          </div>

          {/* Spacious Visual Department List */}
          <nav className="flex-1 overflow-y-auto no-scrollbar px-3 py-3 space-y-1 bg-white">
            <button
              type="button"
              onClick={() => handlePick('all')}
              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-semibold transition-colors ${
                activeCategory === 'all'
                  ? 'bg-[#EFF6FF] text-[#087BFF] border border-[#087BFF]/25'
                  : 'text-[#071A3D] hover:bg-[#F5F8FC] border border-transparent'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    activeCategory === 'all'
                      ? 'bg-[#087BFF] text-white'
                      : 'bg-[#F3F7FC] text-[#087BFF] border border-slate-200/70'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </span>
                <span className="truncate">All Robotics &amp; Electronics</span>
              </div>
              <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
            </button>

            <div className="pt-2 pb-1 px-2">
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-slate-400">
                Categories
              </p>
            </div>

            {visibleCategories.map((cat, idx) => {
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handlePick(cat.id)}
                  style={{ '--stagger-delay': `${Math.min(idx * 24, 240)}ms` } as React.CSSProperties}
                  className={`animate-drawer-item-glide motion-press w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl text-[13px] font-medium transition-colors ${
                    isActive
                      ? 'bg-[#EFF6FF] text-[#087BFF] font-semibold border border-[#087BFF]/25'
                      : 'text-[#1E293B] hover:bg-[#F5F8FC] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-[#F5F8FC] border border-slate-200/70 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                      <HardwareArtwork
                        kind={cat.artwork}
                        imageUrl={cat.imageUrl}
                        alt={cat.name}
                        fit="contain"
                        className="w-full h-full"
                      />
                    </span>
                    <span className="truncate text-left">{cat.name}</span>
                  </div>
                  <span
                    className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
                      isActive
                        ? 'bg-[#087BFF] text-white font-semibold'
                        : 'text-slate-400 bg-slate-100/80'
                    }`}
                  >
                    {cat.countLabel.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Clean Compact Single-Row Bottom Strip */}
          <div className="px-3 py-3 border-t border-slate-200/80 bg-[#F8FAFD] flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTracking();
              }}
              className="flex-1 h-[38px] flex items-center justify-center gap-1.5 px-3 rounded-lg bg-white border border-slate-200 hover:border-[#087BFF]/50 text-xs font-semibold text-[#071A3D] transition-colors whitespace-nowrap"
            >
              <PackageSearch className="w-3.5 h-3.5 text-[#087BFF] shrink-0" />
              <span>{t(language, 'nav.trackOrder')}</span>
            </button>
            <div className="flex-1 min-w-0">
              <PWAInstallButton variant="sidebar" />
            </div>
          </div>
        </div>

        {/* DESKTOP DRAWER (>= 768px) — Unchanged */}
        <div className="hidden md:flex md:flex-col h-full">
          <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
            <div className="group flex items-center gap-2.5 min-w-0">
              <BrandLogo size="sm" className="motion-icon-tilt" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">Robotera BD</p>
                <h2 className="font-display text-lg font-bold text-[#071A3B] truncate">All Departments</h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close departments menu"
              className="motion-press p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1">
            <button
              type="button"
              onClick={() => handlePick('all')}
              className={`motion-row group w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeCategory === 'all'
                  ? 'bg-[#0866F5] text-white'
                  : 'text-slate-700 hover:bg-[#F1F5F9]'
              }`}
            >
              <span>All Robotics &amp; Electronics</span>
              <ChevronRight className="w-4 h-4 opacity-70 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>

            {visibleCategories.map((cat, idx) => {
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handlePick(cat.id)}
                  style={{ '--stagger-delay': `${Math.min(idx * 22, 220)}ms` } as React.CSSProperties}
                  className={`animate-drawer-item-glide motion-row w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#0866F5] text-white'
                      : 'text-slate-700 hover:bg-[#F1F5F9]'
                  }`}
                >
                  <span className="truncate">{cat.name}</span>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isActive ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {cat.countLabel.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 bg-[#F1F5F9] space-y-2.5">
            {onOpenMakerHub && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMakerHub();
                }}
                className="motion-press group w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 hover:border-[#0866F5]/60 text-xs font-semibold text-[#071A3D] transition-colors"
              >
                <Cpu className="motion-icon-tilt w-4 h-4 text-[#0866F5] shrink-0" />
                <span>{t(language, 'nav.makerHub')} · BOM &amp; 3D Print</span>
              </button>
            )}

            <PWAInstallButton variant="sidebar" />

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTracking();
              }}
              className="motion-press group w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 hover:border-[#0866F5]/60 text-xs font-semibold text-[#071A3B] transition-colors"
            >
              <PackageSearch className="motion-icon-tilt w-4 h-4 text-[#0D9488] shrink-0" />
              <span>{t(language, 'nav.trackOrder')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="motion-press group w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 hover:border-[#0866F5]/60 text-xs font-semibold text-[#071A3B] transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <UserIcon className="motion-icon-tilt w-4 h-4 text-[#0866F5] shrink-0" />
                <span className="truncate">
                  {isSignedIn ? userEmail || userPhone || 'My Account' : 'Sign In / Create Account'}
                </span>
              </div>
              {isSignedIn && (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold shrink-0 ${loyaltyTier.pillClass}`}
                >
                  <LoyaltyTierIcon className={`w-2.5 h-2.5 shrink-0 ${loyaltyTier.iconClass}`} />
                  <span>{loyaltyTier.shortLabel}</span>
                </span>
              )}
            </button>

            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="cta-sheen motion-press group w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#16A34A] hover:bg-[#16A34A]/90 border border-emerald-400/40 text-white text-xs font-semibold transition-colors"
            >
              <MessageCircle className="motion-icon-tilt w-4 h-4 shrink-0" />
              <span>WhatsApp: +880 1624-987366</span>
            </a>

            <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="truncate">Mirpur-10 &amp; Elephant Rd</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
                className="motion-press inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-[#0866F5] whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Admin Panel</span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
