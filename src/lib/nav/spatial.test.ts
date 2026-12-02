/**
 * Two focus models must never run at once.
 *
 * THE DEFECT THIS FIXES, measured on a real Mi TV over ADB:
 *   DOWN from a content card -> the page scrolled, focus did not move
 *   DOWN three more times    -> focus landed on "Ajustes" in the SIDEBAR,
 *                               skipping every card in two rows
 * The WebView was walking DOM order, not screen geometry.
 *
 * THE RISK THIS GUARDS: `hearqa-tv` proves the two models are incompatible —
 * its focusables are `<div tabIndex={-1}>`, removed from the tab order
 * entirely, because on a TV Tab does not exist. This app has real `<button>`s
 * and a roving-tabindex model that Tab depends on. If the spatial engine ever
 * starts in a browser, both run and each undoes the other.
 *
 * Source assertions: Norigin needs a live DOM and a real key stream, and this
 * codebase deliberately has no DOM harness. The behaviour itself is verified
 * on the device.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../testSource';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const strip = stripComments;

const SPATIAL = strip(read('./spatial.ts'));
const FOCUSABLE = strip(read('./useSpatialFocus.ts'));

test('the engine starts ONLY in remote modality', () => {
  assert.ok(
    /usesSpatialNavigation\(getInputMode\(\)\)/.test(SPATIAL),
    'starting unconditionally would run two focus models in a browser',
  );
  assert.ok(/init\(\{/.test(SPATIAL), 'the engine must actually be initialised');
});

test('a late modality change still starts it', () => {
  // A TV that reports its pointer late, or a remote picked up after a mouse,
  // must not be stranded in the browser model for the whole session.
  assert.ok(/onInputModeChange\(/.test(SPATIAL));
});

test('focusables are inert unless the engine is live', () => {
  // `useFocusable` is a hook and cannot be called conditionally — so the
  // CONDITION has to be its `focusable` flag, or every element registers into
  // a graph that is not running.
  assert.ok(
    /focusable: active/.test(FOCUSABLE),
    'focusables must be off when the engine is off',
  );
});

test('the post-paint focus gap is handled', () => {
  // Norigin registers focusables in a passive useEffect (after paint) while
  // rAF runs BEFORE paint, so a single setFocus right after a node appears
  // silently no-ops and the remote appears dead. Carried from hearqa-tv.
  assert.ok(/requestAnimationFrame/.test(SPATIAL));
  assert.ok(/doesFocusableExist/.test(SPATIAL));
  assert.ok(/getCurrentFocusKey\(\) === key/.test(SPATIAL), 'must retry until focus LANDS');
});

test('focus scrolls itself into view', () => {
  // A D-pad routinely lands below the fold; without this the ring is
  // off-screen and the app looks frozen — which is half of the original
  // report ("the page scrolled, focus did not move").
  assert.ok(/scrollIntoView/.test(FOCUSABLE));
});

test('real DOM focus is moved, not just a visual marker', () => {
  // `shouldFocusDOMNode: true` is what makes Enter activate a native <button>
  // and `:focus-visible` light up. hearqa-tv sets it false because its
  // focusables are styled divs; ours are real buttons.
  assert.ok(/shouldFocusDOMNode: true/.test(SPATIAL));
});
/**
 * The spatial-navigation engine must be initialised even where it is inert.
 *
 * MEASURED ON A REAL PHONE (SM-S711B, Android 16, 2026-08-12): every launch
 * logged, once per focusable element:
 *
 *     Uncaught (in promise) TypeError:
 *     Cannot read properties of undefined (reading 'measureLayout')
 *
 * The cause is a library detail worth writing down. `useFocusable` is a HOOK,
 * so it cannot be called conditionally — it runs on a phone as well as a TV.
 * Norigin's `addFocusable` ends with an unconditional `updateLayout(focusKey)`
 * — there is no adapter guard — and `updateLayout` reaches for
 * `layoutAdapter.measureLayout`, which is only created by `init()`.
 *
 * So `focusable: false` was NOT enough: it keeps an element out of the focus
 * graph, but the component is still REGISTERED, and registration is what
 * throws. Skipping `init()` did not make the hook inert; it made every
 * registration fail.
 */

test('init() runs UNCONDITIONALLY — not only on a remote', () => {
  // The regression is someone "restoring" the old guard, reading the file's
  // own "must not run on the web" note and missing that it is about FOCUS
  // behaviour, not about the adapter.
  const install = SPATIAL.slice(SPATIAL.indexOf('export function installSpatialNavigation'));
  const initAt = install.indexOf('init({');
  const guardAt = install.indexOf('usesSpatialNavigation');
  assert.ok(initAt !== -1, 'init() must be called');
  assert.ok(
    initAt < guardAt,
    'init() must run BEFORE any remote-only guard — the layout adapter is ' +
      'needed merely to REGISTER a focusable, which happens on every device',
  );
});

test('init() is called exactly once, so key handlers are not double-bound', () => {
  const install = SPATIAL.slice(SPATIAL.indexOf('export function installSpatialNavigation'));
  const calls = [...install.matchAll(/\binit\(\{/g)].length;
  assert.equal(calls, 1, 'a second init() would rebind the key handlers');
});

test('FOCUSABILITY stays conditional — that is what keeps the two models apart', () => {
  // Initialising everywhere must not reintroduce the bug this module exists to
  // prevent: two focus systems fighting over the same elements. The graph stays
  // empty off the remote because nothing is focusable.
  assert.match(
    strip(read('./useSpatialFocus.ts')),
    /focusable:\s*active/,
    'off the remote nothing may be focusable, or spatial focus fights the ' +
      'roving-tabindex model',
  );
});
