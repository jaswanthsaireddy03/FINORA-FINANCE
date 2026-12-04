// FINORA brand mark: gradient coin core + tilted orbit ring + rising trend.
//
// Design language:
//   - coin  -> savings & financial security (solid teal/cyan gradient)
//   - orbit -> control and momentum around your money (single tilted ring)
//   - trend -> growth, drawn as a rising line with an arrowhead in the
//              coin's negative space
// Brand colors: cyan #42D6C6 -> teal #20C7B7.
export function FinoraLogo({ size = 36, withWordmark = true, className = "" }: { size?: number; withWordmark?: boolean; className?: string }) {
  const id = `finora-g-${size}`;
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#42D6C6" />
            <stop offset="1" stopColor="#20C7B7" />
          </linearGradient>
        </defs>
        {/* tilted orbit ring around the coin */}
        <ellipse cx="24" cy="24" rx="19.5" ry="7.4" stroke={`url(#${id})`} strokeWidth="2.2" transform="rotate(-32 24 24)" opacity="0.85" />
        {/* coin core — solid brand gradient */}
        <circle cx="24" cy="24" r="10.5" fill={`url(#${id})`} />
        {/* rising trend line inside the coin */}
        <path d="M17.6 27.4 L21.2 23.8 L23.6 26.2 L28.9 20.9" stroke="#f8fafc" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        {/* trend arrowhead */}
        <path d="M28.9 20.9 l-2.7 0.3 M28.9 20.9 l-0.3 2.7" stroke="#f8fafc" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {/* growth dot riding the orbit */}
        <circle cx="40.5" cy="13.7" r="2.3" fill="#42D6C6" />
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
