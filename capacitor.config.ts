import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor configuration for the HearQA Music Android app.
 *
 * `webDir: 'dist-web'` — the APK wraps the SAME bundle deployed to
 * music.hearqa.com, so there is one app to reason about, not two.
 *
 * `server.hostname` IS MANDATORY, and its absence is a silent failure:
 * Capacitor's default origin is `https://localhost`, which (a) sends an
 * unregistered `redirect_uri` to Cognito and (b) makes the BFF's
 * `Domain=.hearqa.com; SameSite=Lax` refresh cookie cross-site, so the browser
 * drops it and SSO simply never works. Declaring the real hostname fixes both
 * with no backend change.
 *
 * `allowNavigation` lists the BARE APEX ONLY. A `*.hearqa.com` wildcard was
 * tried in the TV app and regressed the same day: it captured
 * `auth.hearqa.com`, which must bounce OUT to the system browser or Google
 * rejects the embedded-WebView user agent.
 */
const config: CapacitorConfig = {
  appId: 'com.hearqa.music',
  appName: 'HearQA Music',
  webDir: 'dist-web',
  server: {
    hostname: 'music.hearqa.com',
    androidScheme: 'https',
    allowNavigation: ['hearqa.com'],
  },
  android: {
    backgroundColor: '#09090b',
    // Removed from the previous config:
    //   allowMixedContent      — nothing this app loads is http://.
    //   webContentsDebuggingEnabled — was on in RELEASE builds too.
    //   captureInput           — a TV-input concern, meaningless on a phone.
  },
};

export default config;
