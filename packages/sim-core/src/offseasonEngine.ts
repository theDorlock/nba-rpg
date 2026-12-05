import { SeededRng } from './rng';
import { formatSeasonDate, generateRegularSeasonSchedule } from './scheduleGenerator';
import { deriveTeamTactics } from './tacticModifiers';
import { getTeamCapSummary, getTeamStrategyProfile } from './tradeEngine';
import {
  NBA_CBA,
  type DraftPick,
  type DraftPickSlot,
  type DraftProspectItem,
  type FranchisePlayer,
  type FranchiseState,
  type FreeAgentOfferStatus,
  type GmGradeLetter,
  type GmJobOffer,
  type OwnerExpectation,
  type OwnerGoalKind,
  type PlayerSeasonStats,
  type ProgressionReportEntry,
  type ProspectRiskTag,
  type SeasonAwards,
  type TeamStanding,
} from './franchiseTypes';
import type { BadgeId, PlayerStats, PlayerTendencies, Position } from './types';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const PROC_FIRST_NAMES = [
  'Marcus', 'Jalen', 'Caleb', 'Devon', 'Malik', 'Isaiah', 'Trey', 'Darius', 'Kobe', 'Jordan',
  'Luka', 'Nikola', 'Matas', 'Victor', 'Alperen', 'Kerem', 'Emre', 'Bora', 'Ege', 'Cem',
  'Cameron', 'Bryce', 'Xavier', 'Noah', 'Elijah', 'Micah', 'Aiden', 'Soren', 'Hugo', 'Mateo',
  'Jayden', 'Keegan', 'Tari', 'Amen', 'Ausar', 'Scoot', 'Shaedon', 'Bennedict', 'Onyeka', 'Jaden',
];

const PROC_LAST_NAMES = [
  'Carter', 'Brooks', 'Reed', 'Hayes', 'Grant', 'Simmons', 'Vance', 'Ellis', 'Foster', 'Cole',
  'Petrovic', 'Kovac', 'Yılmaz', 'Demir', 'Kaya', 'Şahin', 'Diallo', 'Okoro', 'Ndiaye', 'Sarr',
  'Harper', 'Bailey', 'Flagg', 'Edgecombe', 'Boozer', 'Dybantsa', 'Peterson', 'Cenac', 'Ament', 'Quaintance',
  'Mercer', 'Monroe', 'Thornton', 'Caldwell', 'Bennett', 'Holloway', 'Pritchard', 'Hendricks', 'Whitmore', 'Bufkin',
];

const PROC_COLLEGES = [
  'Duke', 'Kentucky', 'Kansas', 'North Carolina', 'UConn', 'Gonzaga', 'Arizona', 'UCLA',
  'Baylor', 'Houston', 'Tennessee', 'Auburn', 'Arkansas', 'Michigan State', 'G League Ignite',
  'Anadolu Efes (TR)', 'Real Madrid (ESP)', 'Mega Basket (SRB)', 'ASVEL (FRA)', 'NBL Next Stars (AUS)',
];

/** Converts a DraftProspectItem into a complete 24-attribute NBA FranchisePlayer */
export function buildPlayerFromProspect(
  prospect: DraftProspectItem,
  teamId: string,
  pickNumber: number,
  seasonYear: number,
  rng: SeededRng,
): FranchisePlayer {
  const ovr = clamp(prospect.ovr, 58, 86);
  const baseVal = ovr - 4;
  const jitter = () => rng.int(-6, 6);

  const stats: PlayerStats = {
    layup: clamp(baseVal + jitter(), 42, 92),
    dunk: clamp(baseVal - 3 + jitter(), 38, 92),
    floater: clamp(baseVal - 2 + jitter(), 40, 90),
    midRange: clamp(baseVal - 2 + jitter(), 40, 90),
    postControl: clamp(baseVal - 10 + jitter(), 35, 88),
    cornerThree: clamp(baseVal - 2 + jitter(), 38, 90),
    topThree: clamp(baseVal - 4 + jitter(), 36, 90),
    ballHandle: clamp(baseVal - 6 + jitter(), 38, 90),
    passAccuracy: clamp(baseVal - 5 + jitter(), 40, 90),
    passVision: clamp(baseVal - 6 + jitter(), 38, 90),
    offensiveIQ: clamp(baseVal - 3 + jitter(), 45, 92),
    drawFoul: clamp(baseVal - 4 + jitter(), 42, 90),
    perimeterDefense: clamp(baseVal - 4 + jitter(), 40, 90),
    interiorDefense: clamp(baseVal - 8 + jitter(), 36, 90),
    steal: clamp(baseVal - 6 + jitter(), 38, 88),
    block: clamp(baseVal - 12 + jitter(), 32, 90),
    defensiveIQ: clamp(baseVal - 4 + jitter(), 44, 90),
    rebounding: clamp(baseVal - 6 + jitter(), 38, 92),
    speed: clamp(baseVal + 4 + jitter(), 52, 94),
    agility: clamp(baseVal + 3 + jitter(), 50, 94),
    vertical: clamp(baseVal + 3 + jitter(), 50, 95),
    strength: clamp(baseVal - 4 + jitter(), 46, 92),
    stamina: clamp(78 + rng.int(-5, 10), 68, 92),
    durability: clamp(80 + rng.int(-8, 12), 62, 94),
  };

  // Position shaping
  if (prospect.pos === 'PG') {
    stats.ballHandle = clamp(stats.ballHandle + 11, 55, 94);
    stats.passAccuracy = clamp(stats.passAccuracy + 10, 55, 94);
    stats.passVision = clamp(stats.passVision + 11, 55, 94);
    stats.speed = clamp(stats.speed + 6, 65, 96);
    stats.interiorDefense = clamp(stats.interiorDefense - 12, 34, 72);
    stats.block = clamp(stats.block - 14, 28, 65);
    stats.rebounding = clamp(stats.rebounding - 10, 36, 74);
  } else if (prospect.pos === 'SG') {
    stats.topThree = clamp(stats.topThree + 7, 52, 94);
    stats.cornerThree = clamp(stats.cornerThree + 8, 54, 94);
    stats.perimeterDefense = clamp(stats.perimeterDefense + 5, 50, 92);
    stats.block = clamp(stats.block - 8, 32, 74);
  } else if (prospect.pos === 'SF') {
    stats.dunk = clamp(stats.dunk + 5, 52, 94);
    stats.perimeterDefense = clamp(stats.perimeterDefense + 5, 50, 92);
    stats.rebounding = clamp(stats.rebounding + 3, 48, 86);
  } else if (prospect.pos === 'PF') {
    stats.interiorDefense = clamp(stats.interiorDefense + 10, 52, 93);
    stats.rebounding = clamp(stats.rebounding + 12, 56, 94);
    stats.strength = clamp(stats.strength + 9, 58, 94);
    stats.block = clamp(stats.block + 10, 50, 92);
    stats.ballHandle = clamp(stats.ballHandle - 10, 38, 78);
  } else {
    stats.interiorDefense = clamp(stats.interiorDefense + 15, 58, 95);
    stats.rebounding = clamp(stats.rebounding + 16, 62, 96);
    stats.block = clamp(stats.block + 16, 56, 95);
    stats.strength = clamp(stats.strength + 13, 64, 96);
    stats.postControl = clamp(stats.postControl + 12, 54, 92);
    stats.speed = clamp(stats.speed - 10, 46, 80);
    stats.ballHandle = clamp(stats.ballHandle - 16, 32, 68);
  }

  const tendenciesByPos: Record<Position, PlayerTendencies> = {
    PG: { pnrHandler: 32, pnrRoller: 2, iso: 16, spotUp: 16, postUp: 2, offScreen: 8, cut: 9, transition: 15 },
    SG: { pnrHandler: 16, pnrRoller: 2, iso: 14, spotUp: 26, postUp: 3, offScreen: 17, cut: 10, transition: 12 },
    SF: { pnrHandler: 10, pnrRoller: 6, iso: 14, spotUp: 25, postUp: 6, offScreen: 11, cut: 14, transition: 14 },
    PF: { pnrHandler: 5, pnrRoller: 22, iso: 8, spotUp: 20, postUp: 15, offScreen: 4, cut: 16, transition: 10 },
    C: { pnrHandler: 2, pnrRoller: 32, iso: 4, spotUp: 8, postUp: 24, offScreen: 2, cut: 18, transition: 10 },
  };

  const badges: BadgeId[] = [];
  if (stats.topThree >= 82 || stats.cornerThree >= 83) badges.push('catchAndShoot');
  if (stats.dunk >= 84 && stats.vertical >= 84) badges.push('posterizer');
  if (stats.passVision >= 82) badges.push('floorGeneral');
  if (stats.perimeterDefense >= 82) badges.push('perimeterLockdown');
  if (stats.block >= 82 && stats.interiorDefense >= 82) badges.push('rimProtector');

  // Authentic rookie scale salary ($12.5M #1 down to $2.0M 2nd round)
  const salaryM =
    pickNumber <= 30
      ? round1(Math.max(2.6, 12.6 - (pickNumber - 1) * 0.34))
      : round1(Math.max(1.8, 2.5 - (pickNumber - 31) * 0.02));
  const contractYears = pickNumber <= 30 ? 4 : 3;

  const parts = prospect.name.trim().split(/\s+/);
  const shortName = (parts[parts.length - 1] || prospect.name).slice(0, 12);

  return {
    id: `rookie-${seasonYear + 1}-${pickNumber}-${rng.int(100, 999)}`,
    name: prospect.name,
    shortName,
    teamId,
    pos: prospect.pos,
    jersey: rng.int(0, 55),
    age: prospect.age,
    heightIn: prospect.heightIn,
    weightLbs: prospect.weightLbs,
    ovr,
    freeThrow: clamp(70 + (prospect.pos === 'C' ? -8 : 4) + rng.int(-6, 10), 54, 90),
    salaryM,
    contractExp: seasonYear + 1 + contractYears,
    stats,
    tendencies: tendenciesByPos[prospect.pos],
    badges,
    morale: 84,
    injury: null,
    potential: clamp(prospect.potential, ovr + 3, 97),
    yearsWithTeam: 0,
  };
}

