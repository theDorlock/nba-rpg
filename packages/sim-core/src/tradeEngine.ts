import {
  NBA_CBA,
  type DraftPick,
  type FranchisePlayer,
  type FranchiseState,
} from './franchiseTypes';
import { formatSeasonDate } from './scheduleGenerator';
import type { Position } from './types';

export interface TeamCapSummary {
  teamId: string;
  payrollM: number;
  deadCapM: number;
  capSpaceM: number;
  taxSpaceM: number;
  luxuryTaxBillM: number;
  rosterCount: number;
  statusLabel: 'Cap Altı' | 'Cap Üstü' | 'Lüks Vergisi' | '1. Apron' | '2. Apron';
  statusColor: string;
}

export type TeamStrategyMode = 'contender' | 'playoff' | 'rebuilding';

export interface TeamStrategyProfile {
  mode: TeamStrategyMode;
  label: string;
  shortLabel: string;
  color: string;
  wantsPicks: boolean;
  wantsVeterans: boolean;
}

export function getTeamCapSummary(state: FranchiseState, teamId: string): TeamCapSummary {
  const roster = state.players.filter((p) => p.teamId === teamId);
  const deadCapM = teamId === state.userTeamId ? Math.round((state.userDeadCapM ?? 0) * 10) / 10 : 0;
  const payrollM = Math.round((roster.reduce((s, p) => s + p.salaryM, 0) + deadCapM) * 10) / 10;
  const capSpaceM = Math.round((NBA_CBA.SALARY_CAP_M - payrollM) * 10) / 10;
  const taxSpaceM = Math.round((NBA_CBA.LUXURY_TAX_M - payrollM) * 10) / 10;

  // Simplified progressive NBA Luxury Tax calculation
  let luxuryTaxBillM = 0;
  if (payrollM > NBA_CBA.LUXURY_TAX_M) {
    const over = payrollM - NBA_CBA.LUXURY_TAX_M;
    luxuryTaxBillM = Math.round((over * 1.75 + Math.max(0, over - 15) * 1.25) * 10) / 10;
  }

  let statusLabel: TeamCapSummary['statusLabel'] = 'Cap Altı';
  let statusColor = '#22c55e';
  if (payrollM >= NBA_CBA.SECOND_APRON_M) {
    statusLabel = '2. Apron';
    statusColor = '#ef4444';
  } else if (payrollM >= NBA_CBA.FIRST_APRON_M) {
    statusLabel = '1. Apron';
    statusColor = '#f97316';
  } else if (payrollM >= NBA_CBA.LUXURY_TAX_M) {
    statusLabel = 'Lüks Vergisi';
    statusColor = '#facc15';
  } else if (payrollM >= NBA_CBA.SALARY_CAP_M) {
    statusLabel = 'Cap Üstü';
    statusColor = '#38bdf8';
  }

  return {
    teamId,
    payrollM,
    deadCapM,
    capSpaceM,
    taxSpaceM,
    luxuryTaxBillM,
    rosterCount: roster.length,
    statusLabel,
    statusColor,
  };
}

function computeTeamTop5Stats(state: FranchiseState, teamId: string): { avgOvr: number; avgAge: number } {
  const top5 = state.players
    .filter((p) => p.teamId === teamId)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 5);
  const n = Math.max(1, top5.length);
  return {
    avgOvr: top5.reduce((s, p) => s + p.ovr, 0) / n,
    avgAge: top5.reduce((s, p) => s + p.age, 0) / n,
  };
}

function computeLeagueAvgTop5Ovr(state: FranchiseState): number {
  let sum = 0;
  for (const t of state.teams) sum += computeTeamTop5Stats(state, t.id).avgOvr;
  return sum / Math.max(1, state.teams.length);
}

/**
 * Classifies an NBA franchise into Contender / Playoff / Rebuilding based on live standings & league-relative top-5 talent.
 * Drives authentic AI GM trade valuations, pick premiums, veteran discounts, and untouchables.
 */
