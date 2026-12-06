import type { BadgeId, Player, PlayerStats } from '@nba-rpg/sim-core';
import { ovrTierClass } from './TeamCrest';

interface PlayerScoutModalProps {
  player: Player;
  teamName: string;
  onClose: () => void;
}

const BADGE_LABELS: Record<BadgeId, string> = {
  catchAndShoot: '🎯 Catch & Shoot',
  deadeye: '🔥 Keskin Nişancı',
  posterizer: '⚡ Poster Smaçör',
  floorGeneral: '🧠 Saha Generali',
  perimeterLockdown: '🔒 Dış Savunma Kilidi',
  rimProtector: '🛡️ Çember Koruyucu',
  postBulldozer: '💪 Post Dozeri',
  clutchGene: '❄️ Clutch Geni',
  ironMan: '🦾 Demir Adam',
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
  if (v >= 85) return '#22c55e';
  if (v >= 72) return '#facc15';
  if (v >= 58) return '#38bdf8';
  return '#68778f';
}

function PlayerJerseySvg({ jersey, ovr }: { jersey: number; ovr: number }) {
  const accent = ovr >= 90 ? '#facc15' : ovr >= 85 ? '#f97316' : ovr >= 80 ? '#38bdf8' : '#22c55e';
  return (
    <svg width="68" height="74" viewBox="0 0 68 74" className="scout-jersey-svg" aria-hidden="true">
      <defs>
        <linearGradient id="jerseyBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
      </defs>
      {/* Jersey silhouette */}
      <path
        d="M19 6 L26 6 Q34 16 42 6 L49 6 L57 17 C52 21 51 28 54 34 L54 67 C54 69 52 70 50 70 L18 70 C16 70 14 69 14 67 L14 34 C17 28 16 21 11 17 Z"
        fill="url(#jerseyBody)"
        stroke={accent}
        strokeWidth="2"
      />
      {/* Neck & side trim */}
      <path d="M24 6 Q34 18 44 6" fill="none" stroke={accent} strokeWidth="2.4" />
      <line x1="17" y1="35" x2="17" y2="68" stroke={accent} strokeWidth="2" opacity="0.55" />
      <line x1="51" y1="35" x2="51" y2="68" stroke={accent} strokeWidth="2" opacity="0.55" />
      {/* Jersey Number */}
      <text
        x="34"
        y="46"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#f8fafc"
        fontFamily="'Barlow Condensed', sans-serif"
        fontWeight="800"
        fontSize={jersey >= 10 ? '26' : '28'}
      >
        {jersey}
      </text>
    </svg>
  );
}

