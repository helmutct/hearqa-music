/**
 * The client and the server must agree about the shape of an intent.
 *
 * THE BUG THIS EXISTS FOR, and it is the reason this file reads the Python
 * rather than a hand-written fixture:
 *
 * `/v1/voice/understand` returns `{intent: {...}, gemini_latency_ms}`. The
 * client typed the response as a BARE intent, so every field read `undefined`.
 * Nothing threw. `addressed` was falsy, so every command took the "not
 * addressed to us" branch and was discarded — voice did nothing at all, with
 * no error, no log, and nothing on screen. From the outside, indistinguishable
 * from a microphone that never worked.
 *
 * TypeScript could not catch it: the server's shape is not in the type system,
 * so the annotation was simply a claim, and a wrong claim typechecks fine. A
 * hand-written fixture would have repeated the same wrong assumption. Reading
 * the schema file is the only version that fails when the server changes.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const SCHEMAS = readFileSync(
  new URL('../../../../hearqa-ai/src/hearqa_ai/voice/schemas.py', import.meta.url),
  'utf8',
);
const API = readFileSync(new URL('../api.ts', import.meta.url), 'utf8');
const CLIENT = readFileSync(new URL('./AmbientClient.ts', import.meta.url), 'utf8');

/** The `class Foo(BaseModel):` block, up to the next top-level statement. */
function pythonClass(name: string): string {
  const start = SCHEMAS.indexOf(`class ${name}(BaseModel):`);
  assert.notEqual(start, -1, `precondition: ${name} exists in the server schema`);
  const rest = SCHEMAS.slice(start + 1);
  const end = rest.search(/\nclass \w+\(/);
  return end === -1 ? rest : rest.slice(0, end);
}

test('THE RESPONSE IS UNWRAPPED — the whole bug in one assertion', () => {
  // If the server ever stops wrapping, this fails and the client must change
  // with it. If the client ever stops unwrapping, it fails too.
  assert.match(
    pythonClass('VoiceUnderstandResponse'),
    /^\s*intent:\s*VoiceIntent/m,
    'the server wraps the intent — the client must reach through the wrapper',
  );
  assert.match(
    API,
    /understandVoice[\s\S]{0,900}return res\.intent/,
    'understandVoice must return the INNER intent, not the envelope',
  );
});

test('every field the client reads exists on the server model', () => {
  // The other half of the same failure: a field renamed server-side reads
  // `undefined` here, silently, exactly as the wrapper did.
  const model = pythonClass('VoiceIntent');
  for (const field of ['addressed', 'verb', 'artist', 'title', 'query', 'confidence']) {
    assert.match(
      model,
      new RegExp(`^\\s*${field}\\s*:`, 'm'),
      `the client reads \`${field}\`, so the server must still send it`,
    );
  }
});

test('the request field names match what the server validates', () => {
  const req = pythonClass('VoiceUnderstandRequest');
  for (const field of ['audio_base64', 'media_type', 'locale']) {
    assert.match(req, new RegExp(`^\\s*${field}\\s*:`, 'm'), `server expects ${field}`);
    assert.ok(API.includes(field), `the client must send ${field}`);
  }
});

test('the verbs the client acts on are all verbs the server can send', () => {
  // A verb the client handles but the server never emits is dead code; one the
  // server emits and the client ignores is a command that silently does
  // nothing. Both are only visible by comparing the two lists.
  //
  // The server's list lives in the FIELD DESCRIPTION, not in a Literal type —
  // `verb` is a plain `str`. That is deliberate on the server side (the
  // description is what Gemini reads and obeys), but it means nothing on
  // either end enforces the set. This test is the only thing that does.
  // Window widened deliberately: the description grew when `favorite` was
  // added, and a fixed 400 chars silently turned this whole test into a
  // precondition failure rather than a contract check.
  const verbField = /verb:\s*str[\s\S]{0,900}?\n {4}\)/.exec(pythonClass('VoiceIntent'))?.[0];
  assert.ok(verbField, 'precondition: the verb field is declared with a description');
  // DERIVED FROM THE CLIENT UNION, not hardcoded. A literal list here has to be
  // edited by hand whenever a verb is added — and when `favorite` was added it
  // was not, so this test passed while the two ends disagreed. Reading the
  // union means the drift it exists to catch cannot hide inside the test.
  const union = /verb:\s*((?:'[a-z_]+'\s*\|\s*)+'[a-z_]+')/.exec(API)?.[1];
  assert.ok(union, 'precondition: the client declares a verb union');
  const verbs = [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(verbs.length >= 7, `precondition: parsed the union (${verbs.join(',')})`);

  // MATCH THE ENUMERATION, not the whole description. A verb also mentioned in
  // a usage sentence ("Use 'favorite' for 'like this'") makes a bare
  // `includes` pass even when the enumeration the model reads has dropped it —
  // measured: removing it from the list left this test green.
  const enumeration = /The transport action:([^"]*(?:"\s*"[^"]*)*?)\bor none\b/.exec(verbField)?.[1] ?? '';
  assert.ok(enumeration, 'precondition: the description enumerates the verbs');

  for (const verb of verbs) {
    if (verb === 'none') continue;
    assert.ok(
      enumeration.includes(verb),
      `the client handles '${verb}'; the server's verb description must name it, ` +
        'or the model is never told to produce it',
    );
  }
});

