/**
 * Classified playback failures.
 *
 * Every message here is plain English with no HTTP codes and no acronyms —
 * a user reading "error 150" learns nothing they can act on.
 */

export type PlaybackErrorKind =
  | 'unavailable'
  | 'embed_blocked'
  | 'network'
  | 'decode'
  /** The BROWSER refused to start audio without a gesture on this screen.
   *
   *  Its own kind because it is the one failure that says nothing about the
   *  track. Every other kind means "this source is bad, try another"; this one
   *  means "no source will start until somebody taps", so skipping ahead burns
   *  the queue and fails identically each time. Measured on the device after a
   *  voice command: the app announced it was trying another version, and every
   *  version was blocked the same way. */
  | 'autoplay_blocked'
  /** A ESTAÇÃO VEIO VAZIA — e não há faixa nenhuma a culpar.
   *
   *  Próprio tipo porque é o único que não é sobre uma FONTE: os outros todos
   *  querem dizer "esta fonte é ruim, tenta outra", e aqui não há outra para
   *  tentar. `recoverable: false` por isso — oferecer "tentar de novo" num
   *  balde vazio é prometer o que não se pode cumprir.
   *
   *  ⚠️ Isto usava `networkError()`, que mandava a pessoa conferir a rede com
   *  a rede boa (relatado pelo fundador em "anos 80"). */
  | 'station_empty'
  | 'unknown';

export interface PlaybackError {
  kind: PlaybackErrorKind;
  /** i18n key for `message`, resolved by the UI at render time.
   *
   *  The player layer runs OUTSIDE React and has no locale, so it cannot call
   *  `t()` itself — it carries the key instead. Without this every playback
   *  failure reached the user in English regardless of locale, and
   *  `check-i18n.mjs` could not see it because that script only reads
   *  `i18n.ts`. `message` stays as the English fallback so the copy rules in
   *  `playbackError.test.ts` still have something to assert on. */
  messageKey: string;
  /** English fallback. Shown only if the key is missing from a locale. */
  message: string;
  /** Whether trying the next candidate/source is worth it. `false` means the
   *  content itself is gone, so retrying the same thing cannot help. */
  recoverable: boolean;
}

export function unavailableError(): PlaybackError {
  return {
    kind: 'unavailable',
    messageKey: 'error.playback.unavailable',
    message: "This track isn't available any more — trying another version.",
    recoverable: true,
  };
}

export function embedBlockedError(): PlaybackError {
  return {
    kind: 'embed_blocked',
    messageKey: 'error.playback.embedBlocked',
    message: "This one can't be played here — trying another version.",
    recoverable: true,
  };
}

export function networkError(): PlaybackError {
  return {
    kind: 'network',
    messageKey: 'error.playback.network',
    message: 'Lost the connection. Check your network and try again.',
    recoverable: true,
  };
}

/**
 * A estação não trouxe faixa nenhuma — e o motivo não é a rede.
 *
 * ⚠️ ISTO ERA `networkError()`, E MENTIA. Relatado pelo fundador ao pedir
 * "anos 80": o app abria o player e dizia **"Lost the connection. Check your
 * network and try again."** com a rede perfeitamente boa. O que tinha acabado
 * era a cota de buscas do YouTube do dia.
 *
 * Mandar alguém conferir a rede quando a rede está boa é pior que não dizer
 * nada: a pessoa vai mexer no wi-fi, reiniciar o app, e tentar de novo — e
 * tudo falha igual, porque o problema é outro e ninguém o nomeou.
 *
 * `semOrcamento` separa os dois fatos que dão a mesma fila vazia, como a rota
 * já faz com `temOrcamento` (`decisoes-medidas §4.70`): "não achei nada" pede
 * outra busca, "a cota acabou" pede amanhã.
 */
export function stationEmptyError(semOrcamento: boolean): PlaybackError {
  return semOrcamento
    ? {
        kind: 'station_empty',
        messageKey: 'error.playback.outOfBudget',
        message: "Today's searches are used up. Music already saved still plays.",
        recoverable: false,
      }
    : {
        kind: 'station_empty',
        messageKey: 'error.playback.nothingFound',
        message: 'Nothing matched that. Try another spelling.',
        recoverable: false,
      };
}

export function decodeError(): PlaybackError {
  return {
    kind: 'decode',
    messageKey: 'error.playback.decode',
    message: "This track wouldn't play on this device — trying another version.",
    recoverable: true,
  };
}

export function autoplayBlockedError(): PlaybackError {
  return {
    kind: 'autoplay_blocked',
    messageKey: 'error.autoplayBlocked',
    message: 'Tap play to keep listening — your browser paused playback.',
    // NOT recoverable, and that is the whole point: `recoveryFor` reads this
    // to decide whether to advance the queue. Advancing cannot help when the
    // refusal is the browser's, and it costs the listener their place.
    recoverable: false,
  };
}

export function unknownError(): PlaybackError {
  return { kind: 'unknown', messageKey: 'error.playback.unknown', message: "That didn't play. Trying another version.", recoverable: true };
}

/** Map a YouTube IFrame API error code to our classification.
 *  2 = bad param, 5 = HTML5 player error, 100 = removed/private,
 *  101/150 = embedding disabled by the owner. */
export function fromYouTubeErrorCode(code: number): PlaybackError {
  if (code === 100) return unavailableError();
  if (code === 101 || code === 150) return embedBlockedError();
  if (code === 5) return decodeError();
  return unknownError();
}
