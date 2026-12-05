import {
  buildOwnerExpectation,
  computeSeasonAwards,
  evaluateOwnerSeasonGrade,
  generateSeasonDraftClass,
  runOffseasonProgression,
} from './offseasonEngine';
import { rollPostGameInjuries, simulateQuickGame } from './quickMatchSim';
import { SeededRng } from './rng';
import { formatSeasonDate, generateRegularSeasonSchedule } from './scheduleGenerator';
import {
  canTradeNow,
  evaluateTradeProposal,
  executeTradeOnState,
  findTradeBlockOffers,
} from './tradeEngine';
import {
  INJURY_TIER_META,
  NBA_CBA,
  type CompactGameBox,
  type DraftPick,
  type FranchisePlayer,
  type FranchiseState,
  type FranchiseSummaryMeta,
  type GmInboxItem,
  type LeagueNewsItem,
  type PlayerSeasonStats,
  type PlayInBracket,
  type PlayoffRound,
  type PlayoffSeries,
  type ScheduledGame,
  type TeamStanding,
} from './franchiseTypes';
import type { CoachMatchSnapshot, CoachTactics, NbaDatabase, PlayerBoxScore } from './types';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

/** Authentic NBA 2-2-1-1-1 Playoff Home-Court pattern */
function isHighSeedHomeForGame(gameNum: number): boolean {
  return gameNum === 1 || gameNum === 2 || gameNum === 5 || gameNum === 7;
}

function emptyPlayerSeasonStats(playerId: string, teamId: string): PlayerSeasonStats {
  return {
    playerId,
    teamId,
    gp: 0,
    gs: 0,
    minSec: 0,
    pts: 0,
    reb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    plusMinus: 0,
  };
}

function estimateInitialPotential(ovr: number, age: number, rng: SeededRng): number {
  if (age <= 20) return clamp(ovr + rng.int(7, 15), ovr + 3, 97);
  if (age <= 22) return clamp(ovr + rng.int(4, 11), ovr + 2, 97);
  if (age <= 24) return clamp(ovr + rng.int(2, 7), ovr + 1, 96);
  if (age <= 26) return clamp(ovr + rng.int(0, 3), ovr, 96);
  return ovr;
}

function pickDefaultStarterIds(players: FranchisePlayer[], teamId: string): string[] {
  const roster = players.filter((p) => p.teamId === teamId).sort((a, b) => b.ovr - a.ovr);
  const chosen: FranchisePlayer[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
    const match = roster.find((p) => p.pos === pos && !chosen.includes(p));
    if (match) chosen.push(match);
  }
  for (const p of roster) {
    if (chosen.length >= 5) break;
    if (!chosen.includes(p)) chosen.push(p);
  }
  return chosen.map((p) => p.id);
}

