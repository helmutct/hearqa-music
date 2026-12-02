/**
 * When a track ends, the next one must actually START — or say why it didn't.
 *
 * FOUNDER REPORT
 * ==============
 *   "when music finishes i guess the next other only starts if i have focus on
 *    the window. is this correct?"
 *
 * Partly. Advancement itself is event-driven (`onStateChange -> ENDED`), not
 * timer-driven, so Chrome's background timer throttling — MEASURED on the live
 * app: a 250ms interval firing at 1Hz, 4 ticks where 12 were due — cannot stop
 * it. Promise continuations also still run while hidden (measured).
 *
 * THE REAL DEFECT was one layer down. `YouTubeAdapter.play()` called
 * `playVideo()` and resolved unconditionally:
 *
 *   - `playVideo()` returns void and never throws.
 *   - So the `catch` in `playEnvelope`/`toggle` — which exists precisely to
 *     detect a refused autoplay, and which works for `DirectFileAdapter`
 *     because `media.play()` returns a REJECTING promise — could never fire.
 *   - EVERY track in this app uses the YouTube adapter.
 *
 * A browser that refuses to autoplay leaves the player in UNSTARTED (-1) or
 * CUED (5). Neither was handled, so the app reported `playing: true` over
 * silence: the queue advanced, the title changed, and no sound came. That is
 * indistinguishable from "it only continues when the window has focus".
 *
 * These tests pin the two halves of the fix at the source level, because this
 * app has no DOM/iframe harness and the YouTube API cannot be driven headlessly.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const ADAPTER = read('./adapters/YouTubeAdapter.ts');
const PLAYER = read('./musicPlayerSingleton.ts');

test('a refused autoplay is reported as not playing', () => {
  // UNSTARTED/CUED are where a blocked `playVideo()` settles. Ignoring them is
  // what let the UI show a pause button over silence.
  assert.ok(
    /UNSTARTED/.test(ADAPTER) && /CUED/.test(ADAPTER),
    'the adapter must observe the states a refused autoplay lands in',
  );
  assert.ok(
    /PlayerState\.UNSTARTED \|\| e\.data === YT\.PlayerState\.CUED/.test(ADAPTER),
    'UNSTARTED/CUED must drive playingCb(false)',
  );
});

test('play() reports whether playback actually began', () => {
  // The callers are written around a play() that REJECTS when playback does
  // not start. `DirectFileAdapter` gets that from `media.play()`; this adapter
  // has to derive it from the player state, or every catch above is dead code.
  assert.ok(
    /getPlayerState\(\)/.test(ADAPTER),
    'play() must check the real player state, not assume playVideo() worked',
  );
  assert.ok(
    /reject\(new Error\('autoplay-blocked'\)\)/.test(ADAPTER),
    'a refused autoplay must reject so the existing catch paths run',
  );
});

test('a slow start is not treated as a refusal', () => {
  // Rejecting on timeout would show a false error on a track that is merely
  // buffering on a slow connection — worse than the bug being fixed.
  assert.ok(
    /PLAY_CONFIRM_MS/.test(ADAPTER),
    'there must be a bounded wait before giving up on confirmation',
  );
  assert.ok(
    /const bail = window\.setTimeout\(\(\) => done\(resolve\)/.test(ADAPTER),
    'the timeout must RESOLVE (benefit of the doubt), never reject',
  );
});

test('an auto-advance that cannot start explains itself', () => {
  // On a cold load a blocked autoplay is normal and self-explanatory — the user
  // came to press play. Without a gesture it silently ends the listening
  // session, so that case, and only that case, surfaces a message.
  assert.ok(
    /autoContinue\?: boolean/.test(PLAYER),
    'playEnvelope needs to know whether the app advanced on its own',
  );
  // ASSERTA O CONSTRUTOR, não a string da chave. A chave vive em
  // `playbackError.ts` desde que o autoplay bloqueado ganhou um KIND próprio —
  // procurá-la neste arquivo passou a falhar com o comportamento intacto e,
  // pior, passaria verde de novo se alguém reintroduzisse um objeto inline
  // com `kind: 'unknown'`, que é exatamente o bug corrigido.
  assert.ok(
    /autoplayBlockedError\(\)/.test(PLAYER),
    'an auto-advance blocked by the browser must tell the listener',
  );
});

test('a blocked autoplay is NOT recoverable, so the queue does not advance', () => {
  // O KIND é o que `recoveryFor` lê. Marcado como recuperável, a escada pula
  // para a próxima faixa contra uma recusa que não tem nada a ver com a faixa
  // — medido no aparelho depois de um comando de voz: o app anunciou que
  // estava tentando outra versão, e todas foram bloqueadas igual.
  const ERR = readFileSync(new URL('./playbackError.ts', import.meta.url), 'utf8');
  const block = ERR.slice(ERR.indexOf('export function autoplayBlockedError'));
  const body = block.slice(0, block.indexOf('\n}'));
  assert.match(body, /kind: 'autoplay_blocked'/);
  assert.match(body, /recoverable: false/);
});

test('only a track ENDING counts as an auto-advance', () => {
  // A tapped skip is a user gesture: it will not be blocked, and showing the
  // banner there would be noise. `handleEnded` must be the only caller that
  // opts in.
  const autoCalls = PLAYER.match(/next\(true\)/g) ?? [];
  assert.equal(autoCalls.length, 1, 'exactly one auto-advance entry point');
  assert.ok(
    /async function handleEnded[\s\S]{0,400}await next\(true\)/.test(PLAYER),
    'the auto-advance flag must come from the track-ended path',
  );
});

test('a REMOTE command counts as "no gesture on this screen"', () => {
  // MEDIDO NO APARELHO, 19/08. Um comando de voz entregou a faixa, o app
  // tentou tocar, e o Chromium recusou — `player:play_rejected
  // message="autoplay-blocked"`, três vezes seguidas no logcat.
  //
  // A mensagem de autoplay só aparecia quando `autoContinue` era verdadeiro, e
  // isso cobria apenas o avanço automático da fila. Um comando da sala de
  // controle não passa por lá, então a recusa virava "não tocou, tentando
  // outra versão" — e o app pulou versões que seriam bloqueadas exatamente
  // igual, porque o bloqueio é do NAVEGADOR, não da faixa.
  //
  // É o pior dos três casos: a Alexa anuncia sucesso numa sala, e o celular
  // fica em silêncio noutra.
  const src = PLAYER.slice(PLAYER.indexOf('export async function playFromQuery'));
  const body = src.slice(0, src.indexOf('\n}'));
  assert.match(
    body,
    /autoContinue: true/,
    'um comando remoto não tem gesto de usuário e precisa dizer isso',
  );
});
