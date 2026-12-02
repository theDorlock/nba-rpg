import {
  NBA_CBA,
  type DraftPick,
  type FranchisePlayer,
  type FranchiseState,
} from './franchiseTypes';
import { formatSeasonDate } from './scheduleGenerator';

export interface TeamCapSummary {
  teamId: string;
  payrollM: number;
  capSpaceM: number;
  taxSpaceM: number;
  luxuryTaxBillM: number;
  rosterCount: number;
  statusLabel: 'Cap Altı' | 'Cap Üstü' | 'Lüks Vergisi' | '1. Apron' | '2. Apron';
  statusColor: string;
}

export function getTeamCapSummary(state: FranchiseState, teamId: string): TeamCapSummary {
  const roster = state.players.filter((p) => p.teamId === teamId);
  const payrollM = Math.round(roster.reduce((s, p) => s + p.salaryM, 0) * 10) / 10;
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
    capSpaceM,
    taxSpaceM,
    luxuryTaxBillM,
    rosterCount: roster.length,
    statusLabel,
    statusColor,
  };
}

/**
 * Nonlinear NBA GM trade value curve (0..1000+ scale):
 * Franchise superstars (92+ OVR, young) cannot be bought with 4 average role players.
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
  const contractAdjust = salaryDelta * (salaryDelta < 0 ? 4.2 * Math.min(3, yearsLeft * 0.6) : 2.4);

  // Severe injury discount
  const injuryPenalty =
    player.injury?.tier === 4 ? 0.72 : player.injury?.tier === 3 ? 0.88 : player.injury ? 0.96 : 1.0;

  return Math.round(Math.max(8, (baseSkill * ageFactor + potUpside + contractAdjust) * injuryPenalty));
}

export function evaluatePickTradeValue(pick: DraftPick, state: FranchiseState): number {
  const st = state.standings[pick.originalTeamId];
  const gamesPlayed = st ? st.wins + st.losses : 0;
  let winPct = 0.5;
  if (gamesPlayed >= 6 && st) {
    winPct = st.wins / gamesPlayed;
  } else {
    // Early season: estimate strength from top-5 OVR
    const top5 = state.players
      .filter((p) => p.teamId === pick.originalTeamId)
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 5);
    const avgOvr = top5.reduce((s, p) => s + p.ovr, 0) / Math.max(1, top5.length);
    winPct = Math.max(0.2, Math.min(0.8, 0.5 + (avgOvr - 80) * 0.032));
  }

  const yearsOut = Math.max(0, pick.year - state.seasonYear);
  const timeDiscount = Math.pow(0.93, yearsOut);

  if (pick.round === 1) {
    // Projected top lottery pick (~320) vs late contender 1st (~95)
    const lotteryStrength = Math.pow(Math.max(0, 0.78 - winPct) / 0.58, 1.55);
    return Math.round((85 + lotteryStrength * 265) * timeDiscount);
  }
  // 2nd round pick (~22..52)
  const early2nd = Math.max(0, 0.75 - winPct);
  return Math.round((20 + early2nd * 45) * timeDiscount);
}

export interface TradePackage {
  playerIds: string[];
  pickIds: string[];
}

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

export function evaluateTradeProposal(
  state: FranchiseState,
  userTeamId: string,
  partnerTeamId: string,
  userOffers: TradePackage,
  partnerOffers: TradePackage,
): TradeEvaluationResult {
  const reasons: string[] = [];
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

  // Check roster size constraints (12..18)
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

  // NBA CBA Salary Matching check for both sides
  const checkSalaryMatch = (
    teamLabel: string,
    cap: TeamCapSummary,
    outM: number,
    inM: number,
  ) => {
    const newPayroll = cap.payrollM - outM + inM;
    if (newPayroll <= NBA_CBA.SALARY_CAP_M) return; // Under cap -> always legal!
    const isApron = cap.payrollM >= NBA_CBA.FIRST_APRON_M;
    const maxAllowedIn = isApron ? outM * 1.1 + 0.5 : outM * 1.25 + 2.5;
    if (inM > maxAllowedIn + 0.05) {
      const diff = (inM - maxAllowedIn).toFixed(1);
      reasons.push(
        `${teamLabel} maaş eşleşmesi uymuyor (Gelen $${inM.toFixed(1)}M > İzin verilen $${maxAllowedIn.toFixed(1)}M; $${diff}M fazla).`,
      );
    }
  };

  if (userPlayers.length > 0 || partnerPlayers.length > 0) {
    checkSalaryMatch('Senin takımının', userCap, userOutgoingSalaryM, partnerOutgoingSalaryM);
    checkSalaryMatch('Rakip takımın', partnerCap, partnerOutgoingSalaryM, userOutgoingSalaryM);
  }

  // AI GM Valuation (bundle penalty prevents 5 bench scrubs buying 1 superstar)
  const bundleValue = (players: FranchisePlayer[], picks: DraftPick[]): number => {
    const pVals = players.map((p) => evaluatePlayerTradeValue(p, state.seasonYear)).sort((a, b) => b - a);
    const pkVals = picks.map((pk) => evaluatePickTradeValue(pk, state)).sort((a, b) => b - a);
    let total = 0;
    pVals.forEach((v, idx) => {
      // Diminishing weight on extra filler pieces beyond top 2 assets
      const mult = idx === 0 ? 1.0 : idx === 1 ? 0.94 : idx === 2 ? 0.84 : 0.72;
      total += v * mult;
    });
    pkVals.forEach((v, idx) => {
      total += v * (idx < 2 ? 1.0 : 0.9);
    });
    return Math.round(total);
  };

  const userOutgoingValue = bundleValue(userPlayers, userPicks);
  const partnerOutgoingValue = bundleValue(partnerPlayers, partnerPicks);

  // Superstar protection: if partner gives up a 90+ OVR franchise star, demand slight premium
  const partnerTopOvr = Math.max(0, ...partnerPlayers.map((p) => p.ovr));
  const userTopOvr = Math.max(0, ...userPlayers.map((p) => p.ovr));
  const starPremium = partnerTopOvr >= 90 && userTopOvr < 88 ? 1.14 : partnerTopOvr >= 86 ? 1.05 : 1.0;

  const requiredValue = Math.max(10, partnerOutgoingValue * starPremium);
  const fairnessRatio = partnerOutgoingValue > 0 ? userOutgoingValue / requiredValue : 0;

  const valid = reasons.length === 0;
  const aiAccepts = valid && fairnessRatio >= 0.97;

  let aiMessage: string;
  if (!valid) {
    aiMessage = 'NBA Maaş Tavanı veya kadro kuralları nedeniyle bu takas şu an onaylanamaz.';
  } else if (fairnessRatio >= 1.12) {
    aiMessage = 'GM: "Bu teklif tam aradığımız paket! Hiç düşünmeden el sıkışıyoruz."';
  } else if (fairnessRatio >= 0.97) {
    aiMessage = 'GM: "İki taraf için de adil ve mantıklı bir anlaşma. Takası onaylıyoruz!"';
  } else if (fairnessRatio >= 0.84) {
    aiMessage = 'GM: "Çok yaklaştık ama biraz eksik kalıyor. Bir 2. tur hakkı veya rotasyon oyuncusu eklerseniz anlaşırız."';
  } else if (fairnessRatio >= 0.65) {
    aiMessage = 'GM: "Değer olarak geride kalıyor. En azından 1. tur draft hakkı veya daha etkili bir oyuncu görmemiz lazım."';
  } else {
    aiMessage = 'GM: "Bu paketle çekirdek oyuncularımızı bırakmamız mümkün değil. Teklifi ciddi şekilde güçlendirmelisiniz."';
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
