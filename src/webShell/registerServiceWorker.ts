/**
 * Service-worker registration — web build only.
 *
 * Skipped inside Capacitor: the APK already serves its assets from the local
 * filesystem, so a second cache layer buys nothing and only adds a way for the
 * native shell to serve something stale.
 */

export function registerServiceWorker(): void {
  if (__HEARQA_PLATFORM__ !== 'web') return;
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // A failed registration costs offline support, never functionality.
    });
  });
}
