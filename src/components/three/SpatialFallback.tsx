interface SpatialFallbackProps {
  variant?: 'hero' | 'section';
  label?: string;
}

export function SpatialFallback({
  variant = 'hero',
  label = 'Celestial compass inspired by Jaipur astronomical heritage',
}: SpatialFallbackProps) {
  const isHero = variant === 'hero';
  const strokePrimary = isHero ? '#DFC389' : '#4A1220';
  const strokeSecondary = isHero ? 'rgba(223, 195, 137, 0.42)' : 'rgba(74, 18, 32, 0.28)';
  const accent = isHero ? '#D47B61' : '#B65339';

  return (
    <div
      role="img"
      aria-label={label}
      className={`relative w-full h-full flex items-center justify-center select-none ${
        isHero ? 'text-gold-soft' : 'text-burgundy'
      }`}
    >
      <svg
        viewBox="0 0 360 360"
        className="w-full h-full max-w-[340px] max-h-[340px]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Outer meridian */}
        <circle cx="180" cy="180" r="144" stroke={strokeSecondary} strokeWidth="1" />
        <circle cx="180" cy="180" r="132" stroke={strokePrimary} strokeWidth="1.25" />

        {/* Degree ticks */}
        {Array.from({ length: 24 }).map((_, i) => {
          const angle = (i * 15 * Math.PI) / 180;
          const inner = i % 6 === 0 ? 116 : 124;
          const x1 = 180 + Math.cos(angle) * inner;
          const y1 = 180 + Math.sin(angle) * inner;
          const x2 = 180 + Math.cos(angle) * 132;
          const y2 = 180 + Math.sin(angle) * 132;
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={strokePrimary}
              strokeWidth={i % 6 === 0 ? '1.8' : '0.9'}
              strokeOpacity={i % 6 === 0 ? 0.95 : 0.45}
            />
          );
        })}

        {/* Inclined ecliptic ellipses */}
        <ellipse
          cx="180"
          cy="180"
          rx="126"
          ry="56"
          transform="rotate(-24 180 180)"
          stroke={strokePrimary}
          strokeWidth="1.15"
        />
        <ellipse
          cx="180"
          cy="180"
          rx="116"
          ry="44"
          transform="rotate(32 180 180)"
          stroke={strokeSecondary}
          strokeWidth="1"
        />

        {/* Equatorial axis */}
        <line
          x1="180"
          y1="26"
          x2="180"
          y2="334"
          stroke={strokeSecondary}
          strokeWidth="1"
          strokeDasharray="3 5"
        />

        {/* Central lotus diamond */}
        <path
          d="M180 142 L198 180 L180 218 L162 180 Z"
          stroke={strokePrimary}
          strokeWidth="1.2"
          fill={accent}
          fillOpacity="0.22"
        />
        <circle cx="180" cy="180" r="10" fill={accent} />
        <circle cx="180" cy="180" r="4" fill={strokePrimary} />

        {/* Cardinal marker nodes */}
        <circle cx="180" cy="48" r="4.5" fill={accent} />
        <circle cx="180" cy="312" r="4" fill={strokePrimary} />
        <circle cx="48" cy="180" r="4" fill={strokePrimary} />
        <circle cx="312" cy="180" r="4" fill={strokePrimary} />

        {/* Pedestal arc */}
        <path
          d="M112 318 C134 334, 226 334, 248 318"
          stroke={strokePrimary}
          strokeWidth="1.25"
          strokeLinecap="round"
        />
        <line
          x1="138"
          y1="330"
          x2="222"
          y2="330"
          stroke={strokeSecondary}
          strokeWidth="1.25"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
