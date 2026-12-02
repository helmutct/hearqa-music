'use client';

/**
 * Wire "add to playlist" into any screen that lists tracks.
 *
 * The sheet needs a track and a place to render; every list screen needs the
 * same two lines to provide them. Without this each screen keeps its own
 * `useState` plus a conditional render, which is how five copies of the same
 * three lines drift apart.
 */

import { useState } from 'react';

import type { MediaEnvelope } from '../lib/types';
import { AddToPlaylistSheet } from './AddToPlaylistSheet';

export function useAddToPlaylist(): {
  open: (env: MediaEnvelope) => void;
  sheet: React.ReactNode;
} {
  const [target, setTarget] = useState<MediaEnvelope | null>(null);
  return {
    open: setTarget,
    sheet: target ? (
      <AddToPlaylistSheet envelopes={[target]} onClose={() => setTarget(null)} />
    ) : null,
  };
}
