import { useEffect, useState } from 'react';

interface PlayerAvatarProps {
  playerId: string;
  name: string;
  jersey?: number;
  ovr?: number;
  teamColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_PX: Record<NonNullable<PlayerAvatarProps['size']>, number> = {
  xs: 26,
  sm: 34,
  md: 44,
  lg: 60,
  xl: 82,
};

/** Extracts official ESPN athlete ID from player.id (e.g. "atl-4701230" -> "4701230") */
export function extractEspnPlayerId(playerId: string): string | null {
  const m = /^[a-z]+-(\d+)$/i.exec(playerId);
  return m ? m[1] : null;
}

/** Returns ESPN high-res NBA headshot URL (transparent PNG) for real NBA players */
export function getPlayerHeadshotUrl(playerId: string): string | null {
  const espnId = extractEspnPlayerId(playerId);
  if (!espnId) return null;
  return `https://a.espncdn.com/i/headshots/nba/players/full/${espnId}.png`;
}

function tierBorderColor(ovr?: number): string {
  if (!ovr) return 'rgba(148, 163, 184, 0.35)';
  if (ovr >= 90) return '#facc15';
  if (ovr >= 85) return '#f97316';
  if (ovr >= 80) return '#38bdf8';
  if (ovr >= 75) return '#22c55e';
  return 'rgba(148, 163, 184, 0.38)';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

/**
 * Renders the authentic NBA Player Headshot (531/531 real NBA players via ESPN CDN)
 * with graceful fallback to a clean jersey/initials avatar for drafted rookies or offline mode.
 */
export function PlayerAvatar({
  playerId,
  name,
  jersey,
  ovr,
  teamColor,
  size = 'sm',
  className = '',
}: PlayerAvatarProps) {
  const url = getPlayerHeadshotUrl(playerId);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [playerId]);

  const px = SIZE_PX[size];
  const borderColor = tierBorderColor(ovr);
  const bgStyle = teamColor
    ? `radial-gradient(circle at 50% 30%, color-mix(in srgb, ${teamColor} 42%, #1a2232) 0%, #0e131e 100%)`
    : 'radial-gradient(circle at 50% 30%, #243046 0%, #0e131e 100%)';

  if (url && !failed) {
    return (
      <span
        className={`player-avatar size-${size} ${className}`}
        style={{
          width: px,
          height: px,
          borderColor,
          background: bgStyle,
        }}
        title={name}
      >
        <img
          src={url}
          alt={name}
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`player-avatar player-avatar-fallback size-${size} ${className}`}
      style={{
        width: px,
        height: px,
        borderColor,
        background: bgStyle,
        fontSize: Math.max(9, Math.round(px * 0.34)),
      }}
      title={name}
      aria-label={name}
    >
      {jersey !== undefined ? `#${jersey}` : getInitials(name)}
    </span>
  );
}
