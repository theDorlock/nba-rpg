import type {
  BadgeId,
  Player,
  PlayerStats,
  PlayerTendencies,
  Position,
  RookieArchetype,
  RookieProfileInput,
} from './types';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

export interface CompositeRatings {
  rimFinish: number;
  floater: number;
  midRange: number;
  post: number;
  threePt: number;
  playmaking: number;
  ballSecurity: number;
  perimeterDef: number;
  interiorDef: number;
  stealRate: number;
  blockRate: number;
  rebounding: number;
  foulDraw: number;
  athleticism: number;
  usageWeight: number;
}

export function hasBadge(player: Player, badge: BadgeId): boolean {
  return player.badges.includes(badge);
}

/**
 * Computes effective composite ratings [0..1] modulated by real-time fatigue,
 * foul trouble, mild injury knock, and unlockable badges.
 */
export function getEffectiveComposites(
  player: Player,
  energy: number,
  fouls: number,
  quarter: number,
  mildKnock: boolean,
  isClutch: boolean,
): CompositeRatings {
  const s = player.stats;
  const fatigueFactor = 0.78 + 0.22 * Math.max(0, Math.min(1, energy / 100));
  const foulLimit = quarter <= 2 ? 3 : quarter === 3 ? 4 : 5;
  const foulFactor = fouls >= foulLimit ? 0.88 : 1.0;
  const knockFactor = mildKnock ? 0.91 : 1.0;
  const clutchBonus = isClutch && hasBadge(player, 'clutchGene') ? 0.06 : 0;

  const eff = (val: number) => Math.max(0.15, Math.min(1.05, (val / 100) * fatigueFactor * knockFactor));

  const rimBonus = hasBadge(player, 'posterizer') ? 0.05 : 0;
  const threeBonus =
    (hasBadge(player, 'catchAndShoot') ? 0.035 : 0) + (hasBadge(player, 'deadeye') ? 0.035 : 0);
  const playBonus = hasBadge(player, 'floorGeneral') ? 0.05 : 0;
  const perimDefBonus = hasBadge(player, 'perimeterLockdown') ? 0.06 : 0;
  const rimDefBonus = hasBadge(player, 'rimProtector') ? 0.07 : 0;
  const postBonus = hasBadge(player, 'postBulldozer') ? 0.06 : 0;

  const rimFinish = eff(s.layup * 0.55 + s.dunk * 0.3 + s.vertical * 0.15) + rimBonus + clutchBonus;
  const floater = eff(s.floater * 0.75 + s.offensiveIQ * 0.25) + clutchBonus * 0.5;
  const midRange = eff(s.midRange * 0.8 + s.offensiveIQ * 0.2) + clutchBonus;
  const post = eff(s.postControl * 0.65 + s.strength * 0.2 + s.floater * 0.15) + postBonus;
  const threePt = eff(s.topThree * 0.55 + s.cornerThree * 0.45) + threeBonus + clutchBonus;
  const playmaking = eff(s.passVision * 0.45 + s.passAccuracy * 0.35 + s.ballHandle * 0.2) + playBonus;
  const ballSecurity = eff(s.ballHandle * 0.55 + s.offensiveIQ * 0.3 + s.passAccuracy * 0.15);
  const perimeterDef = (eff(s.perimeterDefense * 0.6 + s.agility * 0.25 + s.defensiveIQ * 0.15) + perimDefBonus) * foulFactor;
  const interiorDef = (eff(s.interiorDefense * 0.55 + s.block * 0.25 + s.strength * 0.2) + rimDefBonus) * foulFactor;
  const stealRate = eff(s.steal * 0.65 + s.agility * 0.2 + s.defensiveIQ * 0.15) * foulFactor;
  const blockRate = (eff(s.block * 0.6 + s.vertical * 0.25 + s.interiorDefense * 0.15) + rimDefBonus * 0.8) * foulFactor;
  const rebounding = eff(s.rebounding * 0.7 + s.strength * 0.15 + s.vertical * 0.15);
  const foulDraw = eff(s.drawFoul * 0.65 + s.layup * 0.2 + s.strength * 0.15);
  const athleticism = eff(s.speed * 0.35 + s.agility * 0.3 + s.vertical * 0.2 + s.strength * 0.15);

  // Star players naturally command higher usage in a 5-man lineup
  const ovrNorm = Math.max(0.2, (player.ovr - 52) / 46);
  const usageWeight = Math.pow(ovrNorm, 2.2) * (0.65 + 0.35 * (s.offensiveIQ / 100));

  return {
    rimFinish,
    floater,
    midRange,
    post,
    threePt,
    playmaking,
    ballSecurity,
    perimeterDef,
    interiorDef,
    stealRate,
    blockRate,
    rebounding,
    foulDraw,
    athleticism,
    usageWeight,
  };
}

