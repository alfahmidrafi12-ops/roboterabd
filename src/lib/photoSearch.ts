import { Product } from '../types/store';

export interface PhotoSearchResponse {
  identifiedComponent: string;
  categoryHint: string;
  searchKeywords: string[];
  matchedProductIds: string[];
  confidenceNote: string;
}

export interface CompressedPhotoPayload {
  imageBase64: string;
  mimeType: 'image/jpeg';
  previewDataUrl: string;
}

/**
 * Resize and compress a user-selected hardware image in the browser so mobile
 * camera photos remain fast and lightweight for server-side visual matching.
 */
export async function compressImageForSearch(file: File): Promise<CompressedPhotoPayload> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read the selected image file.'));
      el.src = objectUrl;
    });

    const maxDim = 896;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || maxDim) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || maxDim) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing canvas is unavailable in this browser.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const previewDataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const commaIdx = previewDataUrl.indexOf(',');
    const imageBase64 = commaIdx >= 0 ? previewDataUrl.slice(commaIdx + 1) : previewDataUrl;

    return {
      imageBase64,
      mimeType: 'image/jpeg',
      previewDataUrl,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function searchCatalogByPhoto(
  file: File,
  products: Product[]
): Promise<{ result: PhotoSearchResponse; previewDataUrl: string }> {
  const { imageBase64, mimeType, previewDataUrl } = await compressImageForSearch(file);

  const compactCatalog = products.slice(0, 180).map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name,
    categoryLabel: p.categoryLabel,
  }));

  const response = await fetch('/api/search-by-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageBase64,
      mimeType,
      catalog: compactCatalog,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'Photo search could not analyze this image. Please try again.';
    throw new Error(errMsg);
  }

  return {
    result: {
      identifiedComponent:
        typeof payload.identifiedComponent === 'string'
          ? payload.identifiedComponent
          : 'Hardware Component',
      categoryHint: typeof payload.categoryHint === 'string' ? payload.categoryHint : '',
      searchKeywords: Array.isArray(payload.searchKeywords)
        ? payload.searchKeywords.filter((k: unknown): k is string => typeof k === 'string')
        : [],
      matchedProductIds: Array.isArray(payload.matchedProductIds)
        ? payload.matchedProductIds.filter((id: unknown): id is string => typeof id === 'string')
        : [],
      confidenceNote:
        typeof payload.confidenceNote === 'string' ? payload.confidenceNote : '',
    },
    previewDataUrl,
  };
}
