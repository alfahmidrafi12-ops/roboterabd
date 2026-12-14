import React from 'react';
import { LayoutGrid, Store, Truck, UserRound } from 'lucide-react';

interface MobileBottomNavProps {
  activePage?: 'shop' | 'track' | 'offers';
  isSignedIn: boolean;
  isWhatsAppOpen?: boolean;
  onGoHome: () => void;
  onOpenDepartments: () => void;
  onTrackOrder: () => void;
  onOpenWhatsApp: () => void;
  onOpenAuth: () => void;
}

const WhatsAppNavGlyph: React.FC<{ className?: string }> = ({ className = 'w-[18px] h-[18px]' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M12.03 2C6.51 2 2.02 6.48 2.02 12c0 1.76.46 3.48 1.34 5L2 22l5.13-1.34A9.96 9.96 0 0 0 12.03 22c5.52 0 10-4.48 10-10S17.55 2 12.03 2Zm5.82 14.18c-.25.7-1.44 1.34-2 1.42-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.02-1.3-4.99-4.35-5.14-4.55-.15-.2-1.23-1.64-1.23-3.13s.78-2.22 1.06-2.52c.28-.3.61-.38.81-.38.2 0 .41 0 .59.01.19.01.44-.07.69.53.25.6.86 2.09.94 2.24.08.15.13.33.02.53-.1.2-.15.33-.31.51-.15.18-.32.4-.46.54-.15.15-.31.32-.13.62.18.3.79 1.3 1.7 2.11 1.17 1.04 2.15 1.36 2.46 1.51.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.67-.15.28.1 1.75.83 2.05.98.3.15.5.22.58.35.08.13.08.73-.17 1.43Z" />
  </svg>
);

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activePage = 'shop',
  isSignedIn,
  isWhatsAppOpen = false,
  onGoHome,
  onOpenDepartments,
  onTrackOrder,
  onOpenWhatsApp,
  onOpenAuth,
}) => {
  return (
    <nav
      aria-label="Mobile app navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/[0.98] border-t border-slate-200/85 shadow-[0_-8px_24px_-8px_rgba(7,26,61,0.12)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-14 px-1">
        <button
          type="button"
          onClick={onGoHome}
          className={`group relative min-w-0 min-h-[44px] flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform duration-150 ${
            activePage === 'shop' ? 'text-[#087BFF]' : 'text-slate-500'
          }`}
        >
          {activePage === 'shop' && (
            <span
              className="animate-spring-pop absolute top-0 w-7 h-[2.5px] rounded-full bg-[#087BFF]"
              aria-hidden="true"
            />
          )}
          <span
            className={`w-11 h-7 rounded-full flex items-center justify-center transition-colors ${
              activePage === 'shop' ? 'bg-[#EFF6FF]' : ''
            }`}
          >
            <Store
              className="w-[18px] h-[18px]"
              strokeWidth={activePage === 'shop' ? 2.2 : 1.8}
            />
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              activePage === 'shop' ? 'font-bold text-[#071A3D]' : 'font-medium text-slate-600'
            }`}
          >
            Shop
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenDepartments}
          className="group relative flex flex-col items-center justify-center gap-0.5 text-slate-500 active:scale-95 transition-transform duration-150"
        >
          <span className="w-11 h-7 rounded-full flex items-center justify-center">
            <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={1.8} />
          </span>
          <span className="text-[10px] font-medium leading-none tracking-tight text-slate-600">
            Depts
          </span>
        </button>

        <button
          type="button"
          onClick={onTrackOrder}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform duration-150 ${
            activePage === 'track' ? 'text-[#087BFF]' : 'text-slate-500'
          }`}
        >
          {activePage === 'track' && (
            <span
              className="animate-spring-pop absolute top-0 w-7 h-[2.5px] rounded-full bg-[#087BFF]"
              aria-hidden="true"
            />
          )}
          <span
            className={`w-11 h-7 rounded-full flex items-center justify-center transition-colors ${
              activePage === 'track' ? 'bg-[#EFF6FF]' : ''
            }`}
          >
            <Truck
              className="w-[18px] h-[18px]"
              strokeWidth={activePage === 'track' ? 2.2 : 1.8}
            />
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              activePage === 'track' ? 'font-bold text-[#071A3D]' : 'font-medium text-slate-600'
            }`}
          >
            Track
          </span>
        </button>

        <button
          type="button"
          data-whatsapp-trigger="true"
          onClick={onOpenWhatsApp}
          aria-expanded={isWhatsAppOpen}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform duration-150 ${
            isWhatsAppOpen ? 'text-[#128C7E]' : 'text-[#128C7E]'
          }`}
        >
          {isWhatsAppOpen && (
            <span
              className="animate-spring-pop absolute top-0 w-7 h-[2.5px] rounded-full bg-[#25D366]"
              aria-hidden="true"
            />
          )}
          <span
            className={`relative w-11 h-7 rounded-full flex items-center justify-center transition-colors ${
              isWhatsAppOpen ? 'bg-[#25D366] text-white shadow-xs' : 'bg-[#ECFDF3] text-[#128C7E]'
            }`}
          >
            <WhatsAppNavGlyph className="w-[18px] h-[18px]" />
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              isWhatsAppOpen ? 'font-bold text-[#075E54]' : 'font-semibold text-[#128C7E]'
            }`}
          >
            WhatsApp
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenAuth}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform duration-150 ${
            isSignedIn ? 'text-[#087BFF]' : 'text-slate-500'
          }`}
        >
          <span
            className={`relative w-11 h-7 rounded-full flex items-center justify-center transition-colors ${
              isSignedIn ? 'bg-[#EFF6FF]' : ''
            }`}
          >
            <UserRound className="w-[18px] h-[18px]" strokeWidth={isSignedIn ? 2.1 : 1.8} />
            {isSignedIn && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-2.5 w-1.5 h-1.5 rounded-full bg-[#10B981] ring-1 ring-white"
              />
            )}
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              isSignedIn ? 'font-bold text-[#071A3D]' : 'font-medium text-slate-600'
            }`}
          >
            {isSignedIn ? 'Orders' : 'Account'}
          </span>
        </button>
      </div>
    </nav>
  );
};
