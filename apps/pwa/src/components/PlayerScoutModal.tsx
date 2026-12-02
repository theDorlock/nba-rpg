import type { BadgeId, Player, PlayerStats } from '@nba-rpg/sim-core';

interface PlayerScoutModalProps {
  player: Player;
  teamName: string;
  onClose: () => void;
}

const BADGE_LABELS: Record<BadgeId, string> = {
  catchAndShoot: 'Catch & Shoot',
  deadeye: 'Keskin Nişancı',
  posterizer: 'Poster Smaçör',
  floorGeneral: 'Saha Generali',
  perimeterLockdown: 'Dış Savunma Kilidi',
  rimProtector: 'Çember Koruyucu',
  postBulldozer: 'Post Dozeri',
  clutchGene: 'Clutch Geni',
  ironMan: 'Demir Adam',
};

const STAT_GROUPS: Array<{ title: string; items: Array<[keyof PlayerStats, string]> }> = [
  {
    title: 'Şut & Bitiricilik',
    items: [
      ['layup', 'Turnike'],
      ['dunk', 'Smaç'],
      ['floater', 'Floater / Boyalı'],
      ['midRange', 'Orta Mesafe'],
      ['postControl', 'Post Oyunu'],
      ['cornerThree', 'Köşe Üçlüğü'],
      ['topThree', 'Tepe Üçlüğü'],
    ],
  },
  {
    title: 'Oyun Kurma & IQ',
    items: [
      ['ballHandle', 'Top Hakimiyeti'],
      ['passAccuracy', 'Pas İsabeti'],
      ['passVision', 'Pas Vizyonu'],
      ['offensiveIQ', 'Hücum IQ'],
      ['drawFoul', 'Faul Alma'],
    ],
  },
  {
    title: 'Savunma & Ribaund',
    items: [
      ['perimeterDefense', 'Dış Savunma'],
      ['interiorDefense', 'İç Savunma'],
      ['steal', 'Top Çalma'],
      ['block', 'Blok'],
      ['defensiveIQ', 'Savunma IQ'],
      ['rebounding', 'Ribaund'],
    ],
  },
  {
    title: 'Fiziksel & Dayanıklılık',
    items: [
      ['speed', 'Hız'],
      ['agility', 'Çeviklik'],
      ['vertical', 'Zıplama'],
      ['strength', 'Güç'],
      ['stamina', 'Kondisyon'],
      ['durability', 'Dayanıklılık'],
    ],
  },
];

function statColor(v: number): string {
  if (v >= 85) return 'var(--accent-green)';
  if (v >= 72) return 'var(--accent-gold)';
  if (v >= 58) return 'var(--text-primary)';
  return 'var(--text-muted)';
}

/** Full FM 24-Attribute Player Scouting Sheet */
export function PlayerScoutModal({ player, teamName, onClose }: PlayerScoutModalProps) {
  const cm = Math.round(player.heightIn * 2.54);
  const kg = Math.round(player.weightLbs * 0.4536);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={player.name}>
      <div className="modal-card modal-wide">
        <div className="section-head">
          <div>
            <h2 className="section-title" style={{ fontSize: 21 }}>
              #{player.jersey} {player.name}
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {teamName} • {player.pos} • {player.age} yaş • {cm} cm / {kg} kg • ${player.salaryM}M
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="ovr-badge">{player.ovr} OVR</span>
            <button type="button" className="modal-close-btn" onClick={onClose}>
              Kapat
            </button>
          </div>
        </div>

        {player.badges.length > 0 && (
          <div className="badge-strip">
            {player.badges.map((b) => (
              <span key={b} className="badge-chip">
                {BADGE_LABELS[b]}
              </span>
            ))}
          </div>
        )}

        <div className="scout-grid">
          {STAT_GROUPS.map((g) => (
            <div key={g.title} className="scout-group">
              <div className="scout-group-title">{g.title}</div>
              {g.items.map(([key, label]) => (
                <div key={key} className="scout-row">
                  <span>{label}</span>
                  <strong style={{ color: statColor(player.stats[key]) }}>{player.stats[key]}</strong>
                </div>
              ))}
              {g.title === 'Şut & Bitiricilik' && (
                <div className="scout-row">
                  <span>Serbest Atış</span>
                  <strong style={{ color: statColor(player.freeThrow) }}>{player.freeThrow}</strong>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