/** Computes Season Awards (MVP, DPOY, 6MOY, ROY, MIP, Finals MVP) */
export function computeSeasonAwards(
  state: FranchiseState,
  championTeamId: string,
  runnerUpTeamId: string,
): SeasonAwards {
  const allPlayers = state.players;
  const stats = state.playerStats;
  const pStats = state.playoffStats;

  const winPctOf = (teamId: string) => {
    const st = state.standings[teamId];
    if (!st || st.wins + st.losses === 0) return 0.5;
    return st.wins / (st.wins + st.losses);
  };

  const summaryOf = (st: PlayerSeasonStats): string => {
    const gp = Math.max(1, st.gp);
    return `${(st.pts / gp).toFixed(1)}S • ${(st.reb / gp).toFixed(1)}R • ${(st.ast / gp).toFixed(1)}A`;
  };

  // MVP
  let mvpEntry: SeasonAwards['mvp'] = null;
  let bestMvpScore = -1;
  for (const p of allPlayers) {
    const st = stats[p.id];
    if (!st || st.gp < 45) continue;
    const ppg = st.pts / st.gp;
    const rpg = st.reb / st.gp;
    const apg = st.ast / st.gp;
    const spg = st.stl / st.gp;
    const bpg = st.blk / st.gp;
    const wp = winPctOf(p.teamId);
    const score = (ppg * 1.15 + rpg * 0.55 + apg * 0.85 + spg * 1.4 + bpg * 1.1) * (0.68 + wp * 0.55);
    if (score > bestMvpScore) {
      bestMvpScore = score;
      mvpEntry = { playerId: p.id, name: p.name, teamId: p.teamId, summary: summaryOf(st) };
    }
  }

  // DPOY
  let dpoyEntry: SeasonAwards['dpoy'] = null;
  let bestDpoy = -1;
  for (const p of allPlayers) {
    const st = stats[p.id];
    if (!st || st.gp < 45) continue;
    const spg = st.stl / st.gp;
    const bpg = st.blk / st.gp;
    const rpg = st.reb / st.gp;
    const defRating = (p.stats.perimeterDefense + p.stats.interiorDefense + p.stats.defensiveIQ) / 3;
    const score = spg * 6.5 + bpg * 7.2 + rpg * 0.4 + defRating * 0.14 + winPctOf(p.teamId) * 5;
    if (score > bestDpoy) {
      bestDpoy = score;
      dpoyEntry = {
        playerId: p.id,
        name: p.name,
        teamId: p.teamId,
        summary: `${(st.reb / st.gp).toFixed(1)}R • ${(st.stl / st.gp).toFixed(1)}TÇ • ${(st.blk / st.gp).toFixed(1)}BLK`,
      };
    }
  }

  // 6MOY (started <= 35% of games played)
  let sixthEntry: SeasonAwards['sixthMan'] = null;
  let best6 = -1;
  for (const p of allPlayers) {
    const st = stats[p.id];
    if (!st || st.gp < 40 || st.gs / st.gp > 0.35) continue;
    const ppg = st.pts / st.gp;
    const rpg = st.reb / st.gp;
    const apg = st.ast / st.gp;
    const score = ppg * 1.2 + rpg * 0.45 + apg * 0.7 + winPctOf(p.teamId) * 4;
    if (score > best6) {
      best6 = score;
      sixthEntry = { playerId: p.id, name: p.name, teamId: p.teamId, summary: summaryOf(st) };
    }
  }

  // ROY (age <= 20 or rookie id)
  let royEntry: SeasonAwards['roy'] = null;
  let bestRoy = -1;
  for (const p of allPlayers) {
    const st = stats[p.id];
    if (!st || st.gp < 30) continue;
    const isRookie = p.age <= 20 || p.id.startsWith(`rookie-${state.seasonYear}-`);
    if (!isRookie) continue;
    const score = (st.pts / st.gp) * 1.15 + (st.reb / st.gp) * 0.5 + (st.ast / st.gp) * 0.75;
    if (score > bestRoy) {
      bestRoy = score;
      royEntry = { playerId: p.id, name: p.name, teamId: p.teamId, summary: summaryOf(st) };
    }
  }

  // MIP (breakout rising players — excludes already-established 86+ OVR superstars)
  let mipEntry: SeasonAwards['mip'] = null;
  let bestMip = -1;
  for (const p of allPlayers) {
    const st = stats[p.id];
    const startOvr = state.seasonStartOvr[p.id] ?? p.ovr;
    if (!st || st.gp < 45 || p.age < 21 || p.age > 27 || startOvr > 85) continue;
    const growth = Math.max(0, p.ovr - startOvr);
    const ppg = st.pts / st.gp;
    const score = growth * 6 + (ppg >= 13 ? (ppg - 10) * 0.85 : 0) + (st.ast / st.gp) * 0.4;
    if (score > bestMip) {
      bestMip = score;
      mipEntry = { playerId: p.id, name: p.name, teamId: p.teamId, summary: summaryOf(st) };
    }
  }

  // Finals MVP (top playoff performer on champion team)
  let fmvpEntry: SeasonAwards['finalsMvp'] = null;
  let bestFmvp = -1;
  for (const p of allPlayers.filter((x) => x.teamId === championTeamId)) {
    const st = pStats[p.id] ?? stats[p.id];
    if (!st || st.gp === 0) continue;
    const score = (st.pts / st.gp) * 1.2 + (st.reb / st.gp) * 0.55 + (st.ast / st.gp) * 0.8 + p.ovr * 0.15;
    if (score > bestFmvp) {
      bestFmvp = score;
      fmvpEntry = { playerId: p.id, name: p.name, teamId: p.teamId, summary: summaryOf(st) };
    }
  }

  return {
    seasonYear: state.seasonYear,
    championTeamId,
    runnerUpTeamId,
    finalsMvp: fmvpEntry,
    mvp: mvpEntry,
    dpoy: dpoyEntry,
    sixthMan: sixthEntry,
    roy: royEntry,
    mip: mipEntry,
  };
}

/** Runs Offseason Player Aging, Progression, Training Boosts & Retirements */
export function runOffseasonProgression(state: FranchiseState): {
  players: FranchisePlayer[];
  freeAgents: FranchisePlayer[];
  report: ProgressionReportEntry[];
} {
  const rng = new SeededRng(state.seed + state.seasonYear * 7919);
  const report: ProgressionReportEntry[] = [];

  // Cumulative season training share (closes the last-day youth_dev switching exploit!)
  const trackedDays = state.trainingDaysByFocus ?? {};
  const totalTrackedDays = Object.values(trackedDays).reduce((s, v) => s + (v ?? 0), 0);
  const focusShare = (f: typeof state.trainingFocus): number => {
    if (totalTrackedDays >= 10) return (trackedDays[f] ?? 0) / totalTrackedDays;
    return state.trainingFocus === f ? 1 : 0;
  };
  const youthShare = focusShare('youth_dev');
  const shootShare = focusShare('shooting');
  const defShare = focusShare('defense');
  const condShare = focusShare('conditioning');

  const evolvePlayer = (p: FranchisePlayer): FranchisePlayer | null => {
    const nextAge = p.age + 1;
    const isUserTeam = p.teamId === state.userTeamId;
    const st = state.playerStats[p.id];
    const mpg = st && st.gp > 0 ? st.minSec / 60 / st.gp : 8;

    // Retirement check for 36+ veterans
    const retireProb =
      nextAge >= 42 ? 0.92 : nextAge >= 40 ? 0.65 : nextAge >= 38 ? 0.36 : nextAge >= 36 && p.ovr < 75 ? 0.22 : 0;
    if (retireProb > 0 && rng.chance(retireProb)) {
      report.push({
        playerId: p.id,
        name: p.name,
        teamId: p.teamId,
        pos: p.pos,
        age: nextAge,
        oldOvr: p.ovr,
        newOvr: p.ovr,
        delta: 0,
        retired: true,
        note: 'Emekli oldu 🏀',
      });
      return null;
    }

    let delta = 0;
    if (nextAge <= 23) {
      const gap = Math.max(0, p.potential - p.ovr);
      const baseGrow = Math.min(gap, rng.int(1, 4) + (mpg >= 22 ? 1 : 0));
      const youthBoost =
        isUserTeam && youthShare >= 0.65
          ? rng.int(1, 2)
          : isUserTeam && youthShare >= 0.35
            ? 1
            : 0;
      delta = Math.min(gap, baseGrow + youthBoost);
    } else if (nextAge <= 26) {
      const gap = Math.max(0, p.potential - p.ovr);
      delta = gap > 0 ? rng.int(0, Math.min(3, gap)) : rng.int(-1, 1);
    } else if (nextAge <= 30) {
      delta = rng.int(-1, 1);
    } else if (nextAge <= 33) {
      delta = rng.int(-2, 0);
    } else if (nextAge <= 36) {
      delta = rng.int(-4, -1);
    } else {
      delta = rng.int(-5, -2);
    }

    const newOvr = clamp(p.ovr + delta, 56, 98);
    const actualDelta = newOvr - p.ovr;

    // Update individual 24 stats accordingly
    const nextStats: PlayerStats = { ...p.stats };
    const skillDelta = actualDelta;
    const physDelta = nextAge >= 31 ? Math.min(-1, actualDelta - 1) : actualDelta;

    for (const k of Object.keys(nextStats) as Array<keyof PlayerStats>) {
      const isPhys = k === 'speed' || k === 'agility' || k === 'vertical' || k === 'stamina';
      const isShoot = k === 'cornerThree' || k === 'topThree' || k === 'midRange';
      const isDef = k === 'perimeterDefense' || k === 'interiorDefense' || k === 'defensiveIQ' || k === 'rebounding';
      let extra = 0;
      if (isUserTeam && isShoot) extra += shootShare >= 0.55 ? 2 : shootShare >= 0.30 ? 1 : 0;
      if (isUserTeam && isDef) extra += defShare >= 0.55 ? 2 : defShare >= 0.30 ? 1 : 0;
      if (isUserTeam && isPhys && condShare >= 0.45) extra += 1;
      nextStats[k] = clamp(nextStats[k] + (isPhys ? physDelta : skillDelta) + extra, 30, 99);
    }

    const note =
      actualDelta >= 3
        ? 'Büyük sıçrama! 🔥'
        : actualDelta > 0
          ? 'Gelişim gösterdi ↗'
          : actualDelta <= -3
            ? 'Yaşlanma etkisi ↘'
            : actualDelta < 0
              ? 'Hafif düşüş'
              : 'Formunu korudu';

    if (isUserTeam || Math.abs(actualDelta) >= 3) {
      report.push({
        playerId: p.id,
        name: p.name,
        teamId: p.teamId,
        pos: p.pos,
        age: nextAge,
        oldOvr: p.ovr,
        newOvr,
        delta: actualDelta,
        retired: false,
        note,
      });
    }

    return {
      ...p,
      age: nextAge,
      ovr: newOvr,
      potential: Math.max(newOvr, p.potential),
      stats: nextStats,
      injury: null, // Heal all injuries over the summer
      morale: clamp(p.morale + 5, 55, 92),
      yearsWithTeam: p.yearsWithTeam + 1,
    };
  };

  const nextPlayers: FranchisePlayer[] = [];
  for (const p of state.players) {
    const evolved = evolvePlayer(p);
    if (evolved) nextPlayers.push(evolved);
  }
  const nextFAs: FranchisePlayer[] = [];
  for (const p of state.freeAgents) {
    const evolved = evolvePlayer(p);
    if (evolved && evolved.ovr >= 64) nextFAs.push(evolved);
  }

  report.sort((a, b) => {
    const aUser = a.teamId === state.userTeamId ? 1 : 0;
    const bUser = b.teamId === state.userTeamId ? 1 : 0;
    if (aUser !== bUser) return bUser - aUser;
    return Math.abs(b.delta) - Math.abs(a.delta);
  });

  return { players: nextPlayers, freeAgents: nextFAs, report };
}

