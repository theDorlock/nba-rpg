import type { OffenseFocus, OffenseMentality, PlayType, Position, TeamSide } from './types';

/** Official NBA full-court dimensions in feet */
export const COURT_W = 94;
export const COURT_H = 50;
export const LEFT_HOOP = { x: 5.25, y: 25 };
export const RIGHT_HOOP = { x: 88.75, y: 25 };

export interface Vec2 {
  x: number;
  y: number;
}

export type LandmarkName =
  | 'inboundBase'
  | 'inboundRecv'
  | 'backcourt'
  | 'top'
  | 'slotL'
  | 'slotR'
  | 'wingL'
  | 'wingR'
  | 'cornerL'
  | 'cornerR'
  | 'elbowL'
  | 'elbowR'
  | 'highPost'
  | 'blockL'
  | 'blockR'
  | 'dunkerL'
  | 'dunkerR'
  | 'paint'
  | 'rim'
  | 'screenTopL'
  | 'screenTopR'
  | 'screenWingR'
  | 'curlRight'
  | 'curlLeft';

/**
 * Mathematically accurate NBA court landmarks attacking RIGHT (hoop at x=88.75, y=25, 3PT radius=23.75ft).
 * Includes authentic baseline inbound positions on the defensive baseline (x=1.8) so every made basket
 * properly inbounds from out of bounds before advancing upcourt!
 */
const RIGHT_LANDMARKS: Record<LandmarkName, Vec2> = {
  inboundBase: { x: 1.8, y: 29.0 },
  inboundRecv: { x: 14.0, y: 25.0 },
  backcourt: { x: 38.0, y: 25.0 },
  top: { x: 60.5, y: 25.0 },
  slotL: { x: 63.0, y: 10.5 },
  slotR: { x: 63.0, y: 39.5 },
  wingL: { x: 70.5, y: 4.4 },
  wingR: { x: 70.5, y: 45.6 },
  cornerL: { x: 87.8, y: 1.7 },
  cornerR: { x: 87.8, y: 48.3 },
  elbowL: { x: 71.5, y: 17.5 },
  elbowR: { x: 71.5, y: 32.5 },
  highPost: { x: 74.0, y: 25.0 },
  blockL: { x: 81.0, y: 16.0 },
  blockR: { x: 81.0, y: 34.0 },
  dunkerL: { x: 86.2, y: 13.5 },
  dunkerR: { x: 86.2, y: 36.5 },
  paint: { x: 80.5, y: 25.0 },
  rim: { x: 86.0, y: 25.0 },
  screenTopL: { x: 64.5, y: 21.0 },
  screenTopR: { x: 64.5, y: 29.0 },
  screenWingR: { x: 73.5, y: 39.0 },
  curlRight: { x: 70.0, y: 33.5 },
  curlLeft: { x: 70.0, y: 16.5 },
};

export function getAttackHoop(offenseSide: TeamSide): Vec2 {
  return offenseSide === 'home' ? RIGHT_HOOP : LEFT_HOOP;
}

export function getLandmark(name: LandmarkName, offenseSide: TeamSide): Vec2 {
  const base = RIGHT_LANDMARKS[name];
  if (offenseSide === 'home') return { x: base.x, y: base.y };
  return { x: COURT_W - base.x, y: COURT_H - base.y };
}

/** Authentic NBA Free-Throw Lineup coordinates (shooter at FT line, lane rebounders, 3PT guards) */
export function getFreeThrowFormation(offenseSide: TeamSide, shooterSlot: number): {
  offTargets: Vec2[];
  defTargets: Vec2[];
  shooterPos: Vec2;
} {
  const toWorld = (xRight: number, yRight: number): Vec2 =>
    offenseSide === 'home' ? { x: xRight, y: yRight } : { x: COURT_W - xRight, y: COURT_H - yRight };

  const shooterPos = toWorld(75.0, 25.0); // Exact 15ft NBA FT line (88.75 - 13.75 = 75.0)
  const offLaneSpots = [
    toWorld(81.5, 16.0),
    toWorld(81.5, 34.0),
    toWorld(62.5, 14.0),
    toWorld(62.5, 36.0),
  ];
  const defLaneSpots = [
    toWorld(85.0, 16.0),
    toWorld(85.0, 34.0),
    toWorld(78.0, 16.0),
    toWorld(78.0, 34.0),
    toWorld(64.5, 25.0),
  ];

  const offTargets: Vec2[] = [];
  let spotIdx = 0;
  for (let i = 0; i < 5; i++) {
    if (i === shooterSlot) {
      offTargets.push(shooterPos);
    } else {
      offTargets.push(offLaneSpots[spotIdx++] ?? toWorld(61, 25));
    }
  }
  return { offTargets, defTargets: defLaneSpots, shooterPos };
}

