import type {
  CoachTactics,
  Player,
  PlayerBoxScore,
  Position,
  Team,
} from './types';

/** 2026–27 Authentic NBA CBA Financial Thresholds ($ Millions) */
export const NBA_CBA = {
  SALARY_CAP_M: 154.6,
  LUXURY_TAX_M: 187.9,
  FIRST_APRON_M: 195.9,
  SECOND_APRON_M: 207.8,
  MLE_M: 12.8,
  VET_MIN_M: 2.4,
  MAX_CONTRACT_M: 56.0,
  MIN_ROSTER: 12,
  MAX_ROSTER: 20,
  TRADE_DEADLINE_DAY: 112,
} as const;

/** 4-Tier Realistic NBA Injury System */
export type InjuryTier = 1 | 2 | 3 | 4;

export interface PlayerInjury {
  tier: InjuryTier;
  name: string;
  daysRemaining: number;
  totalDays: number;
}

export const INJURY_TIER_META: Record<
  InjuryTier,
  { label: string; shortLabel: string; color: string; minDays: number; maxDays: number; names: string[] }
> = {
  1: {
    label: 'Kademe 1 — Günübirlik',
    shortLabel: 'Hafif',
    color: '#facc15',
    minDays: 1,
    maxDays: 4,
    names: ['Ayak Bileği Burkulması', 'Diz Çarpması', 'Parmak İncinmesi', 'Bel Tutulması', 'Üst Solunum Yolu'],
  },
  2: {
    label: 'Kademe 2 — Kısa Süreli',
    shortLabel: 'Orta',
    color: '#f97316',
    minDays: 5,
    maxDays: 15,
    names: ['Arka Adale Zorlanması', 'Kasık Çekmesi', 'Omuz İncinmesi', 'Baldır Gerilmesi', 'Bilek Ödemi'],
  },
  3: {
    label: 'Kademe 3 — Uzun Süreli',
    shortLabel: 'Ciddi',
    color: '#ef4444',
    minDays: 18,
    maxDays: 46,
    names: ['Yüksek Bilek Burkulması', 'Menisküs Yırtığı', 'Kaburga Kırığı', 'El Tarak Kemiği Çatlağı', 'MCL Zorlanması'],
  },
  4: {
    label: 'Kademe 4 — Sezon Kapatan',
    shortLabel: 'Sezon Kapandı',
    color: '#dc2626',
    minDays: 75,
    maxDays: 185,
    names: ['Ön Çapraz Bağ (ACL) Yırtığı', 'Aşil Tendonu Kopması', 'Patellar Tendon Yırtığı'],
  },
};

export type TrainingFocus =
  | 'balanced'
  | 'shooting'
  | 'defense'
  | 'conditioning'
  | 'youth_dev'
  | 'recovery';

export const TRAINING_FOCUS_META: Record<
  TrainingFocus,
  { label: string; shortDesc: string; detail: string }
> = {
  balanced: {
    label: 'Dengeli Program',
    shortDesc: 'Tüm becerilerde stabil gelişim',
    detail: 'Hücum, savunma ve kondisyon arasında dengeli antrenman yükü.',
  },
  shooting: {
    label: 'Şut & Spacing',
    shortDesc: '+3L, Orta Mesafe, Serbest Atış',
    detail: 'Sezon içi ve sezon arası şut yüzdelerini ve dış şut gelişimini hızlandırır.',
  },
  defense: {
    label: 'Savunma Disiplini',
    shortDesc: '+Dış/İç Savunma, Ribaund, Sav. IQ',
    detail: 'Takım savunma sertliğini ve gençlerin savunma gelişimini artırır.',
  },
  conditioning: {
    label: 'Kondisyon & Tempo',
    shortDesc: '+Dayanıklılık, Hız, Dayanma',
    detail: 'Atletizm ve kondisyon kazandırır; ancak sakatlık riskini hafif artırır.',
  },
  youth_dev: {
    label: 'Genç Oyuncu Akademisi',
    shortDesc: '24 yaş altı oyunculara +2x gelişim',
    detail: 'Genç çekirdeğin potansiyeline ulaşmasını hızlandırır; yeniden yapılanma için ideal.',
  },
  recovery: {
    label: 'Dinlenme & Koruma',
    shortDesc: '-35% Sakatlık Riski, +Moral',
    detail: 'Yoğun fikstürde sakatlık riskini ciddi biçimde azaltır ve soyunma odası moralini yükseltir.',
  },
};

/** Extended Player for persistent Franchise career */
export interface FranchisePlayer extends Player {
  morale: number; // 0–100
  injury: PlayerInjury | null;
  potential: number; // 55–99 ceiling
  yearsWithTeam: number;
  retired?: boolean;
}

/** 7-Year Tradable Draft Pick */
export interface DraftPick {
  id: string;
  year: number;
  round: 1 | 2;
  originalTeamId: string;
  ownerTeamId: string;
}

export type GameStage = 'regular' | 'playin' | 'playoff';

