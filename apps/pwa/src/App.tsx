import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  advanceFreeAgencyDay,
  advanceOneDay,
  buildDefaultMinutesMap,
  BUILTIN_CUSTOM_PLAYS,
  CoachMatchEngine,
  commitGameResult,
  createNewFranchise,
  enterFreeAgency,
  executeTradeOnState,
  getTeamChemistry,
  acceptNewGmJob,
  isTeamOnBackToBack,
  makeDraftSelection,
  offerFreeAgentContract,
  prepareOffseasonDraft,
  resolveInboxDecision,
  scoutDraftProspect,
  simDays,
  simDraftToUserOrEnd,
  simSingleScheduledGame,
  simToMilestone,
  simToNextUserGame,
  snapshotToCompactBox,
  startNextSeason,
  waivePlayerFromRoster,
  type BroadcastMode,
  type CoachMatchConfig,
  type CoachMatchSnapshot,
  type CoachTactics,
  type CustomPlay,
  type FranchiseState,
  type FranchiseSummaryMeta,
  type InboxAction,
  type NbaDatabase,
  type Player,
  type ScheduledGame,
  type TimeoutTalkType,
  type TradePackage,
  type TrainingFocus,
} from '@nba-rpg/sim-core';
import { RotateCw } from 'lucide-react';
import rawNbaData from './data/nba-data.json';
import { BoxScoreModal } from './components/BoxScoreModal';
import { CoachDeskPanel } from './components/CoachDeskPanel';
import { CoachLobbyScreen } from './components/CoachLobbyScreen';
import {
  CourtCanvas,
  type BroadcastHighlight,
  type CourtCameraMode,
  type CourtCanvasHandle,
} from './components/CourtCanvas';
import { FranchiseHub } from './components/franchise/FranchiseHub';
import { FranchiseStartScreen } from './components/franchise/FranchiseStartScreen';
import { PlaybookEditorModal } from './components/PlaybookEditorModal';
import { PlayByPlayFeed } from './components/PlayByPlayFeed';
import { PlayerScoutModal } from './components/PlayerScoutModal';
import { ScoreboardBar } from './components/ScoreboardBar';
import { TimeoutModal } from './components/TimeoutModal';
import {
  deleteFranchise,
  listSavedFranchises,
  loadFranchiseById,
  saveFranchise,
} from './storage/franchiseDb';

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

  // Navigation & Franchise Career State (Phase 2 — IndexedDB / Dexie)
  const [screenMode, setScreenMode] = useState<'start' | 'franchise' | 'exhibition'>('start');
  const [savedCareers, setSavedCareers] = useState<FranchiseSummaryMeta[]>([]);
  const [franchise, setFranchise] = useState<FranchiseState | null>(null);
  const [activeFranchiseGameId, setActiveFranchiseGameId] = useState<string | null>(null);

  // Live 2D Match State (Phase 1 Coach Match Engine)
  const [snapshot, setSnapshot] = useState<CoachMatchSnapshot | null>(null);
  const [playbook, setPlaybook] = useState<CustomPlay[]>(loadSavedPlays);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [paused, setPaused] = useState(false);
  const [showTrails, setShowTrails] = useState(true);
  const [cameraMode, setCameraMode] = useState<CourtCameraMode>('tv25d');
  const [activeHighlight, setActiveHighlight] = useState<BroadcastHighlight | null>(null);
  const lastHighlightFeedIdRef = useRef<string | null>(null);
  const [boxOpen, setBoxOpen] = useState(false);
  const [playbookOpen, setPlaybookOpen] = useState(false);
  const [scoutTarget, setScoutTarget] = useState<{ player: Player; teamName: string } | null>(null);

  const speedRef = useRef<1 | 2 | 4>(1);
  const pausedRef = useRef(false);

  const playerHeights = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of nbaDb.players) map[p.id] = p.heightIn;
    if (franchise) {
      for (const p of franchise.players) map[p.id] = p.heightIn;
    }
    return map;
  }, [franchise]);

  // Trigger TNT/ESPN Broadcast Highlight Pop-Up on big live plays (3PT, And-1, Block, Steal, Clutch Paint)
  useEffect(() => {
    if (!snapshot || snapshot.feed.length === 0) return;
    const latest = snapshot.feed[0];
    if (!latest || latest.id === lastHighlightFeedIdRef.current) return;

    const txt = latest.text;
    let tag: string | null = null;
    let accentColor = '#facc15';
    let heavyImpact = false;

    if (txt.includes('FAUL VE SAYI')) {
      tag = '💥 AND-1 • FAUL VE SAYI!';
      accentColor = '#f97316';
      heavyImpact = true;
    } else if (txt.includes('üçlüğü soktu')) {
      tag = '🔥 +3 ÜÇLÜK!';
      accentColor = '#facc15';
    } else if (txt.toLowerCase().includes('blok')) {
      tag = '🖐️ DEV BLOK!';
      accentColor = '#ef4444';
      heavyImpact = true;
    } else if (txt.includes('pası kesti') || txt.toLowerCase().includes('top çal')) {
      tag = '🔒 TOP ÇALMA!';
      accentColor = '#38bdf8';
    } else if (txt.includes('boyalı alandan bitirdi') && (snapshot.quarter >= 4 || latest.isUserInvolved)) {
      tag = '⚡ BOYALIDA BİTİRİŞ!';
      accentColor = '#fb923c';
      heavyImpact = true;
    }

    if (!tag) return;
    lastHighlightFeedIdRef.current = latest.id;

    // Match the featured player from live box scores (longest shortName first to avoid partial collisions)
    const allBox = [...snapshot.homeBox, ...snapshot.awayBox].sort(
      (a, b) => b.shortName.length - a.shortName.length,
    );
    const matched = allBox.find((b) => txt.includes(b.shortName));
    if (!matched) return;

    const isHomePlayer = snapshot.homeBox.some((b) => b.playerId === matched.playerId);
    const team = isHomePlayer ? snapshot.homeTeam : snapshot.awayTeam;
    const statParts = [`${matched.pts} SAYI`];
    if (matched.tpm >= 2 && txt.includes('üçlüğü')) statParts.push(`${matched.tpm} ÜÇLÜK`);
    else if (matched.blk >= 1 && txt.toLowerCase().includes('blok')) statParts.push(`${matched.blk} BLOK`);
    else if (matched.stl >= 1 && (txt.includes('pası kesti') || txt.toLowerCase().includes('top çal'))) statParts.push(`${matched.stl} TÇ`);
    else if (matched.ast >= 3) statParts.push(`${matched.ast} AST`);
    else if (matched.reb >= 4) statParts.push(`${matched.reb} RİB`);

    setActiveHighlight({
      id: latest.id,
      tag,
      accentColor,
      playerId: matched.playerId,
      playerName: matched.name,
      jersey: matched.jersey,
      ovr: matched.ovr,
      teamAbbrev: team.abbrev,
      teamColor: team.primaryColor,
      statLine: statParts.join(' • '),
      heavyImpact,
    });

    const timer = window.setTimeout(() => {
      setActiveHighlight((cur) => (cur?.id === latest.id ? null : cur));
    }, 3100);
    return () => window.clearTimeout(timer);
  }, [snapshot]);

  const refreshSavedList = useCallback(async () => {
    const list = await listSavedFranchises();
    setSavedCareers(list);
  }, []);

  useEffect(() => {
    void refreshSavedList();
  }, [refreshSavedList]);

  /** Helper that updates FranchiseState and auto-persists to IndexedDB */
  const updateFranchise = useCallback((updater: (prev: FranchiseState) => FranchiseState) => {
    setFranchise((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void saveFranchise(next).then(() => refreshSavedList());
      return next;
    });
  }, [refreshSavedList]);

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

  // === FRANCHISE START SCREEN HANDLERS ===
  const handleStartNewCareer = async (teamId: string, careerName: string) => {
    const created = createNewFranchise(nbaDb, teamId, careerName);
    await saveFranchise(created);
    await refreshSavedList();
    setFranchise(created);
    setScreenMode('franchise');
  };

  const handleContinueSave = async (id: string) => {
    const loaded = await loadFranchiseById(id);
    if (!loaded) return;
    setFranchise(loaded);
    setScreenMode('franchise');
  };

  const handleDeleteSave = async (id: string) => {
    await deleteFranchise(id);
    await refreshSavedList();
  };

  const handleImportSave = async (imported: FranchiseState) => {
    const stamped = { ...imported, updatedAt: Date.now() };
    await saveFranchise(stamped);
    await refreshSavedList();
    setFranchise(stamped);
    setScreenMode('franchise');
  };

  // === LIVE 2D MATCH LAUNCHERS ===
  const handleStartMatch = useCallback((config: CoachMatchConfig) => {
    const engine = new CoachMatchEngine(config);
    engineRef.current = engine;
    setSpeed(1);
    setPaused(false);
    setBoxOpen(false);
    setPlaybookOpen(false);
    setSnapshot(engine.getSnapshot());
  }, []);

  const handlePlayLiveFranchiseGame = useCallback(
    (game: ScheduledGame) => {
      if (!franchise) return;
      const homeTeam = franchise.teams.find((t) => t.id === game.homeTeamId);
      const awayTeam = franchise.teams.find((t) => t.id === game.awayTeamId);
      if (!homeTeam || !awayTeam) return;

      const pickHealthyRoster = (teamId: string) => {
        const all = franchise.players.filter((p) => p.teamId === teamId).sort((a, b) => b.ovr - a.ovr);
        const healthy = all.filter((p) => !p.injury);
        return healthy.length >= 6 ? healthy : all;
      };

      const homeRoster = pickHealthyRoster(homeTeam.id);
      const awayRoster = pickHealthyRoster(awayTeam.id);
      const playerMoraleMap: Record<string, number> = {};
      for (const p of [...homeRoster, ...awayRoster]) playerMoraleMap[p.id] = p.morale;

      const userSide = game.homeTeamId === franchise.userTeamId ? 'home' : 'away';
      setActiveFranchiseGameId(game.id);
      handleStartMatch({
        seed: (franchise.seed + game.day * 7919) & 0x7fffffff,
        homeTeam,
        awayTeam,
        homeRoster,
        awayRoster,
        userSide,
        customPlaybook: playbook,
        initialTactics: franchise.userTactics,
        homeStarterIds: userSide === 'home' ? franchise.customStarterIds : undefined,
        awayStarterIds: userSide === 'away' ? franchise.customStarterIds : undefined,
        homeChemistry: getTeamChemistry(franchise, homeTeam.id).score,
        awayChemistry: getTeamChemistry(franchise, awayTeam.id).score,
        homeB2B: isTeamOnBackToBack(franchise, homeTeam.id, game.day),
        awayB2B: isTeamOnBackToBack(franchise, awayTeam.id, game.day),
        playerMoraleMap,
        userMinutesMap: franchise.customMinutesMap,
        loadManagementB2B: Boolean(franchise.loadManagementB2B),
      });
    },
    [franchise, playbook, handleStartMatch],
  );

  // === LIVE 2D RAF LOOP ===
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
    const p =
      franchise?.players.find((x) => x.id === playerId) ??
      franchise?.freeAgents.find((x) => x.id === playerId) ??
      nbaDb.players.find((x) => x.id === playerId) ??
      engineRef.current?.getPlayerById(playerId);
    if (!p) return;
    const t = (franchise?.teams ?? nbaDb.teams).find((x) => x.id === p.teamId);
    setScoutTarget({ player: p, teamName: t?.fullName ?? p.teamId });
  };

  const handleSimToEnd = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSnapshot(engine.simToEnd());
    setBoxOpen(true);
  };

  /** Exits Live 2D Match — commits finished Franchise game back to career & IndexedDB! */
  const handleFinishOrExitMatch = () => {
    const finalSnap = snapshot;
    if (activeFranchiseGameId && franchise && finalSnap && finalSnap.status === 'finished') {
      const box = snapshotToCompactBox(finalSnap);
      updateFranchise((prev) => {
        let next = commitGameResult(prev, activeFranchiseGameId, box, true);
        // Save user's latest tactics preferences from match
        next = {
          ...next,
          userTactics: {
            ...next.userTactics,
            offenseSystem: finalSnap.userTactics.offenseSystem,
            pace: finalSnap.userTactics.pace,
            defenseScheme: finalSnap.userTactics.defenseScheme,
            reboundFocus: finalSnap.userTactics.reboundFocus,
          },
        };
        // Simulate remaining AI games for the same day and advance calendar by 1 day
        if (next.phase === 'regular_season' || next.phase === 'play_in' || next.phase === 'playoffs') {
          next = advanceOneDay(next, false);
        }
        return next;
      });
    }
    engineRef.current = null;
    setSnapshot(null);
    setActiveFranchiseGameId(null);
    setBoxOpen(false);
  };

  // === FRANCHISE HUB ACTION HANDLERS ===
  const handleQuickSimUserGame = (game: ScheduledGame) => {
    updateFranchise((prev) => {
      let next = simSingleScheduledGame(prev, game.id);
      if (next.phase === 'regular_season' || next.phase === 'play_in' || next.phase === 'playoffs') {
        next = advanceOneDay(next, false);
      }
      return next;
    });
  };

  const handleToggleStarter = (playerId: string) => {
    updateFranchise((prev) => {
      const cur = prev.customStarterIds;
      let nextIds: string[];
      if (cur.includes(playerId)) {
        nextIds = cur.filter((id) => id !== playerId);
      } else {
        nextIds = cur.length >= 5 ? [...cur.slice(1), playerId] : [...cur, playerId];
      }
      return { ...prev, customStarterIds: nextIds, updatedAt: Date.now() };
    });
  };

  const handleChangeTraining = (focus: TrainingFocus) => {
    updateFranchise((prev) => ({ ...prev, trainingFocus: focus, updatedAt: Date.now() }));
  };

  const handleChangeFranchiseTactics = (partial: Partial<CoachTactics>) => {
    updateFranchise((prev) => ({
      ...prev,
      userTactics: { ...prev.userTactics, ...partial },
      updatedAt: Date.now(),
    }));
  };

  const handleExecuteTrade = (
    partnerTeamId: string,
    userOffers: TradePackage,
    partnerOffers: TradePackage,
  ) => {
    updateFranchise((prev) =>
      executeTradeOnState(prev, prev.userTeamId, partnerTeamId, userOffers, partnerOffers),
    );
  };

  const handleOfferFreeAgent = (playerId: string, salaryM: number, years: number): string => {
    if (!franchise) return '';
    const res = offerFreeAgentContract(franchise, playerId, salaryM, years);
    setFranchise(res.state);
    void saveFranchise(res.state).then(() => refreshSavedList());
    return res.message;
  };

  const handleWaivePlayer = (playerId: string): string => {
    if (!franchise) return '';
    const res = waivePlayerFromRoster(franchise, playerId);
    if (res.ok) {
      setFranchise(res.state);
      void saveFranchise(res.state).then(() => refreshSavedList());
    }
    return res.message;
  };

  const handleResolveInbox = (itemId: string, action: InboxAction): string => {
    if (!franchise) return '';
    const res = resolveInboxDecision(franchise, itemId, action);
    setFranchise(res.state);
    void saveFranchise(res.state).then(() => refreshSavedList());
    return res.message;
  };

  const handleChangeMinutes = (playerId: string, minutes: number) => {
    updateFranchise((prev) => {
      const base =
        prev.customMinutesMap && Object.keys(prev.customMinutesMap).length > 0
          ? prev.customMinutesMap
          : buildDefaultMinutesMap(prev.players, prev.userTeamId, prev.customStarterIds);
      return {
        ...prev,
        customMinutesMap: { ...base, [playerId]: Math.max(0, Math.min(42, Math.round(minutes))) },
        updatedAt: Date.now(),
      };
    });
  };

  const handleAutoBalanceMinutes = () => {
    updateFranchise((prev) => ({
      ...prev,
      customMinutesMap: buildDefaultMinutesMap(prev.players, prev.userTeamId, prev.customStarterIds),
      updatedAt: Date.now(),
    }));
  };

  const handleToggleLoadManagement = () => {
    updateFranchise((prev) => ({
      ...prev,
      loadManagementB2B: !prev.loadManagementB2B,
      updatedAt: Date.now(),
    }));
  };

  const handleScoutProspect = (prospectId: string): string => {
    if (!franchise) return '';
    const res = scoutDraftProspect(franchise, prospectId);
    if (res.ok) {
      setFranchise(res.state);
      void saveFranchise(res.state).then(() => refreshSavedList());
    }
    return res.message;
  };

  return (
    <div className="fm-app-shell">
      {snapshot ? (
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
                cameraMode={cameraMode}
                onCycleSpeed={handleCycleSpeed}
                onCycleBroadcastMode={handleCycleBroadcastMode}
                onToggleTrails={() => setShowTrails((t) => !t)}
                onToggleCameraMode={() => setCameraMode((m) => (m === 'tv25d' ? 'top2d' : 'tv25d'))}
                onTogglePause={() => setPaused((p) => !p)}
                onOpenBoxScore={() => setBoxOpen(true)}
              />

              <CourtCanvas
                ref={courtRef}
                homeTeam={snapshot.homeTeam}
                awayTeam={snapshot.awayTeam}
                showTrails={showTrails}
                cameraMode={cameraMode}
                playerHeights={playerHeights}
                highlight={activeHighlight}
                momentum={snapshot.momentum}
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
              onNewMatch={handleFinishOrExitMatch}
              onInspectPlayer={handleInspectById}
              finishLabel={activeFranchiseGameId ? 'Kariyere Kaydet & Franchise’a Dön' : 'Yeni Maç Kur'}
              exitLabel={activeFranchiseGameId ? 'Kaydetmeden Kariyere Dön' : 'Lobiye Dön'}
            />
          )}
        </div>
      ) : screenMode === 'franchise' && franchise ? (
        <FranchiseHub
          state={franchise}
          playbookCount={playbook.length}
          onExitToStart={() => setScreenMode('start')}
          onPlayLiveGame={handlePlayLiveFranchiseGame}
          onQuickSimGame={handleQuickSimUserGame}
          onSimToNextGame={() => updateFranchise(simToNextUserGame)}
          onSimDays={(days) => updateFranchise((prev) => simDays(prev, days))}
          onSimMilestone={(target) => updateFranchise((prev) => simToMilestone(prev, target))}
          onResolveInbox={handleResolveInbox}
          onToggleStarter={handleToggleStarter}
          onChangeTraining={handleChangeTraining}
          onChangeTactics={handleChangeFranchiseTactics}
          onChangeMinutes={handleChangeMinutes}
          onAutoBalanceMinutes={handleAutoBalanceMinutes}
          onToggleLoadManagement={handleToggleLoadManagement}
          onWaivePlayer={handleWaivePlayer}
          onExecuteTrade={handleExecuteTrade}
          onStartDraft={() => updateFranchise(prepareOffseasonDraft)}
          onDraftSelect={(prospectId) => updateFranchise((prev) => makeDraftSelection(prev, prospectId))}
          onSimDraft={(stopAtUser) => updateFranchise((prev) => simDraftToUserOrEnd(prev, stopAtUser))}
          onScoutProspect={handleScoutProspect}
          onEnterFreeAgency={() => updateFranchise(enterFreeAgency)}
          onOfferFreeAgent={handleOfferFreeAgent}
          onAdvanceFaDay={() => updateFranchise(advanceFreeAgencyDay)}
          onStartNextSeason={() => updateFranchise(startNextSeason)}
          onAcceptJobOffer={(teamId) => updateFranchise((prev) => acceptNewGmJob(prev, teamId))}
          onOpenPlaybook={() => setPlaybookOpen(true)}
          onInspectPlayer={(player, teamName) => setScoutTarget({ player, teamName })}
        />
      ) : screenMode === 'exhibition' ? (
        <CoachLobbyScreen
          db={nbaDb}
          playbook={playbook}
          onStartMatch={(cfg) => {
            setActiveFranchiseGameId(null);
            handleStartMatch(cfg);
          }}
          onOpenPlaybook={() => setPlaybookOpen(true)}
          onInspectPlayer={(player, teamName) => setScoutTarget({ player, teamName })}
          onBackToStart={() => setScreenMode('start')}
        />
      ) : (
        <FranchiseStartScreen
          db={nbaDb}
          saves={savedCareers}
          onContinueSave={handleContinueSave}
          onDeleteSave={handleDeleteSave}
          onImportSave={handleImportSave}
          onStartNewCareer={handleStartNewCareer}
          onOpenQuickExhibition={() => setScreenMode('exhibition')}
        />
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
