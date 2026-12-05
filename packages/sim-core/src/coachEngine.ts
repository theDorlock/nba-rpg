import {
  buildPlaySteps,
  COURT_H,
  COURT_W,
  getAttackHoop,
  getFreeThrowFormation,
  getLandmark,
  isOutsideThreePointArc,
  PLAY_LABELS,
  sortLineupSlots,
  type Vec2,
} from './plays';
import { BUILTIN_CUSTOM_PLAYS } from './customPlays';
import { getEffectiveComposites, hasBadge } from './ratings';
import { SeededRng } from './rng';
import { computeTeamDefensiveTargets, getZone23Anchors, stepDotSteering } from './steering';
import {
  buildRosterTacticProfile,
  computeSharedChemistryFgMod,
  computeSharedChemistryTovMod,
  computeTacticImpact,
  deriveTeamTactics,
  zoneFgModFor,
} from './tacticModifiers';
import type {
  AssistantTip,
  BallState,
  BroadcastMode,
  CoachMatchConfig,
  CoachMatchSnapshot,
  CoachTactics,
  CourtDot,
  CourtFrame,
  CustomPlay,
  DefenseScheme,
  FadingPassArrow,
  FeedKind,
  HoopEffect,
  PassLineVisual,
  PlayEfficiencyStat,
  Player,
  PlayerBoxScore,
  PlayByPlayItem,
  PlayType,
  ScreenVisual,
  ShotRecord,
  Team,
  TeamMatchStats,
  TeamSide,
  TimeoutTalkType,
} from './types';

type ShotZone = 'rim' | 'floater' | 'mid' | 'post' | 'corner3' | 'top3';
type StartTrigger = 'tipoff' | 'baseline_inbound' | 'def_rebound' | 'off_rebound' | 'steal';

interface ChoreoStep {
  duration: number;
  phaseLabel: string;
  isTransition?: boolean;
  targets: [Vec2, Vec2, Vec2, Vec2, Vec2];
  ballSlot: number;
  screenerSlots?: number[];
}

interface PlannedCoachPossession {
  offenseSide: TeamSide;
  play: PlayType;
  playLabel: string;
  defense: DefenseScheme;
  offenseOrder: Player[];
  defenseOrder: Player[];
  steps: ChoreoStep[];
  shooterSlot: number;
  assisterSlot: number | null;
  defenderSlot: number;
  shotZone: ShotZone;
  shotQuality: 'open' | 'contested' | 'heavy';
  outcome: 'make' | 'miss' | 'turnover' | 'foul_ft' | 'foul_floor';
  isSteal: boolean;
  isBlock: boolean;
  isAndOne: boolean;
  isIntentionalFoul?: boolean;
  isFoulUpThree?: boolean;
  isShotClockViolation?: boolean;
  isReadReact?: boolean;
  manualPlayOverused?: boolean;
  baseTacticalMod: number;
  isClutch: boolean;
  points: number;
  ftResults: boolean[]; // Exact per-free-throw make/miss booleans!
  offRebound: boolean;
  rebounderId: string;
  gameClockCost: number;
  isDoubleTeamed: boolean;
}

interface FreeThrowState {
  offenseSide: TeamSide;
  playName: string;
  shooterId: string;
  shooterSlot: number;
  results: boolean[];
  currentIdx: number;
  subPhase: 'setup' | 'flight' | 'result';
  elapsed: number;
  offTargets: Vec2[];
  defTargets: Vec2[];
  shooterPos: Vec2;
  hoop: Vec2;
  offReboundOnMiss: boolean;
  rebounderId: string;
  isAndOne: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function emptyTeamStats(): TeamMatchStats {
  return {
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    paintPts: 0,
    fastBreakPts: 0,
    reb: 0,
    offReb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
  };
}

/**
 * NBA-RPG Flagship Football Manager / MyCoach Match Engine (v2):
 *  - Authentic Baseline Inbounds (Kenardan Başlatma) & Outlet Passes (ZERO ball teleport!)
 *  - Offensive Rebound Second-Chance Resets (14s clock, stays right in attacking half-court!)
 *  - Full Live 2D Free-Throw Sequences (10-player NBA FT lineup, parabolic shot arc per FT!)
 *  - Real NBA Scorer's Table Substitution Queue (never pulls a player mid-possession!)
 *  - 12 Diverse NBA Playbook Sets + Anti-Repetition Memory + User-Drawn Custom Plays
 */
export class CoachMatchEngine {
  private rng: SeededRng;
  private config: CoachMatchConfig;
  private homeRoster: Player[];
  private awayRoster: Player[];
  private playerMap: Map<string, Player> = new Map();

  private homeOnCourt: Player[] = [];
  private awayOnCourt: Player[] = [];
  private boxMap: Map<string, PlayerBoxScore> = new Map();

  private status: 'live' | 'timeout' | 'halftime' | 'finished' = 'live';
  private broadcastMode: BroadcastMode = 'full';
  private quarter = 1;
  private clockSec = 720;
  private shotClockSec = 24;
  private homeScore = 0;
  private awayScore = 0;
  private offenseSide: TeamSide = 'home';
  private possessionCount = 0;

  private userTactics: CoachTactics;
  private oppTactics: CoachTactics;
  private oppDefenseScheme: DefenseScheme = 'man';
  private timeoutsLeft = 7;
  private oppTimeoutsLeft = 7;
  private userRunPts = 0;
  private lastOppAdjustPoss = -6;
  private momentum = 0;
  private talkBonusPossessions = 0;
  private activeTalkBonus: TimeoutTalkType | null = null;

  private queuedCustomPlay: CustomPlay | null = null;
  private queuedCustomIsAto = false;
  private manualPlayCalls = new Map<string, number>();
  private recentManualCallPossessions: number[] = [];
  private observedUserPnrCount = 0;
  private homeQuarterFouls = 0;
  private awayQuarterFouls = 0;
  private pendingSubs: Array<{ outId: string; inId: string }> = [];
  private lastPlayBySide: Record<TeamSide, PlayType | null> = { home: null, away: null };
  private lastBuiltinIdBySide: Record<TeamSide, string | null> = { home: null, away: null };

  // Continuity state so ball NEVER teleports between possessions!
  private nextStartTrigger: StartTrigger = 'tipoff';
  private nextStartCarrierId: string | null = null;

  private homeStats: TeamMatchStats = emptyTeamStats();
  private awayStats: TeamMatchStats = emptyTeamStats();
  private homePlayStatsMap = new Map<string, PlayEfficiencyStat>();
  private awayPlayStatsMap = new Map<string, PlayEfficiencyStat>();
  private shots: ShotRecord[] = [];
  private shotSeq = 0;

  private feed: PlayByPlayItem[] = [];
  private feedSeq = 0;

  // Live 2D Court Choreography + Free Throw + Telestrator Trails
  private currentPlan: PlannedCoachPossession | null = null;
  private planPhase: 'play' | 'flight' | 'freethrow' | 'post' = 'play';
  private ftState: FreeThrowState | null = null;
  private stepIdx = 0;
  private stepElapsed = 0;
  private flightElapsed = 0;
  private flightDuration = 0.78;
  private flightStart: Vec2 = { x: 47, y: 25 };
  private flightEnd: Vec2 = { x: 88.75, y: 25 };
  private postElapsed = 0;
  private trailSampleAccum = 0;

  private screenVisuals: ScreenVisual[] = [];
  private passLine: PassLineVisual | null = null;
  private fadingPasses: FadingPassArrow[] = [];
  private hoopEffect: HoopEffect | null = null;
  private blockBurst: { x: number; y: number; progress: number } | null = null;
  private calloutText: string | null = null;
  private calloutSide: TeamSide | null = null;

  private dots: CourtDot[] = [];
  private ball: BallState = {
    x: 47,
    y: 25,
    z: 3,
    holderId: null,
    inFlight: false,
    isShot: false,
    trail: [],
  };

  constructor(config: CoachMatchConfig) {
    this.config = config;
    this.rng = new SeededRng(config.seed);
    this.homeRoster = [...config.homeRoster].sort((a, b) => b.ovr - a.ovr);
    this.awayRoster = [...config.awayRoster].sort((a, b) => b.ovr - a.ovr);

    const homeIds = new Set(this.homeRoster.map((p) => p.id));
    for (const p of [...this.homeRoster, ...this.awayRoster]) {
      const isB2B = homeIds.has(p.id) ? Boolean(config.homeB2B) : Boolean(config.awayB2B);
      const startEnergy = isB2B ? (hasBadge(p, 'ironMan') ? 94 : 87) : 100;
      this.playerMap.set(p.id, p);
      this.boxMap.set(p.id, {
        playerId: p.id,
        name: p.name,
        shortName: p.shortName,
        pos: p.pos,
        jersey: p.jersey,
        ovr: p.ovr,
        isUser: false,
        isOnCourt: false,
        minSec: 0,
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
        energy: startEnergy,
        plusMinus: 0,
        mildKnock: false,
        hotCold: 'normal',
        recentStreak: 0,
      });
    }

    const userRoster = config.userSide === 'home' ? this.homeRoster : this.awayRoster;
    const oppRoster = config.userSide === 'home' ? this.awayRoster : this.homeRoster;
    const oppTeam = config.userSide === 'home' ? config.awayTeam : config.homeTeam;
    const initTac = config.initialTactics;
    this.userTactics = {
      offenseSystem: initTac?.offenseSystem ?? 'pnr_heavy',
      pace: initTac?.pace ?? 'balanced',
      primaryOptionId:
        initTac?.primaryOptionId && userRoster.some((p) => p.id === initTac.primaryOptionId)
          ? initTac.primaryOptionId
          : (userRoster[0]?.id ?? null),
      secondaryOptionId:
        initTac?.secondaryOptionId && userRoster.some((p) => p.id === initTac.secondaryOptionId)
          ? initTac.secondaryOptionId
          : (userRoster[1]?.id ?? null),
      defenseScheme: initTac?.defenseScheme ?? 'man',
      reboundFocus: initTac?.reboundFocus ?? 'balanced',
      intentionalFoul: initTac?.intentionalFoul ?? false,
      foulUpThree: initTac?.foulUpThree ?? false,
      doubleTeamTargetId: null,
      stopperDefenderId: null,
      stopperTargetId: null,
      autoSubs: initTac?.autoSubs ?? true,
    };

    // Derive intelligent opening AI Opponent Tactics via shared tacticModifiers core (2D <-> QuickSim parity!)
    this.oppTactics = deriveTeamTactics(oppRoster, oppTeam.coach);
    this.oppDefenseScheme = this.oppTactics.defenseScheme;

    const resolveOpeningLineup = (side: TeamSide, starterIds?: string[]): Player[] => {
      if (starterIds && starterIds.length === 5) {
        const roster = side === 'home' ? this.homeRoster : this.awayRoster;
        const found = starterIds
          .map((id) => roster.find((p) => p.id === id))
          .filter((p): p is Player => p !== undefined);
        if (found.length === 5) return sortLineupSlots(found);
      }
      return this.pickBestLineup(side, true);
    };

    this.homeOnCourt = resolveOpeningLineup('home', config.homeStarterIds);
    this.awayOnCourt = resolveOpeningLineup('away', config.awayStarterIds);
    this.syncOnCourtFlags();
    this.offenseSide = this.rng.chance(0.5) ? 'home' : 'away';

    this.pushFeed(
      'info',
      `Hava atışı yapıldı! ${this.getTeam(this.offenseSide).fullName} ilk hücumla maça başlıyor.`,
      this.offenseSide,
      false,
    );

    if (config.homeB2B || config.awayB2B) {
      const b2bTeams: string[] = [];
      if (config.homeB2B) b2bTeams.push(config.homeTeam.abbrev);
      if (config.awayB2B) b2bTeams.push(config.awayTeam.abbrev);
      this.pushFeed(
        'coach',
        `⚡ Back-to-Back Yorgunluğu: ${b2bTeams.join(' & ')} üst üste 2. maçına çıkıyor (başlangıç kondisyonu %87).`,
        config.homeB2B ? 'home' : 'away',
        false,
      );
    }

    this.initDotsForCurrentLineups();
    this.startNextVisiblePossession();
  }

  private cleanPlayName(raw: string): string {
    return raw.replace(/^📐\s*/, '').replace(/^2\. Şans •\s*/, '').trim();
  }

  private recordPlayStat(
    side: TeamSide,
    rawPlayLabel: string,
    delta: { possessions?: number; points?: number; fgm?: number; fga?: number; turnovers?: number; foulsDrawn?: number },
  ): void {
    const map = side === 'home' ? this.homePlayStatsMap : this.awayPlayStatsMap;
    const key = this.cleanPlayName(rawPlayLabel || 'Hücum Seti');
    let entry = map.get(key);
    if (!entry) {
      entry = { playName: key, possessions: 0, points: 0, fgm: 0, fga: 0, turnovers: 0, foulsDrawn: 0 };
      map.set(key, entry);
    }
    entry.possessions += delta.possessions ?? 0;
    entry.points += delta.points ?? 0;
    entry.fgm += delta.fgm ?? 0;
    entry.fga += delta.fga ?? 0;
    entry.turnovers += delta.turnovers ?? 0;
    entry.foulsDrawn += delta.foulsDrawn ?? 0;
  }

  private getTeam(side: TeamSide): Team {
    return side === 'home' ? this.config.homeTeam : this.config.awayTeam;
  }

  private getLineup(side: TeamSide): Player[] {
    return side === 'home' ? this.homeOnCourt : this.awayOnCourt;
  }

  private setLineup(side: TeamSide, lineup: Player[]): void {
    if (side === 'home') this.homeOnCourt = lineup;
    else this.awayOnCourt = lineup;
  }

  public getPlayerById(id: string): Player | undefined {
    return this.playerMap.get(id);
  }

  public setBroadcastMode(mode: BroadcastMode): void {
    this.broadcastMode = mode;
  }

  public setTactics(partial: Partial<CoachTactics>): void {
    const prev = this.userTactics;
    this.userTactics = { ...this.userTactics, ...partial };

    if (partial.offenseSystem && partial.offenseSystem !== prev.offenseSystem) {
      const names: Record<CoachTactics['offenseSystem'], string> = {
        pnr_heavy: 'Pick & Roll Ağırlıklı',
        five_out: '5-Out Spacing',
        motion: 'Motion / Pas Trafiği',
        post_up: 'Alçak Post Oyunu',
        iso_star: 'Yıldız İzolasyon',
      };
      this.pushFeed('coach', `📋 Hücum Sistemi → ${names[partial.offenseSystem]}`, this.config.userSide, true);
    }
    if (partial.defenseScheme && partial.defenseScheme !== prev.defenseScheme) {
      const dNames: Record<CoachTactics['defenseScheme'], string> = {
        man: 'Adam Adama',
        switch: 'Switch (Her Şeyi Değiş)',
        zone_23: '2-3 Alan Savunması',
        drop: 'Drop (Çember Koru)',
        press: 'Tam Saha Baskı',
      };
      this.pushFeed('coach', `🛡️ Savunma Şeması → ${dNames[partial.defenseScheme]}`, this.config.userSide, true);
    }
    if (partial.reboundFocus && partial.reboundFocus !== prev.reboundFocus) {
      const rNames: Record<CoachTactics['reboundFocus'], string> = {
        crash_glass: 'Hücum Ribaunduna Saldır (+OReb / Geçiş Riski)',
        balanced: 'Dengeli Ribaund & Geçiş',
        protect_transition: 'Geçiş Savunmasına Koş (Fast Break Kes)',
      };
      this.pushFeed('coach', `🏀 Ribaund / Geçiş → ${rNames[partial.reboundFocus]}`, this.config.userSide, true);
    }
    if (partial.intentionalFoul !== undefined && partial.intentionalFoul !== prev.intentionalFoul) {
      this.pushFeed(
        'coach',
        partial.intentionalFoul
          ? `⏱️ KASITLI FAUL AÇIK: Savunmada saati durdurmak için anında faul yapılacak!`
          : `⏱️ Kasıtlı faul talimatı kapatıldı.`,
        this.config.userSide,
        true,
      );
    }
    if (partial.foulUpThree !== undefined && partial.foulUpThree !== prev.foulUpThree) {
      this.pushFeed(
        'coach',
        partial.foulUpThree
          ? `🧠 3 ÖNDEYKEN FAUL AÇIK: Son 35 sn’de 3 farkla öndeysen üçlük vermeden faul yapılacak!`
          : `🧠 3 öndeyken faul talimatı kapatıldı.`,
        this.config.userSide,
        true,
      );
    }
    if (partial.doubleTeamTargetId !== undefined && partial.doubleTeamTargetId !== prev.doubleTeamTargetId) {
      const p = partial.doubleTeamTargetId ? this.playerMap.get(partial.doubleTeamTargetId) : null;
      this.pushFeed(
        'coach',
        p ? `🔒 İKİLİ SIKIŞTIRMA: Top ${p.shortName}’e gelince yardım kapanacak!` : `🔓 İkili sıkıştırma kaldırıldı.`,
        this.config.userSide,
        true,
      );
    }
  }

  /**
   * Real NBA Substitution Rule:
   *  - During Timeout or Halftime -> executes IMMEDIATELY!
   *  - During Live Play -> queues at the Scorer's Table (`pendingSubs`) and enters cleanly
   *    at the very next dead ball / possession end (NEVER pulls a player while dribbling!).
   */
  public substitutePlayer(outPlayerId: string, inPlayerId: string): boolean {
    const side = this.config.userSide;
    const lineup = this.getLineup(side);
    const outPlayer = lineup.find((p) => p.id === outPlayerId);
    const inPlayer = this.playerMap.get(inPlayerId);
    if (!outPlayer || !inPlayer || lineup.some((p) => p.id === inPlayerId)) return false;

    if (this.status === 'timeout' || this.status === 'halftime') {
      return this.applyImmediateSub(outPlayerId, inPlayerId);
    }

    // Replace any existing queued sub for the same out/in player
    this.pendingSubs = this.pendingSubs.filter((s) => s.outId !== outPlayerId && s.inId !== inPlayerId);
    this.pendingSubs.push({ outId: outPlayerId, inId: inPlayerId });

    this.pushFeed(
      'sub',
      `🪑 MASADA BEKLİYOR: #${inPlayer.jersey} ${inPlayer.shortName} → #${outPlayer.jersey} ${outPlayer.shortName} (düdükte girecek)`,
      side,
      true,
    );
    return true;
  }

