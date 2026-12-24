import React from 'react';

export interface SectionDividerProps {
  indexCode?: string;
  label?: string;
  fromBg?: string;
  toBg?: string;
  dark?: boolean;
  accent?: 'blue' | 'cyan' | 'emerald' | 'amber' | 'indigo';
}

function isDarkColor(hex?: string): boolean {
  const normalized = hex?.toUpperCase();
  return (
    normalized === '#050B18' ||
    normalized === '#0A1428' ||
    normalized === '#071A3D' ||
    normalized === '#071A3B' ||
    normalized === '#06142E'
  );
}

export const SectionDivider: React.FC<SectionDividerProps> = ({
  fromBg = '#FFFFFF',
  toBg = '#F3F7FC',
  dark = false,
}) => {
  const isHybridDark = dark || isDarkColor(fromBg) || isDarkColor(toBg);

  return (
    <div
      aria-hidden="true"
      className="relative w-full pointer-events-none select-none overflow-hidden min-[1500px]:bg-transparent"
    >
      <div
        className={`relative z-20 w-full max-w-[1440px] mx-auto min-[1500px]:border-x ${
          isHybridDark ? 'min-[1500px]:border-[#1E3A6E]/55' : 'min-[1500px]:border-slate-200/90'
        }`}
      >
        <div
          className={`relative h-px w-full overflow-hidden ${
            isHybridDark
              ? 'bg-gradient-to-r from-[#071A3D] via-[#087BFF]/35 to-[#071A3D]'
              : 'bg-slate-200/80'
          }`}
        >
          <span
            className={`animate-divider-sweep absolute inset-y-0 left-0 w-1/3 ${
              isHybridDark
                ? 'bg-gradient-to-r from-transparent via-[#00CFFF] to-transparent'
                : 'bg-gradient-to-r from-transparent via-[#087BFF]/55 to-transparent'
            }`}
          />
        </div>
      </div>
    </div>
  );
};
