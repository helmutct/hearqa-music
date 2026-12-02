/**
 * Cognito sign-in for music.hearqa.com, via the BFF.
 *
 * Ported from `hearqa-tv/src/lib/webAuth.ts` — same endpoints, same token
 * shape, same security model. Two things differ, both because music is a
 * browse-first app rather than a device that must be paired before it is
 * useful:
 *
 *  1. **Boot never blocks on auth.** The TV app renders a sign-in screen when
 *     `hasWebSession()` is false. This app paints immediately and refreshes in
 *     the background, so a network round-trip never holds up the first frame.
 *
 *     That is about LATENCY, not permission: music requires an account (every
 *     `/v1/home/*` route depends on `get_user_sub`). This comment used to say
 *     "signing in only ADDS likes / playlists / cross-device history", which
 *     stopped being true and misled screens into treating signed-out as an
 *     ordinary browsing state. See `authPhaseOf` in `lib/sessionStore.ts`.
 *  2. Native redirect URI + storage keys are namespaced to this app.
 *
 * SECURITY MODEL (unchanged from the TV port, and the reason to reuse the BFF
 * rather than roll fresh auth): the browser never talks to Cognito directly.
 * The id/access token lives ONLY in a module variable — never localStorage,
 * never a JS-readable cookie — so an XSS bug can steal at most a few hours of
 * access, never the 30-day refresh token, which sits in an httpOnly
 * `Domain=.hearqa.com` cookie. That cookie scope is also what gives this app
 * SSO with hearqa.com and tv.hearqa.com for free: signing in on any of them
 * signs you into the others, with zero new AWS infrastructure.
 */

import { isNative } from '../webShell/platform';

const AI_BASE = 'https://ai.hearqa.com';

// Non-sensitive "there might be a session" marker, set BY THE BACKEND
// alongside the real httpOnly refresh cookie. Never a credential — it just
// lets us skip a wasted /v1/auth/refresh round trip for a browser that has
// definitely never signed in.
const SESSION_HINT_COOKIE = 'hearqa_session_hint';

function hasSessionHint(): boolean {
  return document.cookie.split('; ').some((c) => c.startsWith(`${SESSION_HINT_COOKIE}=`));
}

export interface WebUser {
  sub: string;
  email: string;
  name: string;
}

export type WebAuthErrorCode =
  | 'invalid_credentials'
  | 'user_not_confirmed'
  | 'network_error'
  | 'unknown';

export interface WebAuthError {
  code: WebAuthErrorCode;
  message: string;
}

export type AuthResult =
  | { success: true; user: WebUser }
  | { success: false; error: WebAuthError };

function parseJwt(token: string): Record<string, unknown> {
  const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(base64)
      .split('')
      .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
      .join(''),
  );
  return JSON.parse(json);
}

function toWebUser(idJwt: string): WebUser {
  const payload = parseJwt(idJwt);
  return {
    sub: payload.sub as string,
    email: payload.email as string,
    name: (payload.name as string) ?? (payload.email as string),
  };
}

interface TokenResult {
  id_token: string;
  access_token: string;
  expires_in: number;
}

// The ONLY client-side home for the token: a module variable, gone on reload.
let _idToken: string | null = null;
let _expiresAtMs = 0;

function applyTokenResult(t: TokenResult): WebUser {
  _idToken = t.id_token;
  _expiresAtMs = Date.now() + t.expires_in * 1000;
  return toWebUser(t.id_token);
}

async function bffErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return typeof body?.detail === 'string' ? body.detail : 'Sign-in failed';
  } catch {
    return 'Sign-in failed';
  }
}