  public cancelPendingSub(outPlayerId: string): void {
    this.pendingSubs = this.pendingSubs.filter((s) => s.outId !== outPlayerId);
  }

  private applyImmediateSub(outPlayerId: string, inPlayerId: string): boolean {
    const side = this.config.userSide;
    const lineup = [...this.getLineup(side)];
    const outIdx = lineup.findIndex((p) => p.id === outPlayerId);
    const inPlayer = this.playerMap.get(inPlayerId);
    if (outIdx === -1 || !inPlayer || lineup.some((p) => p.id === inPlayerId)) return false;

    const outPlayer = lineup[outIdx];
    lineup[outIdx] = inPlayer;
    this.setLineup(side, sortLineupSlots(lineup));
    this.syncOnCourtFlags();
    this.initDotsForCurrentLineups();

    this.pushFeed(
      'sub',
      `⇄ OYUNA GİRDİ: #${inPlayer.jersey} ${inPlayer.shortName} oyunda, #${outPlayer.jersey} ${outPlayer.shortName} kenarda.`,
      side,
      true,
    );
    return true;
  }

  /** Flushes Scorer's Table pending substitutions ONLY at real dead balls / stoppages */
  private flushPendingSubs(protectedPlayerId?: string): void {
    if (this.pendingSubs.length === 0) return;
    const queue = [...this.pendingSubs];
    this.pendingSubs = [];
    for (const s of queue) {
      if (protectedPlayerId && s.outId === protectedPlayerId) {
        // NBA rule: fouled player must shoot their free throws before leaving!
        this.pendingSubs.push(s);
        continue;
      }
      this.applyImmediateSub(s.outId, s.inId);
    }
  }

  public callCustomPlay(play: CustomPlay): void {
    this.queuedCustomPlay = play;
    this.queuedCustomIsAto = false;
    this.pushFeed(
      'coach',
      `📐 ÖZEL SET ÇAĞRILDI: "${play.name}" — sıradaki hücumda sahada uygulanacak!`,
      this.config.userSide,
      true,
    );
  }

  /** Authentic NBA timeout rule: only allowed when user team has possession (including our baseline inbound after opponent scores) or during dead-ball FT setup! */
  public canCallTimeout(): boolean {
    if (this.status !== 'live' || this.timeoutsLeft <= 0) return false;
    if (this.planPhase === 'flight') return false;
    if (this.planPhase === 'freethrow') {
      return this.ftState?.subPhase === 'setup';
    }
    if (this.planPhase === 'post') {
      return this.offenseSide === this.config.userSide;
    }
    // Live play: ONLY when our team has possession!
    return (this.currentPlan?.offenseSide ?? this.offenseSide) === this.config.userSide;
  }

  public callTimeout(): boolean {
    if (!this.canCallTimeout()) return false;
    this.timeoutsLeft--;
    this.status = 'timeout';
    this.flushPendingSubs();

    const userIsHome = this.config.userSide === 'home';
    if ((userIsHome && this.momentum < 0) || (!userIsHome && this.momentum > 0)) {
      this.momentum = Math.round(this.momentum * 0.25);
    }
    const roster = userIsHome ? this.homeRoster : this.awayRoster;
    for (const p of roster) {
      const b = this.boxMap.get(p.id)!;
      b.energy = clamp(b.energy + 9, 20, 100);
    }

    this.pushFeed(
      'timeout',
      `⏸️ MOLA ALDIN! (${this.timeoutsLeft} mola kaldı) — Takım kenarda toplandı, rakibin serisi kesildi.`,
      this.config.userSide,
      true,
    );
    return true;
  }

  public resumeFromBreak(talk: TimeoutTalkType, atoPlay?: CustomPlay | null): void {
    if (this.status !== 'timeout' && this.status !== 'halftime') return;

    this.flushPendingSubs();
    this.activeTalkBonus = talk;
    this.talkBonusPossessions = 6;
    const talkMsg: Record<TimeoutTalkType, string> = {
      calm: 'Sakin olun, topu paylaşın ve yüksek yüzdeli şut bulun!',
      defense_intensity: 'Savunmayı sertleştirin — boyalı alanı ve pas yollarını kilitleyin!',
      feed_star: 'Topu 1. opsiyonumuza indirin, eşleşmeyi cezalandırın!',
      pace_push: 'Tempoyu yükseltin, ribaundu aldığınız an koşun!',
    };
    this.pushFeed('timeout', `🗣️ KOÇ KONUŞMASI: "${talkMsg[talk]}"`, this.config.userSide, true);

    if (atoPlay) {
      this.queuedCustomPlay = atoPlay;
      this.queuedCustomIsAto = true;
      this.pushFeed('coach', `📐 MOLA SONRASI SET (ATO): "${atoPlay.name}" çizildi!`, this.config.userSide, true);
    }

    this.status = 'live';
    this.initDotsForCurrentLineups();
    if (this.planPhase !== 'freethrow' && (!this.currentPlan || this.planPhase === 'post' || this.offenseSide === this.config.userSide)) {
      this.nextStartTrigger = 'baseline_inbound';
      this.nextStartCarrierId = null;
      this.startNextVisiblePossession();
    }
  }

  public getCourtFrame(): CourtFrame {
    const plan = this.currentPlan;
    const step = plan ? plan.steps[Math.min(this.stepIdx, plan.steps.length - 1)] : null;
    const phaseLabel =
      this.status === 'timeout'
        ? 'Mola'
        : this.status === 'halftime'
          ? 'Devre Arası'
          : this.planPhase === 'freethrow' && this.ftState
            ? `Serbest Atış ${this.ftState.currentIdx + 1}/${this.ftState.results.length}`
            : this.planPhase === 'flight'
              ? plan?.outcome === 'turnover'
                ? 'Pas Arası!'
                : plan?.isBlock
                  ? 'Blok!'
                  : 'Şut!'
              : this.planPhase === 'post'
                ? this.calloutText ?? 'Sonuç'
                : step?.phaseLabel ?? 'Set Oyunu';

    const showZones =
      plan?.defense === 'zone_23' &&
      this.status === 'live' &&
      this.planPhase === 'play' &&
      !step?.isTransition;

    return {
      dots: this.dots,
      ball: this.ball,
      offenseSide: this.offenseSide,
      activePlay: plan?.play ?? 'pnr',
      defenseScheme: plan?.defense ?? 'man',
      playLabel: this.planPhase === 'freethrow' ? 'Serbest Atış Çizgisi' : plan?.playLabel ?? PLAY_LABELS.pnr,
      phaseLabel,
      cameraX: 47,
      screenVisual: this.screenVisuals[0] ?? null,
      screenVisuals: this.screenVisuals,
      zoneAnchors: showZones ? getZone23Anchors(plan!.offenseSide, { x: this.ball.x, y: this.ball.y }) : null,
      passLine: this.passLine,
      fadingPasses: this.fadingPasses,
      hoopEffect: this.hoopEffect,
      blockBurst: this.blockBurst,
      calloutText: this.calloutText,
      calloutSide: this.calloutSide,
    };
  }

  public getSnapshot(): CoachMatchSnapshot {
    const homeBox = this.homeRoster
      .map((p) => this.boxMap.get(p.id)!)
      .sort((a, b) => Number(b.isOnCourt) - Number(a.isOnCourt) || b.ovr - a.ovr);
    const awayBox = this.awayRoster
      .map((p) => this.boxMap.get(p.id)!)
      .sort((a, b) => Number(b.isOnCourt) - Number(a.isOnCourt) || b.ovr - a.ovr);

    return {
      status: this.status,
      quarter: this.quarter,
      clockSec: this.clockSec,
      clockStr: formatClock(this.clockSec),
      shotClockSec: Math.ceil(this.shotClockSec),
      homeTeam: this.config.homeTeam,
      awayTeam: this.config.awayTeam,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      offenseSide: this.offenseSide,
      activePlayLabel: this.currentPlan?.playLabel ?? 'High Pick & Roll',
      defenseScheme: this.currentPlan?.defense ?? 'man',
      broadcastMode: this.broadcastMode,
      userSide: this.config.userSide,
      userTactics: { ...this.userTactics },
      oppDefenseScheme: this.oppDefenseScheme,
      timeoutsLeft: this.timeoutsLeft,
      canCallTimeout: this.canCallTimeout(),
      momentum: Math.round(this.momentum),
      queuedCustomPlayName: this.queuedCustomPlay?.name ?? null,
      pendingSubs: [...this.pendingSubs],
      homeStats: { ...this.homeStats },
      awayStats: { ...this.awayStats },
      homePlayStats: [...this.homePlayStatsMap.values()]
        .map((x) => ({ ...x }))
        .sort((a, b) => b.possessions - a.possessions || b.points - a.points),
      awayPlayStats: [...this.awayPlayStatsMap.values()]
        .map((x) => ({ ...x }))
        .sort((a, b) => b.possessions - a.possessions || b.points - a.points),
      shots: this.shots,
      assistantTips: this.computeAssistantTips(),
      feed: this.feed.slice(0, 60),
      homeBox,
      awayBox,
      possessionCount: this.possessionCount,
      homeQuarterFouls: this.homeQuarterFouls,
      awayQuarterFouls: this.awayQuarterFouls,
      oppTimeoutsLeft: this.oppTimeoutsLeft,
      oppDoubleTeamTargetId: this.oppTactics.doubleTeamTargetId,
      oppStopperTargetId: this.oppTactics.stopperTargetId,
      oppOffenseSystem: this.oppTactics.offenseSystem,
    };
  }

  private computeAssistantTips(): AssistantTip[] {
    const tips: AssistantTip[] = [];
    const userSide = this.config.userSide;
    const oppSide: TeamSide = userSide === 'home' ? 'away' : 'home';
    const userLineup = this.getLineup(userSide);
    const oppLineup = this.getLineup(oppSide);
    const oppStats = oppSide === 'home' ? this.homeStats : this.awayStats;

    if (this.oppTactics.doubleTeamTargetId) {
      const trapped = userLineup.find((p) => p.id === this.oppTactics.doubleTeamTargetId);
      if (trapped) {
        tips.push({
          id: `opp-dt-${trapped.id}`,
          severity: 'warn',
          title: `🔒 Rakip ${trapped.shortName}’e İkili Sıkıştırma Getirdi!`,
          detail: '5-Out veya şutör setleriyle boş kalan üçlükçülerini cezalandır.',
        });
      }
    }

    const foulLimit = this.quarter <= 2 ? 3 : this.quarter === 3 ? 4 : 5;
    for (const p of userLineup) {
      const b = this.boxMap.get(p.id)!;
      if (b.pf >= foulLimit) {
        tips.push({
          id: `foul-${p.id}`,
          severity: 'warn',
          title: `Faul Tehlikesi: #${p.jersey} ${p.shortName} (${b.pf} Faul)`,
          detail: '5’li sekmesinden kenara al (düdükte oyundan çıkar).',
        });
        break;
      }
    }

    const tired = userLineup.find((p) => (this.boxMap.get(p.id)?.energy ?? 100) < 48);
    if (tired) {
      tips.push({
        id: `tired-${tired.id}`,
        severity: 'warn',
        title: `Yorgunluk: ${tired.shortName} (%${Math.round(this.boxMap.get(tired.id)!.energy)})`,
        detail: 'Şut yüzdesi düştü — yedekten taze oyuncu veya Mola önerilir.',
      });
    }

    const hotOpp = oppLineup.find((p) => this.boxMap.get(p.id)?.hotCold === 'hot');
    if (hotOpp && this.userTactics.doubleTeamTargetId !== hotOpp.id) {
      tips.push({
        id: `hot-opp-${hotOpp.id}`,
        severity: 'warn',
        title: `🔥 ${hotOpp.shortName} Alev Aldı!`,
        detail: 'Taktik sekmesinden İkili Sıkıştırma getir veya özel savunmacı ata.',
      });
    }

    if (
      oppStats.paintPts >= 18 &&
      oppStats.paintPts > oppStats.tpm * 3 + 8 &&
      this.userTactics.defenseScheme !== 'zone_23' &&
      this.userTactics.defenseScheme !== 'drop'
    ) {
      tips.push({
        id: 'opp-paint',
        severity: 'tip',
        title: `Boyalı Alan Alarmı (${oppStats.paintPts} Sayı)`,
        detail: 'Rakip içeriyi deliyor — 2-3 Alan veya Drop savunmasına geç!',
      });
    } else if (oppStats.tpa >= 10 && oppStats.tpm / Math.max(1, oppStats.tpa) >= 0.44 && this.userTactics.defenseScheme === 'zone_23') {
      tips.push({
        id: 'opp-3pt',
        severity: 'tip',
        title: 'Alan Savunması Üçlükle Deliniyor',
        detail: 'Switch veya Adam Adama’ya dönmeyi düşün.',
      });
    }

    const oppHotMomentum = (userSide === 'home' && this.momentum <= -45) || (userSide === 'away' && this.momentum >= 45);
    if (oppHotMomentum && this.timeoutsLeft > 0) {
      tips.push({
        id: 'mom-run',
        severity: 'warn',
        title: 'Rakip Seri Yakaladı — Mola Zamanı!',
        detail: 'Mola alarak momentumu kır ve ATO özel seti çağır.',
      });
    }

    if (tips.length === 0) {
      tips.push({
        id: 'steady',
        severity: 'tip',
        title: 'Oyun Planı Dengeli İşliyor',
        detail: '8 hazır NBA setinden birini çağırabilir veya kendi özel setini çizebilirsin.',
      });
    }
    return tips.slice(0, 3);
  }

