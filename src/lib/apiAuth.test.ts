/**
 * A failed request reads as an outage, because that is all it can be now.
 *
 * ⚠️ THIS FILE USED TO PIN THE OPPOSITE. Music required an account — every
 * `/v1/home/*` route spent YouTube search quota, a hard 100 calls/day that
 * cannot be bought and was shared with paying users — so a 401 had to render
 * as "sign in" and a 403 as "your plan doesn't include this".
 *
 * One search per station instead of four removed the reason, and the library
 * moved onto the device, so there is no account to be signed out of and no
 * plan to exceed. A 401 can no longer happen; claiming it means "sign in"
 * would send the listener looking for a screen that does not exist.
 *
 * What survives is the part that was always true: an outage must read as an
 * outage, and every key must be one `check-i18n` can verify.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

// The REAL classifier, imported. A re-implementation here would pass
// whatever the shipped code did, which is the opposite of the point.
import { ApiError, apiErrorKey, apiErrorMessage } from './api';

test('a real outage reads as an outage', () => {
  assert.equal(apiErrorKey(500), 'error.api.unknown');
  assert.equal(apiErrorKey(502), 'error.api.unknown');
});

test('NO status claims an account the app does not have', () => {
  // The whole point of the rewrite: there is no sign-in screen to send
  // anybody to, so no response may name one.
  for (const status of [401, 403, 404, 429, 500]) {
    const key = apiErrorKey(status);
    assert.ok(
      !/signIn|forbidden|plan/i.test(key),
      `${status} -> ${key}: there is no account, so this instruction cannot be followed`,
    );
  }
  assert.ok(!/[Ss]ign in/.test(apiErrorMessage(401)));
});

test('the status survives on the error for callers that need it', () => {
  const err = new ApiError(apiErrorMessage(500), 500, apiErrorKey(500));
  assert.equal(err.status, 500);
  assert.ok(err instanceof Error, 'must still be catchable as an Error');
});

test('every reachable key is one check-i18n can verify', () => {
  // One shape, so a missing translation is a build failure rather than a raw
  // key rendered at a user.
  for (const status of [401, 403, 500]) {
    assert.match(apiErrorKey(status), /^error\.api\.[a-zA-Z]+$/);
  }
});
