/// <reference types="vite/client" />

/**
 * Which BUNDLE this is — injected by Vite `define` at build time.
 *
 * IMPORTANT: this answers "which build", never "which hardware". The Android
 * APK wraps the SAME `dist-web` bundle deployed to music.hearqa.com, so it
 * reports `'web'` here. Anything that needs to know it is running natively
 * must ask Capacitor at runtime — see `webShell/platform.ts`. Conflating the
 * two caused three separate bugs in the TV app.
 */
declare const __HEARQA_PLATFORM__: 'web' | 'capacitor';
