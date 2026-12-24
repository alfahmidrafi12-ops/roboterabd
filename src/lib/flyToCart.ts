interface FlyOrigin {
  x: number;
  y: number;
  timestamp: number;
}

let lastOrigin: FlyOrigin | null = null;
let trackingAttached = false;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function initFlyToCartOriginTracking(): () => void {
  if (typeof window === 'undefined' || trackingAttached) {
    return () => {};
  }
  trackingAttached = true;

  const recordOrigin = (e: PointerEvent | MouseEvent) => {
    if (e.clientX === 0 && e.clientY === 0) return;
    lastOrigin = {
      x: e.clientX,
      y: e.clientY,
      timestamp: Date.now(),
    };
  };

  window.addEventListener('pointerdown', recordOrigin, { passive: true, capture: true });
  window.addEventListener('click', recordOrigin, { passive: true, capture: true });

  return () => {
    window.removeEventListener('pointerdown', recordOrigin, { capture: true });
    window.removeEventListener('click', recordOrigin, { capture: true });
    trackingAttached = false;
  };
}

export function launchFlyToCart(imageUrl?: string | null): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (prefersReducedMotion()) return;

  const targets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-cart-target="header"]')
  );
  const target = targets.find((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (!target) return;

  const targetRect = target.getBoundingClientRect();
  const endX = targetRect.left + targetRect.width / 2;
  const endY = targetRect.top + targetRect.height / 2;

  const freshOrigin = lastOrigin && Date.now() - lastOrigin.timestamp < 900 ? lastOrigin : null;
  const startX = freshOrigin ? freshOrigin.x : window.innerWidth / 2;
  const startY = freshOrigin ? freshOrigin.y : window.innerHeight * 0.65;

  const size = imageUrl ? 44 : 18;
  const half = size / 2;

  const flyer = document.createElement('div');
  flyer.setAttribute('aria-hidden', 'true');
  flyer.style.position = 'fixed';
  flyer.style.left = `${startX - half}px`;
  flyer.style.top = `${startY - half}px`;
  flyer.style.width = `${size}px`;
  flyer.style.height = `${size}px`;
  flyer.style.borderRadius = imageUrl ? '12px' : '9999px';
  flyer.style.pointerEvents = 'none';
  flyer.style.zIndex = '9999';
  flyer.style.overflow = 'hidden';
  flyer.style.willChange = 'transform, opacity';
  flyer.style.boxShadow = '0 10px 26px -6px rgba(8, 123, 255, 0.55), 0 0 0 2px rgba(0, 207, 255, 0.75)';
  flyer.style.background = imageUrl ? '#FFFFFF' : 'linear-gradient(135deg, #087BFF, #00CFFF)';
  flyer.style.display = 'flex';
  flyer.style.alignItems = 'center';
  flyer.style.justifyContent = 'center';

  if (imageUrl) {
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'contain';
    img.style.padding = '3px';
    flyer.appendChild(img);
  }

  document.body.appendChild(flyer);

  const dx = endX - startX;
  const dy = endY - startY;
  const arcLift = Math.max(64, Math.min(140, Math.abs(dx) * 0.22 + 56));
  const midX = dx * 0.48;
  const midY = Math.min(0, dy * 0.38) - arcLift;

  const cleanup = () => {
    if (flyer.parentNode) {
      flyer.parentNode.removeChild(flyer);
    }
  };

  if (typeof flyer.animate !== 'function') {
    cleanup();
    return;
  }

  const anim = flyer.animate(
    [
      { transform: 'translate3d(0px, 0px, 0) scale(1)', opacity: 1 },
      { transform: `translate3d(${midX}px, ${midY}px, 0) scale(0.82)`, opacity: 0.96, offset: 0.48 },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.24)`, opacity: 0.15 },
    ],
    {
      duration: 540,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );

  anim.onfinish = () => {
    // Brief landing bump on the header cart button
    target.animate?.(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.12)' },
        { transform: 'scale(0.96)' },
        { transform: 'scale(1)' },
      ],
      { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
    cleanup();
  };
  anim.oncancel = cleanup;
  window.setTimeout(cleanup, 750);
}
