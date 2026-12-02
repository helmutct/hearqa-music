'use client';

/**
 * The voice command surface: one thing at a time, full screen.
 *
 * WHY THIS EXISTS — reported directly, twice, after two rounds of smaller
 * fixes had failed to help:
 *
 *   "still listening for too much time after i finish spoking"
 *   "everything still clickable ... may be we have a full screen microphone
 *    experience waiting and capturing"
 *   "no good spinner or loading experience"
 *
 * The old model was a button in the header that armed an AMBIENT listener. Two
 * consequences, both fatal to the experience:
 *
 *   1. THE MICROPHONE NEVER STOPPED. `pushEndpointFrame` resets to
 *      `initialEndpointState()` after every utterance, so the instant a command
 *      ended the app began capturing again — the user's next breath, the TV,
 *      a passing remark. Measured on a real device: SIX requests fired from one
 *      command, three of them cancelling each other, three surfacing as
 *      "Couldn't reach HearQA". The app looked broken because it was talking
 *      over itself.
 *
 *   2. NOTHING SIGNALLED THAT THE APP WAS BUSY. The rest of the UI stayed live,
 *      so a user waiting on a slow round trip had every reason to start tapping
 *      elsewhere — and every tap raised the odds of a second capture landing on
 *      top of the first.
 *
 * SO THE MODEL IS NOW A CONVERSATION TURN, not a standing listener:
 *
 *      tap  ->  LISTEN (one utterance)  ->  THINK  ->  result  ->  close
 *
 * One turn, one request, one answer. The overlay owns the screen for its
 * duration, which is honest — the app genuinely cannot do anything else useful
 * until the answer arrives — and it makes the escape route obvious rather than
 * hidden behind a header icon.
 *
 * WHY FULL SCREEN RATHER THAN A TOAST. The wait is seconds long and the user
 * has nothing to do during it. A small indicator invites them to try something
 * else, which is exactly what went wrong; a surface that owns the screen says
 * "this is what is happening" and gives the progress somewhere to live.
 */

import { Check, Mic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useEscapeTopmost } from '../lib/nav/escapeTopmost';
import { useFocusTrap } from './useFocusTrap';
import { createPortal } from 'react-dom';

import { toVoiceErrorCode, voiceErrorKey } from '../lib/voice/voiceMessage';
import { useT } from '../lib/useT';
import type { AmbientPhase } from '../lib/voice/AmbientClient';
import type { LevelSource } from './MicOrb';

/**
 * How long the confirmation stays up before the overlay closes itself.
 *
 * Long enough to read "Playing" and see what was heard; short enough that it
 * never feels like waiting. The music starts underneath during this window, so
 * the dwell overlaps the payoff rather than delaying it.
 */
const DONE_DWELL_MS = 900;

interface Props {
  phase: AmbientPhase;
  /** What the model heard, once it knows. Shown as soon as it exists. */
  heard: string | null;
  error: string | null;
  /** A sentence the server wrote — see `VoiceStatus.notice`. */
  notice: string | null;
  /** An offer to open another app — see `VoiceStatus.offer`. When present the
   *  overlay STOPS auto-dismissing; see the dwell effect below. */
  offer?: { label: string; url: string } | null;
  /** Real amplitude, 0..1, ~10Hz. */
  levelBox: LevelSource;
  /** Cancel and close. Also fired by Escape and by the backdrop. */
  onClose: () => void;
  /** Localised line describing the current phase. */
  statusText: string;
}

