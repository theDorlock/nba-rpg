export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';

export type CoachPersonality = 'strict' | 'balanced' | 'players_coach';

export type BadgeId =
  | 'catchAndShoot'
  | 'deadeye'
  | 'posterizer'
  | 'floorGeneral'
  | 'perimeterLockdown'
  | 'rimProtector'
  | 'postBulldozer'
  | 'clutchGene'
  | 'ironMan';

/** 24 granular player attributes (0–99) */
export interface PlayerStats {
  // Shooting & Finishing (7)
  layup: number;
  dunk: number;
  floater: number;
  midRange: number;
  postControl: number;
  cornerThree: number;
  topThree: number;
  // Playmaking & Offense IQ (5)
  ballHandle: number;
  passAccuracy: number;
  passVision: number;
  offensiveIQ: number;
  drawFoul: number;
  // Defense & Rebounding (6)
  perimeterDefense: number;
  interiorDefense: number;
  steal: number;
  block: number;
  defensiveIQ: number;
  rebounding: number;
  // Physical & Durability (6)
  speed: number;
  agility: number;
  vertical: number;
  strength: number;
  stamina: number;
  durability: number;
}

/** 8 Synergy-style offensive play tendencies (sum ~ 100) */
export interface PlayerTendencies {
  pnrHandler: number;
  pnrRoller: number;
  iso: number;
  spotUp: number;
  postUp: number;
  offScreen: number;
  cut: number;
  transition: number;
}

export interface Player {
  id: string;
  name: string;
  shortName: string;
  teamId: string;
  pos: Position;
  jersey: number;
  age: number;
  heightIn: number;
  weightLbs: number;
  ovr: number;
  freeThrow: number;
  salaryM: number;
  contractExp: number;
  stats: PlayerStats;
  tendencies: PlayerTendencies;
  badges: BadgeId[];
  isUser?: boolean;
}

export interface Coach {
  name: string;
  personality: CoachPersonality;
}

export interface Team {
  id: string;
  name: string;
  city: string;
  fullName: string;
  abbrev: string;
  conference: 'East' | 'West';
  division: string;
  primaryColor: string;
  secondaryColor: string;
  coach: Coach;
}

export interface NbaDatabase {
  meta: {
    season: string;
    generatedAt: string;
    sources: string[];
    teamCount: number;
    playerCount: number;
  };
  teams: Team[];
  players: Player[];
  draftProspects: Array<{
    name: string;
    pos: Position;
    draftYear: number;
    age: number;
    heightIn: number;
    weightLbs: number;
    ovr: number;
    college: string;
  }>;
}

export type RookieArchetype =
  | 'sharpshooter'
  | 'playmaker'
  | 'slasher'
  | 'three_and_d'
  | 'rim_protector'
  | 'all_around';

export interface RookieProfileInput {
  name: string;
  jersey: number;
  pos: Position;
  heightIn: number;
  weightLbs: number;
  archetype: RookieArchetype;
  teamId: string;
}

/** Legacy 1-player MyPlayer tactics (kept for future Phase 2/3 MyPlayer module compatibility) */
export type OffenseFocus = 'balanced' | 'three' | 'drive' | 'mid_post' | 'playmaker';
export type OffenseMentality = 'team_first' | 'opportunistic' | 'demand_ball';
export type DefenseStyle = 'lockdown' | 'balanced' | 'help_d' | 'gamble_steal';
export type DefenseEffort = 'aggressive' | 'normal' | 'avoid_fouls';

export interface UserTactics {
  offenseFocus: OffenseFocus;
  offenseMentality: OffenseMentality;
  defenseStyle: DefenseStyle;
  defenseEffort: DefenseEffort;
}

/** === NBA-FM (MyCoach / MyGM) TEAM TACTICS === */
export type TeamOffenseSystem = 'pnr_heavy' | 'five_out' | 'motion' | 'post_up' | 'iso_star';
export type TeamPace = 'slow' | 'balanced' | 'fast';
export type TeamDefenseScheme = 'man' | 'switch' | 'zone_23' | 'drop' | 'press';
export type TeamReboundFocus = 'crash_glass' | 'balanced' | 'protect_transition';