test('THE ENCODED UTTERANCE CANNOT EXCEED THE SERVER CAP', () => {
  // The client cuts at MAX_UTTERANCE_MS and the server rejects above
  // MAX_AUDIO_BASE64_LEN. If the client's ceiling ever rises past the server's,
  // the LONGEST commands — the ones most worth getting right — start failing
  // validation, and only those.
  const cap = Number(/MAX_AUDIO_BASE64_LEN\s*=\s*([\d_]+)/.exec(SCHEMAS)?.[1]?.replace(/_/g, ''));
  assert.ok(Number.isFinite(cap), 'precondition: the server declares a cap');

  const budget = readFileSync(new URL('./ambientBudget.ts', import.meta.url), 'utf8');
  const maxMs = Number(
    /MAX_UTTERANCE_MS\s*=\s*([\d_]+)/.exec(budget)?.[1]?.replace(/_/g, ''),
  );
  assert.ok(Number.isFinite(maxMs), 'precondition: the client declares a ceiling');

  // 16 kHz mono PCM16 + a 44-byte header, inflated by 4/3 for base64.
  const worstCase = ((maxMs * 16_000 * 2) / 1000 + 44) * (4 / 3);
  assert.ok(
    worstCase < cap,
    `a ${maxMs}ms capture encodes to ~${Math.round(worstCase)} bytes, over the ${cap} cap`,
  );
});

test('the client sends WAV, which is what the server documents', () => {
  assert.ok(API.includes("media_type: 'audio/wav'"));
  assert.ok(CLIENT.includes('encodeWav('), 'the client must build a real container');
});

test('EVERY VERB IN THE UNION HAS A HANDLER', () => {
  // A verb the union declares but `useAmbient` does not branch on falls to
  // `diag('verb_unhandled')` — the command is understood, accepted, and then
  // silently does nothing. That is exactly what "like this song" did: the
  // backend has had a favorite tool since the chat agent shipped, and this
  // path's union never had the word.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  const union = /verb:\s*((?:'[a-z_]+'\s*\|\s*)+'[a-z_]+')/.exec(API)?.[1];
  assert.ok(union, 'precondition: the client declares a verb union');

  const unhandled = [...union.matchAll(/'([a-z_]+)'/g)]
    .map((m) => m[1])
    // `search` is the `query` branch above the transport switch; `none` is
    // "addressed but asked nothing", which correctly does nothing.
    .filter((v) => v !== 'search' && v !== 'none')
    .filter((v) => !hook.includes(`verb === '${v}'`));

  assert.deepEqual(unhandled, [], 'these verbs are accepted and then ignored');
});

test('liking by voice uses the same path as the heart', () => {
  // Not a second implementation of the optimistic like: a voice like and a
  // tapped like must never disagree about what is saved.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  assert.match(hook, /toggleLike\(envelope\)/);
  assert.ok(!/toggleLiked\(/.test(hook), 'must not call the raw API directly');
});

test('a favorite with nothing playing SAYS SO', () => {
  // Silence is the one answer that teaches the user nothing — and this path is
  // reachable any time the mic is tapped before playback starts.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  assert.match(hook, /if \(!envelope\)[\s\S]{0,200}nothing_playing/);
});

/*
 * THE ESCALATION — an ask the six transport verbs cannot express.
 *
 * The bug: "what does my contract say?" reached `searchMusic(query)` and
 * looked for those words on YouTube. `other_request` separates "nobody was
 * talking to us" from "a real request this vocabulary cannot carry", and the
 * client must act on that difference — a field the server sets and the client
 * ignores is the same silent nothing this file was written for.
 */

test('the client knows about other_request at all', () => {
  // Both halves, because either one alone is the failure: a server field no
  // client reads, or a client field no server sets.
  assert.match(pythonClass('VoiceIntent'), /^\s*other_request:\s*bool/m);
  assert.match(API, /other_request\?:\s*boolean/);
});

test('the ask endpoint the client posts to is the one the server serves', () => {
  const router = readFileSync(
    new URL('../../../../hearqa-ai/src/hearqa_ai/voice/router.py', import.meta.url),
    'utf8',
  );
  // A path typo here is a 404 the user experiences as "voice does nothing" —
  // indistinguishable from the original bug.
  assert.match(API, /'\/v1\/voice\/ask'/);
  assert.match(router, /@router\.post\(\s*["']\/ask["']/);
});

/*
 * Where the escalation GOES is tested in `routeIntent.test.ts`, on the real
 * function. What remains here is the wire contract — that the field exists on
 * both sides, that the path is the one the server serves, and the two things
 * about the hook that only the hook can state.
 */

test('the reply is surfaced through notice, not error', () => {
  // `notice` renders the server's raw sentence — already in the user's
  // language. `error` goes through the `voice.error.*` i18n table, where an
  // arbitrary sentence has no key and would render as the key itself.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  const branch = hook.indexOf("route.kind === 'ask'");
  assert.notEqual(branch, -1, 'precondition: the hook handles the ask route');
  const body = hook.slice(branch, hook.indexOf('void searchMusic('));
  assert.match(body, /notice:\s*answer\.reply/);
});

test('the escalation does not hold the music quiet for the whole tool loop', () => {
  // A tool loop runs for seconds. The transport branch unducks in a `finally`
  // because it is instant; this one must release BEFORE awaiting, or an ask
  // that never touches playback leaves the room quiet while it thinks.
  const hook = readFileSync(new URL('./useAmbient.ts', import.meta.url), 'utf8');
  const branch = hook.indexOf("route.kind === 'ask'");
  assert.notEqual(branch, -1, 'precondition: the hook handles the ask route');
  const body = hook.slice(branch, hook.indexOf('void searchMusic('));
  assert.ok(
    body.indexOf('unduck()') < body.indexOf('askVoice('),
    'unduck must happen before the request, not after it',
  );
});