  public stepFrame(dtSec: number, speedMultiplier = 1): boolean {
    if (this.status !== 'live') return false;

    const scaledDt = Math.min(0.06, dtSec) * speedMultiplier;
    const prevSec = Math.ceil(this.clockSec);
    let snapshotDirty = false;

    if (!this.currentPlan && this.planPhase !== 'freethrow') {
      this.startNextVisiblePossession();
      snapshotDirty = true;
      if (this.status !== 'live' || !this.currentPlan) return true;
    }

    // Age & prune fading chalkboard telestrator trails
    for (const d of this.dots) {
      for (let i = d.trail.length - 1; i >= 0; i--) {
        d.trail[i].age += scaledDt;
        if (d.trail[i].age > 1.45) d.trail.splice(i, 1);
      }
    }
    for (let i = this.fadingPasses.length - 1; i >= 0; i--) {
      this.fadingPasses[i].age += scaledDt;
      if (this.fadingPasses[i].age > 1.15) this.fadingPasses.splice(i, 1);
    }

    // === LIVE FREE THROW SEQUENCE (Clock stops, 10 players line up, shooter shoots each FT!) ===
    if (this.planPhase === 'freethrow' && this.ftState) {
      return this.stepFreeThrowFrame(scaledDt);
    }

    const plan = this.currentPlan!;
    const activeSteps = plan.steps;
    const step = activeSteps[Math.min(this.stepIdx, activeSteps.length - 1)];

    const totalVisualDur = activeSteps.reduce((acc, s) => acc + s.duration, 0) + 0.85;
    const clockRate = plan.gameClockCost / Math.max(2.0, totalVisualDur);
    if (this.planPhase !== 'post') {
      this.clockSec = Math.max(0, this.clockSec - scaledDt * clockRate);
      this.shotClockSec = Math.max(0, this.shotClockSec - scaledDt * clockRate);
    }

    const offDots = this.dots.filter((d) => d.teamSide === plan.offenseSide);
    const defDots = this.dots.filter((d) => d.teamSide !== plan.offenseSide);

    const hoopForSteer = getAttackHoop(plan.offenseSide);
    const nextInbounderId =
      this.planPhase === 'post' && this.nextStartTrigger === 'baseline_inbound'
        ? (sortLineupSlots(this.getLineup(this.offenseSide))[4]?.id ?? null)
        : null;
    const nextInboundPos =
      nextInbounderId !== null ? getLandmark('inboundBase', this.offenseSide) : null;

    const screenerDots: CourtDot[] = [];
    const activeScreeners = step.screenerSlots ?? [];
    const offTargets: Vec2[] = offDots.map((dot, i) => {
      const slotIdx = plan.offenseOrder.findIndex((p) => p.id === dot.playerId);
      const safeSlot = slotIdx >= 0 ? slotIdx : i;
      const isScr = this.planPhase === 'play' && !step.isTransition && activeScreeners.includes(safeSlot);
      dot.isScreening = isScr;
      if (isScr) screenerDots.push(dot);

      if (this.planPhase === 'flight' && plan.outcome === 'miss' && dot.playerId === plan.rebounderId) {
        return { x: hoopForSteer.x + (plan.offenseSide === 'home' ? -4.2 : 4.2), y: hoopForSteer.y };
      }
      if (this.planPhase === 'post') {
        if (dot.playerId === this.nextStartCarrierId) {
          return { x: this.ball.x, y: this.ball.y };
        }
        if (dot.playerId === nextInbounderId && nextInboundPos) {
          return nextInboundPos;
        }
      }
      return step.targets[safeSlot] ?? { x: 47, y: 25 };
    });

    const isUserDefending = plan.offenseSide !== this.config.userSide;
    const activeDefTactics = isUserDefending ? this.userTactics : this.oppTactics;
    const defTargets = computeTeamDefensiveTargets(offDots, defDots, { x: this.ball.x, y: this.ball.y }, plan.offenseSide, {
      scheme: plan.defense,
      doubleTeamTargetId: activeDefTactics.doubleTeamTargetId,
      stopperDefenderId: activeDefTactics.stopperDefenderId,
      stopperTargetId: activeDefTactics.stopperTargetId,
    }).map((t, idx) => {
      const dot = defDots[idx];
      if (!dot) return t;
      if (this.planPhase === 'flight' && plan.outcome === 'miss' && dot.playerId === plan.rebounderId) {
        return { x: hoopForSteer.x + (plan.offenseSide === 'home' ? -4.2 : 4.2), y: hoopForSteer.y };
      }
      if (this.planPhase === 'post') {
        if (dot.playerId === this.nextStartCarrierId) {
          return { x: this.ball.x, y: this.ball.y };
        }
        if (dot.playerId === nextInbounderId && nextInboundPos) {
          return nextInboundPos;
        }
      }
      return t;
    });

    const isFastSteer = Boolean((this.planPhase === 'play' && step.isTransition) || this.planPhase === 'post');
    stepDotSteering([...offDots, ...defDots], [...offTargets, ...defTargets], scaledDt, isFastSteer);

    // Drop fading basketball playbook trails behind moving offensive players
    this.trailSampleAccum += scaledDt;
    if (this.trailSampleAccum >= 0.075 && this.planPhase === 'play' && !step.isTransition) {
      this.trailSampleAccum = 0;
      for (const dot of offDots) {
        if (Math.hypot(dot.vx, dot.vy) > 2.2) {
          const last = dot.trail[dot.trail.length - 1];
          if (!last || Math.hypot(dot.x - last.x, dot.y - last.y) > 1.1) {
            dot.trail.push({ x: dot.x, y: dot.y, age: 0, kind: dot.hasBall ? 'dribble' : 'cut' });
            if (dot.trail.length > 22) dot.trail.shift();
          }
        }
      }
    }

    if (screenerDots.length > 0) {
      const hoop = getAttackHoop(plan.offenseSide);
      this.screenVisuals = screenerDots.map((sDot) => ({
        x: sDot.x,
        y: sDot.y,
        angle: Math.atan2(hoop.y - sDot.y, hoop.x - sDot.x),
      }));
    } else {
      this.screenVisuals = [];
    }

    for (const d of this.dots) {
      const b = this.boxMap.get(d.playerId);
      d.hotCold = b?.hotCold ?? 'normal';
      d.isDoubleTeamed =
        d.teamSide === plan.offenseSide &&
        d.playerId === activeDefTactics.doubleTeamTargetId &&
        d.hasBall;
    }

    if (this.planPhase === 'play') {
      this.stepElapsed += scaledDt;
      const holderPlayer = plan.offenseOrder[step.ballSlot] ?? plan.offenseOrder[0];
      const holderDot = offDots.find((d) => d.playerId === holderPlayer.id) ?? offDots[0];

      if (this.ball.holderId !== holderDot.playerId) {
        const dx = holderDot.x - this.ball.x;
        const dy = holderDot.y - this.ball.y;
        const d = Math.hypot(dx, dy);
        const passSpeed = 48 * scaledDt;
        if (d <= passSpeed + 0.8) {
          if (this.passLine) {
            this.fadingPasses.push({
              fromX: this.passLine.fromX,
              fromY: this.passLine.fromY,
              toX: holderDot.x,
              toY: holderDot.y,
              age: 0,
            });
          }
          this.ball.x = holderDot.x;
          this.ball.y = holderDot.y;
          this.ball.z = 3.2;
          this.ball.holderId = holderDot.playerId;
          this.ball.inFlight = false;
          this.ball.isShot = false;
          this.ball.trail = [];
          this.passLine = null;
        } else {
          if (!this.passLine) {
            this.passLine = { fromX: this.ball.x, fromY: this.ball.y, toX: holderDot.x, toY: holderDot.y };
          } else {
            this.passLine.toX = holderDot.x;
            this.passLine.toY = holderDot.y;
          }
          this.ball.inFlight = true;
          this.ball.isShot = false;
          this.ball.x += (dx / d) * passSpeed;
          this.ball.y += (dy / d) * passSpeed;
          this.ball.z = 5.2;
          this.ball.trail.push({ x: this.ball.x, y: this.ball.y });
          if (this.ball.trail.length > 10) this.ball.trail.shift();
        }
      } else {
        this.passLine = null;
        this.ball.x = holderDot.x + (plan.offenseSide === 'home' ? 1.4 : -1.4);
        this.ball.y = holderDot.y + Math.sin(this.stepElapsed * 10) * 0.45;
        this.ball.z = 1.4 + Math.abs(Math.sin(this.stepElapsed * 8)) * 2.2;
        this.ball.inFlight = false;
      }

      for (const dot of this.dots) dot.hasBall = dot.playerId === this.ball.holderId;

      if (this.stepElapsed >= step.duration) {
        const isLastStep = this.stepIdx >= activeSteps.length - 1;
        if (isLastStep && this.ball.inFlight && this.stepElapsed < step.duration + 0.55) {
          return snapshotDirty;
        }

        this.stepElapsed = 0;
        this.stepIdx++;
        if (this.stepIdx >= activeSteps.length) {
          this.passLine = null;
          this.screenVisuals = [];
          this.planPhase = 'flight';
          this.flightElapsed = 0;
          const hoop = getAttackHoop(plan.offenseSide);

          // === STAGE 2 LIVE READ-AND-REACT + REAL 2D DEFENDER-DISTANCE SHOT RESOLUTION ===
          this.resolveLiveReadAndReact(plan, offDots, defDots);
          this.flightStart = { x: this.ball.x, y: this.ball.y };

          if (plan.outcome === 'turnover') {
            if (plan.isShotClockViolation) {
              this.flightEnd = { x: this.flightStart.x, y: this.flightStart.y };
              this.flightDuration = 0.28;
            } else {
              const stealer = plan.defenseOrder[plan.defenderSlot] ?? plan.defenseOrder[0];
              const stealDot = defDots.find((d) => d.playerId === stealer.id) ?? defDots[0];
              this.flightEnd = { x: stealDot.x, y: stealDot.y };
              this.flightDuration = 0.4;
            }
            this.ball.isShot = false;
          } else if (plan.outcome === 'foul_ft' || plan.outcome === 'foul_floor') {
            // Whistle right on contact! Brief 0.24s beat before FT line or side inbound!
            this.flightEnd = {
              x: this.flightStart.x * 0.78 + hoop.x * 0.22,
              y: this.flightStart.y * 0.78 + hoop.y * 0.22,
            };
            this.flightDuration = 0.24;
            this.ball.isShot = plan.outcome === 'foul_ft' && !plan.isIntentionalFoul && !plan.isFoulUpThree;
          } else if (plan.isBlock) {
            const blocker = plan.defenseOrder[plan.defenderSlot] ?? plan.defenseOrder[4] ?? plan.defenseOrder[0];
            const blockDot = defDots.find((d) => d.playerId === blocker.id) ?? defDots[0];
            this.flightEnd = {
              x: this.flightStart.x * 0.45 + blockDot.x * 0.4 + hoop.x * 0.15,
              y: this.flightStart.y * 0.45 + blockDot.y * 0.4 + hoop.y * 0.15,
            };
            this.flightDuration = 0.26;
            this.ball.isShot = true;
          } else {
            this.flightEnd = { x: hoop.x, y: hoop.y };
            this.flightDuration = plan.shotZone === 'rim' ? 0.5 : 0.84;
            this.ball.isShot = true;
          }
          this.ball.holderId = null;
          this.ball.inFlight = true;
          this.ball.trail = [];
        }
      }
    } else if (this.planPhase === 'flight') {
      if (plan.outcome === 'turnover' && !plan.isShotClockViolation) {
        const stealer = plan.defenseOrder[plan.defenderSlot] ?? plan.defenseOrder[0];
        const stealDot = defDots.find((d) => d.playerId === stealer.id);
        if (stealDot) {
          this.flightEnd = { x: stealDot.x, y: stealDot.y };
        }
      }
      this.flightElapsed += scaledDt;
      const t = clamp(this.flightElapsed / this.flightDuration, 0, 1);
      this.ball.x = this.flightStart.x + (this.flightEnd.x - this.flightStart.x) * t;
      this.ball.y = this.flightStart.y + (this.flightEnd.y - this.flightStart.y) * t;
      const apex = plan.isBlock || plan.outcome === 'foul_ft' ? 7.0 : this.ball.isShot ? (plan.shotZone === 'rim' ? 11.5 : 18.5) : 5.8;
      this.ball.z = 3 + 4 * apex * t * (1 - t);
      this.ball.trail.push({ x: this.ball.x, y: this.ball.y });
      if (this.ball.trail.length > 16) this.ball.trail.shift();

      if (t >= 1) {
        const enteredFreeThrows = this.commitPossessionOutcome(plan, this.flightStart, true);
        if (enteredFreeThrows) {
          return true;
        }

        this.planPhase = 'post';
        this.postElapsed = 0;
        this.ball.inFlight = false;
        this.ball.isShot = false;
        this.ball.z = plan.outcome === 'make' ? 2.0 : 5.5;

        if (plan.isBlock) {
          this.blockBurst = { x: this.ball.x, y: this.ball.y, progress: 0 };
          this.hoopEffect = null;
          this.ball.x += plan.offenseSide === 'home' ? -3.2 : 3.2;
          this.ball.y += this.rng.range(-3.0, 3.0);
        } else if (plan.outcome === 'make') {
          this.hoopEffect = { side: plan.offenseSide, kind: 'swish', progress: 0 };
        } else if (plan.outcome === 'miss') {
          this.hoopEffect = { side: plan.offenseSide, kind: 'rim_bounce', progress: 0 };
          this.ball.x += plan.offenseSide === 'home' ? -2.8 : 2.8;
          this.ball.y += this.rng.range(-3.2, 3.2);
        }
        snapshotDirty = true;
      }
    } else {
      this.postElapsed += scaledDt;
      if (this.hoopEffect) this.hoopEffect = { ...this.hoopEffect, progress: clamp(this.postElapsed / 0.72, 0, 1) };
      if (this.blockBurst) this.blockBurst = { ...this.blockBurst, progress: clamp(this.postElapsed / 0.65, 0, 1) };

      // Smoothly glide loose ball into the actual rebounder / stealer / baseline inbounder's hands (ZERO teleport!)
      const carrierId = this.nextStartCarrierId ?? nextInbounderId;
      const carrierDot = carrierId ? this.dots.find((d) => d.playerId === carrierId) : null;
      if (carrierDot) {
        const dx = carrierDot.x - this.ball.x;
        const dy = carrierDot.y - this.ball.y;
        const dist = Math.hypot(dx, dy);
        const glideSpeed = this.nextStartTrigger === 'baseline_inbound' ? 28 : 44;
        const stepDist = glideSpeed * scaledDt;
        if (dist <= stepDist + 0.5) {
          this.ball.x = carrierDot.x;
          this.ball.y = carrierDot.y;
          this.ball.z = 2.8;
          this.ball.holderId = carrierDot.playerId;
          for (const d of this.dots) d.hasBall = d.playerId === carrierDot.playerId;
        } else {
          this.ball.x += (dx / dist) * stepDist;
          this.ball.y += (dy / dist) * stepDist;
          this.ball.z = Math.max(2.2, 5.0 * (1 - clamp(this.postElapsed / 0.65, 0, 1)));
          this.ball.holderId = null;
          for (const d of this.dots) d.hasBall = false;
        }
      }

      if (this.postElapsed >= 0.75) {
        this.calloutText = null;
        this.calloutSide = null;
        this.hoopEffect = null;
        this.blockBurst = null;
        this.ball.trail = [];
        if (this.status === 'live') {
          // Execute queued Scorer's Table substitutions ONLY on dead balls (made basket / turnover / quarter)
          if (this.nextStartTrigger === 'baseline_inbound') {
            this.flushPendingSubs();
          }
          this.startNextVisiblePossession();
        }
        snapshotDirty = true;
      }
    }

    if (Math.ceil(this.clockSec) !== prevSec) snapshotDirty = true;
    return snapshotDirty;
  }

  /** Animates live 2D Free Throws: 10 players line up cleanly, shooter shoots each FT one-by-one! */
  private stepFreeThrowFrame(scaledDt: number): boolean {
    const ft = this.ftState!;
    let dirty = false;
    const defSide: TeamSide = ft.offenseSide === 'home' ? 'away' : 'home';

    // Order dots strictly by sorted lineup slots so shooter ALWAYS stands at FT line & bigs stand on blocks!
    const offOrder = sortLineupSlots(this.getLineup(ft.offenseSide));
    const defOrder = sortLineupSlots(this.getLineup(defSide));
    const offDots = offOrder
      .map((p) => this.dots.find((d) => d.playerId === p.id))
      .filter((d): d is CourtDot => Boolean(d));
    const defDots = defOrder
      .map((p) => this.dots.find((d) => d.playerId === p.id))
      .filter((d): d is CourtDot => Boolean(d));
    const shooterDot = offDots.find((d) => d.playerId === ft.shooterId) ?? offDots[ft.shooterSlot] ?? offDots[0];

    const isLastAttempt = ft.currentIdx >= ft.results.length - 1;
    const lastMade = ft.results[ft.currentIdx];
    const nextInbounder = defDots[4] ?? defDots[0];
    const rebounderDot = this.dots.find((d) => d.playerId === ft.rebounderId) ?? defDots[4] ?? defDots[0];

    const offTargets = ft.offTargets.slice(0, offDots.length).map((t, idx) => {
      const d = offDots[idx];
      if (ft.subPhase === 'result' && isLastAttempt && !lastMade && d && d.playerId === ft.rebounderId) {
        return { x: this.ball.x, y: this.ball.y };
      }
      return t;
    });
    const defTargets = ft.defTargets.slice(0, defDots.length).map((t, idx) => {
      const d = defDots[idx];
      if (ft.subPhase === 'result' && isLastAttempt && d) {
        if (!lastMade && d.playerId === ft.rebounderId) return { x: this.ball.x, y: this.ball.y };
        if (lastMade && nextInbounder && d.playerId === nextInbounder.playerId) {
          return getLandmark('inboundBase', defSide);
        }
      }
      return t;
    });

    // Smoothly move all 10 players into authentic NBA Free Throw lane alignment
    stepDotSteering([...offDots, ...defDots], [...offTargets, ...defTargets], scaledDt, true);
    for (const d of this.dots) {
      d.isScreening = false;
      d.hasBall = ft.subPhase === 'setup' && d.playerId === shooterDot.playerId && this.ball.holderId === shooterDot.playerId;
    }

    ft.elapsed += scaledDt;

    if (ft.subPhase === 'setup') {
      const targetX = shooterDot.x + (ft.offenseSide === 'home' ? 1.3 : -1.3);
      const targetY = shooterDot.y;
      const dx = targetX - this.ball.x;
      const dy = targetY - this.ball.y;
      const dist = Math.hypot(dx, dy);
      const passStep = 52 * scaledDt;
      if (dist <= passStep + 0.6) {
        this.ball.x = targetX;
        this.ball.y = targetY;
        this.ball.z = 2.6 + Math.abs(Math.sin(ft.elapsed * 7)) * 1.4;
        this.ball.holderId = shooterDot.playerId;
        this.ball.inFlight = false;
      } else {
        // Referee smoothly bounce-passes the ball to the shooter at the FT line!
        this.ball.x += (dx / dist) * passStep;
        this.ball.y += (dy / dist) * passStep;
        this.ball.z = 4.2;
        this.ball.holderId = null;
        this.ball.inFlight = true;
      }
      this.ball.isShot = false;
      this.ball.trail = [];
      this.hoopEffect = null;

      // Wait ~0.85s on first FT (so players line up), ~0.50s on subsequent FTs
      const setupDur = ft.currentIdx === 0 ? 0.85 : 0.5;
      if (ft.elapsed >= setupDur && this.ball.holderId === shooterDot.playerId) {
        ft.subPhase = 'flight';
        ft.elapsed = 0;
        this.flightStart = { x: shooterDot.x, y: shooterDot.y };
        this.flightEnd = { x: ft.hoop.x, y: ft.hoop.y };
        this.ball.holderId = null;
        this.ball.inFlight = true;
        this.ball.isShot = true;
        this.ball.trail = [];
      }
    } else if (ft.subPhase === 'flight') {
      const dur = 0.68;
      const t = clamp(ft.elapsed / dur, 0, 1);
      this.ball.x = this.flightStart.x + (this.flightEnd.x - this.flightStart.x) * t;
      this.ball.y = this.flightStart.y + (this.flightEnd.y - this.flightStart.y) * t;
      this.ball.z = 4.5 + 4 * 12.5 * t * (1 - t);
      this.ball.trail.push({ x: this.ball.x, y: this.ball.y });
      if (this.ball.trail.length > 14) this.ball.trail.shift();

      if (t >= 1) {
        const made = ft.results[ft.currentIdx];
        const shooter = this.playerMap.get(ft.shooterId)!;
        const sBox = this.boxMap.get(ft.shooterId)!;
        const offTeamStats = ft.offenseSide === 'home' ? this.homeStats : this.awayStats;

        sBox.fta += 1;
        offTeamStats.fta += 1;
        if (made) {
          sBox.ftm += 1;
          sBox.pts += 1;
          offTeamStats.ftm += 1;
          this.recordPlayStat(ft.offenseSide, ft.playName, { points: 1 });
          if (ft.offenseSide === 'home') this.homeScore += 1;
          else this.awayScore += 1;
          this.applyPlusMinus(ft.offenseSide, 1);
          this.momentum = clamp(this.momentum + (ft.offenseSide === 'home' ? 3 : -3), -100, 100);
          this.hoopEffect = { side: ft.offenseSide, kind: 'swish', progress: 0 };
          this.calloutText = `SERBEST ATIŞ ${ft.currentIdx + 1}/${ft.results.length} ✓`;
          this.calloutSide = ft.offenseSide;
          this.pushFeed(
            'score',
            `🎯 ${shooter.shortName} serbest atışı soktu (${ft.currentIdx + 1}/${ft.results.length}).`,
            ft.offenseSide,
            ft.offenseSide === this.config.userSide,
          );
        } else {
          this.hoopEffect = { side: ft.offenseSide, kind: 'rim_bounce', progress: 0 };
          this.calloutText = `SERBEST ATIŞ ${ft.currentIdx + 1}/${ft.results.length} KAÇTI`;
          this.calloutSide = ft.offenseSide;
          this.ball.x += ft.offenseSide === 'home' ? -2.8 : 2.8;
          this.ball.y += this.rng.range(-3.0, 3.0);
          this.pushFeed(
            'miss',
            `${shooter.shortName} serbest atışı kaçırdı (${ft.currentIdx + 1}/${ft.results.length}).`,
            ft.offenseSide,
            false,
          );
        }

        this.ball.inFlight = false;
        this.ball.isShot = false;
        ft.subPhase = 'result';
        ft.elapsed = 0;
        dirty = true;
      }
    } else {
      // Result beat (0.62s) — smoothly glide ball to rebounder / baseline inbounder / back to shooter!
      if (this.hoopEffect) this.hoopEffect = { ...this.hoopEffect, progress: clamp(ft.elapsed / 0.58, 0, 1) };

      let ballTarget: Vec2 | null = null;
      let ballSpeed = 42;
      let catchHolderId: string | null = null;
      if (isLastAttempt) {
        if (!lastMade && rebounderDot) {
          ballTarget = { x: rebounderDot.x, y: rebounderDot.y };
          catchHolderId = rebounderDot.playerId;
        } else if (lastMade && nextInbounder) {
          ballTarget = { x: nextInbounder.x, y: nextInbounder.y };
          ballSpeed = 30;
          catchHolderId = nextInbounder.playerId;
        }
      } else if (ft.elapsed > 0.16 && shooterDot) {
        // Referee tosses ball smoothly back to shooter for the next FT!
        ballTarget = { x: shooterDot.x, y: shooterDot.y };
        ballSpeed = 44;
      }

      if (ballTarget) {
        const dx = ballTarget.x - this.ball.x;
        const dy = ballTarget.y - this.ball.y;
        const dist = Math.hypot(dx, dy);
        const stepDist = ballSpeed * scaledDt;
        if (dist <= stepDist + 0.5) {
          this.ball.x = ballTarget.x;
          this.ball.y = ballTarget.y;
          this.ball.z = 2.8;
          if (catchHolderId) {
            this.ball.holderId = catchHolderId;
            for (const d of this.dots) d.hasBall = d.playerId === catchHolderId;
          }
        } else {
          this.ball.x += (dx / dist) * stepDist;
          this.ball.y += (dy / dist) * stepDist;
          this.ball.z = 3.8;
        }
      }

      if (ft.elapsed >= 0.62) {
        if (!isLastAttempt) {
          // Dead-ball subs can enter right before the final free throw (authentic NBA rule, keeping shooter on floor!)
          if (ft.currentIdx === ft.results.length - 2) {
            this.flushPendingSubs(ft.shooterId);
          }
          ft.currentIdx++;
          ft.subPhase = 'setup';
          ft.elapsed = 0;
          this.calloutText = null;
          this.hoopEffect = null;
          dirty = true;
        } else {
          // Final FT resolved!
          if (lastMade) {
            this.offenseSide = defSide;
            this.nextStartTrigger = 'baseline_inbound';
            this.nextStartCarrierId = null;
          } else {
            const rBox = this.boxMap.get(ft.rebounderId);
            if (rBox) rBox.reb += 1;
            const rebTeamStats = ft.offReboundOnMiss
              ? ft.offenseSide === 'home'
                ? this.homeStats
                : this.awayStats
              : defSide === 'home'
                ? this.homeStats
                : this.awayStats;
            rebTeamStats.reb += 1;
            if (ft.offReboundOnMiss) rebTeamStats.offReb += 1;
            this.offenseSide = ft.offReboundOnMiss ? ft.offenseSide : defSide;
            this.nextStartTrigger = ft.offReboundOnMiss ? 'off_rebound' : 'def_rebound';
            this.nextStartCarrierId = ft.rebounderId;
            this.pushFeed(
              'info',
              `${ft.offReboundOnMiss ? 'Hücum ribaundu' : 'Savunma ribaundu'}: ${rBox?.shortName ?? ''}.`,
              this.offenseSide,
              false,
            );
          }

          this.ftState = null;
          this.calloutText = null;
          this.calloutSide = null;
          this.hoopEffect = null;
          this.ball.trail = [];
          this.planPhase = 'play';
          this.currentPlan = null;

          if (this.clockSec <= 0.1) {
            this.handleEndOfQuarter();
          } else if (this.status === 'live') {
            if (lastMade) this.flushPendingSubs();
            this.startNextVisiblePossession();
          }
          dirty = true;
        }
      }
    }

    return dirty;
  }

