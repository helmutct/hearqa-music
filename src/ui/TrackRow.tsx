import { Heart, MoreVertical, Play } from 'lucide-react';
import { useState } from 'react';
import type { MediaEnvelope } from '../lib/types';
import { tierOf } from '../lib/types';
import { formatTime } from '../lib/text';
import { tituloDaFaixa } from '../lib/tituloDaFaixa';
import { useT } from '../lib/useT';
import { Artwork } from './Artwork';
import { TrackMenu } from './TrackMenu';
import { useRovingRow } from '../lib/nav/useRovingRow';
import { useSpatialFocus } from '../lib/nav/useSpatialFocus';
import { accent, focusRing, surface } from './tokens';

interface Props {
  envelope: MediaEnvelope;
  active?: boolean;
  liked?: boolean;
  onPlay: (env: MediaEnvelope) => void;
  onEnqueue?: (env: MediaEnvelope) => void;
  onPlayNext?: (env: MediaEnvelope) => void;
  onToggleLike?: (env: MediaEnvelope) => void;
  /** Opens the playlist picker. Absent on surfaces with no playlist context. */
  onAddToPlaylist?: (env: MediaEnvelope) => void;
}

export function TrackRow({
  envelope, active, liked, onPlay, onEnqueue, onPlayNext, onToggleLike, onAddToPlaylist,
}: Props) {
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const duration = envelope.durationSeconds;

  // ONE TAB STOP PER ROW, not four. The play button is always index 0; each
  // action button takes the next index only if it is rendered, so the count
  // matches what is actually on screen — a fixed count would leave the row
  // with a tab stop pointing at a button that does not exist.
  const indices: string[] = ['play'];
  if (onToggleLike) indices.push('like');
  // ONE overflow stop, not one per action. The row used to expose four 32px
  // targets in the right margin of a 360px phone; the secondary actions now
  // live in a sheet where each gets a full-width 48px row.
  const hasMenu = Boolean(onPlayNext || onEnqueue || onAddToPlaylist);
  if (hasMenu) indices.push('more');
  const roving = useRovingRow(indices.length);
  // The ROW is the spatial target, not its four buttons: a D-pad moves between
  // rows, and Enter plays. The actions stay reachable by arrows within the row.
  const spatial = useSpatialFocus({
    focusKey: `track-${envelope.id}`,
    onEnter: () => onPlay(envelope),
  });
  const at = (name: string) => roving.itemProps(indices.indexOf(name));

  return (
    <div
      ref={(el) => {
        // Both models want this node: roving queries it for its buttons,
        // spatial registers it as a focus target. Only one is ever live.
        (roving.containerRef as { current: HTMLElement | null }).current = el;
        (spatial.ref as { current: HTMLElement | null }).current = el;
      }}
      data-spatial-focused={spatial['data-spatial-focused']}
      // The row is the composite: arrows move between its controls, Tab leaves.
      onKeyDown={roving.onKeyDown}
      className={`group flex items-center gap-3 rounded-xl p-2 ${surface.hover} ${
        active ? 'bg-zinc-800/60' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => onPlay(envelope)}
        {...at('play')}
        aria-label={`${t('player.play')}: ${envelope.title}`}
        className={`flex min-w-0 flex-1 items-center gap-3 text-left ${focusRing} rounded-lg`}
      >
        <div className="relative h-12 w-12 shrink-0">
          <Artwork
            src={envelope.artwork}
            seed={envelope.id}
            alt=""
            className="h-12 w-12 rounded-lg"
          />
          <span className="absolute inset-0 hidden items-center justify-center rounded-lg bg-black/50 group-hover:flex">
            <Play size={18} className="text-white" fill="currentColor" />
          </span>
        </div>
        <span className="min-w-0 flex-1">
          {/* ⚠️ DUAS LINHAS, E ELAS CABEM DE GRAÇA. Relatado: *"na playlist o
              nome da musica nao cabe"*. MEDIDO em 95 faixas reais: com UMA
              linha de 189px cabiam **7**; com duas, 91.

              E o custo é ZERO porque a linha já era mais alta que o texto: a
              CAPA (48px) manda na altura, enquanto título + artista usavam
              36px — 12px de folga. Com `leading-[1.15]` as duas linhas somam
              46px e ainda cabem nos 48, então a linha continua em 64px e a
              coluna continua mostrando **9 faixas** (`decisoes-medidas §4.84`).

              `line-clamp-2` em vez de `truncate`: o `…` vai para o fim da
              SEGUNDA linha, e um título que caiba numa não ganha linha vazia —
              a altura segue o conteúdo. */}
          <span
            className={`block overflow-hidden text-sm font-medium leading-[1.15] [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] ${
              // ⚠️ O TOKEN, NÃO O LITERAL. `accent.text` É `text-indigo-400`,
              // e eram duas grafias da mesma decisão — `tituloNaoEhLetra`
              // existe justamente para impedir que o app nomeie uma música de
              // dois jeitos.
              active ? accent.text : 'text-zinc-100'
            }`}
          >
            {/* ⚠️ SEM A PAPELADA DO UPLOAD. Dos 94 parênteses medidos num lote
                real, **88 eram proveniência** ("(Official HD Video)") e 6 eram
                nome de música. Tirar o ruído baixa a mediana de 303px para
                200px — é o que faz as duas linhas bastarem. */}
            {tituloDaFaixa(envelope.title)}
          </span>
          <span className="block truncate text-xs text-zinc-400">
            {envelope.subtitle}
            {/* Tier badge: tells the user up-front whether this survives a
                screen lock, instead of letting them discover it the hard way. */}
            {tierOf(envelope) === 'stream' && (
              <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
                {t('tier.backgroundCapable')}
              </span>
            )}
          </span>
        </span>
      </button>

      {typeof duration === 'number' && duration > 0 && (
        <span className="hidden shrink-0 text-xs tabular-nums text-zinc-500 sm:block">
          {formatTime(duration)}
        </span>
      )}

      {onToggleLike && (
        <button
          type="button"
          onClick={() => onToggleLike(envelope)}
          {...at('like')}
          aria-label={liked ? t('library.unlike') : t('library.like')}
          aria-pressed={liked}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
        >
          <Heart
            size={18}
            className={liked ? 'text-rose-500' : 'text-zinc-400'}
            fill={liked ? 'currentColor' : 'none'}
          />
        </button>
      )}

      {/* EVERYTHING ELSE IS BEHIND ONE BUTTON. "Play next" and "add to
          queue" were 16px glyphs whose meaning had to be guessed; in the sheet
          they are labelled, in the user's own language, at a size a thumb can
          hit. That is also what makes room for "add to playlist" without a
          fifth target crowding the margin. */}
      {hasMenu && (
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          {...at('more')}
          aria-label={t('track.more')}
          aria-haspopup="dialog"
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${surface.hover} ${focusRing}`}
        >
          <MoreVertical size={18} className="text-zinc-400" />
        </button>
      )}

      {menuOpen && (
        <TrackMenu
          envelope={envelope}
          onPlayNext={onPlayNext}
          onEnqueue={onEnqueue}
          onAddToPlaylist={onAddToPlaylist}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </div>
  );
}
