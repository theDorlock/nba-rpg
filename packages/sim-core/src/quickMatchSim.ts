import { getEffectiveComposites, hasBadge } from './ratings';
import { SeededRng } from './rng';
import {
  buildRosterTacticProfile,
  computeSharedChemistryFgMod,
  computeSharedChemistryTovMod,
  computeTacticImpact,
  deriveTeamTactics,
  zoneFgModFor,
} from './tacticModifiers';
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
  homeB2B?: boolean;
  awayB2B?: boolean;
  homeTrainingFocus?: TrainingFocus;
  awayTrainingFocus?: TrainingFocus;
  homeMinutesMap?: Record<string, number>;
  awayMinutesMap?: Record<string, number>;
  homeLoadManagement?: boolean;
  awayLoadManagement?: boolean;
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
  energy: number;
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
  // Dynamic per-quarter refreshed composites
  rim: number;
  mid: number;
  post: number;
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
  postShare: number;
  moraleChemMod: number;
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

function refreshUnitComposites(
  u: SimUnit,
  quarter: number,
  isClutch: boolean,
  tactics: CoachTactics,
): void {
  const c = getEffectiveComposites(u.player, u.energy, u.pf, quarter, false, isClutch);
  const mod = u.moraleChemMod;
  let usage = Math.pow(Math.max(0.08, c.usageWeight), 0.52) * (u.minSec / 1800);
  if (tactics.primaryOptionId === u.player.id) {
    usage *= tactics.offenseSystem === 'iso_star' ? 1.32 : 1.18;
  } else if (tactics.secondaryOptionId === u.player.id) {
    usage *= 1.09;
  }
  // Foul trouble & foul-out cut usage authentically
  if (u.pf >= 6) usage = 0;
  else if ((quarter <= 2 && u.pf >= 3) || (quarter === 3 && u.pf >= 4) || u.pf >= 5) usage *= 0.45;

  u.rim = c.rimFinish * mod;
  u.mid = ((c.midRange + c.floater) / 2) * mod;
  u.post = c.post * mod;
  u.three = c.threePt * mod;
  u.play = c.playmaking * mod;
  u.sec = c.ballSecurity * mod;
  u.pDef = c.perimeterDef * mod;
  u.iDef = c.interiorDef * mod;
  u.stlR = c.stealRate * mod;
  u.blkR = c.blockRate * mod;
  u.rebR = c.rebounding * mod;
  u.foulDraw = c.foulDraw * mod;
  u.usage = usage;
}

