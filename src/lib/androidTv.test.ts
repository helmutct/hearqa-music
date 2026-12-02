/**
 * The music APK must be installable AND VISIBLE on an Android TV.
 *
 * WHY THIS IS A TEST AND NOT A COMMENT. Four declarations decide whether the
 * app appears on a television, and every one of them fails SILENTLY: the APK
 * builds, installs, and runs perfectly on a phone while being completely absent
 * from the TV launcher. Nothing in the build output says so. `hearqa-tv`'s own
 * manifest records the same trap:
 *
 *   "Google Play's Android TV/Google TV device filter checks these
 *    <uses-feature> flags, NOT just the LEANBACK_LAUNCHER category — omitting
 *    them (or leaving touchscreen 'required') makes the store hide the app from
 *    TV devices even though the APK installs and runs fine."
 *
 * Verified on real hardware (Mi TV, Android 11) after these were added:
 * `cmd package query-activities -c LEANBACK_LAUNCHER` listed com.hearqa.music
 * alongside com.hearqa.tv and com.hearqa.karaoke, and it launched from that
 * category. Before, it was absent.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const MANIFEST = readFileSync(
  new URL('../../android/app/src/main/AndroidManifest.xml', import.meta.url),
  'utf8',
);

test('the TV launcher category is declared', () => {
  // Without it the app is installable but INVISIBLE on the TV home screen —
  // it would only ever show on phones.
  assert.match(MANIFEST, /android\.intent\.category\.LEANBACK_LAUNCHER/);
});

test('the phone launcher category SURVIVES alongside it', () => {
  // Adding leanback must not replace the normal launcher entry. The same APK
  // ships to phones, and this app began life as a phone app.
  assert.match(MANIFEST, /android\.intent\.category\.LAUNCHER/);
});

test('a TV banner is declared — the launcher renders it, not the icon', () => {
  assert.match(MANIFEST, /android:banner="@drawable\/tv_banner"/);
});

test('TOUCHSCREEN IS NOT REQUIRED — a television has none', () => {
  // The subtlest of the four. Leaving the Android default (required=true) is
  // what silently excludes every TV from the store listing, even with the
  // leanback category present.
  assert.match(
    MANIFEST,
    /<uses-feature\s+android:name="android\.hardware\.touchscreen"\s+android:required="false"\s*\/>/,
  );
});

test('leanback is declared optional, not required', () => {
  // `required="false"`, not `true`: the same APK must still install on phones,
  // which have no leanback support at all.
  assert.match(
    MANIFEST,
    /<uses-feature\s+android:name="android\.software\.leanback"\s+android:required="false"\s*\/>/,
  );
});
