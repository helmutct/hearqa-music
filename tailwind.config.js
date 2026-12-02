/**
 * Real Tailwind build.
 *
 * The old app loaded `https://cdn.tailwindcss.com` from a `<script>` tag —
 * the dev-only JIT compiler, ~400KB, render-blocking, with no purge, no
 * editor IntelliSense, and no offline support (which breaks the PWA and the
 * APK outright). Its inline theme also defined `brand.50: '#eep2ff'`, not a
 * valid hex, for a palette no component ever used.
 *
 * Design tokens live in `src/ui/tokens.ts`, composed from these primitives.
 */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './web/index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