const SCOUT_STRENGTHS_BY_POS: Record<Position, string[]> = {
  PG: ['Elit Pick & Roll Oyun Görüşü', 'Hızlı İlk Adım & Çembere Atak', 'Üst Düzey Top Baskısı & Çalma', 'Dış Şut & Spacing Tehdidi'],
  SG: ['Catch & Shoot Üçlük Keskinliği', '3&D Kanat Savunma Çok Yönlülüğü', 'Orta Mesafe & Kendi Şutunu Yaratma', 'Geçiş Hücumu Patlayıcılığı'],
  SF: ['İki Yönlü Kanat Fiziği', 'Switch Savunmasında 1-4 Tutabilme', 'Keskin Köşe Üçlüğü & Kat', 'İkincil Oyun Kurucu Vizyonu'],
  PF: ['Stretch-4 Dış Şut & Ribaund', 'Yardım Savunması & Blok Zamanlaması', 'Pota Altı Fiziksel Sertlik', 'Modern Small-Ball 5 Potansiyeli'],
  C: ['Elit Çember Koruma & Blok', 'Hücum Ribaundu & PnR Devrilme', 'Alçak Post Ayak Oyunları & Pas', 'Mobil Pick & Roll Drop Savunması'],
};

/**
 * Generates the season's 68-prospect Draft Class on Day 1 with Scouting Fog of War:
 * Unscouted prospects show realistic Mock Draft uncertainty ranges (`scoutOvrMin..Max`),
 * hiding sleepers (`steal`) and overhyped risks (`bust_risk`) until scouted!
 */
export function generateSeasonDraftClass(
  remainingProspectPool: FranchiseState['remainingProspectPool'],
  draftYear: number,
  seed: number,
): { draftClass: DraftProspectItem[]; leftoverPool: FranchiseState['remainingProspectPool'] } {
  const rng = new SeededRng(seed + draftYear * 4219);
  const realMatching = remainingProspectPool.filter((p) => p.draftYear === draftYear);
  const leftoverPool = remainingProspectPool.filter((p) => p.draftYear !== draftYear);

  const archetypes: Record<Position, string[]> = {
    PG: ['Oyun Kurucu', 'Skorer Guard', 'İki Yönlü Guard'],
    SG: ['Keskin Şutör', '3&D Kanat', 'Patlayıcı Skorer'],
    SF: ['İki Yönlü Forvet', 'Atletik Kanat', 'Point Forward'],
    PF: ['Stretch 4', 'Pota Altı Güç', 'Çok Yönlü Uzun'],
    C: ['Çember Koruyucu', 'Modern Pivot', 'Post Canavarı'],
  };

  const attachFogOfWar = (base: DraftProspectItem): DraftProspectItem => {
    const roll = rng.next();
    let riserTag: ProspectRiskTag = 'safe';
    let trueOvr = base.ovr;
    let truePot = base.potential;
    let mockBias = 0;

    if (roll < 0.16) {
      // Hidden gem / sleeper: slightly undervalued on public mock boards!
      riserTag = 'steal';
      trueOvr = clamp(base.ovr + rng.int(2, 4), 62, 84);
      truePot = clamp(base.potential + rng.int(2, 5), trueOvr + 5, 97);
      mockBias = -rng.int(2, 4);
    } else if (roll < 0.30) {
      // Overhyped bust risk: looks better on mock board than true floor!
      riserTag = 'bust_risk';
      trueOvr = clamp(base.ovr - rng.int(2, 4), 59, 80);
      truePot = clamp(base.potential - rng.int(3, 6), trueOvr + 3, 91);
      mockBias = rng.int(2, 4);
    } else if (roll < 0.48) {
      riserTag = 'boom_bust';
      mockBias = rng.int(-2, 2);
    }

    const perceivedOvr = clamp(trueOvr + mockBias, 58, 84);
    const perceivedPot = clamp(truePot + mockBias, perceivedOvr + 3, 97);
    const ovrSpread = rng.int(4, 6);
    const potSpread = rng.int(5, 8);

    return {
      ...base,
      ovr: trueOvr,
      potential: truePot,
      scoutedLevel: 0,
      scoutOvrMin: clamp(perceivedOvr - ovrSpread, 55, 86),
      scoutOvrMax: clamp(perceivedOvr + ovrSpread, 62, 92),
      scoutPotMin: clamp(perceivedPot - potSpread, 62, 94),
      scoutPotMax: clamp(perceivedPot + potSpread, 70, 99),
      riserTag,
      strengthsNote: rng.pick(SCOUT_STRENGTHS_BY_POS[base.pos]),
    };
  };

  const rawList: DraftProspectItem[] = realMatching.map((p, idx) => {
    const scaledOvr = clamp(Math.round(p.ovr + 14 - Math.min(10, idx * 0.14)), 62, 82);
    const pot = clamp(scaledOvr + rng.int(7, 17), scaledOvr + 4, 96);
    return attachFogOfWar({
      id: `prospect-${draftYear}-real-${idx}`,
      name: p.name,
      pos: p.pos,
      draftYear,
      age: p.age,
      heightIn: p.heightIn,
      weightLbs: p.weightLbs,
      ovr: scaledOvr,
      potential: pot,
      college: p.college || 'NCAA',
      archetypeLabel: rng.pick(archetypes[p.pos]),
    });
  });

  // Top up to 68 prospects for 2 full rounds + extras
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const usedNames = new Set(rawList.map((p) => p.name));
  while (rawList.length < 68) {
    const pos = rng.pick(positions);
    let name = `${rng.pick(PROC_FIRST_NAMES)} ${rng.pick(PROC_LAST_NAMES)}`;
    let guard = 0;
    while (usedNames.has(name) && guard < 20) {
      name = `${rng.pick(PROC_FIRST_NAMES)} ${rng.pick(PROC_LAST_NAMES)}`;
      guard++;
    }
    usedNames.add(name);
    const rankFactor = rawList.length;
    const ovr = clamp(Math.round(79 - rankFactor * 0.24 + rng.range(-3, 3)), 60, 81);
    const pot = clamp(ovr + rng.int(6, 16), ovr + 4, 95);
    const hBase = pos === 'PG' ? 74 : pos === 'SG' ? 77 : pos === 'SF' ? 79 : pos === 'PF' ? 81 : 84;
    const wBase = pos === 'PG' ? 190 : pos === 'SG' ? 205 : pos === 'SF' ? 220 : pos === 'PF' ? 236 : 252;
    rawList.push(
      attachFogOfWar({
        id: `prospect-${draftYear}-gen-${rawList.length}`,
        name,
        pos,
        draftYear,
        age: rng.int(19, 22),
        heightIn: hBase + rng.int(-2, 2),
        weightLbs: wBase + rng.int(-12, 14),
        ovr,
        potential: pot,
        college: rng.pick(PROC_COLLEGES),
        archetypeLabel: rng.pick(archetypes[pos]),
      }),
    );
  }

  // Sort by PUBLIC Mock Draft consensus (midpoints of scout ranges), so true steals & busts stay hidden until scouted!
  rawList.sort((a, b) => {
    const aMid = ((a.scoutOvrMin ?? a.ovr) + (a.scoutOvrMax ?? a.ovr)) * 0.275 + ((a.scoutPotMin ?? a.potential) + (a.scoutPotMax ?? a.potential)) * 0.225;
    const bMid = ((b.scoutOvrMin ?? b.ovr) + (b.scoutOvrMax ?? b.ovr)) * 0.275 + ((b.scoutPotMin ?? b.potential) + (b.scoutPotMax ?? b.potential)) * 0.225;
    return bMid - aMid;
  });

  return { draftClass: rawList, leftoverPool };
}

/**
 * Spends 1 Scouting Right to pierce the Draft Fog of War on a prospect:
 *  - Level 0 -> 1: Narrows OVR/POT range with deterministic non-zero scout skew so true rating
 *    lies inside [min, max] WITHOUT being the exact midpoint (making Level 2 truly meaningful!).
 *  - Level 1 -> 2: Full Private Workout — uncovers EXACT OVR/POT & exposes Steal/Bust risk tag!
 */
