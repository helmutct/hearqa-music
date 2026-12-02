'use client';

/**
 * What the microphone is doing, in words, where a phone can read it.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * Every voice failure was surfaced through a `title` attribute. **A phone has
 * no hover, so `title` never renders.** The app knew exactly why it had failed
 * — permission denied, no token, model unavailable, socket closed — and had no
 * way to say any of it.
 *
 * The result, reported from a real device: "Adi, toca raul seixas" — nothing.
 * Tap the mic, accept the prompt, try again — nothing. Twice more — nothing.
 * Four failures, zero information, on a feature that was working as designed
 * right up to the point where it needed to explain itself.
 *
 * The same app already does this correctly in `SearchScreen`, which renders
 * voice errors as visible text. This brings the ambient path to that standard.
 *
 * ANNOUNCED, NOT JUST SHOWN. `role="status"` + `aria-live` means a screen
 * reader speaks the change; errors use `assertive` because "it stopped
 * working" must interrupt, while ordinary phase changes must not.
 */

import { useT } from '../lib/useT';
import { toVoiceErrorCode, voiceErrorKey } from '../lib/voice/voiceMessage';
import type { AmbientPhase } from '../lib/voice/AmbientClient';

interface Props {
  phase: AmbientPhase;
  error: string | null;
  /**
   * A sentence the SERVER wrote, already in plain English and already specific.
   *
   * Distinct from `error`, which is an i18n CODE. The two cannot share a
   * channel: `toVoiceErrorCode` maps anything unrecognised to `unknown`, so
   * routing prose through it renders "Voice didn't start" instead.
   *
   * Used for the three different 200-with-no-envelope outcomes the server
   * distinguishes — ambiguous, plan-blocked, nothing-found — which voice used
   * to collapse into one generic string. For the plan case that made the app
   * tell people to "try the name again", advice that could never work.
   */
  notice?: string | null;
  /** What the wake word actually heard, echoed back so the user can see it
   *  was understood — the strongest single signal that voice is working. */
  heard?: string | null;
  /**
   * An offer to open a DIFFERENT app, when what was asked belongs there.
   *
   * THIS APP PLAYS MUSIC AND ONLY MUSIC. Asked for something that belongs to
   * another HearQA surface, it must not pretend — the honest answer is to name
   * where it lives and let the user decide. A BUTTON and not an
   * auto-navigation: being thrown into another app unasked is disorienting,
   * and on a voice surface the user may not even be looking.
   */
  offer?: { label: string; url: string } | null;
}

export function VoiceStatus({ phase, error, heard, notice, offer }: Props) {
  const t = useT();
  const code = toVoiceErrorCode(error);

  // ⚠️ O `notice` PODE SER UMA CHAVE, e imprimi-lo cru já mostrou
  // `error.api.noResults` na tela. `t()` devolve a própria entrada quando ela
  // não é uma chave conhecida, então isto cobre os dois casos: uma chave vira
  // frase traduzida, e uma frase do servidor passa intacta.
  if (notice || offer) {
    return (
      <div className="px-1 text-center">
        {notice && (
          <p role="status" aria-live="assertive" className="text-xs text-amber-200">
            {t(notice)}
          </p>
        )}
        {offer && (
          // A LINK, not a router push: the other app is a different origin, so
          // client-side navigation would silently do nothing. `rel=noopener`
          // because this leaves our page.
          <a
            href={offer.url}
            rel="noopener"
            className="mt-2 inline-block rounded-full bg-amber-300/90 px-4 py-1.5 text-xs font-medium text-neutral-900"
          >
            {t('voice.openApp', { app: offer.label })}
          </a>
        )}
      </div>
    );
  }

  // AN ERROR OUTRANKS A PHASE. A failed session that still says "Listening" is
  // the exact lie this component was written to stop.
  if (code) {
    return (
      <p
        role="status"
        aria-live="assertive"
        className="px-1 text-center text-xs text-rose-300"
      >
        {t(voiceErrorKey(code))}
      </p>
    );
  }

  // Echo what was heard — proof the system understood the words, not just that
  // it was listening. For a deaf or hard-of-hearing user this is the only
  // feedback that the audio loop worked at all.
  if (heard && (phase === 'thinking' || phase === 'listening' || phase === 'capturing')) {
    return (
      <p role="status" aria-live="polite" className="px-1 text-center text-xs text-zinc-300">
        “{heard}”
      </p>
    );
  }

  // `capturing` had NO case here, so during the one moment the user is
  // speaking the status line fell through to null and said nothing at all —
  // while the ring was also hidden (see MicOrb). Between them the app gave
  // zero feedback during speech: "i was insecure my voice was really being
  // captured".
  const key =
    phase === 'starting'
      ? 'voice.status.starting'
      : phase === 'capturing'
        ? 'voice.status.capturing'
        : phase === 'listening'
          ? 'voice.status.listening'
          : phase === 'thinking'
            ? 'voice.status.thinking'
            : null;
  if (!key) return null;

  return (
    <p role="status" aria-live="polite" className="px-1 text-center text-xs text-zinc-400">
      {t(key)}
    </p>
  );
}
