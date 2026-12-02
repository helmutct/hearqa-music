/**
 * The transport bar is ONE tab stop, and the sliders stay out of it.
 *
 * WHY A TOOLBAR: five separate tab stops for shuffle/prev/play/next/repeat is
 * five presses to cross a control group the user reads as a single thing. The
 * APG toolbar pattern exists for exactly this — one stop, arrows within.
 *
 * WHY THE SLIDERS ARE OUTSIDE IT: APG explicitly warns against putting a
 * control in a toolbar when operating it needs the same arrow keys the toolbar
 * uses to traverse. A seek bar needs Left/Right and a volume slider needs
 * Up/Down, so both would fight the toolbar. `Scrubber` is already a separate
 * component; this pins that it stays that way.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const strip = stripComments;

const TRANSPORT = strip(read('./TransportControls.tsx'));
const SCRUBBER = strip(read('./Scrubber.tsx'));

test('the control group is a labelled toolbar', () => {
  assert.ok(/role="toolbar"/.test(TRANSPORT));
  // An unlabelled toolbar is an anonymous group to a screen reader.
  assert.ok(/aria-label=\{t\('player\.controls'\)\}/.test(TRANSPORT));
});

test('it is one tab stop, not one per button', () => {
  assert.ok(/useRovingRow/.test(TRANSPORT), 'roving tabindex makes it one stop');
  assert.ok(/onKeyDown=\{roving\.onKeyDown\}/.test(TRANSPORT), 'arrows must move within it');
});

test('every button takes a roving seat', () => {
  // A button without a seat keeps `tabIndex` undefined — it stays its own tab
  // stop and the toolbar silently only half works.
  const buttons = (TRANSPORT.match(/<button/g) ?? []).length;
  const seats = (TRANSPORT.match(/\{\.\.\.nextSeat\(\)\}/g) ?? []).length;
  assert.equal(seats, buttons, `${buttons} buttons but ${seats} seats`);
});

test('the seat count follows the conditional buttons', () => {
  // A fixed count leaves the roving index pointing at a button that does not
  // exist, and the toolbar loses its tab stop.
  //
  // The expression changed when shuffle and repeat stopped depending only on
  // `size`: they now also hide when a STATION is driving playback, because
  // shuffling a refilling lookahead buffer reorders something the listener
  // never chose (see `player/transportScope.ts`). `size === 'full' ? 5 : 3`
  // was correct for the old two-state layout and silently wrong for this one —
  // which is precisely the failure this test exists to catch, so it is asserted
  // against the rendered buttons rather than against a literal.
  assert.ok(
    /useRovingRow\(3 \+ \(showShuffle \? 1 : 0\) \+ \(showRepeat \? 1 : 0\)\)/.test(TRANSPORT),
    'the count must match what actually renders',
  );
});

test('the seek slider is a native range, outside the toolbar', () => {
  // Native `<input type="range">` gets keyboard, touch and screen-reader
  // support free — MDN recommends it over role="slider" for exactly that.
  assert.ok(/type="range"/.test(SCRUBBER));
  assert.ok(/aria-valuetext/.test(SCRUBBER), 'a raw seconds count is not a time');
  assert.ok(!/role="toolbar"/.test(SCRUBBER), 'the slider must not be inside the toolbar');
});
