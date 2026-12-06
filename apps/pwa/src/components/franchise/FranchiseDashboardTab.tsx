import { useMemo, useState } from 'react';
import {
  buildOwnerExpectation,
  formatSeasonDate,
  getNextUserGame,
  getSortedConferenceStandings,
  getTeamCapSummary,
  getTeamChemistry,
  getUserGameToday,
  INJURY_TIER_META,
  TRAINING_FOCUS_META,
  type FranchisePlayer,
  type FranchiseState,
  type InboxAction,
  type ScheduledGame,
} from '@nba-rpg/sim-core';
import { Calendar, FastForward, Mail, Play, Trophy, Zap } from 'lucide-react';
import { PlayerAvatar } from '../PlayerAvatar';
import { TeamCrest } from '../TeamCrest';

interface FranchiseDashboardTabProps {
  state: FranchiseState;
  onPlayLiveGame: (game: ScheduledGame) => void;
  onQuickSimGame: (game: ScheduledGame) => void;
  onSimToNextGame: () => void;
  onSimDays: (days: number) => void;
  onSimMilestone: (target: 'trade_deadline' | 'postseason' | 'offseason') => void;
  onResolveInbox: (itemId: string, action: InboxAction) => string;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
  onGoToTab: (tab: 'roster' | 'schedule' | 'standings' | 'trade' | 'offseason') => void;
}

