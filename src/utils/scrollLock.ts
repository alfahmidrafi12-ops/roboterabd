let bodyLockCount = 0;

export const acquireBodyScrollLock = (): (() => void) => {
  if (typeof document === 'undefined') return () => {};
  bodyLockCount += 1;
  if (bodyLockCount === 1) {
    document.body.style.overflow = 'hidden';
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    bodyLockCount = Math.max(0, bodyLockCount - 1);
    if (bodyLockCount === 0) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    }
  };
};
