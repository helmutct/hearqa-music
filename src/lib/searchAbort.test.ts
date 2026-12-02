/**
 * A superseded search must be abandoned, not raced.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * `searchMusic` had no `signal` option, so every query ran to completion and
 * whichever landed LAST won. Type "que" then "queen": if the first request is
 * slower, its results replace Queen's on screen. There was no request-id guard
 * either, so nothing else caught it.
 *
 * `request()` ALREADY composed `AbortSignal.any([init.signal, timeout])`, and
 * `api.ts`'s own comment already claimed "search passes one so a superseded
 * query can be abandoned" — the plumbing and the promise both existed. Only
 * the pass-through was missing, which is exactly what these assert.
 *
 * WHY SOURCE ASSERTIONS AND NOT A STUBBED `fetch`: `api.ts` reaches
 * `document.cookie` (the BFF session hint) on the way to every request, so
 * exercising it headless means faking the DOM — and this codebase's discipline
 * is to test decisions, not to grow a DOM harness. The same approach is used
 * by `bottomChrome.test.ts` and `playerLayout.test.ts`.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const API = read('./api.ts');
const SCREEN = read('../screens/SearchScreen.tsx');

test('searchMusic accepts a signal and forwards it', () => {
  assert.ok(/signal\?: AbortSignal/.test(API), 'searchMusic must accept a signal');
  assert.ok(
    /signal: opts\.signal/.test(API),
    'the signal must reach request(), or aborting does nothing at all',
  );
});

test('request composes the caller signal with its own timeout', () => {
  // Pre-existing and load-bearing: without `AbortSignal.any` the caller's
  // signal would REPLACE the 15s timeout, so a hung request would never end.
  assert.ok(/AbortSignal\.any\(\[init\.signal, timeout\]\)/.test(API));
});

test('the screen abandons the previous query before starting a new one', () => {
  assert.ok(
    /searchAbortRef\.current\?\.abort\(\)/.test(SCREEN),
    'a new search must abort the in-flight one',
  );
});

test('an aborted search is not reported as an offline error', () => {
  // The catch used to be bare, so a query the USER superseded would announce
  // "you're offline" and wipe the results — blaming the network for a keystroke.
  assert.ok(
    /if \(controller\.signal\.aborted\) return;/.test(SCREEN),
    'an abort must not surface as a network failure',
  );
});

test('only the newest search clears the loading state', () => {
  // Otherwise the aborted query's `finally` turns off the spinner that the
  // query replacing it just turned on, and the screen looks idle mid-request.
  assert.ok(
    /if \(searchAbortRef\.current === controller\)/.test(SCREEN),
    'a stale search must not clear the newer search spinner',
  );
});
