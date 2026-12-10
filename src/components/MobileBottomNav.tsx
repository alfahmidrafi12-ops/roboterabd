import React, { useEffect, useRef, useState } from 'react';
import { LayoutGrid, Store, Truck, UserRound } from 'lucide-react';
import { AnimatedCartIcon } from './AnimatedCartIcon';

interface MobileBottomNavProps {
  activePage?: 'shop' | 'track' | 'offers';
  cartCount: number;
  cartPulseKey?: number;
  isSignedIn: boolean;
  onGoHome: () => void;
  onOpenDepartments: () => void;
  onTrackOrder: () => void;
  onOpenCart: () => void;
  onOpenAuth: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activePage = 'shop',
  cartCount,
  cartPulseKey = 0,
  isSignedIn,
  onGoHome,
  onOpenDepartments,
  onTrackOrder,
  onOpenCart,
  onOpenAuth,
}) => {
  const [cartPulsing, setCartPulsing] = useState(false);
  const prevPulseKeyRef = useRef(cartPulseKey);

  useEffect(() => {
    if (cartPulseKey <= prevPulseKeyRef.current) {
      prevPulseKeyRef.current = cartPulseKey;
      return;
    }
    prevPulseKeyRef.current = cartPulseKey;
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
  }, [cartPulseKey]);

  return (
    <nav
      aria-label="Mobile app navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-xl border-t border-slate-200/85 shadow-[0_-8px_26px_-8px_rgba(7,26,61,0.12)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-[60px] px-1">
        <button
          type="button"
          onClick={onGoHome}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all duration-150 ${
            activePage === 'shop' ? 'text-[#087BFF]' : 'text-slate-500 hover:text-[#071A3D]'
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
              activePage === 'shop' ? 'bg-[#EFF6FF]' : 'group-hover:bg-slate-100/80'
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
          className="group relative flex flex-col items-center justify-center gap-0.5 text-slate-500 hover:text-[#071A3D] active:scale-95 transition-all duration-150"
        >
          <span className="w-11 h-7 rounded-full flex items-center justify-center group-hover:bg-slate-100/80 transition-colors">
            <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={1.8} />
          </span>
          <span className="text-[10px] font-medium leading-none tracking-tight text-slate-600">
            Depts
          </span>
        </button>

        <button
          type="button"
          onClick={onTrackOrder}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all duration-150 ${
            activePage === 'track' ? 'text-[#087BFF]' : 'text-slate-500 hover:text-[#071A3D]'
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
              activePage === 'track' ? 'bg-[#EFF6FF]' : 'group-hover:bg-slate-100/80'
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
          onClick={onOpenCart}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all duration-150 ${
            cartPulsing
              ? 'text-[#087BFF]'
              : cartCount > 0
              ? 'text-[#071A3D]'
              : 'text-slate-500 hover:text-[#071A3D]'
          }`}
        >
          <span
            className={`relative w-11 h-7 rounded-full flex items-center justify-center transition-colors ${
              cartPulsing || cartCount > 0 ? 'bg-[#F0F7FF]' : 'group-hover:bg-slate-100/80'
            }`}
          >
            {cartPulsing && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full bg-[#087BFF]/20 ring-1 ring-[#087BFF]/35 animate-cart-pulse-ring"
              />
            )}
            <AnimatedCartIcon
              className="w-[18px] h-[18px]"
              pulsing={cartPulsing}
              hasItems={cartCount > 0}
              accentColor="#087BFF"
            />
            {cartCount > 0 && (
              <span
                key={cartCount}
                className="animate-badge-bounce absolute -top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#087BFF] text-white text-[9px] font-mono font-bold flex items-center justify-center tabular-nums shadow-[0_2px_6px_rgba(8,123,255,0.4)] ring-1 ring-white"
              >
                {cartCount}
              </span>
            )}
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              cartCount > 0 ? 'font-bold text-[#071A3D]' : 'font-medium text-slate-600'
            }`}
          >
            Cart
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenAuth}
          className={`group relative flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all duration-150 ${
            isSignedIn ? 'text-[#087BFF]' : 'text-slate-500 hover:text-[#071A3D]'
          }`}
        >
          <span
            className={`relative w-11 h-7 rounded-full flex items-center justify-center transition-colors ${
              isSignedIn ? 'bg-[#EFF6FF]' : 'group-hover:bg-slate-100/80'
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
