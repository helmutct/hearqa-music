import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { useT } from '../lib/useT';
import { transportScopeFor } from '../player/transportScope';
import * as player from '../player/musicPlayerSingleton';
import { useMusicPlayer } from '../player/react/useMusicPlayer';
import { useRovingRow } from '../lib/nav/useRovingRow';
import { hint } from './hint';
import { accent, focusRing, surface, text } from './tokens';

interface Props {
  size?: 'compact' | 'full';
}

/**
 * Play / pause / skip / shuffle / repeat.
 *
 * Every one of these is WIRED. In the old app the shuffle and repeat buttons
 * rendered with no `onClick` at all — they were decoration.
 *
 * Reads the player singleton directly rather than taking props, which is why
 * `App.tsx` no longer threads a dozen callbacks through the tree.
 */
export function TransportControls({ size = 'full' }: Props) {
  const t = useT();
  const { playing, buffering, repeatMode, shuffle, envelope, queue, station } =
    useMusicPlayer();
  const disabled = !envelope;

  // Shuffle and repeat describe a LIST the listener chose. A station has no
  // such list — see `transportScope.ts` for why a search result lands in the
  // same shape as a station and why two of these three buttons were inert.
  const scope = transportScopeFor({ queueLength: queue.length, hasStation: Boolean(station) });
  const showShuffle = size === 'full' && scope.showShuffle;
  const showRepeat = size === 'full' && scope.showRepeat;

  // ⚠️ O ALVO NÃO ENCOLHE COM O ÍCONE. O modo compacto reduz o DESENHO, não a
  // área tocável: `p-2` em volta de um ícone de 18px dava 34px, medido no
  // navegador — abaixo do mínimo de 44 que o resto do app usa, e estes botões
  // ficam no cabeçalho da fila, que se usa de pé e de longe.
  //
  // `h-11 w-11` fixa a área nos dois modos; o que muda é só o glifo dentro.
  const iconSize = size === 'compact' ? 18 : 24;
  const mainSize = size === 'compact' ? 20 : 28;

  // Shuffle and repeat only render at `size === 'full'`, so the toolbar is
  // five controls there and three in the compact bar. A fixed count would
  // leave the roving index pointing at a button that does not exist, and the
  // toolbar would silently lose its tab stop.
  // COUNTED FROM WHAT RENDERS, not from `size`. The count was `full ? 5 : 3`,
  // which silently pointed the roving index at a button that is no longer
  // there once shuffle or repeat is hidden — the exact failure the comment
  // above already warned about, reintroduced by making them conditional.
  const roving = useRovingRow(3 + (showShuffle ? 1 : 0) + (showRepeat ? 1 : 0));
  let seat = -1;
  const nextSeat = () => roving.itemProps(++seat);

  const cycleRepeat = () => {
    const nextMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    player.setRepeatMode(nextMode);
  };

  return (
    <div
      // APG TOOLBAR: one tab stop, arrows move between the controls.
      //
      // Five separate tab stops for shuffle/prev/play/next/repeat is five
      // presses to cross a control group the user reads as one thing — and it
      // is the pattern the toolbar role exists for.
      //
      // The seek and volume SLIDERS are deliberately NOT in here. APG warns
      // against putting controls in a toolbar whose operation needs the same
      // arrow keys the toolbar uses to traverse; `Scrubber` is a separate
      // component already, so the axes never collide.
      role="toolbar"
      aria-label={t('player.controls')}
      ref={roving.containerRef as React.Ref<HTMLDivElement>}
      onKeyDown={roving.onKeyDown}
      className="flex items-center justify-center gap-2"
    >
      {showShuffle && (
        <button
          {...nextSeat()}
          type="button"
          onClick={player.toggleShuffle}
          disabled={disabled}
          {...hint(t('player.shuffle'))}
          aria-pressed={shuffle}
          className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing} disabled:opacity-40`}
        >
          <Shuffle size={iconSize} className={shuffle ? accent.text : text.secondary} />
        </button>
      )}

      <button

        {...nextSeat()}
        type="button"
        onClick={player.previous}
        disabled={disabled}
        {...hint(t('player.previous'))}
        className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing} disabled:opacity-40`}
      >
        <SkipBack size={iconSize} className={text.primary} fill="currentColor" />
      </button>

      <button

        {...nextSeat()}
        type="button"
        onClick={player.toggle}
        disabled={disabled}
        {...hint(playing ? t('player.pause') : t('player.play'))}
        className={`rounded-full p-3 ${accent.solid} ${accent.solidHover} ${focusRing} disabled:opacity-40`}
      >
        {buffering ? (
          <span
            className="block animate-spin rounded-full border-2 border-white/30 border-t-white"
            style={{ width: mainSize, height: mainSize }}
            role="status"
            aria-label={t('common.loading')}
          />
        ) : playing ? (
          <Pause size={mainSize} className="text-white" fill="currentColor" />
        ) : (
          <Play size={mainSize} className="text-white" fill="currentColor" />
        )}
      </button>

      <button

        {...nextSeat()}
        type="button"
        onClick={() => void player.next()}
        disabled={disabled}
        {...hint(t('player.next'))}
        className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing} disabled:opacity-40`}
      >
        <SkipForward size={iconSize} className={text.primary} fill="currentColor" />
      </button>

      {showRepeat && (
        <button
          {...nextSeat()}
          type="button"
          onClick={cycleRepeat}
          disabled={disabled}
          {...hint(repeatMode === 'one' ? t('player.repeatOne') : t('player.repeat'))}
          aria-pressed={repeatMode !== 'off'}
          className={`grid h-11 w-11 place-items-center rounded-full ${surface.hover} ${focusRing} disabled:opacity-40`}
        >
          {repeatMode === 'one' ? (
            <Repeat1 size={iconSize} className={accent.text} />
          ) : (
            <Repeat size={iconSize} className={repeatMode === 'all' ? accent.text : text.secondary} />
          )}
        </button>
      )}
    </div>
  );
}