export interface CompactGameBox {
  homeScore: number;
  awayScore: number;
  overtimes: number;
  homeBox: PlayerBoxScore[];
  awayBox: PlayerBoxScore[];
}

export interface ScheduledGame {
  id: string;
  day: number; // 1..~172 regular season, 174+ play-in/playoffs
  dateStr: string;
  homeTeamId: string;
  awayTeamId: string;
  stage: GameStage;
  seriesId?: string;
  gameNum?: number;
  played: boolean;
  homeScore?: number;
  awayScore?: number;
  overtimes?: number;
  playedLive?: boolean;
  /** Stored for user games & playoff games so user can inspect Box Score anytime */
  box?: CompactGameBox;
}

export interface TeamStanding {
  teamId: string;
  wins: number;
  losses: number;
  homeW: number;
  homeL: number;
  awayW: number;
  awayL: number;
  confW: number;
  confL: number;
  pf: number;
  pa: number;
  streak: number; // +N win streak, -N loss streak
  last10: Array<'W' | 'L'>;
}

export interface PlayerSeasonStats {
  playerId: string;
  teamId: string;
  gp: number;
  gs: number;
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
}

export interface PlayInGameSlot {
  id: string;
  conference: 'East' | 'West';
  label: string; // e.g. '7v8', '9v10', '8. Sıra Finali'
  homeTeamId: string | null;
  awayTeamId: string | null;
  gameId: string | null;
  winnerId: string | null;
  loserId: string | null;
  homeScore?: number;
  awayScore?: number;
}

export interface PlayInBracket {
  east78: PlayInGameSlot;
  east910: PlayInGameSlot;
  eastFinal: PlayInGameSlot;
  west78: PlayInGameSlot;
  west910: PlayInGameSlot;
  westFinal: PlayInGameSlot;
  completed: boolean;
}

export type PlayoffRound = 1 | 2 | 3 | 4; // 1: İlk Tur, 2: Konf. Yarı Final, 3: Konf. Finali, 4: NBA Finali

export interface PlayoffSeries {
  id: string;
  round: PlayoffRound;
  conference: 'East' | 'West' | 'Finals';
  slotIndex: number; // 0..3 in R1, 0..1 in R2, 0 in R3/R4
  highSeedId: string;
  lowSeedId: string;
  highSeedRank: number;
  lowSeedRank: number;
  highWins: number;
  lowWins: number;
  winnerId: string | null;
  gameIds: string[];
}

export type ProspectRiskTag = 'steal' | 'bust_risk' | 'boom_bust' | 'safe';

export interface DraftProspectItem {
  id: string;
  name: string;
  pos: Position;
  draftYear: number;
  age: number;
  heightIn: number;
  weightLbs: number;
  ovr: number;
  potential: number;
  college: string;
  archetypeLabel: string;
  draftedByTeamId?: string;
  pickNumber?: number;
  /** Scouting Fog of War (0: Unscouted range, 1: Basic report, 2: Exact Workout + Risk tag) */
  scoutedLevel?: 0 | 1 | 2;
  scoutOvrMin?: number;
  scoutOvrMax?: number;
  scoutPotMin?: number;
  scoutPotMax?: number;
  riserTag?: ProspectRiskTag;
  strengthsNote?: string;
}

export type OwnerGoalKind = 'title' | 'conf_finals' | 'playoffs' | 'play_in' | 'rebuild_youth';
export type GmGradeLetter = 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D' | 'F';

export interface GmJobOffer {
  teamId: string;
  teamAbbrev: string;
  teamName: string;
  primaryColor: string;
  reason: string;
  capSpaceM: number;
  topOvr: number;
  lastWins: number;
  lastLosses: number;
}

export interface OwnerExpectation {
  seasonYear: number;
  goalKind: OwnerGoalKind;
  goalLabel: string;
  targetWins: number;
  maxLuxuryTaxM: number;
  confidence: number; // 0..100 board trust / job security
  lastSeasonGrade?: GmGradeLetter;
  lastSeasonSummary?: string;
  firedByOwner?: boolean;
  jobOffers?: GmJobOffer[];
}

export interface DraftPickSlot {
  pickNumber: number; // 1..60
  round: 1 | 2;
  teamId: string; // current owner making the pick
  originalTeamId: string;
  pickId: string;
  selectedProspectId?: string;
  selectedPlayerName?: string;
}

export interface FreeAgentOfferStatus {
  playerId: string;
  askingSalaryM: number;
  askingYears: number;
  isBirdRightsForUser: boolean;
  formerTeamId: string;
  rejectedByUserOffer?: boolean;
  userOfferCount?: number;
  cooldownUntilFaDay?: number;
  competingTeamId?: string;
  competingTeamAbbrev?: string;
  competingOfferM?: number;
  competingYears?: number;
}

export interface SeasonAwards {
  seasonYear: number;
  championTeamId: string;
  runnerUpTeamId: string;
  finalsMvp: { playerId: string; name: string; teamId: string; summary: string } | null;
  mvp: { playerId: string; name: string; teamId: string; summary: string } | null;
  dpoy: { playerId: string; name: string; teamId: string; summary: string } | null;
  sixthMan: { playerId: string; name: string; teamId: string; summary: string } | null;
  roy: { playerId: string; name: string; teamId: string; summary: string } | null;
  mip: { playerId: string; name: string; teamId: string; summary: string } | null;
}

