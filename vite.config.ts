import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Capacitor / Android build → `dist/`.
 *
 * `base: './'` because the APK serves assets from the local filesystem, where
 * absolute paths don't resolve. The WEB build (music.hearqa.com) uses
 * `vite.web.config.ts` with `base: '/'` — a CloudFront SPA needs absolute
 * asset paths, and the old single-config setup would have shipped relative
 * ones and broken deep links.
 */
export default defineConfig({
  base: './',
  define: {
    __HEARQA_PLATFORM__: JSON.stringify('capacitor'),
  },
  plugins: [react()],
  server: {
    port: 3005,
    host: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
  },
});