/** Builds a clean 240-minute default rotation map (starters 35..30, top 5 bench 22..9, rest 0) */
export function buildDefaultMinutesMap(
  players: FranchisePlayer[],
  teamId: string,
  starterIds: string[],
): Record<string, number> {
  const roster = players.filter((p) => p.teamId === teamId).sort((a, b) => b.ovr - a.ovr);
  const starterSet = new Set(starterIds);
  const starters = roster.filter((p) => starterSet.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const bench = roster.filter((p) => !starterSet.has(p.id)).sort((a, b) => b.ovr - a.ovr);

  const starterTarget = [35, 34, 33, 31, 30];
  const benchTarget = [22, 18, 15, 13, 9];
  const map: Record<string, number> = {};
  starters.forEach((p, i) => {
    map[p.id] = starterTarget[i] ?? 28;
  });
  bench.forEach((p, i) => {
    map[p.id] = benchTarget[i] ?? 0;
  });
  return map;
}

/** Creates a brand-new persistent 82-game Franchise Career for any of the 30 NBA teams */
export function createNewFranchise(
  db: NbaDatabase,
  userTeamId: string,
  careerName?: string,
  seedInput?: number,
): FranchiseState {
  const seed = seedInput ?? (Date.now() & 0x7fffffff);
  const rng = new SeededRng(seed);
  const seasonYear = 2026; // 2026-27 NBA Season
  const userTeam = db.teams.find((t) => t.id === userTeamId) ?? db.teams[0];

  const players: FranchisePlayer[] = db.players.map((p) => ({
    ...p,
    stats: { ...p.stats },
    tendencies: { ...p.tendencies },
    badges: [...p.badges],
    morale: rng.int(74, 86),
    injury: null,
    potential: estimateInitialPotential(p.ovr, p.age, rng),
    yearsWithTeam: rng.int(1, 5),
  }));

  // Mint 7-year tradable Draft Picks (2027..2033) for all 30 teams
  const draftPicks: DraftPick[] = [];
  for (let yr = seasonYear + 1; yr <= seasonYear + 7; yr++) {
    for (const t of db.teams) {
      draftPicks.push({
        id: `pick-${yr}-r1-${t.id}`,
        year: yr,
        round: 1,
        originalTeamId: t.id,
        ownerTeamId: t.id,
      });
      draftPicks.push({
        id: `pick-${yr}-r2-${t.id}`,
        year: yr,
        round: 2,
        originalTeamId: t.id,
        ownerTeamId: t.id,
      });
    }
  }

  const { games, totalDays } = generateRegularSeasonSchedule(db.teams, seasonYear, seed + 101);

  const standings: Record<string, TeamStanding> = {};
  for (const t of db.teams) {
    standings[t.id] = {
      teamId: t.id,
      wins: 0,
      losses: 0,
      homeW: 0,
      homeL: 0,
      awayW: 0,
      awayL: 0,
      confW: 0,
      confL: 0,
      pf: 0,
      pa: 0,
      streak: 0,
      last10: [],
    };
  }

  const seasonStartOvr: Record<string, number> = {};
  for (const p of players) seasonStartOvr[p.id] = p.ovr;

  const userRosterSorted = players.filter((p) => p.teamId === userTeam.id).sort((a, b) => b.ovr - a.ovr);
  const userTactics: CoachTactics = {
    offenseSystem: 'pnr_heavy',
    pace: 'balanced',
    primaryOptionId: userRosterSorted[0]?.id ?? null,
    secondaryOptionId: userRosterSorted[1]?.id ?? null,
    defenseScheme: 'man',
    reboundFocus: 'balanced',
    intentionalFoul: false,
    foulUpThree: false,
    doubleTeamTargetId: null,
    stopperDefenderId: null,
    stopperTargetId: null,
    autoSubs: true,
  };

  const tradeDeadlineDay = Math.min(NBA_CBA.TRADE_DEADLINE_DAY, Math.round(totalDays * 0.65));

  const defaultStarterIds = pickDefaultStarterIds(players, userTeam.id);
  const defaultMinutesMap = buildDefaultMinutesMap(players, userTeam.id, defaultStarterIds);
  const initialPool = db.draftProspects.map((p) => ({ ...p }));
  const { draftClass: initialDraftClass, leftoverPool } = generateSeasonDraftClass(
    initialPool,
    seasonYear + 1,
    seed,
  );

  const now = Date.now();
  const baseState: FranchiseState = {
    id: `fr-${userTeam.id.toLowerCase()}-${now}`,
    name: careerName?.trim() || `${userTeam.fullName} Kariyeri`,
    createdAt: now,
    updatedAt: now,
    seasonYear,
    phase: 'regular_season',
    currentDay: 1,
    totalRegularDays: totalDays,
    tradeDeadlineDay,
    userTeamId: userTeam.id,
    teams: db.teams.map((t) => ({ ...t, coach: { ...t.coach } })),
    players,
    freeAgents: [],
    draftPicks,
    schedule: games,
    standings,
    playerStats: {},
    playoffStats: {},
    seasonStartOvr,
    playIn: null,
    playoffSeries: [],
    draftClass: initialDraftClass,
    draftOrder: [],
    draftCurrentIndex: 0,
    faMarket: {},
    userMleUsed: false,
    faDay: 1,
    lastAwards: null,
    progressionReport: [],
    history: [],
    news: [
      {
        id: `welcome-${now}`,
        day: 1,
        dateStr: formatSeasonDate(seasonYear, 1),
        category: 'milestone',
        headline: `🏀 ${userTeam.fullName} Genel Menajer & Başantrenör Dönemi Başladı!`,
        detail: `2026–27 sezonu 82 maçlık maraton açılıyor. Takas Son Günü: ${formatSeasonDate(seasonYear, tradeDeadlineDay)}.`,
        teamIds: [userTeam.id],
        important: true,
      },
    ],
    inbox: [],
    userTactics,
    trainingFocus: 'balanced',
    trainingDaysByFocus: {},
    userDeadCapM: 0,
    customStarterIds: defaultStarterIds,
    customMinutesMap: defaultMinutesMap,
    loadManagementB2B: false,
    scoutingPointsLeft: 10,
    remainingProspectPool: leftoverPool,
    seed,
  };

  return {
    ...baseState,
    ownerExpectation: buildOwnerExpectation(baseState, 74),
  };
}

export function getSortedConferenceStandings(
  state: FranchiseState,
  conference: 'East' | 'West',
): Array<TeamStanding & { rank: number; winPct: number; gb: number; diff: number }> {
  const confTeamIds = new Set(state.teams.filter((t) => t.conference === conference).map((t) => t.id));
  const list = Object.values(state.standings)
    .filter((s) => confTeamIds.has(s.teamId))
    .map((s) => {
      const gp = s.wins + s.losses;
      const winPct = gp > 0 ? s.wins / gp : 0;
      const diff = gp > 0 ? (s.pf - s.pa) / gp : 0;
      return { ...s, winPct, diff };
    })
    .sort((a, b) => {
      if (b.winPct !== a.winPct) return b.winPct - a.winPct;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.diff - a.diff;
    });

  const leader = list[0];
  return list.map((item, idx) => {
    const gb = leader ? ((leader.wins - item.wins) + (item.losses - leader.losses)) / 2 : 0;
    return { ...item, rank: idx + 1, gb: Math.max(0, gb) };
  });
}

export function getTeamChemistry(state: FranchiseState, teamId: string): { score: number; label: string; color: string } {
  const roster = state.players.filter((p) => p.teamId === teamId);
  if (roster.length === 0) return { score: 75, label: 'Dengeli', color: '#38bdf8' };
  const avgMorale = roster.reduce((s, p) => s + p.morale, 0) / roster.length;
  const avgTenure = Math.min(4, roster.reduce((s, p) => s + p.yearsWithTeam, 0) / roster.length);
  const st = state.standings[teamId];
  const streakBonus = st ? clamp(st.streak * 1.6, -8, 8) : 0;
  const score = clamp(avgMorale * 0.85 + avgTenure * 3.2 + streakBonus, 25, 99);
  if (score >= 82) return { score, label: 'Harika Uyum', color: '#22c55e' };
  if (score >= 68) return { score, label: 'Sağlıklı', color: '#38bdf8' };
  if (score >= 54) return { score, label: 'Dalgalı', color: '#facc15' };
  return { score, label: 'Gergin', color: '#ef4444' };
}

export interface LeagueHealthMetrics {
  gamesPlayed: number;
  avgTeamPts: number;
  avgFgPct: number;
  avgThreePct: number;
  avgReb: number;
  avgAst: number;
  injuredCount: number;
}

/** Objective League-Wide Simulation Calibration Metrics for the Game Designer */
export function getLeagueHealthMetrics(state: FranchiseState): LeagueHealthMetrics {
  const playedReg = state.schedule.filter((g) => g.stage === 'regular' && g.played);
  const gamesPlayed = playedReg.length;
  let totalPts = 0;
  for (const g of playedReg) totalPts += (g.homeScore ?? 0) + (g.awayScore ?? 0);

  const stats = Object.values(state.playerStats);
  let fgm = 0, fga = 0, tpm = 0, tpa = 0, reb = 0, ast = 0;
  for (const st of stats) {
    fgm += st.fgm;
    fga += st.fga;
    tpm += st.tpm;
    tpa += st.tpa;
    reb += st.reb;
    ast += st.ast;
  }

  const teamGames = Math.max(1, gamesPlayed * 2);
  return {
    gamesPlayed,
    avgTeamPts: gamesPlayed > 0 ? Math.round((totalPts / teamGames) * 10) / 10 : 0,
    avgFgPct: fga > 0 ? Math.round((fgm / fga) * 1000) / 10 : 0,
    avgThreePct: tpa > 0 ? Math.round((tpm / tpa) * 1000) / 10 : 0,
    avgReb: gamesPlayed > 0 ? Math.round((reb / teamGames) * 10) / 10 : 0,
    avgAst: gamesPlayed > 0 ? Math.round((ast / teamGames) * 10) / 10 : 0,
    injuredCount: state.players.filter((p) => p.injury !== null).length,
  };
}

/** Converts a live 2D CoachMatchSnapshot into CompactGameBox for seamless Franchise integration */
export function snapshotToCompactBox(snapshot: CoachMatchSnapshot): CompactGameBox {
  return {
    homeScore: snapshot.homeScore,
    awayScore: snapshot.awayScore,
    overtimes: Math.max(0, snapshot.quarter - 4),
    homeBox: snapshot.homeBox.map((r) => ({ ...r })),
    awayBox: snapshot.awayBox.map((r) => ({ ...r })),
  };
}

/** Finds user's unplayed game on currentDay (if any) */
export function getUserGameToday(state: FranchiseState): ScheduledGame | null {
  return (
    state.schedule.find(
      (g) =>
        !g.played &&
        g.day === state.currentDay &&
        (g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId),
    ) ?? null
  );
}

/** Finds user's next unplayed scheduled game (today or future) */
export function getNextUserGame(state: FranchiseState): ScheduledGame | null {
  return (
    state.schedule.find(
      (g) => !g.played && (g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId),
    ) ?? null
  );
}

/** Commits a completed game result (Quick Sim OR Live 2D Match) into FranchiseState */
export function commitGameResult(
  state: FranchiseState,
  gameId: string,
  box: CompactGameBox,
  playedLive: boolean,
): FranchiseState {
  const gameIdx = state.schedule.findIndex((g) => g.id === gameId);
  if (gameIdx === -1) return state;
  const game = state.schedule[gameIdx];
  if (game.played) return state;

  const isUserGame = game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId;
  const homeWon = box.homeScore > box.awayScore;
  const homeTeam = state.teams.find((t) => t.id === game.homeTeamId);
  const awayTeam = state.teams.find((t) => t.id === game.awayTeamId);
  const sameConf = homeTeam && awayTeam && homeTeam.conference === awayTeam.conference;

  // 1. Update schedule entry (store full Box Score for user games & playoff/playin games)
  const updatedGame: ScheduledGame = {
    ...game,
    played: true,
    homeScore: box.homeScore,
    awayScore: box.awayScore,
    overtimes: box.overtimes,
    playedLive,
    box: isUserGame || game.stage !== 'regular' ? box : undefined,
  };
  const nextSchedule = [...state.schedule];
  nextSchedule[gameIdx] = updatedGame;

  // 2. Update standings (regular season only)
  const nextStandings = { ...state.standings };
  if (game.stage === 'regular') {
    const updateTeamStanding = (teamId: string, won: boolean, isHome: boolean, pf: number, pa: number) => {
      const prev = nextStandings[teamId];
      if (!prev) return;
      const streak = won ? (prev.streak > 0 ? prev.streak + 1 : 1) : prev.streak < 0 ? prev.streak - 1 : -1;
      const last10: Array<'W' | 'L'> = [...prev.last10, won ? ('W' as const) : ('L' as const)].slice(-10);
      nextStandings[teamId] = {
        ...prev,
        wins: prev.wins + (won ? 1 : 0),
        losses: prev.losses + (won ? 0 : 1),
        homeW: prev.homeW + (isHome && won ? 1 : 0),
        homeL: prev.homeL + (isHome && !won ? 1 : 0),
        awayW: prev.awayW + (!isHome && won ? 1 : 0),
        awayL: prev.awayL + (!isHome && !won ? 1 : 0),
        confW: prev.confW + (sameConf && won ? 1 : 0),
        confL: prev.confL + (sameConf && !won ? 1 : 0),
        pf: prev.pf + pf,
        pa: prev.pa + pa,
        streak,
        last10,
      };
    };
    updateTeamStanding(game.homeTeamId, homeWon, true, box.homeScore, box.awayScore);
    updateTeamStanding(game.awayTeamId, !homeWon, false, box.awayScore, box.homeScore);
  }

  // 3. Accumulate player stats (regular season vs playoffs/playin)
  const targetStats = game.stage === 'regular' ? { ...state.playerStats } : { ...state.playoffStats };
  const addBoxStats = (rows: PlayerBoxScore[], teamId: string) => {
    const sorted = [...rows].sort((a, b) => b.minSec - a.minSec);
    const starterIds = new Set(sorted.slice(0, 5).map((r) => r.playerId));
    for (const r of rows) {
      if (r.minSec <= 0 && r.pts === 0 && r.fga === 0) continue;
      const prev = targetStats[r.playerId] ?? emptyPlayerSeasonStats(r.playerId, teamId);
      targetStats[r.playerId] = {
        ...prev,
        teamId,
        gp: prev.gp + 1,
        gs: prev.gs + (starterIds.has(r.playerId) ? 1 : 0),
        minSec: prev.minSec + r.minSec,
        pts: prev.pts + r.pts,
        reb: prev.reb + r.reb,
        ast: prev.ast + r.ast,
        stl: prev.stl + r.stl,
        blk: prev.blk + r.blk,
        tov: prev.tov + r.tov,
        pf: prev.pf + r.pf,
        fgm: prev.fgm + r.fgm,
        fga: prev.fga + r.fga,
        tpm: prev.tpm + r.tpm,
        tpa: prev.tpa + r.tpa,
        ftm: prev.ftm + r.ftm,
        fta: prev.fta + r.fta,
        plusMinus: prev.plusMinus + r.plusMinus,
      };
    }
  };
  addBoxStats(box.homeBox, game.homeTeamId);
  addBoxStats(box.awayBox, game.awayTeamId);

  // 4. Morale adjustments & 4-tier Post-Game Injury Roll
  const rng = new SeededRng(state.seed + game.day * 911 + box.homeScore * 17 + box.awayScore * 31);
  const homeIsB2BManaged =
    game.homeTeamId === state.userTeamId &&
    Boolean(state.loadManagementB2B) &&
    isTeamOnBackToBack(state, game.homeTeamId, game.day);
  const awayIsB2BManaged =
    game.awayTeamId === state.userTeamId &&
    Boolean(state.loadManagementB2B) &&
    isTeamOnBackToBack(state, game.awayTeamId, game.day);
  const homeInjuries = rollPostGameInjuries(
    state.players,
    box.homeBox,
    game.homeTeamId === state.userTeamId ? state.trainingFocus : 'balanced',
    rng,
    homeIsB2BManaged,
  );
  const awayInjuries = rollPostGameInjuries(
    state.players,
    box.awayBox,
    game.awayTeamId === state.userTeamId ? state.trainingFocus : 'balanced',
    rng,
    awayIsB2BManaged,
  );
  const newInjuryMap = new Map([...homeInjuries, ...awayInjuries].map((x) => [x.playerId, x.injury]));
  const playedMinMap = new Map<string, number>();
  for (const r of [...box.homeBox, ...box.awayBox]) playedMinMap.set(r.playerId, r.minSec);

  const nextPlayers = state.players.map((p) => {
    const inGame = p.teamId === game.homeTeamId || p.teamId === game.awayTeamId;
    if (!inGame) return p;
    const won = (p.teamId === game.homeTeamId && homeWon) || (p.teamId === game.awayTeamId && !homeWon);
    let moraleDelta = won ? 1.2 : -1.3;
    const minSec = playedMinMap.get(p.id) ?? 0;
    if (!p.injury && p.ovr >= 78 && minSec < 600) moraleDelta -= 1.5; // Benched quality player gets unhappy
    if (p.teamId === state.userTeamId && state.trainingFocus === 'recovery') moraleDelta += 0.5;
    const inj = newInjuryMap.get(p.id) ?? p.injury;
    return {
      ...p,
      morale: clamp(p.morale + moraleDelta, 25, 99),
      injury: inj,
    };
  });

  // 5. News items (user match result, notable 40+ pt games / triple-doubles, injuries)
  const addedNews: LeagueNewsItem[] = [];
  if (isUserGame) {
    const userWon = (game.homeTeamId === state.userTeamId && homeWon) || (game.awayTeamId === state.userTeamId && !homeWon);
    const userRows = game.homeTeamId === state.userTeamId ? box.homeBox : box.awayBox;
    const topP = [...userRows].sort((a, b) => b.pts - a.pts)[0];
    const stageTag = game.stage === 'playoff' ? ' [PLAYOFF]' : game.stage === 'playin' ? ' [PLAY-IN]' : '';
    addedNews.push({
      id: `match-${game.id}`,
      day: game.day,
      dateStr: game.dateStr,
      category: 'match',
      headline: `${userWon ? '✅ GALİBİYET' : '❌ MAĞLUBİYET'}${stageTag}: ${homeTeam?.abbrev} ${box.homeScore} – ${box.awayScore} ${awayTeam?.abbrev}${box.overtimes > 0 ? ` (${box.overtimes}UZ)` : ''}`,
      detail: topP ? `Yıldız performans: ${topP.shortName} (${topP.pts}S ${topP.reb}R ${topP.ast}A)` : undefined,
      teamIds: [game.homeTeamId, game.awayTeamId],
      important: true,
    });
  } else {
    // Highlight 45+ pts or monster triple-doubles across the league
    for (const r of [...box.homeBox, ...box.awayBox]) {
      const isTD = r.pts >= 10 && r.reb >= 10 && r.ast >= 10;
      if (r.pts >= 44 || (isTD && r.pts >= 28)) {
        const tm = state.teams.find((t) => t.id === (box.homeBox.includes(r) ? game.homeTeamId : game.awayTeamId));
        addedNews.push({
          id: `perf-${game.id}-${r.playerId}`,
          day: game.day,
          dateStr: game.dateStr,
          category: 'milestone',
          headline: isTD
            ? `🔥 TRIPLE-DOUBLE: ${r.name} (${tm?.abbrev}) — ${r.pts}S ${r.reb}R ${r.ast}A!`
            : `🔥 ŞOV GECESİ: ${r.name} (${tm?.abbrev}) ${r.pts} sayı attı!`,
          teamIds: tm ? [tm.id] : undefined,
        });
        break;
      }
    }
  }

  for (const [pid, inj] of newInjuryMap.entries()) {
    const p = state.players.find((x) => x.id === pid);
    if (!p) continue;
    const isUserInj = p.teamId === state.userTeamId;
    if (isUserInj || inj.tier >= 3 || p.ovr >= 85) {
      const tm = state.teams.find((t) => t.id === p.teamId);
      addedNews.push({
        id: `inj-${game.id}-${pid}`,
        day: game.day,
        dateStr: game.dateStr,
        category: 'injury',
        headline: `🏥 SAKATLIK (${INJURY_TIER_META[inj.tier].shortLabel}): ${p.name} (${tm?.abbrev}) — ${inj.name}`,
        detail: `Tahmini dönüş: ${inj.totalDays} gün (${INJURY_TIER_META[inj.tier].label})`,
        teamIds: [p.teamId],
        important: isUserInj || inj.tier === 4,
      });
    }
  }

  let nextState: FranchiseState = {
    ...state,
    schedule: nextSchedule,
    standings: nextStandings,
    playerStats: game.stage === 'regular' ? targetStats : state.playerStats,
    playoffStats: game.stage !== 'regular' ? targetStats : state.playoffStats,
    players: nextPlayers,
    news: [...addedNews, ...state.news].slice(0, 120),
    updatedAt: Date.now(),
  };

  // 6. Update Play-In / Playoff bracket state if postseason game
  if (game.stage === 'playin') {
    nextState = updatePlayInAfterGame(nextState, updatedGame);
  } else if (game.stage === 'playoff') {
    nextState = updatePlayoffsAfterGame(nextState, updatedGame);
  }

  return nextState;
}

function initPlayInTournament(state: FranchiseState): FranchiseState {
  const east = getSortedConferenceStandings(state, 'East');
  const west = getSortedConferenceStandings(state, 'West');
  const startDay = state.totalRegularDays + 2;
  const dateStr = formatSeasonDate(state.seasonYear, startDay);

  const mkGame = (id: string, homeId: string, awayId: string, dayOffset = 0): ScheduledGame => ({
    id,
    day: startDay + dayOffset,
    dateStr: formatSeasonDate(state.seasonYear, startDay + dayOffset),
    homeTeamId: homeId,
    awayTeamId: awayId,
    stage: 'playin',
    played: false,
  });

  const e78Game = mkGame(`pi-${state.seasonYear}-e78`, east[6].teamId, east[7].teamId, 0);
  const e910Game = mkGame(`pi-${state.seasonYear}-e910`, east[8].teamId, east[9].teamId, 0);
  const w78Game = mkGame(`pi-${state.seasonYear}-w78`, west[6].teamId, west[7].teamId, 0);
  const w910Game = mkGame(`pi-${state.seasonYear}-w910`, west[8].teamId, west[9].teamId, 0);

  const playIn: PlayInBracket = {
    east78: { id: 'east78', conference: 'East', label: 'Doğu 7 vs 8', homeTeamId: east[6].teamId, awayTeamId: east[7].teamId, gameId: e78Game.id, winnerId: null, loserId: null },
    east910: { id: 'east910', conference: 'East', label: 'Doğu 9 vs 10', homeTeamId: east[8].teamId, awayTeamId: east[9].teamId, gameId: e910Game.id, winnerId: null, loserId: null },
    eastFinal: { id: 'eastFinal', conference: 'East', label: 'Doğu 8. Sıra Finali', homeTeamId: null, awayTeamId: null, gameId: null, winnerId: null, loserId: null },
    west78: { id: 'west78', conference: 'West', label: 'Batı 7 vs 8', homeTeamId: west[6].teamId, awayTeamId: west[7].teamId, gameId: w78Game.id, winnerId: null, loserId: null },
    west910: { id: 'west910', conference: 'West', label: 'Batı 9 vs 10', homeTeamId: west[8].teamId, awayTeamId: west[9].teamId, gameId: w910Game.id, winnerId: null, loserId: null },
    westFinal: { id: 'westFinal', conference: 'West', label: 'Batı 8. Sıra Finali', homeTeamId: null, awayTeamId: null, gameId: null, winnerId: null, loserId: null },
    completed: false,
  };

  return {
    ...state,
    phase: 'play_in',
    currentDay: startDay,
    playIn,
    schedule: [...state.schedule, e78Game, e910Game, w78Game, w910Game],
    news: [
      {
        id: `playin-start-${state.seasonYear}`,
        day: startDay,
        dateStr,
        category: 'milestone' as const,
        headline: `🏆 NORMAL SEZON TAMAMLANDI! NBA PLAY-IN TURNUVASI BAŞLIYOR`,
        detail: `Doğu #1: ${east[0].teamId} (${east[0].wins}-${east[0].losses}) • Batı #1: ${west[0].teamId} (${west[0].wins}-${west[0].losses})`,
        important: true,
      },
      ...state.news,
    ].slice(0, 120),
    updatedAt: Date.now(),
  };
}

function updatePlayInAfterGame(state: FranchiseState, game: ScheduledGame): FranchiseState {
  if (!state.playIn) return state;
  const pi: PlayInBracket = {
    east78: { ...state.playIn.east78 },
    east910: { ...state.playIn.east910 },
    eastFinal: { ...state.playIn.eastFinal },
    west78: { ...state.playIn.west78 },
    west910: { ...state.playIn.west910 },
    westFinal: { ...state.playIn.westFinal },
    completed: state.playIn.completed,
  };

  const winnerId = (game.homeScore ?? 0) > (game.awayScore ?? 0) ? game.homeTeamId : game.awayTeamId;
  const loserId = winnerId === game.homeTeamId ? game.awayTeamId : game.homeTeamId;

  const slots = [pi.east78, pi.east910, pi.eastFinal, pi.west78, pi.west910, pi.westFinal];
  for (const s of slots) {
    if (s.gameId === game.id) {
      s.winnerId = winnerId;
      s.loserId = loserId;
      s.homeScore = game.homeScore;
      s.awayScore = game.awayScore;
    }
  }

  const nextSchedule = [...state.schedule];
  const finalDay = game.day + 2;

  // Schedule East 8th-seed Final if both East 7v8 & 9v10 finished
  if (pi.east78.loserId && pi.east910.winnerId && !pi.eastFinal.gameId) {
    const gId = `pi-${state.seasonYear}-efinal`;
    pi.eastFinal.homeTeamId = pi.east78.loserId;
    pi.eastFinal.awayTeamId = pi.east910.winnerId;
    pi.eastFinal.gameId = gId;
    nextSchedule.push({
      id: gId,
      day: finalDay,
      dateStr: formatSeasonDate(state.seasonYear, finalDay),
      homeTeamId: pi.east78.loserId,
      awayTeamId: pi.east910.winnerId,
      stage: 'playin',
      played: false,
    });
  }

  // Schedule West 8th-seed Final if both West 7v8 & 9v10 finished
  if (pi.west78.loserId && pi.west910.winnerId && !pi.westFinal.gameId) {
    const gId = `pi-${state.seasonYear}-wfinal`;
    pi.westFinal.homeTeamId = pi.west78.loserId;
    pi.westFinal.awayTeamId = pi.west910.winnerId;
    pi.westFinal.gameId = gId;
    nextSchedule.push({
      id: gId,
      day: finalDay,
      dateStr: formatSeasonDate(state.seasonYear, finalDay),
      homeTeamId: pi.west78.loserId,
      awayTeamId: pi.west910.winnerId,
      stage: 'playin',
      played: false,
    });
  }

  const allDone = Boolean(pi.eastFinal.winnerId && pi.westFinal.winnerId && pi.east78.winnerId && pi.west78.winnerId);
  pi.completed = allDone;

  const updated: FranchiseState = { ...state, playIn: pi, schedule: nextSchedule };
  return allDone ? initPlayoffsBracket(updated) : updated;
}

function createPlayoffSeriesGame(
  seasonYear: number,
  series: PlayoffSeries,
  gameNum: number,
  day: number,
): ScheduledGame {
  const highHome = isHighSeedHomeForGame(gameNum);
  return {
    id: `${series.id}-g${gameNum}`,
    day,
    dateStr: formatSeasonDate(seasonYear, day),
    homeTeamId: highHome ? series.highSeedId : series.lowSeedId,
    awayTeamId: highHome ? series.lowSeedId : series.highSeedId,
    stage: 'playoff',
    seriesId: series.id,
    gameNum,
    played: false,
  };
}

function initPlayoffsBracket(state: FranchiseState): FranchiseState {
  const east = getSortedConferenceStandings(state, 'East');
  const west = getSortedConferenceStandings(state, 'West');
  const pi = state.playIn!;
  const eSeeds = [
    east[0].teamId, east[1].teamId, east[2].teamId, east[3].teamId, east[4].teamId, east[5].teamId,
    pi.east78.winnerId!, pi.eastFinal.winnerId!,
  ];
  const wSeeds = [
    west[0].teamId, west[1].teamId, west[2].teamId, west[3].teamId, west[4].teamId, west[5].teamId,
    pi.west78.winnerId!, pi.westFinal.winnerId!,
  ];

  const startDay = state.currentDay + 3;
  const pairs: Array<[number, number]> = [[1, 8], [4, 5], [3, 6], [2, 7]];
  const seriesList: PlayoffSeries[] = [];
  const newGames: ScheduledGame[] = [];

  const addConfR1 = (conf: 'East' | 'West', seeds: string[]) => {
    pairs.forEach(([hi, lo], idx) => {
      const id = `po-${state.seasonYear}-r1-${conf.toLowerCase()}-${idx}`;
      const s: PlayoffSeries = {
        id,
        round: 1,
        conference: conf,
        slotIndex: idx,
        highSeedId: seeds[hi - 1],
        lowSeedId: seeds[lo - 1],
        highSeedRank: hi,
        lowSeedRank: lo,
        highWins: 0,
        lowWins: 0,
        winnerId: null,
        gameIds: [],
      };
      const g1 = createPlayoffSeriesGame(state.seasonYear, s, 1, startDay);
      s.gameIds.push(g1.id);
      seriesList.push(s);
      newGames.push(g1);
    });
  };

  addConfR1('East', eSeeds);
  addConfR1('West', wSeeds);

  return {
    ...state,
    phase: 'playoffs',
    currentDay: startDay,
    playoffSeries: seriesList,
    schedule: [...state.schedule, ...newGames],
    news: [
      {
        id: `po-start-${state.seasonYear}`,
        day: startDay,
        dateStr: formatSeasonDate(state.seasonYear, startDay),
        category: 'milestone' as const,
        headline: `🏆 ${state.seasonYear + 1} NBA PLAYOFFLARI BAŞLADI! (Best-of-7)`,
        detail: `Doğu #7/#8: ${eSeeds[6]}, ${eSeeds[7]} • Batı #7/#8: ${wSeeds[6]}, ${wSeeds[7]}`,
        important: true,
      },
      ...state.news,
    ].slice(0, 120),
    updatedAt: Date.now(),
  };
}

function updatePlayoffsAfterGame(state: FranchiseState, game: ScheduledGame): FranchiseState {
  if (!game.seriesId) return state;
  const idx = state.playoffSeries.findIndex((s) => s.id === game.seriesId);
  if (idx === -1) return state;

  const series = { ...state.playoffSeries[idx], gameIds: [...state.playoffSeries[idx].gameIds] };
  const winnerId = (game.homeScore ?? 0) > (game.awayScore ?? 0) ? game.homeTeamId : game.awayTeamId;
  if (winnerId === series.highSeedId) series.highWins++;
  else series.lowWins++;

  const nextSchedule = [...state.schedule];
  const nextNews = [...state.news];

  if (series.highWins >= 4 || series.lowWins >= 4) {
    series.winnerId = series.highWins >= 4 ? series.highSeedId : series.lowSeedId;
    const loserId = series.winnerId === series.highSeedId ? series.lowSeedId : series.highSeedId;
    const wTeam = state.teams.find((t) => t.id === series.winnerId);
    const lTeam = state.teams.find((t) => t.id === loserId);
    const roundNames: Record<PlayoffRound, string> = {
      1: '1. Tur',
      2: 'Konferans Yarı Finali',
      3: 'Konferans Finali',
      4: 'NBA FİNALİ',
    };
    nextNews.unshift({
      id: `po-win-${series.id}`,
      day: game.day,
      dateStr: game.dateStr,
      category: 'milestone' as const,
      headline:
        series.round === 4
          ? `🏆🏆 ${state.seasonYear + 1} NBA ŞAMPİYONU: ${wTeam?.fullName ?? series.winnerId}! (${series.highWins}-${series.lowWins})`
          : `🏆 ${roundNames[series.round]}: ${wTeam?.abbrev} tur atladı! (${lTeam?.abbrev} elendi, ${series.highWins}-${series.lowWins})`,
      teamIds: [series.winnerId, loserId],
      important: series.round >= 3 || series.winnerId === state.userTeamId || loserId === state.userTeamId,
    });
  } else {
    // Schedule next game in this Best-of-7 series (2 days later)
    const nextGameNum = series.highWins + series.lowWins + 1;
    const nextG = createPlayoffSeriesGame(state.seasonYear, series, nextGameNum, game.day + 2);
    series.gameIds.push(nextG.id);
    nextSchedule.push(nextG);
  }

  const nextSeries = [...state.playoffSeries];
  nextSeries[idx] = series;

  // Check if entire current round is complete -> spawn next round OR finish season!
  const currentRound = series.round;
  const roundSeries = nextSeries.filter((s) => s.round === currentRound);
  const allRoundDone = roundSeries.every((s) => s.winnerId !== null);

  if (allRoundDone) {
    if (currentRound === 4) {
      // NBA Finals Complete! Compute awards, history, progression -> enter Offseason Awards
      const finals = roundSeries[0];
      const championTeamId = finals.winnerId!;
      const runnerUpTeamId = championTeamId === finals.highSeedId ? finals.lowSeedId : finals.highSeedId;
      const stateWithFinals: FranchiseState = {
        ...state,
        playoffSeries: nextSeries,
        schedule: nextSchedule,
        news: nextNews.slice(0, 120),
      };
      return transitionToOffseasonAwards(stateWithFinals, championTeamId, runnerUpTeamId);
    }

    const nextRound = (currentRound + 1) as PlayoffRound;
    const alreadySpawned = nextSeries.some((s) => s.round === nextRound);
    if (!alreadySpawned) {
      const nextStartDay = Math.max(game.day + 3, state.currentDay + 2);
      const getWinPct = (tid: string) => {
        const st = state.standings[tid];
        return st && st.wins + st.losses > 0 ? st.wins / (st.wins + st.losses) : 0.5;
      };
      const getSeed = (tid: string, conf: 'East' | 'West') => {
        const s = roundSeries.find((x) => x.conference === conf && x.winnerId === tid);
        if (!s) return 1;
        return s.winnerId === s.highSeedId ? s.highSeedRank : s.lowSeedRank;
      };

      const spawnPair = (
        conf: 'East' | 'West' | 'Finals',
        slotIndex: number,
        teamA: string,
        rankA: number,
        teamB: string,
        rankB: number,
      ) => {
        const aIsHigh = conf === 'Finals' ? getWinPct(teamA) >= getWinPct(teamB) : rankA <= rankB;
        const id = `po-${state.seasonYear}-r${nextRound}-${conf.toLowerCase()}-${slotIndex}`;
        const ns: PlayoffSeries = {
          id,
          round: nextRound,
          conference: conf,
          slotIndex,
          highSeedId: aIsHigh ? teamA : teamB,
          lowSeedId: aIsHigh ? teamB : teamA,
          highSeedRank: aIsHigh ? rankA : rankB,
          lowSeedRank: aIsHigh ? rankB : rankA,
          highWins: 0,
          lowWins: 0,
          winnerId: null,
          gameIds: [],
        };
        const g1 = createPlayoffSeriesGame(state.seasonYear, ns, 1, nextStartDay);
        ns.gameIds.push(g1.id);
        nextSeries.push(ns);
        nextSchedule.push(g1);
      };

      if (nextRound === 2) {
        for (const conf of ['East', 'West'] as const) {
          const cs = roundSeries.filter((s) => s.conference === conf).sort((a, b) => a.slotIndex - b.slotIndex);
          spawnPair(conf, 0, cs[0].winnerId!, getSeed(cs[0].winnerId!, conf), cs[1].winnerId!, getSeed(cs[1].winnerId!, conf));
          spawnPair(conf, 1, cs[2].winnerId!, getSeed(cs[2].winnerId!, conf), cs[3].winnerId!, getSeed(cs[3].winnerId!, conf));
        }
      } else if (nextRound === 3) {
        for (const conf of ['East', 'West'] as const) {
          const cs = roundSeries.filter((s) => s.conference === conf).sort((a, b) => a.slotIndex - b.slotIndex);
          spawnPair(conf, 0, cs[0].winnerId!, getSeed(cs[0].winnerId!, conf), cs[1].winnerId!, getSeed(cs[1].winnerId!, conf));
        }
      } else if (nextRound === 4) {
        const eastChamp = roundSeries.find((s) => s.conference === 'East')!.winnerId!;
        const westChamp = roundSeries.find((s) => s.conference === 'West')!.winnerId!;
        spawnPair('Finals', 0, eastChamp, getSeed(eastChamp, 'East'), westChamp, getSeed(westChamp, 'West'));
      }
    }
  }

  return {
    ...state,
    playoffSeries: nextSeries,
    schedule: nextSchedule,
    news: nextNews.slice(0, 120),
    updatedAt: Date.now(),
  };
}

function summarizeUserPlayoffResult(state: FranchiseState, championTeamId: string): string {
  if (championTeamId === state.userTeamId) return '🏆 NBA Şampiyonu!';
  const userSeries = state.playoffSeries.filter(
    (s) => s.highSeedId === state.userTeamId || s.lowSeedId === state.userTeamId,
  );
  if (userSeries.length > 0) {
    const maxRound = Math.max(...userSeries.map((s) => s.round));
    if (maxRound === 4) return 'NBA Finalisti';
    if (maxRound === 3) return 'Konferans Finali';
    if (maxRound === 2) return 'Konferans Yarı Finali';
    return 'Playoff 1. Tur';
  }
  const pi = state.playIn;
  if (
    pi &&
    [pi.east78, pi.east910, pi.eastFinal, pi.west78, pi.west910, pi.westFinal].some(
      (s) => s.homeTeamId === state.userTeamId || s.awayTeamId === state.userTeamId,
    )
  ) {
    return 'Play-In Turnuvası';
  }
  return 'Playoff Dışı (Lotarya)';
}

function transitionToOffseasonAwards(
  state: FranchiseState,
  championTeamId: string,
  runnerUpTeamId: string,
): FranchiseState {
  const awards = computeSeasonAwards(state, championTeamId, runnerUpTeamId);
  const { players, freeAgents, report } = runOffseasonProgression(state);
  const evaluatedOwner = evaluateOwnerSeasonGrade(state, championTeamId);
  const champTeam = state.teams.find((t) => t.id === championTeamId);
  const userStanding = state.standings[state.userTeamId];

  const historyEntry = {
    seasonYear: state.seasonYear,
    seasonLabel: `${state.seasonYear}-${String((state.seasonYear + 1) % 100).padStart(2, '0')}`,
    userTeamId: state.userTeamId,
    userWins: userStanding?.wins ?? 0,
    userLosses: userStanding?.losses ?? 0,
    userPlayoffResult: summarizeUserPlayoffResult(state, championTeamId),
    championTeamId,
    championName: champTeam?.fullName ?? championTeamId,
    mvpName: awards.mvp?.name ?? '-',
  };

  const userTeam = state.teams.find((t) => t.id === state.userTeamId);
  const ownerHeadline = evaluatedOwner.firedByOwner
    ? `🚨 GÖREVDEN ALINDIN! ${userTeam?.abbrev ?? state.userTeamId} yönetimi güven kaybı (%${evaluatedOwner.confidence}) sonrası yollarını ayırdı!`
    : `🏛️ KULÜP SAHİBİ KARNESİ: ${evaluatedOwner.lastSeasonGrade ?? 'B'} (Yönetim Güveni: %${evaluatedOwner.confidence})`;

  return {
    ...state,
    phase: 'offseason_awards',
    players,
    freeAgents,
    lastAwards: awards,
    progressionReport: report,
    ownerExpectation: evaluatedOwner,
    history: [historyEntry, ...state.history],
    news: [
      {
        id: `owner-grade-${state.seasonYear}`,
        day: state.currentDay,
        dateStr: `Haziran ${state.seasonYear + 1}`,
        category: 'milestone' as const,
        headline: ownerHeadline,
        detail: evaluatedOwner.firedByOwner
          ? `${evaluatedOwner.lastSeasonSummary} Yeni kulüp tekliflerinden birini seçerek kariyerine devam et!`
          : evaluatedOwner.lastSeasonSummary,
        teamIds: [state.userTeamId],
        important: true,
      },
      {
        id: `awards-${state.seasonYear}`,
        day: state.currentDay,
        dateStr: `Haziran ${state.seasonYear + 1}`,
        category: 'award' as const,
        headline: `🏅 SEZON ÖDÜLLERİ: MVP ${awards.mvp?.name ?? '-'} • Şampiyon ${champTeam?.abbrev ?? championTeamId}`,
        detail: `Finaller MVP: ${awards.finalsMvp?.name ?? '-'} • DPOY: ${awards.dpoy?.name ?? '-'}`,
        important: true,
      },
      ...state.news,
    ].slice(0, 120),
    updatedAt: Date.now(),
  };
}

/** Returns true if the team already played a game yesterday (day - 1) */
export function isTeamOnBackToBack(state: FranchiseState, teamId: string, day: number): boolean {
  if (day <= 1) return false;
  return state.schedule.some(
    (g) => g.played && g.day === day - 1 && (g.homeTeamId === teamId || g.awayTeamId === teamId),
  );
}

/** Quick-sims a single scheduled game (used for both AI games and user Quick Sim) */
export function simSingleScheduledGame(state: FranchiseState, gameId: string): FranchiseState {
  const game = state.schedule.find((g) => g.id === gameId);
  if (!game || game.played) return state;

  const homeTeam = state.teams.find((t) => t.id === game.homeTeamId);
  const awayTeam = state.teams.find((t) => t.id === game.awayTeamId);
  if (!homeTeam || !awayTeam) return state;

  const homeRoster = state.players.filter((p) => p.teamId === homeTeam.id);
  const awayRoster = state.players.filter((p) => p.teamId === awayTeam.id);

  const res = simulateQuickGame({
    seed: state.seed + game.day * 7919 + state.schedule.indexOf(game) * 131,
    homeTeam,
    awayTeam,
    homeRoster,
    awayRoster,
    homeTactics: homeTeam.id === state.userTeamId ? state.userTactics : undefined,
    awayTactics: awayTeam.id === state.userTeamId ? state.userTactics : undefined,
    homeStarterIds: homeTeam.id === state.userTeamId ? state.customStarterIds : undefined,
    awayStarterIds: awayTeam.id === state.userTeamId ? state.customStarterIds : undefined,
    homeChemistry: getTeamChemistry(state, homeTeam.id).score,
    awayChemistry: getTeamChemistry(state, awayTeam.id).score,
    homeB2B: isTeamOnBackToBack(state, homeTeam.id, game.day),
    awayB2B: isTeamOnBackToBack(state, awayTeam.id, game.day),
    homeTrainingFocus: homeTeam.id === state.userTeamId ? state.trainingFocus : 'balanced',
    awayTrainingFocus: awayTeam.id === state.userTeamId ? state.trainingFocus : 'balanced',
    homeMinutesMap: homeTeam.id === state.userTeamId ? state.customMinutesMap : undefined,
    awayMinutesMap: awayTeam.id === state.userTeamId ? state.customMinutesMap : undefined,
    homeLoadManagement: homeTeam.id === state.userTeamId ? Boolean(state.loadManagementB2B) : false,
    awayLoadManagement: awayTeam.id === state.userTeamId ? Boolean(state.loadManagementB2B) : false,
    isPlayoff: game.stage !== 'regular',
  });

  return commitGameResult(state, game.id, res.box, false);
}

/** Occasional realistic AI-to-AI trade before the Trade Deadline to keep the league alive */
function maybeRunAiLeagueTrade(state: FranchiseState): FranchiseState {
  if (!canTradeNow(state).allowed || state.phase !== 'regular_season') return state;
  const rng = new SeededRng(state.seed + state.currentDay * 4421);
  if (!rng.chance(0.085)) return state; // ~9-10 league trades per season before deadline

  const aiTeams = state.teams.filter((t) => t.id !== state.userTeamId);
  const teamA = rng.pick(aiTeams);
  const teamB = rng.pick(aiTeams.filter((t) => t.id !== teamA.id));

  const rosterA = state.players.filter((p) => p.teamId === teamA.id && p.ovr >= 73 && p.ovr <= 84);
  const rosterB = state.players.filter((p) => p.teamId === teamB.id && p.ovr >= 73 && p.ovr <= 84);
  if (rosterA.length === 0 || rosterB.length === 0) return state;

  const pA = rng.pick(rosterA);
  const pB = rosterB.find((b) => Math.abs(b.salaryM - pA.salaryM) <= 3.5 && Math.abs(b.ovr - pA.ovr) <= 3);
  if (!pB) return state;

  const evalRes = evaluateTradeProposal(
    state,
    teamA.id,
    teamB.id,
    { playerIds: [pA.id], pickIds: [] },
    { playerIds: [pB.id], pickIds: [] },
  );
  if (evalRes.valid && evalRes.fairnessRatio >= 0.9 && evalRes.fairnessRatio <= 1.15) {
    return executeTradeOnState(
      state,
      teamA.id,
      teamB.id,
      { playerIds: [pA.id], pickIds: [] },
      { playerIds: [pB.id], pickIds: [] },
    );
  }
  return state;
}

/**
 * FM-style GM Inbox Event Generator (Paket 5):
 * Produces actionable decision cards so the user's career feels alive between matches:
 *  - Unsolicited AI trade offers (1-click Accept/Decline)
 *  - Unhappy benched star morale meetings
 *  - Mild injury play-vs-rest medical dilemmas
 *  - Trade Deadline 7-day warning
 */
function maybeGenerateInboxEvents(state: FranchiseState): FranchiseState {
  if (state.phase !== 'regular_season') return state;
  const existing = state.inbox ?? [];
  const unresolvedCount = existing.filter((x) => !x.resolved).length;
  if (unresolvedCount >= 4) return state; // Keep inbox tidy & meaningful

  const day = state.currentDay;
  const dateStr = formatSeasonDate(state.seasonYear, day);
  const rng = new SeededRng(state.seed + state.seasonYear * 1301 + day * 317);
  const added: GmInboxItem[] = [];

  // 1. Trade Deadline 7-day Alert
  if (day === Math.max(5, state.tradeDeadlineDay - 7) && !existing.some((x) => x.kind === 'deadline_alert')) {
    added.push({
      id: `inbox-deadline-${state.seasonYear}`,
      day,
      dateStr,
      kind: 'deadline_alert',
      title: '⏰ Takas Son Gününe 7 Gün Kaldı!',
      body: `NBA Takas Son Günü (${formatSeasonDate(state.seasonYear, state.tradeDeadlineDay)}) yaklaşıyor. Kontratı bitecek oyuncularını ve Playoff/Draft stratejini Takas sekmesinden gözden geçir!`,
    });
  }

  const userRoster = state.players.filter((p) => p.teamId === state.userTeamId).sort((a, b) => b.ovr - a.ovr);

  // 2. Mild Injury Play-vs-Rest Dilemma (Tier 1 injury on a 78+ OVR player)
  const mildInjured = userRoster.find(
    (p) =>
      p.ovr >= 78 &&
      p.injury?.tier === 1 &&
      p.injury.daysRemaining >= 1 &&
      p.injury.daysRemaining <= 3 &&
      !existing.some((x) => x.kind === 'injury_dilemma' && x.playerId === p.id && (!x.resolved || day - x.day < 20)),
  );
  if (mildInjured && added.length === 0) {
    added.push({
      id: `inbox-inj-${day}-${mildInjured.id}`,
      day,
      dateStr,
      kind: 'injury_dilemma',
      playerId: mildInjured.id,
      title: `🏥 Sağlık Ekibi Kararı: ${mildInjured.name}`,
      body: `${mildInjured.name} (${mildInjured.ovr} OVR) hafif "${mildInjured.injury!.name}" yaşıyor (${mildInjured.injury!.daysRemaining} gün). Sağlık ekibi dinlendirmeyi öneriyor, ancak iğneyle bu akşam sahaya çıkabilir.`,
    });
  }

  // 3. Unhappy Quality Player Locker Room Meeting (morale <= 60)
  const unhappy = userRoster.find(
    (p) =>
      !p.injury &&
      p.ovr >= 77 &&
      p.morale <= 60 &&
      !existing.some((x) => x.kind === 'morale_talk' && x.playerId === p.id && (!x.resolved || day - x.day < 25)),
  );
  if (unhappy && added.length === 0) {
    added.push({
      id: `inbox-morale-${day}-${unhappy.id}`,
      day,
      dateStr,
      kind: 'morale_talk',
      playerId: unhappy.id,
      title: `🗣️ Soyunma Odası Toplantısı: ${unhappy.name}`,
      body: `${unhappy.name} (${unhappy.ovr} OVR • Moral: ${unhappy.morale}) rolünden ve aldığı dakikalardan memnun değil. GM odana gelip net bir söz istiyor.`,
    });
  }

  // 4. Unsolicited AI GM Trade Offer (before deadline, every ~14 days)
  const hasPendingTrade = existing.some((x) => x.kind === 'trade_offer' && !x.resolved);
  const lastTradeOfferDay = existing.find((x) => x.kind === 'trade_offer')?.day ?? -20;
  if (
    added.length === 0 &&
    !hasPendingTrade &&
    canTradeNow(state).allowed &&
    day >= 12 &&
    day - lastTradeOfferDay >= 14 &&
    rng.chance(0.24)
  ) {
    const tradeablePool = userRoster.slice(2, Math.min(10, userRoster.length));
    if (tradeablePool.length > 0) {
      const target = rng.pick(tradeablePool);
      const offers = findTradeBlockOffers(state, state.userTeamId, target.id);
      if (offers.length > 0) {
        const best = offers[0];
        const partnerTeam = state.teams.find((t) => t.id === best.partnerTeamId);
        added.push({
          id: `inbox-trade-${day}-${best.partnerTeamId}-${target.id}`,
          day,
          dateStr,
          kind: 'trade_offer',
          playerId: target.id,
          title: `📞 ${partnerTeam?.abbrev ?? best.partnerTeamId} GM’inden Takas Teklifi!`,
          body: `${best.partnerTeamName}, ${target.name} (${target.pos}, ${target.ovr} OVR, $${target.salaryM}M) karşılığında şu paketi önerdi: ${best.summary}.`,
          tradePayload: {
            partnerTeamId: best.partnerTeamId,
            partnerTeamAbbrev: partnerTeam?.abbrev ?? best.partnerTeamId,
            partnerTeamName: best.partnerTeamName,
            userPlayerIds: best.userOffers.playerIds,
            userPickIds: best.userOffers.pickIds,
            partnerPlayerIds: best.partnerOffers.playerIds,
            partnerPickIds: best.partnerOffers.pickIds,
            summary: best.summary,
          },
        });
      }
    }
  }

  if (added.length === 0) return state;
  return {
    ...state,
    inbox: [...added, ...existing].slice(0, 25),
  };
}

export type InboxAction =
  | 'accept_trade'
  | 'decline_trade'
  | 'promise_minutes'
  | 'tough_love'
  | 'rest_injury'
  | 'push_injury'
  | 'dismiss';

/** Resolves an actionable GM Inbox decision card with immediate career consequences */
export function resolveInboxDecision(
  state: FranchiseState,
  itemId: string,
  action: InboxAction,
): { state: FranchiseState; message: string } {
  const inbox = state.inbox ?? [];
  const item = inbox.find((x) => x.id === itemId);
  if (!item || item.resolved) return { state, message: 'Bu karar zaten işlendi.' };

  let next = state;
  let resolutionNote = 'Tamamlandı';
  let message = 'Karar uygulandı.';

  if (item.kind === 'trade_offer' && item.tradePayload) {
    if (action === 'accept_trade') {
      const tp = item.tradePayload;
      const ev = evaluateTradeProposal(
        state,
        state.userTeamId,
        tp.partnerTeamId,
        { playerIds: tp.userPlayerIds, pickIds: tp.userPickIds },
        { playerIds: tp.partnerPlayerIds, pickIds: tp.partnerPickIds },
      );
      if (!ev.valid) {
        resolutionNote = 'Artık geçersiz (kadro/CBA değişti)';
        message = `Takas artık geçerli değil: ${ev.reasons[0] ?? 'CBA kuralı'}`;
      } else {
        next = executeTradeOnState(
          state,
          state.userTeamId,
          tp.partnerTeamId,
          { playerIds: tp.userPlayerIds, pickIds: tp.userPickIds },
          { playerIds: tp.partnerPlayerIds, pickIds: tp.partnerPickIds },
        );
        resolutionNote = `✅ Kabul Edildi (${tp.partnerTeamAbbrev} ↔ Takas)`;
        message = `Takas tamamlandı! ${tp.partnerTeamName} ile anlaşma imzalandı.`;
      }
    } else {
      resolutionNote = 'Teklif reddedildi';
      message = `${item.tradePayload.partnerTeamName} takas teklifi reddedildi.`;
    }
  } else if (item.kind === 'morale_talk' && item.playerId) {
    const pid = item.playerId;
    const target = state.players.find((p) => p.id === pid);
    if (action === 'promise_minutes') {
      const nextPlayers = state.players.map((p) =>
        p.id === pid ? { ...p, morale: clamp(p.morale + 14, 25, 99) } : p,
      );
      const nextMinMap = {
        ...(state.customMinutesMap ?? buildDefaultMinutesMap(state.players, state.userTeamId, state.customStarterIds)),
        [pid]: Math.max(26, (state.customMinutesMap ?? {})[pid] ?? 26),
      };
      next = { ...state, players: nextPlayers, customMinutesMap: nextMinMap };
      resolutionNote = `⏱️ Dakika sözü verildi (+14 Moral, hedef ≥26 dk)`;
      message = `${target?.shortName ?? 'Oyuncu'} mutlu oldu! Moral +14 yükseldi ve rotasyon hedefi ≥26 dk yapıldı.`;
    } else {
      const nextPlayers = state.players.map((p) => {
        if (p.id === pid) return { ...p, morale: clamp(p.morale - 6, 25, 99) };
        if (p.teamId === state.userTeamId) return { ...p, morale: clamp(p.morale + 3, 25, 99) };
        return p;
      });
      next = { ...state, players: nextPlayers };
      resolutionNote = '🛡️ Disiplin mesajı (Takım +3 Moral, Oyuncu -6)';
      message = 'Takım disiplini mesajı verildi: soyunma odası +3 moral kazandı.';
    }
  } else if (item.kind === 'injury_dilemma' && item.playerId) {
    const pid = item.playerId;
    const target = state.players.find((p) => p.id === pid);
    if (action === 'push_injury') {
      const nextPlayers = state.players.map((p) =>
        p.id === pid ? { ...p, injury: null, morale: clamp(p.morale - 4, 25, 99) } : p,
      );
      next = { ...state, players: nextPlayers };
      resolutionNote = '💉 Sahaya sürüldü (Sakatlık kaldırıldı, -4 Moral)';
      message = `${target?.shortName ?? 'Oyuncu'} iğneyle maç kadrosuna alındı! (Riskli karar, -4 Moral)`;
    } else {
      const nextPlayers = state.players.map((p) =>
        p.id === pid ? { ...p, morale: clamp(p.morale + 6, 25, 99) } : p,
      );
      next = { ...state, players: nextPlayers };
      resolutionNote = '💚 Dinlendirildi (+6 Moral, tam iyileşme)';
      message = `${target?.shortName ?? 'Oyuncu'} dinlendiriliyor — sağlık kararına memnun (+6 Moral).`;
    }
  } else {
    resolutionNote = 'Okundu ✓';
    message = 'Bildirim kapatıldı.';
  }

  const nextInbox = (next.inbox ?? inbox).map((x) =>
    x.id === itemId ? { ...x, resolved: true, resolutionNote } : x,
  );

  return {
    state: {
      ...next,
      inbox: nextInbox,
      updatedAt: Date.now(),
    },
    message,
  };
}

/**
 * Advances the living NBA calendar by 1 day:
 * - Simulates all unplayed games scheduled on `currentDay` (optionally stopping if user has a game today)
 * - Heals active injuries by 1 day
 * - Runs occasional AI trades & GM Inbox decision events & checks Play-In / Playoff / Offseason transitions
 */
export function advanceOneDay(state: FranchiseState, stopForUserGame = false): FranchiseState {
  if (state.phase !== 'regular_season' && state.phase !== 'play_in' && state.phase !== 'playoffs') {
    return state;
  }

  let cur = state;

  // Check if user has an unplayed game today and caller wants to pause for user choice
  if (stopForUserGame && getUserGameToday(cur)) {
    return cur;
  }

  // Simulate all unplayed games scheduled on or before cur.currentDay
  const todaysGames = cur.schedule.filter((g) => !g.played && g.day <= cur.currentDay);
  for (const g of todaysGames) {
    cur = simSingleScheduledGame(cur, g.id);
    // If phase transitioned out of playable season (e.g. finals ended), return immediately!
    if (cur.phase === 'offseason_awards') return cur;
  }

  // Heal active injuries by 1 day & notify when user players recover
  const recoveredNews: LeagueNewsItem[] = [];
  const nextPlayers = cur.players.map((p) => {
    if (!p.injury) return p;
    const rem = p.injury.daysRemaining - 1;
    if (rem <= 0) {
      if (p.teamId === cur.userTeamId) {
        recoveredNews.push({
          id: `heal-${cur.currentDay}-${p.id}`,
          day: cur.currentDay + 1,
          dateStr: formatSeasonDate(cur.seasonYear, cur.currentDay + 1),
          category: 'injury',
          headline: `💚 İYİLEŞTİ: ${p.name} sakatlıktan döndü ve maç kadrosunda!`,
          teamIds: [cur.userTeamId],
          important: true,
        });
      }
      return { ...p, injury: null };
    }
    return { ...p, injury: { ...p.injury, daysRemaining: rem } };
  });

  // Accumulate regular-season training days for the active trainingFocus (closes last-day switching exploit!)
  const nextTrainingDays =
    cur.phase === 'regular_season'
      ? {
          ...(cur.trainingDaysByFocus ?? {}),
          [cur.trainingFocus]: ((cur.trainingDaysByFocus ?? {})[cur.trainingFocus] ?? 0) + 1,
        }
      : cur.trainingDaysByFocus;

  cur = {
    ...cur,
    players: nextPlayers,
    trainingDaysByFocus: nextTrainingDays,
    news: recoveredNews.length > 0 ? [...recoveredNews, ...cur.news].slice(0, 120) : cur.news,
  };

  // Check if Regular Season is 100% finished -> trigger Play-In!
  if (cur.phase === 'regular_season') {
    const anyUnplayedReg = cur.schedule.some((g) => g.stage === 'regular' && !g.played);
    if (!anyUnplayedReg) {
      return initPlayInTournament(cur);
    }
    cur = maybeRunAiLeagueTrade(cur);
    cur = maybeGenerateInboxEvents(cur);
  }

  // Advance calendar day by 1
  const nextDay = cur.currentDay + 1;
  return {
    ...cur,
    currentDay: nextDay,
    updatedAt: Date.now(),
  };
}

/** Advances league day-by-day until the user has an unplayed game today (or phase changes) */
export function simToNextUserGame(state: FranchiseState): FranchiseState {
  let cur = state;
  const startPhase = cur.phase;
  // If user already has an unplayed game today, stay here; otherwise advance until next user game!
  let safety = 0;
  while (safety < 240) {
    if (cur.phase !== startPhase && (cur.phase === 'offseason_awards' || cur.phase === 'play_in' || cur.phase === 'playoffs')) {
      break;
    }
    if (getUserGameToday(cur)) break;
    const next = advanceOneDay(cur, false);
    if (next.currentDay === cur.currentDay && next.phase === cur.phase) break;
    cur = next;
    safety++;
  }
  return cur;
}

/** Simulates N calendar days (including user games) */
export function simDays(state: FranchiseState, days: number): FranchiseState {
  let cur = state;
  for (let i = 0; i < days; i++) {
    if (cur.phase !== 'regular_season' && cur.phase !== 'play_in' && cur.phase !== 'playoffs') break;
    cur = advanceOneDay(cur, false);
  }
  return cur;
}

/** Fast-forwards to Trade Deadline, Play-In/Playoffs, or Offseason Awards */
export function simToMilestone(
  state: FranchiseState,
  target: 'trade_deadline' | 'postseason' | 'offseason',
): FranchiseState {
  let cur = state;
  let safety = 0;
  while (safety < 280) {
    if (target === 'trade_deadline') {
      if (cur.phase !== 'regular_season' || cur.currentDay >= cur.tradeDeadlineDay) break;
    } else if (target === 'postseason') {
      if (cur.phase !== 'regular_season') break;
    } else if (target === 'offseason') {
      if (cur.phase === 'offseason_awards' || cur.phase === 'offseason_draft' || cur.phase === 'offseason_free_agency') {
        break;
      }
    }
    const next = advanceOneDay(cur, false);
    if (next.currentDay === cur.currentDay && next.phase === cur.phase) break;
    cur = next;
    safety++;
  }
  return cur;
}

/**
 * Waives a player from the user's roster to open a roster spot (e.g., at 20/20 roster limit).
 * Authentic NBA CBA Anti-Cheese: their guaranteed current-season salary stays as Dead Cap for this season!
 */
export function waivePlayerFromRoster(
  state: FranchiseState,
  playerId: string,
): { state: FranchiseState; ok: boolean; message: string } {
  const target = state.players.find((p) => p.id === playerId && p.teamId === state.userTeamId);
  if (!target) {
    return { state, ok: false, message: 'Oyuncu kadronda bulunamadı.' };
  }
  const userRoster = state.players.filter((p) => p.teamId === state.userTeamId);
  if (userRoster.length <= NBA_CBA.MIN_ROSTER) {
    return {
      state,
      ok: false,
      message: `Kadronda en az ${NBA_CBA.MIN_ROSTER} oyuncu bulunmalıdır (şu an ${userRoster.length}).`,
    };
  }

  const nextPlayers = state.players.filter((p) => p.id !== playerId);
  const waivedFa: FranchisePlayer = {
    ...target,
    teamId: 'FA',
    morale: Math.max(45, target.morale - 15),
    yearsWithTeam: 0,
  };
  const nextFreeAgents = [waivedFa, ...state.freeAgents].sort((a, b) => b.ovr - a.ovr);

  const nextFaMarket = { ...state.faMarket };
  if (state.phase === 'offseason_free_agency') {
    nextFaMarket[target.id] = {
      playerId: target.id,
      askingSalaryM: NBA_CBA.VET_MIN_M,
      askingYears: 1,
      isBirdRightsForUser: false,
      formerTeamId: 'FA',
      rejectedByUserOffer: true, // Waived player won't immediately re-sign with the team that cut them!
    };
  }

  const nextStarters = state.customStarterIds.filter((id) => id !== playerId);
  const remainingSorted = nextPlayers.filter((p) => p.teamId === state.userTeamId).sort((a, b) => b.ovr - a.ovr);
  const nextTactics: CoachTactics = {
    ...state.userTactics,
    primaryOptionId:
      state.userTactics.primaryOptionId === playerId ? (remainingSorted[0]?.id ?? null) : state.userTactics.primaryOptionId,
    secondaryOptionId:
      state.userTactics.secondaryOptionId === playerId ? (remainingSorted[1]?.id ?? null) : state.userTactics.secondaryOptionId,
  };

  const addedDeadCap = Math.round(((state.userDeadCapM ?? 0) + target.salaryM) * 10) / 10;
  const userTeam = state.teams.find((t) => t.id === state.userTeamId);
  const nextNews: LeagueNewsItem[] = [
    {
      id: `waive-${state.seasonYear}-${state.currentDay}-${playerId}`,
      day: state.currentDay,
      dateStr: formatSeasonDate(state.seasonYear, state.currentDay),
      category: 'fa' as const,
      headline: `✂️ SERBEST BIRAKILDI (WAIVE): ${userTeam?.abbrev} — ${target.name} (${target.ovr} OVR)`,
      detail: `Kadro kontenjanı açıldı (${userRoster.length - 1}/${NBA_CBA.MAX_ROSTER}). $${target.salaryM}M garanti maaş bu sezon Dead Cap olarak kalır.`,
      teamIds: [state.userTeamId],
      important: true,
    },
    ...state.news,
  ].slice(0, 120);

  return {
    state: {
      ...state,
      players: nextPlayers,
      freeAgents: nextFreeAgents,
      faMarket: nextFaMarket,
      customStarterIds: nextStarters,
      userTactics: nextTactics,
      userDeadCapM: addedDeadCap,
      news: nextNews,
      updatedAt: Date.now(),
    },
    ok: true,
    message: `${target.name} serbest bırakıldı (Waive). Kadro: ${userRoster.length - 1}/${NBA_CBA.MAX_ROSTER} (Bu sezon $${target.salaryM}M Dead Cap).`,
  };
}

export function getFranchiseSummary(state: FranchiseState): FranchiseSummaryMeta {
  const team = state.teams.find((t) => t.id === state.userTeamId) ?? state.teams[0];
  const st = state.standings[state.userTeamId];
  return {
    id: state.id,
    name: state.name,
    userTeamId: team.id,
    userTeamName: team.fullName,
    userTeamAbbrev: team.abbrev,
    primaryColor: team.primaryColor,
    seasonYear: state.seasonYear,
    phase: state.phase,
    wins: st?.wins ?? 0,
    losses: st?.losses ?? 0,
    currentDateStr: formatSeasonDate(state.seasonYear, state.currentDay),
    updatedAt: state.updatedAt,
  };
}