export function scoutDraftProspect(
  state: FranchiseState,
  prospectId: string,
): { state: FranchiseState; ok: boolean; message: string } {
  const left = state.scoutingPointsLeft ?? 10;
  if (left <= 0) {
    return { state, ok: false, message: 'Bu sezonki tüm Scouting haklarını (10/10) kullandın!' };
  }
  const target = state.draftClass.find((p) => p.id === prospectId && !p.draftedByTeamId);
  if (!target) {
    return { state, ok: false, message: 'Aday bulunamadı veya zaten draft edildi.' };
  }
  const curLvl = target.scoutedLevel ?? 0;
  if (curLvl >= 2) {
    return { state, ok: false, message: `${target.name} için tam rapor zaten açık.` };
  }

  const nextLvl: 1 | 2 = curLvl === 0 ? 1 : 2;
  // Seeded non-zero skew so Level-1 midpoint NEVER trivially leaks exact OVR/POT!
  const scoutRng = new SeededRng(state.seed + state.seasonYear * 733 + deterministicHash(prospectId));
  const skewChoices = [-2, -1, 1, 2];
  const ovrSkew = scoutRng.pick(skewChoices);
  const potSkew = scoutRng.pick(skewChoices);
  const l1OvrMin = clamp(Math.min(target.ovr, target.ovr + ovrSkew - 2), 55, 96);
  const l1OvrMax = clamp(Math.max(target.ovr, target.ovr + ovrSkew + 2), l1OvrMin + 3, 98);
  const l1PotMin = clamp(Math.min(target.potential, target.potential + potSkew - 3), 60, 97);
  const l1PotMax = clamp(Math.max(target.potential, target.potential + potSkew + 3), l1PotMin + 4, 99);

  const nextClass = state.draftClass.map((p) => {
    if (p.id !== prospectId) return p;
    if (nextLvl === 1) {
      return {
        ...p,
        scoutedLevel: 1 as const,
        scoutOvrMin: l1OvrMin,
        scoutOvrMax: l1OvrMax,
        scoutPotMin: l1PotMin,
        scoutPotMax: l1PotMax,
      };
    }
    return {
      ...p,
      scoutedLevel: 2 as const,
      scoutOvrMin: p.ovr,
      scoutOvrMax: p.ovr,
      scoutPotMin: p.potential,
      scoutPotMax: p.potential,
    };
  });

  const tagNote =
    nextLvl === 2
      ? target.riserTag === 'steal'
        ? ' 💎 GİZLİ CEVHER!'
        : target.riserTag === 'bust_risk'
          ? ' ⚠️ BUST RİSKİ!'
          : ''
      : '';

  return {
    state: {
      ...state,
      draftClass: nextClass,
      scoutingPointsLeft: left - 1,
      updatedAt: Date.now(),
    },
    ok: true,
    message:
      nextLvl === 1
        ? `🔍 ${target.name} gözlemlendi: ${l1OvrMin}–${l1OvrMax} OVR (${l1PotMin}–${l1PotMax} POT) • ${target.strengthsNote}`
        : `🏋️ ${target.name} Özel İdman Tamamlandı: Kesin ${target.ovr} OVR / ${target.potential} POT!${tagNote}`,
  };
}

/** Builds the Club Owner's seasonal objective & Luxury Tax budget based on team strategy profile */
export function buildOwnerExpectation(
  state: FranchiseState,
  prevConfidence = 74,
  lastGrade?: GmGradeLetter,
  lastSummary?: string,
): OwnerExpectation {
  const strategy = getTeamStrategyProfile(state, state.userTeamId);
  const cap = getTeamCapSummary(state, state.userTeamId);

  let goalKind: OwnerGoalKind;
  let goalLabel: string;
  let targetWins: number;
  let maxLuxuryTaxM: number;

  if (strategy.mode === 'contender') {
    const elitePayroll = cap.payrollM >= NBA_CBA.LUXURY_TAX_M;
    goalKind = elitePayroll ? 'title' : 'conf_finals';
    goalLabel = elitePayroll ? '🏆 NBA Şampiyonluğu (52+ Galibiyet)' : '🥇 Konferans Finali (50+ Galibiyet)';
    targetWins = elitePayroll ? 52 : 50;
    maxLuxuryTaxM = Math.max(35, Math.round(cap.luxuryTaxBillM + 15));
  } else if (strategy.mode === 'playoff') {
    goalKind = 'playoffs';
    goalLabel = '🎯 Playoff’a Kal (44+ Galibiyet)';
    targetWins = 44;
    maxLuxuryTaxM = Math.max(15, Math.round(cap.luxuryTaxBillM + 8));
  } else {
    goalKind = 'rebuild_youth';
    goalLabel = '🏗️ Genç Çekirdek İnşası (28+ G & Lüks Vergisi Altı)';
    targetWins = 28;
    maxLuxuryTaxM = 0;
  }

  return {
    seasonYear: state.seasonYear,
    goalKind,
    goalLabel,
    targetWins,
    maxLuxuryTaxM,
    confidence: clamp(prevConfidence, 0, 100),
    lastSeasonGrade: lastGrade,
    lastSeasonSummary: lastSummary,
    firedByOwner: false,
    jobOffers: undefined,
  };
}

function buildJobOffersForFiredGm(state: FranchiseState): GmJobOffer[] {
  const rng = new SeededRng(state.seed + state.seasonYear * 6151 + deterministicHash(state.userTeamId));
  const candidates = state.teams
    .filter((t) => t.id !== state.userTeamId)
    .map((t) => {
      const st = state.standings[t.id];
      const cap = getTeamCapSummary(state, t.id);
      const roster = state.players.filter((p) => p.teamId === t.id);
      const topOvr = roster.length > 0 ? Math.max(...roster.map((p) => p.ovr)) : 75;
      const strategy = getTeamStrategyProfile(state, t.id);
      return {
        team: t,
        wins: st?.wins ?? 35,
        losses: st?.losses ?? 47,
        capSpaceM: round1(Math.max(0, cap.capSpaceM)),
        topOvr,
        mode: strategy.mode,
      };
    });

  const picked: GmJobOffer[] = [];
  const usedIds = new Set<string>();

  const pickOne = (
    pool: typeof candidates,
    reason: string,
  ) => {
    const avail = pool.filter((c) => !usedIds.has(c.team.id));
    if (avail.length === 0) return;
    const chosen = rng.pick(avail.slice(0, Math.min(6, avail.length)));
    usedIds.add(chosen.team.id);
    picked.push({
      teamId: chosen.team.id,
      teamAbbrev: chosen.team.abbrev,
      teamName: chosen.team.fullName,
      primaryColor: chosen.team.primaryColor,
      reason,
      capSpaceM: chosen.capSpaceM,
      topOvr: chosen.topOvr,
      lastWins: chosen.wins,
      lastLosses: chosen.losses,
    });
  };

  // 1. Rebuilding franchise with cap space / youth project
  pickOne(
    [...candidates].filter((c) => c.mode === 'rebuilding').sort((a, b) => b.capSpaceM - a.capSpaceM || a.wins - b.wins),
    '🏗️ Yeniden Yapılanma Projesi — Genç çekirdekle sıfırdan hanedanlık kurma fırsatı.',
  );
  // 2. Playoff / bubble franchise wanting a push
  pickOne(
    [...candidates].filter((c) => c.mode === 'playoff').sort((a, b) => a.wins - b.wins),
    '🎯 Playoff Hamlesi — Takımı üst turlara taşıyacak cesur bir GM arıyorlar.',
  );
  // 3. Wildcard turnaround club (lowest wins or fresh start)
  pickOne(
    [...candidates].sort((a, b) => a.wins - b.wins),
    '⚡ Yeni Başlangıç — Yönetim kurulu acil bir kültür değişimi için seni istiyor.',
  );

  // Fallback if fewer than 3
  for (const c of candidates) {
    if (picked.length >= 3) break;
    if (usedIds.has(c.team.id)) continue;
    usedIds.add(c.team.id);
    picked.push({
      teamId: c.team.id,
      teamAbbrev: c.team.abbrev,
      teamName: c.team.fullName,
      primaryColor: c.team.primaryColor,
      reason: '💼 Yeni GM Görevi — Kulüp yeni bir vizyonla yola çıkmak istiyor.',
      capSpaceM: c.capSpaceM,
      topOvr: c.topOvr,
      lastWins: c.wins,
      lastLosses: c.losses,
    });
  }
  return picked;
}

