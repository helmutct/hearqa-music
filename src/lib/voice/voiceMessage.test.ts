/**
 * The app must be able to SAY why voice failed.
 *
 * WHAT HAPPENED ON A REAL PHONE: the user said "Adi, toca raul seixas" —
 * nothing. Tapped the mic, accepted a permission prompt, tried again —
 * nothing. Twice more — nothing. Four failures, zero information.
 *
 * One reason was this: the button used a whole English SENTENCE as an i18n
 * lookup key. Guaranteed miss in all eight languages — and `t()` falls back to
 * the key, so the user was shown the key.
 *
 * The VAD-specific half of this file went with the VAD. What is left is the
 * part that was never about it: `getUserMedia`'s DOMException names, still
 * exactly how a browser refuses a microphone, plus the guarantee that every
 * code the client can emit actually has a string behind it.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';

import { toVoiceErrorCode, voiceErrorKey } from './voiceMessage';

test('EVERY CODE THE CLIENT EMITS RESOLVES TO A REAL STRING', () => {
  // THE failure this file exists to prevent, generalised so it cannot come
  // back through a new code. `t()` falls back to `?? key`, so a code with no
  // entry is not a silent no-op — it renders "voice.error.foo" to the user, in
  // every language. Reading both files means adding an `onError('...')` with
  // no translation fails here rather than on a device.
  const client = readFileSync(new URL('./AmbientClient.ts', import.meta.url), 'utf8');
  const i18n = readFileSync(new URL('../i18n.ts', import.meta.url), 'utf8');

  const emitted = [...client.matchAll(/onError\('([a-z_]+)'\)/g)].map((m) => m[1]!);
  assert.ok(emitted.length > 0, 'precondition: the client emits at least one code');

  for (const raw of emitted) {
    const code = toVoiceErrorCode(raw);
    // NOT just "resolves to something". `toVoiceErrorCode` never returns null
    // for an unrecognised string — it returns 'unknown', which HAS a key, so
    // an assertion on resolvability alone passes for a code nobody handled.
    // Mutation testing caught exactly that: emitting 'voice_failed' left this
    // test green while the user would read "Voice didn't start. Tap to try
    // again." for a failure that had nothing to do with starting.
    assert.notEqual(
      code,
      'unknown',
      `${raw} is not recognised by toVoiceErrorCode — it would fall back to the ` +
        `generic "didn't start" message instead of saying what actually failed`,
    );
    assert.ok(
      i18n.includes(`'${voiceErrorKey(code!)}'`),
      `${raw} -> ${voiceErrorKey(code!)} has no i18n entry, so the user is shown the key`,
    );
  }
});

test('the three getUserMedia failures stay DISTINCT', () => {
  // "Blocked", "no microphone" and "another app is using it" need different
  // recovery steps. Collapsing them sends people to a settings screen with
  // nothing to fix.
  assert.equal(toVoiceErrorCode('NotAllowedError'), 'mic_denied');
  assert.equal(toVoiceErrorCode('NotFoundError'), 'mic_missing');
  assert.equal(toVoiceErrorCode('NotReadableError'), 'mic_busy');
});

test('the codes that had no i18n key at all are recognised', () => {
  // These were emitted by AmbientClient and had no entry anywhere, so even a
  // working tooltip would have rendered the raw key.
  for (const code of ['connection_lost', 'asr_error', 'mic_unsupported']) {
    assert.equal(toVoiceErrorCode(code), code, code);
  }
});

test('an unrecognised failure still produces a usable key', () => {
  // Never return null for a real failure: "something went wrong" beats silence,
  // which is the entire lesson of this session.
  assert.equal(toVoiceErrorCode('something nobody predicted'), 'unknown');
  assert.equal(voiceErrorKey('unknown'), 'voice.error.unknown');
});

test('no error means no message', () => {
  assert.equal(toVoiceErrorCode(null), null);
  assert.equal(toVoiceErrorCode(undefined), null);
  assert.equal(toVoiceErrorCode(''), null);
});

test('the key shape is uniform so a missing translation is catchable', () => {
  // `check-i18n` scans for `voice.error.*`; one shape means it can prove every
  // reachable code has copy in all eight locales.
  assert.equal(voiceErrorKey('mic_denied'), 'voice.error.mic_denied');
  assert.equal(voiceErrorKey('sign_in_required'), 'voice.error.sign_in_required');
});