export function getTeamStrategyProfile(state: FranchiseState, teamId: string): TeamStrategyProfile {
  const { avgOvr: avgTop5Ovr, avgAge: avgTop5Age } = computeTeamTop5Stats(state, teamId);

  const st = state.standings[teamId];
  const gp = st ? st.wins + st.losses : 0;
  let winPct: number;
  if (gp >= 12 && st) {
    winPct = st.wins / gp;
  } else {
    const leagueAvg = computeLeagueAvgTop5Ovr(state);
    winPct = Math.max(0.22, Math.min(0.78, 0.5 + (avgTop5Ovr - leagueAvg) * 0.055));
  }

  if (winPct >= 0.57) {
    return {
      mode: 'contender',
      label: '🏆 Şampiyonluk Adayı',
      shortLabel: 'Şampiyonluk',
      color: '#facc15',
      wantsPicks: false,
      wantsVeterans: true,
    };
  }
  if (winPct < 0.43 || (avgTop5Age <= 25.0 && winPct < 0.48)) {
    return {
      mode: 'rebuilding',
      label: '🏗️ Yeniden Yapılanma',
      shortLabel: 'Yeniden Yap.',
      color: '#38bdf8',
      wantsPicks: true,
      wantsVeterans: false,
    };
  }
  return {
    mode: 'playoff',
    label: '🎯 Playoff Yarışı',
    shortLabel: 'Playoff',
    color: '#22c55e',
    wantsPicks: false,
    wantsVeterans: true,
  };
}

export function isPlayerUntouchable(player: FranchisePlayer, strategy: TeamStrategyProfile): boolean {
  if (player.ovr >= 91 && player.age <= 28) return true;
  if (strategy.mode === 'rebuilding' && player.ovr >= 86 && player.age <= 24 && player.potential >= 90) return true;
  return false;
}

/**
 * Nonlinear NBA GM trade value curve (-280..1000+ scale):
 *  - Franchise superstars (92+ OVR, young) cannot be bought with 4 average role players.
 *  - Massively overpaid multi-year contracts carry TRUE NEGATIVE value (require draft picks to dump!).
 */
export function evaluatePlayerTradeValue(player: FranchisePlayer, seasonYear: number): number {
  const effectiveOvr = Math.max(58, player.ovr);
  const baseSkill = Math.pow(Math.max(0, effectiveOvr - 64) / 30, 2.35) * 720;

  // Youth & potential upside
  const ageFactor =
    player.age <= 22 ? 1.28 : player.age <= 25 ? 1.15 : player.age <= 29 ? 1.0 : player.age <= 32 ? 0.84 : player.age <= 35 ? 0.62 : 0.42;
  const potUpside = Math.max(0, player.potential - player.ovr) * (player.age <= 24 ? 6.5 : 2.2);

  // Fair salary benchmark vs actual salary
  const fairSalary = Math.max(2.4, Math.pow(Math.max(0, effectiveOvr - 68) / 26, 2.0) * 52);
  const yearsLeft = Math.max(1, player.contractExp - seasonYear);
  const salaryDelta = fairSalary - player.salaryM; // positive = bargain contract, negative = overpaid
  const contractAdjust = salaryDelta * (salaryDelta < 0 ? 4.4 * Math.min(3.2, yearsLeft * 0.72) : 2.4);

  // Severe injury discount (compounds negative contracts if severely injured & overpaid)
  const injuryPenalty =
    player.injury?.tier === 4 ? 0.72 : player.injury?.tier === 3 ? 0.88 : player.injury ? 0.96 : 1.0;

  const rawValue = (baseSkill * ageFactor + potUpside) * injuryPenalty + contractAdjust;
  if (rawValue < 0) {
    // True negative asset (albatross contract) — cannot be dumped for a throwaway 2nd rounder!
    return Math.round(Math.max(-280, rawValue));
  }
  return Math.round(Math.max(6, rawValue));
}

/**
 * Evaluates a draft pick with Anti-Cheese Future Mean Regression:
 * Picks 2+ years in the future progressively regress toward league-average (.500),
 * preventing 1-season tanking from artificially inflating 2030-2033 picks!
 */
export function evaluatePickTradeValue(pick: DraftPick, state: FranchiseState): number {
  const st = state.standings[pick.originalTeamId];
  const gamesPlayed = st ? st.wins + st.losses : 0;
  let currentWinPct = 0.5;
  if (gamesPlayed >= 8 && st) {
    currentWinPct = st.wins / gamesPlayed;
  } else {
    const avgOvr = computeTeamTop5Stats(state, pick.originalTeamId).avgOvr;
    const leagueAvg = computeLeagueAvgTop5Ovr(state);
    currentWinPct = Math.max(0.22, Math.min(0.78, 0.5 + (avgOvr - leagueAvg) * 0.055));
  }

  const yearsOut = Math.max(1, pick.year - state.seasonYear);
  // Year +1 uses live standing; Year +2..+7 regress steadily toward .500 league average!
  const currentWeight = yearsOut <= 1 ? 1.0 : Math.pow(0.48, yearsOut - 1);
  const projectedWinPct = currentWinPct * currentWeight + 0.5 * (1 - currentWeight);
  const timeDiscount = Math.pow(0.92, Math.max(0, yearsOut - 1));

  if (pick.round === 1) {
    const lotteryStrength = Math.pow(Math.max(0, 0.78 - projectedWinPct) / 0.58, 1.55);
    return Math.round((85 + lotteryStrength * 255) * timeDiscount);
  }
  const early2nd = Math.max(0, 0.75 - projectedWinPct);
  return Math.round((18 + early2nd * 42) * timeDiscount);
}

