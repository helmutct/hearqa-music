/**
 * Turn whatever the voice layer threw into something a person can read.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * `AmbientClient` reports failures as free-text strings, and the button did
 * `t(\`voice.error.${error}\`)` on them directly — so for anything not already
 * a bare code, the i18n LOOKUP KEY became a whole English sentence. A
 * guaranteed miss, in every language, and `t()` falls back to the key itself,
 * so the user was shown the key. The app knew precisely why voice failed and
 * could not say it — which is why four attempts on a phone produced no
 * information whatsoever.
 *
 * WHAT SHRANK. The VAD is gone, and with it `vadErrors.ts` and the decode of
 * its `[code] sentence` format. What remains is the part that was never about
 * the VAD at all: `getUserMedia`'s DOMException names, which is still exactly
 * how a browser refuses a microphone.
 *
 * Pure, so every branch is testable without a microphone.
 */

/** Every failure the voice layer can report, as a stable i18n suffix. */
export type VoiceErrorCode =
  | 'mic_denied'
  | 'mic_missing'
  | 'mic_busy'
  | 'mic_unsupported'
  | 'no_audio'
  | 'not_heard'
  | 'voice_busy'
  | 'plan_limit'
  | 'connection_lost'
  | 'asr_error'
  | 'sign_in_required'
  | 'not_sure'
  | 'search_failed'
  | 'unknown';

/** i18n key for a code. One shape, so a missing key is a build failure. */
export function voiceErrorKey(code: VoiceErrorCode): string {
  return `voice.error.${code}`;
}

/** Normalise anything the callbacks produce into a known code. */
export function toVoiceErrorCode(raw: string | null | undefined): VoiceErrorCode | null {
  if (!raw) return null;

  // 1. Codes the ambient layer emits directly.
  const known: VoiceErrorCode[] = [
    'not_heard',
    'voice_busy',
    'plan_limit',
    'connection_lost',
    'asr_error',
    'sign_in_required',
    'not_sure',
    'search_failed',
    'mic_unsupported',
    'no_audio',
  ];
  if ((known as string[]).includes(raw)) return raw as VoiceErrorCode;

  // 2. Raw DOMException names from `getUserMedia`. Each needs DIFFERENT
  //    recovery advice — "blocked" and "another app is using it" are not the
  //    same problem, and telling someone to check permissions when the mic is
  //    simply absent sends them somewhere with nothing to fix.
  if (/NotAllowedError|Permission/i.test(raw)) return 'mic_denied';
  if (/NotFoundError|DevicesNotFound/i.test(raw)) return 'mic_missing';
  if (/NotReadableError|TrackStart/i.test(raw)) return 'mic_busy';
  if (raw === 'mic_failed') return 'mic_denied';

  return 'unknown';
}
