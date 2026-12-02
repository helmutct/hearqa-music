/**
 * What happens between "the request went out" and "the answer came back".
 *
 * Every other voice test covers a PURE function — the endpointer state machine,
 * the level ballistics, the WAV bytes, the budget arithmetic. All 398 were green
 * while the bugs below were live, because the bugs are in the async
 * orchestration between those pieces, which nothing exercised.
 *
 * These drive the real `AmbientClient` with its private methods reached
 * directly. That is deliberate: constructing an AudioContext and a worklet in
 * Node would test the mock, not the code.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { AmbientClient, type AmbientPhase } from './AmbientClient';

interface Harness {
  client: AmbientClient;
  intents: unknown[];
  errors: string[];
  phases: AmbientPhase[];
  /** Resolve the pending `understandVoice` call. */
  resolve: (intent: Record<string, unknown>) => void;
  /** Reject it, e.g. with an AbortError. */
  reject: (err: unknown) => void;
  /** True once the request has actually been issued. */
  sent: () => boolean;
  aborted: () => boolean;
}

const INTENT = {
  addressed: true,
  verb: 'search',
  artist: 'Raul Seixas',
  title: '',
  query: 'Raul Seixas',
  spoken_language: 'pt-BR',
  confidence: 0.9,
};

/**
 * A client whose network call is a promise this test controls, so the window
 * between send and response can be held open and poked at.
 */
function harness(): Harness {
  const intents: unknown[] = [];
  const errors: string[] = [];
  const phases: AmbientPhase[] = [];
  let resolve!: (v: Record<string, unknown>) => void;
  let reject!: (e: unknown) => void;
  let sent = false;
  let aborted = false;

  const client = new AmbientClient({
    stream: { getTracks: () => [] } as unknown as MediaStream,
    locale: 'pt-BR',
    callbacks: {
      onIntent: (i) => intents.push(i),
      onPhase: (p) => phases.push(p),
      onError: (e) => errors.push(e),
    },
  });

  // Replace the transport, not the logic under test.
  const inner = client as unknown as {
    send(b: string, l: string, s?: AbortSignal): Promise<Record<string, unknown>>;
  };
  inner.send = (_b, _l, signal) => {
    sent = true;
    return new Promise((res, rej) => {
      resolve = res;
      reject = rej;
      signal?.addEventListener('abort', () => {
        aborted = true;
        const err = new Error('aborted');
        err.name = 'AbortError';
        rej(err);
      });
    });
  };

  // LATE-BOUND on purpose. Returning `resolve` by value captures whatever it
  // was when `harness()` ran — before the promise executor has assigned it —
  // so the test would resolve a stale binding and nothing would happen. That
  // is a harness bug that looks exactly like the production bug under test,
  // which is precisely why it is worth a comment.
  return {
    client,
    intents,
    errors,
    phases,
    resolve: (v) => resolve(v),
    reject: (e) => reject(e),
    sent: () => sent,
    aborted: () => aborted,
  };
}

/** Push enough loud frames to start and then end a capture. */
function speakThenStop(client: AmbientClient): void {
  const inner = client as unknown as { onPcm(f: Uint8Array): void };
  const loud = frame(0.3);
  const quiet = frame(0.0000001);
  for (let i = 0; i < 12; i++) inner.onPcm(loud);
  for (let i = 0; i < 10; i++) inner.onPcm(quiet);
}

function frame(amp: number, samples = 1600): Uint8Array {
  const pcm = new Int16Array(samples);
  for (let i = 0; i < samples; i++) pcm[i] = Math.round(amp * 32767) * (i % 2 ? -1 : 1);
  return new Uint8Array(pcm.buffer);
}