  public simToEnd(): CoachMatchSnapshot {
    let safety = 0;
    while (safety < 650) {
      if (this.status === 'finished') break;
      if (this.status === 'halftime' || this.status === 'timeout') this.status = 'live';
      if (this.planPhase === 'freethrow' && this.ftState) {
        // Resolve remaining queued FTs instantly
        const ft = this.ftState;
        const sBox = this.boxMap.get(ft.shooterId)!;
        const offStats = ft.offenseSide === 'home' ? this.homeStats : this.awayStats;
        for (let i = ft.currentIdx; i < ft.results.length; i++) {
          sBox.fta += 1;
          offStats.fta += 1;
          if (ft.results[i]) {
            sBox.ftm += 1;
            sBox.pts += 1;
            offStats.ftm += 1;
            if (ft.offenseSide === 'home') this.homeScore += 1;
            else this.awayScore += 1;
          }
        }
        this.ftState = null;
        this.planPhase = 'play';
        this.offenseSide = ft.offenseSide === 'home' ? 'away' : 'home';
      }
      safety++;
      const plan = this.currentPlan ?? this.buildNextPossessionPlan();
      this.clockSec = Math.max(0, this.clockSec - plan.gameClockCost);
      const lastTarget = plan.steps[plan.steps.length - 1].targets[plan.shooterSlot] ?? { x: 80, y: 25 };
      this.commitPossessionOutcome(plan, lastTarget, false);
      this.currentPlan = null;
    }
    return this.getSnapshot();
  }

  private pickBestLineup(side: TeamSide, isOpeningTip: boolean): Player[] {
    const roster = side === 'home' ? this.homeRoster : this.awayRoster;
    const isClutch = this.quarter >= 4 && this.clockSec <= 300;
    const isGarbageTime =
      !isOpeningTip &&
      this.quarter === 4 &&
      this.clockSec <= 240 &&
      Math.abs(this.homeScore - this.awayScore) >= 22 &&
      side !== this.config.userSide;

    const isUserSide = side === this.config.userSide;
    const isUserB2B = isUserSide && (side === 'home' ? Boolean(this.config.homeB2B) : Boolean(this.config.awayB2B));
    const userMinutesMap = isUserSide ? this.config.userMinutesMap : undefined;
    const elapsedGameSec = clamp((Math.min(4, this.quarter) - 1) * 720 + (720 - Math.min(720, this.clockSec)), 60, 2880);
    const elapsedRatio = elapsedGameSec / 2880;

    const candidates = roster
      .filter((p) => (this.boxMap.get(p.id)?.pf ?? 0) < 6)
      .map((p, idx) => {
        const b = this.boxMap.get(p.id)!;
        if (isGarbageTime) {
          // Rest top 5 stars in blowouts and give bench players minutes!
          const benchBoost = idx >= 5 ? 35 : -25;
          return { p, score: p.ovr + benchBoost + (b.energy - 70) * 0.4 };
        }
        const foulLimit = this.quarter <= 2 ? 3 : this.quarter === 3 ? 4 : 5;
        const foulPen = b.pf >= foulLimit ? -28 : 0;
        // Stronger mid-game rest curve so starters realistically play ~33-36 min instead of 42+ min
        const fatigueScale = isClutch ? 0.35 : 0.78;
        const fatiguePen = isOpeningTip ? 0 : (b.energy - 83) * fatigueScale;

        let minPlanAdj = !isOpeningTip && !isClutch && b.minSec > 1800 ? -6 : 0;
        if (!isOpeningTip && userMinutesMap && userMinutesMap[p.id] !== undefined) {
          let targetMin = userMinutesMap[p.id];
          if (isUserB2B && this.config.loadManagementB2B && (p.age >= 31 || p.stats.durability < 75)) {
            targetMin = Math.max(0, targetMin - 7);
          }
          if (targetMin <= 0) {
            minPlanAdj = -45;
          } else {
            const targetSec = targetMin * 60;
            const paceDelta = (targetSec * elapsedRatio - b.minSec) / 90;
            minPlanAdj = clamp(paceDelta, -14, 14);
            if (!isClutch && b.minSec >= targetSec) minPlanAdj -= 20;
          }
        } else if (!isOpeningTip && isUserB2B && this.config.loadManagementB2B && (p.age >= 31 || p.stats.durability < 75)) {
          if (!isClutch && b.minSec >= 1560) minPlanAdj -= 18; // Cap vet/fragile starters ~26 min on B2B!
        }

        return { p, score: p.ovr + fatiguePen + foulPen + minPlanAdj };
      })
      .sort((a, b) => b.score - a.score);

    const chosen: Player[] = [];
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
      const match = candidates.find((c) => c.p.pos === pos && !chosen.includes(c.p));
      if (match) chosen.push(match.p);
    }
    for (const c of candidates) {
      if (chosen.length >= 5) break;
      if (!chosen.includes(c.p)) chosen.push(c.p);
    }
    return sortLineupSlots(chosen);
  }

  private syncOnCourtFlags(): void {
    const activeIds = new Set([...this.homeOnCourt.map((p) => p.id), ...this.awayOnCourt.map((p) => p.id)]);
    for (const b of this.boxMap.values()) b.isOnCourt = activeIds.has(b.playerId);

    // Clear stale Stopper / Double-Team IDs for both user and AI if player is off court
    const userOn = this.config.userSide === 'home' ? this.homeOnCourt : this.awayOnCourt;
    const oppOn = this.config.userSide === 'home' ? this.awayOnCourt : this.homeOnCourt;
    if (this.userTactics.stopperDefenderId && !userOn.some((p) => p.id === this.userTactics.stopperDefenderId)) {
      this.userTactics.stopperDefenderId = null;
      this.userTactics.stopperTargetId = null;
    } else if (this.userTactics.stopperTargetId && !oppOn.some((p) => p.id === this.userTactics.stopperTargetId)) {
      this.userTactics.stopperTargetId = oppOn[0]?.id ?? null;
    }
    if (this.oppTactics.stopperDefenderId && !oppOn.some((p) => p.id === this.oppTactics.stopperDefenderId)) {
      this.oppTactics.stopperDefenderId = null;
      this.oppTactics.stopperTargetId = null;
    }
    if (this.oppTactics.doubleTeamTargetId && !userOn.some((p) => p.id === this.oppTactics.doubleTeamTargetId)) {
      this.oppTactics.doubleTeamTargetId = null;
    }
  }

  private initDotsForCurrentLineups(): void {
    const homeTeam = this.config.homeTeam;
    const awayTeam = this.config.awayTeam;
    const existing = new Map(this.dots.map((d) => [d.playerId, d]));

    const makeDot = (p: Player, side: TeamSide, idx: number): CourtDot => {
      const prev = existing.get(p.id);
      const team = side === 'home' ? homeTeam : awayTeam;
      const b = this.boxMap.get(p.id);
      return {
        playerId: p.id,
        teamSide: side,
        jersey: p.jersey,
        shortName: p.shortName,
        pos: p.pos,
        x: prev?.x ?? (side === 'home' ? 32 + idx * 5 : 62 - idx * 5),
        y: prev?.y ?? 8 + idx * 8.5,
        vx: prev?.vx ?? 0,
        vy: prev?.vy ?? 0,
        isUser: false,
        hasBall: false,
        energy: b?.energy ?? 100,
        isScreening: false,
        hotCold: b?.hotCold ?? 'normal',
        isDoubleTeamed: false,
        primaryColor: team.primaryColor,
        secondaryColor: team.secondaryColor,
        speed: p.stats.speed,
        trail: prev?.trail ?? [],
      };
    };

    this.dots = [
      ...this.homeOnCourt.map((p, i) => makeDot(p, 'home', i)),
      ...this.awayOnCourt.map((p, i) => makeDot(p, 'away', i)),
    ];
  }

