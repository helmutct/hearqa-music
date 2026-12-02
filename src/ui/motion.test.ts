/**
 * Every surface that opens over the app moves the same way.
 *
 * Before this there was no enter/exit motion anywhere: the voice overlay, the
 * track menu and the playlist picker all appeared on a single frame. The
 * codebase had already found the cost without naming it — `VoiceOverlay`
 * carries a 900ms `DONE_DWELL_MS` hold whose comment says "disappearing
 * instantly reads as a flicker", i.e. a timer standing in for a transition.
 *
 * The vocabulary is deliberately tiny: a scrim fade, a sheet slide, a pop. One
 * curve, one duration, so opening the mic and opening the queue feel like the
 * same app.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const CSS = read('../global.css');

const SHEETS = ['./QueueSheet.tsx', './TrackMenu.tsx', './AddToPlaylistSheet.tsx'];

test('the vocabulary exists', () => {
  for (const cls of ['.enter-scrim', '.enter-sheet', '.enter-pop']) {
    assert.ok(CSS.includes(cls), `${cls} must be defined`);
  }
});

test('EVERY SHEET USES IT', () => {
  for (const f of SHEETS) {
    const src = stripComments(read(f));
    assert.match(src, /enter-scrim/, `${f} backdrop must fade in`);
    assert.match(src, /enter-sheet/, `${f} panel must slide up`);
  }
});

test('REDUCED MOTION SUBSTITUTES, IT DOES NOT DELETE', () => {
  // The global block pins every animation to 0.01ms, which would make a sheet
  // snap into place with no transition — the flicker problem again, for the
  // people least able to tolerate it. The existing voice keyframes already
  // handle it this way: keep the opacity, drop the travel.
  const i = CSS.lastIndexOf('prefers-reduced-motion');
  assert.notEqual(i, -1);
  const block = CSS.slice(i, i + 400);
  assert.match(block, /\.enter-sheet/);
  assert.match(block, /hq-fade-in/, 'a fade, not nothing');
});

test('only transform and opacity animate', () => {
  // Anything else forces layout or paint every frame — the rule the `.mic-orb`
  // comment in this same file already records.
  const keyframes = CSS.slice(CSS.indexOf('@keyframes hq-fade-in'));
  const props = [...keyframes.matchAll(/^\s{4}(?:from|to)\s*\{([^}]*)\}/gm)]
    .flatMap((m) => m[1].split(';'))
    .map((d) => d.split(':')[0].trim())
    .filter(Boolean);
  const bad = props.filter((p) => !['opacity', 'transform'].includes(p));
  assert.deepEqual([...new Set(bad)], [], 'only transform/opacity may animate');
});

test('PRESS FEEDBACK IS REAL NOW', () => {
  // `press-scale` was applied in four components and defined nowhere, so
  // Tailwind emitted no rule and every one of those buttons had no press
  // state at all.
  assert.match(CSS, /\.press-scale:active/);
  assert.match(CSS, /transform: scale\(0\.97\)/);
});
