export type ScreenModalKind =
  | 'none'
  | 'product'
  | 'cart'
  | 'checkout'
  | 'wishlist'
  | 'auth'
  | 'compare'
  | 'guide'
  | 'sidebar'
  | 'admin';

export interface LiveScreenState {
  restricted?: boolean;
  activePage: 'shop' | 'track' | 'offers';
  activeCategory: string;
  searchQuery: string;
  sortBy: string;
  availabilityFilter: string;
  discoveryTab: string;
  scrollY: number;
  openModal: ScreenModalKind;
  selectedProduct?: {
    id: string;
    name: string;
    price: number;
    stock: number;
    variants?: string[];
  };
  activeGuideTitle?: string;
  appliedCoupon?: string | null;
  cartCount: number;
}

function isRestrictedLocationOrState(screenState?: LiveScreenState | null): boolean {
  if (screenState?.restricted || screenState?.openModal === 'admin') {
    return true;
  }
  if (typeof window === 'undefined') return true;
  try {
    const hash = window.location.hash || '';
    const path = window.location.pathname || '';
    const adminParam = new URLSearchParams(window.location.search).get('admin');
    if (
      hash === '#admin' ||
      adminParam === '1' ||
      path === '/admin' ||
      path.startsWith('/admin/')
    ) {
      return true;
    }
    if (document.querySelector('[data-admin-panel="true"]')) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function trimLabel(raw: string | null | undefined, max = 36): string {
  const clean = (raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export interface EnrichedScreenContext extends LiveScreenState {
  visibleHeadings?: string[];
  visibleProducts?: string[];
}

export function captureVisibleScreenSummary(
  screenState?: LiveScreenState | null
): EnrichedScreenContext | LiveScreenState | null {
  if (!screenState) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return screenState;
  }
  if (isRestrictedLocationOrState(screenState)) {
    return { ...screenState, restricted: true };
  }

  try {
    const vh = Math.max(320, window.innerHeight || 720);
    const headingEls = Array.from(
      document.querySelectorAll('main h1, main h2, [role="dialog"] h2, [role="dialog"] h3')
    );
    const visibleHeadings: string[] = [];
    for (const el of headingEls) {
      if (visibleHeadings.length >= 6) break;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 4 || rect.height <= 4 || rect.bottom < 0 || rect.top > vh) continue;
      const txt = trimLabel(el.textContent, 48);
      if (txt && !visibleHeadings.includes(txt)) {
        visibleHeadings.push(txt);
      }
    }

    const prodEls = Array.from(document.querySelectorAll('main h3, [role="dialog"] h3'));
    const visibleProducts: string[] = [];
    for (const el of prodEls) {
      if (visibleProducts.length >= 8) break;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 4 || rect.height <= 4 || rect.bottom < 0 || rect.top > vh) continue;
      const txt = trimLabel(el.textContent, 56);
      if (txt && !visibleProducts.includes(txt)) {
        visibleProducts.push(txt);
      }
    }

    return {
      ...screenState,
      ...(visibleHeadings.length > 0 ? { visibleHeadings } : {}),
      ...(visibleProducts.length > 0 ? { visibleProducts } : {}),
    };
  } catch {
    return screenState;
  }
}

/**
 * Generates a lightweight 640x360 JPEG representation of what is currently visible on the
 * public storefront viewport without triggering browser getDisplayMedia permission dialogs.
 * Strictly returns null whenever Admin Panel is active.
 */
export function captureViewportPreviewJpegBase64(
  screenState?: LiveScreenState | null
): string | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (isRestrictedLocationOrState(screenState)) {
    return null;
  }

  try {
    const W = 640;
    const H = 360;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const vw = Math.max(320, window.innerWidth || 1280);
    const vh = Math.max(320, window.innerHeight || 720);
    const sx = W / vw;
    const sy = H / vh;

    // 1. Storefront Canvas Backdrop
    ctx.fillStyle = '#F4F6FA';
    ctx.fillRect(0, 0, W, H);

    // 2. Top Navigation Summary Strip
    ctx.fillStyle = '#071A3D';
    ctx.fillRect(0, 0, W, 38);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('ROBOTERA BD', 14, 23);

    const pageBadge =
      screenState?.activePage === 'offers'
        ? 'OFFERS & SPIN WHEEL'
        : screenState?.activePage === 'track'
        ? 'ORDER TRACKER'
        : screenState?.activeCategory && screenState.activeCategory !== 'all'
        ? `CAT: ${screenState.activeCategory.toUpperCase()}`
        : 'STOREFRONT';

    ctx.fillStyle = '#38BDF8';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(pageBadge, 128, 22);

    if (screenState?.searchQuery) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(280, 9, 210, 20);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '10px sans-serif';
      ctx.fillText(`Search: ${trimLabel(screenState.searchQuery, 26)}`, 288, 22);
    }

    ctx.fillStyle = '#FF7A00';
    ctx.fillRect(W - 92, 9, 78, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`CART: ${screenState?.cartCount ?? 0}`, W - 82, 22);

    // 3. Scan visible headings, product headings, images & controls in viewport
    const headingEls = Array.from(
      document.querySelectorAll('main h1, main h2, main h3, [role="dialog"] h2, [role="dialog"] h3')
    );

    const visibleBlocks: Array<{ x: number; y: number; w: number; h: number; text: string }> = [];
    for (const el of headingEls) {
      if (visibleBlocks.length >= 16) break;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 4 || rect.height <= 4) continue;
      if (rect.bottom < 0 || rect.top > vh) continue;
      const text = trimLabel(el.textContent, 34);
      if (!text) continue;
      visibleBlocks.push({
        x: Math.max(8, Math.round(rect.left * sx)),
        y: Math.max(44, Math.round(rect.top * sy)),
        w: Math.max(70, Math.min(W - 16, Math.round(rect.width * sx))),
        h: Math.max(20, Math.min(80, Math.round(rect.height * sy))),
        text,
      });
    }

    // Draw subtle section/card footprints for visible elements
    for (const blk of visibleBlocks) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(blk.x, blk.y, Math.min(W - blk.x - 8, Math.max(130, blk.w)), 24);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(blk.x, blk.y, Math.min(W - blk.x - 8, Math.max(130, blk.w)), 24);
      ctx.fillStyle = '#071A3D';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(blk.text, blk.x + 6, blk.y + 15);
    }

    // Try drawing visible product images (same-origin only; safely ignore CORS-tainted frames)
    const visibleImgs = Array.from(document.querySelectorAll('main img, [role="dialog"] img'));
    let drawnImgs = 0;
    for (const node of visibleImgs) {
      if (drawnImgs >= 6) break;
      const img = node as HTMLImageElement;
      if (!img.complete || img.naturalWidth === 0) continue;
      const src = img.currentSrc || img.src || '';
      if (!src || src.startsWith('data:image/svg')) continue;
      // Only draw same-origin images so canvas.toDataURL never throws SecurityError
      try {
        const parsed = new URL(src, window.location.href);
        if (parsed.origin !== window.location.origin) continue;
      } catch {
        continue;
      }
      const rect = img.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 24 || rect.bottom < 0 || rect.top > vh) continue;
      const dx = Math.max(8, Math.round(rect.left * sx));
      const dy = Math.max(42, Math.round(rect.top * sy));
      const dw = Math.max(24, Math.min(180, Math.round(rect.width * sx)));
      const dh = Math.max(24, Math.min(130, Math.round(rect.height * sy)));
      try {
        ctx.drawImage(img, dx, dy, dw, dh);
        drawnImgs += 1;
      } catch {
        // Ignore tainted image draw errors
      }
    }

    // 4. Overlay State Card (Product Detail / Cart / Checkout / Offers / Search State)
    if (screenState && screenState.openModal !== 'none') {
      ctx.fillStyle = 'rgba(7, 26, 61, 0.92)';
      ctx.fillRect(14, H - 84, W - 28, 70);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(14, H - 84, W - 28, 70);

      ctx.fillStyle = '#38BDF8';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`OPEN OVERLAY: ${screenState.openModal.toUpperCase()}`, 26, H - 64);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 12px sans-serif';
      if (screenState.selectedProduct) {
        const p = screenState.selectedProduct;
        ctx.fillText(
          `${trimLabel(p.name, 46)} · ৳${p.price} · Stock: ${p.stock}`,
          26,
          H - 43
        );
        if (p.variants && p.variants.length > 0) {
          ctx.fillStyle = '#FDE047';
          ctx.font = '10px monospace';
          ctx.fillText(`Variants: ${p.variants.slice(0, 4).join(', ')}`, 26, H - 25);
        }
      } else if (screenState.activeGuideTitle) {
        ctx.fillText(`Guide: ${trimLabel(screenState.activeGuideTitle, 52)}`, 26, H - 43);
      } else {
        ctx.fillText(
          `Sort: ${screenState.sortBy} · Stock: ${screenState.availabilityFilter} · Tab: ${screenState.discoveryTab}`,
          26,
          H - 43
        );
      }
    } else if (screenState) {
      ctx.fillStyle = 'rgba(7, 26, 61, 0.86)';
      ctx.fillRect(14, H - 34, W - 28, 24);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '10px monospace';
      ctx.fillText(
        `Tab: ${screenState.discoveryTab} | Sort: ${screenState.sortBy} | Stock: ${screenState.availabilityFilter} | ScrollY: ${Math.round(
          screenState.scrollY
        )}px`,
        24,
        H - 18
      );
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    const commaIdx = dataUrl.indexOf(',');
    return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  } catch {
    return null;
  }
}
