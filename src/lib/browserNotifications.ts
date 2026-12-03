import { Product } from '../types/store';

export type BrowserNotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export interface BrowserNotificationCapability {
  supported: boolean;
  hasServiceWorker: boolean;
  permission: BrowserNotificationPermissionState;
  isIOS: boolean;
  isStandalone: boolean;
  needsIOSInstall: boolean;
  isEmbeddedIframe: boolean;
}

const STORAGE_BROWSER_RESTOCK_PREF_KEY = 'robotera_bd_browser_restock_alerts_v1';

export function getBrowserNotificationCapability(): BrowserNotificationCapability {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      hasServiceWorker: false,
      permission: 'unsupported',
      isIOS: false,
      isStandalone: false,
      needsIOSInstall: false,
      isEmbeddedIframe: false,
    };
  }

  const ua = (navigator.userAgent || '').toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const hasNotificationApi = typeof window.Notification !== 'undefined';
  const hasServiceWorker = 'serviceWorker' in navigator;

  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }

  const needsIOSInstall = isIOS && !isStandalone && !hasNotificationApi;
  const permission: BrowserNotificationPermissionState = hasNotificationApi
    ? window.Notification.permission
    : 'unsupported';

  return {
    supported: hasNotificationApi || hasServiceWorker,
    hasServiceWorker,
    permission,
    isIOS,
    isStandalone,
    needsIOSInstall,
    isEmbeddedIframe,
  };
}

export function getBrowserRestockEnabledPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem(STORAGE_BROWSER_RESTOCK_PREF_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
    return typeof window.Notification !== 'undefined' && window.Notification.permission === 'granted';
  } catch {
    return false;
  }
}

export function setBrowserRestockEnabledPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_BROWSER_RESTOCK_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota issues
  }
}

export async function requestBrowserRestockPermission(): Promise<{
  granted: boolean;
  permission: BrowserNotificationPermissionState;
}> {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return { granted: false, permission: 'unsupported' };
  }

  let result: NotificationPermission = window.Notification.permission;
  if (result === 'default') {
    try {
      result = await new Promise<NotificationPermission>((resolve) => {
        const maybePromise = window.Notification.requestPermission((legacyPerm) => {
          resolve(legacyPerm);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve).catch(() => resolve(window.Notification.permission));
        }
      });
    } catch {
      result = window.Notification.permission;
    }
  }

  const granted = result === 'granted';
  if (granted) {
    setBrowserRestockEnabledPref(true);
  }
  return { granted, permission: result };
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
    ]);
    return ready;
  } catch {
    return null;
  }
}

export interface SendRestockNotificationOptions {
  isTest?: boolean;
  onOpenProduct?: (productId: string) => void;
}

export async function sendWishlistRestockBrowserNotification(
  product: Product,
  options: SendRestockNotificationOptions = {}
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return false;
  }
  if (window.Notification.permission !== 'granted') {
    return false;
  }

  const isTest = Boolean(options.isTest);
  const priceLabel = `৳${Number(product.price || 0).toLocaleString('en-IN')}`;
  const stockCount = Math.max(1, Number(product.stock) || 1);
  const title = isTest
    ? `Restock Alert Test: ${product.name}`
    : `Back in Stock: ${product.name}`;
  const body = isTest
    ? `Browser alerts are active! You'll get desktop & mobile alerts like this (${priceLabel}) whenever wishlisted items restock.`
    : `${stockCount} ${stockCount === 1 ? 'unit' : 'units'} now available in Dhaka stock · ${priceLabel}. Tap to order before stock runs out.`;

  const targetUrl = `/product/${encodeURIComponent(product.id)}`;
  const tag = isTest ? 'robotera-restock-test' : `robotera-restock-${product.id}`;

  // Mobile browsers & installed PWAs require ServiceWorkerRegistration.showNotification()
  const swReg = await getReadyServiceWorkerRegistration();
  if (swReg && typeof swReg.showNotification === 'function') {
    try {
      const swOptions: NotificationOptions & {
        vibrate?: number[];
        renotify?: boolean;
        actions?: Array<{ action: string; title: string }>;
      } = {
        body,
        icon: '/pwa-192x192.png',
        badge: '/favicon-64x64.png',
        tag,
        renotify: true,
        vibrate: [160, 80, 160],
        data: {
          url: targetUrl,
          productId: product.id,
        },
        actions: [
          { action: 'view-product', title: 'View Product' },
          { action: 'dismiss', title: 'Dismiss' },
        ],
      };
      await swReg.showNotification(title, swOptions);
      return true;
    } catch {
      // Fall through to standard Notification API on desktop environments
    }
  }

  try {
    const notif = new window.Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/favicon-64x64.png',
      tag,
      data: { url: targetUrl, productId: product.id },
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus restriction
      }
      notif.close();
      options.onOpenProduct?.(product.id);
    };
    return true;
  } catch {
    return false;
  }
}
