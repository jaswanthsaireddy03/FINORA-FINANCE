// FINORA brand: atom-inspired financial mark + wordmark (original logo design).
export function FinoraLogo({ size = 36, withWordmark = true, className = "" }: { size?: number; withWordmark?: boolean; className?: string }) {
  const id = `finora-g-${size}`;
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#2dd4bf" />
          </linearGradient>
        </defs>
        {/* outer orbit */}
        <ellipse cx="24" cy="24" rx="20" ry="8.5" stroke={`url(#${id})`} strokeWidth="2.4" transform="rotate(-30 24 24)" opacity="0.85" />
        <ellipse cx="24" cy="24" rx="20" ry="8.5" stroke={`url(#${id})`} strokeWidth="2.4" transform="rotate(30 24 24)" opacity="0.85" />
        {/* core coin */}
        <circle cx="24" cy="24" r="9.5" fill="#0e1526" stroke={`url(#${id})`} strokeWidth="2.4" />
        {/* currency spark */}
        <path d="M24 17.5v13M20.6 20.5c0-1.6 1.5-2.7 3.4-2.7s3.4 1 3.4 2.8c0 2.2-6.8 2-6.8 4.6 0 1.8 1.6 2.8 3.4 2.8s3.3-1 3.4-2.6" stroke={`url(#${id})`} strokeWidth="1.8" strokeLinecap="round" />
        {/* orbit particles */}
        <circle cx="41.2" cy="14.2" r="2.6" fill="#2dd4bf" />
        <circle cx="6.8" cy="33.8" r="2.6" fill="#22d3ee" />
      </svg>
      {withWordmark && (
        <span className="font-semibold tracking-tight text-[1.35rem] leading-none">
          FIN<span className="finora-gradient-text">ORA</span>
        </span>
      )}
    </span>
  );
}

export function FinoraTagline() {
  return (
    <span className="text-xs uppercase tracking-[0.28em] text-muted-foreground font-medium">
      Finance Made Smarter.
    </span>
  );
}

export function FinoraMotto() {
  return (
    <span className="text-xs uppercase tracking-[0.22em] text-muted-foreground/80 font-medium">
      Track. Save. Manage. Grow.
    </span>
  );
}
