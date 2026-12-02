/**
 * The lock-screen PREVIOUS button must go back.
 *
 * THE BUG THIS EXISTS FOR
 * =======================
 * `NativeAudioPlugin` emitted `remoteCommand` for exactly one action —
 * `"next"` — and inferred it from
 * `onMediaItemTransition(MEDIA_ITEM_TRANSITION_REASON_SEEK)`. That hook
 * reports what happened to the PLAYLIST, not what the user pressed, and this
 * player deliberately holds exactly ONE MediaItem (the queue lives in JS, so
 * mirroring it into ExoPlayer would create two sources of truth).
 *
 * The consequences, all three real:
 *   - PREVIOUS fired `"next"` — pressing back skipped forward.
 *   - A scrub could surface as REASON_SEEK and fire a spurious skip.
 *   - 4 of the 5 commands `installPlayerLifecycle` handles were unreachable.
 *
 * And because ExoPlayer believed it had nothing to skip to, the OS had no
 * reason to render the buttons at all.
 *
 * The fix is at the source: a `ForwardingPlayer` in the SERVICE advertises the
 * two commands (so the buttons appear) and intercepts them (so the press is
 * forwarded to whoever owns the queue) instead of executing them against an
 * empty timeline.
 *
 * Source assertions — a lock-screen press cannot be driven headless. The
 * behaviour itself needs a device.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const SERVICE = read(
  '../../android/app/src/main/java/com/hearqa/music/player/MusicPlaybackService.kt',
);
const PLUGIN = read(
  '../../android/app/src/main/java/com/hearqa/music/player/NativeAudioPlugin.kt',
);
const SINGLETON = read('./musicPlayerSingleton.ts');

test('previous is forwarded as previous, not as next', () => {
  // The headline defect: pressing back skipped forward.
  assert.ok(
    /override fun seekToPrevious\(\) = remote\(REMOTE_PREVIOUS\)/.test(SERVICE),
    'the previous button must forward a previous',
  );
  assert.ok(
    /override fun seekToPreviousMediaItem\(\) = remote\(REMOTE_PREVIOUS\)/.test(SERVICE),
    'both previous variants must be intercepted',
  );
});

test('the OS is told the buttons exist', () => {
  // With one MediaItem ExoPlayer reports nothing to skip to, so without
  // advertising these the notification renders no next/previous at all.
  // WORD-BOUNDARY matched, not `includes`. A substring check passes for
  // `COMMAND_SEEK_TO_PREVIOUS` as long as `COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM`
  // is present — measured: deleting the first one left this test green.
  for (const cmd of [
    'COMMAND_SEEK_TO_NEXT',
    'COMMAND_SEEK_TO_NEXT_MEDIA_ITEM',
    'COMMAND_SEEK_TO_PREVIOUS',
    'COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM',
  ]) {
    assert.ok(
      new RegExp(`${cmd}\\b(?!_)`).test(SERVICE),
      `${cmd} must be advertised`,
    );
  }
});

test('the misleading playlist-transition inference is GONE', () => {
  // Not merely bypassed — left in place it would keep firing spurious skips
  // on a scrub, alongside the correct path.
  // CODE, not prose: the comment explaining why this was wrong deliberately
  // NAMES `REASON_SEEK`, so a bare string search would fail on the explanation
  // and pass on a re-introduction that used a different constant. Strip the
  // comments first, then assert.
  const code = PLUGIN.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(
    !/MEDIA_ITEM_TRANSITION_REASON_SEEK/.test(code),
    'REASON_SEEK reports what happened to the playlist, not what was pressed',
  );
  assert.ok(
    !/override fun onMediaItemTransition/.test(code),
    'the handler must be deleted, per the no-legacy-code rule',
  );
});

test('the press reaches JS, which owns the queue', () => {
  assert.ok(/ACTION_REMOTE/.test(SERVICE) && /ACTION_REMOTE/.test(PLUGIN));
  assert.ok(/emitRemote\(command\)/.test(PLUGIN), 'the receiver must forward it');
  // Explicit package: an implicit broadcast is blocked on API 34+ AND visible
  // to other apps.
  assert.ok(/setPackage\(packageName\)/.test(SERVICE));
  assert.ok(/RECEIVER_NOT_EXPORTED/.test(PLUGIN));
});

test('JS still handles every action it can receive', () => {
  for (const action of ['next', 'previous', 'play', 'pause', 'stop']) {
    assert.ok(
      new RegExp(`action === '${action}'`).test(SINGLETON),
      `${action} has no handler`,
    );
  }
});

test('the receiver is unregistered on destroy', () => {
  // A leaked receiver outlives the plugin and fires into a dead bridge.
  assert.ok(/unregisterReceiver\(remoteReceiver\)/.test(PLUGIN));
});
