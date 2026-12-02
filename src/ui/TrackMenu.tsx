'use client';

/**
 * The per-track overflow sheet: play next, add to queue, add to playlist.
 *
 * WHY A SHEET AND NOT MORE BUTTONS IN THE ROW
 * ===========================================
 * `TrackRow`'s trailing buttons are `p-2` around a 16px icon — 32px targets,
 * already under the 44px minimum the rest of this app uses (`min-h-[44px]` in
 * Search, Artist and Home, asserted by `signInDesign.test.ts`). There were
 * four of them in the right margin of a 360px phone; "add to playlist" would
 * have made five.
 *
 * So the row keeps the two actions that earn their place — play, and the heart,
 * which is the only one with STATE to show — and everything else moves here,
 * where each item gets a full-width 48px row and a readable label instead of a
 * 16px glyph whose meaning has to be guessed.
 *
 * Portalled to `document.body` for the same reason `VoiceOverlay` is: a
 * `backdrop-filter` ancestor becomes the containing block for `position:fixed`
 * descendants, which silently clips a full-screen layer into a strip.
 */

import { CornerUpRight, ListPlus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEscapeTopmost } from '../lib/nav/escapeTopmost';
import { useFocusTrap } from './useFocusTrap';
import { createPortal } from 'react-dom';

import type { MediaEnvelope } from '../lib/types';
import { useT } from '../lib/useT';
import { focusRing, surface } from './tokens';

interface Props {
  envelope: MediaEnvelope;
  onPlayNext?: (env: MediaEnvelope) => void;
  onEnqueue?: (env: MediaEnvelope) => void;
  onAddToPlaylist?: (env: MediaEnvelope) => void;
  onClose: () => void;
}

export function TrackMenu({ envelope, onPlayNext, onEnqueue, onAddToPlaylist, onClose }: Props) {
  const t = useT();
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);

  // ⚠️ UMA CAMADA POR ESCAPE — ver `escapeTopmost`. Era um `keydown` solto em
  // `window`, e com a folha de playlist aberta sobre a fila dentro do player
  // um Escape fechava as TRÊS de uma vez.
  useEscapeTopmost(onClose);
  // ⚠️ O PAR DO ESCAPE: ver `useFocusTrap`. Uma folha que registe um e
  // esqueça o outro é a assimetria que devolve o defeito.
  const painel = useFocusTrap<HTMLDivElement>();

  if (!host) return null;

  const run = (fn?: (env: MediaEnvelope) => void) => () => {
    fn?.(envelope);
    onClose();
  };

  const items: { key: string; label: string; icon: typeof Plus; run: () => void }[] = [];
  if (onPlayNext) {
    items.push({
      key: 'playNext',
      label: t('player.playNext'),
      icon: CornerUpRight,
      run: run(onPlayNext),
    });
  }
  if (onEnqueue) {
    items.push({
      key: 'enqueue',
      label: t('player.addToQueue'),
      icon: ListPlus,
      run: run(onEnqueue),
    });
  }
  if (onAddToPlaylist) {
    items.push({
      key: 'addToPlaylist',
      label: t('playlist.addTo'),
      icon: Plus,
      run: run(onAddToPlaylist),
    });
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={envelope.title}
      className="enter-scrim fixed inset-0 z-[70] flex items-end bg-black/60"
      onClick={onClose}
    >
      <div
        ref={painel}
        tabIndex={-1}
        className={`enter-sheet w-full rounded-t-2xl ${surface.raised} pb-[var(--safe-bottom-floored)] pt-2`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* The track this is about, so a sheet opened by mistake is obvious. */}
        <p className="truncate px-5 pb-2 pt-1 text-xs text-zinc-500">{envelope.title}</p>
        {items.map(({ key, label, icon: Icon, run: onRun }) => (
          <button
            key={key}
            type="button"
            onClick={onRun}
            className={`flex min-h-[48px] w-full items-center gap-3 px-5 text-left text-sm text-zinc-100 ${surface.hover} ${focusRing}`}
          >
            <Icon size={18} className="shrink-0 text-zinc-400" />
            {label}
          </button>
        ))}
      </div>
    </div>,
    host,
  );
}
