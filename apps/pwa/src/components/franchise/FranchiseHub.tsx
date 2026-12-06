import { useMemo, useState } from 'react';
import {
  formatSeasonDate,
  getSortedConferenceStandings,
  getUserGameToday,
  type CoachTactics,
  type FranchisePlayer,
  type FranchiseState,
  type InboxAction,
  type ScheduledGame,
  type TradePackage,
  type TrainingFocus,
} from '@nba-rpg/sim-core';
import {
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  Download,
  FastForward,
  LayoutDashboard,
  Play,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { exportFranchiseJson } from '../../storage/franchiseDb';
import { FranchiseDashboardTab } from './FranchiseDashboardTab';
import { FranchiseOffseasonTab } from './FranchiseOffseasonTab';
import { FranchiseRosterTab } from './FranchiseRosterTab';
import { FranchiseScheduleTab } from './FranchiseScheduleTab';
import { FranchiseStandingsTab } from './FranchiseStandingsTab';
import { FranchiseTradeTab } from './FranchiseTradeTab';
import { TeamCrest } from '../TeamCrest';

type HubTab = 'dashboard' | 'roster' | 'schedule' | 'standings' | 'trade' | 'offseason';

interface FranchiseHubProps {
  state: FranchiseState;
  playbookCount: number;
  onExitToStart: () => void;
  onPlayLiveGame: (game: ScheduledGame) => void;
  onQuickSimGame: (game: ScheduledGame) => void;
  onSimToNextGame: () => void;
  onSimDays: (days: number) => void;
  onSimMilestone: (target: 'trade_deadline' | 'postseason' | 'offseason') => void;
  onResolveInbox: (itemId: string, action: InboxAction) => string;
  onToggleStarter: (playerId: string) => void;
  onChangeTraining: (focus: TrainingFocus) => void;
  onChangeTactics: (next: Partial<CoachTactics>) => void;
  onChangeMinutes: (playerId: string, minutes: number) => void;
  onAutoBalanceMinutes: () => void;
  onToggleLoadManagement: () => void;
  onWaivePlayer: (playerId: string) => string;
  onExecuteTrade: (partnerTeamId: string, userOffers: TradePackage, partnerOffers: TradePackage) => void;
  onStartDraft: () => void;
  onDraftSelect: (prospectId?: string) => void;
  onSimDraft: (stopAtUser: boolean) => void;
  onScoutProspect: (prospectId: string) => string;
  onEnterFreeAgency: () => void;
  onOfferFreeAgent: (playerId: string, salaryM: number, years: number) => string;
  onAdvanceFaDay: () => void;
  onStartNextSeason: () => void;
  onAcceptJobOffer: (teamId: string) => void;
  onOpenPlaybook: () => void;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
}

const PHASE_BADGE: Record<FranchiseState['phase'], string> = {
  regular_season: 'Normal Sezon',
  play_in: 'Play-In',
  playoffs: 'Playoff',
  offseason_awards: 'Ödüller & Gelişim',
  offseason_draft: 'NBA Draft',
  offseason_free_agency: 'Free Agency',
};

export function FranchiseHub(props: FranchiseHubProps) {
  const { state } = props;
  const isOffseason =
    state.phase === 'offseason_awards' ||
    state.phase === 'offseason_draft' ||
    state.phase === 'offseason_free_agency';

  const [tab, setTab] = useState<HubTab>(isOffseason ? 'offseason' : 'dashboard');
  const [boxGame, setBoxGame] = useState<ScheduledGame | null>(null);
  const [boxSide, setBoxSide] = useState<'home' | 'away'>('home');

  const userTeam = state.teams.find((t) => t.id === state.userTeamId)!;
  const userStanding = state.standings[state.userTeamId];
  const confStandings = useMemo(
    () => getSortedConferenceStandings(state, userTeam.conference),
    [state, userTeam.conference],
  );
  const myRank = confStandings.find((s) => s.teamId === state.userTeamId)?.rank ?? 1;
  const userGameToday = getUserGameToday(state);
  const seasonLabel = `${state.seasonYear}-${String((state.seasonYear + 1) % 100).padStart(2, '0')}`;
  const pendingInboxCount = (state.inbox ?? []).filter((x) => !x.resolved).length;

  const handleDownloadBackup = () => {
    const json = exportFranchiseJson(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nba-rpg-${userTeam.abbrev.toLowerCase()}-${seasonLabel}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{ id: HubTab; label: string; icon: React.ReactNode; highlight?: boolean; badge?: number }> = [
    { id: 'dashboard', label: 'Genel Bakış', icon: <LayoutDashboard size={15} />, badge: pendingInboxCount },
    { id: 'roster', label: 'Kadro & Taktik', icon: <Users size={15} /> },
    { id: 'schedule', label: 'Fikstür & Playoff', icon: <Calendar size={15} /> },
    { id: 'standings', label: 'Puan & Liderler', icon: <Trophy size={15} /> },
    { id: 'trade', label: 'Takas & Maaş', icon: <ArrowLeftRight size={15} /> },
    { id: 'offseason', label: 'Draft & Sezon Arası', icon: <Sparkles size={15} />, highlight: isOffseason },
  ];

  const boxHomeTeam = boxGame ? state.teams.find((t) => t.id === boxGame.homeTeamId) : null;
  const boxAwayTeam = boxGame ? state.teams.find((t) => t.id === boxGame.awayTeamId) : null;

  return (
    <div
      className="fr-hub-shell"
      style={{ '--team-accent': userTeam.primaryColor } as React.CSSProperties}
    >
      {/* Persistent Top Franchise Header */}
      <header className="fr-top-bar" style={{ borderBottomColor: userTeam.primaryColor }}>
        <div className="fr-top-left">
          <button type="button" className="fr-icon-btn" title="Kariyer Menüsüne Dön" onClick={props.onExitToStart}>
            <ArrowLeft size={16} />
          </button>
          <TeamCrest
            abbrev={userTeam.abbrev}
            primaryColor={userTeam.primaryColor}
            secondaryColor={userTeam.secondaryColor}
            size="md"
          />
          <div className="fr-top-title">
            <strong>{userTeam.fullName}</strong>
            <span>
              {seasonLabel} • {userStanding.wins}G–{userStanding.losses}M (#{myRank}{' '}
              {userTeam.conference === 'East' ? 'Doğu' : 'Batı'}) • {formatSeasonDate(state.seasonYear, state.currentDay)}
            </span>
          </div>
        </div>

        <div className="fr-top-right">
          <span className="season-tag">{PHASE_BADGE[state.phase]}</span>
          {!isOffseason &&
            (userGameToday ? (
              <button
                type="button"
                className="cta-primary"
                style={{ padding: '7px 12px', fontSize: 12 }}
                onClick={() => props.onPlayLiveGame(userGameToday)}
              >
                <Play size={13} fill="currentColor" />
                Bugünkü Maçı 2D Oyna
              </button>
            ) : (
              <button
                type="button"
                className="cta-primary"
                style={{ padding: '7px 12px', fontSize: 12 }}
                onClick={props.onSimToNextGame}
              >
                <FastForward size={13} />
                Sonraki Maça İlerle
              </button>
            ))}
          <button
            type="button"
            className="fr-icon-btn"
            title="Kariyer Yedeğini (.json) İndir"
            onClick={handleDownloadBackup}
          >
            <Download size={15} />
          </button>
        </div>
      </header>

      {/* Navigation Tabs Strip */}
      <nav className="fr-nav-strip" aria-label="Franchise Bölümleri">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`fr-nav-tab ${tab === item.id ? 'active' : ''} ${item.highlight ? 'pulse' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge && item.badge > 0 ? <span className="fr-nav-badge">{item.badge}</span> : null}
          </button>
        ))}
      </nav>

      {/* Scrollable Main Content */}
      <main className="fr-hub-scroll">
        <div key={tab} className="fr-tab-panel">
        {tab === 'dashboard' && (
          <FranchiseDashboardTab
            state={state}
            onPlayLiveGame={props.onPlayLiveGame}
            onQuickSimGame={props.onQuickSimGame}
            onSimToNextGame={props.onSimToNextGame}
            onSimDays={props.onSimDays}
            onSimMilestone={props.onSimMilestone}
            onResolveInbox={props.onResolveInbox}
            onInspectPlayer={props.onInspectPlayer}
            onGoToTab={(next) => setTab(next)}
          />
        )}

        {tab === 'roster' && (
          <FranchiseRosterTab
            state={state}
            playbookCount={props.playbookCount}
            onToggleStarter={props.onToggleStarter}
            onChangeTraining={props.onChangeTraining}
            onChangeTactics={props.onChangeTactics}
            onChangeMinutes={props.onChangeMinutes}
            onAutoBalanceMinutes={props.onAutoBalanceMinutes}
            onToggleLoadManagement={props.onToggleLoadManagement}
            onWaivePlayer={props.onWaivePlayer}
            onOpenPlaybook={props.onOpenPlaybook}
            onInspectPlayer={props.onInspectPlayer}
          />
        )}

        {tab === 'schedule' && (
          <FranchiseScheduleTab
            state={state}
            onPlayLiveGame={props.onPlayLiveGame}
            onQuickSimGame={props.onQuickSimGame}
            onOpenGameBox={(g) => {
              setBoxGame(g);
              setBoxSide(g.homeTeamId === state.userTeamId ? 'home' : 'away');
            }}
          />
        )}

        {tab === 'standings' && (
          <FranchiseStandingsTab state={state} onInspectPlayer={props.onInspectPlayer} />
        )}

        {tab === 'trade' && (
          <FranchiseTradeTab
            state={state}
            onExecuteTrade={props.onExecuteTrade}
            onInspectPlayer={props.onInspectPlayer}
          />
        )}

        {tab === 'offseason' && (
          <FranchiseOffseasonTab
            state={state}
            onStartDraft={props.onStartDraft}
            onDraftSelect={props.onDraftSelect}
            onSimDraft={props.onSimDraft}
            onScoutProspect={props.onScoutProspect}
            onEnterFreeAgency={props.onEnterFreeAgency}
            onOfferFreeAgent={props.onOfferFreeAgent}
            onAdvanceFaDay={props.onAdvanceFaDay}
            onStartNextSeason={() => {
              props.onStartNextSeason();
              setTab('dashboard');
            }}
            onAcceptJobOffer={props.onAcceptJobOffer}
            onInspectPlayer={props.onInspectPlayer}
          />
        )}
        </div>
      </main>

      {/* Completed Game Box Score Inspector Modal */}
      {boxGame && boxGame.box && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Maç Box Score">
          <div className="modal-card modal-wide">
            <div className="section-head">
              <h2 className="section-title">
                {boxGame.dateStr} • {boxHomeTeam?.abbrev} {boxGame.homeScore} – {boxGame.awayScore} {boxAwayTeam?.abbrev}
                {boxGame.playedLive ? ' (2D Canlı)' : ' (Hızlı Sim)'}
              </h2>
              <button type="button" className="modal-close-btn" onClick={() => setBoxGame(null)}>
                Kapat
              </button>
            </div>

            <div className="mode-tabs">
              <button
                type="button"
                className={`mode-tab ${boxSide === 'home' ? 'active' : ''}`}
                onClick={() => setBoxSide('home')}
              >
                {boxHomeTeam?.fullName} ({boxGame.homeScore})
              </button>
              <button
                type="button"
                className={`mode-tab ${boxSide === 'away' ? 'active' : ''}`}
                onClick={() => setBoxSide('away')}
              >
                {boxAwayTeam?.fullName} ({boxGame.awayScore})
              </button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="box-table">
                <thead>
                  <tr>
                    <th>Oyuncu</th>
                    <th>DK</th>
                    <th>SAY</th>
                    <th>RİB</th>
                    <th>AST</th>
                    <th>TÇ</th>
                    <th>BLK</th>
                    <th>ŞUT</th>
                    <th>3L</th>
                    <th>SA</th>
                    <th>+/-</th>
                  </tr>
                </thead>
                <tbody>
                  {(boxSide === 'home' ? boxGame.box.homeBox : boxGame.box.awayBox).map((r) => (
                    <tr key={r.playerId}>
                      <td>#{r.jersey} {r.shortName}</td>
                      <td>{Math.round(r.minSec / 60)}</td>
                      <td><strong>{r.pts}</strong></td>
                      <td>{r.reb}</td>
                      <td>{r.ast}</td>
                      <td>{r.stl}</td>
                      <td>{r.blk}</td>
                      <td>{r.fgm}/{r.fga}</td>
                      <td>{r.tpm}/{r.tpa}</td>
                      <td>{r.ftm}/{r.fta}</td>
                      <td>{r.plusMinus > 0 ? `+${r.plusMinus}` : r.plusMinus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