test('STOPPING MID-REQUEST MUST NOT PLAY MUSIC AFTERWARDS', async () => {
  // THE bug. `active` includes `thinking`, so an impatient tap during the
  // 3-5 second wait calls stop(). The response used to land anyway and start
  // playback — music blaring for a request the user visibly cancelled, which
  // they then have to walk over to the device to stop.
  const h = harness();
  speakThenStop(h.client);
  assert.ok(h.sent(), 'precondition: a request went out');

  h.client.stop();
  h.resolve(INTENT); // the server answers after the user gave up
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(h.intents, [], 'a cancelled command must never be acted on');
});

test('a response that WINS THE RACE against the abort is still discarded', () => {
  // MUTATION TESTING FOUND THIS GAP. Deleting the `if (this.stopped)` guard
  // before `onIntent` left every other test in this file green, because
  // `stop()`'s abort rejects the promise before the guard is ever reached.
  //
  // But abort is not instantaneous across a network. A response already on the
  // wire — or one that resolved in the same tick the user tapped stop — lands
  // as a SUCCESS, not an AbortError, and the abort cannot unsend it. The guard
  // is the only thing standing between that and music playing after the user
  // switched voice off.
  //
  // Simulated by resolving without ever firing the abort event, which is
  // exactly what a raced response looks like from inside the client.
  const intents: unknown[] = [];
  let resolve!: (v: Record<string, unknown>) => void;

  const client = new AmbientClient({
    stream: { getTracks: () => [] } as unknown as MediaStream,
    locale: 'pt-BR',
    callbacks: { onIntent: (i) => intents.push(i), onPhase: () => {}, onError: () => {} },
  });
  (client as unknown as { send(): Promise<Record<string, unknown>> }).send = () =>
    new Promise((res) => {
      resolve = res;
    });

  speakThenStop(client);
  client.stop();
  resolve(INTENT); // the answer beat the abort

  return Promise.resolve().then(() => {
    assert.deepEqual(intents, [], 'a raced response must be discarded, not played');
  });
});

test('stopping ABORTS the request rather than ignoring its answer', () => {
  // Ignoring the answer still pays for the model call and still races the
  // callback. Aborting ends both.
  const h = harness();
  speakThenStop(h.client);
  h.client.stop();
  assert.ok(h.aborted(), 'stop() must abort the in-flight request');
});

test('an abort is not reported to the user as a failure', async () => {
  // The user turning voice off is not "Voice stopped responding". Telling them
  // their own deliberate action failed is both wrong and alarming.
  const h = harness();
  speakThenStop(h.client);
  h.client.stop();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.errors, [], 'a deliberate cancel must not raise an error');
});

test('a NORMAL response is still delivered — the guard must not break the feature', async () => {
  // The obvious way to get the tests above passing is to never call onIntent.
  const h = harness();
  speakThenStop(h.client);
  h.resolve(INTENT);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.intents.length, 1, 'an uncancelled command must still be acted on');
});

test('a real failure DOES reach the user, and the turn ENDS', async () => {
  // The "dead session looks alive" guard: leaving the phase on `thinking`
  // after a failure keeps the button active over a pipeline that stopped.
  const h = harness();
  speakThenStop(h.client);
  h.reject(new Error('500'));
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(h.errors, ['asr_error'], 'a genuine failure must be reported');
  // `done`, not `listening`. The invariant is unchanged — the UI must never be
  // left claiming to think — but a turn now ENDS rather than re-arming, which
  // is what lets the overlay dismiss itself instead of sitting over the answer.
  assert.equal(h.phases.at(-1), 'done', 'the UI must stop claiming to be thinking');
});

// ────────────────────────────────────────────── the duck must always come back

