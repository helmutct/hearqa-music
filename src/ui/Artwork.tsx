import { useState } from 'react';
import { placeholderGradient } from './placeholderArt';

interface Props {
  src?: string | null;
  seed: string;
  alt: string;
  className?: string;
}

/**
 * Cover art with a deterministic gradient fallback.
 *
 * Falls back on BOTH a missing src and a load failure — YouTube thumbnails do
 * 404 for removed videos, and an empty box looks like a bug.
 */
export function Artwork({ src, seed, alt, className = '' }: Props) {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed;

  return (
    <div
      className={`relative overflow-hidden bg-zinc-800 ${className}`}
      style={showImage ? undefined : { background: placeholderGradient(seed) }}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        // Decorative only — the track title is always adjacent in the DOM, so
        // announcing a gradient would just be noise for a screen reader.
        <span aria-hidden="true" />
      )}
    </div>
  );
}