/** Qualitative asset badge for UI (replaces raw numeric exploit values!) */
export function getPlayerValueTier(
  player: FranchisePlayer,
  seasonYear: number,
  ownerStrategy?: TeamStrategyProfile,
): { label: string; color: string } {
  if (ownerStrategy && isPlayerUntouchable(player, ownerStrategy)) {
    return { label: '🔒 Dokunulmaz', color: '#facc15' };
  }
  const v = evaluatePlayerTradeValue(player, seasonYear);
  if (v < 0) return { label: '📉 Kötü Kontrat', color: '#ef4444' };
  if (v >= 520) return { label: '★ Süperstar', color: '#facc15' };
  if (v >= 320) return { label: 'A+ Yıldız', color: '#fb923c' };
  if (v >= 175) return { label: 'A İlk 5', color: '#38bdf8' };
  if (v >= 85) return { label: 'B Rotasyon', color: '#22c55e' };
  return { label: 'C Yedek', color: '#94a3b8' };
}

export function getPickValueTier(pick: DraftPick, state: FranchiseState): { label: string; color: string } {
  if (pick.round === 2) return { label: '2. Tur', color: '#94a3b8' };
  const v = evaluatePickTradeValue(pick, state);
  if (v >= 220) return { label: 'Lotarya', color: '#facc15' };
  if (v >= 145) return { label: 'Orta 1.T', color: '#38bdf8' };
  return { label: 'Geç 1.T', color: '#22c55e' };
}

export interface TradePackage {
  playerIds: string[];
  pickIds: string[];
}

export type GmReactionTier = 'invalid' | 'insulted' | 'far' | 'close' | 'deal' | 'steal';

export interface TradeEvaluationResult {
  valid: boolean;
  aiAccepts: boolean;
  reasons: string[];
  aiMessage: string;
  userOutgoingSalaryM: number;
  partnerOutgoingSalaryM: number;
  userOutgoingValue: number;
  partnerOutgoingValue: number;
  fairnessRatio: number; // > 1.0 means partner gets more value
  partnerStrategy: TeamStrategyProfile;
  gmReactionTier: GmReactionTier;
  gmReactionLabel: string;
  gmReactionPct: number; // 0..100 visual meter for GM Tepki Barı
}

export function canTradeNow(state: FranchiseState): { allowed: boolean; reason?: string } {
  if (state.phase === 'play_in' || state.phase === 'playoffs') {
    return { allowed: false, reason: 'Play-In ve Playoff süresince takas penceresi kapalıdır.' };
  }
  if (state.phase === 'regular_season' && state.currentDay > state.tradeDeadlineDay) {
    return {
      allowed: false,
      reason: `Takas Son Günü (${formatSeasonDate(state.seasonYear, state.tradeDeadlineDay)}) geçti! Sezon arasında yeniden açılacak.`,
    };
  }
  return { allowed: true };
}

/**
 * Authentic NBA Stepien Rule:
 * No franchise may trade future 1st-round picks such that they are left with ZERO 1st-round picks
 * in two consecutive future drafts.
 */
function checkStepienRule(
  teamLabel: string,
  teamId: string,
  outgoingPicks: DraftPick[],
  incomingPicks: DraftPick[],
  state: FranchiseState,
): string | null {
  const outgoingFirsts = outgoingPicks.filter((pk) => pk.round === 1);
  if (outgoingFirsts.length === 0) return null;

  const outIds = new Set(outgoingFirsts.map((pk) => pk.id));
  const futureYearsWithFirst = new Set<number>();

  for (const pk of state.draftPicks) {
    if (pk.round === 1 && pk.year > state.seasonYear && pk.ownerTeamId === teamId && !outIds.has(pk.id)) {
      futureYearsWithFirst.add(pk.year);
    }
  }
  for (const pk of incomingPicks) {
    if (pk.round === 1 && pk.year > state.seasonYear) {
      futureYearsWithFirst.add(pk.year);
    }
  }

  const maxYear = state.seasonYear + 7;
  for (let yr = state.seasonYear + 1; yr < maxYear; yr++) {
    if (!futureYearsWithFirst.has(yr) && !futureYearsWithFirst.has(yr + 1)) {
      return `Stepien Kuralı İhlali: ${teamLabel} üst üste 2 sezon (${yr} ve ${yr + 1}) 1. tur draft hakkı olmadan kalamaz.`;
    }
  }
  return null;
}