function mapBffStatus(status: number): WebAuthErrorCode {
  if (status === 401) return 'invalid_credentials';
  if (status === 403) return 'user_not_confirmed';
  return 'unknown';
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  try {
    const res = await fetch(`${AI_BASE}/v1/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.toLowerCase().trim(), password }),
    });
    if (!res.ok) {
      return {
        success: false,
        error: { code: mapBffStatus(res.status), message: await bffErrorMessage(res) },
      };
    }
    return { success: true, user: applyTokenResult(await res.json()) };
  } catch {
    return { success: false, error: { code: 'network_error', message: 'Network error' } };
  }
}

function generateRandomString(length: number): string {
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const COGNITO_DOMAIN = 'auth.hearqa.com';
const CLIENT_ID = '5favk2fv8i20nrvsk9dq3l275l';
// Single-flow, single-origin values that live for the few seconds of one OAuth
// round trip — plain localStorage is fine here (unlike the tokens).
const PKCE_VERIFIER_KEY = 'hearqa-music-pkce-verifier';
const STATE_NONCE_KEY = 'hearqa-music-oauth-nonce';

// Google refuses to run its OAuth flow inside ANY embedded WebView, so the
// Android build bounces to the system browser and comes back via this custom
// scheme (registered as an intent-filter in AndroidManifest.xml AND as a
// Cognito callback URL — see hearqa-terraform/auth/variables.tf).
const NATIVE_REDIRECT_URI = 'com.hearqa.music://oauthredirect';

function getRedirectUri(): string {
  return isNative() ? NATIVE_REDIRECT_URI : `${window.location.origin}/`;
}

export async function initiateGoogleLogin(): Promise<void> {
  const verifier = generateRandomString(64);
  localStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  const stateNonce = generateRandomString(32);
  localStorage.setItem(STATE_NONCE_KEY, stateNonce);
  const challenge = await generateCodeChallenge(verifier);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: getRedirectUri(),
    scope: 'openid email profile',
    code_challenge_method: 'S256',
    code_challenge: challenge,
    identity_provider: 'Google',
    state: stateNonce,
  });
  // This one top-level navigation is unavoidable for Google federation.
  // Everything after the bounce back happens server-side via the BFF.
  window.location.href = `https://${COGNITO_DOMAIN}/oauth2/authorize?${params}`;
}

async function exchangeOAuthCode(
  code: string,
  state: string | null,
  redirectUri: string,
): Promise<AuthResult> {
  const verifier = localStorage.getItem(PKCE_VERIFIER_KEY);
  const expectedNonce = localStorage.getItem(STATE_NONCE_KEY);
  localStorage.removeItem(PKCE_VERIFIER_KEY);
  localStorage.removeItem(STATE_NONCE_KEY);
  if (!verifier || !state || state !== expectedNonce) {
    // On Android this fires when the OS reclaimed the app's process while it
    // was backgrounded for the full Google round trip (a real risk — that
    // bounce is to a separate app, for as long as the user takes to type).
    console.error('[oauth] PKCE verifier/state did not survive the round trip', {
      hasVerifier: !!verifier,
      hasState: !!state,
      stateMatches: state === expectedNonce,
    });
    return {
      success: false,
      error: { code: 'unknown', message: 'Sign-in session was lost — please try again' },
    };
  }
  try {
    const res = await fetch(`${AI_BASE}/v1/auth/oauth/callback`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }),
    });
    if (!res.ok) {
      const message = await bffErrorMessage(res);
      console.error('[oauth] BFF rejected the code exchange', res.status, message);
      return { success: false, error: { code: mapBffStatus(res.status), message } };
    }
    return { success: true, user: applyTokenResult(await res.json()) };
  } catch (err) {
    console.error('[oauth] network error exchanging the code', err);
    return { success: false, error: { code: 'network_error', message: 'Network error' } };
  }
}

/** Web return path: completes a pending `?code=&state=` exchange at boot and
 *  strips the query string so a reload can never resubmit a spent code. */
export async function handlePendingOAuthCallback(): Promise<AuthResult | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const idpError = url.searchParams.get('error');
  const clean = () => window.history.replaceState(null, '', window.location.pathname);

  if (idpError) {
    console.error('[oauth] provider returned an error redirect', idpError);
    clean();
    return { success: false, error: { code: 'unknown', message: idpError } };
  }
  if (!code) return null;
  const result = await exchangeOAuthCode(code, state, getRedirectUri());
  clean();
  return result;
}

/** Android return path — fed by `@capacitor/app`'s `appUrlOpen` listener. */
export async function handleNativeOAuthRedirect(url: string): Promise<AuthResult | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  const idpError = parsed.searchParams.get('error');
  if (idpError) {
    console.error('[oauth] provider returned an error deep link', idpError);
    return { success: false, error: { code: 'unknown', message: idpError } };
  }
  if (!code) return null;
  return exchangeOAuthCode(code, state, getRedirectUri());
}

// Single-flight: several API calls fire in parallel at boot and would
// otherwise all burn the same one-shot refresh token, with all but one
// failing and spuriously signing the user out.
let _refreshing: Promise<boolean> | null = null;

async function refreshFromBff(): Promise<boolean> {
  try {
    const res = await fetch(`${AI_BASE}/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return false;
    applyTokenResult(await res.json());
    return true;
  } catch {
    return false;
  }
}

function isNearExpiry(): boolean {
  if (!_idToken) return true;
  return Date.now() >= _expiresAtMs - 5 * 60 * 1000;
}

/** Whether a session MIGHT exist — an in-memory token, or the hint cookie
 *  saying a refresh is worth attempting. Cheap and synchronous. */
export function hasWebSession(): boolean {
  return !!_idToken || hasSessionHint();
}

export function getWebUser(): WebUser | null {
  if (!_idToken || isNearExpiry()) return null;
  return toWebUser(_idToken);
}

/** A valid ID token, refreshing if within 5 minutes of expiry.
 *
 *  Returns `null` rather than throwing when there is no session — for this app
 *  "not signed in" is a normal, fully-supported state, not an error. Callers
 *  fall back to the anonymous path.
 */
export async function getAccessTokenOrNull(): Promise<string | null> {
  if (!hasWebSession()) return null;
  if (_idToken && !isNearExpiry()) return _idToken;
  if (!_refreshing) {
    _refreshing = refreshFromBff().finally(() => {
      _refreshing = null;
    });
  }
  const ok = await _refreshing;
  if (!ok || !_idToken) {
    clearWebSession();
    return null;
  }
  return _idToken;
}

/** Attempt to restore a session at boot. Never throws; returns the user when
 *  a `.hearqa.com` SSO cookie was present and still valid. */
export async function restoreSession(): Promise<WebUser | null> {
  if (!hasSessionHint()) return null;
  const token = await getAccessTokenOrNull();
  return token ? toWebUser(token) : null;
}

export function clearWebSession(): void {
  _idToken = null;
  _expiresAtMs = 0;
  // The backend clears the real httpOnly + hint cookies; this makes sure the
  // server-side session is invalidated too, not just our in-memory copy.
  void fetch(`${AI_BASE}/v1/auth/logout`, { method: 'POST', credentials: 'include' }).catch(
    () => {},
  );
}
