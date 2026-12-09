import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const RELOAD_GUARD_KEY = 'robotera_sw_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

function safeReloadOnce() {
  if (typeof window === 'undefined') return;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
    const now = Date.now();
    if (now - last < RELOAD_COOLDOWN_MS) return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
  } catch {
    // Ignore storage access failures in private browsing
  }
  window.location.reload();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const blockInspectionMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  const blockInspectionShortcuts = (e: KeyboardEvent) => {
    const key = (e.key || '').toLowerCase();
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
    const isDevToolsCombo =
      e.key === 'F12' ||
      e.keyCode === 123 ||
      (isCtrlOrCmd && e.shiftKey && ['i', 'j', 'c', 'k', 'e', 'm', 's'].includes(key)) ||
      (e.metaKey && e.altKey && ['i', 'j', 'c', 'u', 'k', 'e'].includes(key)) ||
      (isCtrlOrCmd && !e.shiftKey && (key === 'u' || key === 's'));

    if (isDevToolsCombo) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      return false;
    }
    return undefined;
  };

  document.addEventListener('contextmenu', blockInspectionMenu, { capture: true });
  window.addEventListener('keydown', blockInspectionShortcuts, { capture: true });
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    safeReloadOnce();
  });
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
      .catch(() => {});
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .catch(() => {});
    }
  } else {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let controllerReloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || controllerReloaded) return;
      controllerReloaded = true;
      safeReloadOnce();
    });

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void updateSW(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        let lastCheckAt = Date.now();
        const checkUpdate = () => {
          const now = Date.now();
          if (now - lastCheckAt < 15_000) return;
          lastCheckAt = now;
          registration.update().catch(() => {});
        };
        registration.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
        window.addEventListener('online', checkUpdate);
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