export function FranchiseDashboardTab({
  state,
  onPlayLiveGame,
  onQuickSimGame,
  onSimToNextGame,
  onSimDays,
  onSimMilestone,
  onResolveInbox,
  onInspectPlayer,
  onGoToTab,
}: FranchiseDashboardTabProps) {
  const [newsFilter, setNewsFilter] = useState<'all' | 'team' | 'moves'>('all');
  const [inboxFeedback, setInboxFeedback] = useState<string | null>(null);

  const userTeam = state.teams.find((t) => t.id === state.userTeamId)!;
  const userStanding = state.standings[state.userTeamId];
  const confStandings = useMemo(
    () => getSortedConferenceStandings(state, userTeam.conference),
    [state, userTeam.conference],
  );
  const myRank = confStandings.find((s) => s.teamId === state.userTeamId)?.rank ?? 1;

  const userGameToday = getUserGameToday(state);
  const nextUserGame = userGameToday ?? getNextUserGame(state);
  const oppTeam = useMemo(() => {
    if (!nextUserGame) return null;
    const oppId = nextUserGame.homeTeamId === state.userTeamId ? nextUserGame.awayTeamId : nextUserGame.homeTeamId;
    return state.teams.find((t) => t.id === oppId) ?? null;
  }, [nextUserGame, state.teams, state.userTeamId]);

  const userRoster = useMemo(
    () => state.players.filter((p) => p.teamId === state.userTeamId).sort((a, b) => b.ovr - a.ovr),
    [state.players, state.userTeamId],
  );
  const oppRoster = useMemo(
    () => (oppTeam ? state.players.filter((p) => p.teamId === oppTeam.id).sort((a, b) => b.ovr - a.ovr) : []),
    [state.players, oppTeam],
  );

  const chemistry = getTeamChemistry(state, state.userTeamId);
  const cap = getTeamCapSummary(state, state.userTeamId);
  const injuredPlayers = userRoster.filter((p) => p.injury !== null);

  const teamLeaders = useMemo(() => {
    const withStats = userRoster
      .map((p) => ({ p, st: state.playerStats[p.id] }))
      .filter((x) => x.st && x.st.gp > 0);
    if (withStats.length === 0) return null;
    const topPts = [...withStats].sort((a, b) => b.st!.pts / b.st!.gp - a.st!.pts / a.st!.gp)[0];
    const topReb = [...withStats].sort((a, b) => b.st!.reb / b.st!.gp - a.st!.reb / a.st!.gp)[0];
    const topAst = [...withStats].sort((a, b) => b.st!.ast / b.st!.gp - a.st!.ast / a.st!.gp)[0];
    return { topPts, topReb, topAst };
  }, [userRoster, state.playerStats]);

  const filteredNews = useMemo(() => {
    return state.news.filter((n) => {
      if (newsFilter === 'team') return n.teamIds?.includes(state.userTeamId) || n.important;
      if (newsFilter === 'moves') return n.category === 'trade' || n.category === 'injury' || n.category === 'fa' || n.category === 'draft';
      return true;
    });
  }, [state.news, newsFilter, state.userTeamId]);

  const isOffseason =
    state.phase === 'offseason_awards' ||
    state.phase === 'offseason_draft' ||
    state.phase === 'offseason_free_agency';

  const avgHealthyTop5 = (roster: FranchisePlayer[]) => {
    const h = roster.filter((p) => !p.injury).slice(0, 5);
    return Math.round(h.reduce((s, p) => s + p.ovr, 0) / Math.max(1, h.length));
  };

  return (
    <div className="fr-tab-grid">
      {/* LEFT COLUMN: Next Matchup Hero + Sim Controls + Team Leaders */}
      <div className="fr-col-main">
        {isOffseason ? (
          <section className="section-card fr-hero-card">
            <div className="section-head">
              <h2 className="section-title">🏆 Sezon Arası Dönemi Aktif</h2>
              <span className="season-tag">{state.seasonYear + 1} Yaz Dönemi</span>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
              {state.phase === 'offseason_awards'
                ? 'Sezon ödülleri ve oyuncu gelişim/emeklilik raporu hazır! İnceleyip NBA Draft Odasına geçebilirsin.'
                : state.phase === 'offseason_draft'
                  ? 'NBA Draft Odası açık! Genç yıldız adaylarını seçerek kadronu geleceğe taşı.'
                  : 'Free Agency pazarı açık! Kontratı biten yıldızlarla imzala ve yeni 82 maçlık sezona başla.'}
            </p>
            <button type="button" className="cta-primary" onClick={() => onGoToTab('offseason')}>
              <Trophy size={16} />
              Sezon Arası Merkezine Git
            </button>
          </section>
        ) : nextUserGame && oppTeam ? (
          <section className="section-card fr-hero-card">
            <div className="section-head">
              <h2 className="section-title">
                {userGameToday ? '🔥 BUGÜNKÜ MAÇIN' : '📅 SIRADAKİ MAÇIN'}
                {nextUserGame.stage === 'playin' ? ' • PLAY-IN' : nextUserGame.stage === 'playoff' ? ` • PLAYOFF MAÇ ${nextUserGame.gameNum}` : ''}
              </h2>
              <span className="season-tag">
                {nextUserGame.dateStr} ({nextUserGame.homeTeamId === state.userTeamId ? 'EV' : 'DEPLASMAN'})
              </span>
            </div>

            <div
              className="fr-matchup-banner"
              style={
                {
                  '--home-c': userTeam.primaryColor,
                  '--away-c': oppTeam.primaryColor,
                } as React.CSSProperties
              }
            >
              <div className="fr-matchup-side">
                <TeamCrest
                  abbrev={userTeam.abbrev}
                  primaryColor={userTeam.primaryColor}
                  secondaryColor={userTeam.secondaryColor}
                  size="lg"
                />
                <div>
                  <div className="fr-matchup-name">{userTeam.fullName}</div>
                  <div className="fr-matchup-sub">
                    {userStanding.wins}G – {userStanding.losses}M (#{myRank} {userTeam.conference === 'East' ? 'Doğu' : 'Batı'})
                  </div>
                </div>
              </div>
              <div className="fr-vs-badge">VS</div>
              <div className="fr-matchup-side right">
                <div style={{ textAlign: 'right' }}>
                  <div className="fr-matchup-name">{oppTeam.fullName}</div>
                  <div className="fr-matchup-sub">
                    {state.standings[oppTeam.id]?.wins ?? 0}G – {state.standings[oppTeam.id]?.losses ?? 0}M
                  </div>
                </div>
                <TeamCrest
                  abbrev={oppTeam.abbrev}
                  primaryColor={oppTeam.primaryColor}
                  secondaryColor={oppTeam.secondaryColor}
                  size="lg"
                />
              </div>
            </div>

            {/* ESPN Broadcast Tale-of-the-Tape Comparison Bars */}
            {(() => {
              const calcOff = (r: FranchisePlayer[]) => {
                const h = r.filter((p) => !p.injury).slice(0, 5);
                return Math.round(
                  h.reduce((s, p) => s + (p.stats.topThree + p.stats.midRange + p.stats.layup + p.stats.offensiveIQ) / 4, 0) /
                    Math.max(1, h.length),
                );
              };
              const calcDef = (r: FranchisePlayer[]) => {
                const h = r.filter((p) => !p.injury).slice(0, 5);
                return Math.round(
                  h.reduce((s, p) => s + (p.stats.perimeterDefense + p.stats.interiorDefense + p.stats.defensiveIQ + p.stats.rebounding) / 4, 0) /
                    Math.max(1, h.length),
                );
              };
              const rows = [
                { label: 'İLK 5 OVR', left: avgHealthyTop5(userRoster), right: avgHealthyTop5(oppRoster) },
                { label: 'HÜCUM', left: calcOff(userRoster), right: calcOff(oppRoster) },
                { label: 'SAVUNMA', left: calcDef(userRoster), right: calcDef(oppRoster) },
              ];
              return (
                <div className="fr-tape-grid">
                  {rows.map((row) => (
                    <div key={row.label} className="fr-tape-row">
                      <span className={`mono fr-tape-val ${row.left >= row.right ? 'lead' : ''}`}>{row.left}</span>
                      <div className="fr-tape-bar left">
                        <div style={{ width: `${row.left}%`, background: userTeam.primaryColor }} />
                      </div>
                      <span className="fr-tape-lbl">{row.label}</span>
                      <div className="fr-tape-bar right">
                        <div style={{ width: `${row.right}%`, background: oppTeam.primaryColor }} />
                      </div>
                      <span className={`mono fr-tape-val ${row.right >= row.left ? 'lead' : ''}`}>{row.right}</span>
                    </div>
                  ))}
                </div>
              );
            })()}

            {/* Opponent top threat & injury mini-brief */}
            <div className="fr-brief-strip">
              <span>
                🎯 Rakip Yıldızlar:{' '}
                {oppRoster
                  .filter((p) => !p.injury)
                  .slice(0, 2)
                  .map((p) => `${p.shortName} (${p.ovr})`)
                  .join(', ')}
              </span>
              {oppRoster.some((p) => p.injury) && (
                <span style={{ color: 'var(--accent-gold)' }}>
                  🏥 Rakip Sakat: {oppRoster.filter((p) => p.injury).map((p) => p.shortName).slice(0, 2).join(', ')}
                </span>
              )}
            </div>

            <div className="fr-action-row">
              {userGameToday ? (
                <>
                  <button type="button" className="cta-primary" onClick={() => onPlayLiveGame(userGameToday)}>
                    <Play size={16} fill="currentColor" />
                    Canlı 2D Maça Çık (FM)
                  </button>
                  <button type="button" className="cta-secondary" onClick={() => onQuickSimGame(userGameToday)}>
                    <Zap size={16} />
                    Hızlı Simüle Et
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="cta-primary" onClick={onSimToNextGame}>
                    <FastForward size={16} />
                    Maç Gününe İlerle ({nextUserGame.dateStr})
                  </button>
                  <button type="button" className="cta-secondary" onClick={() => onSimDays(7)}>
                    <Calendar size={15} />
                    1 Hafta Simüle
                  </button>
                </>
              )}
            </div>
          </section>
        ) : (
          <section className="section-card fr-hero-card">
            <div className="section-head">
              <h2 className="section-title">
                {state.phase === 'play_in' ? '🏆 Play-In Turnuvası Devam Ediyor' : '🏆 NBA Playoffları Devam Ediyor'}
              </h2>
              <span className="season-tag">{formatSeasonDate(state.seasonYear, state.currentDay)}</span>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
              Takımının şu an planlanmış aktif serisi yok veya sıradaki tur bekleniyor. Playoffları simüle edip Sezon Arası (Draft &amp; Free Agency) dönemine geçebilirsin.
            </p>
            <div className="fr-action-row">
              <button type="button" className="cta-primary" onClick={() => onSimMilestone('offseason')}>
                <FastForward size={16} />
                Playoffları Bitir &amp; Sezon Arasına Geç
              </button>
              <button type="button" className="cta-secondary" onClick={() => onGoToTab('schedule')}>
                Playoff Ağacını Gör
              </button>
            </div>
          </section>
        )}

        {/* FM-style GM Inbox Decision Cards */}
        {(() => {
          const allInbox = state.inbox ?? [];
          const pendingInbox = allInbox.filter((x) => !x.resolved);
          const recentResolved = allInbox.filter((x) => x.resolved).slice(0, 2);
          if (pendingInbox.length === 0 && recentResolved.length === 0 && !inboxFeedback) return null;
          const handleAction = (id: string, action: InboxAction) => {
            const msg = onResolveInbox(id, action);
            setInboxFeedback(msg);
          };
          return (
            <section className="section-card fr-inbox-card">
              <div className="section-head">
                <h2 className="section-title">
                  <Mail size={16} /> GM Gelen Kutusu
                </h2>
                <span
                  className="season-tag"
                  style={pendingInbox.length > 0 ? { borderColor: 'var(--accent-orange)', color: 'var(--accent-orange)' } : undefined}
                >
                  {pendingInbox.length > 0 ? `${pendingInbox.length} Karar Bekliyor` : 'Güncel ✓'}
                </span>
              </div>

              {inboxFeedback && <div className="fr-alert-info">{inboxFeedback}</div>}

              <div className="fr-inbox-list">
                {pendingInbox.map((item) => (
                  <div key={item.id} className={`fr-inbox-item kind-${item.kind}`}>
                    <div className="fr-news-head">
                      <strong style={{ fontSize: 13 }}>{item.title}</strong>
                      <span className="fr-news-date">{item.dateStr}</span>
                    </div>
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {item.body}
                    </p>
                    <div className="fr-inbox-actions">
                      {item.kind === 'trade_offer' && (
                        <>
                          <button
                            type="button"
                            className="cta-primary"
                            style={{ padding: '6px 12px', fontSize: 11.5 }}
                            onClick={() => handleAction(item.id, 'accept_trade')}
                          >
                            ✓ Takası Kabul Et
                          </button>
                          <button
                            type="button"
                            className="modal-close-btn"
                            onClick={() => handleAction(item.id, 'decline_trade')}
                          >
                            Reddet
                          </button>
                        </>
                      )}
                      {item.kind === 'morale_talk' && (
                        <>
                          <button
                            type="button"
                            className="cta-primary"
                            style={{ padding: '6px 12px', fontSize: 11.5 }}
                            onClick={() => handleAction(item.id, 'promise_minutes')}
                          >
                            ⏱️ Dakika Sözü Ver (≥26 dk, +14 Moral)
                          </button>
                          <button
                            type="button"
                            className="cta-secondary"
                            style={{ padding: '6px 12px', fontSize: 11.5 }}
                            onClick={() => handleAction(item.id, 'tough_love')}
                          >
                            🛡️ Takım Önce Gelir (Takım +3 Moral)
                          </button>
                        </>
                      )}
                      {item.kind === 'injury_dilemma' && (
                        <>
                          <button
                            type="button"
                            className="cta-primary"
                            style={{ padding: '6px 12px', fontSize: 11.5 }}
                            onClick={() => handleAction(item.id, 'rest_injury')}
                          >
                            💚 Dinlendir &amp; Tam İyileştir (+6 Moral)
                          </button>
                          <button
                            type="button"
                            className="cta-secondary"
                            style={{ padding: '6px 12px', fontSize: 11.5 }}
                            onClick={() => handleAction(item.id, 'push_injury')}
                          >
                            💉 İğneyle Sahaya Sür (Bugün Oynar)
                          </button>
                        </>
                      )}
                      {item.kind === 'deadline_alert' && (
                        <>
                          <button
                            type="button"
                            className="cta-secondary"
                            style={{ padding: '6px 12px', fontSize: 11.5 }}
                            onClick={() => {
                              handleAction(item.id, 'dismiss');
                              onGoToTab('trade');
                            }}
                          >
                            Takas Makinesine Git →
                          </button>
                          <button
                            type="button"
                            className="modal-close-btn"
                            onClick={() => handleAction(item.id, 'dismiss')}
                          >
                            Anlaşıldı
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}

                {pendingInbox.length === 0 &&
                  recentResolved.map((item) => (
                    <div key={item.id} className="fr-inbox-item resolved">
                      <div className="fr-news-head">
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{item.title}</span>
                        <span className="fr-news-date">{item.resolutionNote}</span>
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          );
        })()}

        {/* Quick Season Sim Bar */}
        {!isOffseason && (
          <section className="section-card">
            <div className="section-head">
              <h2 className="section-title">⏩ Hızlı Takvim Kontrolleri</h2>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Gün {state.currentDay} / {state.totalRegularDays}
                {state.phase === 'regular_season' && state.currentDay <= state.tradeDeadlineDay
                  ? ` • Takas Son Günü: ${formatSeasonDate(state.seasonYear, state.tradeDeadlineDay)}`
                  : ''}
              </span>
            </div>
            <div className="fr-sim-btn-grid">
              <button type="button" className="fr-sim-chip" onClick={() => onSimDays(1)}>
                +1 Gün
              </button>
              <button type="button" className="fr-sim-chip" onClick={() => onSimDays(7)}>
                +1 Hafta
              </button>
              <button type="button" className="fr-sim-chip" onClick={() => onSimDays(30)}>
                +1 Ay
              </button>
              {state.phase === 'regular_season' && state.currentDay < state.tradeDeadlineDay && (
                <button type="button" className="fr-sim-chip gold" onClick={() => onSimMilestone('trade_deadline')}>
                  Takas Son Gününe
                </button>
              )}
              {state.phase === 'regular_season' && (
                <button type="button" className="fr-sim-chip orange" onClick={() => onSimMilestone('postseason')}>
                  Play-In / Playoff’a
                </button>
              )}
              <button type="button" className="fr-sim-chip" onClick={() => onSimMilestone('offseason')}>
                Sezon Sonuna (Draft)
              </button>
            </div>
          </section>
        )}

        {/* Team Season Leaders */}
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">⭐ Takım İstatistik Liderleri</h2>
            <button type="button" className="modal-close-btn" onClick={() => onGoToTab('standings')}>
              Lig Liderleri →
            </button>
          </div>
          {!teamLeaders ? (
            <div className="fr-empty-note">Henüz maç oynanmadı. İlk maçtan sonra sezon ortalamaları burada görünür.</div>
          ) : (
            <div className="fr-leaders-3">
              {[
                { label: 'Sayı Lideri', item: teamLeaders.topPts, val: `${(teamLeaders.topPts.st!.pts / teamLeaders.topPts.st!.gp).toFixed(1)} PPG` },
                { label: 'Ribaund Lideri', item: teamLeaders.topReb, val: `${(teamLeaders.topReb.st!.reb / teamLeaders.topReb.st!.gp).toFixed(1)} RPG` },
                { label: 'Asist Lideri', item: teamLeaders.topAst, val: `${(teamLeaders.topAst.st!.ast / teamLeaders.topAst.st!.gp).toFixed(1)} APG` },
              ].map((card) => (
                <button
                  key={card.label}
                  type="button"
                  className="fr-leader-card"
                  onClick={() => onInspectPlayer(card.item.p, userTeam.fullName)}
                >
                  <div className="fr-leader-row">
                    <PlayerAvatar
                      playerId={card.item.p.id}
                      name={card.item.p.name}
                      jersey={card.item.p.jersey}
                      ovr={card.item.p.ovr}
                      teamColor={userTeam.primaryColor}
                      size="md"
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span className="mini-stat-label">{card.label}</span>
                      <strong className="fr-leader-val">{card.val}</strong>
                      <span className="fr-leader-name">
                        #{card.item.p.jersey} {card.item.p.shortName} ({card.item.p.pos})
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Living League News Feed */}
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">📰 Yaşayan Lig Haberleri</h2>
            <div className="fr-pill-group">
              {(
                [
                  ['all', 'Tümü'],
                  ['team', 'Takımım'],
                  ['moves', 'Takas & Sakatlık'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`fr-pill-btn ${newsFilter === k ? 'active' : ''}`}
                  onClick={() => setNewsFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="fr-news-list">
            {filteredNews.slice(0, 18).map((n) => (
              <div key={n.id} className={`fr-news-item ${n.important ? 'important' : ''}`}>
                <div className="fr-news-head">
                  <span className="fr-news-title">{n.headline}</span>
                  <span className="fr-news-date">{n.dateStr}</span>
                </div>
                {n.detail && <div className="fr-news-detail">{n.detail}</div>}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: Owner Goals + Locker Room Chemistry + Injuries + Standings */}
      <div className="fr-col-side">
        {(() => {
          const owner = state.ownerExpectation ?? buildOwnerExpectation(state);
          const confColor =
            owner.confidence >= 70
              ? 'var(--accent-green)'
              : owner.confidence >= 45
                ? 'var(--accent-gold)'
                : 'var(--accent-red)';
          const confLabel =
            owner.confidence >= 75
              ? 'Koltuk Sağlam'
              : owner.confidence >= 50
                ? 'İstikrarlı'
                : owner.confidence >= 32
                  ? 'Baskı Artıyor'
                  : 'Koltuk Tehlikede!';
          const overTax = cap.luxuryTaxBillM > owner.maxLuxuryTaxM;
          const scoutsLeft = state.scoutingPointsLeft ?? 10;
          return (
            <section className="section-card fr-owner-card">
              <div className="section-head">
                <h2 className="section-title">🏛️ Kulüp Sahibi Hedefi</h2>
                <span className="fr-status-pill" style={{ color: confColor, borderColor: confColor }}>
                  %{owner.confidence} • {confLabel}
                </span>
              </div>

              <div className="fr-info-row">
                <span>Sezon Hedefi:</span>
                <strong>{owner.goalLabel}</strong>
              </div>
              <div className="fr-info-row">
                <span>Galibiyet İlerlemesi:</span>
                <strong className="mono">
                  {userStanding.wins} / {owner.targetWins} G
                </strong>
              </div>
              <div className="fr-info-row">
                <span>Lüks Vergisi Limiti:</span>
                <strong className="mono" style={{ color: overTax ? 'var(--accent-red)' : 'var(--accent-green)' }}>
                  ${cap.luxuryTaxBillM}M / ${owner.maxLuxuryTaxM}M {overTax ? '⚠️' : '✓'}
                </strong>
              </div>

              <div className="fr-owner-meter-wrap" title="Yönetim Güveni %20 ve altına düşerse sezon sonunda görevden alınırsın!">
                <div className="fr-cap-bar-track fr-owner-track">
                  <div className="fr-cap-bar-fill" style={{ width: `${owner.confidence}%`, background: confColor }} />
                  <div className="fr-owner-fire-line" />
                </div>
                <div className="fr-gm-meter-labels">
                  <span style={{ color: owner.confidence <= 25 ? '#fca5a5' : undefined }}>🚨 %20 Kovulma Sınırı</span>
                  <span>%100 Tam Güven</span>
                </div>
              </div>

              {owner.lastSeasonGrade && (
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Son Sezon Karnesi: <strong style={{ color: 'var(--accent-gold)' }}>{owner.lastSeasonGrade}</strong> — {owner.lastSeasonSummary}
                </div>
              )}

              <button
                type="button"
                className="cta-secondary"
                style={{ width: '100%', padding: '7px 10px', fontSize: 12 }}
                onClick={() => onGoToTab('offseason')}
              >
                🔍 {state.seasonYear + 1} Mock Draft &amp; Scouting ({scoutsLeft} Hak)
              </button>
            </section>
          );
        })()}

        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">🧠 Soyunma Odası &amp; Kulüp Durumu</h2>
            <span className="fr-status-pill" style={{ color: chemistry.color, borderColor: chemistry.color }}>
              {chemistry.label}
            </span>
          </div>

          <div className="mini-stats-strip">
            <div className="mini-stat">
              <span className="mini-stat-label">Takım Kimyası</span>
              <span className="mini-stat-val" style={{ color: chemistry.color }}>{chemistry.score}/100</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-label">Seri</span>
              <span
                className="mini-stat-val"
                style={{ color: userStanding.streak > 0 ? 'var(--accent-green)' : userStanding.streak < 0 ? 'var(--accent-red)' : 'var(--text-primary)' }}
              >
                {userStanding.streak > 0 ? `${userStanding.streak}G` : userStanding.streak < 0 ? `${Math.abs(userStanding.streak)}M` : '—'}
              </span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-label">Maaş Durumu</span>
              <span className="mini-stat-val" style={{ color: cap.statusColor, fontSize: 13 }}>{cap.statusLabel}</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-label">Toplam Maaş</span>
              <span className="mini-stat-val">${cap.payrollM}M</span>
            </div>
          </div>

          <div className="fr-info-row">
            <span>🏋️ Aktif Antrenman:</span>
            <strong>{TRAINING_FOCUS_META[state.trainingFocus].label}</strong>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="modal-close-btn" style={{ flex: 1 }} onClick={() => onGoToTab('roster')}>
              Kadro &amp; Antrenman
            </button>
            <button type="button" className="modal-close-btn" style={{ flex: 1 }} onClick={() => onGoToTab('trade')}>
              Takas &amp; Maaş
            </button>
          </div>
        </section>

        {/* Active Injuries Card */}
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">🏥 Sağlık Raporu ({injuredPlayers.length} Sakat)</h2>
          </div>
          {injuredPlayers.length === 0 ? (
            <div className="fr-empty-note" style={{ color: 'var(--accent-green)' }}>
              ✓ Tüm kadro sağlıklı ve maça hazır!
            </div>
          ) : (
            <div className="lobby-roster-list">
              {injuredPlayers.map((p) => {
                const meta = INJURY_TIER_META[p.injury!.tier];
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="lobby-player-btn"
                    onClick={() => onInspectPlayer(p, userTeam.fullName)}
                  >
                    <span className="fm-pos-tag">{p.pos}</span>
                    <div className="lobby-p-meta">
                      <span className="lobby-p-name">{p.name} ({p.ovr})</span>
                      <span className="lobby-p-sub" style={{ color: meta.color }}>
                        {p.injury!.name} • {p.injury!.daysRemaining} gün kaldı
                      </span>
                    </div>
                    <span className="fr-status-pill" style={{ color: meta.color, borderColor: meta.color, fontSize: 10 }}>
                      {meta.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Conference Top 8 Snapshot */}
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">
              📊 {userTeam.conference === 'East' ? 'Doğu' : 'Batı'} Konferansı Özeti
            </h2>
            <button type="button" className="modal-close-btn" onClick={() => onGoToTab('standings')}>
              Tümü
            </button>
          </div>
          <table className="fr-table compact">
            <thead>
              <tr>
                <th>#</th>
                <th>Takım</th>
                <th>G</th>
                <th>M</th>
                <th>GB</th>
              </tr>
            </thead>
            <tbody>
              {confStandings.slice(0, 10).map((s) => {
                const tm = state.teams.find((t) => t.id === s.teamId);
                const isMe = s.teamId === state.userTeamId;
                return (
                  <tr
                    key={s.teamId}
                    className={`${isMe ? 'fr-row-me' : ''} ${s.rank === 6 ? 'fr-cutline-po' : s.rank === 10 ? 'fr-cutline-pi' : ''}`}
                  >
                    <td>{s.rank}</td>
                    <td>
                      <strong>{tm?.abbrev}</strong> {tm?.name}
                    </td>
                    <td>{s.wins}</td>
                    <td>{s.losses}</td>
                    <td>{s.gb === 0 ? '—' : s.gb.toFixed(1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
