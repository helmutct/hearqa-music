import { useState } from 'react';
import { formatTime } from '../lib/text';
import { useT } from '../lib/useT';
import { focusRing } from './tokens';

interface Props {
  position: number;
  duration: number;
  onSeek: (seconds: number) => void;
  /** Compact form for the mini-bar (no time labels). */
  compact?: boolean;
}

/**
 * The seek bar. ONE implementation — the old app had three near-identical
 * copies (NowPlayingView twice, AudioPlayerControls once).
 *
 * Uses a native `<input type="range">` rather than a div with pointer maths:
 * it is keyboard-operable and screen-reader-announced for free, which the
 * hand-rolled versions were not.
 *
 * While dragging we show the LOCAL value, so the thumb doesn't fight the
 * player's position updates under the user's finger.
 */
export function Scrubber({ position, duration, onSeek, compact = false }: Props) {
  const t = useT();
  const [dragging, setDragging] = useState<number | null>(null);
  const max = duration > 0 ? duration : 0;
  const value = dragging ?? position;
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;

  return (
    <div className={compact ? 'w-full' : 'w-full space-y-1'}>
      <input
        type="range"
        min={0}
        max={max || 1}
        step={0.1}
        value={value}
        disabled={max <= 0}
        aria-label={t('a11y.seek')}
        aria-valuetext={`${formatTime(value)} of ${formatTime(max)}`}
        onChange={(e) => setDragging(Number(e.target.value))}
        onPointerUp={() => {
          if (dragging !== null) onSeek(dragging);
          setDragging(null);
        }}
        onKeyUp={(e) => {
          if (dragging !== null && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
            onSeek(dragging);
            setDragging(null);
          }
        }}
        // ⚠️ O ALVO SÃO 44px, A BARRA SÃO 4. Era `h-1` — quatro pixels de
        // altura para a barra MAIS arrastada do player. MEDIDO em todos os
        // tamanhos: 279x4 no telefone, 648x4 no tablet. Um polegar tem ~9mm;
        // acertar 4px é sorte, e falhar significa tocar no vídeo (que agora
        // pausa) em vez de procurar.
        //
        // A altura vai para o INPUT (o alvo) e a faixa visual fica fina pelo
        // `background-size: 100% 4px` + `center` do `style` abaixo — pintar
        // só uma banda em vez de encher os 44. O polegar de 12px continua
        // igual, e centra-se sozinho na caixa maior.
        className={`h-11 w-full cursor-pointer appearance-none bg-transparent disabled:cursor-default ${focusRing}
          [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none
          [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white
          [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full
          [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white`}
        style={{
          background: `linear-gradient(to right, rgb(99 102 241) ${pct}%, rgb(63 63 70) ${pct}%)`,
          // A banda fina, centrada na altura do alvo — ver o comentário acima.
          backgroundSize: '100% 4px',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'center',
          borderRadius: '9999px',
        }}
      />
      {!compact && (
        <div className="flex justify-between text-xs tabular-nums text-zinc-500">
          <span>{formatTime(value)}</span>
          <span>{max > 0 ? formatTime(max) : '--:--'}</span>
        </div>
      )}
    </div>
  );
}
