/**
 * The comment stripper must not eat code.
 *
 * THE BUG THIS EXISTS FOR, and it cost a real debugging cycle: ten test files
 * each carried
 *
 *     .replace(/\/\*[\s\S]*?\*\/&#47;g, '')   // block comments
 *     .replace(/^\s*\/\/.*$/gm, '')      // line comments
 *
 * in that order. `App.tsx` has a LINE comment mentioning "`/v1/home/*` route",
 * and that `/*` opens a block comment for the first pass — which then runs to
 * the next `*&#47;` eighty lines later, deleting the popstate handler in between.
 *
 * A test asserting Back was wired failed against code that was correct, and the
 * obvious readings ("the code is missing", "my regex is wrong") were both
 * wrong. Order is the fix.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stripComments } from './testSource';

test('A LINE COMMENT CONTAINING /* DOES NOT EAT THE CODE AFTER IT', () => {
  const src = [
    '  // Every `/v1/home/*` route spends quota',
    "  keepMe(1);",
    '  /* a real block comment */',
    "  keepMe(2);",
  ].join('\n');
  const out = stripComments(src);
  assert.match(out, /keepMe\(1\)/, 'the line after the tricky comment must survive');
  assert.match(out, /keepMe\(2\)/);
  assert.ok(!out.includes('v1/home'), 'the line comment itself must go');
  assert.ok(!out.includes('a real block comment'));
});

test('ordinary comments are still removed', () => {
  const out = stripComments('const a = 1; // trailing\n/* block */\nconst b = 2;');
  assert.ok(!out.includes('trailing'));
  assert.ok(!out.includes('block'));
  assert.match(out, /const a = 1;/);
  assert.match(out, /const b = 2;/);
});

test('a URL inside a string keeps its slashes', () => {
  // `https://x` is not a comment. Stripping it silently truncates any
  // assertion about an endpoint path.
  const out = stripComments("const u = 'https://api.example.com/v1';");
  assert.match(out, /https:\/\/api\.example\.com\/v1/);
});

test('JSX comments go, and the markup around them stays', () => {
  const out = stripComments('<div>\n  {/* explain */}\n  <Thing />\n</div>');
  assert.ok(!out.includes('explain'));
  assert.match(out, /<Thing \/>/);
});