export interface CoachTactics {
  offenseSystem: TeamOffenseSystem;
  pace: TeamPace;
  primaryOptionId: string | null;
  secondaryOptionId: string | null;
  defenseScheme: TeamDefenseScheme;
  reboundFocus: TeamReboundFocus;
  intentionalFoul: boolean;
  foulUpThree: boolean;
  doubleTeamTargetId: string | null;
  stopperDefenderId: string | null;
  stopperTargetId: string | null;
  autoSubs: boolean;
}

export interface PlayEfficiencyStat {
  playName: string;
  possessions: number;
  points: number;
  fgm: number;
  fga: number;
  turnovers: number;
  foulsDrawn: number;
}

export type TimeoutTalkType = 'calm' | 'defense_intensity' | 'feed_star' | 'pace_push';

/** User-drawn or built-in half-court set play (canonical coords attacking RIGHT: x 48..92, y 2..48) */
export interface CustomPlayStep {
  duration: number;
  phaseLabel: string;
  /** Exact court coordinates in feet for slots [0=PG, 1=SG, 2=SF, 3=PF, 4=C] */
  coords: [
    { x: number; y: number },
    { x: number; y: number },
    { x: number; y: number },
    { x: number; y: number },
    { x: number; y: number },
  ];
  ballSlot: number;
  /** Legacy single screener (kept for backward compatibility with saved plays) */
  screenerSlot?: number;
  /** Multiple simultaneous screeners in this step (e.g. [3, 4] for Elevator Doors / Double Stagger / Floppy!) */
  screenerSlots?: number[];
}

export type PlayCategory =
  | 'PnR & Ball-Screen'
  | 'Şutör & Hareketli'
  | 'Alan Kırıcı & Sistem'
  | 'ATO & Son Top'
  | 'Özel Setim';

export interface CustomPlay {
  id: string;
  name: string;
  description: string;
  category?: PlayCategory;
  /** Defense schemes this play specifically punishes (gives extra tactical bonus when matched!) */
  counters?: DefenseScheme[];
  steps: CustomPlayStep[];
  shooterSlot: number;
  isBuiltIn?: boolean;
}

/** FM Broadcast Modes */
export type BroadcastMode = 'full' | 'extended' | 'key';

export type PlayType =
  | 'pnr'
  | 'side_pnr'
  | 'spain_pnr'
  | 'horns'
  | 'elevator'
  | 'princeton_cut'
  | 'flex_offense'
  | 'dho_weave'
  | 'drive_kick'
  | 'post_iso'
  | 'five_out'
  | 'fast_break'
  | 'custom';
export type DefenseScheme = 'man' | 'zone_23' | 'switch' | 'drop' | 'press';
export type TeamSide = 'home' | 'away';

export type FeedKind = 'score' | 'miss' | 'turnover' | 'foul' | 'sub' | 'coach' | 'critical' | 'info' | 'timeout';

export interface PlayByPlayItem {
  id: string;
  quarter: number;
  clockStr: string;
  teamSide?: TeamSide;
  kind: FeedKind;
  text: string;
  isUserInvolved: boolean;
  scoreHome: number;
  scoreAway: number;
}

export type HotColdState = 'hot' | 'cold' | 'normal';

export interface PlayerBoxScore {
  playerId: string;
  name: string;
  shortName: string;
  pos: Position;
  jersey: number;
  ovr: number;
  isUser: boolean;
  isOnCourt: boolean;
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
  energy: number;
  plusMinus: number;
  mildKnock: boolean;
  hotCold: HotColdState;
  recentStreak: number; // +N consecutive makes, -N consecutive misses
}

export interface ShotRecord {
  id: string;
  teamSide: TeamSide;
  playerId: string;
  shortName: string;
  /** Canonical half-court coordinates attacking RIGHT (x: 47..94, y: 0..50) */
  x: number;
  y: number;
  made: boolean;
  isThree: boolean;
  quality: 'open' | 'contested' | 'heavy';
  quarter: number;
}

export interface TeamMatchStats {
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  paintPts: number;
  fastBreakPts: number;
  reb: number;
  offReb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
}

export interface AssistantTip {
  id: string;
  severity: 'warn' | 'tip';
  title: string;
  detail: string;
}