export function VoiceOverlay({
  phase,
  heard,
  error,
  notice,
  offer,
  levelBox,
  onClose,
  statusText,
}: Props) {
  const t = useT();
  // ⚠️ `toVoiceErrorCode` DEVOLVE `null` quando não há erro — a mesma guarda
  // que o `VoiceStatus` faz com `if (code)`.
  const codigoDoErro = toVoiceErrorCode(error);
  const textoDoErro = codigoDoErro ? t(voiceErrorKey(codigoDoErro)) : null;
  const ringRef = useRef<HTMLSpanElement>(null);

  // The amplitude ring, written straight to a custom property so the browser
  // animates on the compositor and React never re-renders at 10Hz.
  useEffect(() => {
    const el = ringRef.current;
    if (!el) return;
    const apply = (v: number) => el.style.setProperty('--mic-level', v.toFixed(3));
    apply(levelBox.get());
    return levelBox.subscribe(apply);
  }, [levelBox]);

  // ESCAPE CLOSES. There is no close BUTTON: a turn that has finished should
  // not ask to be dismissed, and one still running is cancelled by tapping
  // anywhere. Reported as "shouldn't have a close button" — a control whose
  // job the surface already does is clutter that implies the surface will not
  // manage itself.
  // ⚠️ UMA CAMADA POR ESCAPE — ver `escapeTopmost`. Esta superfície quase
  // ficou de fora com a justificativa de que "nunca abre sobre outra", e isso
  // era falso: `AmbientMicButton` é renderizado em `NowPlayingScreen`, então o
  // overlay de voz abre com o player cheio e, possivelmente, a fila atrás.
  useEscapeTopmost(onClose);
  // ⚠️ O PAR DO ESCAPE — ver `useFocusTrap`.
  const painel = useFocusTrap<HTMLDivElement>();

  // DISMISS ITSELF WHEN THE TURN ENDS.
  //
  // Held briefly rather than vanishing on the same frame: the answer arrives
  // with the overlay still up, so a moment of "got it" is what connects the
  // command to the music that starts. Disappearing instantly reads as a
  // flicker; staying reads as a hang. Reported as "after i ask stayd in this
  // page, should close automatically".
  //
  // AN OFFER SUSPENDS THE DWELL. 900 ms is right for "got it, here comes the
  // music" and completely wrong for a button: the offer would vanish before it
  // could be read, let alone tapped. When there is something to decide, the
  // overlay waits for the decision — the user closes it, or opens the app.
  useEffect(() => {
    if (phase !== 'done' || offer) return;
    const id = setTimeout(onClose, DONE_DWELL_MS);
    return () => clearTimeout(id);
  }, [phase, offer, onClose]);

  // PORTALLED TO document.body, and this is not a stylistic choice.
  //
  // MEASURED ON A REAL DEVICE: the overlay renders inside `AppHeader`, which
  // carries `backdrop-blur-md`. A `filter`/`backdrop-filter` ancestor creates a
  // CONTAINING BLOCK for `position: fixed` descendants — so `fixed inset-0` was
  // clipped to the HEADER's box rather than the viewport. The result was a
  // full-screen surface squeezed into a strip at the top of the screen, with
  // the mic circle sliced by the status bar and the app visible underneath.
  // Reported as "it appeared in the wrong place of the screen, cutted uppers of
  // the app screen".
  //
  // A portal escapes the header entirely, so `fixed` means the viewport again.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);

  const done = phase === 'done';
  const capturing = phase === 'capturing';
  const thinking = phase === 'thinking';
  const listening = phase === 'listening';

  if (!host) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('voice.overlayTitle')}
      className="enter-scrim fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/90 backdrop-blur-sm"
      // TAPPING ANYWHERE CANCELS. The user's instinct during a long wait was to
      // tap something; the fix is to make that instinct correct rather than to
      // fight it.
      onClick={onClose}
    >

      <div
        ref={painel}
        tabIndex={-1}
        className="flex flex-col items-center gap-6 px-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/*
          `--mic-level` IS WRITTEN HERE, on the container that encloses BOTH the
          ring and the circle. It used to be set on the inner circle, which is
          the ring's SIBLING — and custom properties inherit down, never
          sideways, so `.mic-orb-ring` always read its `0` fallback and never
          moved. Same bug as `MicOrb`; fixed the same way.
        */}
        <span
          ref={ringRef}
          className="relative inline-flex h-32 w-32 items-center justify-center"
        >
          {/*
            ONE INDICATOR, TWO MEANINGS, and never both at once:
              * capturing -> the ring tracks REAL amplitude, so the user can
                see their own voice moving it. This is the cue that was missing.
              * thinking  -> the ring sweeps on its own, because there is no
                level to show and a still ring would read as a hang.
          */}
          {/*
            THE THREE STATES MUST DIFFER IN KIND, NOT SHADE. Reported as
            "thinking is too similar to listening. hard to say the difference".
            They previously differed only in hue — a violet circle instead of a
            green one — which is invisible at a glance and useless to anyone
            who does not know which colour means what.

            So each state changes the ICON, the MOTION and the SHAPE:

              listening/capturing  mic icon,  ring driven by YOUR VOICE,
                                   green — it moves when you speak, and that
                                   movement is the proof it is hearing you.
              thinking             NO mic. Three pulsing dots and a sweeping
                                   ring on a dimmer, smaller circle. Nothing
                                   responds to sound, because nothing is
                                   listening any more — the shrink is the cue
                                   that the microphone has closed.
              done                 a tick. Motion stops entirely.
          */}
          {(capturing || listening) && (
            <span
              aria-hidden="true"
              className="mic-orb-ring pointer-events-none absolute inset-0 rounded-full"
            />
          )}
          {thinking && (
            <span
              aria-hidden="true"
              className="voice-thinking-ring pointer-events-none absolute inset-0 rounded-full"
            />
          )}
          <span
            className={`flex items-center justify-center rounded-full transition-all duration-300 ${
              thinking
                ? 'h-16 w-16 bg-zinc-700'
                : done
                  ? 'h-24 w-24 bg-emerald-600'
                  : 'h-24 w-24 bg-emerald-500'
            }`}
          >
            {thinking ? (
              <span className="flex gap-1.5" aria-hidden="true">
                <i className="voice-dot h-2 w-2 rounded-full bg-white" />
                <i className="voice-dot voice-dot-2 h-2 w-2 rounded-full bg-white" />
                <i className="voice-dot voice-dot-3 h-2 w-2 rounded-full bg-white" />
              </span>
            ) : done ? (
              <Check size={36} className="text-white" aria-hidden="true" />
            ) : (
              <Mic size={36} className="text-white" aria-hidden="true" />
            )}
          </span>
        </span>

        {/*
          THE ECHO. Showing what was heard the moment intent returns turns a
          silent wait into a two-stage one: "it got the words" arrives seconds
          before "here is the song". Nothing else changes the FELT duration as
          much for free.
        */}
        {heard && (
          <p className="max-w-xs text-center text-lg font-medium text-white">“{heard}”</p>
        )}

        <p
          role="status"
          aria-live="polite"
          className="max-w-xs text-center text-sm text-zinc-300"
        >
          {/* ⚠️ `notice` PODE SER UMA CHAVE, e imprimi-lo cru já mostrou
              `search.outOfBudget` na tela — relatado pelo fundador ao pedir
              "anos 80". `VoiceStatus` já passava por `t()` e carrega o mesmo
              aviso; este sítio foi esquecido, que é como um defeito consertado
              volta pela porta do lado.

              `t()` devolve a própria entrada quando ela não é uma chave
              conhecida, então cobre os dois casos: uma chave vira frase, e uma
              frase do servidor passa intacta. */}
          {/* ⚠️ E O `error` TAMBÉM NÃO É UMA CHAVE — o mesmo defeito, na linha
              a seguir ao comentário que o descreve. `useAmbient` guarda o erro
              CRU (`error: name || message || 'mic_failed'`), então um
              microfone negado vale `'NotAllowedError'` e isto renderizava
              uma chave montada por interpolação com o nome da excepção.
              Como essa chave não existe, `t()` devolve a própria string — e
              lia-se o prefixo do erro de voz seguido de `NotAllowedError`,
              em ecrã inteiro.

              ⚠️ A CHAVE NÃO SE ESCREVE AQUI de propósito: o `check-i18n`
              varre texto cru e acusaria o próprio comentário como chave em
              falta. Ele tem razão em ser burro — foi assim que apanhou este
              defeito mal eu o descrevi.

              `voiceMessage.ts` existe exactamente para isto, e o irmão
              `VoiceStatus` já o usa. */}
          {(notice ? t(notice) : null) || textoDoErro || statusText}
        </p>

        {/* THIS APP PLAYS MUSIC AND ONLY MUSIC. Asked for something that lives
            on another HearQA surface, it says where that is and offers to open
            it — a button the user chooses, never an automatic jump. A plain
            <a>: the other app is a different origin, so a client-side
            navigation would silently do nothing. */}
        {offer && (
          <a
            href={offer.url}
            rel="noopener"
            className="rounded-full bg-amber-300/90 px-5 py-2 text-sm font-medium text-neutral-900"
          >
            {t('voice.openApp', { app: offer.label })}
          </a>
        )}

        {/* The escape route, stated. Not a hidden gesture. */}
        <p className="text-xs text-zinc-500">{t('voice.tapAnywhereToCancel')}</p>
      </div>
    </div>,
    host,
  );
}
