/**
 * Music i18n parity guard — every locale in src/lib/i18n.ts must define the SAME keys
 * as EN. t() falls back to EN[key] for a missing key, so a gap silently shows English
 * to a non-English user ("same experience" regression). Runs in the build; exits 1 on
 * any missing/extra key. Mirrors hearqa-tv/scripts/check-i18n.mjs.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '..', 'src', 'lib', 'i18n.ts');
const lines = readFileSync(file, 'utf8').split('\n');

const LOCALES = ['EN', 'PT', 'ES'];
const starts = {};
lines.forEach((l, i) => {
  const m = l.match(/^const ([A-Z]{2}): Dict = \{/);
  if (m && LOCALES.includes(m[1])) starts[m[1]] = i;
});
const stringsIdx = lines.findIndex((l) => l.startsWith('const STRINGS'));
const keyRe = /^\s*(['"])(.+?)\1\s*:/;

const keysOf = {};
LOCALES.forEach((loc, idx) => {
  const s = starts[loc];
  const e = idx + 1 < LOCALES.length ? starts[LOCALES[idx + 1]] : stringsIdx;
  const set = new Set();
  for (let i = s + 1; i < e; i++) {
    const m = lines[i].match(keyRe);
    if (m) set.add(m[2]);
  }
  keysOf[loc] = set;
});

const ref = keysOf.EN;
console.log(`[check-i18n] reference=EN (${ref.size} keys)`);
let ok = true;
for (const loc of LOCALES) {
  if (loc === 'EN') continue;
  const set = keysOf[loc];
  const missing = [...ref].filter((k) => !set.has(k));
  const extra = [...set].filter((k) => !ref.has(k));
  if (missing.length || extra.length) {
    ok = false;
    console.error(`  ✗ ${loc}: ${set.size} keys`);
    if (missing.length) console.error(`     MISSING (${missing.length}): ${missing.join(', ')}`);
    if (extra.length) console.error(`     EXTRA (${extra.length}): ${extra.join(', ')}`);
  } else {
    console.log(`  ✓ ${loc}: ${set.size} keys`);
  }
}
if (!ok) {
  console.error('[check-i18n] ✗ Music locale parity FAILED');
  process.exit(1);
}
console.log('[check-i18n] ✓ all locales at parity with EN');
// Parity alone is NOT enough. Every locale can agree perfectly while the CODE
// calls a key none of them defines — `t()` then falls back to returning the
// KEY, so the screen renders "signin.title" as literal text.
//
// That shipped: this app was forked from hearqa-tv with only the 11 karaoke
// keys, but it also inherited SignInScreen and PairScreen, whose 37 keys were
// left behind. Parity passed, both builds passed, and the deployed sign-in
// page rendered raw key names. Only opening it in a browser caught it.
//
// So: scan the source for `t('...')` and require every key to exist.
import { readdirSync, statSync } from 'fs';

const SRC = join(here, '..', 'src');
function walk(dir) {
  return readdirSync(dir).flatMap((e) => {
    const full = join(dir, e);
    return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(full) ? [full] : [];
  });
}

const used = new Map();
for (const file of walk(SRC)) {
  if (/\.test\.tsx?$/.test(file)) continue;
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]/g)) {
    if (!used.has(m[1])) used.set(m[1], file);
  }
}

const undefinedKeys = [...used].filter(([k]) => !ref.has(k));
if (undefinedKeys.length) {
  console.error(`[check-i18n] ✗ ${undefinedKeys.length} key(s) used in code but defined in NO locale:`);
  for (const [k, file] of undefinedKeys) {
    console.error(`     ${k}   (${file.split('/src/')[1]})`);
  }
  console.error('[check-i18n]   t() returns the KEY for these — the UI renders it as literal text.');
  process.exit(1);
}
console.log(`[check-i18n] ✓ all ${used.size} keys used in code are defined`);

