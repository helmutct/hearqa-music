/**
 * Deterministic placeholder artwork.
 *
 * Replaces the old app's hardcoded Unsplash stock-photo URLs, which were both
 * a third-party dependency in the render path and visually wrong (a generic
 * photo where a cover should be). This derives a stable gradient from the
 * track id, so the same song always looks the same.
 */

const PALETTES: Array<[string, string]> = [
  ['#4f46e5', '#7c3aed'],
  ['#0ea5e9', '#2563eb'],
  ['#059669', '#0d9488'],
  ['#db2777', '#9333ea'],
  ['#ea580c', '#dc2626'],
  ['#65a30d', '#059669'],
  ['#7c3aed', '#db2777'],
  ['#0891b2', '#4f46e5'],
];

function hash(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** A CSS gradient for a track/station with no artwork. */
export function placeholderGradient(seed: string): string {
  const [from, to] = PALETTES[hash(seed) % PALETTES.length];
  return `linear-gradient(135deg, ${from}, ${to})`;
}