function PlayerRadarSvg({ player }: { player: Player }) {
  const s = player.stats;
  const axes = [
    { label: 'ŞUT', val: Math.round((s.cornerThree + s.topThree + s.midRange + player.freeThrow) / 4) },
    { label: 'BİTİRİŞ', val: Math.round((s.layup + s.dunk + s.floater + s.postControl) / 4) },
    { label: 'OYUN', val: Math.round((s.ballHandle + s.passAccuracy + s.passVision + s.offensiveIQ) / 4) },
    { label: 'SAVUNMA', val: Math.round((s.perimeterDefense + s.interiorDefense + s.steal + s.block + s.defensiveIQ) / 5) },
    { label: 'RİBAUND', val: s.rebounding },
    { label: 'ATLETİZM', val: Math.round((s.speed + s.agility + s.vertical + s.strength) / 4) },
  ];

  const cx = 86;
  const cy = 76;
  const rMax = 50;
  const pointFor = (idx: number, ratio: number) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / axes.length;
    return [cx + Math.cos(ang) * rMax * ratio, cy + Math.sin(ang) * rMax * ratio] as const;
  };

  const polyPoints = axes
    .map((a, idx) => {
      const [x, y] = pointFor(idx, Math.max(0.18, Math.min(1, a.val / 100)));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width="172" height="152" viewBox="0 0 172 152" className="scout-radar-svg" aria-label="Oyuncu Yetenek Radarı">
      {/* Concentric hex rings */}
      {[0.33, 0.66, 1.0].map((ring) => (
        <polygon
          key={ring}
          points={axes.map((_, i) => pointFor(i, ring).map((n) => n.toFixed(1)).join(',')).join(' ')}
          fill="none"
          stroke="rgba(148, 163, 184, 0.2)"
          strokeWidth="1"
        />
      ))}
      {/* Spoke lines */}
      {axes.map((a, i) => {
        const [x, y] = pointFor(i, 1);
        const [lx, ly] = pointFor(i, 1.28);
        return (
          <g key={a.label}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(148, 163, 184, 0.16)" strokeWidth="1" />
            <text
              x={lx}
              y={ly}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#9aa7bc"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="'Inter', sans-serif"
            >
              {a.label}
            </text>
          </g>
        );
      })}
      {/* Player skill polygon */}
      <polygon
        points={polyPoints}
        fill="rgba(249, 115, 22, 0.24)"
        stroke="#f97316"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Vertex highlight dots */}
      {axes.map((a, i) => {
        const [x, y] = pointFor(i, Math.max(0.18, Math.min(1, a.val / 100)));
        return <circle key={a.label} cx={x} cy={y} r="2.8" fill={statColor(a.val)} stroke="#0b0e13" strokeWidth="1" />;
      })}
    </svg>
  );
}

/** Full NBA 2K × FM 24-Attribute Player Scouting Sheet with Jersey & 6-Axis Radar */
export function PlayerScoutModal({ player, teamName, onClose }: PlayerScoutModalProps) {
  const cm = Math.round(player.heightIn * 2.54);
  const kg = Math.round(player.weightLbs * 0.4536);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={player.name}>
      <div className="modal-card modal-wide scout-pro-modal">
        <div className="scout-pro-header">
          <div className="scout-pro-id">
            <PlayerJerseySvg jersey={player.jersey} ovr={player.ovr} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="fm-pos-tag starter">{player.pos}</span>
                <span className={ovrTierClass(player.ovr)}>{player.ovr} OVR</span>
                {'potential' in player && typeof (player as { potential?: number }).potential === 'number' && (
                  <span className="season-tag">POT {(player as { potential?: number }).potential}</span>
                )}
              </div>
              <h2 className="section-title" style={{ fontSize: 25, lineHeight: 1.05 }}>
                {player.name}
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {teamName} • {player.age} yaş • {cm} cm / {kg} kg •{' '}
                <strong className="mono" style={{ color: 'var(--text-primary)' }}>${player.salaryM}M</strong> ({player.contractExp})
              </div>
            </div>
          </div>

          <div className="scout-pro-right">
            <PlayerRadarSvg player={player} />
            <button type="button" className="modal-close-btn" style={{ alignSelf: 'flex-start' }} onClick={onClose}>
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
              {g.items.map(([key, label]) => {
                const v = player.stats[key];
                const col = statColor(v);
                return (
                  <div key={key} className="scout-bar-row">
                    <span className="scout-bar-label">{label}</span>
                    <div className="scout-bar-track">
                      <div className="scout-bar-fill" style={{ width: `${v}%`, background: col }} />
                    </div>
                    <strong className="mono scout-bar-num" style={{ color: col }}>{v}</strong>
                  </div>
                );
              })}
              {g.title === 'Şut & Bitiricilik' && (
                <div className="scout-bar-row">
                  <span className="scout-bar-label">Serbest Atış</span>
                  <div className="scout-bar-track">
                    <div className="scout-bar-fill" style={{ width: `${player.freeThrow}%`, background: statColor(player.freeThrow) }} />
                  </div>
                  <strong className="mono scout-bar-num" style={{ color: statColor(player.freeThrow) }}>
                    {player.freeThrow}
                  </strong>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
