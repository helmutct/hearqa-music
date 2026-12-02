/**
 * A DELIBERATELY SMALL lint config: three rules, each earning its place.
 *
 * Same three rules as `hearqa-tv/eslint.config.mjs`, and deliberately NOT a
 * copy of it — that file's justifications are TV's (AVPlay, the Tizen remote,
 * Norigin focus calls). Importing reasoning that does not apply here is how a
 * config becomes something nobody reads. The rules below are re-argued from
 * bugs THIS app actually had, all of them fixed this session:
 *
 * 1. `react-hooks/rules-of-hooks` (ERROR)
 *    The player is a module singleton read through `useSyncExternalStore`, so
 *    every component subscribes directly and hook order is load-bearing across
 *    the whole UI. The website's `party/page.tsx` already shipped "Rendered
 *    more hooks than during the previous render" from a hook after an early
 *    return; nothing here would have caught the same mistake. Zero false
 *    positives, no type information needed.
 *
 * 2. `react-hooks/exhaustive-deps` (WARN)
 *    A stale closure over player state does not throw — it silently does
 *    nothing, which is precisely how the bugs in this app presented: a station
 *    that stopped with no message, a pause button over silence. WARN, not
 *    ERROR: the rule has real false positives, and a deliberately-omitted dep
 *    belongs in a comment rather than blocking a build.
 *
 * 3. `@typescript-eslint/no-floating-promises` (ERROR)
 *    The one type-aware rule, and the one with the most direct evidence here.
 *    `toggle()` did `void G.handle?.play()` and set `playing: true`
 *    unconditionally, so a rejected play left a pause button over silence.
 *    `refillRadio` and `recordPlayed` are fire-and-forget by design. In an app
 *    this full of `void somePromise()`, a dropped rejection is invisible: no
 *    console error, no crash, just a step that silently did not happen.
 *
 * Everything else is off ON PURPOSE. `tsc --noEmit` runs in strict mode on
 * every build and catches the type errors; formatting is not enforced. If a
 * fourth rule is added, it should arrive with the same kind of evidence: a bug
 * this app actually had.
 */
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**', 'dist-web/**', 'android/**', 'node_modules/**',
      // VENDOR BINARIES, copied verbatim from node_modules by
      // scripts/copy-vad-assets.mjs: the ONNX runtime shim and the Silero VAD
      // AudioWorklet. Both are minified third-party bundles — linting them
      // reports real rule violations (`no-cond-assign`, `no-useless-assignment`)
      // in code we neither wrote nor may edit, and the copies are regenerated
      // on every install, so any "fix" would be silently reverted.
      'public-web/vad/**',
    ],
  },
  js.configs.recommended,
  {
    // Global, so it must sit OUTSIDE the `files: ['src/**']` block below:
    // `js.configs.recommended` applies everywhere and a scoped override cannot
    // switch a rule off for files it does not match.
    rules: {
      // `no-undef` cannot see TypeScript's global declarations, so it reports
      // `console`, `setTimeout`, `localStorage` and friends as undefined.
      // Resolving identifiers is `tsc`'s job, and typescript-eslint recommends
      // disabling this on TS for exactly that reason.
      'no-undef': 'off',
      // `tsc` already reports unused locals (noUnusedLocals), with better
      // messages and without a second pass.
      'no-unused-vars': 'off',
      'prefer-const': 'off',
      // Empty catch blocks are a deliberate idiom here: a failed localStorage
      // write (quota / private mode), a dead adapter, or a rejected autoplay
      // must never break playback. Every one carries a comment saying so.
      'no-empty': 'off',
    },
  },
  {
    // Type-aware linting is scoped to src/: it needs a TS program, and the
    // config files at the package root are not in tsconfig's `include`.
    files: ['src/**/*.{ts,tsx}'],
    extends: [...tseslint.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // --- The three that earn their keep (see the header) ---
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-floating-promises': 'error',

      // --- Everything below is deliberately OFF ---
      //
      // `recommendedTypeChecked` is pulled in only to make
      // `no-floating-promises` available. Its other rules are style and
      // strictness opinions `tsc --noEmit` already covers, and turning them on
      // would produce hundreds of findings in working, shipped code — which
      // trains everyone to ignore the linter, defeating the three above.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/no-misused-promises': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'no-unused-vars': 'off',
      'no-undef': 'off',
      'prefer-const': 'off',
      'no-empty': 'off',
    },
  },
  {
    // Node-run tests: the type-aware pass is scoped to app code, so these must
    // turn every type-requiring rule back off. Spreading `rules` INTO the
    // object matters — a bare `rules:` key after the spread would replace the
    // disabling wholesale and reintroduce the "rule requires type information"
    // crash.
    files: ['src/**/*.test.ts'],
    ...tseslint.configs.disableTypeChecked,
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/no-floating-promises': 'off',
    },
  },
);
