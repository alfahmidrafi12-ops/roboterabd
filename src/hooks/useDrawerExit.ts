import { useEffect, useState } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useDrawerExit(isOpen: boolean, durationMs = 220): {
  mounted: boolean;
  isClosing: boolean;
} {
  const [mounted, setMounted] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      setIsClosing(false);
      return;
    }

    if (!mounted) return;

    if (prefersReducedMotion()) {
      setIsClosing(false);
      setMounted(false);
      return;
    }

    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setIsClosing(false);
    }, durationMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, mounted, durationMs]);

  return { mounted, isClosing };
}