  /**
   * Stage 2 Live Read-and-React Decision Point (runs right at release on the real 2D court!):
   *  1. Measures ACTUAL distance from shooter to nearest live defender.
   *  2. If crowded/double-teamed AND a teammate is wide open (>6.3ft), ball-handler makes
   *     a live Read-and-React kickout/dump-off pass (visible fading pass arrow!).
   *  3. Computes TRUE shotZone, TRUE shotQuality (open/contested/heavy), and rolls final
   *     shot/block/foul outcome from actual 2D court spacing (zero 15ft ghost blocks!).
   */
  private resolveLiveReadAndReact(plan: PlannedCoachPossession, offDots: CourtDot[], defDots: CourtDot[]): void {
    if (
      plan.outcome === 'turnover' ||
      plan.outcome === 'foul_floor' ||
      plan.isIntentionalFoul ||
      plan.isFoulUpThree ||
      plan.isShotClockViolation
    ) {
      return;
    }

    const hoop = getAttackHoop(plan.offenseSide);
    const findDot = (playerId: string) => offDots.find((d) => d.playerId === playerId);
    const nearestDef = (pt: Vec2): { dist: number; defDot: CourtDot | null; defSlot: number } => {
      let best = Infinity;
      let bestDot: CourtDot | null = null;
      let bestSlot = 0;
      for (const dd of defDots) {
        const d = Math.hypot(dd.x - pt.x, dd.y - pt.y);
        if (d < best) {
          best = d;
          bestDot = dd;
          const idx = plan.defenseOrder.findIndex((p) => p.id === dd.playerId);
          bestSlot = idx >= 0 ? idx : 0;
        }
      }
      return { dist: best, defDot: bestDot, defSlot: bestSlot };
    };

    let shooterSlot = plan.shooterSlot;
    let shooter = plan.offenseOrder[shooterSlot] ?? plan.offenseOrder[0];
    let shooterDot = findDot(shooter.id);
    if (!shooterDot) return;

    const initialDef = nearestDef(shooterDot);

    // === LIVE READ-AND-REACT KICKOUT / DUMP-OFF ===
    if (initialDef.dist < 4.2 || plan.isDoubleTeamed) {
      let bestOpenSlot = -1;
      let bestOpenScore = -1;
      let bestOpenDot: CourtDot | null = null;

      for (let i = 0; i < plan.offenseOrder.length; i++) {
        if (i === shooterSlot) continue;
        const cand = plan.offenseOrder[i];
        const candDot = findDot(cand.id);
        if (!candDot) continue;
        // Must be in frontcourt
        const inFrontcourt = plan.offenseSide === 'home' ? candDot.x > 52 : candDot.x < 42;
        if (!inFrontcourt) continue;
        const candDef = nearestDef(candDot);
        if (candDef.dist < 6.3) continue;
        const is3 = isOutsideThreePointArc(candDot, plan.offenseSide);
        const distRim = Math.hypot(candDot.x - hoop.x, candDot.y - hoop.y);
        const skill = is3 ? (cand.stats.topThree + cand.stats.cornerThree) / 2 : distRim < 11 ? cand.stats.layup : cand.stats.midRange;
        const openScore = candDef.dist * 6 + skill * 0.65;
        if (openScore > bestOpenScore) {
          bestOpenScore = openScore;
          bestOpenSlot = i;
          bestOpenDot = candDot;
        }
      }

      if (bestOpenSlot >= 0 && bestOpenDot) {
        const visionProb = clamp(
          0.26 + (shooter.stats.passVision / 100) * 0.42 + (plan.isDoubleTeamed ? 0.16 : 0),
          0.24,
          0.80,
        );
        if (this.rng.chance(visionProb)) {
          // Passing out of a live Double-Team carries real trap deflection/steal risk!
          if (plan.isDoubleTeamed) {
            const trapDeflectProb = clamp(
              0.14 - ((shooter.stats.passAccuracy + shooter.stats.passVision) / 200) * 0.08,
              0.04,
              0.13,
            );
            if (this.rng.chance(trapDeflectProb)) {
              plan.outcome = 'turnover';
              plan.isSteal = true;
              plan.isBlock = false;
              plan.isAndOne = false;
              plan.points = 0;
              plan.ftResults = [];
              plan.defenderSlot = initialDef.defSlot;
              this.calloutText = '🔒 SIKIŞTIRMADAN TOP ÇALMA!';
              this.calloutSide = plan.offenseSide === 'home' ? 'away' : 'home';
              return;
            }
          }
          // Execute live Read-and-React pass to the wide-open teammate!
          this.fadingPasses.push({
            fromX: shooterDot.x,
            fromY: shooterDot.y,
            toX: bestOpenDot.x,
            toY: bestOpenDot.y,
            age: 0,
          });
          plan.assisterSlot = shooterSlot;
          plan.shooterSlot = bestOpenSlot;
          plan.isDoubleTeamed = false;
          plan.isReadReact = true;
          shooterSlot = bestOpenSlot;
          shooter = plan.offenseOrder[shooterSlot];
          shooterDot = bestOpenDot;
          this.ball.x = shooterDot.x;
          this.ball.y = shooterDot.y;
          this.calloutText = '👀 READ & REACT PAS!';
          this.calloutSide = plan.offenseSide;
        }
      }
    }

    // === LIVE RELEASE-TIME SHOT ZONE, DEFENDER CONTEST & OUTCOME ===
    const finalDef = nearestDef(shooterDot);
    plan.defenderSlot = finalDef.defSlot;
    const defender = plan.defenseOrder[plan.defenderSlot] ?? plan.defenseOrder[0];

    const prevZone = plan.shotZone;
    const outside3 = isOutsideThreePointArc(shooterDot, plan.offenseSide);
    const distRim = Math.hypot(shooterDot.x - hoop.x, shooterDot.y - hoop.y);
    let resolvedZone: ShotZone;
    if (outside3) {
      const inCorner = plan.offenseSide === 'home' ? shooterDot.x >= 80 : shooterDot.x <= 14;
      resolvedZone = inCorner ? 'corner3' : 'top3';
    } else if (prevZone === 'post' && distRim <= 13.5) {
      resolvedZone = 'post';
    } else if (distRim <= 8.8) {
      resolvedZone = 'rim';
    } else if (distRim <= 13.5) {
      resolvedZone = 'floater';
    } else {
      resolvedZone = 'mid';
    }
    plan.shotZone = resolvedZone;

    const isThree = resolvedZone === 'corner3' || resolvedZone === 'top3';
    let contestMod = 0;
    if (finalDef.dist >= 6.2 && !plan.isDoubleTeamed) {
      plan.shotQuality = 'open';
      contestMod = 0.038;
    } else if (finalDef.dist <= 3.7 || plan.isDoubleTeamed) {
      plan.shotQuality = 'heavy';
      contestMod = -0.062;
    } else {
      plan.shotQuality = 'contested';
      contestMod = 0;
    }

    const sBox = this.boxMap.get(shooter.id)!;
    const dBox = this.boxMap.get(defender.id)!;
    const sComp = getEffectiveComposites(shooter, sBox.energy, sBox.pf, this.quarter, sBox.mildKnock, plan.isClutch);
    const dComp = getEffectiveComposites(defender, dBox.energy, dBox.pf, this.quarter, dBox.mildKnock, plan.isClutch);
    const defComps = plan.defenseOrder.map((p) => {
      const b = this.boxMap.get(p.id)!;
      return getEffectiveComposites(p, b.energy, b.pf, this.quarter, b.mildKnock, plan.isClutch);
    });
    const teamInteriorDef = Math.max(...defComps.map((c) => c.interiorDef));

    let baseMake: number;
    if (resolvedZone === 'rim') baseMake = 0.605 + (sComp.rimFinish - teamInteriorDef) * 0.24;
    else if (resolvedZone === 'floater') baseMake = 0.445 + (sComp.floater - teamInteriorDef) * 0.22;
    else if (resolvedZone === 'mid') baseMake = 0.425 + (sComp.midRange - dComp.perimeterDef) * 0.22;
    else if (resolvedZone === 'post') baseMake = 0.485 + (sComp.post - dComp.interiorDef) * 0.24;
    else if (resolvedZone === 'corner3') baseMake = 0.35 + (sComp.threePt - dComp.perimeterDef) * 0.2;
    else baseMake = 0.32 + (sComp.threePt - dComp.perimeterDef) * 0.2;

    const readReactBonus = plan.isReadReact ? 0.015 : 0;
    const makeProb = clamp(baseMake + plan.baseTacticalMod + contestMod + readReactBonus, 0.14, 0.84);
    const foulProb = clamp(
      (isThree ? 0.025 : 0.195) +
        (sComp.foulDraw - 0.68) * 0.12 +
        (plan.defense === 'press' ? 0.075 : 0) +
        (finalDef.dist < 4.0 ? 0.02 : -0.04),
      0.015,
      0.34,
    );
    // Block requires defender to actually be close enough (< 6.4ft) to contest!
    const blockProb =
      finalDef.dist > 6.4
        ? 0
        : isThree
          ? 0.008
          : clamp(0.055 + (teamInteriorDef - 0.65) * 0.13 + (plan.defense === 'drop' ? 0.04 : 0), 0.02, 0.2);

    plan.isBlock = false;
    plan.isAndOne = false;
    plan.points = 0;
    plan.ftResults = [];

    if (this.rng.chance(foulProb)) {
      if (this.rng.chance(makeProb * 0.34)) {
        plan.outcome = 'make';
        plan.isAndOne = true;
        plan.points = isThree ? 3 : 2;
        plan.ftResults = [this.rng.chance(shooter.freeThrow / 100)];
      } else {
        plan.outcome = 'foul_ft';
        const count = isThree ? 3 : 2;
        for (let f = 0; f < count; f++) plan.ftResults.push(this.rng.chance(shooter.freeThrow / 100));
      }
    } else if (this.rng.chance(blockProb)) {
      plan.outcome = 'miss';
      plan.isBlock = true;
    } else if (this.rng.chance(makeProb)) {
      plan.outcome = 'make';
      plan.points = isThree ? 3 : 2;
    } else {
      plan.outcome = 'miss';
    }

    // Lock rebounder right at release using live dot positions so the crashing rebounder matches the box score!
    const lastFtMissed = plan.ftResults.length > 0 && !plan.ftResults[plan.ftResults.length - 1];
    if (plan.outcome === 'miss' || lastFtMissed) {
      const rebDots = plan.offRebound ? offDots : defDots;
      if (rebDots.length > 0) {
        const weights = rebDots.map((d) => {
          const p = this.playerMap.get(d.playerId);
          const distToHoop = Math.hypot(d.x - hoop.x, d.y - hoop.y);
          const rebSkill = p ? p.stats.rebounding : 55;
          return Math.pow(rebSkill, 1.5) / Math.pow(4 + distToHoop, 2.0);
        });
        plan.rebounderId = this.rng.weightedPick(rebDots, weights).playerId;
      }
    }
  }

  private startNextVisiblePossession(): void {
    let skipped = 0;
    while (this.status === 'live') {
      const plan = this.buildNextPossessionPlan();
      const isManualCustom = Boolean(plan.playLabel.startsWith('📐'));
      const scoreDiff = Math.abs(this.homeScore - this.awayScore);
      const isClutch = this.quarter >= 4 && this.clockSec <= 240 && scoreDiff <= 8;
      const isKeyHighlight =
        isManualCustom ||
        isClutch ||
        this.nextStartTrigger === 'off_rebound' ||
        Math.abs(this.momentum) >= 48 ||
        plan.isAndOne ||
        plan.isBlock ||
        plan.isSteal ||
        plan.isIntentionalFoul ||
        plan.isFoulUpThree ||
        (this.boxMap.get(plan.offenseOrder[plan.shooterSlot]?.id ?? '')?.hotCold === 'hot');

      const shouldShow =
        this.broadcastMode === 'full' ||
        isManualCustom ||
        isClutch ||
        this.nextStartTrigger === 'off_rebound' ||
        (this.broadcastMode === 'extended' && (isKeyHighlight || skipped >= 1)) ||
        (this.broadcastMode === 'key' && (isKeyHighlight || skipped >= 5));

      if (shouldShow) {
        this.currentPlan = plan;
        this.planPhase = 'play';
        this.stepIdx = 0;
        this.stepElapsed = 0;
        this.shotClockSec = this.nextStartTrigger === 'off_rebound' ? 14 : 24;
        this.passLine = null;
        this.screenVisuals = [];
        for (const d of this.dots) d.trail = [];

        // Hand ball cleanly to the TRUE carrier (NO teleporting across the court!)
        let initialHolderId: string;
        if (this.nextStartTrigger === 'baseline_inbound') {
          const inbounder = plan.offenseOrder[4] ?? plan.offenseOrder[0];
          const basePos = getLandmark('inboundBase', plan.offenseSide);
          const inbDot = this.dots.find((d) => d.playerId === inbounder.id);
          if (inbDot) {
            inbDot.x = basePos.x;
            inbDot.y = basePos.y;
          }
          initialHolderId = inbounder.id;
        } else if (
          (this.nextStartTrigger === 'def_rebound' ||
            this.nextStartTrigger === 'off_rebound' ||
            this.nextStartTrigger === 'steal') &&
          this.nextStartCarrierId &&
          plan.offenseOrder.some((p) => p.id === this.nextStartCarrierId)
        ) {
          initialHolderId = this.nextStartCarrierId;
        } else {
          initialHolderId = (plan.offenseOrder[plan.steps[0].ballSlot] ?? plan.offenseOrder[0]).id;
        }

        const dot = this.dots.find((d) => d.playerId === initialHolderId);
        if (dot) {
          this.ball.x = dot.x;
          this.ball.y = dot.y;
          this.ball.z = 3;
          this.ball.holderId = dot.playerId;
          this.ball.inFlight = false;
          this.ball.isShot = false;
          this.ball.trail = [];
        }
        return;
      }

      skipped++;
      this.clockSec = Math.max(0, this.clockSec - plan.gameClockCost);
      const lastTarget = plan.steps[plan.steps.length - 1].targets[plan.shooterSlot] ?? { x: 80, y: 25 };
      this.commitPossessionOutcome(plan, lastTarget, false);
    }
  }

  /**
   * Adaptive AI Opponent Coach (Paket 2):
   * Reads LIVE match stats, user runs, hot scorers, paint vs 3PT trends, user press,
   * and late-game clutch situations to adapt defense, deploy Double-Team/Stopper,
   * call Timeouts to kill user momentum runs, and execute clutch foul IQ!
   */
  private runOpponentCoachAdaptation(): void {
    const userSide = this.config.userSide;
    const oppSide: TeamSide = userSide === 'home' ? 'away' : 'home';
    const oppTeam = this.getTeam(oppSide);
    const oppCoachName = oppTeam.coach.name;
    const userStats = userSide === 'home' ? this.homeStats : this.awayStats;
    const userOnCourt = this.getLineup(userSide);
    const oppOnCourt = this.getLineup(oppSide);
    const oppLead = oppSide === 'home' ? this.homeScore - this.awayScore : this.awayScore - this.homeScore;
    const userMom = userSide === 'home' ? this.momentum : -this.momentum;

    // 1. Late-Game Clutch AI Foul IQ (checked every possession in Q4/OT!)
    this.oppTactics.intentionalFoul =
      this.quarter >= 4 && this.clockSec <= 35 && this.clockSec >= 4 && oppLead < 0 && oppLead >= -4;
    this.oppTactics.foulUpThree =
      this.quarter >= 4 && this.clockSec <= 28 && this.clockSec >= 3 && oppLead === 3;

    // 2. AI Timeout to break unanswered User Runs (8-0+ run or hostile momentum >= 54)
    const runThreshold = this.quarter >= 4 ? 8 : 10;
    if (
      this.oppTimeoutsLeft > 0 &&
      this.possessionCount - this.lastOppAdjustPoss >= 5 &&
      (this.userRunPts >= runThreshold || userMom >= 54)
    ) {
      this.oppTimeoutsLeft--;
      this.lastOppAdjustPoss = this.possessionCount;
      const runLogged = this.userRunPts;
      this.userRunPts = 0;

      // Cut user momentum by 65% and refresh opponent energy & best 5!
      if ((userSide === 'home' && this.momentum > 0) || (userSide === 'away' && this.momentum < 0)) {
        this.momentum = Math.round(this.momentum * 0.35);
      }
      const oppRoster = oppSide === 'home' ? this.homeRoster : this.awayRoster;
      for (const p of oppRoster) {
        const b = this.boxMap.get(p.id)!;
        b.energy = clamp(b.energy + 8, 20, 100);
      }
      this.setLineup(oppSide, this.pickBestLineup(oppSide, false));
      this.syncOnCourtFlags();
      this.initDotsForCurrentLineups();

      const nextDef = this.chooseAdaptiveOppDefense(userStats, oppOnCourt, oppLead);
      this.oppDefenseScheme = nextDef;
      this.oppTactics.defenseScheme = nextDef;
      const dNames: Record<DefenseScheme, string> = {
        man: 'Adam Adama',
        switch: 'Switch',
        zone_23: '2-3 Alan',
        drop: 'Drop',
        press: 'Tam Saha Baskı',
      };
      this.calloutText = `⏸️ ${oppTeam.abbrev} MOLA!`;
      this.calloutSide = oppSide;
      this.pushFeed(
        'timeout',
        `⏸️ RAKİP MOLA! Koç ${oppCoachName}${runLogged >= 6 ? ` ${runLogged}-0 serini kesmek için` : ' ivmeyi kırmak için'} mola aldı (${this.oppTimeoutsLeft} mola kaldı) → ${dNames[nextDef]} savunmasına geçti!`,
        oppSide,
        true,
      );
    }

    // 3. Periodic Tactical Adaptation (every 6 possessions)
    if (this.possessionCount - this.lastOppAdjustPoss < 6) return;
    this.lastOppAdjustPoss = this.possessionCount;

    // 3a. Adapt Defensive Scheme to what's actually hurting AI
    const prevDef = this.oppTactics.defenseScheme;
    const nextDef = this.chooseAdaptiveOppDefense(userStats, oppOnCourt, oppLead);
    if (nextDef !== prevDef) {
      this.oppDefenseScheme = nextDef;
      this.oppTactics.defenseScheme = nextDef;
      const dNames: Record<DefenseScheme, string> = {
        man: 'Adam Adama',
        switch: 'Switch (Değişim)',
        zone_23: '2-3 Alan Savunması',
        drop: 'Drop (Çember Koru)',
        press: 'Tam Saha Baskı',
      };
      this.pushFeed(
        'coach',
        `🧠 RAKİP ADAPTASYON: Koç ${oppCoachName} savunmayı ${dNames[nextDef]} şemasına çevirdi!`,
        oppSide,
        true,
      );
    }

    // 3b. Target scorching user star with smart AI Stopper & selective AI Double-Team!
    // If user's teammates are torching 3s (>=39% on 10+ 3PA), AI calls off the trap & uses single Stopper!
    const user3PctLive = userStats.tpa >= 10 ? userStats.tpm / userStats.tpa : 0.34;
    const shootersPunishingTrap = user3PctLive >= 0.39 && userStats.tpa >= 10;

    const hotThreat = [...userOnCourt]
      .map((p) => ({ p, b: this.boxMap.get(p.id)! }))
      .sort((a, b) => b.b.pts - a.b.pts || b.p.ovr - a.p.ovr)[0];

    const shouldDouble =
      !shootersPunishingTrap &&
      hotThreat &&
      (hotThreat.b.hotCold === 'hot' ||
        hotThreat.b.pts >= 26 ||
        (this.quarter >= 4 && this.clockSec <= 260 && hotThreat.b.pts >= 20 && hotThreat.p.ovr >= 88));

    const prevDt = this.oppTactics.doubleTeamTargetId;
    if (shouldDouble && hotThreat) {
      this.oppTactics.doubleTeamTargetId = hotThreat.p.id;
      const bestDefender = [...oppOnCourt].sort(
        (a, b) => (b.stats.perimeterDefense + b.stats.defensiveIQ) - (a.stats.perimeterDefense + a.stats.defensiveIQ),
      )[0];
      this.oppTactics.stopperDefenderId = bestDefender?.id ?? null;
      this.oppTactics.stopperTargetId = hotThreat.p.id;
      if (prevDt !== hotThreat.p.id) {
        this.pushFeed(
          'coach',
          `🔒 RAKİP ÖNLEM: Koç ${oppCoachName}, alev alan ${hotThreat.p.shortName} (${hotThreat.b.pts}S) için İkili Sıkıştırma + ${bestDefender?.shortName ?? ''} kilidi getirdi!`,
          oppSide,
          true,
        );
      }
    } else if (hotThreat && hotThreat.b.pts >= 16) {
      if (prevDt && shootersPunishingTrap) {
        this.pushFeed(
          'coach',
          `🧠 RAKİP ADAPTASYON: Üçlüklerle cezalandırılan Koç ${oppCoachName} ikili sıkıştırmayı bırakıp tekli Stopper savunmasına döndü!`,
          oppSide,
          true,
        );
      }
      this.oppTactics.doubleTeamTargetId = null;
      const bestDefender = [...oppOnCourt].sort(
        (a, b) => (b.stats.perimeterDefense + b.stats.defensiveIQ) - (a.stats.perimeterDefense + a.stats.defensiveIQ),
      )[0];
      this.oppTactics.stopperDefenderId = bestDefender?.id ?? null;
      this.oppTactics.stopperTargetId = hotThreat.p.id;
    } else {
      this.oppTactics.doubleTeamTargetId = null;
      this.oppTactics.stopperDefenderId = null;
      this.oppTactics.stopperTargetId = null;
    }

    // 3c. Adapt AI Rebound Focus if user is crushing fast breaks or offensive glass
    if (userStats.fastBreakPts >= 16) {
      this.oppTactics.reboundFocus = 'protect_transition';
    } else if (oppLead < -6 && this.quarter >= 4) {
      this.oppTactics.reboundFocus = 'crash_glass';
    }
  }