export const ARCHETYPE_LABELS: Record<RookieArchetype, { title: string; subtitle: string }> = {
  sharpshooter: { title: 'Keskin Şutör', subtitle: 'Üçlük tehdidi ve perdeden çıkış' },
  playmaker: { title: 'Oyun Kurucu', subtitle: 'Pick & Roll, pas vizyonu ve top hakimiyeti' },
  slasher: { title: 'Atletik Bitirici', subtitle: 'Patlayıcı drive, smaç ve faul alma' },
  three_and_d: { title: '3&D Savunmacı', subtitle: 'Köşe üçlüğü ve dış savunma kilidi' },
  rim_protector: { title: 'Çember Koruyucu', subtitle: 'Blok, ribaund ve boyalı alan hakimiyeti' },
  all_around: { title: 'Çok Yönlü', subtitle: 'Dengeli hücum, pas ve savunma katkısı' },
};

/**
 * Generates a realistic 60 OVR drafted rookie with height/weight physical constraints
 * and archetype-tuned starting stats & play tendencies.
 */
export function createRookiePlayer(input: RookieProfileInput): Player {
  const base: PlayerStats = {
    layup: 59,
    dunk: 54,
    floater: 57,
    midRange: 58,
    postControl: 48,
    cornerThree: 58,
    topThree: 55,
    ballHandle: 56,
    passAccuracy: 57,
    passVision: 55,
    offensiveIQ: 58,
    drawFoul: 56,
    perimeterDefense: 57,
    interiorDefense: 52,
    steal: 55,
    block: 48,
    defensiveIQ: 57,
    rebounding: 54,
    speed: 65,
    agility: 64,
    vertical: 64,
    strength: 58,
    stamina: 76,
    durability: 78,
  };

  // Position baseline
  const posDelta: Record<Position, Partial<PlayerStats>> = {
    PG: { ballHandle: 8, passAccuracy: 7, passVision: 7, speed: 6, agility: 6, interiorDefense: -10, block: -12, rebounding: -8, postControl: -8 },
    SG: { cornerThree: 5, topThree: 5, perimeterDefense: 4, speed: 4, interiorDefense: -6, block: -8, rebounding: -4 },
    SF: { perimeterDefense: 4, dunk: 4, rebounding: 4, interiorDefense: 2 },
    PF: { interiorDefense: 8, rebounding: 9, strength: 8, block: 8, dunk: 6, ballHandle: -8, speed: -5, topThree: -5 },
    C: { interiorDefense: 12, rebounding: 13, strength: 12, block: 13, postControl: 10, dunk: 8, ballHandle: -14, speed: -10, agility: -9, topThree: -12, cornerThree: -8 },
  };

  // Archetype flavor (kept around ~60 OVR realistic rookie scale)
  const archDelta: Record<RookieArchetype, Partial<PlayerStats>> = {
    sharpshooter: { cornerThree: 14, topThree: 14, midRange: 8, offensiveIQ: 4, dunk: -8, interiorDefense: -6 },
    playmaker: { ballHandle: 11, passAccuracy: 11, passVision: 12, speed: 5, agility: 5, postControl: -6, block: -6 },
    slasher: { layup: 12, dunk: 15, vertical: 13, speed: 7, drawFoul: 9, topThree: -9, cornerThree: -6 },
    three_and_d: { perimeterDefense: 12, steal: 9, defensiveIQ: 9, cornerThree: 11, ballHandle: -5, postControl: -6 },
    rim_protector: { block: 14, interiorDefense: 12, rebounding: 11, strength: 8, topThree: -10, ballHandle: -8 },
    all_around: { layup: 4, midRange: 4, cornerThree: 4, passAccuracy: 4, perimeterDefense: 4, offensiveIQ: 5, defensiveIQ: 4 },
  };

  const pd = posDelta[input.pos];
  const ad = archDelta[input.archetype];
  const stats = { ...base };

  // Height & weight realistic physical trade-offs (reference 78 in / 210 lbs)
  const hDiff = input.heightIn - 78;
  const wDiff = (input.weightLbs - 210) / 15;
  stats.speed = clamp(stats.speed - hDiff * 1.4 - wDiff * 1.2, 42, 84);
  stats.agility = clamp(stats.agility - hDiff * 1.3 - wDiff * 1.3, 42, 84);
  stats.strength = clamp(stats.strength + hDiff * 1.1 + wDiff * 2.5, 42, 84);
  stats.interiorDefense = clamp(stats.interiorDefense + hDiff * 1.5, 34, 82);
  stats.block = clamp(stats.block + hDiff * 1.8, 30, 82);
  stats.rebounding = clamp(stats.rebounding + hDiff * 1.5, 36, 82);

  for (const key of Object.keys(stats) as Array<keyof PlayerStats>) {
    const delta = (pd[key] ?? 0) + (ad[key] ?? 0);
    stats[key] = clamp(stats[key] + delta, 32, 79);
  }

  const tendenciesMap: Record<RookieArchetype, PlayerTendencies> = {
    sharpshooter: { pnrHandler: 12, pnrRoller: 2, iso: 8, spotUp: 34, postUp: 2, offScreen: 24, cut: 8, transition: 10 },
    playmaker: { pnrHandler: 34, pnrRoller: 2, iso: 16, spotUp: 16, postUp: 3, offScreen: 7, cut: 8, transition: 14 },
    slasher: { pnrHandler: 18, pnrRoller: 6, iso: 20, spotUp: 10, postUp: 4, offScreen: 5, cut: 17, transition: 20 },
    three_and_d: { pnrHandler: 6, pnrRoller: 4, iso: 5, spotUp: 40, postUp: 2, offScreen: 12, cut: 15, transition: 16 },
    rim_protector: { pnrHandler: 2, pnrRoller: 32, iso: 3, spotUp: 8, postUp: 22, offScreen: 2, cut: 21, transition: 10 },
    all_around: { pnrHandler: 16, pnrRoller: 8, iso: 12, spotUp: 20, postUp: 8, offScreen: 10, cut: 13, transition: 13 },
  };

  const parts = input.name.trim().split(/\s+/);
  const shortName = (parts[parts.length - 1] || 'Çaylak').slice(0, 12);

  return {
    id: 'user-myplayer',
    name: input.name.trim() || 'Kaan Yılmaz',
    shortName,
    teamId: input.teamId,
    pos: input.pos,
    jersey: clamp(input.jersey, 0, 99),
    age: 19,
    heightIn: input.heightIn,
    weightLbs: input.weightLbs,
    ovr: 60,
    freeThrow: input.archetype === 'sharpshooter' ? 78 : input.archetype === 'rim_protector' ? 64 : 71,
    salaryM: 2.65,
    contractExp: 2030,
    stats,
    tendencies: tendenciesMap[input.archetype],
    badges: [],
    isUser: true,
  };
}
