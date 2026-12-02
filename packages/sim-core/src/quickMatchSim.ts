import { getEffectiveComposites } from './ratings';
import { SeededRng } from './rng';
import {
  INJURY_TIER_META,
  type CompactGameBox,
  type FranchisePlayer,
  type InjuryTier,
  type PlayerInjury,
  type TrainingFocus,
} from './franchiseTypes';
import type { CoachTactics, PlayerBoxScore, Team } from './types';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface QuickSimInput {
  seed: number;
  homeTeam: Team;
  awayTeam: Team;
  homeRoster: FranchisePlayer[];
  awayRoster: FranchisePlayer[];
  homeTactics?: CoachTactics;
  awayTactics?: CoachTactics;
  homeStarterIds?: string[];
  awayStarterIds?: string[];
  homeChemistry?: number; // 0..100
  awayChemistry?: number; // 0..100
  isPlayoff?: boolean;
}

export interface QuickSimResult {
  box: CompactGameBox;
  homeTeamId: string;
  awayTeamId: string;
}

interface SimUnit {
  player: FranchisePlayer;
  isStarter: boolean;
  minSec: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  plusMinus: number;
  // Precomputed composites
  rim: number;
  mid: number;
  three: number;
  play: number;
  sec: number;
  pDef: number;
  iDef: number;
  stlR: number;
  blkR: number;
  rebR: number;
  foulDraw: number;
  usage: number;
  threeShare: number;
  rimShare: number;
}

function selectActiveRotation(
  roster: FranchisePlayer[],
  starterIds: string[] | undefined,
  isPlayoff: boolean,
): { rotation: FranchisePlayer[]; starterSet: Set<string> } {
  const healthy = roster.filter((p) => !p.injury).sort((a, b) => b.ovr - a.ovr);
  const pool = healthy.length >= 5 ? healthy : [...roster].sort((a, b) => b.ovr - a.ovr);

  const starters: FranchisePlayer[] = [];
  if (starterIds && starterIds.length > 0) {
    for (const id of starterIds) {
      const found = pool.find((p) => p.id === id && !starters.includes(p));
      if (found && starters.length < 5) starters.push(found);
    }
  }
  if (starters.length < 5) {
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
      if (starters.length >= 5) break;
      const match = pool.find((p) => p.pos === pos && !starters.includes(p));
      if (match) starters.push(match);
    }
  }
  for (const p of pool) {
    if (starters.length >= 5) break;
    if (!starters.includes(p)) starters.push(p);
  }

  const starterSet = new Set(starters.map((p) => p.id));
  const bench = pool.filter((p) => !starterSet.has(p.id)).slice(0, isPlayoff ? 4 : 5);
  return { rotation: [...starters, ...bench], starterSet };
}

