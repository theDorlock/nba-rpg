import type { BroadcastMode, CoachMatchSnapshot } from '@nba-rpg/sim-core';
import { BarChart3, Pause, PenTool, Play, Video } from 'lucide-react';
import type { CourtCameraMode } from './CourtCanvas';
import { TeamCrest } from './TeamCrest';

interface ScoreboardBarProps {
  snapshot: CoachMatchSnapshot;
  speed: 1 | 2 | 4;
  paused: boolean;
  showTrails: boolean;
  cameraMode: CourtCameraMode;
  onCycleSpeed: () => void;
  onCycleBroadcastMode: () => void;
  onToggleTrails: () => void;
  onToggleCameraMode: () => void;
  onTogglePause: () => void;
  onOpenBoxScore: () => void;
}

const MODE_LABELS: Record<BroadcastMode, string> = {
  full: 'Tam',
  extended: 'Geniş',
  key: 'Kilit',
};

export function ScoreboardBar({
  snapshot,
  speed,
  paused,
  showTrails,
  cameraMode,
  onCycleSpeed,
  onCycleBroadcastMode,
  onToggleTrails,
  onToggleCameraMode,
  onTogglePause,
  onOpenBoxScore,
}: ScoreboardBarProps) {
  const qLabel = snapshot.quarter <= 4 ? `Q${snapshot.quarter}` : `OT${snapshot.quarter - 4}`;
  const bonusLimit = snapshot.quarter > 4 ? 4 : 5;
  const homeInBonus = (snapshot.awayQuarterFouls ?? 0) >= bonusLimit;
  const awayInBonus = (snapshot.homeQuarterFouls ?? 0) >= bonusLimit;

  return (
    <header className="scoreboard">
      <div className="sb-teams">
        <div className={`sb-team ${snapshot.offenseSide === 'home' ? 'has-ball' : ''}`}>
          <TeamCrest
            abbrev={snapshot.homeTeam.abbrev}
            primaryColor={snapshot.homeTeam.primaryColor}
            secondaryColor={snapshot.homeTeam.secondaryColor}
            size="xs"
          />
          <span className={`sb-abbrev ${snapshot.userSide === 'home' ? 'user-team' : ''}`}>
            {snapshot.homeTeam.abbrev}
          </span>
          {snapshot.offenseSide === 'home' && snapshot.status === 'live' && (
            <span className="sb-poss-dot" title="Hücumda" aria-label="Hücumda" />
          )}
          {homeInBonus && <span className="sb-bonus-tag">BONUS</span>}
          <span className="sb-score">{snapshot.homeScore}</span>
        </div>

        <span className="sb-sep">-</span>

        <div className={`sb-team ${snapshot.offenseSide === 'away' ? 'has-ball' : ''}`}>
          <span className="sb-score">{snapshot.awayScore}</span>
          {awayInBonus && <span className="sb-bonus-tag">BONUS</span>}
          {snapshot.offenseSide === 'away' && snapshot.status === 'live' && (
            <span className="sb-poss-dot" title="Hücumda" aria-label="Hücumda" />
          )}
          <span className={`sb-abbrev ${snapshot.userSide === 'away' ? 'user-team' : ''}`}>
            {snapshot.awayTeam.abbrev}
          </span>
          <TeamCrest
            abbrev={snapshot.awayTeam.abbrev}
            primaryColor={snapshot.awayTeam.primaryColor}
            secondaryColor={snapshot.awayTeam.secondaryColor}
            size="xs"
          />
        </div>
      </div>

      <div className="sb-clock-box">
        <span className="sb-quarter">
          {snapshot.status === 'finished'
            ? 'SON'
            : `${qLabel} • :${snapshot.shotClockSec < 10 ? '0' : ''}${snapshot.shotClockSec}`}
        </span>
        <span className="sb-time">{snapshot.clockStr}</span>
      </div>

      <div className="sb-actions">
        <button
          type="button"
          className={`icon-btn ${cameraMode === 'tv25d' ? 'active' : ''}`}
          onClick={onToggleCameraMode}
          title={cameraMode === 'tv25d' ? 'Kamera: 2.5D TV Yayını (2D Taktik için tıkla)' : 'Kamera: 2D Taktik (2.5D TV için tıkla)'}
          style={{ gap: 3, padding: '0 6px', width: 'auto', fontSize: 10.5 }}
        >
          <Video size={12} />
          <span>{cameraMode === 'tv25d' ? '2.5D' : '2D'}</span>
        </button>
        <button
          type="button"
          className={`icon-btn ${showTrails ? 'active-gold' : ''}`}
          onClick={onToggleTrails}
          title="Set Çizgilerini (〰/──➤) Aç/Kapa"
        >
          <PenTool size={12} />
        </button>
        <button
          type="button"
          className={`icon-btn ${snapshot.broadcastMode !== 'full' ? 'active-sky' : ''}`}
          onClick={onCycleBroadcastMode}
          title="Yayın Modu: Tam Maç / Geniş Özet / Kilit Anlar"
        >
          {MODE_LABELS[snapshot.broadcastMode]}
        </button>
        <button
          type="button"
          className={`icon-btn ${speed > 1 ? 'active' : ''}`}
          onClick={onCycleSpeed}
          title="Maç Hızı"
        >
          {speed}x
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onTogglePause}
          disabled={snapshot.status !== 'live'}
          title={paused ? 'Devam Et' : 'Duraklat'}
        >
          {paused ? <Play size={13} /> : <Pause size={13} />}
        </button>
        <button type="button" className="icon-btn" onClick={onOpenBoxScore} title="Tam İstatistik Tablosu">
          <BarChart3 size={14} />
        </button>
      </div>
    </header>
  );
}