/** Evaluates the Club Owner's End-of-Season GM Grade (A+..F), updates Board Confidence & triggers firing at <= 20% */
export function evaluateOwnerSeasonGrade(
  state: FranchiseState,
  championTeamId: string,
): OwnerExpectation {
  const cur = state.ownerExpectation ?? buildOwnerExpectation(state);
  const st = state.standings[state.userTeamId];
  const wins = st?.wins ?? 0;
  const cap = getTeamCapSummary(state, state.userTeamId);
  const userSeries = state.playoffSeries.filter(
    (s) => s.highSeedId === state.userTeamId || s.lowSeedId === state.userTeamId,
  );
  const maxRound = userSeries.length > 0 ? Math.max(...userSeries.map((s) => s.round)) : 0;
  const wonTitle = championTeamId === state.userTeamId;

  let score = 70; // 70 = B baseline
  // Win delta vs target
  score += clamp((wins - cur.targetWins) * 1.4, -22, 20);

  // Postseason goal check
  if (cur.goalKind === 'title') {
    score += wonTitle ? 26 : maxRound >= 4 ? 10 : maxRound >= 3 ? 2 : maxRound >= 2 ? -8 : -18;
  } else if (cur.goalKind === 'conf_finals') {
    score += wonTitle ? 28 : maxRound >= 3 ? 14 : maxRound >= 2 ? 2 : -12;
  } else if (cur.goalKind === 'playoffs') {
    score += wonTitle ? 30 : maxRound >= 2 ? 16 : maxRound >= 1 ? 8 : -14;
  } else if (cur.goalKind === 'rebuild_youth') {
    const youngCore = state.players.filter((p) => p.teamId === state.userTeamId && p.age <= 24 && p.ovr >= 76).length;
    score += Math.min(14, youngCore * 3.5);
    if (maxRound >= 1) score += 12;
  }

  // Luxury Tax budget discipline
  const overTaxM = Math.max(0, cap.luxuryTaxBillM - cur.maxLuxuryTaxM);
  if (overTaxM > 0) {
    score -= Math.min(18, overTaxM * 0.7);
  } else if (cap.luxuryTaxBillM === 0 && cur.maxLuxuryTaxM === 0) {
    score += 5;
  }

  let grade: GmGradeLetter;
  let confDelta: number;
  if (score >= 93) {
    grade = 'A+';
    confDelta = 15;
  } else if (score >= 85) {
    grade = 'A';
    confDelta = 10;
  } else if (score >= 77) {
    grade = 'B+';
    confDelta = 5;
  } else if (score >= 68) {
    grade = 'B';
    confDelta = 1;
  } else if (score >= 58) {
    grade = 'C';
    confDelta = -8;
  } else if (score >= 46) {
    grade = 'D';
    confDelta = -18;
  } else {
    grade = 'F';
    confDelta = -28;
  }

  const nextConfidence = clamp(cur.confidence + confDelta, 0, 100);
  const firedByOwner = nextConfidence <= 20;

  const taxNote =
    overTaxM > 0
      ? `Lüks vergisi bütçesi $${overTaxM.toFixed(1)}M aşıldı.`
      : 'Bütçe disiplini korundu.';
  const resultNote = wonTitle
    ? 'NBA Şampiyonluğu yönetim kurulunu mest etti!'
    : wins >= cur.targetWins
      ? `Hedef galibiyet (${cur.targetWins}G) yakalandı (${wins}G).`
      : `Hedefin gerisinde kalındı (${wins}G / ${cur.targetWins}G).`;

  return {
    ...cur,
    confidence: nextConfidence,
    lastSeasonGrade: grade,
    lastSeasonSummary: firedByOwner
      ? `${resultNote} ${taxNote} Yönetim kurulu sabrını yitirdi ve görevine son verdi!`
      : `${resultNote} ${taxNote}`,
    firedByOwner,
    jobOffers: firedByOwner ? buildJobOffersForFiredGm(state) : undefined,
  };
}

/** Switches the fired GM to a new NBA franchise from the offered jobs & resets board trust to 72% */
export function acceptNewGmJob(state: FranchiseState, newTeamId: string): FranchiseState {
  const newTeam = state.teams.find((t) => t.id === newTeamId);
  if (!newTeam) return state;

  const newRoster = state.players.filter((p) => p.teamId === newTeamId);
  const freshTactics = deriveTeamTactics(newRoster, newTeam.coach);

  const switched: FranchiseState = {
    ...state,
    userTeamId: newTeamId,
    customStarterIds: [],
    customMinutesMap: undefined,
    loadManagementB2B: false,
    trainingFocus: 'balanced',
    userTactics: freshTactics,
  };

  const freshOwner = buildOwnerExpectation(
    switched,
    72,
    undefined,
    `${newTeam.fullName} yönetim kuruluyla yeni bir sayfa açıldı!`,
  );

  return {
    ...switched,
    ownerExpectation: freshOwner,
    news: [
      {
        id: `new-gm-job-${state.seasonYear}-${newTeamId}`,
        day: state.currentDay,
        dateStr: `Haziran ${state.seasonYear + 1}`,
        category: 'milestone' as const,
        headline: `💼 YENİ GÖREV: ${newTeam.fullName} seni yeni Genel Menajer (GM) olarak göreve getirdi!`,
        detail: `Yeni hedef: ${freshOwner.goalLabel} • Yönetim Güveni: %72`,
        teamIds: [newTeamId],
        important: true,
      },
      ...state.news,
    ].slice(0, 120),
    updatedAt: Date.now(),
  };
}

/** Prepares Draft Lottery + 60-Pick 2-Round Draft Board (preserving all in-season Scouting!) */
export function prepareOffseasonDraft(state: FranchiseState): FranchiseState {
  const draftYear = state.seasonYear + 1;
  const rng = new SeededRng(state.seed + draftYear * 3137);

  // 1. Sort all 30 teams worst -> best by regular season record (non-playoff 14 enter lottery)
  const playoffTeamIds = new Set<string>();
  for (const s of state.playoffSeries) {
    if (s.round === 1) {
      playoffTeamIds.add(s.highSeedId);
      playoffTeamIds.add(s.lowSeedId);
    }
  }

  const recordOrder = [...state.teams].sort((a, b) => {
    const sa = state.standings[a.id];
    const sb = state.standings[b.id];
    const wa = sa ? sa.wins : 41;
    const wb = sb ? sb.wins : 41;
    if (wa !== wb) return wa - wb;
    return (sa ? sa.pf - sa.pa : 0) - (sb ? sb.pf - sb.pa : 0);
  });

  const lotteryTeams = recordOrder.filter((t) => !playoffTeamIds.has(t.id)).slice(0, 14);
  const playoffTeams = recordOrder.filter((t) => !lotteryTeams.includes(t));

  // Authentic NBA flat-top lottery odds for top 4 picks
  const lotteryWeights = [140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5];
  const remainingLottery = lotteryTeams.map((t, i) => ({ team: t, w: lotteryWeights[i] ?? 5 }));
  const top4: string[] = [];
  for (let pick = 0; pick < Math.min(4, remainingLottery.length); pick++) {
    const picked = rng.weightedPick(
      remainingLottery,
      remainingLottery.map((x) => x.w),
    );
    top4.push(picked.team.id);
    const idx = remainingLottery.indexOf(picked);
    if (idx >= 0) remainingLottery.splice(idx, 1);
  }
  const round1OriginalOrder = [
    ...top4,
    ...remainingLottery.map((x) => x.team.id),
    ...playoffTeams.map((t) => t.id),
  ];
  const round2OriginalOrder = recordOrder.map((t) => t.id);

  // Map original teams -> actual current owner via state.draftPicks!
  const draftOrder: DraftPickSlot[] = [];
  const usedPickIds = new Set<string>();

  const pushRound = (round: 1 | 2, origList: string[]) => {
    origList.forEach((origId, idx) => {
      const pickObj = state.draftPicks.find(
        (pk) => pk.year === draftYear && pk.round === round && pk.originalTeamId === origId,
      );
      const ownerTeamId = pickObj?.ownerTeamId ?? origId;
      const pickId = pickObj?.id ?? `pick-${draftYear}-r${round}-${origId}`;
      if (pickObj) usedPickIds.add(pickObj.id);
      draftOrder.push({
        pickNumber: (round - 1) * 30 + idx + 1,
        round,
        teamId: ownerTeamId,
        originalTeamId: origId,
        pickId,
      });
    });
  };
  pushRound(1, round1OriginalOrder);
  pushRound(2, round2OriginalOrder);

  // 2. Reuse Day-1 pre-generated Draft Class (preserves all user scouting!) or build fresh if legacy save
  let draftClass = state.draftClass;
  let leftoverPool = state.remainingProspectPool;
  if (draftClass.length === 0 || draftClass[0]?.draftYear !== draftYear) {
    const gen = generateSeasonDraftClass(state.remainingProspectPool, draftYear, state.seed);
    draftClass = gen.draftClass;
    leftoverPool = gen.leftoverPool;
  }

  const lotTopTeam = state.teams.find((t) => t.id === draftOrder[0]?.teamId);
  const nextNews = [
    {
      id: `lottery-${draftYear}`,
      day: state.currentDay,
      dateStr: `Haziran ${draftYear}`,
      category: 'draft' as const,
      headline: `🎰 ${draftYear} NBA DRAFT LOTARYASI: #1 Seçim ${lotTopTeam?.fullName ?? draftOrder[0]?.teamId}!`,
      detail: `İlk 4 sıra: ${draftOrder.slice(0, 4).map((s, i) => `#${i + 1} ${s.teamId}`).join(', ')}`,
      important: true,
    },
    ...state.news,
  ].slice(0, 120);

  return {
    ...state,
    phase: 'offseason_draft',
    draftClass,
    draftOrder,
    draftCurrentIndex: 0,
    remainingProspectPool: leftoverPool,
    news: nextNews,
    updatedAt: Date.now(),
  };
}

