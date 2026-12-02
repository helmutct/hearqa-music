import react from '@vitejs/plugin-react';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Web / PWA build → `dist-web/`, deployed to music.hearqa.com.
 *
 * Mirrors `hearqa-tv/vite.web.config.ts`. The entry lives in `web/index.html`
 * so the PWA shell (manifest link, no Capacitor script) is separate from the
 * APK's; `flattenWebIndex` then hoists it to the bucket root, because
 * CloudFront serves `/index.html`, not `/web/index.html`.
 */
function flattenWebIndex() {
  return {
    name: 'flatten-web-index',
    writeBundle(options: { dir?: string }) {
      const outDir = options.dir ?? resolve(__dirname, 'dist-web');
      const nested = resolve(outDir, 'web', 'index.html');
      if (!existsSync(nested)) return;
      renameSync(nested, resolve(outDir, 'index.html'));
      rmSync(resolve(outDir, 'web'), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  root: '.',
  base: '/',
  publicDir: 'public-web',
  define: {
    __HEARQA_PLATFORM__: JSON.stringify('web'),
  },
  plugins: [react(), flattenWebIndex()],
  // LOCAL DEV TALKS TO THE LOCAL BACKEND, through this proxy rather than CORS.
  //
  // `hearqa-ai` runs no CORS middleware — deliberately, since in production the
  // app and the API are served from the same CloudFront distribution. A proxy
  // reproduces that same-origin shape in dev, so nothing has to be loosened on
  // the server for a developer's convenience. Set `VITE_AI_BASE` to point
  // somewhere else; leave it unset and `api.ts` uses a relative path that lands
  // here.
  server: {
    proxy: {
      '/v1': {
        target: process.env.HEARQA_API ?? 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2020',
    outDir: 'dist-web',
    manifest: true,
    rollupOptions: {
      input: resolve(__dirname, 'web/index.html'),
    },
  },
});
