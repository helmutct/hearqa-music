/**
 * What the user SEES while voice is working.
 *
 * MEASURED ON A REAL DEVICE, and reported as "the experience is not working":
 * a command took 19.5s from tap to music, and during it the app gave almost no
 * honest feedback. Four separate defects, each individually small:
 *
 *   1. The amplitude ring was hidden while SPEAKING. `MicOrb` showed it for
 *      `phase === 'listening'` only, but capture sets `capturing` — so the one
 *      moment it exists for was the one moment it was absent.
 *      "i was insecure my voice was really being captured".
 *
 *   2. "I can't hear anything — check the mic isn't muted" fired 3s after the
 *      user STOPPED talking, while the model was thinking. Silence after a
 *      command is normal; the app called it a fault at the worst moment.
 *
 *   3. 14s of a STATIC icon. A frozen glyph is indistinguishable from a frozen
 *      app: "nothing happened for many seconds... i had gave up".
 *
 *   4. A second utterance was silently DROPPED as `in_flight`. Repeating
 *      yourself — the clearest signal the first try is unwanted — did nothing.
 *
 * These pin the fixes. They read source because the failures are about which
 * state each component reacts to, and a rendering test would need a DOM plus a
 * live audio graph to reach the same conclusion.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * Read a file with comments REMOVED.
 *
 * Every one of these guards describes the bug it prevents, in prose, right next
 * to the code — so an assertion matching raw source can be satisfied by its own
 * explanation. Two of these mutations survived for exactly that reason before
 * this was added, and the same trap has now cost several cycles elsewhere in
 * the repo.
 */
const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
const ORB = read('./MicOrb.tsx');
const STATUS = read('./VoiceStatus.tsx');
const BUTTON = read('./AmbientMicButton.tsx');
const CLIENT = read('../lib/voice/AmbientClient.ts');

test('THE RING IS UP WHILE SPEAKING — the bug that made the user doubt it', () => {
  assert.match(
    ORB,
    /const live =[^;]*'capturing'/,
    "MicOrb must show the level ring during `capturing`, or there is no feedback " +
      'at the exact moment the user is talking',
  );
});

test('the status line has a case for `capturing`', () => {
  // Without it the line fell through to null and said nothing during speech —
  // compounding the missing ring into total silence.
  assert.match(STATUS, /phase === 'capturing'/);
});

test('"CANNOT HEAR ANYTHING" NEVER FIRES WHILE A COMMAND IS IN FLIGHT', () => {
  // The single most damaging moment: an accusation that the mic is broken,
  // delivered because the user correctly stopped speaking.
  const meter = CLIENT.slice(CLIENT.indexOf('private meter('));
  // ASSERT THE GUARD, NOT THE VARIABLE. The first version checked that
  // `expectingQuiet` existed near `isNoAudio` — and a mutation that deleted
  // only `!expectingQuiet &&` from the `if` left the declaration in place and
  // sailed straight through. A declared-but-unused flag is exactly the bug.
  assert.match(
    meter,
    /if \(!expectingQuiet && isNoAudio\(/,
    'the no-audio warning must be GATED on expectingQuiet, not merely near it',
  );
  assert.match(
    meter,
    /const expectingQuiet = this\.inFlight/,
    'in-flight is the primary case — quiet after a command is normal',
  );
});

test('a NEWER command supersedes the old one instead of being dropped', () => {
  const finish = CLIENT.slice(CLIENT.indexOf('private async finishUtterance'));
  assert.ok(
    !/utterance_dropped/.test(finish),
    'silently discarding a repeat is what made the user think it was ignoring them',
  );
  assert.match(
    finish,
    /if \(this\.inFlight\)[\s\S]{0,600}abort\(\)/,
    'a second utterance must abort the first, not be thrown away',
  );
});

test('the thinking state MOVES, and says it can be cancelled', () => {
  // A static icon for 14s reads as a hang. And an escape hatch nobody knows
  // about is not an escape hatch — the label has to say so.
  assert.match(
    BUTTON,
    /thinking \?[\s\S]{0,400}animate-pulse/,
    'the thinking icon must animate, or a slow command looks like a frozen app',
  );
  assert.match(BUTTON, /voice\.tapToCancel/, 'the user must be told they can cancel');
});

test('THE OVERLAY IS PORTALLED — a fixed child of a blurred header is clipped', () => {
  // MEASURED ON A REAL DEVICE. `AppHeader` carries `backdrop-blur-md`, and a
  // `filter`/`backdrop-filter` ancestor creates a CONTAINING BLOCK for
  // `position: fixed` descendants. So `fixed inset-0` resolved against the
  // HEADER's box, not the viewport: the full-screen surface was squeezed into a
  // strip at the top, the mic circle sliced by the status bar, the app visible
  // underneath. Reported as "it appeared in the wrong place of the screen,
  // cutted uppers of the app screen".
  //
  // The overlay must therefore escape its parent, whatever the parent is.
  const overlay = read('./VoiceOverlay.tsx');
  assert.match(overlay, /createPortal\(/, 'the overlay must portal out of the header');
  assert.match(overlay, /document\.body/, 'it must attach to the body, not a blurred ancestor');
});

test('the header still has the blur that made the portal necessary', () => {
  // If the blur were ever removed the portal would look redundant and invite a
  // "simplification" that reintroduces the bug the moment the blur returns.
  // Pinning both halves keeps the reason legible.
  assert.match(
    read('./AppHeader.tsx'),
    /backdrop-blur|surface\.glass/,
    'the header is a containing block for fixed children — that is WHY the ' +
      'overlay is portalled',
  );
});

test('THE OVERLAY CLOSES ITSELF when the turn is done', () => {
  // Reported: "after i ask stayd in this page, should close automatically".
  // The client used to return to `listening` after every turn, which kept the
  // button `active` and held the overlay open ON TOP OF its own answer.
  const overlay = read('./VoiceOverlay.tsx');
  assert.match(
    overlay,
    /phase !== 'done'[\s\S]{0,200}setTimeout\(onClose/,
    'a finished turn must dismiss itself rather than wait to be dismissed',
  );
});

test('there is NO close button', () => {
  // Reported: "shouldn't have a close button". A turn that ends on its own does
  // not need one, and one still running is cancelled by tapping anywhere — a
  // control whose job the surface already does is clutter that implies the
  // surface will not manage itself.
  const overlay = read('./VoiceOverlay.tsx');
  assert.ok(!/<X\b/.test(overlay), 'the close glyph must be gone');
  assert.match(overlay, /onClick=\{onClose\}/, 'tapping the backdrop still cancels');
});

test('THINKING AND LISTENING DIFFER IN KIND, not just colour', () => {
  // Reported: "thinking is too similar to listening. hard to say the
  // difference". They differed only in hue, which is invisible at a glance and
  // useless without knowing the colour code. Each state must change the ICON
  // and the MOTION, not the shade.
  const overlay = read('./VoiceOverlay.tsx');
  assert.match(overlay, /thinking \?[\s\S]{0,300}voice-dot/, 'thinking shows dots, not a mic');
  assert.match(overlay, /done \?[\s\S]{0,120}Check/, 'a finished turn shows a tick');
  assert.match(
    overlay,
    /thinking[\s\S]{0,120}h-16 w-16/,
    'the circle SHRINKS when it stops listening — a size change reads instantly',
  );
});
