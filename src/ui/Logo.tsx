/**
 * The HearQA mark.
 *
 * CORRECTED TO THE REAL BRAND. The music app had invented its own mark — five
 * sound-wave bars on an indigo→purple gradient (`#6366f1`→`#a855f7`). That is
 * not the HearQA logo and those are not the HearQA colours. The real mark, in
 * `hearqa-website/public/favicon.svg` and mirrored in the karaoke app's
 * `splash_mark.xml`, is an **H with two sound arcs, white on a blue gradient**
 * (`#3B82F6`→`#60A5FA`, the `accent.primary` brand blue).
 *
 * So the app was showing a different logo in different colours from every
 * other HearQA surface — which is exactly what "the logo and colors are wrong"
 * means. Geometry here is transcribed from the website favicon (32-unit
 * viewBox) rather than redrawn, so the three surfaces cannot drift.
 *
 * The gradient id is suffixed per instance: two copies of the same hardcoded
 * id on one page is invalid SVG, and browsers resolve BOTH to whichever came
 * first, so a second instance silently renders with the wrong fill. The header
 * and the sign-in lockup can be on screen together.
 */

let seq = 0;

export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  const id = `hearqa-mark-${(seq += 1)}`;
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={className}
      fill="none"
      role="img"
      aria-label="HearQA"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#60A5FA" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7" fill={`url(#${id})`} />
      {/* The H — two uprights and a crossbar. */}
      <rect x="7.5625" y="6" width="3.8125" height="20" rx="1.90625" fill="white" />
      <rect x="16.75" y="6" width="3.8125" height="20" rx="1.90625" fill="white" />
      <rect x="11.375" y="14" width="5.375" height="4" rx="2" fill="white" />
      {/* Two sound arcs, the outer one faded. */}
      <path
        d="M22.5625 11.5a5.5 5.5 0 0 1 0 9"
        stroke="white"
        strokeWidth="2.375"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M25.5625 9a9 9 0 0 1 0 14"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
        opacity="0.55"
      />
    </svg>
  );
}

/**
 * Mark + wordmark, the lockup used wherever the app introduces itself.
 *
 * The weight split (`Hear` regular, `QA` bold accent) matches the portal's
 * login and the marketing site. The accent is the brand blue — the previous
 * indigo belonged to the invented mark, not to HearQA.
 */
export function Wordmark({ size = 32 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Logo size={size} />
      <span className="text-2xl text-zinc-100">
        <span className="font-medium">Hear</span>
        <span className="font-bold text-[#3B82F6]">QA</span>
      </span>
    </span>
  );
}