test('THE VOICE DUCK NEVER PERSISTS TO THE USER PREFS', () => {
  // The duck used to go through the exported `setVolume`, which writes to
  // localStorage. A duck that was never undone therefore left the user's music
  // at 15% FOREVER — surviving app restarts, with nothing on screen connecting
  // it to voice. Ducking must be transient by construction, not by discipline.
  const player = readFileSync(
    new URL('../../player/musicPlayerSingleton.ts', import.meta.url),
    'utf8',
  );
  // ⚠️ A JANELA É 900, não 400: as duas funções cresceram quando a voz passou
  // a PAUSAR em vez de abaixar o volume, e uma janela curta demais devolvia
  // string vazia — o teste falhava na pré-condição, não na invariante.
  const duck = /export function duckForVoice\(\)[\s\S]{0,900}?\n}/.exec(player)?.[0] ?? '';
  const unduck = /export function unduckForVoice\(\)[\s\S]{0,900}?\n}/.exec(player)?.[0] ?? '';

  assert.ok(duck && unduck, 'precondition: both helpers exist');
  for (const [name, body] of [['duck', duck], ['unduck', unduck]] as const) {
    assert.ok(
      !/writePlayerPrefs/.test(body),
      `${name}ForVoice must not persist — it goes through the handle directly`,
    );
  }
});

test('⚠️ A VOZ PAUSA, e só retoma o que estava mesmo a tocar', () => {
  // ⚠️ ESTE TESTE MUDOU DE MECANISMO E MANTEVE A INVARIANTE.
  //
  // Ele guardava "o unduck restaura o volume do UTILIZADOR, não 1.0" — porque
  // a voz abaixava para 15%. O fundador pediu outra coisa: *"quando eu clicar
  // no botao turn on voice, a musica deve pausar automaticamente pra eu
  // falar"*. Não há volume a restaurar; há reprodução a retomar.
  //
  // A INVARIANTE É A MESMA DAS DUAS VERSÕES: o estado de antes é lembrado e
  // devolvido, nunca presumido. Aqui isso quer dizer que `unduckForVoice` NÃO
  // pode mandar tocar quando a música estava parada — ligar o microfone não é
  // um pedido para tocar.
  const player = readFileSync(
    new URL('../../player/musicPlayerSingleton.ts', import.meta.url),
    'utf8',
  );
  const duck = /export function duckForVoice\(\)[\s\S]{0,900}?\n}/.exec(player)?.[0] ?? '';
  const unduck = /export function unduckForVoice\(\)[\s\S]{0,900}?\n}/.exec(player)?.[0] ?? '';
  assert.ok(duck && unduck, 'precondition: both helpers exist');

  assert.match(duck, /G\.handle\?\.pause\(\)/, 'a voz deixou de PAUSAR a música');
  assert.match(
    duck,
    /voicePausedPlaying = G\.state\.playing/,
    'o estado de antes deixou de ser lembrado — o retomar passa a adivinhar',
  );
  assert.match(
    unduck,
    /if \(!retomar\) return/,
    'o retomar deixou de respeitar o estado de antes — ligar o microfone com a ' +
      'música parada passa a FAZER tocar, que ninguém pediu',
  );
});

test('the hook cannot skip unduck when a transport verb throws', () => {
  // `controls.stop()` tears the player handle down; a throw there used to skip
  // `unduck()` and strand the volume. The branch must be in a `finally`.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  const transport = hook.indexOf("if (verb === 'play') controls.play();");
  assert.notEqual(transport, -1, 'precondition: the transport branch exists');

  // The `finally` must come AFTER the controls calls and before the branch
  // returns — i.e. it is the same try block, not an unrelated one elsewhere.
  const after = hook.slice(transport, transport + 700);
  assert.match(after, /finally\s*\{\s*unduck\(\);?\s*\}/, 'unduck must be unconditional');
  assert.ok(
    hook.lastIndexOf('try {', transport) !== -1,
    'the controls calls must sit inside a try',
  );
});

// ─────────────────────────────────────────── a refusal the user can understand

