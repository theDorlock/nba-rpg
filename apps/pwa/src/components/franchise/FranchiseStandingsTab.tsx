import { useMemo, useState } from 'react';
import {
  getLeagueHealthMetrics,
  getSortedConferenceStandings,
  type FranchisePlayer,
  type FranchiseState,
} from '@nba-rpg/sim-core';
import { PlayerAvatar } from '../PlayerAvatar';

interface FranchiseStandingsTabProps {
  state: FranchiseState;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
}

type LeaderCat = 'ppg' | 'rpg' | 'apg' | 'spg' | 'bpg' | 'mvp';

export function FranchiseStandingsTab({ state, onInspectPlayer }: FranchiseStandingsTabProps) {
  const [view, setView] = useState<'standings' | 'leaders'>('standings');
  const [leaderCat, setLeaderCat] = useState<LeaderCat>('ppg');

  const teamMap = useMemo(() => new Map(state.teams.map((t) => [t.id, t])), [state.teams]);
  const east = useMemo(() => getSortedConferenceStandings(state, 'East'), [state]);
  const west = useMemo(() => getSortedConferenceStandings(state, 'West'), [state]);
  const health = useMemo(() => getLeagueHealthMetrics(state), [state]);

  const leaders = useMemo(() => {
    const minGp = Math.max(1, Math.min(15, Math.floor(health.gamesPlayed / 45)));
    const rows = Object.values(state.playerStats)
      .filter((st) => st.gp >= minGp)
      .map((st) => {
        const player = state.players.find((p) => p.id === st.playerId);
        if (!player) return null;
        const team = teamMap.get(player.teamId);
        const teamSt = state.standings[player.teamId];
        const winPct = teamSt && teamSt.wins + teamSt.losses > 0 ? teamSt.wins / (teamSt.wins + teamSt.losses) : 0.5;
        const ppg = st.pts / st.gp;
        const rpg = st.reb / st.gp;
        const apg = st.ast / st.gp;
        const spg = st.stl / st.gp;
        const bpg = st.blk / st.gp;
        const fgPct = st.fga > 0 ? (st.fgm / st.fga) * 100 : 0;
        const tpPct = st.tpa > 0 ? (st.tpm / st.tpa) * 100 : 0;
        const mvpScore = (ppg * 1.15 + rpg * 0.55 + apg * 0.85 + spg * 1.4 + bpg * 1.1) * (0.68 + winPct * 0.55);
        return { player, team, st, ppg, rpg, apg, spg, bpg, fgPct, tpPct, mvpScore };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    rows.sort((a, b) => {
      if (leaderCat === 'ppg') return b.ppg - a.ppg;
      if (leaderCat === 'rpg') return b.rpg - a.rpg;
      if (leaderCat === 'apg') return b.apg - a.apg;
      if (leaderCat === 'spg') return b.spg - a.spg;
      if (leaderCat === 'bpg') return b.bpg - a.bpg;
      return b.mvpScore - a.mvpScore;
    });
    return rows.slice(0, 20);
  }, [state.playerStats, state.players, state.standings, teamMap, leaderCat, health.gamesPlayed]);

  return (
    <div className="fr-stack">
      {/* Objective League Simulation Calibration Strip (helps Game Designer evaluate sim realism!) */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">🔬 Lig Simülasyon Kalibrasyon Özeti</h2>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {health.gamesPlayed} / 1230 normal sezon maçı oynandı
          </span>
        </div>
        <div className="mini-stats-strip fr-6-cols">
          <div className="mini-stat">
            <span className="mini-stat-label">Takım Sayı Ort.</span>
            <span className="mini-stat-val" style={{ color: 'var(--accent-gold)' }}>
              {health.gamesPlayed > 0 ? health.avgTeamPts.toFixed(1) : '—'}
            </span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Lig Şut %</span>
            <span className="mini-stat-val">{health.gamesPlayed > 0 ? `%${health.avgFgPct.toFixed(1)}` : '—'}</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Lig 3L %</span>
            <span className="mini-stat-val">{health.gamesPlayed > 0 ? `%${health.avgThreePct.toFixed(1)}` : '—'}</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Ort. Ribaund</span>
            <span className="mini-stat-val">{health.gamesPlayed > 0 ? health.avgReb.toFixed(1) : '—'}</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Ort. Asist</span>
            <span className="mini-stat-val">{health.gamesPlayed > 0 ? health.avgAst.toFixed(1) : '—'}</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Lig Sakat Sayısı</span>
            <span className="mini-stat-val" style={{ color: health.injuredCount > 0 ? 'var(--accent-orange)' : 'var(--accent-green)' }}>
              {health.injuredCount}
            </span>
          </div>
        </div>
      </section>

      <div className="mode-tabs">
        <button
          type="button"
          className={`mode-tab ${view === 'standings' ? 'active' : ''}`}
          onClick={() => setView('standings')}
        >
          📊 Puan Durumu (Doğu &amp; Batı)
        </button>
        <button
          type="button"
          className={`mode-tab ${view === 'leaders' ? 'active' : ''}`}
          onClick={() => setView('leaders')}
        >
          🏅 Lig İstatistik Liderleri &amp; MVP Yarışı
        </button>
      </div>

      {view === 'standings' ? (
        <div className="fr-two-col">
          {(
            [
              ['Doğu Konferansı', east],
              ['Batı Konferansı', west],
            ] as const
          ).map(([title, list]) => (
            <section key={title} className="section-card">
              <div className="section-head">
                <h2 className="section-title">{title}</h2>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>1–6 Playoff • 7–10 Play-In</span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="fr-table compact">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Takım</th>
                      <th>G</th>
                      <th>M</th>
                      <th>%</th>
                      <th>GB</th>
                      <th>Ev</th>
                      <th>Dep</th>
                      <th>Fark</th>
                      <th>Seri</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => {
                      const tm = teamMap.get(s.teamId);
                      const isMe = s.teamId === state.userTeamId;
                      return (
                        <tr
                          key={s.teamId}
                          className={`${isMe ? 'fr-row-me' : ''} ${s.rank === 6 ? 'fr-cutline-po' : s.rank === 10 ? 'fr-cutline-pi' : ''}`}
                        >
                          <td>{s.rank}</td>
                          <td>
                            <strong style={{ color: isMe ? 'var(--accent-gold)' : undefined }}>{tm?.abbrev}</strong>{' '}
                            <span style={{ color: 'var(--text-secondary)' }}>{tm?.name}</span>
                          </td>
                          <td><strong>{s.wins}</strong></td>
                          <td>{s.losses}</td>
                          <td className="mono">{(s.winPct * 100).toFixed(0)}%</td>
                          <td className="mono">{s.gb === 0 ? '—' : s.gb.toFixed(1)}</td>
                          <td className="mono">{s.homeW}-{s.homeL}</td>
                          <td className="mono">{s.awayW}-{s.awayL}</td>
                          <td className="mono" style={{ color: s.diff >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                            {s.diff > 0 ? `+${s.diff.toFixed(1)}` : s.diff.toFixed(1)}
                          </td>
                          <td className="mono">
                            {s.streak > 0 ? `${s.streak}G` : s.streak < 0 ? `${Math.abs(s.streak)}M` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">🏅 Lig Liderleri (İlk 20)</h2>
            <div className="fr-pill-group">
              {(
                [
                  ['ppg', 'Sayı'],
                  ['rpg', 'Ribaund'],
                  ['apg', 'Asist'],
                  ['spg', 'Top Çalma'],
                  ['bpg', 'Blok'],
                  ['mvp', 'MVP Yarışı'],
                ] as Array<[LeaderCat, string]>
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`fr-pill-btn ${leaderCat === k ? 'active' : ''}`}
                  onClick={() => setLeaderCat(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {leaders.length === 0 ? (
            <div className="fr-empty-note">Henüz maç oynanmadı. En az 1 gün simüle ettikten sonra lig liderleri burada sıralanır.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="fr-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Oyuncu</th>
                    <th>Takım</th>
                    <th>Maç</th>
                    <th>PPG</th>
                    <th>RPG</th>
                    <th>APG</th>
                    <th>SPG</th>
                    <th>BPG</th>
                    <th>FG%</th>
                    <th>3L%</th>
                  </tr>
                </thead>
                <tbody>
                  {leaders.map((row, idx) => (
                    <tr key={row.player.id} className={row.player.teamId === state.userTeamId ? 'fr-row-me' : ''}>
                      <td>{idx + 1}</td>
                      <td>
                        <button
                          type="button"
                          className="box-player-link fr-player-cell"
                          onClick={() => onInspectPlayer(row.player, row.team?.fullName ?? row.player.teamId)}
                        >
                          <PlayerAvatar
                            playerId={row.player.id}
                            name={row.player.name}
                            jersey={row.player.jersey}
                            ovr={row.player.ovr}
                            teamColor={row.team?.primaryColor}
                            size="xs"
                          />
                          <span>
                            {row.player.name}{' '}
                            <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>({row.player.pos})</span>
                          </span>
                        </button>
                      </td>
                      <td><strong>{row.team?.abbrev ?? row.player.teamId}</strong></td>
                      <td className="mono">{row.st.gp}</td>
                      <td className="mono"><strong>{row.ppg.toFixed(1)}</strong></td>
                      <td className="mono">{row.rpg.toFixed(1)}</td>
                      <td className="mono">{row.apg.toFixed(1)}</td>
                      <td className="mono">{row.spg.toFixed(1)}</td>
                      <td className="mono">{row.bpg.toFixed(1)}</td>
                      <td className="mono">%{row.fgPct.toFixed(1)}</td>
                      <td className="mono">%{row.tpPct.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
