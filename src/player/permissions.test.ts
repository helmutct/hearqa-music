/**
 * Nothing in this app requested a runtime permission — and two features
 * silently depended on them.
 *
 * MEASURED BEFORE THIS: zero `requestPermissions` / `ActivityCompat` calls in
 * the entire native layer, verified by grep.
 *
 *   POST_NOTIFICATIONS (API 33+): no grant means no notification, and a
 *   `MediaSessionService` with no notification means NO FOREGROUND SERVICE and
 *   no lock-screen controls at all. The manifest comment claimed this was
 *   "Requested at first playback of a background-capable track" — that code
 *   did not exist.
 *
 *   RECORD_AUDIO: `MainActivity`'s WebChromeClient can only grant what the app
 *   PROCESS already holds (its own comment says so), so without the runtime
 *   grant that call is a no-op and `getUserMedia` fails as a bare
 *   NotAllowedError. Ambient voice was broken inside the APK entirely.
 *
 * Source assertions: the Android permission flow cannot be driven headless,
 * and this app deliberately has no DOM harness. A real device — and
 * specifically a FRESH INSTALL on API 33+, since an upgrade carries grants
 * forward and hides the bug — is the only way to see the dialogs.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const PLUGIN = read(
  '../../android/app/src/main/java/com/hearqa/music/player/AudioFocusPlugin.kt',
);
const SINGLETON = read('./musicPlayerSingleton.ts');
const AMBIENT = read('../lib/voice/useAmbient.ts');

test('the plugin declares both runtime permissions', () => {
  assert.ok(/Manifest\.permission\.POST_NOTIFICATIONS/.test(PLUGIN));
  assert.ok(/Manifest\.permission\.RECORD_AUDIO/.test(PLUGIN));
});

test('both are actually REQUESTED, not merely declared', () => {
  // Declaring without requesting is exactly the state this fixes: the manifest
  // listed both and nothing ever asked.
  const requests = PLUGIN.match(/requestPermissionForAlias\(/g) ?? [];
  assert.ok(requests.length >= 2, 'a declared permission that is never requested does nothing');
  assert.ok(/@PermissionCallback/.test(PLUGIN), 'the result has to be handled');
});

test('a denial resolves rather than rejecting', () => {
  // Losing the notification costs the lock-screen controls and nothing else.
  // Rejecting would turn that into an error on a playback path that works.
  assert.ok(
    /call\.resolve\(JSObject\(\)\.put\("granted", granted\)\)/.test(PLUGIN),
    'a denied permission must not break playback',
  );
});

test('notifications are requested at first native playback, not at launch', () => {
  // A prompt with no context is the classic route to a permanent denial, and
  // on API 33+ a denial costs the lock-screen controls for good.
  assert.ok(
    /ensureNotificationPermission\(\)/.test(SINGLETON),
    'nothing asks for the notification permission',
  );
  const owns = SINGLETON.indexOf('handle.ownsMediaSession');
  const ask = SINGLETON.indexOf('ensureNotificationPermission()');
  assert.ok(owns !== -1 && ask > owns, 'must be tied to the native-engine branch');
});

test('the microphone is requested before the stream is opened', () => {
  // Otherwise the WebView grant is a no-op and getUserMedia fails with no
  // dialog ever shown.
  const ask = AMBIENT.indexOf('ensureMicPermission()');
  const acquire = AMBIENT.indexOf('acquireMicStream()');
  assert.ok(ask !== -1, 'nothing asks for the microphone');
  assert.ok(ask < acquire, 'asking after opening the stream is asking too late');
});
