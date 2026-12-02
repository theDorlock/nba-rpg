import { useMemo, useState } from 'react';
import type { CoachMatchConfig, CustomPlay, NbaDatabase, Player } from '@nba-rpg/sim-core';
import { ClipboardList, Play } from 'lucide-react';

interface CoachLobbyScreenProps {
  db: NbaDatabase;
  playbook: CustomPlay[];
  onStartMatch: (config: CoachMatchConfig) => void;
  onOpenPlaybook: () => void;
  onInspectPlayer: (player: Player, teamName: string) => void;
  onBackToStart?: () => void;
}

/** Hybrid Portrait + Landscape Franchise & Matchup Lobby for NBA-RPG (FM / MyCoach Edition) */
export function CoachLobbyScreen({
  db,
  playbook,
  onStartMatch,
  onOpenPlaybook,
  onInspectPlayer,
  onBackToStart,
}: CoachLobbyScreenProps) {
  const [userTeamId, setUserTeamId] = useState('LAL');
  const [oppTeamId, setOppTeamId] = useState('BOS');

  const userTeam = useMemo(() => db.teams.find((t) => t.id === userTeamId) ?? db.teams[0], [db.teams, userTeamId]);
  const oppTeam = useMemo(() => db.teams.find((t) => t.id === oppTeamId) ?? db.teams[1], [db.teams, oppTeamId]);

  const userRoster = useMemo(
    () => db.players.filter((p) => p.teamId === userTeam.id).sort((a, b) => b.ovr - a.ovr),
    [db.players, userTeam.id],
  );
  const oppRoster = useMemo(
    () => db.players.filter((p) => p.teamId === oppTeam.id).sort((a, b) => b.ovr - a.ovr),
    [db.players, oppTeam.id],
  );

  const avgStarterOvr = (roster: Player[]) =>
    Math.round(roster.slice(0, 5).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(5, roster.length)));
  const totalPayroll = userRoster.reduce((s, p) => s + p.salaryM, 0).toFixed(1);

  const oppScouting = useMemo(() => {
    const top5 = oppRoster.slice(0, 5);
    const avg = (fn: (p: Player) => number) =>
      Math.round(top5.reduce((acc, p) => acc + fn(p), 0) / Math.max(1, top5.length));

    const threeAvg = avg((p) => (p.stats.topThree + p.stats.cornerThree) / 2);
    const rimAvg = avg((p) => (p.stats.layup + p.stats.dunk) / 2);
    const perimDef = avg((p) => p.stats.perimeterDefense);
    const intDef = avg((p) => p.stats.interiorDefense);
    const rebAvg = avg((p) => p.stats.rebounding);

    const archetypeOf = (p: Player): string => {
      const three = (p.stats.topThree + p.stats.cornerThree) / 2;
      const fin = (p.stats.layup + p.stats.dunk) / 2;
      const play = (p.stats.passVision + p.stats.ballHandle) / 2;
      if (three >= 82 && play >= 80) return 'Üçlük & Oyun Kurucu';
      if (three >= 82) return 'Elit Dış Şutör';
      if (fin >= 84 && p.stats.postControl >= 76) return 'Pota Altı Canavarı';
      if (play >= 82) return 'Saha Generali';
      if (p.stats.perimeterDefense >= 82 || p.stats.interiorDefense >= 82) return 'İki Yönlü Yıldız';
      return 'Çok Yönlü Skorer';
    };

    const strength =
      threeAvg >= rimAvg && threeAvg >= 78
        ? `Dış Şut Tehdidi (3L Ort: ${threeAvg}) — 2-3 Alan riskli; Switch veya Adam Adama ile üçlüğü kapat.`
        : rimAvg >= 80
          ? `Boyalı Alan Baskısı (Bitiriş: ${rimAvg}) — Drop veya 2-3 Alan ile çemberi koru.`
          : rebAvg >= 75
            ? `Pota Altı & Ribaund Gücü (Rib: ${rebAvg}) — Geçiş savunmasını aksatmadan kutulama şart.`
            : `Dengeli Kadro (İlk 5: ${avgStarterOvr(oppRoster)} OVR) — Yıldızlarına ikili sıkıştırma getir.`;

    const weakness =
      intDef <= perimDef && intDef < 78
        ? `İç Savunma Zayıf (${intDef}) — Spain PnR, Horns High-Low ve Alçak Post ile içeriyi del!`
        : perimDef < 78
          ? `Dış Savunma Kırılgan (${perimDef}) — Floppy, Double Stagger ve Elevator ile üçlük yağdır!`
          : rebAvg < 66
            ? `Ribaund Zafiyeti (${rebAvg}) — Hücum Ribaunduna Saldır taktiğiyle 2. şans sayıları topla!`
            : `Disiplinli Savunma (Dış:${perimDef} / İç:${intDef}) — Sabırlı Motion & özel setlerle açık ara.`;

    return {
      threats: oppRoster.slice(0, 2).map((p) => ({ player: p, tag: archetypeOf(p) })),
      threeAvg,
      rimAvg,
      perimDef,
      intDef,
      strength,
      weakness,
    };
  }, [oppRoster]);

  const handleLaunch = () => {
    onStartMatch({
      seed: Date.now() & 0x7fffffff,
      homeTeam: userTeam,
      awayTeam: oppTeam,
      homeRoster: userRoster,
      awayRoster: oppRoster,
      userSide: 'home',
      customPlaybook: playbook,
    });
  };

  return (
    <main className="lobby-scroll">
      <header className="brand-header">
        <div className="brand-title-wrap">
          <div className="brand-ball" aria-hidden="true">
            🏀
          </div>
          <div>
            <h1 className="brand-title">NBA-RPG • FM EDITION</h1>
            <p className="brand-sub">MyCoach & GM • Yatay FM Maç Merkezi + 32 NBA Seti</p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {onBackToStart && (
            <button type="button" className="modal-close-btn" onClick={onBackToStart}>
              ← Franchise Merkezi
            </button>
          )}
          <span className="season-tag">{db.meta.season} NBA</span>
        </div>
      </header>

      <div className="lobby-grid">
        {/* Left: Team Matchup + Playbook + Assistant Coach Scouting Briefing */}
        <div className="lobby-col">
          <section className="section-card">
            <div className="section-head">
              <h2 className="section-title">Takımını & Rakibini Seç</h2>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {db.meta.teamCount} Takım • {db.meta.playerCount} Oyuncu
              </span>
            </div>

            <div className="form-grid-equal">
              <div className="field">
                <label htmlFor="my-team">Yöneteceğin Takım</label>
                <select
                  id="my-team"
                  className="select"
                  value={userTeam.id}
                  onChange={(e) => {
                    const next = e.target.value;
                    setUserTeamId(next);
                    if (next === oppTeamId) {
                      const other = db.teams.find((t) => t.id !== next);
                      if (other) setOppTeamId(other.id);
                    }
                  }}
                >
                  {db.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.abbrev} — {t.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="opp-team">Rakip Takım</label>
                <select
                  id="opp-team"
                  className="select"
                  value={oppTeam.id}
                  onChange={(e) => setOppTeamId(e.target.value)}
                >
                  {db.teams
                    .filter((t) => t.id !== userTeam.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.abbrev} — {t.fullName}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="mini-stats-strip">
              <div className="mini-stat">
                <span className="mini-stat-label">İlk 5 OVR</span>
                <span className="mini-stat-val" style={{ color: 'var(--accent-gold)' }}>
                  {avgStarterOvr(userRoster)}
                </span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Rakip İlk 5</span>
                <span className="mini-stat-val">{avgStarterOvr(oppRoster)}</span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Maaş Yükü</span>
                <span className="mini-stat-val">${totalPayroll}M</span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Playbook</span>
                <span className="mini-stat-val">{playbook.length} Set</span>
              </div>
            </div>

            <div className="form-grid-equal">
              <button type="button" className="cta-secondary" onClick={onOpenPlaybook}>
                <ClipboardList size={16} />
                Koç Tahtası ({playbook.length} Set)
              </button>
              <button type="button" className="cta-primary" style={{ fontSize: 17, padding: '11px 14px' }} onClick={handleLaunch}>
                <Play size={16} fill="currentColor" />
                Maça Çık (FM)
              </button>
            </div>
          </section>

          <section className="section-card">
            <div className="section-head">
              <h2 className="section-title">📋 Yardımcı Koç Brifingi ({oppTeam.abbrev})</h2>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Koç: {oppTeam.coach.name}</span>
            </div>

            <div className="scout-brief-grid">
              <div className="scout-brief-item warn">
                <strong>⚠️ Güçlü Yönü</strong>
                <span>{oppScouting.strength}</span>
              </div>
              <div className="scout-brief-item tip">
                <strong>🎯 Zayıf Karnı & Açılış Planı</strong>
                <span>{oppScouting.weakness}</span>
              </div>
            </div>

            <div className="scout-threats-head">En Tehlikeli 2 Skorer (24 Stat için dokun)</div>
            <div className="lobby-roster-list">
              {oppScouting.threats.map(({ player: p, tag }) => (
                <button
                  key={p.id}
                  type="button"
                  className="lobby-player-btn threat-row"
                  onClick={() => onInspectPlayer(p, oppTeam.fullName)}
                >
                  <span className="fm-pos-tag starter">{p.pos}</span>
                  <div className="lobby-p-meta">
                    <span className="lobby-p-name">
                      🔥 #{p.jersey} {p.name}
                    </span>
                    <span className="lobby-p-sub">
                      {tag} • 3L:{p.stats.topThree} • BTR:{p.stats.layup} • PAS:{p.stats.passVision}
                    </span>
                  </div>
                  <span className="ovr-badge">{p.ovr}</span>
                </button>
              ))}
              {oppRoster.slice(2, 5).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="lobby-player-btn"
                  onClick={() => onInspectPlayer(p, oppTeam.fullName)}
                >
                  <span className="fm-pos-tag">{p.pos}</span>
                  <span className="lobby-p-name">
                    #{p.jersey} {p.name}
                  </span>
                  <span className="ovr-badge">{p.ovr}</span>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Right: Your Franchise Roster (Tap any player for full 24-stat card!) */}
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">Kadron: {userTeam.fullName}</h2>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Detay için oyuncuya dokun</span>
          </div>
          <div className="lobby-roster-list">
            {userRoster.slice(0, 12).map((p, idx) => (
              <button
                key={p.id}
                type="button"
                className="lobby-player-btn"
                onClick={() => onInspectPlayer(p, userTeam.fullName)}
              >
                <span className={`fm-pos-tag ${idx < 5 ? 'starter' : ''}`}>{p.pos}</span>
                <div className="lobby-p-meta">
                  <span className="lobby-p-name">
                    #{p.jersey} {p.name}
                  </span>
                  <span className="lobby-p-sub">
                    3L:{p.stats.topThree} • BTR:{p.stats.layup} • PAS:{p.stats.passVision} • SAV:{p.stats.perimeterDefense} • ${p.salaryM}M
                  </span>
                </div>
                <span className="ovr-badge">{p.ovr}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