export function evaluateTradeProposal(
  state: FranchiseState,
  userTeamId: string,
  partnerTeamId: string,
  userOffers: TradePackage,
  partnerOffers: TradePackage,
): TradeEvaluationResult {
  const reasons: string[] = [];
  const partnerStrategy = getTeamStrategyProfile(state, partnerTeamId);
  const windowCheck = canTradeNow(state);
  if (!windowCheck.allowed && windowCheck.reason) {
    reasons.push(windowCheck.reason);
  }

  const userPlayers = userOffers.playerIds
    .map((id) => state.players.find((p) => p.id === id && p.teamId === userTeamId))
    .filter((p): p is FranchisePlayer => p !== undefined);
  const partnerPlayers = partnerOffers.playerIds
    .map((id) => state.players.find((p) => p.id === id && p.teamId === partnerTeamId))
    .filter((p): p is FranchisePlayer => p !== undefined);

  const userPicks = userOffers.pickIds
    .map((id) => state.draftPicks.find((pk) => pk.id === id && pk.ownerTeamId === userTeamId))
    .filter((pk): pk is DraftPick => pk !== undefined);
  const partnerPicks = partnerOffers.pickIds
    .map((id) => state.draftPicks.find((pk) => pk.id === id && pk.ownerTeamId === partnerTeamId))
    .filter((pk): pk is DraftPick => pk !== undefined);

  if (userPlayers.length + userPicks.length === 0 || partnerPlayers.length + partnerPicks.length === 0) {
    reasons.push('Her iki taraf da en az 1 oyuncu veya draft hakkı eklemelidir.');
  }

  const userOutgoingSalaryM = Math.round(userPlayers.reduce((s, p) => s + p.salaryM, 0) * 10) / 10;
  const partnerOutgoingSalaryM = Math.round(partnerPlayers.reduce((s, p) => s + p.salaryM, 0) * 10) / 10;

  // Check roster size constraints (12..20)
  const userCap = getTeamCapSummary(state, userTeamId);
  const partnerCap = getTeamCapSummary(state, partnerTeamId);
  const userAfterCount = userCap.rosterCount - userPlayers.length + partnerPlayers.length;
  const partnerAfterCount = partnerCap.rosterCount - partnerPlayers.length + userPlayers.length;

  if (userAfterCount > NBA_CBA.MAX_ROSTER) {
    reasons.push(`Senin kadro limitin aşılıyor (${userAfterCount}/${NBA_CBA.MAX_ROSTER}).`);
  } else if (userAfterCount < NBA_CBA.MIN_ROSTER) {
    reasons.push(`Kadronda en az ${NBA_CBA.MIN_ROSTER} oyuncu kalmalı (${userAfterCount}).`);
  }
  if (partnerAfterCount > NBA_CBA.MAX_ROSTER) {
    reasons.push(`Rakip takım kadro limiti aşılıyor (${partnerAfterCount}/${NBA_CBA.MAX_ROSTER}).`);
  } else if (partnerAfterCount < NBA_CBA.MIN_ROSTER) {
    reasons.push(`Rakip takımda en az ${NBA_CBA.MIN_ROSTER} oyuncu kalmalı (${partnerAfterCount}).`);
  }

  // Authentic NBA Stepien Rule for both teams
  const userStepienErr = checkStepienRule('Senin takımın', userTeamId, userPicks, partnerPicks, state);
  if (userStepienErr) reasons.push(userStepienErr);
  const partnerStepienErr = checkStepienRule('Rakip takım', partnerTeamId, partnerPicks, userPicks, state);
  if (partnerStepienErr) reasons.push(partnerStepienErr);

  // Authentic NBA CBA Salary Matching + Post-Trade 1st & 2nd Apron Restrictions
  const checkSalaryMatch = (
    teamLabel: string,
    cap: TeamCapSummary,
    outPlayers: FranchisePlayer[],
    inPlayers: FranchisePlayer[],
    outM: number,
    inM: number,
  ) => {
    const newPayroll = cap.payrollM - outM + inM;
    if (newPayroll <= NBA_CBA.SALARY_CAP_M) return; // Under cap -> always legal!

    // Crossing into 1st or 2nd Apron DURING a trade immediately triggers that Apron's hard-cap rules!
    const effectivePayroll = Math.max(cap.payrollM, newPayroll);
    const isSecondApron = effectivePayroll >= NBA_CBA.SECOND_APRON_M;
    const isFirstApron = effectivePayroll >= NBA_CBA.FIRST_APRON_M;

    if (isSecondApron) {
      // 2nd Apron Rule 1: Cannot aggregate multiple outgoing players to acquire a higher single contract!
      const maxOutSingle = Math.max(0, ...outPlayers.map((p) => p.salaryM));
      const maxInSingle = Math.max(0, ...inPlayers.map((p) => p.salaryM));
      if (outPlayers.length > 1 && maxInSingle > maxOutSingle + 0.1) {
        reasons.push(
          `2. Apron Kuralı (${teamLabel}): Birden fazla oyuncunun maaşını birleştirip daha yüksek maaşlı ($${maxInSingle.toFixed(1)}M) tek oyuncu alamazsınız (Takas sonrası bordro $${newPayroll.toFixed(1)}M).`,
        );
      }
      // 2nd Apron Rule 2: Cannot take back more salary than sent out (100% hard cap)
      if (inM > outM + 0.1) {
        reasons.push(
          `2. Apron Kuralı (${teamLabel}): Takas sonrası 2. Apron ($${NBA_CBA.SECOND_APRON_M}M) aşılıyor — gelen maaş ($${inM.toFixed(1)}M) gönderileni ($${outM.toFixed(1)}M) aşamaz.`,
        );
      }
      return;
    }

    const maxAllowedIn = isFirstApron ? outM * 1.0 + 0.5 : outM * 1.25 + 2.5;
    if (inM > maxAllowedIn + 0.05) {
      const diff = (inM - maxAllowedIn).toFixed(1);
      reasons.push(
        `${teamLabel} maaş eşleşmesi uymuyor${isFirstApron ? ' (1. Apron Sınırı)' : ''} (Gelen $${inM.toFixed(1)}M > İzin verilen $${maxAllowedIn.toFixed(1)}M; $${diff}M fazla).`,
      );
    }
  };

  if (userPlayers.length > 0 || partnerPlayers.length > 0) {
    checkSalaryMatch('Senin takımının', userCap, userPlayers, partnerPlayers, userOutgoingSalaryM, partnerOutgoingSalaryM);
    checkSalaryMatch('Rakip takımın', partnerCap, partnerPlayers, userPlayers, partnerOutgoingSalaryM, userOutgoingSalaryM);
  }

  // === PARTNER POSITIONAL NEED MAP ===
  const partnerOutIds = new Set(partnerPlayers.map((p) => p.id));
  const partnerRemainingRoster = state.players.filter(
    (p) => p.teamId === partnerTeamId && !partnerOutIds.has(p.id),
  );
  const strongPosCount: Record<Position, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
  for (const rp of partnerRemainingRoster) {
    if (rp.ovr >= 77) strongPosCount[rp.pos]++;
  }

  // === STRATEGY-AWARE AI GM VALUATION (supports both positive & negative contracts!) ===
  const evalAssetForPartner = (p: FranchisePlayer, isPartnerLosing: boolean): number => {
    let val = evaluatePlayerTradeValue(p, state.seasonYear);

    if (val < 0) {
      // Negative-value bad contract: contenders hate absorbing dead money; rebuilders slightly more open (for picks!)
      if (partnerStrategy.mode === 'contender') {
        val *= isPartnerLosing ? 1.0 : 1.22;
      } else if (partnerStrategy.mode === 'rebuilding') {
        val *= isPartnerLosing ? 0.90 : 0.85;
      }
      return val;
    }

    // 1. Strategy alignment (Contender vs Rebuilding vs Playoff)
    if (partnerStrategy.mode === 'rebuilding') {
      if (p.age <= 23 && p.potential >= 84) val *= 1.15;
      else if (p.age >= 31) val *= isPartnerLosing ? 0.90 : 0.72; // Rebuilders refuse to pay full value for aging vets!
    } else if (partnerStrategy.mode === 'contender') {
      if (p.ovr >= 82 && p.age <= 34) val *= isPartnerLosing ? 1.14 : 1.09; // Contenders prize win-now stars!
      if (p.ovr < 75 && p.age <= 21) val *= 0.88; // Raw projects help less right now
    }

    // 2. Positional need for incoming players (prevents hoarding 5 PGs on an AI team)
    if (!isPartnerLosing) {
      const count = strongPosCount[p.pos];
      if (count === 0 && p.ovr >= 77) val *= 1.10; // Fills glaring starting hole!
      else if (count >= 3) val *= 0.82; // Already logjammed at this position!
    }

    return val;
  };

  const evalPickForPartner = (pk: DraftPick, isPartnerLosing: boolean): number => {
    let val = evaluatePickTradeValue(pk, state);
    if (partnerStrategy.mode === 'rebuilding') {
      val *= pk.round === 1 ? (isPartnerLosing ? 1.22 : 1.16) : 1.08;
    } else if (partnerStrategy.mode === 'contender') {
      val *= isPartnerLosing ? 0.96 : 0.88;
    }
    return val;
  };

  const bundleValue = (
    players: FranchisePlayer[],
    picks: DraftPick[],
    isPartnerLosing: boolean,
  ): number => {
    const rawPVals = players.map((p) => evalAssetForPartner(p, isPartnerLosing));
    const posVals = rawPVals.filter((v) => v >= 0).sort((a, b) => b - a);
    const negVals = rawPVals.filter((v) => v < 0);
    const pkVals = picks.map((pk) => evalPickForPartner(pk, isPartnerLosing)).sort((a, b) => b - a);
    let total = 0;
    posVals.forEach((v, idx) => {
      // Steep diminishing weight on extra filler players so 5 scrubs can NEVER buy a star!
      const mult = idx === 0 ? 1.0 : idx === 1 ? 0.92 : idx === 2 ? 0.76 : 0.58;
      total += v * mult;
    });
    // Negative-value bad contracts ALWAYS count at 100% weight (cannot be diluted in slot 4!)
    for (const nv of negVals) {
      total += nv;
    }
    pkVals.forEach((v, idx) => {
      total += v * (idx < 2 ? 1.0 : idx === 2 ? 0.88 : 0.78);
    });
    return Math.round(total);
  };

  const userOutgoingValue = bundleValue(userPlayers, userPicks, false);
  const partnerOutgoingValue = bundleValue(partnerPlayers, partnerPicks, true);

  // Untouchable & Superstar protection
  const untouchableAsked = partnerPlayers.find((p) => isPlayerUntouchable(p, partnerStrategy));
  const userHasBadContract = userPlayers.some((p) => evaluatePlayerTradeValue(p, state.seasonYear) < -25);
  const partnerTopOvr = Math.max(0, ...partnerPlayers.map((p) => p.ovr));
  const userTopOvr = Math.max(0, ...userPlayers.map((p) => p.ovr));

  let starPremium = 1.0;
  if (untouchableAsked && userTopOvr < 90) {
    starPremium = 1.38; // Requires a historic haul to pry away a franchise cornerstone!
  } else if (partnerTopOvr >= 90 && userTopOvr < 88) {
    starPremium = 1.20;
  } else if (partnerTopOvr >= 86) {
    starPremium = 1.07;
  }

  let fairnessRatio: number;
  if (partnerOutgoingValue > 0) {
    const requiredValue = Math.max(10, partnerOutgoingValue * starPremium);
    fairnessRatio = userOutgoingValue / requiredValue;
  } else {
    // Partner is net-dumping a negative-value contract! Accept if user's net package >= partner's net + 8
    const gap = userOutgoingValue - (partnerOutgoingValue + 8);
    fairnessRatio = gap >= 0 ? 1.02 + Math.min(0.4, gap / 160) : Math.max(0.15, 0.96 + gap / 160);
  }

  const valid = reasons.length === 0;
  const aiAccepts = valid && fairnessRatio >= 0.98;

  let gmReactionTier: GmReactionTier;
  let gmReactionLabel: string;
  let gmReactionPct: number;
  let aiMessage: string;

  if (!valid) {
    gmReactionTier = 'invalid';
    gmReactionLabel = 'CBA Kural İhlali';
    gmReactionPct = 0;
    aiMessage = 'NBA CBA (Maaş Tavanı, Stepien veya Apron) kuralları nedeniyle bu takas onaylanamaz.';
  } else if (fairnessRatio >= 1.14) {
    gmReactionTier = 'steal';
    gmReactionLabel = 'Anında Kabul!';
    gmReactionPct = 100;
    aiMessage = `GM (${partnerStrategy.shortLabel}): "Bu teklif stratejimize mükemmel uyuyor! Hiç düşünmeden el sıkışıyoruz."`;
  } else if (fairnessRatio >= 0.98) {
    gmReactionTier = 'deal';
    gmReactionLabel = 'El Sıkışma';
    gmReactionPct = Math.min(96, Math.round(80 + (fairnessRatio - 0.98) * 100));
    aiMessage = `GM (${partnerStrategy.shortLabel}): "İki taraf için de mantıklı bir paket. Takası onaylıyoruz!"`;
  } else if (fairnessRatio >= 0.84) {
    gmReactionTier = 'close';
    gmReactionLabel = 'Pazarlık Yakın';
    gmReactionPct = Math.round(56 + ((fairnessRatio - 0.84) / 0.14) * 22);
    aiMessage = userHasBadContract
      ? 'GM: "Bu ağır kontratı üstlenmemiz için paketi biraz daha tatlandırmalısınız (ek draft hakkı/genç)."'
      : partnerStrategy.mode === 'rebuilding'
        ? 'GM (Yeniden Yapılanma): "Çok yaklaştık! Bir draft hakkı veya genç bir rotasyon parçası eklerseniz anlaşırız."'
        : 'GM: "Çok yaklaştık ama biraz eksik kalıyor. Ek bir rotasyon oyuncusu veya draft hakkıyla el sıkışabiliriz."';
  } else if (fairnessRatio >= 0.62) {
    gmReactionTier = 'far';
    gmReactionLabel = 'Uzak';
    gmReactionPct = Math.round(28 + ((fairnessRatio - 0.62) / 0.22) * 26);
    aiMessage = untouchableAsked
      ? `GM: "${untouchableAsked.shortName} bizim dokunulmaz çekirdek yıldızımız! Onu bırakmak için tarihi bir paket gerekir."`
      : userHasBadContract
        ? 'GM: "Bu kadar yüksek maaşlı bir kontratı bedavaya almayız! Yanına mutlaka 1. tur draft hakkı eklemelisiniz."'
        : partnerStrategy.mode === 'rebuilding'
          ? 'GM (Yeniden Yapılanma): "Yaşlı kontratlar değil, 1. tur draft hakları ve genç yetenekler arıyoruz."'
          : 'GM: "Değer olarak geride kalıyor. En azından 1. tur draft hakkı veya ilk 5 seviyesinde bir oyuncu görmeliyiz."';
  } else {
    gmReactionTier = 'insulted';
    gmReactionLabel = 'Kesin Ret';
    gmReactionPct = Math.max(8, Math.round(Math.max(0, fairnessRatio) * 40));
    aiMessage = untouchableAsked
      ? `GM: "${untouchableAsked.shortName} kesinlikle takas masasında değil! Bu teklifi konuşmaya bile gerek yok."`
      : userHasBadContract
        ? 'GM: "Ağır ve verimsiz bir kontratı bize yıkamazsınız! Büyük draft tazminatı olmadan bu masaya oturmayız."'
        : 'GM: "Bu paketle çekirdek oyuncularımızı bırakmamız imkânsız. Teklifi baştan güçlendirmelisiniz."';
  }

  return {
    valid,
    aiAccepts,
    reasons,
    aiMessage,
    userOutgoingSalaryM,
    partnerOutgoingSalaryM,
    userOutgoingValue,
    partnerOutgoingValue,
    fairnessRatio,
    partnerStrategy,
    gmReactionTier,
    gmReactionLabel,
    gmReactionPct,
  };
}

