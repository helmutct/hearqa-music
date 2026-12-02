import { useEffect, useRef } from 'react';
import { setNativeKeepAwake } from '../player/adapters/audioFocusBridge';

type WakeLockSentinel = {
  release: () => Promise<void>;
  released: boolean;
  addEventListener: (type: 'release', listener: () => void) => void;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
};

/**
 * Keep the screen awake while the app is in use.
 *
 * THIS APP IS AN APPLIANCE. The primary device is a tablet on a counter
 * running the app all evening — "is like a tv, tvs don't lock". A screen that
 * dims after 30 s is not a cosmetic annoyance here: it is the difference
 * between a music player you can glance at and control, and a black rectangle
 * you have to wake up before every single interaction.
 *
 * There was no wake lock anywhere in this app before this — not in the web
 * layer, not in the Android host. The tablet slept mid-song.
 *
 * ONE LANE, DELIBERATELY. The website's equivalent hook has three: the Wake
 * Lock API, an iOS silent-`<audio>` fallback, and a no-op. Only the first is
 * ported.
 *
 *   - The silent-audio trick is WRONG HERE and would be a real bug. It works
 *     by keeping a hidden `<audio>` element playing so iOS counts the page as
 *     "media in use" — but this app already owns a media element and a
 *     MediaSession, and on Android hands playback to ExoPlayer in a separate
 *     process. A second, permanently-playing element would fight the media
 *     session for the notification/lock-screen controls and confuse "what is
 *     playing" for the OS. The website has no player to collide with; this app
 *     does.
 *   - Android is the primary target and implements the Wake Lock API. iOS is
 *     not a target for the appliance case, and Safari 16.4+ supports it anyway.
 *
 * NOT the whole story on Android. Inside the APK, `MainActivity` also sets
 * `FLAG_KEEP_SCREEN_ON`, which is window-scoped and needs no permission. The
 * two are not redundant: this hook is what keeps the screen awake in the
 * Android BROWSER and on desktop, neither of which runs our Activity.
 *
 * Failures are swallowed on purpose. A wake lock that throws — an unsupported
 * browser, a policy-blocked request, a page that was backgrounded during the
 * await — must never stop the music.
 */
export function useScreenWakeLock(active: boolean): void {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  // INSIDE THE APK THE WEB LOCK IS NOT ENOUGH. `MainActivity` sets
  // FLAG_KEEP_SCREEN_ON on every launch, and no web API can clear it — so
  // without this the battery policy would be silently overridden on the one
  // platform where the display cost matters most. No-op off the APK.
  useEffect(() => {
    void setNativeKeepAwake(active);
  }, [active]);

  useEffect(() => {
    if (!active) return;

    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock?.request) return; // no support: nothing to do, no error

    let cancelled = false;

    const acquire = async () => {
      // Already holding a live one — asking again would leak a sentinel.
      if (sentinelRef.current && !sentinelRef.current.released) return;
      try {
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
      } catch {
        /* unsupported, denied, or the page was hidden mid-request */
      }
    };

    // THE RE-ACQUIRE IS THE POINT, not a refinement. The Wake Lock API
    // AUTO-RELEASES whenever the page is hidden — switching apps, the
    // notification shade, a phone call. Without this listener the lock is held
    // exactly once and is silently gone the first time the user looks at
    // anything else, which reads as "the wake lock doesn't work".
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      const held = sentinelRef.current;
      sentinelRef.current = null;
      if (held && !held.released) void held.release().catch(() => {});
    };
  }, [active]);
}
