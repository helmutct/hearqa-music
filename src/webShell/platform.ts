/**
 * Runtime platform detection.
 *
 * `__HEARQA_PLATFORM__` tells you which BUNDLE was built; these functions tell
 * you where it is actually RUNNING. The Android APK ships the web bundle, so
 * only Capacitor can answer "am I native?".
 */

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function capacitor(): CapacitorGlobal | undefined {
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** Running inside the Capacitor native shell (Android APK). */
export function isNative(): boolean {
  return Boolean(capacitor()?.isNativePlatform?.());
}

/** Running natively on Android specifically (where the ExoPlayer bridge exists). */
export function isAndroidNative(): boolean {
  const cap = capacitor();
  return Boolean(cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android');
}

/** Installed as a PWA (standalone display mode) rather than a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    iosStandalone === true
  );
}