  /**
   * Pure On-Court Observable Defense Adaptation (ZERO menu-peeking!):
   * Reads ONLY real match box-score trends & observed on-court play frequency — never userTactics dropdowns!
   */
  private chooseAdaptiveOppDefense(
    userStats: TeamMatchStats,
    oppOnCourt: Player[],
    oppLead: number,
  ): DefenseScheme {
    // Late Q4 desperation full-court press when trailing by 7-15 pts
    if (this.quarter >= 4 && this.clockSec <= 210 && oppLead <= -7 && oppLead >= -15) {
      return 'press';
    }

    const user3Pct = userStats.tpa >= 8 ? userStats.tpm / userStats.tpa : 0.34;
    const threeShare = userStats.fga >= 12 ? userStats.tpa / userStats.fga : 0.35;
    const hasRimProtector = oppOnCourt.some((p) => p.stats.interiorDefense >= 82 || p.stats.block >= 80);
    const avgPerimDef = oppOnCourt.reduce((s, p) => s + p.stats.perimeterDefense, 0) / Math.max(1, oppOnCourt.length);

    // 1. User is torching 3s or shooting heavy perimeter volume -> run them off the arc!
    if ((user3Pct >= 0.40 && userStats.tpa >= 9) || (threeShare >= 0.48 && userStats.fga >= 16)) {
      return avgPerimDef >= 75.5 ? 'switch' : 'man';
    }
    // 2. User is dominating the paint -> pack the rim with Drop or 2-3 Zone!
    if (userStats.paintPts >= 20 && userStats.paintPts > userStats.tpm * 3 + 8) {
      return hasRimProtector ? 'drop' : 'zone_23';
    }
    // 3. Observed heavy PnR / Ball-Screen actions on the floor -> counter with Switch or Drop!
    if (this.observedUserPnrCount >= 5) {
      return avgPerimDef >= 75.5 ? 'switch' : hasRimProtector ? 'drop' : 'man';
    }
    // 4. Default to AI coach's own roster-fit base defense (never peeking at user's menu!)
    return avgPerimDef >= 77 ? 'switch' : hasRimProtector ? 'drop' : 'man';
  }

  private buildNextPossessionPlan(): PlannedCoachPossession {
    const offSide = this.offenseSide;
    const defSide: TeamSide = offSide === 'home' ? 'away' : 'home';
    const isUserOff = offSide === this.config.userSide;
    const isUserDef = !isUserOff;

    // Run Adaptive AI Opponent Coach before planning this possession!
    this.runOpponentCoachAdaptation();

    const offTactics = isUserOff ? this.userTactics : this.oppTactics;
    const defTactics = isUserDef ? this.userTactics : this.oppTactics;

    const offenseOrder = sortLineupSlots(this.getLineup(offSide));
    const defenseOrder = sortLineupSlots(this.getLineup(defSide));
    const isClutch = this.quarter >= 4 && this.clockSec <= 240 && Math.abs(this.homeScore - this.awayScore) <= 8;

    const offComps = offenseOrder.map((p) => {
      const b = this.boxMap.get(p.id)!;
      return getEffectiveComposites(p, b.energy, b.pf, this.quarter, b.mildKnock, isClutch);
    });
    const defComps = defenseOrder.map((p) => {
      const b = this.boxMap.get(p.id)!;
      return getEffectiveComposites(p, b.energy, b.pf, this.quarter, b.mildKnock, isClutch);
    });

    const defense: DefenseScheme = defTactics.defenseScheme;

    const isManualCustom = Boolean(isUserOff && this.queuedCustomPlay);
    const isManualAto = Boolean(isManualCustom && this.queuedCustomIsAto);
    let customPlay: CustomPlay | null = isManualCustom ? this.queuedCustomPlay : null;
    if (isManualCustom) {
      this.queuedCustomPlay = null;
      this.queuedCustomIsAto = false;
    }

    // AI Press-Breaker response: if user presses AI, AI specifically looks for Press Breaker sets!
    const aiRunningPressBreaker = !isUserOff && defense === 'press';

    const baseFastChance =
      this.nextStartTrigger === 'off_rebound'
        ? 0
        : this.nextStartTrigger === 'steal'
          ? 0.65
          : (offTactics.pace === 'fast' ? 0.27 : offTactics.pace === 'slow' ? 0.06 : 0.14) +
            (isUserOff && this.activeTalkBonus === 'pace_push' && this.talkBonusPossessions > 0 ? 0.14 : 0);
    const fastChance =
      defTactics.reboundFocus === 'crash_glass'
        ? clamp(baseFastChance + 0.13, 0, 0.85)
        : defTactics.reboundFocus === 'protect_transition'
          ? baseFastChance * 0.28
          : baseFastChance;
    const wantsFastBreak = !customPlay && this.rng.chance(fastChance);

    // Step 1: Pick desired shooter FIRST with realistic NBA usage curve + symmetric coaching options + hot hand!
    const shooterWeights = offComps.map((c, i) => {
      let w = Math.pow(Math.max(0.08, c.usageWeight), 0.56);
      const p = offenseOrder[i];
      const b = this.boxMap.get(p.id)!;
      if (b.hotCold === 'hot') w *= 1.32;
      if (b.hotCold === 'cold') w *= 0.85;
      if (p.id === offTactics.primaryOptionId) {
        w *= offTactics.offenseSystem === 'iso_star' ? 2.15 : 1.55;
        if (isUserOff && this.activeTalkBonus === 'feed_star' && this.talkBonusPossessions > 0) w *= 1.35;
      } else if (p.id === offTactics.secondaryOptionId) {
        w *= 1.28;
      }
      if (p.id === defTactics.doubleTeamTargetId) w *= 0.48;
      return w;
    });
    const desiredShooterSlot = offenseOrder.indexOf(this.rng.weightedPick(offenseOrder, shooterWeights));

    // Step 2: Select built-in play weighted strongly toward desiredShooterSlot + offense system + defense counters!
    if (!customPlay && !wantsFastBreak && BUILTIN_CUSTOM_PLAYS.length > 0 && this.rng.chance(0.72)) {
      const prevId = this.lastBuiltinIdBySide[offSide];
      const candidates = BUILTIN_CUSTOM_PLAYS.filter((p) => p.id !== prevId);
      const weights = candidates.map((p) => {
        let w = 1.0;
        if (p.shooterSlot === desiredShooterSlot) w *= 5.2;
        if (p.counters?.includes(defense)) w *= aiRunningPressBreaker ? 4.2 : 2.2;
        if (isClutch && p.category === 'ATO & Son Top') w *= 2.0;
        const sys = offTactics.offenseSystem;
        if (sys === 'pnr_heavy' && p.category === 'PnR & Ball-Screen') w *= 2.6;
        else if (sys === 'motion' && p.category === 'Şutör & Hareketli') w *= 2.6;
        else if (sys === 'five_out' && (p.category === 'Şutör & Hareketli' || p.id.includes('five-out') || p.id.includes('spread'))) w *= 2.4;
        else if (sys === 'post_up' && (p.category === 'Alan Kırıcı & Sistem' || p.id.includes('post'))) w *= 2.4;
        else if (sys === 'iso_star' && (p.category === 'ATO & Son Top' || p.id.includes('iso'))) w *= 2.5;
        return w;
      });
      customPlay = this.rng.weightedPick(candidates, weights);
      this.lastBuiltinIdBySide[offSide] = customPlay.id;
    }

    const shooterSlot = customPlay
      ? clamp(customPlay.shooterSlot, 0, offenseOrder.length - 1)
      : desiredShooterSlot;

    const shooter = offenseOrder[shooterSlot];
    const isDoubleTeamed = shooter.id === defTactics.doubleTeamTargetId;

    let defenderSlot = shooterSlot;
    let isStopperMatchup = false;
    if (defTactics.stopperDefenderId && shooter.id === defTactics.stopperTargetId) {
      const stopIdx = defenseOrder.findIndex((p) => p.id === defTactics.stopperDefenderId);
      if (stopIdx >= 0) {
        defenderSlot = stopIdx;
        isStopperMatchup = true;
      }
    }

    const sComp = offComps[shooterSlot];
    const dComp = defComps[defenderSlot];
    const teamInteriorDef = Math.max(...defComps.map((c) => c.interiorDef));
    const teamSteal = defComps.reduce((a, b) => a + b.stealRate, 0) / 5;

    let shotZone: ShotZone;
    if (customPlay) {
      const lastStep = customPlay.steps[customPlay.steps.length - 1];
      const rawPt = lastStep.coords[shooterSlot] ?? { x: 80, y: 25 };
      const pt = offSide === 'home' ? rawPt : { x: COURT_W - rawPt.x, y: COURT_H - rawPt.y };
      const hoop = getAttackHoop(offSide);
      const distRim = Math.hypot(pt.x - hoop.x, pt.y - hoop.y);
      if (isOutsideThreePointArc(pt, offSide)) {
        shotZone = (offSide === 'home' ? pt.x >= 80 : pt.x <= 14) ? 'corner3' : 'top3';
      } else if (distRim <= 8.5) shotZone = 'rim';
      else if (distRim <= 13.5) shotZone = 'floater';
      else shotZone = 'mid';
    } else {
      const t = shooter.tendencies;
      const zw: Record<ShotZone, number> = {
        rim: t.cut + t.transition + t.pnrRoller * 0.8 + shooter.stats.dunk * 0.25,
        floater: t.pnrHandler * 0.5 + t.iso * 0.4 + shooter.stats.floater * 0.2,
        mid: t.iso * 0.5 + t.offScreen * 0.35 + shooter.stats.midRange * 0.25,
        post: t.postUp * 1.4 + (shooter.pos === 'C' || shooter.pos === 'PF' ? 14 : 2),
        corner3: t.spotUp * 0.9 + shooter.stats.cornerThree * 0.2,
        top3: t.pnrHandler * 0.5 + t.offScreen * 0.7 + t.spotUp * 0.4 + shooter.stats.topThree * 0.2,
      };
      switch (offTactics.offenseSystem) {
        case 'five_out':
          zw.corner3 *= 2.4;
          zw.top3 *= 2.2;
          zw.post *= 0.25;
          break;
        case 'post_up':
          zw.post *= 3.2;
          zw.rim *= 1.6;
          zw.top3 *= 0.5;
          break;
        case 'pnr_heavy':
          zw.rim *= 1.9;
          zw.floater *= 1.8;
          zw.corner3 *= 1.4;
          break;
        case 'motion':
          zw.corner3 *= 1.8;
          zw.mid *= 1.4;
          zw.rim *= 1.3;
          break;
        case 'iso_star':
          zw.mid *= 1.7;
          zw.rim *= 1.5;
          zw.top3 *= 1.4;
          break;
      }
      if (defense === 'zone_23') {
        zw.corner3 *= 1.7;
        zw.top3 *= 1.5;
        zw.rim *= 0.6;
      } else if (defense === 'drop') {
        zw.mid *= 1.6;
        zw.top3 *= 1.4;
        zw.rim *= 0.65;
      }
      const zones: ShotZone[] = ['rim', 'floater', 'mid', 'post', 'corner3', 'top3'];
      shotZone = this.rng.weightedPick(zones, zones.map((z) => zw[z]));
    }

    // === PICK FROM 12 DIVERSE NBA SETS WITH ANTI-REPETITION MEMORY! ===
    let play: PlayType;
    let playLabel: string;
    let coreSteps: ChoreoStep[];

    if (customPlay) {
      play = 'custom';
      playLabel = isManualCustom ? `📐 ${customPlay.name}` : customPlay.name;
      const mirror = (c: Vec2): Vec2 => (offSide === 'home' ? { x: c.x, y: c.y } : { x: COURT_W - c.x, y: COURT_H - c.y });
      coreSteps = customPlay.steps.map((s) => ({
        duration: s.duration,
        phaseLabel: s.phaseLabel,
        targets: s.coords.map(mirror) as [Vec2, Vec2, Vec2, Vec2, Vec2],
        ballSlot: s.ballSlot,
        screenerSlots:
          s.screenerSlots && s.screenerSlots.length > 0
            ? s.screenerSlots
            : s.screenerSlot !== undefined
              ? [s.screenerSlot]
              : undefined,
      }));
    } else {
      if (wantsFastBreak) {
        play = 'fast_break';
      } else {
        const sysPools: Record<CoachTactics['offenseSystem'], PlayType[]> = {
          pnr_heavy: ['pnr', 'side_pnr', 'spain_pnr', 'horns', 'drive_kick'],
          five_out: ['five_out', 'drive_kick', 'elevator', 'dho_weave', 'side_pnr'],
          motion: ['princeton_cut', 'flex_offense', 'dho_weave', 'elevator', 'horns', 'five_out'],
          post_up: ['post_iso', 'princeton_cut', 'flex_offense', 'horns'],
          iso_star: ['drive_kick', 'side_pnr', 'pnr', 'five_out', 'post_iso'],
        };
        const pool = sysPools[offTactics.offenseSystem];
        // Anti-repetition: avoid calling the exact same play twice in a row!
        const prevPlay = this.lastPlayBySide[offSide];
        const filtered = pool.filter((p) => p !== prevPlay);
        play = this.rng.pick(filtered.length > 0 ? filtered : pool);
      }

      this.lastPlayBySide[offSide] = play;
      playLabel = PLAY_LABELS[play];
      const lmSteps = buildPlaySteps(play, shooterSlot, shotZone);
      coreSteps = lmSteps.map((s) => ({
        duration: s.duration,
        phaseLabel: s.phaseLabel,
        isTransition: s.isTransition,
        targets: s.targets.map((lm) => getLandmark(lm, offSide)) as [Vec2, Vec2, Vec2, Vec2, Vec2],
        ballSlot: s.ballSlot,
        screenerSlots:
          s.screenerSlots && s.screenerSlots.length > 0
            ? s.screenerSlots
            : s.screenerSlot !== undefined
              ? [s.screenerSlot]
              : undefined,
      }));
    }

    // === PREPEND AUTHENTIC CONTINUITY INTRO STEP (BASELINE INBOUND / OUTLET PASS / OFF-REBOUND RESET!) ===
    const steps: ChoreoStep[] = [];
    const firstCore = coreSteps[0];

    if (this.nextStartTrigger === 'off_rebound') {
      // Ball stays RIGHT in the attacking half-court — NO cross-court teleport!
      playLabel = `2. Şans • ${playLabel}`;
      const rebSlot = Math.max(0, offenseOrder.findIndex((p) => p.id === this.nextStartCarrierId));
      steps.push({
        duration: 0.72,
        phaseLabel: 'Hücum Ribaundu — Reset',
        targets: firstCore.targets,
        ballSlot: rebSlot,
      });
      steps.push(...coreSteps.slice(-2));
    } else if (this.nextStartTrigger === 'baseline_inbound') {
      // REAL BASELINE INBOUND PASS from defensive baseline (x=1.8 / 92.2) to PG (x=14 / 80)!
      const inboundTargets: [Vec2, Vec2, Vec2, Vec2, Vec2] = [
        getLandmark('inboundRecv', offSide),
        getLandmark('backcourt', offSide),
        getLandmark('slotL', offSide),
        getLandmark('slotR', offSide),
        getLandmark('inboundBase', offSide),
      ];
      steps.push({
        duration: 0.78,
        phaseLabel: 'Kenardan Başlatma',
        isTransition: true,
        targets: inboundTargets,
        ballSlot: 0, // Ball flies cleanly from inbounder (slot 4) to PG (slot 0)!
      });
      if (!firstCore.isTransition) {
        steps.push({
          duration: 1.05,
          phaseLabel: 'Hücuma Geçiş',
          isTransition: true,
          targets: firstCore.targets,
          ballSlot: firstCore.ballSlot,
        });
      }
      steps.push(...coreSteps);
    } else if (this.nextStartTrigger === 'def_rebound') {
      // REAL OUTLET PASS from the actual Rebounder to the PG before pushing upcourt!
      const outletTargets: [Vec2, Vec2, Vec2, Vec2, Vec2] = [
        getLandmark('backcourt', offSide),
        getLandmark('slotL', offSide),
        getLandmark('slotR', offSide),
        getLandmark('top', offSide),
        getLandmark('inboundRecv', offSide),
      ];
      steps.push({
        duration: 0.72,
        phaseLabel: 'Ribaund & Çıkış Pası',
        isTransition: true,
        targets: outletTargets,
        ballSlot: 0, // Rebounder throws crisp outlet pass to PG!
      });
      if (!firstCore.isTransition) {
        steps.push({
          duration: 1.0,
          phaseLabel: 'Hücuma Geçiş',
          isTransition: true,
          targets: firstCore.targets,
          ballSlot: firstCore.ballSlot,
        });
      }
      steps.push(...coreSteps);
    } else {
      // Tip-off or steal: push directly into transition
      if (!firstCore.isTransition) {
        steps.push({
          duration: 1.05,
          phaseLabel: this.nextStartTrigger === 'steal' ? 'Top Çalma — Kontra!' : 'Hücuma Geçiş',
          isTransition: true,
          targets: firstCore.targets,
          ballSlot: firstCore.ballSlot,
        });
      }
      steps.push(...coreSteps);
    }

    // Assister — credit the ACTUAL last passer in the play choreography (never a random teammate!)
    let assisterSlot: number | null = null;
    let actualPasserSlot: number | null = null;
    for (let sIdx = steps.length - 1; sIdx >= 0; sIdx--) {
      if (steps[sIdx].ballSlot !== shooterSlot && !steps[sIdx].isTransition) {
        actualPasserSlot = steps[sIdx].ballSlot;
        break;
      }
    }
    const assistProb =
      actualPasserSlot !== null
        ? 0.78
        : shotZone === 'corner3'
          ? 0.72
          : isUserOff && this.userTactics.offenseSystem === 'motion'
            ? 0.68
            : 0.42;
    if (this.rng.chance(assistProb)) {
      if (actualPasserSlot !== null && actualPasserSlot >= 0 && actualPasserSlot < offenseOrder.length) {
        assisterSlot = actualPasserSlot;
      } else {
        const assistCandidates = offenseOrder
          .map((_p, idx) => ({ idx, w: Math.pow(Math.max(0.2, offComps[idx].playmaking), 3.0) }))
          .filter((x) => x.idx !== shooterSlot);
        if (assistCandidates.length > 0) {
          assisterSlot = this.rng.weightedPick(
            assistCandidates.map((x) => x.idx),
            assistCandidates.map((x) => x.w),
          );
        }
      }
    }

    // === TRUE UNIFIED TACTIC CORE (2D <-> QuickSim IDENTICAL MATH!) ===
    const isThree = shotZone === 'corner3' || shotZone === 'top3';
    const isPnRAction =
      play === 'pnr' ||
      play === 'side_pnr' ||
      play === 'spain_pnr' ||
      play === 'dho_weave' ||
      customPlay?.category === 'PnR & Ball-Screen';

    if (isUserOff && isPnRAction) {
      this.observedUserPnrCount++;
    }

    const offProfile = buildRosterTacticProfile(offenseOrder);
    const defProfile = buildRosterTacticProfile(defenseOrder);
    const sharedImpact = computeTacticImpact(offTactics, defTactics, offProfile, defProfile);

    let tacticalMod = zoneFgModFor(sharedImpact, shotZone);
    if (defense === 'press' && aiRunningPressBreaker) {
      tacticalMod += 0.015;
    }

    let manualPlayOverused = false;
    if (customPlay) {
      if (isManualCustom) {
        // GLOBAL Manual-Play Rhythm Budget (closes 32-play cycling cheese!)
        const prevCallsSame = this.manualPlayCalls.get(customPlay.id) ?? 0;
        const callNumSame = prevCallsSame + 1;
        this.manualPlayCalls.set(customPlay.id, callNumSame);

        // Keep only manual calls within the last 10 possessions
        this.recentManualCallPossessions = this.recentManualCallPossessions.filter(
          (pIdx) => this.possessionCount - pIdx <= 10,
        );
        const recentGlobalCalls = this.recentManualCallPossessions.length;
        this.recentManualCallPossessions.push(this.possessionCount);

        const countersDef = Boolean(customPlay.counters?.includes(defense));

        if (isManualAto) {
          // True After-Timeout (ATO) drawn play gets real coaching execution lift!
          tacticalMod += 0.042 + (countersDef ? 0.035 : 0);
        } else if (callNumSame >= 4 || recentGlobalCalls >= 4) {
          // Cycling plays non-stop OR spamming the same play makes the offense predictable!
          tacticalMod -= 0.032;
          manualPlayOverused = true;
        } else if (recentGlobalCalls <= 1 && callNumSame <= 2) {
          // Well-timed situational play call (at most ~1 per 5-6 possessions)
          tacticalMod += 0.022 + (countersDef ? 0.032 : 0);
        } else {
          // Calling plays every couple possessions: NO free FG% boost, only counter fit!
          tacticalMod += countersDef ? 0.018 : 0;
        }
      } else if (customPlay.counters?.includes(defense)) {
        tacticalMod += 0.028;
      }
    }

    // Double-Team suppresses trapped star (open teammates already get real 2D distance bonus in resolveLiveReadAndReact — ZERO double-stacking!)
    if (defTactics.doubleTeamTargetId && isDoubleTeamed) {
      tacticalMod -= 0.135;
    }

    // Stopper defender lockdown impact!
    if (isStopperMatchup) {
      tacticalMod -= 0.055;
    }

    // REAL Momentum impact (±3.6% shooting swing — calling a Timeout to break a run genuinely matters!)
    const momForOff = offSide === 'home' ? this.momentum : -this.momentum;
    const momNorm = clamp(momForOff / 100, -1, 1);
    tacticalMod += momNorm * 0.036;

    const sBox = this.boxMap.get(shooter.id)!;
    if (sBox.hotCold === 'hot') tacticalMod += 0.05;
    if (sBox.hotCold === 'cold') tacticalMod -= 0.042;
    if (this.talkBonusPossessions > 0) {
      if (isUserOff && (this.activeTalkBonus === 'calm' || this.activeTalkBonus === 'feed_star')) tacticalMod += 0.042;
      if (isUserDef && this.activeTalkBonus === 'defense_intensity') tacticalMod -= 0.05;
    }

    // REAL Home-Court Advantage, SHARED Chemistry & Player Morale (2D <-> QuickSim exact parity!)
    const homeEdge = offSide === 'home' ? 0.014 : -0.01;
    const teamChem = offSide === 'home' ? (this.config.homeChemistry ?? 75) : (this.config.awayChemistry ?? 75);
    const chemMod = computeSharedChemistryFgMod(teamChem);
    const chemTovMod = computeSharedChemistryTovMod(teamChem);
    const shooterMorale = this.config.playerMoraleMap?.[shooter.id] ?? 75;
    const moraleMod = ((clamp(shooterMorale, 0, 100) - 75) / 100) * 0.045;

    const transitionMod = play === 'fast_break' ? sharedImpact.oppTransitionFgMod : 0;
    const baseTacticalMod = tacticalMod + transitionMod + homeEdge + chemMod + moraleMod;

    const shotQuality: 'open' | 'contested' | 'heavy' =
      isDoubleTeamed || baseTacticalMod <= -0.06 ? 'heavy' : baseTacticalMod >= 0.04 ? 'open' : 'contested';

    const tovProb = clamp(
      0.122 +
        (teamSteal - sComp.ballSecurity) * 0.14 +
        sharedImpact.tovMod -
        (defense === 'press' && aiRunningPressBreaker ? 0.016 : 0) +
        (isDoubleTeamed ? 0.065 : 0) +
        (isStopperMatchup ? 0.025 : 0) -
        momNorm * 0.015 +
        chemTovMod,
      0.06,
      0.30,
    );

    let outcome: PlannedCoachPossession['outcome'] = 'miss';
    let isSteal = false;
    let isBlock = false;
    let isAndOne = false;
    let isIntentionalFoul = false;
    let isFoulUpThree = false;
    let isShotClockViolation = false;
    let points = 0;
    let ftResults: boolean[] = [];

    const defQuarterFouls = defSide === 'home' ? this.homeQuarterFouls : this.awayQuarterFouls;
    const bonusThreshold = this.quarter > 4 ? 3 : 4; // 5th foul in regulation (4th in OT) triggers Bonus!
    const inBonusAfterThisFoul = defQuarterFouls >= bonusThreshold || (this.clockSec <= 120 && defQuarterFouls >= 1);

    const defLead = defSide === 'home' ? this.homeScore - this.awayScore : this.awayScore - this.homeScore;
    const triggerFoulUpThree =
      defTactics.foulUpThree && this.quarter >= 4 && this.clockSec <= 35 && defLead === 3;
    const triggerIntentionalFoul = defTactics.intentionalFoul;

    // Non-shooting floor foul (realistic NBA reach-in / off-ball fouls -> drives authentic ~19 PF/team & Bonus!)
    const floorFoulProb = clamp(0.055 + (defense === 'press' ? 0.055 : 0) + (isStopperMatchup ? 0.02 : 0), 0.03, 0.14);

    if (triggerFoulUpThree || triggerIntentionalFoul) {
      isFoulUpThree = triggerFoulUpThree;
      isIntentionalFoul = !triggerFoulUpThree;
      if (inBonusAfterThisFoul) {
        outcome = 'foul_ft';
        ftResults = [this.rng.chance(shooter.freeThrow / 100), this.rng.chance(shooter.freeThrow / 100)];
      } else {
        // Real NBA "Foul to Give" — team isn't in Bonus yet, stops clock & forces side inbound!
        outcome = 'foul_floor';
      }
      if (steps.length > 2) {
        steps.splice(2);
      }
    } else if (this.rng.chance(floorFoulProb)) {
      if (inBonusAfterThisFoul) {
        outcome = 'foul_ft';
        ftResults = [this.rng.chance(shooter.freeThrow / 100), this.rng.chance(shooter.freeThrow / 100)];
      } else {
        outcome = 'foul_floor';
      }
      if (steps.length > 3) {
        steps.splice(3);
      }
    } else if (this.rng.chance(tovProb)) {
      outcome = 'turnover';
      const stalledDefense = !wantsFastBreak && (defense === 'switch' || defense === 'zone_23' || isStopperMatchup || isDoubleTeamed);
      if (stalledDefense && this.rng.chance(0.14)) {
        isShotClockViolation = true;
        isSteal = false;
      } else {
        isSteal = this.rng.chance(defense === 'press' ? 0.68 : 0.56);
      }
    } else {
      const foulProb = clamp(
        (isThree ? 0.025 : 0.195) + (sComp.foulDraw - 0.68) * 0.12 + sharedImpact.defFoulMod,
        0.015,
        0.34,
      );

      let baseMake: number;
      if (shotZone === 'rim') baseMake = 0.605 + (sComp.rimFinish - teamInteriorDef) * 0.24;
      else if (shotZone === 'floater') baseMake = 0.445 + (sComp.floater - teamInteriorDef) * 0.22;
      else if (shotZone === 'mid') baseMake = 0.425 + (sComp.midRange - dComp.perimeterDef) * 0.22;
      else if (shotZone === 'post') baseMake = 0.485 + (sComp.post - dComp.interiorDef) * 0.24;
      else if (shotZone === 'corner3') baseMake = 0.35 + (sComp.threePt - dComp.perimeterDef) * 0.2;
      else baseMake = 0.32 + (sComp.threePt - dComp.perimeterDef) * 0.2;

      const makeProb = clamp(baseMake + baseTacticalMod, 0.14, 0.84);
      const blockProb = isThree ? 0.008 : clamp(0.055 + (teamInteriorDef - 0.65) * 0.13 + sharedImpact.blkMod, 0.02, 0.2);

      if (this.rng.chance(foulProb)) {
        if (this.rng.chance(makeProb * 0.34)) {
          outcome = 'make';
          isAndOne = true;
          points = isThree ? 3 : 2;
          ftResults = [this.rng.chance(shooter.freeThrow / 100)];
        } else {
          outcome = 'foul_ft';
          const count = isThree ? 3 : 2;
          for (let f = 0; f < count; f++) ftResults.push(this.rng.chance(shooter.freeThrow / 100));
        }
      } else if (this.rng.chance(blockProb)) {
        outcome = 'miss';
        isBlock = true;
      } else if (this.rng.chance(makeProb)) {
        outcome = 'make';
        points = isThree ? 3 : 2;
      } else {
        outcome = 'miss';
      }
    }

    const lastFtMissed = ftResults.length > 0 && !ftResults[ftResults.length - 1];
    const needsReb = outcome === 'miss' || lastFtMissed;
    let offRebound = false;
    let rebounderId = defenseOrder[4]?.id ?? defenseOrder[0].id;
    if (needsReb) {
      const oRebRate = clamp(0.23 + sharedImpact.offRebMod, 0.12, 0.36);
      offRebound = this.rng.chance(oRebRate);
      const rebPool = offRebound ? offenseOrder : defenseOrder;
      const rebComps = offRebound ? offComps : defComps;
      rebounderId = this.rng.weightedPick(rebPool, rebComps.map((c) => Math.pow(c.rebounding, 2.2))).id;
    }

    const paceDelta = offTactics.pace === 'fast' ? -2.5 : offTactics.pace === 'slow' ? 3.5 : 0;
    const rawClock =
      isShotClockViolation
        ? Math.min(24, this.nextStartTrigger === 'off_rebound' ? 14 : 24)
        : isIntentionalFoul || isFoulUpThree
          ? this.rng.int(2, 3)
          : outcome === 'foul_floor'
            ? this.rng.int(4, 7)
            : this.nextStartTrigger === 'off_rebound'
              ? this.rng.int(6, 10)
              : play === 'fast_break'
                ? this.rng.int(7, 10)
                : clamp(this.rng.int(13, 18) + paceDelta, 10, 22);

    return {
      offenseSide: offSide,
      play,
      playLabel,
      defense,
      offenseOrder,
      defenseOrder,
      steps,
      shooterSlot,
      assisterSlot,
      defenderSlot,
      shotZone,
      shotQuality,
      outcome,
      isSteal,
      isBlock,
      isAndOne,
      isIntentionalFoul,
      isFoulUpThree,
      isShotClockViolation,
      manualPlayOverused,
      baseTacticalMod,
      isClutch,
      points,
      ftResults,
      offRebound,
      rebounderId,
      gameClockCost: Math.min(rawClock, Math.max(1, this.clockSec)),
      isDoubleTeamed,
    };
  }

