import { useId } from 'react';

interface TeamCrestProps {
  abbrev: string;
  primaryColor: string;
  secondaryColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_PX: Record<NonNullable<TeamCrestProps['size']>, number> = {
  xs: 24,
  sm: 30,
  md: 38,
  lg: 50,
  xl: 62,
};

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 175;
}

/**
 * Broadcast-grade geometric NBA Team Shield/Crest SVG.
 * Uses authentic primary + secondary colors, basketball arc seam, and specular bevel.
 */
export function TeamCrest({
  abbrev,
  primaryColor,
  secondaryColor = '#ffffff',
  size = 'md',
  className = '',
}: TeamCrestProps) {
  const uid = useId().replace(/:/g, '');
  const px = SIZE_PX[size];
  const textFill = isLightHex(primaryColor) ? '#0b0e13' : '#ffffff';
  const strokeAccent =
    secondaryColor && secondaryColor.toLowerCase() !== primaryColor.toLowerCase()
      ? secondaryColor
      : 'rgba(255,255,255,0.65)';

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 48 48"
      className={`team-crest ${className}`}
      aria-label={abbrev}
      role="img"
      style={{ flexShrink: 0, display: 'inline-block' }}
    >
      <defs>
        <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={primaryColor} />
          <stop offset="100%" stopColor={primaryColor} stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id={`gloss-${uid}`} x1="0" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="48%" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.34" />
        </linearGradient>
        <clipPath id={`clip-${uid}`}>
          <path d="M24 3 L42 9.5 V24.5 C42 35.5 34.2 42.6 24 45.5 C13.8 42.6 6 35.5 6 24.5 V9.5 Z" />
        </clipPath>
      </defs>

      {/* Outer dark shadow rim */}
      <path
        d="M24 2.2 L43 9 V24.6 C43 36.2 34.8 43.4 24 46.5 C13.2 43.4 5 36.2 5 24.6 V9 Z"
        fill="#0b0e13"
        opacity="0.72"
      />

      {/* Shield body */}
      <g clipPath={`url(#clip-${uid})`}>
        <rect x="4" y="2" width="40" height="45" fill={`url(#bg-${uid})`} />
        {/* Diagonal secondary team stripe */}
        <path d="M-2 36 L48 12 L48 18.5 L-2 42.5 Z" fill={strokeAccent} opacity="0.22" />
        {/* Subtle basketball seam curve */}
        <circle cx="24" cy="24" r="17" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.14" />
        <path d="M12 10 Q24 24 12 38" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.12" />
        <path d="M36 10 Q24 24 36 38" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.12" />
        {/* Specular broadcast gloss */}
        <rect x="4" y="2" width="40" height="45" fill={`url(#gloss-${uid})`} />
      </g>

      {/* Crisp dual bevel border */}
      <path
        d="M24 3 L42 9.5 V24.5 C42 35.5 34.2 42.6 24 45.5 C13.8 42.6 6 35.5 6 24.5 V9.5 Z"
        fill="none"
        stroke={strokeAccent}
        strokeWidth="2"
      />
      <path
        d="M24 5.2 L39.8 10.9 V24.3 C39.8 34 33 40.3 24 43 C15 40.3 8.2 34 8.2 24.3 V10.9 Z"
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="0.75"
      />

      {/* Bold team monogram */}
      <text
        x="24"
        y="25.5"
        textAnchor="middle"
        dominantBaseline="central"
        fill={textFill}
        fontFamily="'Barlow Condensed', sans-serif"
        fontWeight="800"
        fontSize={abbrev.length >= 3 ? '14.5' : '16.5'}
        letterSpacing="0.04em"
        style={{ paintOrder: 'stroke', stroke: isLightHex(primaryColor) ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.45)', strokeWidth: 2 }}
      >
        {abbrev}
      </text>
    </svg>
  );
}

/** Returns visual tier class for color-coded OVR pills (Diamond/Gold 90+, Orange 85+, Sky 80+, Green 75+, Slate <75) */
export function ovrTierClass(ovr: number): string {
  if (ovr >= 90) return 'ovr-badge ovr-elite';
  if (ovr >= 85) return 'ovr-badge ovr-star';
  if (ovr >= 80) return 'ovr-badge ovr-starter';
  if (ovr >= 75) return 'ovr-badge ovr-rot';
  return 'ovr-badge ovr-bench';
}
