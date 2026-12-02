import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BUILTIN_CUSTOM_PLAYS,
  CoachMatchEngine,
  type BroadcastMode,
  type CoachMatchConfig,
  type CoachMatchSnapshot,
  type CoachTactics,
  type CustomPlay,
  type NbaDatabase,
  type Player,
  type TimeoutTalkType,
} from '@nba-rpg/sim-core';
import { RotateCw } from 'lucide-react';
import rawNbaData from './data/nba-data.json';
import { BoxScoreModal } from './components/BoxScoreModal';
import { CoachDeskPanel } from './components/CoachDeskPanel';
import { CoachLobbyScreen } from './components/CoachLobbyScreen';
import { CourtCanvas, type CourtCanvasHandle } from './components/CourtCanvas';
import { PlaybookEditorModal } from './components/PlaybookEditorModal';
import { PlayByPlayFeed } from './components/PlayByPlayFeed';
import { PlayerScoutModal } from './components/PlayerScoutModal';
import { ScoreboardBar } from './components/ScoreboardBar';
import { TimeoutModal } from './components/TimeoutModal';

const nbaDb = rawNbaData as unknown as NbaDatabase;
const PLAYBOOK_STORAGE_KEY = 'nba-rpg-custom-plays-v1';

function loadSavedPlays(): CustomPlay[] {
  try {
    const raw = localStorage.getItem(PLAYBOOK_STORAGE_KEY);
    if (!raw) return [...BUILTIN_CUSTOM_PLAYS];
    const custom = JSON.parse(raw) as CustomPlay[];
    return [...BUILTIN_CUSTOM_PLAYS, ...custom.filter((p) => !p.isBuiltIn)];
  } catch {
    return [...BUILTIN_CUSTOM_PLAYS];
  }
}

