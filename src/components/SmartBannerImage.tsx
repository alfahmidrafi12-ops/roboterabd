import React, { useEffect, useRef, useState } from 'react';
import { BannerFitMode } from '../types/store';

interface SmartBannerImageProps {
  src: string;
  alt: string;
  /**
   * "fixed" for fixed-height hero/category frames (checks natural aspect ratio vs box ratio;
   * if ratio matches cleanly, fills directly without zoom; if mismatched, fits uncropped
   * inside ambient blurred edges instead of zooming).
   * "responsive" for mobile/auto-height slots (renders natural ratio unless overly tall/square).
   */
  mode?: 'fixed' | 'responsive';
  fitMode?: BannerFitMode;
  imgKey?: string;
  className?: string;
  eager?: boolean;
  onError?: () => void;
}

export const SmartBannerImage: React.FC<SmartBannerImageProps> = ({
  src,
  alt,
  mode = 'fixed',
  fitMode = 'auto',
  imgKey,
  className = '',
  eager = true,
  onError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    } else {
      setNaturalSize(null);
    }
  }, [src]);

  const trackFixedBox = mode === 'fixed' && fitMode === 'auto';

  useEffect(() => {
    if (!trackFixedBox) return;
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const rect = el.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW > 0 && nextH > 0) {
        setBoxSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
      }
    };
    const scheduleMeasure = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(measure);
      }
    };
    measure();
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(el);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [trackFixedBox]);

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    }
  };

  if (mode === 'responsive') {
    if (fitMode === 'cover') {
      return (
        <div ref={containerRef} className={`relative w-full h-[200px] sm:h-[260px] overflow-hidden ${className}`}>
          <img
            ref={imgRef}
            key={imgKey}
            src={src}
            alt={alt}
            onLoad={handleLoad}
            onError={onError}
            referrerPolicy="no-referrer"
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            className="animate-fade-in w-full h-full object-cover object-center block"
          />
        </div>
      );
    }

    const isTooTall =
      fitMode === 'contain'
        ? naturalSize
          ? naturalSize.w / naturalSize.h < 1.35
          : false
        : naturalSize
        ? naturalSize.w / naturalSize.h < 1.25
        : false;

    if (!isTooTall) {
      return (
        <div ref={containerRef} className={`relative w-full overflow-hidden ${className}`}>
          <img
            ref={imgRef}
            key={imgKey}
            src={src}
            alt={alt}
            onLoad={handleLoad}
            onError={onError}
            referrerPolicy="no-referrer"
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            className="animate-fade-in w-full h-auto block"
          />
        </div>
      );
    }

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-[210px] overflow-hidden bg-[#061329] ${className}`}
      >
        <img
          src={src}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center scale-110 blur-2xl opacity-60 brightness-90 pointer-events-none select-none"
        />
        <img
          ref={imgRef}
          key={imgKey}
          src={src}
          alt={alt}
          onLoad={handleLoad}
          onError={onError}
          referrerPolicy="no-referrer"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className="animate-fade-in relative z-10 w-full h-full object-contain object-center block"
        />
      </div>
    );
  }

  // "fixed" frame mode: obey explicit fitMode or auto-detect aspect mismatch (> 1.24 => no zoom)
  let needsAdaptiveFit = fitMode === 'contain';
  if (fitMode === 'auto' && naturalSize && boxSize.w > 0 && boxSize.h > 0) {
    const imgRatio = naturalSize.w / naturalSize.h;
    const boxRatio = boxSize.w / boxSize.h;
    const ratioMismatch = Math.max(imgRatio / boxRatio, boxRatio / imgRatio);
    needsAdaptiveFit = ratioMismatch > 1.24;
  }

  return (
    <div ref={containerRef} className={`relative w-full h-full overflow-hidden ${className}`}>
      {needsAdaptiveFit && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center scale-110 blur-2xl opacity-60 brightness-90 pointer-events-none select-none"
        />
      )}
      <img
        ref={imgRef}
        key={imgKey}
        src={src}
        alt={alt}
        onLoad={handleLoad}
        onError={onError}
        referrerPolicy="no-referrer"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className={`animate-fade-in relative z-10 w-full h-full block ${
          needsAdaptiveFit ? 'object-contain object-center' : 'object-cover object-center'
        }`}
      />
    </div>
  );
};