function buildSimUnits(
  roster: FranchisePlayer[],
  starterIds: string[] | undefined,
  tactics: CoachTactics,
  chemistry: number,
  isB2B: boolean,
  isPlayoff: boolean,
  minutesMap?: Record<string, number>,
  loadManagementB2B?: boolean,
): SimUnit[] {
  const { rotation: defaultRotation, starterSet } = selectActiveRotation(roster, starterIds, isPlayoff);

  // If user configured a 240-minute rotation map with at least 5 active players, honor it directly!
  const healthy = roster.filter((p) => !p.injury);
  const activePool = healthy.length >= 5 ? healthy : roster;
  const customActive =
    minutesMap && Object.keys(minutesMap).length > 0
      ? activePool.filter((p) => (minutesMap[p.id] ?? 0) > 0)
      : [];
  const rotation = customActive.length >= 5 ? customActive : defaultRotation;

  // Target total team minutes = 240 min (14400 sec) in regulation
  const starterWeights = isPlayoff ? [37, 36, 35, 34, 32] : [35, 34, 33, 31, 30];
  const benchWeights = isPlayoff ? [24, 18, 14, 10] : [22, 18, 15, 13, 9];

  const starters = rotation.filter((p) => starterSet.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const bench = rotation.filter((p) => !starterSet.has(p.id)).sort((a, b) => b.ovr - a.ovr);

  const rawMin = new Map<string, number>();
  let totalMin = 0;

  if (customActive.length >= 5 && minutesMap) {
    for (const p of rotation) {
      let m = clamp(minutesMap[p.id] ?? 0, 1, 44);
      if (isB2B && loadManagementB2B && (p.age >= 31 || p.stats.durability < 75)) {
        m = Math.max(10, m - 7); // Trim aging/fragile minutes on Back-to-Back!
      }
      rawMin.set(p.id, m);
      totalMin += m;
    }
  } else {
    starters.forEach((p, idx) => {
      let m = starterWeights[idx] ?? 29;
      if (isB2B && loadManagementB2B && (p.age >= 31 || p.stats.durability < 75)) {
        m = Math.max(18, m - 7);
      }
      rawMin.set(p.id, m);
      totalMin += m;
    });
    bench.forEach((p, idx) => {
      let m = benchWeights[idx] ?? 8;
      if (isB2B && loadManagementB2B) m += 3;
      rawMin.set(p.id, m);
      totalMin += m;
    });
  }

  const scale = 240 / Math.max(1, totalMin);
  const chemMod = 1.0; // Chemistry now applied identically to Live 2D via computeSharedChemistryFgMod/TovMod
  void chemistry;

  return rotation.map((p) => {
    const moraleMod = 0.96 + (clamp(p.morale, 0, 100) / 100) * 0.07; // 0.96 .. 1.03
    const minSec = Math.round((rawMin.get(p.id) ?? 10) * scale * 60);
    const startEnergy = isB2B ? (hasBadge(p, 'ironMan') ? 94 : 87) : 100;

    const t = p.tendencies;
    const threeWeight = Math.max(4, t.spotUp + t.offScreen * 0.8 + p.stats.topThree * 0.25);
    const rimWeight = Math.max(4, t.cut + t.pnrRoller + t.transition * 0.7 + p.stats.layup * 0.22);
    const postWeight = Math.max(2, t.postUp * 1.15 + (p.pos === 'C' || p.pos === 'PF' ? 8 : 1));
    const midWeight = Math.max(4, t.iso * 0.6 + t.pnrHandler * 0.4 + p.stats.midRange * 0.18);
    const sumW = threeWeight + rimWeight + postWeight + midWeight;

    let threeShare = threeWeight / sumW;
    let rimShare = rimWeight / sumW;
    let postShare = postWeight / sumW;

    if (tactics.offenseSystem === 'five_out') {
      threeShare = clamp(threeShare + 0.10, 0.12, 0.72);
      postShare *= 0.4;
    } else if (tactics.offenseSystem === 'post_up') {
      postShare = clamp(postShare + 0.14, 0.08, 0.48);
      threeShare *= 0.82;
    } else if (tactics.offenseSystem === 'pnr_heavy') {
      rimShare = clamp(rimShare + 0.07, 0.15, 0.65);
    } else if (tactics.offenseSystem === 'motion') {
      threeShare = clamp(threeShare + 0.05, 0.12, 0.66);
    }

    const unit: SimUnit = {
      player: p,
      isStarter: starterSet.has(p.id),
      minSec,
      energy: startEnergy,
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
      rim: 0.7,
      mid: 0.7,
      post: 0.7,
      three: 0.7,
      play: 0.7,
      sec: 0.7,
      pDef: 0.7,
      iDef: 0.7,
      stlR: 0.7,
      blkR: 0.7,
      rebR: 0.7,
      foulDraw: 0.7,
      usage: 0.2,
      threeShare,
      rimShare,
      postShare,
      moraleChemMod: chemMod * moraleMod,
    };
    refreshUnitComposites(unit, 1, false, tactics);
    return unit;
  });
}

function teamWeightedAvg(units: SimUnit[], fn: (u: SimUnit) => number): number {
  let num = 0;
  let den = 0;
  for (const u of units) {
    if (u.pf >= 6) continue;
    num += fn(u) * u.minSec;
    den += u.minSec;
  }
  return den > 0 ? num / den : 0.7;
}

/**
 * Calibrated Quarter-by-Quarter NBA Match Simulator (~0.25ms/game) sharing
 * the EXACT same `tacticModifiers.ts` core as Live 2D CoachMatchEngine!
 * Honors all 5 offense systems, all 5 defense schemes (with real pros/cons),
 * stamina/ironMan/B2B fatigue, 6-foul foul-out, Q4 clutchGene, chemistry & morale.
 */
export function simulateQuickGame(input: QuickSimInput): QuickSimResult {
  const rng = new SeededRng(input.seed);
  const isPlayoff = !!input.isPlayoff;

  const homeTactics = input.homeTactics ?? deriveTeamTactics(input.homeRoster, input.homeTeam.coach);
  const awayTactics = input.awayTactics ?? deriveTeamTactics(input.awayRoster, input.awayTeam.coach);

  const homeUnits = buildSimUnits(
    input.homeRoster,
    input.homeStarterIds,
    homeTactics,
    input.homeChemistry ?? 76,
    Boolean(input.homeB2B),
    isPlayoff,
    input.homeMinutesMap,
    input.homeLoadManagement,
  );
  const awayUnits = buildSimUnits(
    input.awayRoster,
    input.awayStarterIds,
    awayTactics,
    input.awayChemistry ?? 76,
    Boolean(input.awayB2B),
    isPlayoff,
    input.awayMinutesMap,
    input.awayLoadManagement,
  );

  const homeProfile = buildRosterTacticProfile(homeUnits.map((u) => u.player));
  const awayProfile = buildRosterTacticProfile(awayUnits.map((u) => u.player));
  const homeOffImpact = computeTacticImpact(homeTactics, awayTactics, homeProfile, awayProfile);
  const awayOffImpact = computeTacticImpact(awayTactics, homeTactics, awayProfile, homeProfile);
  const homeChem = input.homeChemistry ?? 76;
  const awayChem = input.awayChemistry ?? 76;

  // Subtle authentic in-season training impact (shooting / defense)
  if (input.homeTrainingFocus === 'shooting') {
    homeOffImpact.threeFgMod += 0.008;
    homeOffImpact.midFgMod += 0.008;
  } else if (input.homeTrainingFocus === 'defense') {
    awayOffImpact.rimFgMod -= 0.008;
    awayOffImpact.threeFgMod -= 0.007;
  }
  if (input.awayTrainingFocus === 'shooting') {
    awayOffImpact.threeFgMod += 0.008;
    awayOffImpact.midFgMod += 0.008;
  } else if (input.awayTrainingFocus === 'defense') {
    homeOffImpact.rimFgMod -= 0.008;
    homeOffImpact.threeFgMod -= 0.007;
  }

  // Pace calculation (~101 baseline possessions per team, split across 4 quarters)
  const totalPoss = Math.round(
    clamp(101.0 + (homeOffImpact.pacePossDelta + awayOffImpact.pacePossDelta) * 0.45 + rng.range(-4, 4), 93, 112),
  );
  const qPossBase = Math.floor(totalPoss / 4);
  const qPossRem = totalPoss - qPossBase * 4;

  let homeScore = 0;
  let awayScore = 0;

  const simQuarterPossessions = (
    possCount: number,
    offUnits: SimUnit[],
    defUnits: SimUnit[],
    offIsHome: boolean,
    offChemistry: number,
    oppDefScheme: CoachTactics['defenseScheme'],
    impact: ReturnType<typeof computeTacticImpact>,
    oppPDef: number,
    oppIDef: number,
  ) => {
    const activeOff = offUnits.filter((u) => u.pf < 6);
    const activeDef = defUnits.filter((u) => u.pf < 6);
    const offPool = activeOff.length >= 5 ? activeOff : offUnits;
    const defPool = activeDef.length >= 5 ? activeDef : defUnits;

    const offWeights = offPool.map((u) => Math.max(0.05, u.usage));
    const rebOffWeights = offPool.map((u) => Math.max(0.05, Math.pow(Math.max(0.2, u.rebR), 2.4) * (u.minSec / 1800)));
    const rebDefWeights = defPool.map((u) => Math.max(0.05, Math.pow(Math.max(0.2, u.rebR), 2.4) * (u.minSec / 1800)));
    const stlWeights = defPool.map((u) => Math.max(0.03, Math.pow(Math.max(0.2, u.stlR), 3.0) * (u.minSec / 1800)));
    const blkWeights = defPool.map((u) => Math.max(0.02, Math.pow(Math.max(0.18, u.blkR), 5.0) * (u.minSec / 1800)));
    const pfWeights = defPool.map((u) => Math.max(0.05, (1.15 - u.pDef * 0.4) * (u.minSec / 1800)));
    const homeEdge = offIsHome ? 0.014 : -0.01;
    const chemFgMod = computeSharedChemistryFgMod(offChemistry);
    const chemTovMod = computeSharedChemistryTovMod(offChemistry);
    const offRebRateBase = clamp(0.23 + impact.offRebMod, 0.13, 0.34);

    let remaining = possCount;
    while (remaining > 0) {
      remaining--;
      const shooter = rng.weightedPick(offPool, offWeights);

      // 1. Turnover check (with shared chemistry & roster-fit tactic TOV mod!)
      const tovProb = clamp(
        0.13 + (0.72 - shooter.sec) * 0.08 + impact.tovMod + chemTovMod - (offIsHome ? 0.005 : 0),
        0.075,
        0.24,
      );
      if (rng.chance(tovProb)) {
        shooter.tov++;
        if (rng.chance(0.56)) {
          rng.weightedPick(defPool, stlWeights).stl++;
        }
        continue;
      }

      // 2. Shot zone selection — DEFENSE SCHEME ACTUALLY SHIFTS OPPONENT SHOT SELECTION!
      let threeS = shooter.threeShare;
      let rimS = shooter.rimShare;
      let postS = shooter.postShare;
      let midS = Math.max(0.05, 1 - threeS - rimS - postS);

      if (oppDefScheme === 'zone_23') {
        threeS *= 1.32; // Zone invites 3-point attempts!
        rimS *= 0.72;
        postS *= 0.78;
      } else if (oppDefScheme === 'drop') {
        midS *= 1.38; // Drop concedes pull-up midrange & floaters!
        threeS *= 1.12;
        rimS *= 0.74;
      } else if (oppDefScheme === 'switch') {
        postS *= 1.28; // Switch creates post & mid ISO mismatches!
        midS *= 1.22;
        threeS *= 0.86;
      }
      const totalS = threeS + rimS + postS + midS;
      const rZone = rng.next() * totalS;
      const zone: 'three' | 'rim' | 'post' | 'mid' =
        rZone < threeS
          ? 'three'
          : rZone < threeS + rimS
            ? 'rim'
            : rZone < threeS + rimS + postS
              ? 'post'
              : 'mid';

      // 3. Shooting foul check (respects press/PnR/ISO foul draw modifiers!)
      const foulProb = clamp(
        (zone === 'rim' || zone === 'post' ? 0.165 : zone === 'mid' ? 0.085 : 0.022) +
          (shooter.foulDraw - 0.68) * 0.12 +
          impact.defFoulMod,
        0.012,
        0.30,
      );
      if (rng.chance(foulProb)) {
        const fouler = rng.weightedPick(defPool, pfWeights);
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
            rng.weightedPick(offPool, rebOffWeights).reb++;
            remaining++;
          } else {
            rng.weightedPick(defPool, rebDefWeights).reb++;
          }
        }
        continue;
      }

      // 4. Field Goal attempt
      shooter.fga++;
      if (zone === 'three') shooter.tpa++;

      // Block check
      const blkProb =
        zone === 'rim'
          ? clamp(0.11 + (oppIDef - 0.72) * 0.11 + impact.blkMod, 0.04, 0.20)
          : zone === 'post' || zone === 'mid'
            ? clamp(0.036 + impact.blkMod * 0.4, 0.015, 0.09)
            : 0.01;
      if (rng.chance(blkProb)) {
        rng.weightedPick(defPool, blkWeights).blk++;
        if (rng.chance(offRebRateBase * 0.85)) {
          rng.weightedPick(offPool, rebOffWeights).reb++;
          remaining++;
        } else {
          rng.weightedPick(defPool, rebDefWeights).reb++;
        }
        continue;
      }

      // Make probability with unified shared tactic & chemistry modifiers!
      const tacZoneMod = zoneFgModFor(impact, zone) + chemFgMod;
      let makeProb: number;
      if (zone === 'three') {
        makeProb = clamp(
          0.34 + (shooter.three - 0.74) * 0.28 - (oppPDef - 0.72) * 0.14 + homeEdge + tacZoneMod,
          0.20,
          0.47,
        );
      } else if (zone === 'rim') {
        makeProb = clamp(
          0.602 + (shooter.rim - 0.74) * 0.32 - (oppIDef - 0.72) * 0.19 + homeEdge + tacZoneMod,
          0.36,
          0.76,
        );
      } else if (zone === 'post') {
        makeProb = clamp(
          0.485 + (shooter.post - 0.72) * 0.30 - (oppIDef - 0.72) * 0.18 + homeEdge + tacZoneMod,
          0.30,
          0.68,
        );
      } else {
        makeProb = clamp(
          0.432 + (shooter.mid - 0.72) * 0.30 - (oppPDef - 0.72) * 0.15 + homeEdge + tacZoneMod,
          0.25,
          0.58,
        );
      }

      if (rng.chance(makeProb)) {
        const pts = zone === 'three' ? 3 : 2;
        shooter.fgm++;
        if (zone === 'three') shooter.tpm++;
        shooter.pts += pts;
        if (offIsHome) homeScore += pts;
        else awayScore += pts;

        // Assist credit (respects shared offense system astProbMod!)
        const baseAstProb =
          zone === 'three' ? 0.82 : zone === 'rim' ? 0.58 : zone === 'post' ? 0.48 : 0.45;
        const astProb = clamp(baseAstProb + impact.astProbMod, 0.28, 0.90);
        if (rng.chance(astProb)) {
          const candidates = offPool.filter((u) => u !== shooter);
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

        // And-1 bonus
        if (((zone === 'rim' || zone === 'post') && rng.chance(0.065)) || (zone === 'mid' && rng.chance(0.02))) {
          const fouler = rng.weightedPick(defPool, pfWeights);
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
        if (rng.chance(offRebRateBase)) {
          rng.weightedPick(offPool, rebOffWeights).reb++;
          remaining++;
        } else {
          rng.weightedPick(defPool, rebDefWeights).reb++;
        }
      }
    }
  };

  // === INTERLEAVED 4-QUARTER SIMULATION WITH REAL FATIGUE, FOUL TROUBLE & Q4 CLUTCH ===
  const drainQuarterEnergy = (units: SimUnit[], tactics: CoachTactics, focus: TrainingFocus | undefined, q: number) => {
    const pressMult = tactics.defenseScheme === 'press' ? 1.32 : 1.0;
    const paceMult = tactics.pace === 'fast' ? 1.15 : tactics.pace === 'slow' ? 0.92 : 1.0;
    const condMult = focus === 'conditioning' ? 0.90 : 1.0;
    const halfRest = q === 2 ? 12 : 4;
    for (const u of units) {
      const minShare = u.minSec / 2880;
      const staminaScale = 1.22 - (u.player.stats.stamina / 100) * 0.45;
      const ironMult = hasBadge(u.player, 'ironMan') ? 0.75 : 1.0;
      const drain = 13.5 * minShare * staminaScale * ironMult * pressMult * paceMult * condMult;
      u.energy = clamp(u.energy - drain + halfRest, 22, 100);
    }
  };

  for (let q = 1; q <= 4; q++) {
    const isClutch = q === 4 && Math.abs(homeScore - awayScore) <= 10;
    for (const u of homeUnits) refreshUnitComposites(u, q, isClutch, homeTactics);
    for (const u of awayUnits) refreshUnitComposites(u, q, isClutch, awayTactics);

    const homePDef = teamWeightedAvg(homeUnits, (u) => u.pDef);
    const homeIDef = teamWeightedAvg(homeUnits, (u) => u.iDef);
    const awayPDef = teamWeightedAvg(awayUnits, (u) => u.pDef);
    const awayIDef = teamWeightedAvg(awayUnits, (u) => u.iDef);

    const qPoss = qPossBase + (q <= qPossRem ? 1 : 0);
    simQuarterPossessions(qPoss, homeUnits, awayUnits, true, homeChem, awayTactics.defenseScheme, homeOffImpact, awayPDef, awayIDef);
    simQuarterPossessions(qPoss, awayUnits, homeUnits, false, awayChem, homeTactics.defenseScheme, awayOffImpact, homePDef, homeIDef);

    drainQuarterEnergy(homeUnits, homeTactics, input.homeTrainingFocus, q);
    drainQuarterEnergy(awayUnits, awayTactics, input.awayTrainingFocus, q);
  }

  // Overtime loop if tied
  let overtimes = 0;
  while (homeScore === awayScore && overtimes < 6) {
    overtimes++;
    for (const u of homeUnits.slice(0, 5)) u.minSec += 300;
    for (const u of awayUnits.slice(0, 5)) u.minSec += 300;
    for (const u of homeUnits) refreshUnitComposites(u, 4 + overtimes, true, homeTactics);
    for (const u of awayUnits) refreshUnitComposites(u, 4 + overtimes, true, awayTactics);

    const homePDef = teamWeightedAvg(homeUnits, (u) => u.pDef);
    const homeIDef = teamWeightedAvg(homeUnits, (u) => u.iDef);
    const awayPDef = teamWeightedAvg(awayUnits, (u) => u.pDef);
    const awayIDef = teamWeightedAvg(awayUnits, (u) => u.iDef);

    simQuarterPossessions(10, homeUnits.slice(0, 6), awayUnits.slice(0, 6), true, homeChem, awayTactics.defenseScheme, homeOffImpact, awayPDef, awayIDef);
    simQuarterPossessions(10, awayUnits.slice(0, 6), homeUnits.slice(0, 6), false, awayChem, homeTactics.defenseScheme, awayOffImpact, homePDef, homeIDef);
  }
  if (homeScore === awayScore) {
    homeUnits[0].pts += 2;
    homeUnits[0].fgm += 1;
    homeUnits[0].fga += 1;
    homeScore += 2;
  }

  // Realistic +/- proportional to margin and minutes played
  const margin = homeScore - awayScore;
  const assignPM = (units: SimUnit[], teamMargin: number) => {
    for (const u of units) {
      const share = u.minSec / 2880;
      u.plusMinus = Math.round(teamMargin * share + rng.range(-4, 4));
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
        energy: Math.round(u.energy),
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
  isB2BLoadManaged = false,
): Array<{ playerId: string; injury: PlayerInjury }> {
  const results: Array<{ playerId: string; injury: PlayerInjury }> = [];
  const trainingMult =
    trainingFocus === 'recovery' ? 0.65 : trainingFocus === 'conditioning' ? 1.15 : 1.0;
  const loadMgmtMult = isB2BLoadManaged ? 0.6 : 1.0;

  for (const row of box) {
    if (row.minSec < 360) continue; // < 6 min played -> negligible risk
    const p = players.find((x) => x.id === row.playerId);
    if (!p || p.injury) continue;

    // Authentic NBA injury frequency (~6-7 distinct knocks/team/season, ~64% Tier 1 minor, ~2% Tier 4)
    const minFactor = clamp(row.minSec / 1800, 0.4, 1.5);
    const durFactor = clamp(1.45 - (p.stats.durability / 100) * 0.9, 0.55, 1.45);
    const ageFactor = p.age >= 33 ? 1.35 : p.age >= 30 ? 1.15 : 0.95;
    const ironMult = hasBadge(p, 'ironMan') ? 0.65 : 1.0;
    const prob = 0.0165 * minFactor * durFactor * ageFactor * trainingMult * ironMult * loadMgmtMult;

    if (rng.chance(prob)) {
      const r = rng.next();
      const tier: InjuryTier = r < 0.64 ? 1 : r < 0.89 ? 2 : r < 0.98 ? 3 : 4;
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
