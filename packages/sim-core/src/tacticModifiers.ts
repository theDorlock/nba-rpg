import type {
  Coach,
  CoachTactics,
  DefenseScheme,
  Player,
  TeamOffenseSystem,
  TeamPace,
  TeamReboundFocus,
} from './types';

export type SimShotZone = 'rim' | 'mid' | 'three' | 'post';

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
 * Unified Rock-Paper-Scissors Tactical Modifier Core shared between QuickMatchSim & CoachMatchEngine.
 * Guarantees EVERY scheme has authentic NBA pros AND cons (zero risk-free cheese buffs!).
 */
export function computeTacticImpact(
  offTactics: CoachTactics | undefined,
  defTactics: CoachTactics | undefined,
): TacticImpact {
  const offSys = offTactics?.offenseSystem ?? 'pnr_heavy';
  const offPace = offTactics?.pace ?? 'balanced';
  const offReb = offTactics?.reboundFocus ?? 'balanced';
  const defScheme = defTactics?.defenseScheme ?? 'man';
  const defReb = defTactics?.reboundFocus ?? 'balanced';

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
      rimFgMod += 0.018;
      defFoulMod += 0.022; // PnR drives draw fouls
      astProbMod += 0.04;
      tovMod += 0.008; // Ball-screen traffic turnover risk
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
      tovMod += 0.01; // Extra pass risk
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
      tovMod -= 0.012; // Lower team passing turnovers
      astProbMod -= 0.12;
      break;
  }

  // === PACE TRADE-OFFS ===
  if (offPace === 'fast') {
    pacePossDelta += 3.5;
    tovMod += 0.016;
    rimFgMod += 0.012;
    staminaDrainMult *= 1.16;
  } else if (offPace === 'slow') {
    pacePossDelta -= 3.5;
    tovMod -= 0.012;
    staminaDrainMult *= 0.9;
  }

  // === DEFENSE SCHEME TRADE-OFFS (NO FREE BUFFS!) ===
  if (defScheme === 'zone_23') {
    rimFgMod -= 0.055;
    postFgMod -= 0.045;
    threeFgMod += 0.038; // Zone gives up open 3s
    offRebMod += 0.04; // Harder to box out in Zone
  } else if (defScheme === 'drop') {
    rimFgMod -= 0.052;
    blkMod += 0.03;
    midFgMod += 0.042; // Drop concedes pull-up midrange & floaters!
    threeFgMod += 0.012;
  } else if (defScheme === 'switch') {
    // Shuts down PnR & perimeter spacing, but concedes post/ISO mismatches!
    threeFgMod -= 0.02;
    if (offSys === 'pnr_heavy') rimFgMod -= 0.032;
    if (offSys === 'post_up' || offSys === 'iso_star') {
      postFgMod += 0.042;
      midFgMod += 0.026;
    } else {
      postFgMod += 0.025;
    }
  } else if (defScheme === 'press') {
    // Forces turnovers, BUT risks defensive fouls, open-floor layups & heavy fatigue!
    tovMod += 0.036;
    defFoulMod += 0.055;
    rimFgMod += 0.052;
    threeFgMod += 0.025;
    pacePossDelta += 2.5;
  }

  // === REBOUND / TRANSITION TRADE-OFFS ===
  if (offReb === 'crash_glass') {
    offRebMod += 0.036;
  } else if (offReb === 'protect_transition') {
    offRebMod -= 0.03;
  }
  // If DEFENDING team crashed the offensive glass on their own possessions, offense punishes them in transition!
  if (defReb === 'crash_glass') {
    oppTransitionFgMod += 0.04;
    rimFgMod += 0.038;
    threeFgMod += 0.018;
  } else if (defReb === 'protect_transition') {
    oppTransitionFgMod -= 0.028;
    rimFgMod -= 0.018;
    threeFgMod -= 0.008;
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
