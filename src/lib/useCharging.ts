'use client';

/**
 * Is the device plugged in?
 *
 * `null` means the platform will not say — `navigator.getBattery()` is absent
 * on iOS and in Firefox, and is behind a permissions policy in some embeds.
 * Callers must treat `null` as "assume the appliance case" rather than "on
 * battery"; see `wakeLockPolicy.ts` for why that direction matters.
 *
 * LIVE, not sampled once. Plugging a tablet in is the exact moment the screen
 * should stop sleeping, and unplugging a phone is the exact moment it should
 * start — a value read only at mount would get both backwards for the rest of
 * the session.
 */

import { useEffect, useState } from 'react';

interface BatteryLike extends EventTarget {
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryLike>;
}

export function useCharging(): boolean | null {
  const [charging, setCharging] = useState<boolean | null>(null);

  useEffect(() => {
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') return;

    let battery: BatteryLike | null = null;
    let cancelled = false;
    const onChange = () => {
      if (battery) setCharging(battery.charging);
    };

    void nav
      .getBattery()
      .then((b) => {
        // The component may have unmounted while the promise was in flight;
        // attaching a listener then would leak it for the page's lifetime.
        if (cancelled) return;
        battery = b;
        setCharging(b.charging);
        b.addEventListener('chargingchange', onChange);
      })
      .catch(() => {
        // Blocked by a permissions policy. Stay `null` — "unknown", which the
        // policy reads as the appliance case rather than as "on battery".
      });

    return () => {
      cancelled = true;
      battery?.removeEventListener('chargingchange', onChange);
    };
  }, []);

  return charging;
}
