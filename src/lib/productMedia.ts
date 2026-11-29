import { Product, ProductImageOption } from '../types/store';

export const MAX_PRODUCT_GALLERY_IMAGES = 8;

export function getProductGalleryOptions(product: Product): ProductImageOption[] {
  const options: ProductImageOption[] = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(product.galleryImages)) {
    product.galleryImages.forEach((entry, idx) => {
      const url = typeof entry?.imageUrl === 'string' ? entry.imageUrl.trim() : '';
      if (!url) return;
      seenUrls.add(url);
      options.push({
        id: (entry.id && entry.id.trim()) || `opt-${idx + 1}`,
        imageUrl: url,
        label: entry.label?.trim() || undefined,
        price:
          typeof entry.price === 'number' && Number.isFinite(entry.price) && entry.price >= 0
            ? entry.price
            : undefined,
        originalPrice:
          typeof entry.originalPrice === 'number' &&
          Number.isFinite(entry.originalPrice) &&
          entry.originalPrice > 0
            ? entry.originalPrice
            : undefined,
      });
    });
  }

  const primaryUrl = product.imageUrl?.trim() || '';
  if (primaryUrl && !seenUrls.has(primaryUrl)) {
    options.unshift({
      id: 'opt-primary',
      imageUrl: primaryUrl,
      label: options.length > 0 ? 'Standard' : undefined,
      price: product.price,
      originalPrice: product.originalPrice,
    });
  }

  return options.slice(0, MAX_PRODUCT_GALLERY_IMAGES);
}

export function isImageSelectionActive(product: Product): boolean {
  if (!product.imageSelectionEnabled) return false;
  return getProductGalleryOptions(product).length > 1;
}

export function getSelectionOptionDisplayLabel(
  option: ProductImageOption,
  index: number
): string {
  const trimmed = option.label?.trim();
  return trimmed || `Option ${index + 1}`;
}

export function getOptionEffectivePrice(
  product: Product,
  option?: ProductImageOption | null
): number {
  if (
    isImageSelectionActive(product) &&
    option &&
    typeof option.price === 'number' &&
    Number.isFinite(option.price) &&
    option.price >= 0
  ) {
    return option.price;
  }
  return product.price;
}

export function getOptionOriginalPrice(
  product: Product,
  option?: ProductImageOption | null
): number | undefined {
  const activePrice = getOptionEffectivePrice(product, option);
  if (isImageSelectionActive(product) && option) {
    if (
      typeof option.originalPrice === 'number' &&
      Number.isFinite(option.originalPrice) &&
      option.originalPrice > activePrice
    ) {
      return option.originalPrice;
    }
    if (
      typeof option.price === 'number' &&
      Number.isFinite(option.price) &&
      option.price !== product.price
    ) {
      return undefined;
    }
  }
  return product.originalPrice && product.originalPrice > activePrice
    ? product.originalPrice
    : undefined;
}

export function getProductPriceRange(product: Product): {
  min: number;
  max: number;
  hasVaryingPrices: boolean;
} {
  if (!isImageSelectionActive(product)) {
    return {
      min: product.price,
      max: product.price,
      hasVaryingPrices: false,
    };
  }
  const options = getProductGalleryOptions(product);
  const prices = options.map((opt) => getOptionEffectivePrice(product, opt));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return {
    min,
    max,
    hasVaryingPrices: min < max,
  };
}

export function combineCartVariant(
  optionLabel?: string,
  textVariant?: string
): string | undefined {
  const opt = optionLabel?.trim();
  const txt = textVariant?.trim();
  if (opt && txt) {
    return opt.toLowerCase() === txt.toLowerCase() ? opt : `${opt} · ${txt}`;
  }
  return opt || txt || undefined;
}
