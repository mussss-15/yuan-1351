export function triggerVibration(durationMs: number, enabled: boolean): void {
  if (!enabled || durationMs <= 0) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Silently skip on iOS Safari or unsupported devices (ARCHITECTURE §6 / AU§8)
  }
}

export function onVisibilityChange(handler: (visible: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const listener = () => {
    handler(document.visibilityState === 'visible');
  };
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}