/** Makes a single Draft Pick (user or AI) and advances draftCurrentIndex */
export function makeDraftSelection(state: FranchiseState, prospectId?: string): FranchiseState {
  if (state.phase !== 'offseason_draft' || state.draftCurrentIndex >= state.draftOrder.length) {
    return state;
  }

  const slot = state.draftOrder[state.draftCurrentIndex];
  const available = state.draftClass.filter((p) => !p.draftedByTeamId);
  if (available.length === 0) return state;

  const rng = new SeededRng(state.seed + state.seasonYear * 97 + slot.pickNumber * 31);
  let chosen: DraftProspectItem | undefined;
  if (prospectId) {
    chosen = available.find((p) => p.id === prospectId);
  }
  if (!chosen) {
    // Imperfect AI Draft Scouting: AI teams CANNOT see omniscient true OVR/POT!
    // Each AI team blends public Mock Draft consensus with its own noisy scout board
    // (making bust_risk hype genuinely trick AI teams and letting steal sleepers slip!).
    const teamRoster = state.players.filter((p) => p.teamId === slot.teamId);
    const posCounts: Record<Position, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
    for (const rp of teamRoster) posCounts[rp.pos]++;
    const topCands = available.slice(0, Math.min(10, available.length));

    const aiScoutScore = (pr: DraftProspectItem): number => {
      const publicOvrMid = ((pr.scoutOvrMin ?? pr.ovr) + (pr.scoutOvrMax ?? pr.ovr)) / 2;
      const publicPotMid = ((pr.scoutPotMin ?? pr.potential) + (pr.scoutPotMax ?? pr.potential)) / 2;
      const publicConsensus = publicOvrMid * 0.52 + publicPotMid * 0.48;

      const scoutRng = new SeededRng(
        state.seed + state.seasonYear * 1301 + deterministicHash(`${slot.teamId}:${pr.id}`),
      );
      const internalNoise = scoutRng.range(-4.5, 4.5);
      const hypePull = pr.riserTag === 'bust_risk' ? 1.8 : pr.riserTag === 'steal' ? -1.6 : 0;
      const internalRead = pr.ovr * 0.52 + pr.potential * 0.48 + internalNoise + hypePull;

      const needBonus = posCounts[pr.pos] <= 2 ? 2.2 : posCounts[pr.pos] >= 4 ? -1.5 : 0;
      return publicConsensus * 0.55 + internalRead * 0.45 + needBonus;
    };

    chosen = [...topCands].sort((a, b) => aiScoutScore(b) - aiScoutScore(a))[0];
  }

  const newPlayer = buildPlayerFromProspect(chosen, slot.teamId, slot.pickNumber, state.seasonYear, rng);

  const nextDraftClass = state.draftClass.map((p) =>
    p.id === chosen.id ? { ...p, draftedByTeamId: slot.teamId, pickNumber: slot.pickNumber } : p,
  );
  const nextDraftOrder = state.draftOrder.map((s, idx) =>
    idx === state.draftCurrentIndex
      ? { ...s, selectedProspectId: chosen.id, selectedPlayerName: chosen.name }
      : s,
  );

  // Consume that year's draft pick from state.draftPicks
  const nextPicks = state.draftPicks.filter((pk) => pk.id !== slot.pickId);

  const isTop5OrUser = slot.pickNumber <= 5 || slot.teamId === state.userTeamId;
  const nextNews = isTop5OrUser
    ? [
        {
          id: `draftpick-${state.seasonYear + 1}-${slot.pickNumber}`,
          day: state.currentDay,
          dateStr: `Draft ${state.seasonYear + 1}`,
          category: 'draft' as const,
          headline: `🎓 #${slot.pickNumber} Seçim (${slot.teamId}): ${chosen.name} (${chosen.pos}, ${chosen.ovr} OVR / ${chosen.potential} POT)`,
          detail: `${chosen.college} • ${chosen.archetypeLabel}`,
          teamIds: [slot.teamId],
          important: slot.teamId === state.userTeamId,
        },
        ...state.news,
      ].slice(0, 120)
    : state.news;

  return {
    ...state,
    players: [...state.players, newPlayer],
    draftClass: nextDraftClass,
    draftOrder: nextDraftOrder,
    draftCurrentIndex: state.draftCurrentIndex + 1,
    draftPicks: nextPicks,
    news: nextNews,
    updatedAt: Date.now(),
  };
}

/** Simulates AI Draft Picks until it's the user's turn (or until Draft ends) */
export function simDraftToUserOrEnd(state: FranchiseState, stopAtUser: boolean): FranchiseState {
  let cur = state;
  while (cur.phase === 'offseason_draft' && cur.draftCurrentIndex < cur.draftOrder.length) {
    const slot = cur.draftOrder[cur.draftCurrentIndex];
    if (stopAtUser && slot.teamId === cur.userTeamId) break;
    cur = makeDraftSelection(cur);
  }
  return cur;
}

/** Authentic NBA CBA + Age-based maximum contract length (prevents cheap 4-5 yr locks on aging vets!) */
export function getMaxAllowedContractYears(player: { age: number }, hasBirdRights: boolean): number {
  if (player.age >= 37) return 1;
  if (player.age >= 34) return 2;
  if (player.age >= 32) return 3;
  return hasBirdRights ? 5 : 4;
}

/** Populates realistic live AI competing offers for top Free Agents (76+ OVR) so stars trigger real bidding wars! */
function populateCompetingAiBids(
  state: FranchiseState,
  players: FranchisePlayer[],
  freeAgents: FranchisePlayer[],
  faMarket: Record<string, FreeAgentOfferStatus>,
  faDay: number,
): Record<string, FreeAgentOfferStatus> {
  const rng = new SeededRng(state.seed + state.seasonYear * 881 + faDay * 97);
  const nextMarket: Record<string, FreeAgentOfferStatus> = { ...faMarket };

  const teamPayroll = new Map<string, number>();
  const teamCount = new Map<string, number>();
  for (const t of state.teams) {
    teamPayroll.set(t.id, 0);
    teamCount.set(t.id, 0);
  }
  for (const p of players) {
    if (teamPayroll.has(p.teamId)) {
      teamPayroll.set(p.teamId, (teamPayroll.get(p.teamId) ?? 0) + p.salaryM);
      teamCount.set(p.teamId, (teamCount.get(p.teamId) ?? 0) + 1);
    }
  }

  const aiTeams = state.teams.filter((t) => t.id !== state.userTeamId);
  // Track soft cap holds so one AI team doesn't simultaneously bid max money on 6 different stars
  const softHold = new Map<string, number>();
  const sortedFAs = [...freeAgents].sort((a, b) => b.ovr - a.ovr);

  for (const fa of sortedFAs) {
    const m = nextMarket[fa.id];
    if (!m) continue;
    if (fa.ovr < 76) {
      nextMarket[fa.id] = {
        ...m,
        competingTeamId: undefined,
        competingTeamAbbrev: undefined,
        competingOfferM: undefined,
        competingYears: undefined,
      };
      continue;
    }

    let bestBidder: { teamId: string; abbrev: string; offerM: number; years: number } | null = null;
    const shuffled = rng.shuffle(aiTeams);

    for (const t of shuffled) {
      const count = teamCount.get(t.id) ?? 0;
      if (count >= NBA_CBA.MAX_ROSTER - 1) continue;
      const payroll = (teamPayroll.get(t.id) ?? 0) + (softHold.get(t.id) ?? 0);
      const capSpace = NBA_CBA.SALARY_CAP_M - payroll;
      const hasBird = m.formerTeamId === t.id && payroll < NBA_CBA.SECOND_APRON_M;
      const canMle = m.askingSalaryM <= NBA_CBA.MLE_M * 1.05 && payroll < NBA_CBA.FIRST_APRON_M;

      let maxTeamCanBid = 0;
      if (hasBird) {
        maxTeamCanBid = Math.min(NBA_CBA.MAX_CONTRACT_M, m.askingSalaryM * rng.range(0.98, 1.07));
      } else if (capSpace >= m.askingSalaryM * 0.90) {
        maxTeamCanBid = Math.min(NBA_CBA.MAX_CONTRACT_M, capSpace, m.askingSalaryM * rng.range(0.94, 1.06));
      } else if (canMle) {
        maxTeamCanBid = Math.min(NBA_CBA.MLE_M, m.askingSalaryM * rng.range(0.90, 1.02));
      }

      if (maxTeamCanBid < m.askingSalaryM * 0.88) continue;

      const offerM = round1(Math.max(NBA_CBA.VET_MIN_M, maxTeamCanBid));
      const maxYrs = getMaxAllowedContractYears(fa, hasBird);
      const years = Math.min(maxYrs, Math.max(1, m.askingYears));

      if (!bestBidder || offerM > bestBidder.offerM) {
        bestBidder = { teamId: t.id, abbrev: t.abbrev, offerM, years };
        // Elite stars draw multiple suitors; check a few teams to simulate bidding competition
        if (fa.ovr < 84) break;
      }
    }

    if (bestBidder) {
      softHold.set(bestBidder.teamId, (softHold.get(bestBidder.teamId) ?? 0) + bestBidder.offerM * 0.75);
      nextMarket[fa.id] = {
        ...m,
        competingTeamId: bestBidder.teamId,
        competingTeamAbbrev: bestBidder.abbrev,
        competingOfferM: bestBidder.offerM,
        competingYears: bestBidder.years,
      };
    } else {
      nextMarket[fa.id] = {
        ...m,
        competingTeamId: undefined,
        competingTeamAbbrev: undefined,
        competingOfferM: undefined,
        competingYears: undefined,
      };
    }
  }

  return nextMarket;
}