export function isOutsideThreePointArc(pos: Vec2, offenseSide: TeamSide): boolean {
  const hoop = getAttackHoop(offenseSide);
  const inCornerZone = offenseSide === 'home' ? pos.x >= COURT_W - 14 : pos.x <= 14;
  if (inCornerZone) {
    return pos.y <= 3.1 || pos.y >= COURT_H - 3.1;
  }
  return Math.hypot(pos.x - hoop.x, pos.y - hoop.y) >= 23.5;
}

export const PLAY_LABELS: Record<PlayType, string> = {
  pnr: 'High Pick & Roll',
  side_pnr: 'Kanat Pick & Roll',
  spain_pnr: 'Spain Pick & Roll',
  horns: 'Horns Set',
  elevator: 'Stagger / Elevator 3',
  princeton_cut: 'Princeton Backdoor',
  flex_offense: 'Flex Çapraz Perde',
  dho_weave: 'DHO El Değiştirme',
  drive_kick: 'Drive & Kick',
  post_iso: 'Alçak Post Iso',
  five_out: '5-Out Motion',
  fast_break: 'Fast Break',
  custom: 'Özel Set',
};

export interface PlayStep {
  duration: number;
  phaseLabel: string;
  isTransition?: boolean;
  targets: [LandmarkName, LandmarkName, LandmarkName, LandmarkName, LandmarkName];
  ballSlot: number;
  screenerSlot?: number;
  screenerSlots?: number[];
}

/**
 * 12 Authentic NBA Half-Court & Transition Play Choreographies!
 * Notice: Transition step is handled cleanly by CoachMatchEngine based on actual previous possession ending
 * (Baseline Inbound, Outlet Pass after Def Rebound, Immediate Reset after Off Rebound, or Steal Break).
 */
