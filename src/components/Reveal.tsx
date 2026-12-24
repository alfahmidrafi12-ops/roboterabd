import React, { useEffect, useRef, useState } from 'react';

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  direction?: 'up' | 'left' | 'right' | 'scale';
}

const DIRECTION_CLASS: Record<NonNullable<RevealProps['direction']>, string> = {
  up: 'reveal-up',
  left: 'reveal-left',
  right: 'reveal-right',
  scale: 'reveal-scale',
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const Reveal: React.FC<RevealProps> = ({
  children,
  className = '',
  delayMs = 0,
  direction = 'up',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    if (revealed) return;
    const node = ref.current;
    if (!node) return;

    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }

    // Immediately reveal elements already within or above the viewport on mount
    const rect = node.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (rect.top <= vh + 24) {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= vh) {
            setRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.04, rootMargin: '0px 0px -24px 0px' }
    );

    observer.observe(node);

    // Safety fallback so content can never stay permanently hidden
    const fallbackTimer = window.setTimeout(() => {
      setRevealed(true);
    }, 1800 + Math.min(delayMs, 400));

    return () => {
      observer.disconnect();
      window.clearTimeout(fallbackTimer);
    };
  }, [revealed, delayMs]);

  const cappedDelay = Math.max(0, Math.min(delayMs, 420));

  return (
    <div
      ref={ref}
      style={{ '--reveal-delay': `${cappedDelay}ms` } as React.CSSProperties}
      className={`reveal-item ${DIRECTION_CLASS[direction]} ${revealed ? 'is-revealed' : ''} ${className}`}
    >
      {children}
    </div>
  );
};