/** Transitions from Draft to Free Agency: expires contracts, computes market demands & opens AI bidding wars */
export function enterFreeAgency(state: FranchiseState): FranchiseState {
  const cur = state.draftCurrentIndex < state.draftOrder.length ? simDraftToUserOrEnd(state, false) : state;
  const expiringYear = cur.seasonYear + 1; // e.g., after 2026-27 season, contracts with contractExp <= 2027 expire!

  const keptPlayers: FranchisePlayer[] = [];
  const nextFAs: FranchisePlayer[] = [...cur.freeAgents];
  const rawMarket: Record<string, FreeAgentOfferStatus> = {};

  const computeAsk = (p: FranchisePlayer, formerTeamId: string): FreeAgentOfferStatus => {
    const ovr = p.ovr;
    const rawSal =
      ovr >= 91
        ? 49 + (ovr - 91) * 1.4
        : ovr >= 85
          ? 31 + (ovr - 85) * 2.8
          : ovr >= 80
            ? 17 + (ovr - 80) * 2.6
            : ovr >= 75
              ? 7.5 + (ovr - 75) * 1.8
              : ovr >= 70
                ? 3.2 + (ovr - 70) * 0.8
                : NBA_CBA.VET_MIN_M;
    const ageAdj = p.age >= 35 ? 0.65 : p.age >= 32 ? 0.82 : 1.0;
    const askingSalaryM = round1(Math.max(NBA_CBA.VET_MIN_M, Math.min(NBA_CBA.MAX_CONTRACT_M, rawSal * ageAdj)));
    const isBird = formerTeamId === cur.userTeamId;
    const maxYrs = getMaxAllowedContractYears(p, isBird);
    const askingYears = Math.min(maxYrs, p.age >= 35 ? 1 : p.age >= 31 ? 2 : ovr >= 82 ? 4 : 3);

    return {
      playerId: p.id,
      askingSalaryM,
      askingYears,
      isBirdRightsForUser: isBird,
      formerTeamId,
    };
  };

  for (const existingFa of nextFAs) {
    rawMarket[existingFa.id] = computeAsk(existingFa, 'FA');
  }

  for (const p of cur.players) {
    if (p.contractExp <= expiringYear) {
      rawMarket[p.id] = computeAsk(p, p.teamId);
      nextFAs.push({ ...p, teamId: 'FA' });
    } else {
      keptPlayers.push(p);
    }
  }

  nextFAs.sort((a, b) => b.ovr - a.ovr);
  const faMarket = populateCompetingAiBids(cur, keptPlayers, nextFAs, rawMarket, 1);

  const userExpiringCount = Object.values(faMarket).filter((m) => m.isBirdRightsForUser).length;
  const biddingWarCount = Object.values(faMarket).filter((m) => Boolean(m.competingTeamId)).length;

  return {
    ...cur,
    phase: 'offseason_free_agency',
    players: keptPlayers,
    freeAgents: nextFAs,
    faMarket,
    userMleUsed: false,
    faDay: 1,
    news: [
      {
        id: `fa-open-${cur.seasonYear + 1}`,
        day: cur.currentDay,
        dateStr: `Temmuz ${cur.seasonYear + 1}`,
        category: 'fa' as const,
        headline: `✍️ ${cur.seasonYear + 1} FREE AGENCY AÇILDI! (${nextFAs.length} Serbest Oyuncu • ${biddingWarCount} Rakip Teklif)`,
        detail:
          userExpiringCount > 0
            ? `Takımından ${userExpiringCount} oyuncunun kontratı bitti (Bird Hakları ile cap üstünde imzalayabilirsin). AI takımları şimdiden teklif yarışına girdi!`
            : 'AI takımları yıldızlar için aktif teklif yarışında — rakip teklifleri geçmeden imza alamazsın!',
        important: true,
      },
      ...cur.news,
    ].slice(0, 120),
    updatedAt: Date.now(),
  };
}

/** User makes a contract offer to a Free Agent (enforces CBA year caps & live AI bidding competition!) */
export function offerFreeAgentContract(
  state: FranchiseState,
  playerId: string,
  salaryM: number,
  years: number,
): { state: FranchiseState; accepted: boolean; message: string } {
  const fa = state.freeAgents.find((p) => p.id === playerId);
  const market = state.faMarket[playerId];
  if (!fa || !market) return { state, accepted: false, message: 'Oyuncu artık serbest değil.' };

  if (market.rejectedByUserOffer) {
    return {
      state,
      accepted: false,
      message: `${fa.shortName} görüşmeleri kapattı — bu sezon takımından yeni teklif kabul etmiyor.`,
    };
  }
  if (market.cooldownUntilFaDay && state.faDay < market.cooldownUntilFaDay) {
    return {
      state,
      accepted: false,
      message: `${fa.shortName} az önceki teklifi reddetti. Yeni teklif için en az 1 FA günü ilerletmelisin.`,
    };
  }

  // Authentic NBA CBA & Age-based contract length cap!
  const maxAllowedYears = getMaxAllowedContractYears(fa, market.isBirdRightsForUser);
  if (!Number.isInteger(years) || years < 1 || years > maxAllowedYears) {
    return {
      state,
      accepted: false,
      message: `NBA CBA Sınırı: ${fa.shortName} (${fa.age} yaş${market.isBirdRightsForUser ? ', Bird Hakları' : ''}) için en fazla ${maxAllowedYears} yıllık kontrat sunulabilir.`,
    };
  }

  const cap = getTeamCapSummary(state, state.userTeamId);
  if (cap.rosterCount >= NBA_CBA.MAX_ROSTER) {
    return { state, accepted: false, message: `Kadro dolu (${cap.rosterCount}/${NBA_CBA.MAX_ROSTER}). Önce Kadro sekmesinden oyuncu serbest bırak (Waive) veya takas et.` };
  }

  // CBA Cap / Bird Rights / MLE / Vet Min eligibility check
  const canAffordWithCap = cap.capSpaceM >= salaryM;
  const canUseBird = market.isBirdRightsForUser;
  const canUseMle = !state.userMleUsed && salaryM <= NBA_CBA.MLE_M && cap.payrollM < NBA_CBA.SECOND_APRON_M;
  const canUseVetMin = salaryM <= NBA_CBA.VET_MIN_M + 0.1;

  if (!canAffordWithCap && !canUseBird && !canUseMle && !canUseVetMin) {
    return {
      state,
      accepted: false,
      message: `Maaş Tavanı yetersiz! Boşluk: $${Math.max(0, cap.capSpaceM).toFixed(1)}M${!state.userMleUsed && cap.payrollM < NBA_CBA.SECOND_APRON_M ? ` • MLE: $${NBA_CBA.MLE_M}M` : ''} • Vet Min: $${NBA_CBA.VET_MIN_M}M`,
    };
  }

  // Player decision logic: MUST compete against live AI market bid (no more Day-1 85% steals!)
  const userStanding = state.standings[state.userTeamId];
  const contenderBonus = userStanding && userStanding.wins >= 48 ? 0.04 : 0;
  const birdBonus = market.isBirdRightsForUser ? 0.04 : 0;
  const cappedTeamBonus = Math.min(0.07, contenderBonus + birdBonus);

  const competingM = market.competingOfferM ?? 0;
  const effectiveBenchmarkM = Math.max(market.askingSalaryM, competingM);
  const offerRatio = salaryM / Math.max(NBA_CBA.VET_MIN_M, effectiveBenchmarkM);
  const yearBonus = years >= market.askingYears ? 0.015 : -0.045;
  const score = offerRatio + cappedTeamBonus + yearBonus;

  // Hard competitive check: if an AI team has a live offer on the table, user must come close to or beat it!
  const beatsCompetingBid =
    competingM <= 0 || salaryM * (1 + cappedTeamBonus * 0.65) >= competingM * 0.99;

  if (score < 0.96 || !beatsCompetingBid) {
    const nextOfferCount = (market.userOfferCount ?? 0) + 1;
    const walksAway = score < 0.80 || nextOfferCount >= 2;
    const rivalNote =
      competingM > 0 && market.competingTeamAbbrev
        ? ` Masada ${market.competingTeamAbbrev} kulübünün $${competingM}M × ${market.competingYears ?? market.askingYears}Y teklifi var!`
        : '';
    const minTarget = round1(Math.max(market.askingSalaryM * 0.95, competingM * 0.98));
    return {
      state: {
        ...state,
        faMarket: {
          ...state.faMarket,
          [playerId]: {
            ...market,
            userOfferCount: nextOfferCount,
            rejectedByUserOffer: walksAway,
            cooldownUntilFaDay: walksAway ? undefined : state.faDay + 1,
          },
        },
      },
      accepted: false,
      message: walksAway
        ? `❌ ${fa.shortName} teklifi yetersiz buldu ve masadan kalktı!${rivalNote}`
        : `${fa.shortName} teklifi reddetti (1 hakkın kaldı).${rivalNote} En az ~$${minTarget}M / ${market.askingYears}Y sunmalısın.`,
    };
  }

  const usedMleNow = !canAffordWithCap && !canUseBird && !canUseVetMin && canUseMle;
  const signedPlayer: FranchisePlayer = {
    ...fa,
    teamId: state.userTeamId,
    salaryM: round1(salaryM),
    contractExp: state.seasonYear + 1 + years,
    morale: 86,
    yearsWithTeam: market.isBirdRightsForUser ? fa.yearsWithTeam : 0,
  };

  const nextFaMarket = { ...state.faMarket };
  delete nextFaMarket[playerId];

  const userTeam = state.teams.find((t) => t.id === state.userTeamId);

  return {
    state: {
      ...state,
      players: [...state.players, signedPlayer],
      freeAgents: state.freeAgents.filter((p) => p.id !== playerId),
      faMarket: nextFaMarket,
      userMleUsed: state.userMleUsed || usedMleNow,
      news: [
        {
          id: `fa-sign-${playerId}-${Date.now()}`,
          day: state.currentDay,
          dateStr: `FA Gün ${state.faDay}`,
          category: 'fa' as const,
          headline: `✍️ ${userTeam?.abbrev}: ${signedPlayer.name} (${years} yıl / $${round1(salaryM * years)}M) ile imzaladı!`,
          detail: `Yıllık $${round1(salaryM)}M${usedMleNow ? ' (MLE kullanıldı)' : market.isBirdRightsForUser ? ' (Bird Hakları)' : ''}`,
          teamIds: [state.userTeamId],
          important: true,
        },
        ...state.news,
      ].slice(0, 120),
      updatedAt: Date.now(),
    },
    accepted: true,
    message: `${signedPlayer.name} ${years} yıl / $${round1(salaryM)}M yıllık kontratla takıma katıldı!`,
  };
}