function buildSimUnits(
  roster: FranchisePlayer[],
  starterIds: string[] | undefined,
  tactics: CoachTactics | undefined,
  chemistry: number,
  isPlayoff: boolean,
): SimUnit[] {
  const { rotation, starterSet } = selectActiveRotation(roster, starterIds, isPlayoff);

  // Target total team minutes = 240 min (14400 sec) in regulation
  const starterWeights = isPlayoff ? [37, 36, 35, 34, 32] : [35, 34, 33, 31, 30];
  const benchWeights = isPlayoff ? [24, 18, 14, 10] : [22, 18, 15, 13, 9];

  const starters = rotation.filter((p) => starterSet.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const bench = rotation.filter((p) => !starterSet.has(p.id)).sort((a, b) => b.ovr - a.ovr);

  const rawMin = new Map<string, number>();
  let totalMin = 0;
  starters.forEach((p, idx) => {
    const m = starterWeights[idx] ?? 29;
    rawMin.set(p.id, m);
    totalMin += m;
  });
  bench.forEach((p, idx) => {
    const m = benchWeights[idx] ?? 8;
    rawMin.set(p.id, m);
    totalMin += m;
  });

  const scale = 240 / Math.max(1, totalMin);
  const chemMod = 0.97 + (clamp(chemistry, 0, 100) / 100) * 0.055; // 0.97 .. 1.025

  return rotation.map((p) => {
    const moraleMod = 0.96 + (clamp(p.morale, 0, 100) / 100) * 0.07; // 0.96 .. 1.03
    const c = getEffectiveComposites(p, 92, 0, 1, false, false);
    const mod = chemMod * moraleMod;
    const minSec = Math.round((rawMin.get(p.id) ?? 10) * scale * 60);

    let usage = Math.pow(Math.max(0.08, c.usageWeight), 0.52) * (minSec / 1800);
    if (tactics?.primaryOptionId === p.id) usage *= 1.18;
    else if (tactics?.secondaryOptionId === p.id) usage *= 1.09;

    const t = p.tendencies;
    const threeWeight = Math.max(4, (t.spotUp + t.offScreen * 0.8 + p.stats.topThree * 0.25));
    const rimWeight = Math.max(4, (t.cut + t.pnrRoller + t.transition * 0.7 + p.stats.layup * 0.22));
    const midWeight = Math.max(4, (t.iso * 0.6 + t.postUp * 0.8 + t.pnrHandler * 0.4 + p.stats.midRange * 0.18));
    const sumW = threeWeight + rimWeight + midWeight;

    let threeShare = threeWeight / sumW;
    let rimShare = rimWeight / sumW;
    if (tactics?.offenseSystem === 'five_out') threeShare = clamp(threeShare + 0.1, 0.1, 0.72);
    else if (tactics?.offenseSystem === 'post_up') rimShare = clamp(rimShare + 0.09, 0.15, 0.72);

    return {
      player: p,
      isStarter: starterSet.has(p.id),
      minSec,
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
      rim: c.rimFinish * mod,
      mid: ((c.midRange + c.floater + c.post) / 3) * mod,
      three: c.threePt * mod,
      play: c.playmaking * mod,
      sec: c.ballSecurity * mod,
      pDef: c.perimeterDef * mod,
      iDef: c.interiorDef * mod,
      stlR: c.stealRate * mod,
      blkR: c.blockRate * mod,
      rebR: c.rebounding * mod,
      foulDraw: c.foulDraw * mod,
      usage,
      threeShare,
      rimShare,
    };
  });
}

function teamWeightedAvg(units: SimUnit[], fn: (u: SimUnit) => number): number {
  let num = 0;
  let den = 0;
  for (const u of units) {
    num += fn(u) * u.minSec;
    den += u.minSec;
  }
  return den > 0 ? num / den : 0.7;
}

/**
 * Calibrated fast possession-level NBA game simulator (~0.2ms/game).
 * Produces realistic NBA scores (105–125), FG%/3P%/FT%, star stat lines,
 * and overtime resolution while honoring tactics, morale, chemistry & injuries.
 */
export function simulateQuickGame(input: QuickSimInput): QuickSimResult {
  const rng = new SeededRng(input.seed);
  const isPlayoff = !!input.isPlayoff;

  const homeUnits = buildSimUnits(
    input.homeRoster,
    input.homeStarterIds,
    input.homeTactics,
    input.homeChemistry ?? 76,
    isPlayoff,
  );
  const awayUnits = buildSimUnits(
    input.awayRoster,
    input.awayStarterIds,
    input.awayTactics,
    input.awayChemistry ?? 76,
    isPlayoff,
  );

  // Team defensive composites
  const homePDef = teamWeightedAvg(homeUnits, (u) => u.pDef);
  const homeIDef = teamWeightedAvg(homeUnits, (u) => u.iDef);
  const awayPDef = teamWeightedAvg(awayUnits, (u) => u.pDef);
  const awayIDef = teamWeightedAvg(awayUnits, (u) => u.iDef);

  // Pace calculation (~101 baseline possessions per team)
  const paceMod = (t?: CoachTactics) => (t?.pace === 'fast' ? 3.5 : t?.pace === 'slow' ? -3.5 : 0);
  const basePoss = Math.round(
    clamp(101.5 + (paceMod(input.homeTactics) + paceMod(input.awayTactics)) * 0.5 + rng.range(-4, 4), 94, 111),
  );

  let homeScore = 0;
  let awayScore = 0;

  const simHalfPossessions = (
    possCount: number,
    offUnits: SimUnit[],
    defUnits: SimUnit[],
    offIsHome: boolean,
    offTactics: CoachTactics | undefined,
    defTactics: CoachTactics | undefined,
    oppPDef: number,
    oppIDef: number,
  ) => {
    const offWeights = offUnits.map((u) => Math.max(0.05, u.usage));
    const rebOffWeights = offUnits.map((u) => Math.max(0.05, Math.pow(Math.max(0.2, u.rebR), 2.4) * (u.minSec / 1800)));
    const rebDefWeights = defUnits.map((u) => Math.max(0.05, Math.pow(Math.max(0.2, u.rebR), 2.4) * (u.minSec / 1800)));
    const stlWeights = defUnits.map((u) => Math.max(0.03, Math.pow(Math.max(0.2, u.stlR), 3.0) * (u.minSec / 1800)));
    const blkWeights = defUnits.map((u) => Math.max(0.02, Math.pow(Math.max(0.18, u.blkR), 5.0) * (u.minSec / 1800)));
    const pfWeights = defUnits.map((u) => Math.max(0.05, (1.15 - u.pDef * 0.4) * (u.minSec / 1800)));
    const homeEdge = offIsHome ? 0.016 : -0.012;

    // Defense scheme rock-paper-scissors modifiers
    const defThreeMod = defTactics?.defenseScheme === 'zone_23' ? 0.025 : defTactics?.defenseScheme === 'switch' ? -0.014 : 0;
    const defRimMod = defTactics?.defenseScheme === 'zone_23' || defTactics?.defenseScheme === 'drop' ? -0.026 : 0;
    const defTovMod = defTactics?.defenseScheme === 'press' ? 0.022 : 0;
    const offRebRateBase =
      offTactics?.reboundFocus === 'crash_glass' ? 0.275 : offTactics?.reboundFocus === 'protect_transition' ? 0.195 : 0.235;

    let remaining = possCount;
    while (remaining > 0) {
      remaining--;
      const shooter = rng.weightedPick(offUnits, offWeights);

      // 1. Turnover check (~12.8% baseline)
      const tovProb = clamp(0.132 - (shooter.sec - 0.72) * 0.08 + defTovMod - (offIsHome ? 0.005 : 0), 0.075, 0.21);
      if (rng.chance(tovProb)) {
        shooter.tov++;
        if (rng.chance(0.56)) {
          const stealer = rng.weightedPick(defUnits, stlWeights);
          stealer.stl++;
        }
        continue;
      }

      // 2. Shot zone selection
      const rZone = rng.next();
      const zone: 'three' | 'rim' | 'mid' =
        rZone < shooter.threeShare ? 'three' : rZone < shooter.threeShare + shooter.rimShare ? 'rim' : 'mid';

      // 3. Shooting foul check (non-and-one)
      const foulProb = clamp(
        (zone === 'rim' ? 0.165 : zone === 'mid' ? 0.085 : 0.022) + (shooter.foulDraw - 0.68) * 0.12,
        0.012,
        0.26,
      );
      if (rng.chance(foulProb)) {
        const fouler = rng.weightedPick(defUnits, pfWeights);
        fouler.pf = Math.min(6, fouler.pf + 1);
        const ftCount = zone === 'three' ? 3 : 2;
        const ftPct = clamp(shooter.player.freeThrow / 100, 0.52, 0.94);
        let madeFt = 0;
        let lastMade = true;
        for (let f = 0; f < ftCount; f++) {
          shooter.fta++;
          if (rng.chance(ftPct)) {
            shooter.ftm++;
            shooter.pts++;
            madeFt++;
            lastMade = true;
          } else {
            lastMade = false;
          }
        }
        if (offIsHome) homeScore += madeFt;
        else awayScore += madeFt;

        if (!lastMade) {
          if (rng.chance(0.13)) {
            rng.weightedPick(offUnits, rebOffWeights).reb++;
            remaining++;
          } else {
            rng.weightedPick(defUnits, rebDefWeights).reb++;
          }
        }
        continue;
      }

      // 4. Field Goal attempt
      shooter.fga++;
      if (zone === 'three') shooter.tpa++;

      // Block check (realistic ~4.8-5.5 BPG per team)
      const blkProb =
        zone === 'rim'
          ? clamp(0.115 + (oppIDef - 0.72) * 0.11, 0.05, 0.19)
          : zone === 'mid'
            ? 0.038
            : 0.012;
      if (rng.chance(blkProb)) {
        const blocker = rng.weightedPick(defUnits, blkWeights);
        blocker.blk++;
        if (rng.chance(offRebRateBase * 0.85)) {
          rng.weightedPick(offUnits, rebOffWeights).reb++;
          remaining++;
        } else {
          rng.weightedPick(defUnits, rebDefWeights).reb++;
        }
        continue;
      }

      // Make probability calibrated to NBA averages (~36.5% 3P, ~61% Rim, ~44% Mid)
      let makeProb: number;
      if (zone === 'three') {
        makeProb = clamp(0.338 + (shooter.three - 0.74) * 0.28 - (oppPDef - 0.72) * 0.14 + homeEdge + defThreeMod, 0.20, 0.46);
      } else if (zone === 'rim') {
        makeProb = clamp(0.605 + (shooter.rim - 0.74) * 0.32 - (oppIDef - 0.72) * 0.19 + homeEdge + defRimMod, 0.38, 0.75);
      } else {
        makeProb = clamp(0.432 + (shooter.mid - 0.72) * 0.30 - (oppPDef - 0.72) * 0.15 + homeEdge, 0.26, 0.57);
      }

      if (rng.chance(makeProb)) {
        const pts = zone === 'three' ? 3 : 2;
        shooter.fgm++;
        if (zone === 'three') shooter.tpm++;
        shooter.pts += pts;
        if (offIsHome) homeScore += pts;
        else awayScore += pts;

        // Assist credit (concentrated strongly on primary playmakers & PGs)
        const astProb =
          zone === 'three'
            ? 0.82
            : offTactics?.offenseSystem === 'motion'
              ? 0.72
              : zone === 'rim'
                ? 0.58
                : 0.46;
        if (rng.chance(astProb)) {
          const candidates = offUnits.filter((u) => u !== shooter);
          if (candidates.length > 0) {
            const assister = rng.weightedPick(
              candidates,
              candidates.map((u) => {
                const handlerBoost = 0.72 + (u.player.tendencies.pnrHandler / 35) * 0.65;
                return Math.max(0.02, Math.pow(Math.max(0.2, u.play), 3.1) * handlerBoost * (u.minSec / 1800));
              }),
            );
            assister.ast++;
          }
        }

        // And-1 bonus (~6% on rim makes, ~2% on mid)
        if ((zone === 'rim' && rng.chance(0.065)) || (zone === 'mid' && rng.chance(0.02))) {
          const fouler = rng.weightedPick(defUnits, pfWeights);
          fouler.pf = Math.min(6, fouler.pf + 1);
          shooter.fta++;
          if (rng.chance(clamp(shooter.player.freeThrow / 100, 0.52, 0.94))) {
            shooter.ftm++;
            shooter.pts++;
            if (offIsHome) homeScore += 1;
            else awayScore += 1;
          }
        }
      } else {
        // Miss -> Rebound
        if (rng.chance(offRebRateBase)) {
          rng.weightedPick(offUnits, rebOffWeights).reb++;
          remaining++;
        } else {
          rng.weightedPick(defUnits, rebDefWeights).reb++;
        }
      }
    }
  };

  // Regulation (48 min)
  simHalfPossessions(basePoss, homeUnits, awayUnits, true, input.homeTactics, input.awayTactics, awayPDef, awayIDef);
  simHalfPossessions(basePoss, awayUnits, homeUnits, false, input.awayTactics, input.homeTactics, homePDef, homeIDef);

  // Overtime loop if tied
  let overtimes = 0;
  while (homeScore === awayScore && overtimes < 6) {
    overtimes++;
    // Add ~5 min to starters
    for (const u of homeUnits.slice(0, 5)) u.minSec += 300;
    for (const u of awayUnits.slice(0, 5)) u.minSec += 300;
    simHalfPossessions(10, homeUnits.slice(0, 6), awayUnits.slice(0, 6), true, input.homeTactics, input.awayTactics, awayPDef, awayIDef);
    simHalfPossessions(10, awayUnits.slice(0, 6), homeUnits.slice(0, 6), false, input.awayTactics, input.homeTactics, homePDef, homeIDef);
  }
  if (homeScore === awayScore) {
    // Guaranteed tie-break after 6 OTs
    homeUnits[0].pts += 2;
    homeUnits[0].fgm += 1;
    homeUnits[0].fga += 1;
    homeScore += 2;
  }

  // Approximate realistic +/- proportional to margin and minutes played
  const margin = homeScore - awayScore;
  const assignPM = (units: SimUnit[], teamMargin: number) => {
    for (const u of units) {
      const share = u.minSec / 2880;
      u.plusMinus = Math.round(teamMargin * share + rng.range(-5, 5));
    }
  };
  assignPM(homeUnits, margin);
  assignPM(awayUnits, -margin);

  const toBox = (units: SimUnit[]): PlayerBoxScore[] =>
    units
      .map((u) => ({
        playerId: u.player.id,
        name: u.player.name,
        shortName: u.player.shortName,
        pos: u.player.pos,
        jersey: u.player.jersey,
        ovr: u.player.ovr,
        isUser: false,
        isOnCourt: u.isStarter,
        minSec: u.minSec,
        pts: u.pts,
        reb: u.reb,
        ast: u.ast,
        stl: u.stl,
        blk: u.blk,
        tov: u.tov,
        pf: u.pf,
        fgm: u.fgm,
        fga: u.fga,
        tpm: u.tpm,
        tpa: u.tpa,
        ftm: u.ftm,
        fta: u.fta,
        energy: 78,
        plusMinus: u.plusMinus,
        mildKnock: false,
        hotCold: 'normal' as const,
        recentStreak: 0,
      }))
      .sort((a, b) => b.pts - a.pts || b.minSec - a.minSec);

  return {
    homeTeamId: input.homeTeam.id,
    awayTeamId: input.awayTeam.id,
    box: {
      homeScore,
      awayScore,
      overtimes,
      homeBox: toBox(homeUnits),
      awayBox: toBox(awayUnits),
    },
  };
}

/**
 * 4-Tier Realistic Post-Game Injury Roll.
 * Checks players who actually logged minutes; weighted by durability, age, minutes & training focus.
 */
export function rollPostGameInjuries(
  players: FranchisePlayer[],
  box: PlayerBoxScore[],
  trainingFocus: TrainingFocus,
  rng: SeededRng,
): Array<{ playerId: string; injury: PlayerInjury }> {
  const results: Array<{ playerId: string; injury: PlayerInjury }> = [];
  const trainingMult =
    trainingFocus === 'recovery' ? 0.65 : trainingFocus === 'conditioning' ? 1.15 : 1.0;

  for (const row of box) {
    if (row.minSec < 360) continue; // < 6 min played -> negligible risk
    const p = players.find((x) => x.id === row.playerId);
    if (!p || p.injury) continue;

    // Base chance ~0.32% per player-game (~2.8% per team-game across 9 rotation players)
    const minFactor = clamp(row.minSec / 1800, 0.4, 1.5);
    const durFactor = clamp(1.45 - (p.stats.durability / 100) * 0.9, 0.55, 1.45);
    const ageFactor = p.age >= 33 ? 1.35 : p.age >= 30 ? 1.15 : 0.95;
    const prob = 0.0028 * minFactor * durFactor * ageFactor * trainingMult;

    if (rng.chance(prob)) {
      const r = rng.next();
      const tier: InjuryTier = r < 0.53 ? 1 : r < 0.84 ? 2 : r < 0.97 ? 3 : 4;
      const meta = INJURY_TIER_META[tier];
      const days = rng.int(meta.minDays, meta.maxDays);
      const name = rng.pick(meta.names);
      results.push({
        playerId: p.id,
        injury: {
          tier,
          name,
          daysRemaining: days,
          totalDays: days,
        },
      });
    }
  }
  return results;
}
