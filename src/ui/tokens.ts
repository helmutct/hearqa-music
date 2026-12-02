/**
 * Design tokens.
 *
 * The old app had THREE competing token attempts — a Tailwind `brand` palette
 * (whose `brand.50` was `#eep2ff`, not a valid hex), CSS custom properties in
 * global.css, and `.glass-*` utility classes — and every component ignored all
 * three, hardcoding `zinc-900`/`blue-600` inline instead. This is the single
 * source of truth; compose from it rather than typing colours into JSX.
 */

export const surface = {
  /** App background. */
  base: 'bg-zinc-950',
  /** Cards, sheets, the mini-bar. */
  raised: 'bg-zinc-900',
  /** Hover / pressed. */
  hover: 'hover:bg-zinc-800',
  /** Translucent overlay panels. */
  glass: 'bg-zinc-900/80 backdrop-blur-md',
  /** A 1px rule INSIDE a raised surface — a border colour used as a fill,
   *  for hairline dividers that are not element borders (e.g. the labelled
   *  "or" separator on the sign-in card). */
  divider: 'bg-zinc-800',
} as const;

export const text = {
  primary: 'text-zinc-100',
  secondary: 'text-zinc-400',
  muted: 'text-zinc-500',
  onAccent: 'text-white',
} as const;

export const accent = {
  solid: 'bg-indigo-600',
  solidHover: 'hover:bg-indigo-500',
  text: 'text-indigo-400',
  ring: 'focus-visible:ring-2 focus-visible:ring-indigo-500',
} as const;

export const border = {
  subtle: 'border-zinc-800',
  strong: 'border-zinc-700',
} as const;

export const radius = {
  card: 'rounded-2xl',
  control: 'rounded-full',
  sheet: 'rounded-t-3xl',
} as const;

/** Every interactive element gets this, so keyboard focus is always visible. */
export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950';