test('THE HOURLY CAP IS VISIBLE, a cough is not', () => {
  // Both used to be silent, which meant a user who spoke a full command got
  // NOTHING — no error, no change, the button still reading "Listening" — for
  // up to an hour, since the window slides across 60 requests. Indistinguishable
  // from the app being broken.
  //
  // The distinction matters in both directions: making `too_short` loud would
  // put a banner on screen for every cough and door slam in the room.
  const client = readFileSync(new URL('./AmbientClient.ts', import.meta.url), 'utf8');
  const start = client.indexOf('if (!verdict.send)');
  assert.notEqual(start, -1, 'precondition: the refusal branch exists');
  const branch = client.slice(start, start + 1400);

  assert.match(
    branch,
    /reason === 'hourly_cap'[\s\S]{0,120}onError\(/,
    'a spent budget must tell the user; silence reads as a broken app',
  );
  assert.ok(
    !/reason === 'too_short'[\s\S]{0,120}onError\(/.test(branch),
    'a cough must stay silent — a banner on every stray noise is worse than nothing',
  );
});

// ──────────────────────────────────────── failures the user can actually act on

test('401 / 403 / 429 GET DIFFERENT ADVICE, because "tap again" only works for one', () => {
  // Every failure used to become `asr_error` — "Voice stopped responding. Tap
  // to start again." That is wrong advice for three of the five real cases: a
  // 401 needs sign-in (and the API layer already opens that sheet, so the voice
  // line was contradicting it), a 403 is a plan limit no amount of tapping
  // lifts, and a 429 gets strictly worse the more you tap.
  const cases: [number, string][] = [
    [401, 'sign_in_required'],
    [403, 'plan_limit'],
    [429, 'voice_busy'],
    [500, 'asr_error'],
  ];

  return (async () => {
    for (const [status, expected] of cases) {
      const errors: string[] = [];
      const client = new AmbientClient({
        stream: { getTracks: () => [] } as unknown as MediaStream,
        locale: 'pt-BR',
        callbacks: { onIntent: () => {}, onPhase: () => {}, onError: (e) => errors.push(e) },
      });
      (client as unknown as { send(): Promise<unknown> }).send = () => {
        const err = new Error('boom') as Error & { status: number };
        err.status = status;
        return Promise.reject(err);
      };

      speakThenStop(client);
      await new Promise((r) => setTimeout(r, 0));
      assert.deepEqual(errors, [expected], `HTTP ${status} must say ${expected}`);
    }
  })();
});

test('the status really survives to the handler — ApiError must carry it', () => {
  // The fix above is worthless if `status` is stripped on the way. `api.ts`
  // constructs ApiError with the status as its second argument; a refactor
  // that dropped it would silently send every case back to the generic
  // message, with all four tests above still green.
  const api = readFileSync(new URL('../api.ts', import.meta.url), 'utf8');
  assert.match(api, /readonly status: number/, 'ApiError must expose `status`');
  assert.match(
    api,
    /new ApiError\(\s*apiErrorMessage\(res\.status\),\s*res\.status/,
    'the real HTTP status must be passed through, not discarded',
  );
});

// ──────────────────────────────────── one command is ONE turn, not a session

test('THE MIC STOPS AFTER ONE UTTERANCE — it does not keep listening', () => {
  // THE DEFECT THAT TWO ROUNDS OF UI POLISH COULD NOT FIX. `pushEndpointFrame`
  // returns `initialEndpointState()` on `end`, so the endpointer re-armed
  // immediately and the microphone kept capturing — the user's next breath,
  // the television, a passing remark.
  //
  // Measured on a real device from ONE spoken command: six requests fired,
  // three aborting each other, three surfacing to the user as "Couldn't reach
  // HearQA". Reported as "still listening for too much time after i finish
  // spoking".
  //
  // A command is a conversational TURN. `capturingTurn` is what ends it.
  const src = readFileSync(new URL('./AmbientClient.ts', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  assert.match(
    src,
    /if \(!this\.capturingTurn\) return;/,
    'onPcm must stop feeding the endpointer once the turn has ended',
  );
  assert.match(
    src,
    /speech_end[\s\S]{0,200}this\.capturingTurn = false;/,
    'the turn must end AT speech_end, or the mic keeps re-arming',
  );
});

test('an aborted request is not reported as a network failure', () => {
  // `api.ts` caught every fetch rejection and rethrew "Couldn't reach HearQA",
  // so a request the APP cancelled told the user their connection was broken.
  // Three such messages appeared in one measured session, none a real fault.
  const api = readFileSync(new URL('../api.ts', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.match(
    api,
    /if \(\(err as Error\)\?\.name === 'AbortError'\) throw err;/,
    'an abort must propagate as an abort, not become an offline error',
  );
});


// ───────────────────────────────────── the duck must start when the tap does
test('O DUCK COMEÇA NO TOQUE, NÃO NO FIM DA FALA', () => {
  // O RELATO: "quando cliquei no microfone não parou a música adequadamente do
  // início (não pausou imediatamente) até eu finalizar o que estava pedindo".
  //
  // `duckForVoice()` vivia só em `handleIntent`, ou seja DEPOIS da ida e volta
  // ao servidor: a música seguia em volume cheio durante toda a fala e só
  // baixava quando a transcrição já tinha voltado — tipicamente 2-5s após o
  // toque.
  //
  // O comentário que o justificava — "DUCK ON WAKE, NOT ON EVERY VAD FIRE" —
  // foi escrito para a escuta AMBIENTE, onde abaixar a cada ruído faria a
  // música tremer numa sala movimentada. Este caminho é o botão: a intenção é
  // inequívoca desde o toque e não há ruído a filtrar.
  //
  // E não é só percepção: a fala é capturada e ENVIADA antes de o volume cair,
  // então a própria música do app entrava no WAV que o modelo de intenção lê.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  const start = /const start = useCallback\(async \(\) => \{[\s\S]*?\n {2}\}, \[/.exec(hook)?.[0] ?? '';
  assert.ok(start, 'precondition: `start` found');
  assert.match(start, /duckForVoice\(\)/, 'o toque no microfone precisa abaixar o volume');

  // ANTES DO PRIMEIRO `await`, ou o atraso continua — só menor.
  const ducka = start.indexOf('duckForVoice()');
  const espera = start.indexOf('await ');
  assert.ok(
    ducka !== -1 && ducka < espera,
    'o duck ficou depois de um `await` — a música só baixa quando ele resolver',
  );
});

test('e VOLTA em toda saída de `start`, senão a música fica em 15% para sempre', () => {
  // O RISCO QUE O DUCK ADIANTADO CRIA, e ele é pior que o defeito que corrige:
  // `start` tem três saídas de falha (permissão negada, sem token, e o `catch`
  // geral) e todas retornavam sem desfazer o duck. `unduckForVoice` é
  // idempotente, então chamar a mais não custa nada — deixar de chamar custa o
  // volume do usuário, persistido, atravessando reinícios.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  const start = /const start = useCallback\(async \(\) => \{[\s\S]*?\n {2}\}, \[/.exec(hook)?.[0] ?? '';

  // ⚠️ CONTAR NÃO BASTA, e a mutação provou: com 4 unducks para 3 falhas, um
  // `>=` continua verde depois de apagar um deles. Cada saída de falha tem de
  // ter o seu PRÓPRIO unduck imediatamente antes — é a ligação que importa,
  // não o total.
  const falhas = [...start.matchAll(/phase: 'failed'/g)];
  assert.ok(falhas.length > 0, 'precondition: `start` has failure paths');
  for (const m of falhas) {
    const antes = start.slice(Math.max(0, m.index - 200), m.index);
    assert.match(
      antes,
      /\bunduck\(\)/,
      `uma saída de falha em \`start\` não desfaz o duck — a música fica em ` +
        `15% para sempre. Trecho: ...${antes.slice(-90)}`,
    );
  }
});