  /**
   * Commits field-goal/turnover/foul outcome.
   * Returns `true` if a live 2D Free-Throw sequence was entered (so caller shouldn't jump to 'post'!).
   */
  private commitPossessionOutcome(plan: PlannedCoachPossession, shotOrigin: Vec2, isLiveView: boolean): boolean {
    this.possessionCount++;

    const offSide = plan.offenseSide;
    const defSide: TeamSide = offSide === 'home' ? 'away' : 'home';
    const isUserOff = offSide === this.config.userSide;
    const isUserDef = !isUserOff;

    // Talk bonus only decrements on the side it actually applies to (real 6 offensive / 6 defensive possessions!)
    if (this.talkBonusPossessions > 0 && this.activeTalkBonus) {
      const isDefTalk = this.activeTalkBonus === 'defense_intensity';
      if ((isDefTalk && isUserDef) || (!isDefTalk && isUserOff)) {
        this.talkBonusPossessions--;
      }
    }

    // Cool down manual play overuse memory gradually every 8 possessions
    if (this.possessionCount % 8 === 0 && this.manualPlayCalls.size > 0) {
      for (const [k, v] of this.manualPlayCalls.entries()) {
        if (v <= 1) this.manualPlayCalls.delete(k);
        else this.manualPlayCalls.set(k, v - 1);
      }
    }

    const offTeamStats = offSide === 'home' ? this.homeStats : this.awayStats;
    const defTeamStats = defSide === 'home' ? this.homeStats : this.awayStats;

    const shooter = plan.offenseOrder[plan.shooterSlot];
    const assister = plan.assisterSlot !== null ? plan.offenseOrder[plan.assisterSlot] : null;
    const defender = plan.defenseOrder[plan.defenderSlot] ?? plan.defenseOrder[0];

    const sBox = this.boxMap.get(shooter.id)!;
    const dBox = this.boxMap.get(defender.id)!;
    const isThree = plan.shotZone === 'corner3' || plan.shotZone === 'top3';
    const isPaint = plan.shotZone === 'rim' || plan.shotZone === 'floater' || plan.shotZone === 'post';

    this.updateMinutesAndEnergy(plan.gameClockCost);

    const addDefensiveFoul = () => {
      dBox.pf += 1;
      defTeamStats.pf += 1;
      if (defSide === 'home') this.homeQuarterFouls += 1;
      else this.awayQuarterFouls += 1;

      // Small authentic chance of a mild knock on hard contact (unless ironMan!)
      if (!sBox.mildKnock && !hasBadge(shooter, 'ironMan') && this.rng.chance(0.018)) {
        sBox.mildKnock = true;
        this.pushFeed('info', `🤕 ${shooter.shortName} sert temasta hafif darbe aldı (devre arasına kadar etki edebilir).`, offSide, isUserOff);
      }

      // Immediate 6-foul Foul-Out (even when autoSubs is off!)
      if (dBox.pf >= 6) {
        this.enforceFoulOut(defSide, defender.id);
      }
    };

    if (plan.manualPlayOverused && isUserOff) {
      this.pushFeed('coach', `⚠️ Rakip savunma "${plan.playLabel}" setini ezberledi! Farklı bir sete geç.`, offSide, true);
    }

    const recordShot = (made: boolean) => {
      this.shotSeq++;
      const cx = offSide === 'home' ? clamp(shotOrigin.x, 48, 92) : clamp(COURT_W - shotOrigin.x, 48, 92);
      const cy = offSide === 'home' ? clamp(shotOrigin.y, 1.5, 48.5) : clamp(COURT_H - shotOrigin.y, 1.5, 48.5);
      this.shots.push({
        id: `sh-${this.shotSeq}`,
        teamSide: offSide,
        playerId: shooter.id,
        shortName: shooter.shortName,
        x: cx,
        y: cy,
        made,
        isThree,
        quality: plan.shotQuality,
        quarter: this.quarter,
      });

      if (made) {
        sBox.recentStreak = sBox.recentStreak > 0 ? sBox.recentStreak + 1 : 1;
        sBox.hotCold = sBox.recentStreak >= 3 ? 'hot' : 'normal';
      } else {
        sBox.recentStreak = sBox.recentStreak < 0 ? sBox.recentStreak - 1 : -1;
        sBox.hotCold = sBox.recentStreak <= -4 ? 'cold' : 'normal';
      }
    };

    const shiftMomentum = (side: TeamSide, delta: number) => {
      this.momentum = clamp(this.momentum + (side === 'home' ? delta : -delta), -100, 100);
    };

    const qualLabel =
      plan.shotQuality === 'open' ? 'Açık Şut' : plan.shotQuality === 'heavy' ? 'Sıkıştırma Altında' : 'Savunmalı';

    const startLiveFreeThrows = (isAndOne: boolean) => {
      // Dead-ball whistle -> execute pending subs cleanly before lining up (keeping fouled shooter on floor!)
      this.flushPendingSubs(shooter.id);
      const curOffOrder = sortLineupSlots(this.getLineup(offSide));
      const curDefOrder = sortLineupSlots(this.getLineup(defSide));
      const curShooterSlot = Math.max(0, curOffOrder.findIndex((p) => p.id === shooter.id));
      const form = getFreeThrowFormation(offSide, curShooterSlot);

      // On missed final FT, rebounder MUST come from the lane-block slots right beside the basket!
      const rebLineup = plan.offRebound ? curOffOrder : curDefOrder;
      const laneCandidates = rebLineup.filter((_p, idx) =>
        plan.offRebound ? idx !== curShooterSlot && idx >= 2 : idx >= 2,
      );
      const ftRebounder =
        laneCandidates.length > 0
          ? this.rng.weightedPick(
              laneCandidates,
              laneCandidates.map((p) => Math.max(10, p.stats.rebounding)),
            )
          : rebLineup[4] ?? rebLineup[0];

      this.ftState = {
        offenseSide: offSide,
        playName: plan.playLabel,
        shooterId: shooter.id,
        shooterSlot: curShooterSlot,
        results: plan.ftResults,
        currentIdx: 0,
        subPhase: 'setup',
        elapsed: 0,
        offTargets: form.offTargets,
        defTargets: form.defTargets,
        shooterPos: form.shooterPos,
        hoop: getAttackHoop(offSide),
        offReboundOnMiss: plan.offRebound,
        rebounderId: ftRebounder.id,
        isAndOne,
      };
      this.planPhase = 'freethrow';
      this.calloutText = isAndOne
        ? 'FAUL VE SAYI! +1 SA'
        : plan.isFoulUpThree
          ? '🧠 3 ÖNDEYKEN TAKTİK FAUL'
          : plan.isIntentionalFoul
            ? '⏱️ KASITLI FAUL (BONUS)'
            : `FAUL • ${plan.ftResults.length} SERBEST ATIŞ`;
      this.calloutSide = offSide;
      this.ball.inFlight = false;
      this.ball.isShot = false;
      this.ball.trail = [];
    };

    if (plan.outcome === 'turnover') {
      this.recordPlayStat(offSide, plan.playLabel, { possessions: 1, turnovers: 1 });
      sBox.tov += 1;
      offTeamStats.tov += 1;
      if (plan.isShotClockViolation) {
        shiftMomentum(defSide, 11);
        this.calloutText = '⏱️ 24 SN İHLALİ!';
        this.calloutSide = defSide;
        this.nextStartTrigger = 'baseline_inbound';
        this.nextStartCarrierId = null;
        this.pushFeed('turnover', `⏱️ 24 SANİYE İHLALİ! Savunma hücumu tamamen kilitledi, top ${this.getTeam(defSide).abbrev}’ye geçti.`, defSide, true);
      } else if (plan.isSteal) {
        dBox.stl += 1;
        defTeamStats.stl += 1;
        shiftMomentum(defSide, 12);
        this.calloutText = 'TOP ÇALMA!';
        this.calloutSide = defSide;
        this.nextStartTrigger = 'steal';
        this.nextStartCarrierId = defender.id;
        this.pushFeed('turnover', `🛡️ ${defender.shortName} pası kesti! (${shooter.shortName} top kaybı)`, defSide, defSide === this.config.userSide);
      } else {
        shiftMomentum(defSide, 7);
        this.calloutText = 'TOP KAYBI';
        this.calloutSide = offSide;
        this.nextStartTrigger = 'baseline_inbound';
        this.nextStartCarrierId = null;
        this.pushFeed('turnover', `${shooter.shortName} baskı altında topu kaybetti.`, offSide, false);
      }
      this.offenseSide = defSide;
    } else if (plan.outcome === 'foul_floor') {
      // Non-shooting floor foul BEFORE Bonus -> clock stops, offense retains ball (Foul to Give!)
      addDefensiveFoul();
      const qFouls = defSide === 'home' ? this.homeQuarterFouls : this.awayQuarterFouls;
      const bonusLeft = Math.max(0, (this.quarter > 4 ? 4 : 5) - qFouls);
      this.calloutText = plan.isFoulUpThree || plan.isIntentionalFoul ? 'FAUL HAKKI (KENARDAN)' : `YER FAULÜ (${qFouls}. Takım Faulü)`;
      this.calloutSide = offSide;
      this.pushFeed(
        'foul',
        `Düdük! ${defender.shortName} yer faulü yaptı (${dBox.pf}. faul • Bonus’a ${bonusLeft} faul kaldı) — ${this.getTeam(offSide).abbrev} hücumu yeniliyor.`,
        offSide,
        Boolean(plan.isIntentionalFoul || plan.isFoulUpThree),
      );
      this.flushPendingSubs();
      this.offenseSide = offSide;
      this.nextStartTrigger = 'off_rebound'; // Keeps ball in frontcourt with 14s reset!
      this.nextStartCarrierId = shooter.id;
    } else if (plan.outcome === 'foul_ft') {
      addDefensiveFoul();
      const qFouls = defSide === 'home' ? this.homeQuarterFouls : this.awayQuarterFouls;
      const bonusTag = qFouls >= (this.quarter > 4 ? 4 : 5) ? ' [BONUS]' : '';
      const foulMsg = plan.isFoulUpThree
        ? `🧠 3 ÖNDEYKEN FAUL${bonusTag}! ${defender.shortName} üçlük şansı vermeden faul yaptı — ${shooter.shortName} ${plan.ftResults.length} serbest atış atacak.`
        : plan.isIntentionalFoul
          ? `⏱️ KASITLI FAUL${bonusTag}! ${defender.shortName} saati durdurmak için faul yaptı — ${shooter.shortName} ${plan.ftResults.length} serbest atış.`
          : `Faul düdüğü (${defender.shortName}, ${dBox.pf}. faul${bonusTag})! ${shooter.shortName} ${plan.ftResults.length} serbest atış için çizgiye geliyor.`;
      this.pushFeed('foul', foulMsg, offSide, offSide === this.config.userSide || Boolean(plan.isIntentionalFoul || plan.isFoulUpThree));

      if (isLiveView && plan.ftResults.length > 0) {
        this.recordPlayStat(offSide, plan.playLabel, { possessions: 1, foulsDrawn: 1 });
        startLiveFreeThrows(false);
        return true;
      }

      // Fast-sim path (identical FT math)
      const ftMade = plan.ftResults.filter(Boolean).length;
      this.recordPlayStat(offSide, plan.playLabel, { possessions: 1, points: ftMade, foulsDrawn: 1 });
      sBox.fta += plan.ftResults.length;
      sBox.ftm += ftMade;
      sBox.pts += ftMade;
      offTeamStats.fta += plan.ftResults.length;
      offTeamStats.ftm += ftMade;
      if (offSide === 'home') this.homeScore += ftMade;
      else this.awayScore += ftMade;
      this.applyPlusMinus(offSide, ftMade);

      const lastMade = plan.ftResults[plan.ftResults.length - 1];
      if (!lastMade) {
        const rBox = this.boxMap.get(plan.rebounderId);
        if (rBox) rBox.reb += 1;
        (plan.offRebound ? offTeamStats : defTeamStats).reb += 1;
        if (plan.offRebound) offTeamStats.offReb += 1;
        this.offenseSide = plan.offRebound ? offSide : defSide;
        this.nextStartTrigger = plan.offRebound ? 'off_rebound' : 'def_rebound';
        this.nextStartCarrierId = plan.rebounderId;
      } else {
        this.offenseSide = defSide;
        this.nextStartTrigger = 'baseline_inbound';
        this.nextStartCarrierId = null;
      }
    } else if (plan.outcome === 'make') {
      recordShot(true);
      sBox.fga += 1;
      sBox.fgm += 1;
      offTeamStats.fga += 1;
      offTeamStats.fgm += 1;
      if (isThree) {
        sBox.tpa += 1;
        sBox.tpm += 1;
        offTeamStats.tpa += 1;
        offTeamStats.tpm += 1;
      }
      if (isPaint) offTeamStats.paintPts += 2;
      if (plan.play === 'fast_break') offTeamStats.fastBreakPts += plan.points;
      sBox.pts += plan.points;
      if (offSide === 'home') this.homeScore += plan.points;
      else this.awayScore += plan.points;
      this.applyPlusMinus(offSide, plan.points);
      shiftMomentum(offSide, isThree ? 11 : 7);

      if (assister) {
        this.boxMap.get(assister.id)!.ast += 1;
        offTeamStats.ast += 1;
      }

      const customTag = plan.play === 'custom' ? `[${plan.playLabel}] ` : '';
      const rrTag = plan.isReadReact ? '👀 [Read&React] ' : '';
      const astStr = assister ? ` • Ast: ${assister.shortName}` : '';

      if (plan.isAndOne) {
        addDefensiveFoul();
        this.pushFeed(
          'score',
          `${rrTag}${customTag}💥 FAUL VE SAYI! ${shooter.shortName} temasa rağmen bitirdi (${qualLabel}${astStr}) — 1 ek serbest atış!`,
          offSide,
          offSide === this.config.userSide,
        );
        if (isLiveView && plan.ftResults.length > 0) {
          this.recordPlayStat(offSide, plan.playLabel, {
            possessions: 1,
            points: plan.points,
            fgm: 1,
            fga: 1,
            foulsDrawn: 1,
          });
          startLiveFreeThrows(true);
          return true;
        }
        // Fast-sim And-One FT
        const madeBonus = plan.ftResults[0] ? 1 : 0;
        this.recordPlayStat(offSide, plan.playLabel, {
          possessions: 1,
          points: plan.points + madeBonus,
          fgm: 1,
          fga: 1,
          foulsDrawn: 1,
        });
        sBox.fta += 1;
        sBox.ftm += madeBonus;
        sBox.pts += madeBonus;
        offTeamStats.fta += 1;
        offTeamStats.ftm += madeBonus;
        if (offSide === 'home') this.homeScore += madeBonus;
        else this.awayScore += madeBonus;
      } else {
        this.recordPlayStat(offSide, plan.playLabel, { possessions: 1, points: plan.points, fgm: 1, fga: 1 });
        this.calloutText = plan.isReadReact ? (isThree ? '👀 READ & REACT +3!' : '👀 READ & REACT +2!') : isThree ? `+3 ÜÇLÜK!` : `+2 SAYI`;
        this.calloutSide = offSide;
        this.pushFeed(
          'score',
          `${rrTag}${customTag}${isThree ? '🎯' : '🏀'} ${shooter.shortName} ${isThree ? 'üçlüğü soktu' : isPaint ? 'boyalı alandan bitirdi' : 'orta mesafeyi buldu'} (${qualLabel}${astStr})`,
          offSide,
          offSide === this.config.userSide,
        );
      }

      this.offenseSide = defSide;
      this.nextStartTrigger = 'baseline_inbound';
      this.nextStartCarrierId = null;
    } else {
      this.recordPlayStat(offSide, plan.playLabel, { possessions: 1, fga: 1 });
      recordShot(false);
      sBox.fga += 1;
      offTeamStats.fga += 1;
      if (isThree) {
        sBox.tpa += 1;
        offTeamStats.tpa += 1;
      }

      // Note: plan.rebounderId was already locked cleanly at release in resolveLiveReadAndReact!
      const rBox = this.boxMap.get(plan.rebounderId);
      if (rBox) rBox.reb += 1;
      (plan.offRebound ? offTeamStats : defTeamStats).reb += 1;
      if (plan.offRebound) offTeamStats.offReb += 1;

      if (plan.isBlock) {
        dBox.blk += 1;
        defTeamStats.blk += 1;
        shiftMomentum(defSide, 14);
        this.calloutText = 'BLOK!';
        this.calloutSide = defSide;
        this.pushFeed('miss', `🚫 BLOK! ${defender.shortName}, ${shooter.shortName}’in şutunu havada kesti! Rib: ${rBox?.shortName ?? ''}`, defSide, defSide === this.config.userSide);
      } else {
        shiftMomentum(defSide, 3);
        this.calloutText = plan.offRebound ? 'HÜCUM RİBAUNDU' : 'RİBAUND';
        this.calloutSide = plan.offRebound ? offSide : defSide;
        this.pushFeed('miss', `${shooter.shortName} ${isThree ? 'üçlükte' : 'şutta'} isabet bulamadı (${qualLabel}). Rib: ${rBox?.shortName ?? ''}.`, offSide, false);
      }

      this.offenseSide = plan.offRebound ? offSide : defSide;
      this.nextStartTrigger = plan.offRebound ? 'off_rebound' : 'def_rebound';
      this.nextStartCarrierId = plan.rebounderId;
    }

    if (this.clockSec <= 0.1) {
      this.handleEndOfQuarter();
      return false;
    }

    if (this.possessionCount % 5 === 0 && this.nextStartTrigger === 'baseline_inbound') {
      this.runAutoSubstitutions();
    }
    return false;
  }

