/**
 * React binding for the player singleton.
 *
 * `useSyncExternalStore` gives tearing-free reads and — critically — lets ANY
 * component subscribe directly. That is what removes the old app's prop
 * drilling: `NowPlayingBar` reads the player itself instead of being handed 11
 * props from `App.tsx`.
 */

import { useSyncExternalStore } from 'react';
import { getSnapshot, subscribe, type MusicPlayerSnapshot } from '../musicPlayerSingleton';

export function useMusicPlayer(): MusicPlayerSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
