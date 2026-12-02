/**
 * Stage the Android APK from `dist-web`, WITHOUT the 14.5 MB of VAD assets.
 *
 * THE PROBLEM. `capacitor.config.ts` sets `webDir: 'dist-web'`, deliberately —
 * the APK wraps the SAME bundle deployed to music.hearqa.com so there is one
 * app to reason about. But `dist-web` now also carries the Silero model and the
 * ONNX WASM runtime, and `npx cap sync` copies the directory wholesale. That
 * takes the APK from ~6 MB to ~22 MB: a 3.6x increase for files that are
 * fetched once, on the first use of a feature that is off by default.
 *
 * WHY FETCHING IS RIGHT HERE, and not a compromise:
 *
 *   - It is what every other app in this repo already does. No APK in this
 *     monorepo bundles a large model: `hearqa-tv`'s whole staged bundle is
 *     2.1 MB and it ships a Wespeaker-class feature the same way. The website
 *     serves its 43 MB of VAD assets from the CDN and its service worker
 *     explicitly BYPASSES them.
 *   - The WebView origin IS `music.hearqa.com` (see `capacitor.config.ts` —
 *     `server.hostname` + `androidScheme: 'https'`), so `/vad/v<hash>/...`
 *     resolves against the real CDN with no CORS work and no absolute-URL
 *     special case. Same code path as the browser.
 *   - The path is content-hashed and served `immutable`, so it is fetched once
 *     per version and then cached by the platform HTTP cache.
 *
 * THE TRADE, stated plainly: the first use of voice inside the APK needs a
 * network round trip for ~14.5 MB. Every subsequent use is local. An app whose
 * entire purpose is streaming music from the internet is never useful offline
 * anyway, so this costs nothing a user would notice — while 16 MB of install
 * size is something they notice on every download and update.
 *
 * Run instead of `npx cap sync android`. `npm run sync:android` wires it up.
 */
import { rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STAGED = join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public');

if (!existsSync(join(ROOT, 'dist-web', 'index.html'))) {
  console.error('[sync-android] dist-web/ is missing — run `npm run build:web` first.');
  process.exit(1);
}

// Let Capacitor do the real work (plugins, cordova shims, capacitor.config.json).
execFileSync('npx', ['cap', 'sync', 'android'], { cwd: ROOT, stdio: 'inherit' });

// Then remove what must not ship inside the APK. Deleting AFTER the sync
// rather than filtering before it keeps Capacitor's own copy logic untouched —
// there is no supported hook to exclude a subtree, and a pre-filtered mirror of
// dist-web would be a second thing to keep in step.
// THE VAD IS GONE, and with it ~15 MB of staged assets and the whole class of
// bug they caused. Staging them was itself a fix for a voice failure reported
// three times from a real device (Capacitor's local server IS the origin inside
// the APK and 404s any path it has not staged — it never proxies to the
// network). Endpointing is now arithmetic on the audio level, so there is no
// model to fetch, nothing to stage, and no offline/online distinction here.

// The AudioWorklet is small (~6 KB) and is loaded by the audio thread the
// instant voice starts, so it DOES stay bundled: a network hiccup there would
// break capture outright, and it costs nothing.
const worklet = join(STAGED, 'audio', 'downsample-processor.js');
console.log(
  existsSync(worklet)
    ? '[sync-android] kept /audio/downsample-processor.js (small, load-bearing)'
    : '[sync-android] WARNING: downsample worklet missing from the staged bundle',
);