export default function App() {
  const engineRef = useRef<CoachMatchEngine | null>(null);
  const courtRef = useRef<CourtCanvasHandle | null>(null);

  const [snapshot, setSnapshot] = useState<CoachMatchSnapshot | null>(null);
  const [playbook, setPlaybook] = useState<CustomPlay[]>(loadSavedPlays);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [paused, setPaused] = useState(false);
  const [showTrails, setShowTrails] = useState(true);
  const [boxOpen, setBoxOpen] = useState(false);
  const [playbookOpen, setPlaybookOpen] = useState(false);
  const [scoutTarget, setScoutTarget] = useState<{ player: Player; teamName: string } | null>(null);

  const speedRef = useRef<1 | 2 | 4>(1);
  const pausedRef = useRef(false);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    pausedRef.current = paused || playbookOpen || boxOpen || scoutTarget !== null;
  }, [paused, playbookOpen, boxOpen, scoutTarget]);

  const handleSavePlay = (play: CustomPlay) => {
    setPlaybook((prev) => {
      const customOnly = prev.filter((p) => !p.isBuiltIn && p.id !== play.id);
      const nextCustom = [play, ...customOnly];
      try {
        localStorage.setItem(PLAYBOOK_STORAGE_KEY, JSON.stringify(nextCustom));
      } catch {
        // ignore quota error
      }
      return [...BUILTIN_CUSTOM_PLAYS, ...nextCustom];
    });
  };

  const handleDeletePlay = (playId: string) => {
    setPlaybook((prev) => {
      const nextCustom = prev.filter((p) => !p.isBuiltIn && p.id !== playId);
      try {
        localStorage.setItem(PLAYBOOK_STORAGE_KEY, JSON.stringify(nextCustom));
      } catch {
        // ignore
      }
      return [...BUILTIN_CUSTOM_PLAYS, ...nextCustom];
    });
  };

  const handleStartMatch = useCallback((config: CoachMatchConfig) => {
    const engine = new CoachMatchEngine(config);
    engineRef.current = engine;
    setSpeed(1);
    setPaused(false);
    setBoxOpen(false);
    setPlaybookOpen(false);
    setSnapshot(engine.getSnapshot());
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    const engine = engineRef.current;
    if (!engine) return;

    courtRef.current?.renderFrame(engine.getCourtFrame());

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!pausedRef.current && document.visibilityState === 'visible') {
        const cur = engineRef.current;
        if (cur) {
          const dirty = cur.stepFrame(dt, speedRef.current);
          courtRef.current?.renderFrame(cur.getCourtFrame());
          if (dirty) {
            const nextSnap = cur.getSnapshot();
            setSnapshot(nextSnap);
            if (nextSnap.status === 'finished') setBoxOpen(true);
          }
        }
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [snapshot !== null]);

  const handleCycleSpeed = () => setSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1));

  const handleCycleBroadcastMode = () => {
    const engine = engineRef.current;
    if (!engine || !snapshot) return;
    const next: BroadcastMode =
      snapshot.broadcastMode === 'full' ? 'extended' : snapshot.broadcastMode === 'extended' ? 'key' : 'full';
    engine.setBroadcastMode(next);
    setSnapshot(engine.getSnapshot());
  };

  const handleTacticsChange = (next: Partial<CoachTactics>) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setTactics(next);
    setSnapshot(engine.getSnapshot());
  };

  const handleSubstitute = (outId: string, inId: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.substitutePlayer(outId, inId);
    setSnapshot(engine.getSnapshot());
    courtRef.current?.renderFrame(engine.getCourtFrame());
  };

  const handleCallTimeout = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.callTimeout()) setSnapshot(engine.getSnapshot());
  };

  const handleResumeFromBreak = (talk: TimeoutTalkType, atoPlay: CustomPlay | null) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.resumeFromBreak(talk, atoPlay);
    setSnapshot(engine.getSnapshot());
  };

  const handleCallCustomPlay = (play: CustomPlay) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.callCustomPlay(play);
    setSnapshot(engine.getSnapshot());
  };

  const handleInspectById = (playerId: string) => {
    const p = nbaDb.players.find((x) => x.id === playerId) ?? engineRef.current?.getPlayerById(playerId);
    if (!p) return;
    const t = nbaDb.teams.find((x) => x.id === p.teamId);
    setScoutTarget({ player: p, teamName: t?.fullName ?? p.teamId });
  };

  const handleSimToEnd = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSnapshot(engine.simToEnd());
    setBoxOpen(true);
  };

  const handleNewMatch = () => {
    engineRef.current = null;
    setSnapshot(null);
    setBoxOpen(false);
  };

  return (
    <div className="fm-app-shell">
      {!snapshot ? (
        <CoachLobbyScreen
          db={nbaDb}
          playbook={playbook}
          onStartMatch={handleStartMatch}
          onOpenPlaybook={() => setPlaybookOpen(true)}
          onInspectPlayer={(player, teamName) => setScoutTarget({ player, teamName })}
        />
      ) : (
        <div className="fm-match-shell">
          {/* Gentle non-blocking portrait hint chip (only visible when phone is vertical!) */}
          <div className="rotate-hint-bar">
            <RotateCw size={12} />
            <span>Tam FM Bölünmüş Ekranı için telefonu yan çevirebilirsin</span>
          </div>

          <div className="fm-split-layout">
            {/* LEFT COLUMN (~62%): Scoreboard + Full 94x50 2D Court w/ Telestrator Trails + Compact Ticker */}
            <div className="fm-left-pane">
              <ScoreboardBar
                snapshot={snapshot}
                speed={speed}
                paused={paused}
                showTrails={showTrails}
                onCycleSpeed={handleCycleSpeed}
                onCycleBroadcastMode={handleCycleBroadcastMode}
                onToggleTrails={() => setShowTrails((t) => !t)}
                onTogglePause={() => setPaused((p) => !p)}
                onOpenBoxScore={() => setBoxOpen(true)}
              />

              <CourtCanvas
                ref={courtRef}
                homeTeam={snapshot.homeTeam}
                awayTeam={snapshot.awayTeam}
                showTrails={showTrails}
              />

              <PlayByPlayFeed feed={snapshot.feed} />
            </div>

            {/* RIGHT COLUMN (~38%): Real FM Coach Desk (5'Lİ | TAKTİK | ANALİZ + MOLA + SET ÇİZ) */}
            <CoachDeskPanel
              snapshot={snapshot}
              playbook={playbook}
              onChangeTactics={handleTacticsChange}
              onSubstitute={handleSubstitute}
              onCallTimeout={handleCallTimeout}
              onOpenPlaybook={() => setPlaybookOpen(true)}
              onCallPlay={handleCallCustomPlay}
              onInspectPlayer={handleInspectById}
            />
          </div>

          {(snapshot.status === 'timeout' || snapshot.status === 'halftime') && !playbookOpen && (
            <TimeoutModal
              snapshot={snapshot}
              playbook={playbook}
              onResume={handleResumeFromBreak}
              onOpenPlaybook={() => setPlaybookOpen(true)}
            />
          )}

          {(boxOpen || snapshot.status === 'finished') && (
            <BoxScoreModal
              snapshot={snapshot}
              onClose={() => setBoxOpen(false)}
              onSimToEnd={handleSimToEnd}
              onNewMatch={handleNewMatch}
              onInspectPlayer={handleInspectById}
            />
          )}
        </div>
      )}

      {playbookOpen && (
        <PlaybookEditorModal
          existingPlays={playbook}
          oppDefenseScheme={snapshot?.oppDefenseScheme}
          onSavePlay={handleSavePlay}
          onDeletePlay={handleDeletePlay}
          onCallNow={snapshot ? handleCallCustomPlay : undefined}
          onClose={() => setPlaybookOpen(false)}
        />
      )}

      {scoutTarget && (
        <PlayerScoutModal
          player={scoutTarget.player}
          teamName={scoutTarget.teamName}
          onClose={() => setScoutTarget(null)}
        />
      )}
    </div>
  );
}
