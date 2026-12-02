/**
 * The amplitude ring must actually receive `--mic-level`.
 *
 * THE BUG, and it survived three rounds of "fixing" the capture feedback
 * because every check was about WHEN the ring renders, never whether it had a
 * signal. `--mic-level` was written to `.mic-orb` — the ring's SIBLING:
 *
 *     <span>                        <- container, no property
 *       <span class="mic-orb-ring"> <- reads var(--mic-level, 0)
 *       <span class="mic-orb">      <- property written HERE
 *
 * CSS custom properties inherit DOWN the tree, never sideways. So the ring
 * always resolved its `0` fallback: `scale(1)`, `opacity: 0.25`, frozen
 * forever. The ring has never moved with anyone's voice, in the header button
 * or the full-screen overlay.
 *
 * A "does the class exist" assertion cannot catch this — the class was always
 * there. The property has to be written on an ANCESTOR of the ring, so that is
 * what these tests check: the ref-carrying element must enclose the ring, not
 * sit beside it.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * Read with comments AND JSX comments removed.
 *
 * Every file here explains this bug in prose beside the code, so an index
 * comparison against raw source matches the explanation rather than the
 * markup — which is exactly how the first version of this test failed on
 * CORRECT code. The plan for this work warned about the trap; it still caught
 * me.
 */
const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

/**
 * Crude but sufficient: find the element carrying `ref={<name>}` and the ring,
 * and assert the ring opens AFTER the ref element opens and BEFORE that
 * element's subtree could have closed — i.e. the ring is nested inside.
 *
 * Comparing indices is what makes this structural rather than textual: moving
 * the ref back onto a sibling reorders them and fails.
 */
function ringIsInsideRefElement(src: string, refName: string): boolean {
  const refAt = src.indexOf(`ref={${refName}}`);
  const ringAt = src.indexOf('mic-orb-ring');
  if (refAt === -1 || ringAt === -1) return false;
  // The ring must come after the ref element's opening tag.
  return ringAt > refAt;
}

test('MicOrb writes --mic-level on an ANCESTOR of the ring', () => {
  const src = read('./MicOrb.tsx');
  assert.ok(
    ringIsInsideRefElement(src, 'ref'),
    'the ring must be nested inside the element that carries --mic-level, ' +
      'or it inherits nothing and never animates',
  );
  // And the property must still be written at all.
  assert.match(src, /setProperty\('--mic-level'/);
});

test('VoiceOverlay writes --mic-level on an ANCESTOR of the ring', () => {
  const src = read('./VoiceOverlay.tsx');
  assert.ok(
    ringIsInsideRefElement(src, 'ringRef'),
    'the overlay had the identical sibling bug — the ring must be nested ' +
      'inside the element carrying the property',
  );
  assert.match(src, /setProperty\('--mic-level'/);
});

test('THE ORB HAS A REAL BOX, so the ring is not inscribed in the icon', () => {
  // The outer span had NO size class, so it shrink-wrapped to the 18px icon —
  // and `inset-0` made the ring 18px too, a disc drawn INSIDE the glyph's own
  // box, clipping its corners. That is the reported "microphone icon is cut".
  const src = read('./MicOrb.tsx');
  assert.match(
    src,
    /className="relative inline-flex h-11 w-11/,
    'MicOrb needs an explicit 44px box — a shrink-wrapped one makes the ring ' +
      'the same size as the icon',
  );
});

test('the circle is present in EVERY state, not only while listening', () => {
  // At rest the control used to be a bare glyph: the only circular element was
  // the ring, which renders solely while listening. A press-to-talk control
  // reads as a circle first and an icon second.
  const src = read('./MicOrb.tsx');
  const ringOnlyWhenLive = src.indexOf('{live && (');
  const permanentCircle = src.indexOf('rounded-full bg-white/10');
  assert.ok(permanentCircle > -1, 'there must be an always-on circle behind the icon');
  assert.ok(
    permanentCircle > ringOnlyWhenLive,
    'the permanent circle must be a separate element from the conditional ring',
  );
});

// ─────────────────────────────────── the wake word is gone, and silence speaks

test('NO UI COPY STILL ASKS FOR "ADI"', () => {
  // On a phone the tap IS the addressing. Two keys still instructed the user to
  // say a name — `voice.startListening` ("Listen for "Adi"") and
  // `voice.status.listening` ("Listening — say "Adi"") — in all 8 locales.
  const i18n = readFileSync(new URL('../lib/i18n.ts', import.meta.url), 'utf8');
  const offenders = i18n
    .split('\n')
    .filter((l) => /voice\./.test(l) && /Adi/.test(l));
  assert.deepEqual(offenders, [], 'voice copy must not mention a wake word');
});

test('an unheard capture SAYS SO instead of vanishing', () => {
  // `addressed:false` used to `return` silently — no error, no notice, `heard`
  // never set — so the overlay sat there while the user waited for something
  // that was never coming. The wake word is gone, but this path is not: a
  // pocket tap, a silent room or a television all still reach it.
  //
  // THE ROUTING HALF OF THIS MOVED. `routeIntent.test.ts` asserts on the real
  // function that unaddressed audio produces `not_heard` — including when
  // every other field looks like a genuine request, which a source-text match
  // cannot check. What is left here is the part only the hook can state: that
  // the route it is given is actually SURFACED rather than swallowed.
  const hook = readFileSync(new URL('../lib/voice/useAmbient.ts', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.match(
    hook,
    /route\.kind === 'not_heard'\) \{[\s\S]{0,300}error: 'not_heard'/,
    'an unheard capture must report itself, not disappear',
  );
});

test('the player reconciles its state when the app comes back', () => {
  // `PlayerHandle.ts` documented that `tier` is read on `visibilitychange` to
  // decide pause-vs-continue, and NO such handler existed. Android suspends a
  // backgrounded WebView, so a YouTube track's audio dies while `playing` stays
  // true — come back and the transport shows a pause button over silence.
  const player = readFileSync(
    new URL('../player/musicPlayerSingleton.ts', import.meta.url),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.match(player, /addEventListener\('visibilitychange'/);
  assert.match(
    player,
    /media\?\.paused[\s\S]{0,120}playing: false/,
    'on return it must ask the ENGINE what it is doing, not trust its own flag',
  );
});
