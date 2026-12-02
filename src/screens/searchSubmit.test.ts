/**
 * A typed query must be searchable.
 *
 * THE REPORT: "in the search page, i searched for raul seixas, nothing
 * happened."
 *
 * The form had NO submit control. Its two buttons were both `type="button"`
 * (the microphone and, before that, a second one), so pressing Enter never
 * searched — this predates the microphone's removal, which is why deleting it
 * did not cause the bug so much as expose it: tapping the mic was the only way
 * anyone ever started a search.
 *
 * Implicit submission — the spec's rule that a one-field form submits on Enter
 * without a button — did not reach this form inside the Capacitor WebView.
 * Verified on the device: a real Enter on a real keyboard did nothing, twice.
 * So the form carries its own submit control rather than depending on it.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const SRC = stripComments(
  readFileSync(fileURLToPath(new URL('./SearchScreen.tsx', import.meta.url)), 'utf8'),
);

test('THE FORM HAS A SUBMIT CONTROL', () => {
  // `type="button"` does not submit. Both of the form's historical buttons
  // were exactly that, which is how a search box shipped that could not
  // search.
  assert.match(SRC, /<button type="submit"/, 'Enter needs something to activate');
});

test('the submit control is hidden, not absent', () => {
  // The keyboard's Search key is the affordance on a phone; a visible second
  // button beside a 360px field is the crowding that forced the overflow menu
  // elsewhere. Hidden-but-present keeps keyboard and screen-reader users a
  // real target.
  const i = SRC.indexOf('<button type="submit"');
  assert.notEqual(i, -1);
  assert.match(SRC.slice(i, i + 160), /sr-only/, 'visually hidden, still focusable');
});

test('the keyboard is asked for a SEARCH key', () => {
  // `type="search"` alone leaves Android free to render a newline key on a
  // field that cannot accept one. `enterKeyHint` is what names it.
  assert.match(SRC, /enterKeyHint="search"/);
});

test('ENTER RUNS THE SEARCH WITHOUT WAITING FOR THE FORM', () => {
  // The actual fix. `onSubmit` was always correct and the search path always
  // worked — verified in a desktop browser, where `requestSubmit()` returns
  // results. What does not happen in the Capacitor WebView is IMPLICIT
  // SUBMISSION, and adding a submit button did not restore it. So Enter is
  // handled directly rather than depending on the browser to translate it.
  assert.match(SRC, /onKeyDown=\{\(e\) => \{/);
  assert.match(SRC, /if \(e\.key !== 'Enter'\) return;/);
  const i = SRC.indexOf("e.key !== 'Enter'");
  assert.match(SRC.slice(i, i + 200), /void run\(query\)/, 'Enter must actually search');
});

test('submitting runs the query rather than reloading the page', () => {
  assert.match(SRC, /onSubmit=\{\(e\) => \{[\s\S]{0,120}preventDefault\(\)/);
  assert.match(SRC, /void run\(query\)/);
});