/** Fading chalkboard telestrator trail point behind moving offensive dots */
export interface TrailSample {
  x: number;
  y: number;
  age: number; // seconds since dropped (fades out at ~1.5s)
  kind: 'dribble' | 'cut';
}

export interface FadingPassArrow {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  age: number; // fades out over ~1.1s
}

export interface CourtDot {
  playerId: string;
  teamSide: TeamSide;
  jersey: number;
  shortName: string;
  pos: Position;
  x: number; // 0..94 ft
  y: number; // 0..50 ft
  vx: number;
  vy: number;
  isUser: boolean;
  hasBall: boolean;
  energy: number;
  isScreening: boolean;
  hotCold: HotColdState;
  isDoubleTeamed: boolean;
  primaryColor: string;
  secondaryColor: string;
  speed?: number;
  trail: TrailSample[];
}

export interface BallState {
  x: number;
  y: number;
  z: number;
  holderId: string | null;
  inFlight: boolean;
  isShot: boolean;
  trail: Array<{ x: number; y: number }>;
}

export interface ScreenVisual {
  x: number;
  y: number;
  angle: number;
}

export interface PassLineVisual {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface HoopEffect {
  side: TeamSide;
  kind: 'swish' | 'rim_bounce';
  progress: number;
}

export interface CourtFrame {
  dots: CourtDot[];
  ball: BallState;
  offenseSide: TeamSide;
  activePlay: PlayType;
  defenseScheme: DefenseScheme;
  playLabel: string;
  phaseLabel: string;
  cameraX: number;
  screenVisual: ScreenVisual | null;
  screenVisuals: ScreenVisual[];
  zoneAnchors: Array<{ x: number; y: number }> | null;
  passLine: PassLineVisual | null;
  fadingPasses: FadingPassArrow[];
  hoopEffect: HoopEffect | null;
  blockBurst: { x: number; y: number; progress: number } | null;
  calloutText: string | null;
  calloutSide: TeamSide | null;
}

export interface CoachMatchConfig {
  seed: number;
  homeTeam: Team;
  awayTeam: Team;
  homeRoster: Player[];
  awayRoster: Player[];
  userSide: TeamSide;
  customPlaybook?: CustomPlay[];
  initialTactics?: Partial<CoachTactics>;
  homeStarterIds?: string[];
  awayStarterIds?: string[];
  homeChemistry?: number;
  awayChemistry?: number;
  homeB2B?: boolean;
  awayB2B?: boolean;
  playerMoraleMap?: Record<string, number>;
  userMinutesMap?: Record<string, number>;
  loadManagementB2B?: boolean;
}

export interface CoachMatchSnapshot {
  status: 'live' | 'timeout' | 'halftime' | 'finished';
  quarter: number;
  clockSec: number;
  clockStr: string;
  shotClockSec: number;
  homeTeam: Team;
  awayTeam: Team;
  homeScore: number;
  awayScore: number;
  offenseSide: TeamSide;
  activePlayLabel: string;
  defenseScheme: DefenseScheme;
  broadcastMode: BroadcastMode;
  userSide: TeamSide;
  userTactics: CoachTactics;
  oppDefenseScheme: DefenseScheme;
  timeoutsLeft: number;
  /** True only when user team has possession or during a dead ball (authentic NBA timeout rule) */
  canCallTimeout: boolean;
  /** Momentum in [-100..+100]; positive favors Home, negative favors Away */
  momentum: number;
  queuedCustomPlayName: string | null;
  pendingSubs: Array<{ outId: string; inId: string }>;
  homeStats: TeamMatchStats;
  awayStats: TeamMatchStats;
  homePlayStats: PlayEfficiencyStat[];
  awayPlayStats: PlayEfficiencyStat[];
  shots: ShotRecord[];
  assistantTips: AssistantTip[];
  feed: PlayByPlayItem[];
  homeBox: PlayerBoxScore[];
  awayBox: PlayerBoxScore[];
  possessionCount: number;
  homeQuarterFouls?: number;
  awayQuarterFouls?: number;
  oppTimeoutsLeft?: number;
  oppDoubleTeamTargetId?: string | null;
  oppStopperTargetId?: string | null;
  oppOffenseSystem?: TeamOffenseSystem;
}
