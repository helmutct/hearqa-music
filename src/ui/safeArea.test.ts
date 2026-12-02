/**
 * Both screen edges must combine the browser inset with Android's real one.
 *
 * THE BUG, MEASURED TWICE ON REAL HARDWARE:
 *
 *   BOTTOM — the system navigation bar appeared as a "second tab bar" under
 *   the app's own, through three attempted fixes. Cause:
 *   `env(safe-area-inset-bottom)` is filled by Chromium from the display
 *   CUTOUT only, never from the navigation bar, so it reads 0.
 *
 *   TOP — the same mistake, left in place when the bottom was fixed. The
 *   sticky header asked only for `env(safe-area-inset-top)`, so on a phone
 *   with no cutout it drew UNDERNEATH the status bar. On an SM-S711B the
 *   ambient mic button reported `offered=true` and rendered correctly, but sat
 *   behind the clock and status icons where it could not be seen or tapped —
 *   indistinguishable from a feature that was never built.
 *
 * `MainActivity` publishes the real values as `--android-inset-top` /
 * `--android-inset-bottom`. `max()` of the two is what makes both platforms
 * right without either having to detect the other.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const CSS = readFileSync(new URL('../global.css', import.meta.url), 'utf8');
const HEADER = readFileSync(new URL('./AppHeader.tsx', import.meta.url), 'utf8');
const ACTIVITY = readFileSync(
  new URL('../../android/app/src/main/java/com/hearqa/music/MainActivity.java', import.meta.url),
  'utf8',
);

for (const edge of ['top', 'bottom'] as const) {
  test(`--safe-${edge} combines env() with the Android inset`, () => {
    // A plain substring, not a regex. Escaping `max(` / `env(` inside a
    // template literal went wrong twice here and failed on `--safe-bottom`,
    // which is KNOWN good — a test whose own escaping is the defect teaches
    // nothing and costs a debugging cycle.
    const decl =
      `--safe-${edge}: max(env(safe-area-inset-${edge}), var(--android-inset-${edge}`;
    assert.ok(
      CSS.includes(decl),
      `--safe-${edge} must be max(env(...), var(--android-inset-${edge})) — env() alone ` +
        'reads 0 on a phone with no display cutout',
    );
  });

  test(`MainActivity actually publishes --android-inset-${edge}`, () => {
    // A CSS variable nothing sets is worse than none: `var(x, 0px)` silently
    // yields 0 and the layout looks deliberate.
    assert.ok(
      ACTIVITY.includes(`--android-inset-${edge}`),
      `nothing publishes --android-inset-${edge}, so the max() always picks env()`,
    );
  });
}

test('THE HEADER USES --safe-top, not a bare env()', () => {
  // The regression that hid the mic button. A bare env() here reads 0 on this
  // phone and the header slides under the status bar.
  assert.match(HEADER, /pt-\[max\([^\]]*var\(--safe-top\)\)\]/,
    'the sticky header must pad by --safe-top, or it draws under the status bar');
  assert.ok(
    !/env\(safe-area-inset-top\)/.test(HEADER),
    'a bare env(safe-area-inset-top) in the header is the bug — use --safe-top',
  );
});
