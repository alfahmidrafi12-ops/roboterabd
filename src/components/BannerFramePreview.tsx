import React from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { isSafeImageUrl } from '../lib/security';

interface BannerFramePreviewProps {
  pcImageUrl?: string;
  mobileImageUrl?: string;
  pcAspectClass: string;
  mobileAspectClass: string;
  pcLabel: string;
  mobileLabel: string;
  isNatural?: boolean;
  fitMode?: 'auto' | 'contain' | 'cover';
  alt?: string;
}

function getValidUrl(raw?: string): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';
  return isSafeImageUrl(trimmed) ? trimmed : '';
}

export const BannerFramePreview: React.FC<BannerFramePreviewProps> = ({
  pcImageUrl,
  mobileImageUrl,
  pcAspectClass,
  mobileAspectClass,
  pcLabel,
  mobileLabel,
  isNatural = false,
  fitMode = 'auto',
  alt = 'Banner preview',
}) => {
  const validPcUrl = getValidUrl(pcImageUrl);
  const validMobileUrl = getValidUrl(mobileImageUrl);
  const effectiveMobileUrl = validMobileUrl || validPcUrl;
  const usingPcFallback = !validMobileUrl && Boolean(validPcUrl);

  const objectFitClass = fitMode === 'cover' ? 'object-cover' : 'object-contain';

  return (
    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-700">Live Frame Preview</span>
        <span className="text-[10px] font-mono text-slate-500">
          {validMobileUrl ? 'Dedicated mobile asset active' : validPcUrl ? 'Mobile falls back to PC asset' : 'Upload to preview fit'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px] gap-3 items-start">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-600">
            <Monitor className="w-3.5 h-3.5 text-[#0057E7] shrink-0" />
            <span className="truncate">{pcLabel}</span>
          </div>
          <div
            className={`w-full rounded-lg overflow-hidden bg-[#061329] border border-[#1E3A6E]/40 flex items-center justify-center ${
              isNatural ? 'max-h-[140px] min-h-[72px]' : pcAspectClass
            }`}
          >
            {validPcUrl ? (
              <img
                src={validPcUrl}
                alt={`${alt} (PC)`}
                className={`w-full ${isNatural ? 'max-h-[140px] w-auto' : 'h-full'} ${objectFitClass}`}
                loading="lazy"
              />
            ) : (
              <span className="text-[10px] text-slate-400 px-3 py-4 text-center">
                No PC image — fallback style
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1 min-w-0">
              <Smartphone className="w-3.5 h-3.5 text-[#0057E7] shrink-0" />
              <span className="truncate">{mobileLabel}</span>
            </span>
          </div>
          <div
            className={`w-full rounded-lg overflow-hidden bg-[#061329] border border-[#1E3A6E]/40 flex items-center justify-center ${
              isNatural ? 'max-h-[110px] min-h-[60px]' : mobileAspectClass
            }`}
          >
            {effectiveMobileUrl ? (
              <img
                src={effectiveMobileUrl}
                alt={`${alt} (Mobile)`}
                className={`w-full ${isNatural ? 'max-h-[110px] w-auto' : 'h-full'} ${objectFitClass}`}
                loading="lazy"
              />
            ) : (
              <span className="text-[10px] text-slate-400 px-2 py-3 text-center">
                No mobile image
              </span>
            )}
          </div>
          <p className="text-[10px] text-slate-500">
            {validMobileUrl
              ? 'Dedicated'
              : usingPcFallback
              ? 'Using PC banner'
              : 'Fallback style'}
          </p>
        </div>
      </div>
    </div>
  );
};