/** Executes a validated trade directly on a cloned FranchiseState and logs news */
export function executeTradeOnState(
  state: FranchiseState,
  teamAId: string,
  teamBId: string,
  teamAOffers: TradePackage,
  teamBOffers: TradePackage,
): FranchiseState {
  const teamA = state.teams.find((t) => t.id === teamAId);
  const teamB = state.teams.find((t) => t.id === teamBId);

  const aPlayerSet = new Set(teamAOffers.playerIds);
  const bPlayerSet = new Set(teamBOffers.playerIds);
  const aPickSet = new Set(teamAOffers.pickIds);
  const bPickSet = new Set(teamBOffers.pickIds);

  const movedFromA: string[] = [];
  const movedFromB: string[] = [];

  const nextPlayers = state.players.map((p) => {
    if (aPlayerSet.has(p.id)) {
      movedFromA.push(p.shortName);
      return { ...p, teamId: teamBId, yearsWithTeam: 0, morale: Math.max(55, Math.min(88, p.morale - 3)) };
    }
    if (bPlayerSet.has(p.id)) {
      movedFromB.push(p.shortName);
      return { ...p, teamId: teamAId, yearsWithTeam: 0, morale: Math.max(58, Math.min(90, p.morale + 2)) };
    }
    return p;
  });

  const nextPicks = state.draftPicks.map((pk) => {
    if (aPickSet.has(pk.id)) {
      movedFromA.push(`${pk.year} ${pk.round}. Tur (${pk.originalTeamId})`);
      return { ...pk, ownerTeamId: teamBId };
    }
    if (bPickSet.has(pk.id)) {
      movedFromB.push(`${pk.year} ${pk.round}. Tur (${pk.originalTeamId})`);
      return { ...pk, ownerTeamId: teamAId };
    }
    return pk;
  });

  // Clean customStarterIds if any user starter was traded away
  const userRosterIds = new Set(nextPlayers.filter((p) => p.teamId === state.userTeamId).map((p) => p.id));
  const nextCustomStarters = state.customStarterIds.filter((id) => userRosterIds.has(id));

  const dateStr = formatSeasonDate(state.seasonYear, state.currentDay);
  const headline = `🔁 TAKAS: ${teamA?.abbrev ?? teamAId} ↔ ${teamB?.abbrev ?? teamBId}`;
  const detail = `${teamA?.abbrev} gönderdi: ${movedFromA.join(', ')} • ${teamB?.abbrev} gönderdi: ${movedFromB.join(', ')}`;

  const nextNews = [
    {
      id: `trade-${state.seasonYear}-${state.currentDay}-${teamAId}-${teamBId}-${state.news.length}`,
      day: state.currentDay,
      dateStr,
      category: 'trade' as const,
      headline,
      detail,
      teamIds: [teamAId, teamBId],
      important: teamAId === state.userTeamId || teamBId === state.userTeamId,
    },
    ...state.news,
  ].slice(0, 120);

  return {
    ...state,
    players: nextPlayers,
    draftPicks: nextPicks,
    customStarterIds: nextCustomStarters,
    news: nextNews,
    updatedAt: Date.now(),
  };
}