  /** Immediately removes a player who commits their 6th personal foul (NBA Foul-Out rule) */
  private enforceFoulOut(side: TeamSide, fouledOutId: string): void {
    const lineup = this.getLineup(side);
    if (!lineup.some((p) => p.id === fouledOutId)) return;
    const roster = side === 'home' ? this.homeRoster : this.awayRoster;
    const onCourtIds = new Set(lineup.map((p) => p.id));
    const replacement = roster
      .filter((p) => !onCourtIds.has(p.id) && (this.boxMap.get(p.id)?.pf ?? 0) < 6)
      .sort((a, b) => b.ovr - a.ovr)[0];
    if (!replacement) return;

    const fouledOutPlayer = this.playerMap.get(fouledOutId);
    const nextLineup = sortLineupSlots(lineup.map((p) => (p.id === fouledOutId ? replacement : p)));
    this.setLineup(side, nextLineup);
    this.syncOnCourtFlags();
    this.initDotsForCurrentLineups();

    this.pushFeed(
      'foul',
      `🚨 6 FAUL — OYUN DIŞI! ${fouledOutPlayer?.shortName ?? ''} 6. faulünü aldı ve kenara geliyor → ${replacement.shortName} oyuna girdi.`,
      side,
      true,
    );
  }

  private updateMinutesAndEnergy(sec: number): void {
    const activeIds = new Set([...this.homeOnCourt.map((p) => p.id), ...this.awayOnCourt.map((p) => p.id)]);
    for (const [id, b] of this.boxMap.entries()) {
      if (activeIds.has(id)) {
        b.minSec += sec;
        const p = this.playerMap.get(id)!;
        const staminaScale = 1.25 - (p.stats.stamina / 100) * 0.45;
        const ironManMult = hasBadge(p, 'ironMan') ? 0.75 : 1.0;
        const isUserTeam = p.teamId === this.getTeam(this.config.userSide).id;
        const teamTac = isUserTeam ? this.userTactics : this.oppTactics;
        const pressMult = teamTac.defenseScheme === 'press' ? 1.42 : 1.0;
        const paceMult = teamTac.pace === 'fast' ? 1.18 : 1.0;
        b.energy = clamp(b.energy - (sec / 30) * 1.5 * staminaScale * ironManMult * pressMult * paceMult, 15, 100);
      } else {
        b.energy = clamp(b.energy + (sec / 24) * 3.1, 15, 100);
      }
    }
    for (const d of this.dots) d.energy = this.boxMap.get(d.playerId)?.energy ?? 100;
  }

  private applyPlusMinus(scoringSide: TeamSide, pts: number): void {
    if (pts <= 0) return;
    if (scoringSide === this.config.userSide) this.userRunPts += pts;
    else this.userRunPts = 0;
    for (const p of this.homeOnCourt) this.boxMap.get(p.id)!.plusMinus += scoringSide === 'home' ? pts : -pts;
    for (const p of this.awayOnCourt) this.boxMap.get(p.id)!.plusMinus += scoringSide === 'away' ? pts : -pts;
  }

  private runAutoSubstitutions(): void {
    const oppSide: TeamSide = this.config.userSide === 'home' ? 'away' : 'home';
    this.setLineup(oppSide, this.pickBestLineup(oppSide, false));
    if (this.userTactics.autoSubs) {
      this.setLineup(this.config.userSide, this.pickBestLineup(this.config.userSide, false));
    }
    this.syncOnCourtFlags();
    this.initDotsForCurrentLineups();
  }

  private handleEndOfQuarter(): void {
    this.flushPendingSubs();
    this.nextStartTrigger = 'baseline_inbound';
    this.nextStartCarrierId = null;
    this.homeQuarterFouls = 0;
    this.awayQuarterFouls = 0;

    if (this.quarter === 2) {
      this.pushFeed('info', `⏱️ DEVRE ARASI! ${this.config.homeTeam.abbrev} ${this.homeScore} - ${this.awayScore} ${this.config.awayTeam.abbrev}`, undefined, true);
      this.quarter = 3;
      this.clockSec = 720;
      this.shotClockSec = 24;
      this.manualPlayCalls.clear();
      for (const b of this.boxMap.values()) {
        b.energy = clamp(b.energy + 22, 30, 100);
        b.mildKnock = false;
      }
      this.status = 'halftime';
      this.runAutoSubstitutions();
      return;
    }

    if (this.quarter < 4) {
      this.pushFeed('info', `⏱️ ${this.quarter}. Çeyrek Sonu: ${this.config.homeTeam.abbrev} ${this.homeScore} - ${this.awayScore} ${this.config.awayTeam.abbrev}`, undefined, false);
      this.quarter++;
      this.clockSec = 720;
      this.shotClockSec = 24;
      for (const b of this.boxMap.values()) b.energy = clamp(b.energy + 12, 20, 100);
      this.runAutoSubstitutions();
      return;
    }

    if (this.homeScore === this.awayScore) {
      this.quarter++;
      this.clockSec = 300;
      this.shotClockSec = 24;
      this.pushFeed('info', `🔥 UZATMA! Skor ${this.homeScore}-${this.awayScore} eşit!`, undefined, true);
      this.runAutoSubstitutions();
      return;
    }

    this.status = 'finished';
    const winner = this.homeScore > this.awayScore ? this.config.homeTeam : this.config.awayTeam;
    this.pushFeed('info', `🏁 MAÇ SONU! ${winner.fullName} kazandı (${this.homeScore}-${this.awayScore}).`, this.homeScore > this.awayScore ? 'home' : 'away', true);
  }

  private pushFeed(kind: FeedKind, text: string, teamSide: TeamSide | undefined, isUserInvolved: boolean): void {
    this.feedSeq++;
    this.feed.unshift({
      id: `pbp-${this.feedSeq}`,
      quarter: this.quarter,
      clockStr: formatClock(this.clockSec),
      teamSide,
      kind,
      text,
      isUserInvolved,
      scoreHome: this.homeScore,
      scoreAway: this.awayScore,
    });
    if (this.feed.length > 90) this.feed.length = 90;
  }
}
