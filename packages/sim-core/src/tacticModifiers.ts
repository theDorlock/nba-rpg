import type {
  Coach,
  CoachTactics,
  DefenseScheme,
  Player,
  TeamOffenseSystem,
  TeamPace,
  TeamReboundFocus,
} from './types';

export type SimShotZone = 'rim' | 'floater' | 'mid' | 'post' | 'three' | 'corner3' | 'top3';

export interface RosterTacticProfile {
  avgPerimDef: number;
  maxIntDef: number;
  avgSpeed: number;
  avgReb: number;
  avgThree: number;
  avgBallSec: number;
}

export interface TacticImpact {
  rimFgMod: number;
  midFgMod: number;
  postFgMod: number;
  threeFgMod: number;
  tovMod: number;
  defFoulMod: number;
  blkMod: number;
  offRebMod: number;
  oppTransitionFgMod: number;
  astProbMod: number;
  staminaDrainMult: number;
  pacePossDelta: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Shared Chemistry FG% modifier used IDENTICALLY by both 2D CoachMatchEngine and QuickMatchSim */
export function computeSharedChemistryFgMod(chemistry: number): number {
  return ((clamp(chemistry, 0, 100) - 75) / 100) * 0.055; // -4.1% at 0, 0% at 75, +1.4% at 100
}

/** Shared Chemistry Turnover modifier (high-chemistry teams commit fewer sloppy passes) */
export function computeSharedChemistryTovMod(chemistry: number): number {
  return -((clamp(chemistry, 0, 100) - 75) / 100) * 0.022;
}

/** Extracts roster defensive/offensive profile from an active 5-man lineup or top rotation */
export function buildRosterTacticProfile(players: Player[]): RosterTacticProfile {
  const sample = players.length > 5 ? [...players].sort((a, b) => b.ovr - a.ovr).slice(0, 5) : players;
  const n = Math.max(1, sample.length);
  const avg = (fn: (p: Player) => number) => sample.reduce((s, p) => s + fn(p), 0) / n;
  return {
    avgPerimDef: avg((p) => p.stats.perimeterDefense),
    maxIntDef: sample.length > 0 ? Math.max(...sample.map((p) => p.stats.interiorDefense)) : 74,
    avgSpeed: avg((p) => p.stats.speed),
    avgReb: avg((p) => p.stats.rebounding),
    avgThree: avg((p) => (p.stats.topThree + p.stats.cornerThree) / 2),
    avgBallSec: avg((p) => (p.stats.ballHandle + p.stats.passAccuracy + p.stats.offensiveIQ) / 3),
  };
}

/** Maps a unified TacticImpact onto any shot zone used by QuickSim or Live 2D CoachMatchEngine */
export function zoneFgModFor(impact: TacticImpact, zone: SimShotZone): number {
  if (zone === 'rim') return impact.rimFgMod;
  if (zone === 'floater') return impact.rimFgMod * 0.65 + impact.midFgMod * 0.35;
  if (zone === 'post') return impact.postFgMod;
  if (zone === 'mid') return impact.midFgMod;
  return impact.threeFgMod; // three | corner3 | top3
}

/**
 * Derives realistic, roster-authentic CoachTactics for any of the 30 NBA teams
 * based on their top-5 player attributes and Head Coach personality.
 * Shared by both Live 2D CoachMatchEngine and Fast Season QuickMatchSim!
 */
export function deriveTeamTactics(roster: Player[], coach?: Coach): CoachTactics {
  const sorted = [...roster].sort((a, b) => b.ovr - a.ovr);
  const top5 = sorted.slice(0, 5);
  const avgOf = (fn: (p: Player) => number) =>
    top5.reduce((s, p) => s + fn(p), 0) / Math.max(1, top5.length);

  const avgThree = avgOf((p) => (p.stats.topThree + p.stats.cornerThree) / 2);
  const maxPost = top5.length > 0 ? Math.max(...top5.map((p) => p.stats.postControl)) : 65;
  const avgPass = avgOf((p) => (p.stats.passVision + p.stats.passAccuracy) / 2);
  const avgSpeed = avgOf((p) => p.stats.speed);
  const maxIntDef = top5.length > 0 ? Math.max(...top5.map((p) => p.stats.interiorDefense)) : 70;
  const avgPerimDef = avgOf((p) => p.stats.perimeterDefense);
  const avgReb = avgOf((p) => p.stats.rebounding);
  const pers = coach?.personality ?? 'balanced';

  const offenseSystem: TeamOffenseSystem =
    avgPass >= 72.5 && avgThree < 83 && pers !== 'players_coach'
      ? 'motion'
      : avgThree >= 80.5
        ? 'five_out'
        : maxPost >= 86
          ? 'post_up'
          : (sorted[0]?.ovr ?? 0) >= 91 && pers === 'players_coach'
            ? 'iso_star'
            : 'pnr_heavy';

  const pace: TeamPace =
    pers === 'strict' ? 'slow' : avgSpeed >= 79 || pers === 'players_coach' ? 'fast' : 'balanced';

  const defenseScheme: DefenseScheme =
    avgPerimDef >= 75.5 ? 'switch' : maxIntDef >= 84 ? 'drop' : avgPerimDef <= 70 ? 'zone_23' : 'man';

  const reboundFocus: TeamReboundFocus =
    avgReb >= 73.5 ? 'crash_glass' : pace === 'slow' ? 'protect_transition' : 'balanced';

  return {
    offenseSystem,
    pace,
    primaryOptionId: sorted[0]?.id ?? null,
    secondaryOptionId: sorted[1]?.id ?? null,
    defenseScheme,
    reboundFocus,
    intentionalFoul: false,
    foulUpThree: false,
    doubleTeamTargetId: null,
    stopperDefenderId: null,
    stopperTargetId: null,
    autoSubs: true,
  };
}

/**
 * Unified, Roster-Fit Rock-Paper-Scissors Tactical Core shared IDENTICALLY by
 * BOTH Live 2D CoachMatchEngine AND QuickMatchSim!
 *
 * Key Game Design Rules:
 *  - Every scheme's payoff depends on ROSTER FIT (slow bigs get burned in Switch; no rim protector weakens Drop).
 *  - ZERO universally dominant defense (Switch loses to mismatch ISO/Post & gets burned if perimDef is weak).
 *  - Press & Crash Glass are real situational weapons (not trap options and not free cheese).
 */
export function computeTacticImpact(
  offTactics: CoachTactics | undefined,
  defTactics: CoachTactics | undefined,
  offProfile?: RosterTacticProfile,
  defProfile?: RosterTacticProfile,
): TacticImpact {
  const offSys = offTactics?.offenseSystem ?? 'pnr_heavy';
  const offPace = offTactics?.pace ?? 'balanced';
  const offReb = offTactics?.reboundFocus ?? 'balanced';
  const defScheme = defTactics?.defenseScheme ?? 'man';
  const defReb = defTactics?.reboundFocus ?? 'balanced';

  const defPerim = defProfile?.avgPerimDef ?? 75;
  const defIntMax = defProfile?.maxIntDef ?? 80;
  const offBallSec = offProfile?.avgBallSec ?? 76;
  const offRebAvg = offProfile?.avgReb ?? 70;

  let rimFgMod = 0;
  let midFgMod = 0;
  let postFgMod = 0;
  let threeFgMod = 0;
  let tovMod = 0;
  let defFoulMod = 0;
  let blkMod = 0;
  let offRebMod = 0;
  let oppTransitionFgMod = 0;
  let astProbMod = 0;
  let staminaDrainMult = 1.0;
  let pacePossDelta = 0;

  // === OFFENSE SYSTEM TRADE-OFFS ===
  switch (offSys) {
    case 'pnr_heavy':
      rimFgMod += 0.016;
      defFoulMod += 0.022;
      astProbMod += 0.04;
      tovMod += 0.008;
      break;
    case 'five_out':
      threeFgMod += 0.014;
      rimFgMod += 0.01;
      offRebMod -= 0.025; // Perimeter spacing sacrifices offensive glass
      break;
    case 'motion':
      threeFgMod += 0.012;
      midFgMod += 0.012;
      astProbMod += 0.10;
      tovMod += 0.01;
      break;
    case 'post_up':
      postFgMod += 0.024;
      rimFgMod += 0.012;
      defFoulMod += 0.02;
      pacePossDelta -= 1.5;
      break;
    case 'iso_star':
      midFgMod += 0.016;
      defFoulMod += 0.025;
      tovMod -= 0.012;
      astProbMod -= 0.12;
      break;
  }

  // === PACE TRADE-OFFS ===
  if (offPace === 'fast') {
    pacePossDelta += 3.5;
    tovMod += 0.016;
    rimFgMod += 0.012;
    staminaDrainMult *= 1.15;
  } else if (offPace === 'slow') {
    pacePossDelta -= 3.5;
    tovMod -= 0.012;
    staminaDrainMult *= 0.9;
  }

  // === ROSTER-AWARE DEFENSE SCHEME TRADE-OFFS ===
  if (defScheme === 'zone_23') {
    const paintScale = clamp((defIntMax - 70) / 14, 0.55, 1.2);
    rimFgMod -= 0.056 * paintScale;
    postFgMod -= 0.046 * paintScale;
    threeFgMod += 0.042; // Zone always gives up perimeter 3s
    offRebMod += 0.045; // Harder to box out in Zone
  } else if (defScheme === 'drop') {
    // Drop coverage scales strongly with an elite rim protector (maxIntDef >= 82)!
    const dropScale = clamp((defIntMax - 72) / 13, 0.4, 1.25);
    rimFgMod -= 0.056 * dropScale;
    blkMod += 0.032 * dropScale;
    midFgMod += 0.044; // Pull-up midrange & floaters punish Drop!
    threeFgMod += 0.014;
  } else if (defScheme === 'switch') {
    // Switch ONLY shines with switchable wings/guards (avgPerimDef >= 75)!
    // Slow/poor perimeter lineups get blown by on switches!
    const switchFit = clamp((defPerim - 74) / 7, -1.0, 1.0); // -1 (bad fit) .. +1 (elite fit)
    if (switchFit >= 0) {
      threeFgMod -= 0.014 + switchFit * 0.012; // -1.4% to -2.6% 3P
      if (offSys === 'pnr_heavy') rimFgMod -= 0.022 + switchFit * 0.014;
      postFgMod += 0.034; // Mismatch bigs still punish switches!
      midFgMod += 0.014; // Iso mismatches get midrange separation
    } else {
      // Poor perimeter defense trying to switch -> burned by drives & mismatches!
      const penalty = Math.abs(switchFit);
      rimFgMod += 0.026 * penalty;
      midFgMod += 0.020 * penalty;
      postFgMod += 0.042;
      threeFgMod -= 0.004;
    }
  } else if (defScheme === 'press') {
    // Situational weapon: destroys sloppy ball-handlers (low avgBallSec), gets burned by disciplined teams!
    const handlerPunish = clamp((78 - offBallSec) / 10, -0.4, 1.0);
    tovMod += 0.042 + handlerPunish * 0.022; // +3.3% vs elite handlers, +6.4% vs sloppy teams!
    defFoulMod += 0.046;
    rimFgMod += 0.038 - handlerPunish * 0.01;
    threeFgMod += 0.018;
    pacePossDelta += 2.5;
    staminaDrainMult *= 1.32;
  }

  // === REBOUND / TRANSITION TRADE-OFFS ===
  const rebFit = clamp((offRebAvg - 68) / 10, 0.7, 1.25);
  if (offReb === 'crash_glass') {
    offRebMod += 0.038 * rebFit;
  } else if (offReb === 'protect_transition') {
    offRebMod -= 0.03;
  }
  if (defReb === 'crash_glass') {
    oppTransitionFgMod += 0.036;
    rimFgMod += 0.028;
    threeFgMod += 0.012;
  } else if (defReb === 'protect_transition') {
    oppTransitionFgMod -= 0.024;
    rimFgMod -= 0.014;
    threeFgMod -= 0.006;
  }

  return {
    rimFgMod,
    midFgMod,
    postFgMod,
    threeFgMod,
    tovMod,
    defFoulMod,
    blkMod,
    offRebMod,
    oppTransitionFgMod,
    astProbMod,
    staminaDrainMult,
    pacePossDelta,
  };
}