/** Advances Free Agency by 1 day: AI teams sign available free agents & refresh live competing bids */
export function advanceFreeAgencyDay(state: FranchiseState): FranchiseState {
  if (state.phase !== 'offseason_free_agency') return state;
  const rng = new SeededRng(state.seed + state.seasonYear * 409 + state.faDay * 53);

  const nextPlayers = [...state.players];
  let remainingFAs = [...state.freeAgents].sort((a, b) => b.ovr - a.ovr);
  const nextMarket = { ...state.faMarket };
  const addedNews = [...state.news];

  const signingsThisDay = state.faDay <= 3 ? 14 : 22;
  let signedCount = 0;

  for (const fa of [...remainingFAs]) {
    if (signedCount >= signingsThisDay) break;
    const market = nextMarket[fa.id];
    if (!market) continue;

    // Prefer the leading competing AI bidder if it still has roster space, otherwise scan AI teams
    let targetTeamId: string | null = null;
    let agreedSal = market.askingSalaryM;

    if (market.competingTeamId && market.competingOfferM) {
      const bidderRoster = nextPlayers.filter((p) => p.teamId === market.competingTeamId);
      if (bidderRoster.length < NBA_CBA.MAX_ROSTER - 1) {
        targetTeamId = market.competingTeamId;
        agreedSal = market.competingOfferM;
      }
    }

    if (!targetTeamId) {
      const aiTeams = rng.shuffle(state.teams.filter((t) => t.id !== state.userTeamId));
      for (const t of aiTeams) {
        const roster = nextPlayers.filter((p) => p.teamId === t.id);
        if (roster.length >= NBA_CBA.MAX_ROSTER - 1) continue;
        const payroll = roster.reduce((s, p) => s + p.salaryM, 0);
        const capSpace = NBA_CBA.SALARY_CAP_M - payroll;
        const needsMinRoster = roster.length < 13;

        if (capSpace >= market.askingSalaryM * 0.9) {
          targetTeamId = t.id;
          agreedSal = round1(market.askingSalaryM * rng.range(0.92, 1.05));
          break;
        }
        if (market.formerTeamId === t.id && payroll < NBA_CBA.SECOND_APRON_M && rng.chance(0.55)) {
          targetTeamId = t.id;
          agreedSal = market.askingSalaryM;
          break;
        }
        if ((market.askingSalaryM <= NBA_CBA.MLE_M && payroll < NBA_CBA.FIRST_APRON_M && rng.chance(0.35)) || (needsMinRoster && state.faDay >= 3)) {
          targetTeamId = t.id;
          agreedSal = round1(Math.min(market.askingSalaryM, needsMinRoster ? NBA_CBA.VET_MIN_M : NBA_CBA.MLE_M));
          break;
        }
      }
    }

    if (targetTeamId) {
      const hasBird = targetTeamId === market.formerTeamId;
      const yrs = Math.min(getMaxAllowedContractYears(fa, hasBird), Math.max(1, market.competingYears ?? market.askingYears));
      nextPlayers.push({
        ...fa,
        teamId: targetTeamId,
        salaryM: agreedSal,
        contractExp: state.seasonYear + 1 + yrs,
        morale: 80,
        yearsWithTeam: hasBird ? fa.yearsWithTeam : 0,
      });
      remainingFAs = remainingFAs.filter((x) => x.id !== fa.id);
      delete nextMarket[fa.id];
      signedCount++;

      if (fa.ovr >= 81) {
        const tm = state.teams.find((x) => x.id === targetTeamId);
        addedNews.unshift({
          id: `ai-fa-${fa.id}-${state.faDay}`,
          day: state.currentDay,
          dateStr: `FA Gün ${state.faDay}`,
          category: 'fa',
          headline: `📰 ${tm?.abbrev}: ${fa.name} (${fa.ovr} OVR) ile ${yrs} yıl / $${round1(agreedSal * yrs)}M anlaştı.`,
          teamIds: [targetTeamId],
        });
      }
    }
  }

  // Lower asking prices slightly on later FA days & refresh live competing AI bids
  for (const id of Object.keys(nextMarket)) {
    const m = nextMarket[id];
    nextMarket[id] = {
      ...m,
      askingSalaryM: round1(Math.max(NBA_CBA.VET_MIN_M, m.askingSalaryM * 0.92)),
    };
  }
  const refreshedMarket = populateCompetingAiBids(state, nextPlayers, remainingFAs, nextMarket, state.faDay + 1);

  return {
    ...state,
    players: nextPlayers,
    freeAgents: remainingFAs,
    faMarket: refreshedMarket,
    faDay: state.faDay + 1,
    news: addedNews.slice(0, 120),
    updatedAt: Date.now(),
  };
}

/** Completes Offseason, ensures every team has >= 12 players, mints new 7th-year picks & launches next 82-game season! */
export function startNextSeason(state: FranchiseState): FranchiseState {
  let cur = state;
  // Run 2 quick AI FA passes if still early
  while (cur.faDay <= 3 && cur.freeAgents.length > 0) {
    cur = advanceFreeAgencyDay(cur);
  }

  const nextYear = cur.seasonYear + 1;
  const rng = new SeededRng(cur.seed + nextYear * 10007);

  // Ensure every team has at least 12 players (fill from remaining FAs first, then emergency G-League call-ups!)
  const nextPlayers = [...cur.players];
  let remainingFAs = [...cur.freeAgents].sort((a, b) => b.ovr - a.ovr);
  const emergencyPositions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  let callupSeq = 1;
  for (const t of cur.teams) {
    let count = nextPlayers.filter((p) => p.teamId === t.id).length;
    while (count < NBA_CBA.MIN_ROSTER && remainingFAs.length > 0) {
      const filler = remainingFAs.shift()!;
      nextPlayers.push({
        ...filler,
        teamId: t.id,
        salaryM: NBA_CBA.VET_MIN_M,
        contractExp: nextYear + 1,
        morale: 75,
        yearsWithTeam: 0,
      });
      count++;
    }
    while (count < NBA_CBA.MIN_ROSTER) {
      const pos = emergencyPositions[count % emergencyPositions.length];
      const hBase = pos === 'PG' ? 74 : pos === 'SG' ? 77 : pos === 'SF' ? 79 : pos === 'PF' ? 81 : 84;
      const wBase = pos === 'PG' ? 190 : pos === 'SG' ? 205 : pos === 'SF' ? 220 : pos === 'PF' ? 236 : 250;
      const callupProspect: DraftProspectItem = {
        id: `gleague-${nextYear}-${t.id}-${callupSeq}`,
        name: `${rng.pick(PROC_FIRST_NAMES)} ${rng.pick(PROC_LAST_NAMES)}`,
        pos,
        draftYear: nextYear,
        age: rng.int(22, 27),
        heightIn: hBase + rng.int(-1, 2),
        weightLbs: wBase + rng.int(-10, 10),
        ovr: rng.int(67, 71),
        potential: rng.int(72, 77),
        college: 'NBA G League',
        archetypeLabel: 'G-League Çağrısı',
      };
      const callup = buildPlayerFromProspect(callupProspect, t.id, 58, cur.seasonYear, rng);
      nextPlayers.push({
        ...callup,
        id: `gleague-${nextYear}-${t.id}-${callupSeq++}`,
        salaryM: NBA_CBA.VET_MIN_M,
        contractExp: nextYear + 1,
        morale: 76,
      });
      count++;
    }
  }

  // Mint new 7th-year Draft Picks (nextYear + 7) so every franchise always has a 7-year pick horizon!
  const newHorizonYear = nextYear + 7;
  const nextPicks: DraftPick[] = cur.draftPicks.filter((pk) => pk.year > nextYear);
  for (const t of cur.teams) {
    for (const round of [1, 2] as const) {
      const id = `pick-${newHorizonYear}-r${round}-${t.id}`;
      if (!nextPicks.some((pk) => pk.id === id)) {
        nextPicks.push({ id, year: newHorizonYear, round, originalTeamId: t.id, ownerTeamId: t.id });
      }
    }
  }

  // Generate fresh 82-game schedule
  const { games, totalDays } = generateRegularSeasonSchedule(cur.teams, nextYear, cur.seed + nextYear * 511);

  const standings: Record<string, TeamStanding> = {};
  for (const t of cur.teams) {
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
  for (const p of nextPlayers) seasonStartOvr[p.id] = p.ovr;

  const userRosterIds = new Set(nextPlayers.filter((p) => p.teamId === cur.userTeamId).map((p) => p.id));
  const cleanedStarters = cur.customStarterIds.filter((id) => userRosterIds.has(id));
  const cleanedMinutesMap: Record<string, number> = {};
  if (cur.customMinutesMap) {
    for (const [pid, mins] of Object.entries(cur.customMinutesMap)) {
      if (userRosterIds.has(pid)) cleanedMinutesMap[pid] = mins;
    }
  }

  const nextSeed = rng.int(1, 0x7fffffff);
  const { draftClass: nextDraftClass, leftoverPool: nextRemainingPool } = generateSeasonDraftClass(
    cur.remainingProspectPool,
    nextYear + 1,
    nextSeed,
  );

  const seasonLabel = `${nextYear}-${String((nextYear + 1) % 100).padStart(2, '0')}`;
  const news = [
    {
      id: `season-start-${nextYear}`,
      day: 1,
      dateStr: formatSeasonDate(nextYear, 1),
      category: 'milestone' as const,
      headline: `🏀 ${seasonLabel} NBA SEZONU BAŞLADI! (82 Maçlık Yeni Maraton)`,
      detail: `Takas Son Günü: ${formatSeasonDate(nextYear, NBA_CBA.TRADE_DEADLINE_DAY)} • 10 yeni Scouting hakkın yenilendi!`,
      important: true,
    },
    ...cur.news,
  ].slice(0, 120);

  const nextBaseState: FranchiseState = {
    ...cur,
    seasonYear: nextYear,
    phase: 'regular_season',
    currentDay: 1,
    totalRegularDays: totalDays,
    tradeDeadlineDay: Math.min(NBA_CBA.TRADE_DEADLINE_DAY, Math.round(totalDays * 0.65)),
    players: nextPlayers,
    freeAgents: remainingFAs,
    draftPicks: nextPicks,
    schedule: games,
    standings,
    playerStats: {},
    playoffStats: {},
    seasonStartOvr,
    playIn: null,
    playoffSeries: [],
    draftClass: nextDraftClass,
    draftOrder: [],
    draftCurrentIndex: 0,
    faMarket: {},
    userMleUsed: false,
    faDay: 1,
    progressionReport: [],
    trainingDaysByFocus: {},
    userDeadCapM: 0,
    customStarterIds: cleanedStarters,
    customMinutesMap: cleanedMinutesMap,
    inbox: [],
    scoutingPointsLeft: 10,
    remainingProspectPool: nextRemainingPool,
    news,
    seed: nextSeed,
    updatedAt: Date.now(),
  };

  const prevOwner = cur.ownerExpectation;
  return {
    ...nextBaseState,
    ownerExpectation: buildOwnerExpectation(
      nextBaseState,
      prevOwner?.confidence ?? 74,
      prevOwner?.lastSeasonGrade,
      prevOwner?.lastSeasonSummary,
    ),
  };
}
