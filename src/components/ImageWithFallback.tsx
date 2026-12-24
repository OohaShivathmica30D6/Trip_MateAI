import { useEffect, useState } from 'react';
import { Compass, Star } from 'lucide-react';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackGradient?: string;
  fallbackTitle?: string;
  fallbackInitials?: string;
  fallbackStars?: number;
}

function deriveInitials(text?: string): string {
  if (!text) return '';
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackGradient = 'from-slate-800 via-slate-700 to-slate-900',
  fallbackTitle,
  fallbackInitials,
  fallbackStars,
}: ImageWithFallbackProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    const initials = fallbackInitials || (fallbackStars !== undefined ? deriveInitials(fallbackTitle) : '');
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br ${fallbackGradient} text-white p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        {initials ? (
          <div className="w-14 h-14 rounded-2xl bg-white/15 border border-white/25 backdrop-blur-xs flex items-center justify-center mb-2.5 shadow-sm">
            <span className="font-display text-xl font-bold tracking-wider text-white">{initials}</span>
          </div>
        ) : (
          <Compass className="w-8 h-8 opacity-80 mb-2" aria-hidden="true" />
        )}
        {fallbackTitle && (
          <span className="font-display text-sm sm:text-base font-semibold tracking-tight opacity-95 line-clamp-2 max-w-[90%]">
            {fallbackTitle}
          </span>
        )}
        {typeof fallbackStars === 'number' && fallbackStars > 0 && (
          <div className="mt-2 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-black/30 border border-white/15 text-amber-300 text-[11px] font-semibold tabular-nums">
            <Star className="w-3 h-3 fill-amber-300 text-amber-300" aria-hidden="true" />
            <span>{fallbackStars}-star</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
