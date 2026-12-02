/**
 * The level indicator must not be re-frozen by a CSS transition.
 *
 * WHAT HAPPENED
 * =============
 * The ring shipped with `transition: transform 80ms linear`, added to make it
 * feel smooth. In Chromium, a `transition` on a `transform` whose value comes
 * from an UNREGISTERED custom property never interpolates — the element sticks
 * at its starting value forever. So `--mic-level` was computed perfectly,
 * written to the element correctly, and the ring never moved at all.
 *
 * Every unit test passed while this was broken, because the level was correct
 * right up to the point where it reached the screen. It was caught by driving
 * the real stylesheet in a real browser: two identical elements, one with
 * `transition: none` rendering `scale(1.55)` at full level, the other frozen
 * at `scale(1)`. Registering the property with `@property` does NOT fix it.
 *
 * A transition here is redundant regardless — `micLevel.ts` already applies
 * meter ballistics (~50ms attack, ~250ms release) before the value arrives, so
 * CSS smoothing on top would be double-smoothing and would add lag to the one
 * signal whose whole job is to feel immediate.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** The stylesheet, with comments stripped. */
function css(): string {
  return readFileSync(new URL('../global.css', import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
}

/** The body of a rule, e.g. `.mic-orb-ring { ... }`, comments already gone. */
function ruleBodies(source: string, selector: string): string[] {
  const out: string[] = [];
  const needle = selector + ' {';
  let i = source.indexOf(needle);
  while (i !== -1) {
    const start = source.indexOf('{', i);
    const end = source.indexOf('}', start);
    out.push(source.slice(start + 1, end));
    i = source.indexOf(needle, end);
  }
  return out;
}

test('NO TRANSITION on anything driven by --mic-level', () => {
  // The exact regression. Comments are stripped first, because the block
  // explaining this bug contains the word `transition` — matching prose
  // instead of code has produced a false pass three times in this codebase.
  const source = css();
  for (const selector of ['.mic-orb', '.mic-orb-ring']) {
    for (const body of ruleBodies(source, selector)) {
      assert.ok(
        !/\btransition\b/.test(body),
        `${selector} must not declare a transition — it freezes the indicator:\n${body}`,
      );
    }
  }
});

test('the level actually drives the ring', () => {
  const bodies = ruleBodies(css(), '.mic-orb-ring');
  assert.ok(bodies.length > 0, 'the ring rule must exist at all');
  const joined = bodies.join('\n');
  assert.ok(/--mic-level/.test(joined), 'the ring must read --mic-level');
  assert.ok(/transform:\s*scale\(calc\(/.test(joined), 'scale must be level-driven');
});

test('only compositor-safe properties are animated', () => {
  // `transform` and `opacity` are the only two that stay on the compositor.
  // Driving width/height/box-shadow from a 10Hz audio callback forces layout
  // or paint every frame and produces exactly the lag this must disprove.
  const forbidden = ['width', 'height', 'box-shadow', 'filter', 'margin', 'padding', 'top', 'left'];
  const source = css();
  for (const selector of ['.mic-orb', '.mic-orb-ring']) {
    for (const body of ruleBodies(source, selector)) {
      // Only properties whose VALUE depends on the level matter here.
      for (const line of body.split(';')) {
        if (!line.includes('--mic-level')) continue;
        const prop = line.split(':')[0]?.trim() ?? '';
        assert.ok(
          !forbidden.includes(prop),
          `${selector} drives "${prop}" from the level — not compositor-safe`,
        );
      }
    }
  }
});

test('reduced motion keeps the signal and drops only the motion', () => {
  // The common over-correction is to remove the feedback entirely, which
  // strips the "I can hear you" cue from the people most likely to depend on
  // it. Reduced motion must mean less MOVEMENT, not less INFORMATION.
  const source = css();

  // THERE ARE TWO `prefers-reduced-motion` BLOCKS: the global `*` reset near
  // the top of the file, and the orb's own further down. A plain `indexOf`
  // finds the reset and slices from before the NORMAL orb rules, so the test
  // then reads those and reports a failure that does not exist — which is
  // exactly what happened. Find the one that actually mentions the orb.
  let at = -1;
  for (let i = source.indexOf('prefers-reduced-motion'); i !== -1; ) {
    const end = source.indexOf('\n  }', i);
    if (source.slice(i, end).includes('.mic-orb')) {
      at = i;
      break;
    }
    i = source.indexOf('prefers-reduced-motion', i + 1);
  }
  assert.ok(at !== -1, "the orb's own reduced-motion branch must exist");

  const orbBlock = source.slice(at);
  const ringBody = ruleBodies(orbBlock, '.mic-orb-ring')[0] ?? '';

  assert.ok(
    /opacity:\s*calc\([^;]*--mic-level/.test(ringBody),
    'opacity must still carry the level under reduced motion',
  );
  assert.ok(
    !/transform:\s*scale\(calc\([^;]*--mic-level/.test(ringBody),
    'scale must NOT be level-driven under reduced motion',
  );
});