export function buildPlaySteps(
  play: PlayType,
  shooterSlot: number,
  shotZone: 'rim' | 'floater' | 'mid' | 'post' | 'corner3' | 'top3',
  _userOffSlot = -1,
  _userFocus: OffenseFocus = 'balanced',
  _userMentality: OffenseMentality = 'opportunistic',
): PlayStep[] {
  const finishTargetFor = (slot: number, fallback: LandmarkName): LandmarkName => {
    if (slot !== shooterSlot) return fallback;
    switch (shotZone) {
      case 'rim':
        return 'rim';
      case 'floater':
        return 'paint';
      case 'mid':
        return slot % 2 === 0 ? 'elbowL' : 'elbowR';
      case 'post':
        return slot % 2 === 0 ? 'blockL' : 'blockR';
      case 'corner3':
        return slot % 2 === 0 ? 'cornerL' : 'cornerR';
      case 'top3':
        return slot === 0 ? 'top' : slot % 2 === 0 ? 'slotL' : 'slotR';
    }
  };

  if (play === 'fast_break') {
    return [
      {
        duration: 1.05,
        phaseLabel: 'Hızlı Hücum!',
        isTransition: true,
        targets: ['top', 'wingL', 'wingR', 'slotL', 'backcourt'],
        ballSlot: 0,
      },
      {
        duration: 1.25,
        phaseLabel: 'Hızlı Bitiriş',
        targets: [
          finishTargetFor(0, 'paint'),
          finishTargetFor(1, 'cornerL'),
          finishTargetFor(2, 'cornerR'),
          finishTargetFor(3, 'dunkerL'),
          finishTargetFor(4, 'top'),
        ],
        ballSlot: shooterSlot,
      },
    ];
  }

  if (play === 'side_pnr') {
    return [
      { duration: 1.15, phaseLabel: 'Kanat Yerleşimi', targets: ['wingR', 'cornerL', 'slotL', 'cornerR', 'elbowR'], ballSlot: 0 },
      { duration: 1.35, phaseLabel: 'Kanat Perdesi', targets: ['wingR', 'cornerL', 'top', 'dunkerL', 'screenWingR'], ballSlot: 0, screenerSlot: 4 },
      { duration: 1.35, phaseLabel: 'Devrilme & Pas', targets: [finishTargetFor(0, 'elbowR'), finishTargetFor(1, 'cornerL'), finishTargetFor(2, 'slotL'), finishTargetFor(3, 'dunkerL'), finishTargetFor(4, 'rim')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'spain_pnr') {
    return [
      { duration: 1.15, phaseLabel: 'Spain Dizilimi', targets: ['top', 'paint', 'cornerL', 'cornerR', 'screenTopR'], ballSlot: 0, screenerSlots: [4] },
      { duration: 1.4, phaseLabel: 'Merkez + Arka Perde!', targets: ['curlRight', 'elbowL', 'cornerL', 'cornerR', 'paint'], ballSlot: 0, screenerSlots: [1, 4] },
      { duration: 1.35, phaseLabel: 'Boş Şut / Lob', targets: [finishTargetFor(0, 'elbowR'), finishTargetFor(1, 'slotL'), finishTargetFor(2, 'cornerL'), finishTargetFor(3, 'cornerR'), finishTargetFor(4, 'rim')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'elevator') {
    return [
      { duration: 1.15, phaseLabel: 'Stagger / Asansör Dizilimi', targets: ['slotR', 'cornerR', 'cornerL', 'blockL', 'elbowL'], ballSlot: 0, screenerSlots: [3, 4] },
      { duration: 1.4, phaseLabel: 'Çift Perdeden Çıkış', targets: ['slotR', 'cornerR', 'wingL', 'dunkerL', 'screenTopL'], ballSlot: 0, screenerSlots: [3, 4] },
      { duration: 1.35, phaseLabel: 'Catch & Shoot', targets: [finishTargetFor(0, 'slotR'), finishTargetFor(1, 'cornerR'), finishTargetFor(2, 'slotL'), finishTargetFor(3, 'dunkerL'), finishTargetFor(4, 'paint')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'princeton_cut') {
    return [
      { duration: 1.15, phaseLabel: 'Yüksek Post', targets: ['slotL', 'wingR', 'cornerL', 'cornerR', 'highPost'], ballSlot: 0 },
      { duration: 1.35, phaseLabel: 'Arka Kapı Kesmesi!', targets: ['wingL', 'dunkerR', 'cornerL', 'slotR', 'highPost'], ballSlot: 4 },
      { duration: 1.3, phaseLabel: 'Backdoor Pas', targets: [finishTargetFor(0, 'wingL'), finishTargetFor(1, 'rim'), finishTargetFor(2, 'cornerL'), finishTargetFor(3, 'slotR'), finishTargetFor(4, 'highPost')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'flex_offense') {
    return [
      { duration: 1.15, phaseLabel: 'Flex Dizilimi', targets: ['slotL', 'slotR', 'cornerL', 'blockR', 'elbowL'], ballSlot: 0 },
      { duration: 1.4, phaseLabel: 'Çapraz Perde + Aşağı Perde', targets: ['slotL', 'wingR', 'dunkerR', 'blockL', 'screenTopL'], ballSlot: 1, screenerSlots: [3, 4] },
      { duration: 1.3, phaseLabel: 'Flex Bitiriş', targets: [finishTargetFor(0, 'top'), finishTargetFor(1, 'wingR'), finishTargetFor(2, 'rim'), finishTargetFor(3, 'elbowL'), finishTargetFor(4, 'blockR')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'dho_weave') {
    return [
      { duration: 1.15, phaseLabel: 'DHO Başlangıcı', targets: ['top', 'wingR', 'cornerL', 'cornerR', 'elbowR'], ballSlot: 0 },
      { duration: 1.35, phaseLabel: 'El Değiştirme (DHO)', targets: ['slotL', 'curlRight', 'cornerL', 'cornerR', 'screenWingR'], ballSlot: 4, screenerSlots: [4] },
      { duration: 1.3, phaseLabel: 'DHO Çıkışı', targets: [finishTargetFor(0, 'slotL'), finishTargetFor(1, 'slotR'), finishTargetFor(2, 'cornerL'), finishTargetFor(3, 'cornerR'), finishTargetFor(4, 'paint')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'horns') {
    return [
      { duration: 1.15, phaseLabel: 'Horns Çift Dirsek', targets: ['top', 'cornerL', 'cornerR', 'elbowL', 'elbowR'], ballSlot: 0, screenerSlots: [3, 4] },
      { duration: 1.4, phaseLabel: 'Çift Dirsek Perdesi', targets: ['curlLeft', 'wingL', 'cornerR', 'dunkerL', 'screenTopR'], ballSlot: shooterSlot === 4 ? 4 : 0, screenerSlots: [3, 4] },
      { duration: 1.3, phaseLabel: 'Horns Bitiriş', targets: [finishTargetFor(0, 'slotR'), finishTargetFor(1, 'wingL'), finishTargetFor(2, 'cornerR'), finishTargetFor(3, 'blockL'), finishTargetFor(4, 'elbowR')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'post_iso') {
    return [
      { duration: 1.15, phaseLabel: 'Post Yerleşimi', targets: ['wingL', 'cornerL', 'cornerR', 'wingR', 'blockL'], ballSlot: 0 },
      { duration: 1.45, phaseLabel: 'Alçak Post Oyunu', targets: ['slotL', 'cornerL', 'cornerR', 'top', 'blockL'], ballSlot: 4 },
      { duration: 1.3, phaseLabel: shooterSlot === 4 ? 'Post Bitiriş' : 'Dışarı Pas', targets: [finishTargetFor(0, 'top'), finishTargetFor(1, 'cornerL'), finishTargetFor(2, 'cornerR'), finishTargetFor(3, 'wingR'), finishTargetFor(4, 'paint')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'drive_kick') {
    return [
      { duration: 1.15, phaseLabel: '5’li Açılım', targets: ['top', 'cornerL', 'wingR', 'wingL', 'dunkerR'], ballSlot: 0 },
      { duration: 1.4, phaseLabel: 'İçeri Drive', targets: ['paint', 'cornerL', 'cornerR', 'slotL', 'dunkerR'], ballSlot: 0 },
      { duration: 1.3, phaseLabel: shooterSlot === 0 ? 'Çembere Yükleniş' : 'Köşeye Pas', targets: [finishTargetFor(0, 'paint'), finishTargetFor(1, 'cornerL'), finishTargetFor(2, 'cornerR'), finishTargetFor(3, 'wingL'), finishTargetFor(4, 'rim')], ballSlot: shooterSlot },
    ];
  }

  if (play === 'five_out') {
    return [
      { duration: 1.15, phaseLabel: '5-Out Dizilimi', targets: ['top', 'wingL', 'wingR', 'cornerL', 'cornerR'], ballSlot: 0 },
      { duration: 1.35, phaseLabel: 'Pas Trafiği & Cut', targets: ['wingL', 'cornerL', 'top', 'dunkerL', 'wingR'], ballSlot: 2 },
      { duration: 1.3, phaseLabel: '5-Out Bitiriş', targets: [finishTargetFor(0, 'wingL'), finishTargetFor(1, 'cornerL'), finishTargetFor(2, 'top'), finishTargetFor(3, 'rim'), finishTargetFor(4, 'cornerR')], ballSlot: shooterSlot },
    ];
  }

  // Default High PnR
  return [
    { duration: 1.15, phaseLabel: 'Perde Kuruluyor', targets: ['top', 'wingL', 'cornerR', 'cornerL', 'screenTopR'], ballSlot: 0, screenerSlot: 4 },
    { duration: 1.4, phaseLabel: 'High Pick & Roll', targets: ['curlRight', 'slotL', 'cornerR', 'cornerL', 'paint'], ballSlot: 0, screenerSlot: 4 },
    { duration: 1.3, phaseLabel: shooterSlot === 0 ? 'PnR Bitiriş' : 'Boş Adama Pas', targets: [finishTargetFor(0, 'elbowR'), finishTargetFor(1, 'wingL'), finishTargetFor(2, 'cornerR'), finishTargetFor(3, 'cornerL'), finishTargetFor(4, 'rim')], ballSlot: shooterSlot },
  ];
}

export function sortLineupSlots<T extends { pos: Position; ovr: number }>(lineup: T[]): T[] {
  const rank: Record<Position, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
  return [...lineup].sort((a, b) => rank[a.pos] - rank[b.pos] || b.ovr - a.ovr);
}
