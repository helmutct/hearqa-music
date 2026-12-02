/**
 * When should the screen be kept awake?
 *
 * THE TENSION, and both sides are right
 * =====================================
 * `useScreenWakeLock`'s own comment makes the appliance case, and it is a real
 * one: "the primary device is a tablet on a counter running the app all
 * evening — 'is like a tv, tvs don't lock'. A screen that dims after 30s is
 * not a cosmetic annoyance here: it is the difference between a music player
 * you can glance at and control, and a black rectangle you have to wake up
 * before every single interaction." It is deliberately NOT gated on
 * `isPlaying`, because "the gaps are exactly when a person reaches for it".
 *
 * All of that holds for a tablet on a charger. None of it holds for a phone in
 * a pocket, where the display is the single largest battery draw an app can
 * cause, and the app was holding it unconditionally — playing or not, plugged
 * in or not, on every platform. Nothing in the app was battery-aware at all.
 *
 * THE DISCRIMINATOR IS CHARGING, NOT PLAYING
 * ==========================================
 * Gating on `isPlaying` alone would break the case the lock exists for: the
 * idle screen between songs is precisely the one that times out. Charging is
 * the honest proxy for "is this device being used as an appliance right now" —
 * a counter-top tablet is plugged in essentially by definition, so it keeps
 * today's behaviour exactly, while a phone on battery only holds the screen
 * while it is actually playing something.
 *
 * UNKNOWN COUNTS AS CHARGING. `navigator.getBattery()` is absent on iOS and in
 * Firefox. Treating "I could not tell" as "on battery" would silently take the
 * appliance behaviour away from devices that never opted out of it — a
 * regression in the exact case this file is trying to protect. Preferring the
 * documented behaviour when the signal is missing keeps the change additive.
 */

export interface WakeLockContext {
  /** `true` plugged in, `false` on battery, `null` when the platform will not say. */
  charging: boolean | null;
  /** Is audio actually playing right now? */
  playing: boolean;
}

export function shouldHoldWakeLock(ctx: WakeLockContext): boolean {
  // Charging, or a platform that will not tell us: the appliance behaviour,
  // unchanged.
  if (ctx.charging !== false) return true;
  // On battery: hold it only while there is something to glance at.
  return ctx.playing;
}
