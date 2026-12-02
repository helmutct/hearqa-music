/**
 * The app must look like itself, edge to edge.
 *
 * TWO DEFECTS, reported from a real device:
 *
 *  1. **No logo anywhere in the running app.** `public-web/icon.svg` — a
 *     five-bar sound wave on the brand gradient — existed and was used ONLY
 *     as the PWA/launcher icon. The header was a bare text string and the
 *     sign-in screen had no mark at all. An installed app that never shows
 *     its own identity reads as unfinished, and a sign-in screen is exactly
 *     where someone checks they are in the right place before typing a
 *     password.
 *
 *  2. **A strip of system chrome below the tab bar.** `targetSdk 36`
 *     (Android 15+) FORCES edge-to-edge — the app draws behind the status and
 *     navigation bars with no opt-out. The theme never declared those bars
 *     transparent, so the navigation bar kept its default background and
 *     rendered as a band of foreign chrome under the app's own tab bar.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { stripComments } from '../lib/testSource';

const strip = stripComments;

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the mark is shown in the app, not only on the launcher icon', () => {
  // ⚠️ THE FULL LOCKUP USED TO BE CHECKED ON THE SIGN-IN SCREEN, which was
  // where identity was checked. There is no sign-in, so the header's mark is
  // the only one the listener ever sees — and it is the one that matters.
  assert.match(strip(read('./AppHeader.tsx')), /<Logo/, 'the header must show the mark');
});

test('the mark is the REAL HearQA mark, in the REAL brand colours', () => {
  // CORRECTED. This test used to pin a five-bar sound wave on an
  // indigo→purple gradient (#6366f1→#a855f7) — artwork the music app had
  // INVENTED, matching no other HearQA surface. The real mark is an H with
  // two sound arcs, white on the brand blue (#3B82F6→#60A5FA), and it lives in
  // hearqa-website/public/favicon.svg and hearqa-karaoke's splash_mark.xml.
  //
  // So the test was faithfully protecting the wrong logo.
  const icon = read('../../public-web/icon.svg');
  const component = read('./Logo.tsx');
  const website = read('../../../hearqa-website/public/favicon.svg');

  for (const [name, raw] of [['icon.svg', icon], ['Logo.tsx', component]] as const) {
    // Comments stripped: the doc comment explaining THIS fix names the old
    // indigo/purple, so an unstripped source would fail on correct code —
    // the comment-vs-code trap, inverted. It caught me here.
    const src = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
    assert.match(src, /viewBox="0 0 32 32"/, `${name}: must use the website geometry`);
    // The brand blue, both stops. The indigo/purple must be gone entirely.
    assert.ok(src.includes('#3B82F6'), `${name}: lost the brand blue`);
    assert.ok(src.includes('#60A5FA'), `${name}: lost the gradient end`);
    assert.ok(!/#6366f1|#a855f7/i.test(src), `${name}: still carries the invented indigo/purple`);
    // The H's three rects and the two arcs.
    for (const x of ['7.5625', '16.75', '11.375']) {
      assert.ok(src.includes(`x="${x}"`), `${name}: lost the H bar at x=${x}`);
    }
    assert.ok(src.includes('M22.5625 11.5'), `${name}: lost the inner sound arc`);
    assert.ok(src.includes('M25.5625 9'), `${name}: lost the outer sound arc`);
  }

  // And it must still agree with the website, which is the source of truth.
  assert.ok(website.includes('#3B82F6') && website.includes('#60A5FA'));
});

test('the gradient id is unique per instance', () => {
  // Two SVGs with the same hardcoded gradient id on one page is invalid, and
  // browsers resolve BOTH to whichever appeared first — so a second instance
  // silently renders with the wrong fill. The header and the sign-in lockup
  // can be mounted together.
  const src = strip(read('./Logo.tsx'));
  assert.ok(!/id="hearqa-logo"/.test(src), 'a hardcoded id collides across instances');
  assert.match(src, /seq \+= 1/, 'each instance needs its own gradient id');
});

test('the system bars are transparent, so no foreign chrome shows', () => {
  // The Android 15 edge-to-edge case. Without these the navigation bar keeps
  // its default background and paints a strip under the app's own tab bar.
  const styles = read('../../android/app/src/main/res/values/styles.xml');
  for (const attr of ['android:statusBarColor', 'android:navigationBarColor']) {
    assert.ok(styles.includes(attr), `${attr} must be declared`);
  }
  assert.match(styles, /enforceNavigationBarContrast">false/, 'the platform scrim must be off');
  // The app is near-black, so the bar ICONS must be light or they vanish.
  assert.match(styles, /windowLightNavigationBar">false/);
  assert.match(styles, /windowLightStatusBar">false/);
});

test('the web layer still reserves the space the bars occupy', () => {
  // Transparency changes the COLOUR, not the layout. If this reservation were
  // dropped the tab bar would sit UNDER the system bar and become untappable —
  // strictly worse than the strip being fixed.
  // Checks the TOKEN, not the raw `env()`. The tab bar now pads by
  // `--safe-bottom`, which is `max(env(safe-area-inset-bottom),
  // var(--android-inset-bottom))` — because `env()` ALONE is 0 on Android
  // with 3-button navigation (Chromium fills it from a display cutout only,
  // never from the nav bar). Measured on a Galaxy S23 FE: a 135px nav bar,
  // `env(safe-area-inset-bottom)` = 0. Asserting the literal `env()` here
  // would forbid the very fix that makes the reservation real.
  assert.match(
    strip(read('./TabBar.tsx')),
    /pb-\[var\(--safe-bottom\)\]/,
    'the tab bar must reserve the system bar space',
  );
  const css = read('../global.css');
  assert.match(css, /--safe-bottom:\s*max\(/, '--safe-bottom must combine both sources');
  assert.match(css, /env\(safe-area-inset-bottom\)/, 'the web path must still use env()');
  assert.match(css, /--android-inset-bottom/, 'the Android path must be included');
});