export interface SuggestedTradeOffer {
  partnerTeamId: string;
  partnerTeamName: string;
  userOffers: TradePackage;
  partnerOffers: TradePackage;
  summary: string;
  evaluation: TradeEvaluationResult;
}

/**
 * Finds up to 3 legal, AI-approved trade offers when the user puts a player on the Trade Block ("Teklif İste").
 */
export function findTradeBlockOffers(
  state: FranchiseState,
  userTeamId: string,
  shoppedPlayerId: string,
): SuggestedTradeOffer[] {
  const shopped = state.players.find((p) => p.id === shoppedPlayerId && p.teamId === userTeamId);
  if (!shopped) return [];

  const shoppedVal = evaluatePlayerTradeValue(shopped, state.seasonYear);
  const offers: SuggestedTradeOffer[] = [];

  for (const partner of state.teams) {
    if (partner.id === userTeamId) continue;
    const pRoster = state.players.filter((p) => p.teamId === partner.id);
    const pPicks = state.draftPicks
      .filter((pk) => pk.ownerTeamId === partner.id)
      .sort((a, b) => evaluatePickTradeValue(b, state) - evaluatePickTradeValue(a, state));

    // Find salary-compatible candidates from partner (respecting apron rules)
    const matchCandidates = pRoster
      .filter((cand) => {
        const val = evaluatePlayerTradeValue(cand, state.seasonYear);
        const salDiff = Math.abs(cand.salaryM - shopped.salaryM);
        const salOk = cand.salaryM <= shopped.salaryM * 1.12 + 0.5 && salDiff <= Math.max(5.5, shopped.salaryM * 0.25);
        return salOk && val >= shoppedVal * 0.32 && val <= shoppedVal * 1.06;
      })
      .sort((a, b) => evaluatePlayerTradeValue(b, state.seasonYear) - evaluatePlayerTradeValue(a, state.seasonYear))
      .slice(0, 4);

    for (const mainPiece of matchCandidates) {
      const mainVal = evaluatePlayerTradeValue(mainPiece, state.seasonYear);
      const partnerPickIds: string[] = [];
      let accVal = mainVal;
      for (const pk of pPicks) {
        if (accVal >= shoppedVal * 0.92 || partnerPickIds.length >= 2) break;
        const pv = evaluatePickTradeValue(pk, state);
        if (accVal + pv <= shoppedVal * 1.15) {
          partnerPickIds.push(pk.id);
          accVal += pv;
        }
      }

      const userPkg: TradePackage = { playerIds: [shopped.id], pickIds: [] };
      const partnerPkg: TradePackage = { playerIds: [mainPiece.id], pickIds: partnerPickIds };
      const evaluation = evaluateTradeProposal(state, userTeamId, partner.id, userPkg, partnerPkg);
      if (evaluation.valid && evaluation.aiAccepts) {
        const pickText =
          partnerPickIds.length > 0
            ? ` + ${partnerPickIds
                .map((pid) => {
                  const pk = pPicks.find((x) => x.id === pid);
                  return pk ? `${pk.year} ${pk.round}. Tur` : '';
                })
                .filter(Boolean)
                .join(' + ')}`
            : '';
        offers.push({
          partnerTeamId: partner.id,
          partnerTeamName: partner.fullName,
          userOffers: userPkg,
          partnerOffers: partnerPkg,
          summary: `${mainPiece.name} (${mainPiece.pos}, ${mainPiece.ovr} OVR, $${mainPiece.salaryM}M)${pickText}`,
          evaluation,
        });
        break;
      }
    }
    if (offers.length >= 5) break;
  }

  return offers.sort((a, b) => b.evaluation.partnerOutgoingValue - a.evaluation.partnerOutgoingValue).slice(0, 3);
}
