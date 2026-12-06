import { useEffect, useState } from 'react';

interface TeamCrestProps {
  abbrev: string;
  primaryColor: string;
  secondaryColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_PX: Record<NonNullable<TeamCrestProps['size']>, number> = {
  xs: 24,
  sm: 32,
  md: 40,
  lg: 54,
  xl: 68,
};

/** Official NBA.com 30-team numeric IDs + ESPN fallback codes */
const NBA_TEAM_LOGO_MAP: Record<string, { nbaId: number; espn: string }> = {
  ATL: { nbaId: 1610612737, espn: 'atl' },
  BOS: { nbaId: 1610612738, espn: 'bos' },
  CLE: { nbaId: 1610612739, espn: 'cle' },
  NOP: { nbaId: 1610612740, espn: 'no' },
  CHI: { nbaId: 1610612741, espn: 'chi' },
  DAL: { nbaId: 1610612742, espn: 'dal' },
  DEN: { nbaId: 1610612743, espn: 'den' },
  GSW: { nbaId: 1610612744, espn: 'gs' },
  HOU: { nbaId: 1610612745, espn: 'hou' },
  LAC: { nbaId: 1610612746, espn: 'lac' },
  LAL: { nbaId: 1610612747, espn: 'lal' },
  MIA: { nbaId: 1610612748, espn: 'mia' },
  MIL: { nbaId: 1610612749, espn: 'mil' },
  MIN: { nbaId: 1610612750, espn: 'min' },
  BKN: { nbaId: 1610612751, espn: 'bkn' },
  NYK: { nbaId: 1610612752, espn: 'ny' },
  ORL: { nbaId: 1610612753, espn: 'orl' },
  IND: { nbaId: 1610612754, espn: 'ind' },
  PHI: { nbaId: 1610612755, espn: 'phi' },
  PHX: { nbaId: 1610612756, espn: 'phx' },
  POR: { nbaId: 1610612757, espn: 'por' },
  SAC: { nbaId: 1610612758, espn: 'sac' },
  SAS: { nbaId: 1610612759, espn: 'sa' },
  OKC: { nbaId: 1610612760, espn: 'okc' },
  TOR: { nbaId: 1610612761, espn: 'tor' },
  UTA: { nbaId: 1610612762, espn: 'utah' },
  MEM: { nbaId: 1610612763, espn: 'mem' },
  WAS: { nbaId: 1610612764, espn: 'wsh' },
  DET: { nbaId: 1610612765, espn: 'det' },
  CHA: { nbaId: 1610612766, espn: 'cha' },
};

/** Returns primary (official NBA SVG) and fallback (ESPN PNG) logo URLs for a 3-letter NBA abbrev */
export function getTeamLogoUrls(abbrev: string): string[] {
  const entry = NBA_TEAM_LOGO_MAP[abbrev.toUpperCase()];
  if (!entry) return [];
  return [
    `https://cdn.nba.com/logos/nba/${entry.nbaId}/primary/L/logo.svg`,
    `https://a.espncdn.com/i/teamlogos/nba/500/${entry.espn}.png`,
  ];
}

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
 * Renders the authentic NBA Team Logo (official NBA SVG -> ESPN PNG fallback -> clean circular monogram offline).
 */
export function TeamCrest({
  abbrev,
  primaryColor,
  secondaryColor = '#ffffff',
  size = 'md',
  className = '',
}: TeamCrestProps) {
  const urls = getTeamLogoUrls(abbrev);
  const [srcIdx, setSrcIdx] = useState(0);

  useEffect(() => {
    setSrcIdx(0);
  }, [abbrev]);

  const px = SIZE_PX[size];
  const currentUrl = urls[srcIdx];

  if (currentUrl) {
    return (
      <img
        src={currentUrl}
        alt={abbrev}
        width={px}
        height={px}
        loading="lazy"
        decoding="async"
        className={`team-crest ${className}`}
        style={{
          width: px,
          height: px,
          objectFit: 'contain',
          flexShrink: 0,
          display: 'inline-block',
        }}
        onError={() => setSrcIdx((i) => i + 1)}
      />
    );
  }

  // Clean circular offline fallback
  const textFill = isLightHex(primaryColor) ? '#0b0e13' : '#ffffff';
  const ring =
    secondaryColor && secondaryColor.toLowerCase() !== primaryColor.toLowerCase()
      ? secondaryColor
      : 'rgba(255,255,255,0.45)';

  return (
    <span
      className={`team-crest ${className}`}
      aria-label={abbrev}
      style={{
        width: px,
        height: px,
        borderRadius: '999px',
        background: primaryColor,
        border: `2px solid ${ring}`,
        color: textFill,
        fontFamily: 'var(--font-display)',
        fontWeight: 800,
        fontSize: Math.round(px * 0.36),
        letterSpacing: '0.03em',
        display: 'inline-grid',
        placeItems: 'center',
        flexShrink: 0,
      }}
    >
      {abbrev}
    </span>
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