export interface ProgressionReportEntry {
  playerId: string;
  name: string;
  teamId: string;
  pos: Position;
  age: number;
  oldOvr: number;
  newOvr: number;
  delta: number;
  retired: boolean;
  note: string;
}

export interface SeasonHistoryEntry {
  seasonYear: number;
  seasonLabel: string;
  userTeamId: string;
  userWins: number;
  userLosses: number;
  userPlayoffResult: string;
  championTeamId: string;
  championName: string;
  mvpName: string;
}

export type LeagueNewsCategory = 'match' | 'injury' | 'trade' | 'award' | 'draft' | 'fa' | 'milestone';

export interface LeagueNewsItem {
  id: string;
  day: number;
  dateStr: string;
  category: LeagueNewsCategory;
  headline: string;
  detail?: string;
  teamIds?: string[];
  important?: boolean;
}

export type InboxItemKind = 'trade_offer' | 'morale_talk' | 'injury_dilemma' | 'deadline_alert';

export interface GmInboxTradePayload {
  partnerTeamId: string;
  partnerTeamAbbrev: string;
  partnerTeamName: string;
  userPlayerIds: string[];
  userPickIds: string[];
  partnerPlayerIds: string[];
  partnerPickIds: string[];
  summary: string;
}

export interface GmInboxItem {
  id: string;
  day: number;
  dateStr: string;
  kind: InboxItemKind;
  title: string;
  body: string;
  playerId?: string;
  tradePayload?: GmInboxTradePayload;
  resolved?: boolean;
  resolutionNote?: string;
}

export type FranchisePhase =
  | 'regular_season'
  | 'play_in'
  | 'playoffs'
  | 'offseason_awards'
  | 'offseason_draft'
  | 'offseason_free_agency';

export interface FranchiseState {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  seasonYear: number; // 2026 => 2026–27 season
  phase: FranchisePhase;
  currentDay: number;
  totalRegularDays: number;
  tradeDeadlineDay: number;
  userTeamId: string;
  teams: Team[];
  players: FranchisePlayer[];
  freeAgents: FranchisePlayer[];
  draftPicks: DraftPick[];
  schedule: ScheduledGame[];
  standings: Record<string, TeamStanding>;
  playerStats: Record<string, PlayerSeasonStats>;
  playoffStats: Record<string, PlayerSeasonStats>;
  /** Snapshot of player OVR at season start for MIP calculation */
  seasonStartOvr: Record<string, number>;
  playIn: PlayInBracket | null;
  playoffSeries: PlayoffSeries[];
  draftClass: DraftProspectItem[];
  draftOrder: DraftPickSlot[];
  draftCurrentIndex: number;
  faMarket: Record<string, FreeAgentOfferStatus>;
  userMleUsed: boolean;
  faDay: number;
  lastAwards: SeasonAwards | null;
  progressionReport: ProgressionReportEntry[];
  history: SeasonHistoryEntry[];
  news: LeagueNewsItem[];
  /** FM-style GM Inbox decision cards (unsolicited AI trade offers, morale talks, injury dilemmas, alerts) */
  inbox?: GmInboxItem[];
  userTactics: CoachTactics;
  trainingFocus: TrainingFocus;
  /** Cumulative regular-season calendar days spent on each training focus (closes last-day switching exploit) */
  trainingDaysByFocus?: Partial<Record<TrainingFocus, number>>;
  /** Guaranteed salary remaining on cap this season from waived players (anti-cheese CBA rule) */
  userDeadCapM?: number;
  customStarterIds: string[];
  /** 240-minute rotation planner map (playerId -> target regulation minutes 0..42) */
  customMinutesMap?: Record<string, number>;
  /** Back-to-Back Load Management toggle: trims starter/vet minutes on B2B games and cuts B2B injury risk by 40% */
  loadManagementB2B?: boolean;
  /** Seasonal Scouting Budget (10 rights/season) to pierce Draft Fog of War */
  scoutingPointsLeft?: number;
  /** Club Owner seasonal objective, Luxury Tax limit, Board Confidence & End-of-Season GM Grade */
  ownerExpectation?: OwnerExpectation;
  /** Unseen real prospects pool carried across seasons (for 2027, 2028) */
  remainingProspectPool: Array<{
    name: string;
    pos: Position;
    draftYear: number;
    age: number;
    heightIn: number;
    weightLbs: number;
    ovr: number;
    college: string;
  }>;
  seed: number;
}

export interface FranchiseSummaryMeta {
  id: string;
  name: string;
  userTeamId: string;
  userTeamName: string;
  userTeamAbbrev: string;
  primaryColor: string;
  seasonYear: number;
  phase: FranchisePhase;
  wins: number;
  losses: number;
  currentDateStr: string;
  updatedAt: number;
}
