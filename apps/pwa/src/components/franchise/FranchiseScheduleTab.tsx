import { useMemo, useState } from 'react';
import type { FranchiseState, PlayoffRound, ScheduledGame } from '@nba-rpg/sim-core';
import { Play, Zap } from 'lucide-react';
import { TeamCrest } from '../TeamCrest';

interface FranchiseScheduleTabProps {
  state: FranchiseState;
  onPlayLiveGame: (game: ScheduledGame) => void;
  onQuickSimGame: (game: ScheduledGame) => void;
  onOpenGameBox: (game: ScheduledGame) => void;
}

const ROUND_TITLES: Record<PlayoffRound, string> = {
  1: '1. Tur (Best-of-7)',
  2: 'Konferans Yarı Finalleri',
  3: 'Konferans Finalleri',
  4: '🏆 NBA FİNALİ',
};

export function FranchiseScheduleTab({
  state,
  onPlayLiveGame,
  onQuickSimGame,
  onOpenGameBox,
}: FranchiseScheduleTabProps) {
  const hasPostseason = state.playIn !== null || state.playoffSeries.length > 0;
  const [view, setView] = useState<'schedule' | 'bracket'>(
    state.phase === 'play_in' || state.phase === 'playoffs' ? 'bracket' : 'schedule',
  );
  const [filter, setFilter] = useState<'upcoming' | 'played' | 'all'>('upcoming');

  const teamMap = useMemo(() => new Map(state.teams.map((t) => [t.id, t])), [state.teams]);

  const userGames = useMemo(() => {
    return state.schedule
      .filter((g) => g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId)
      .filter((g) => (filter === 'upcoming' ? !g.played : filter === 'played' ? g.played : true));
  }, [state.schedule, state.userTeamId, filter]);

  const playedCount = state.schedule.filter(
    (g) => g.stage === 'regular' && g.played && (g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId),
  ).length;

  return (
    <div className="fr-stack">
      <div className="mode-tabs">
        <button
          type="button"
          className={`mode-tab ${view === 'schedule' ? 'active' : ''}`}
          onClick={() => setView('schedule')}
        >
          📅 82 Maçlık Fikstürüm ({playedCount}/82)
        </button>
        <button
          type="button"
          className={`mode-tab ${view === 'bracket' ? 'active' : ''}`}
          onClick={() => setView('bracket')}
        >
          🏆 Play-In &amp; Playoff Ağacı {hasPostseason ? '• AKTİF' : ''}
        </button>
      </div>

      {view === 'schedule' && (
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">Sezon Takvimi</h2>
            <div className="fr-pill-group">
              {(
                [
                  ['upcoming', 'Yaklaşan'],
                  ['played', 'Oynanan'],
                  ['all', 'Tümü'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`fr-pill-btn ${filter === k ? 'active' : ''}`}
                  onClick={() => setFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="fr-schedule-list">
            {userGames.length === 0 ? (
              <div className="fr-empty-note">Bu filtrede maç bulunamadı.</div>
            ) : (
              userGames.slice(0, 60).map((g) => {
                const isHome = g.homeTeamId === state.userTeamId;
                const oppId = isHome ? g.awayTeamId : g.homeTeamId;
                const opp = teamMap.get(oppId);
                const myScore = isHome ? g.homeScore : g.awayScore;
                const oppScore = isHome ? g.awayScore : g.homeScore;
                const won = g.played && (myScore ?? 0) > (oppScore ?? 0);
                const isToday = !g.played && g.day === state.currentDay;

                return (
                  <div key={g.id} className={`fr-sched-row ${isToday ? 'today' : ''}`}>
                    <div className="fr-sched-date">
                      <strong>{g.dateStr}</strong>
                      <span>
                        {g.stage === 'playoff'
                          ? `Playoff M${g.gameNum}`
                          : g.stage === 'playin'
                            ? 'Play-In'
                            : isHome
                              ? 'EV'
                              : 'DEP'}
                      </span>
                    </div>

                    <div className="fr-sched-match">
                      <TeamCrest
                        abbrev={opp?.abbrev ?? oppId}
                        primaryColor={opp?.primaryColor ?? '#334155'}
                        secondaryColor={opp?.secondaryColor}
                        size="sm"
                      />
                      <div>
                        <strong>
                          {isHome ? 'vs' : '@'} {opp?.fullName ?? oppId}
                        </strong>
                        <span className="fr-sched-sub">
                          {state.standings[oppId]?.wins ?? 0}G – {state.standings[oppId]?.losses ?? 0}M
                        </span>
                      </div>
                    </div>

                    <div className="fr-sched-right">
                      {g.played ? (
                        <>
                          <span className={`fr-result-badge ${won ? 'win' : 'loss'}`}>
                            {won ? 'G' : 'M'} {myScore}–{oppScore}
                            {g.overtimes ? ` (${g.overtimes}UZ)` : ''}
                          </span>
                          {g.box && (
                            <button type="button" className="modal-close-btn" onClick={() => onOpenGameBox(g)}>
                              Box Score
                            </button>
                          )}
                        </>
                      ) : isToday ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="cta-primary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => onPlayLiveGame(g)}>
                            <Play size={13} fill="currentColor" />
                            2D Oyna
                          </button>
                          <button type="button" className="cta-secondary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => onQuickSimGame(g)}>
                            <Zap size={13} />
                            Simüle
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Gün {g.day}</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {view === 'bracket' && (
        <div className="fr-stack">
          {!hasPostseason ? (
            <section className="section-card">
              <div className="fr-empty-note">
                Play-In Turnuvası ve Best-of-7 NBA Playoff Ağacı 82 maçlık normal sezon tamamlandığında otomatik olarak burada açılır.
              </div>
            </section>
          ) : (
            <>
              {/* Play-In Bracket */}
              {state.playIn && (
                <section className="section-card">
                  <div className="section-head">
                    <h2 className="section-title">⚡ NBA Play-In Turnuvası (7–10. Sıralar)</h2>
                    <span className="season-tag">{state.playIn.completed ? 'Tamamlandı ✓' : 'Devam Ediyor'}</span>
                  </div>
                  <div className="fr-two-col">
                    {(['East', 'West'] as const).map((conf) => {
                      const slots =
                        conf === 'East'
                          ? [state.playIn!.east78, state.playIn!.east910, state.playIn!.eastFinal]
                          : [state.playIn!.west78, state.playIn!.west910, state.playIn!.westFinal];
                      return (
                        <div key={conf} className="fr-bracket-col">
                          <h3 className="fr-bracket-head">{conf === 'East' ? 'Doğu Konferansı' : 'Batı Konferansı'}</h3>
                          {slots.map((slot) => {
                            const hTeam = slot.homeTeamId ? teamMap.get(slot.homeTeamId) : null;
                            const aTeam = slot.awayTeamId ? teamMap.get(slot.awayTeamId) : null;
                            const schedGame = slot.gameId ? state.schedule.find((g) => g.id === slot.gameId) : null;
                            const isUserPlaying =
                              schedGame &&
                              !schedGame.played &&
                              (schedGame.homeTeamId === state.userTeamId || schedGame.awayTeamId === state.userTeamId);
                            return (
                              <div key={slot.id} className="fr-series-card">
                                <div className="fr-series-label">{slot.label}</div>
                                <div className={`fr-series-team ${slot.winnerId && slot.winnerId === slot.homeTeamId ? 'winner' : ''}`}>
                                  <span>{hTeam ? `${hTeam.abbrev} ${hTeam.name}` : 'Bekleniyor...'}</span>
                                  <strong>{slot.homeScore ?? '—'}</strong>
                                </div>
                                <div className={`fr-series-team ${slot.winnerId && slot.winnerId === slot.awayTeamId ? 'winner' : ''}`}>
                                  <span>{aTeam ? `${aTeam.abbrev} ${aTeam.name}` : 'Bekleniyor...'}</span>
                                  <strong>{slot.awayScore ?? '—'}</strong>
                                </div>
                                {isUserPlaying && schedGame && (
                                  <button
                                    type="button"
                                    className="cta-primary"
                                    style={{ marginTop: 6, padding: '6px 10px', fontSize: 12 }}
                                    onClick={() => onPlayLiveGame(schedGame)}
                                  >
                                    <Play size={13} fill="currentColor" /> Canlı 2D Play-In Oyna
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Best-of-7 Playoffs */}
              {state.playoffSeries.length > 0 && (
                <section className="section-card">
                  <div className="section-head">
                    <h2 className="section-title">🏆 NBA Playoff Ağacı (Best-of-7)</h2>
                  </div>
                  {([4, 3, 2, 1] as PlayoffRound[]).map((round) => {
                    const list = state.playoffSeries.filter((s) => s.round === round);
                    if (list.length === 0) return null;
                    return (
                      <div key={round} className="fr-round-block">
                        <h3 className="fr-bracket-head">{ROUND_TITLES[round]}</h3>
                        <div className="fr-series-grid">
                          {list.map((s) => {
                            const hi = teamMap.get(s.highSeedId);
                            const lo = teamMap.get(s.lowSeedId);
                            const activeGame = state.schedule.find((g) => g.seriesId === s.id && !g.played);
                            const isUserGame =
                              activeGame &&
                              (activeGame.homeTeamId === state.userTeamId || activeGame.awayTeamId === state.userTeamId);
                            return (
                              <div
                                key={s.id}
                                className={`fr-series-card ${s.highSeedId === state.userTeamId || s.lowSeedId === state.userTeamId ? 'user-series' : ''}`}
                              >
                                <div className="fr-series-label">
                                  {s.conference === 'Finals' ? 'NBA Finali' : s.conference === 'East' ? 'Doğu' : 'Batı'}
                                  {s.winnerId ? ' • Bitti' : ` • Maç ${s.highWins + s.lowWins + 1}`}
                                </div>
                                <div className={`fr-series-team ${s.winnerId === s.highSeedId ? 'winner' : ''}`}>
                                  <span>
                                    <span className="fr-seed-num">#{s.highSeedRank}</span> {hi?.abbrev} {hi?.name}
                                  </span>
                                  <strong>{s.highWins}</strong>
                                </div>
                                <div className={`fr-series-team ${s.winnerId === s.lowSeedId ? 'winner' : ''}`}>
                                  <span>
                                    <span className="fr-seed-num">#{s.lowSeedRank}</span> {lo?.abbrev} {lo?.name}
                                  </span>
                                  <strong>{s.lowWins}</strong>
                                </div>
                                {isUserGame && activeGame && (
                                  <button
                                    type="button"
                                    className="cta-primary"
                                    style={{ marginTop: 6, padding: '6px 10px', fontSize: 12 }}
                                    onClick={() => onPlayLiveGame(activeGame)}
                                  >
                                    <Play size={13} fill="currentColor" /> Maç {activeGame.gameNum} — 2D Oyna
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
