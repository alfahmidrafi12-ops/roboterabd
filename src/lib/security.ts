import { getOptionEffectivePrice, getProductGalleryOptions, isImageSelectionActive } from './productMedia';
import { CartItem, Product } from '../types/store';

const HTTP_URL_REGEX = /^https?:\/\//i;
const RASTER_IMAGE_DATA_URL_REGEX =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Validates that a URL uses an explicit http(s) protocol with no embedded credentials
 * or control characters. Blocks javascript:, data:, vbscript:, file:, and protocol-relative URLs.
 */
export function isSafeHttpUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return false;
  }
  if (!HTTP_URL_REGEX.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function sanitizeSafeExternalHref(raw?: string | null): string | null {
  if (!isSafeHttpUrl(raw)) return null;
  try {
    const parsed = new URL((raw as string).trim());
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates image sources used in storefront UI & Firestore writes.
 * Permits root-relative assets (/... excluding //), https/http URLs, or strict raster base64 data URLs.
 * Explicitly blocks SVG data URLs (which can contain inline scripts) and executable URI schemes.
 */
export function isSafeImageUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 300000 || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  if (trimmed.toLowerCase().startsWith('data:')) {
    return RASTER_IMAGE_DATA_URL_REGEX.test(trimmed);
  }
  return isSafeHttpUrl(trimmed);
}

export function sanitizeSafeImageUrl(raw?: string | null, maxLen = 300000): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen || !isSafeImageUrl(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function sanitizeSafeRelativeOrHttpHref(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (trimmed.startsWith('#')) {
    return trimmed.length <= 160 ? trimmed : null;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.length <= 500 ? trimmed : null;
  }
  return sanitizeSafeExternalHref(trimmed);
}

/**
 * Resolves the authoritative price for a cart item against the live catalog product,
 * supporting both base SKU prices and per-image-option pricing while rejecting tampered prices.
 */
export function resolveCanonicalCartItemPrice(
  liveProduct: Product,
  claimedPrice?: number,
  variant?: string
): { price: number; originalPrice?: number; imageUrl?: string } {
  if (isImageSelectionActive(liveProduct)) {
    const options = getProductGalleryOptions(liveProduct);
    if (variant) {
      const matchedByVariant = options.find((opt) => {
        const label = opt.label?.trim();
        return (
          label &&
          (variant === label ||
            variant.startsWith(`${label} · `) ||
            variant.toLowerCase() === label.toLowerCase())
        );
      });
      if (matchedByVariant) {
        return {
          price: getOptionEffectivePrice(liveProduct, matchedByVariant),
          originalPrice: matchedByVariant.originalPrice ?? liveProduct.originalPrice,
          imageUrl: matchedByVariant.imageUrl || liveProduct.imageUrl,
        };
      }
    }
    if (typeof claimedPrice === 'number' && Number.isFinite(claimedPrice)) {
      const matchedByPrice = options.find(
        (opt) => getOptionEffectivePrice(liveProduct, opt) === claimedPrice
      );
      if (matchedByPrice) {
        return {
          price: getOptionEffectivePrice(liveProduct, matchedByPrice),
          originalPrice: matchedByPrice.originalPrice ?? liveProduct.originalPrice,
          imageUrl: matchedByPrice.imageUrl || liveProduct.imageUrl,
        };
      }
    }
  }
  return {
    price: liveProduct.price,
    originalPrice: liveProduct.originalPrice,
    imageUrl: liveProduct.imageUrl,
  };
}

/**
 * Sanitizes and reconciles cart items (e.g. hydrated from localStorage) against the live product catalog
 * so tampered client-side prices, negative quantities, or stale metadata cannot persist.
 */
export function reconcileCartItemsWithCatalog(
  rawItems: unknown,
  catalog: Product[]
): CartItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];
  const productMap = new Map<string, Product>();
  for (const p of catalog) {
    productMap.set(p.id, p);
  }

  const sanitized: CartItem[] = [];
  const usedQtyByProdId = new Map<string, number>();
  for (const entry of rawItems.slice(0, 50)) {
    if (!entry || typeof entry !== 'object') continue;
    const rawItem = entry as Partial<CartItem>;
    const prodId = typeof rawItem.product?.id === 'string' ? rawItem.product.id.trim() : '';
    if (!prodId) continue;

    const rawQty = Number(rawItem.quantity);
    if (!Number.isFinite(rawQty) || rawQty < 1) continue;
    const boundedQty = Math.min(500, Math.floor(rawQty));

    const variant =
      typeof rawItem.variant === 'string' && rawItem.variant.trim()
        ? rawItem.variant.trim().slice(0, 120)
        : undefined;

    const live = productMap.get(prodId);
    if (!live) continue;

    let clampedQty = boundedQty;
    if (live.stock > 0) {
      const alreadyUsed = usedQtyByProdId.get(prodId) ?? 0;
      const remaining = Math.max(0, live.stock - alreadyUsed);
      if (remaining <= 0) continue;
      clampedQty = Math.min(boundedQty, remaining);
      usedQtyByProdId.set(prodId, alreadyUsed + clampedQty);
    }

    const resolved = resolveCanonicalCartItemPrice(
      live,
      typeof rawItem.product?.price === 'number' ? rawItem.product.price : undefined,
      variant
    );

    sanitized.push({
      product: {
        ...live,
        price: resolved.price,
        originalPrice: resolved.originalPrice,
        imageUrl: resolved.imageUrl,
      },
      quantity: clampedQty,
      variant,
    });
  }

  return sanitized;
}
