import { useState } from 'react';
import type { CoachMatchSnapshot, PlayEfficiencyStat, TeamSide } from '@nba-rpg/sim-core';
import { Check, Copy } from 'lucide-react';

interface BoxScoreModalProps {
  snapshot: CoachMatchSnapshot;
  onClose: () => void;
  onSimToEnd: () => void;
  onNewMatch: () => void;
  onInspectPlayer: (playerId: string) => void;
  finishLabel?: string;
  exitLabel?: string;
}

function pct(m: number, a: number): string {
  if (a === 0) return '0%';
  return `${Math.round((m / a) * 100)}%`;
}

function buildCoachShareReport(snapshot: CoachMatchSnapshot, coachNote: string): string {
  const myTeam = snapshot.userSide === 'home' ? snapshot.homeTeam : snapshot.awayTeam;
  const oppTeam = snapshot.userSide === 'home' ? snapshot.awayTeam : snapshot.homeTeam;
  const myScore = snapshot.userSide === 'home' ? snapshot.homeScore : snapshot.awayScore;
  const oppScore = snapshot.userSide === 'home' ? snapshot.awayScore : snapshot.homeScore;
  const myStats = snapshot.userSide === 'home' ? snapshot.homeStats : snapshot.awayStats;
  const oppStats = snapshot.userSide === 'home' ? snapshot.awayStats : snapshot.homeStats;
  const myBox = snapshot.userSide === 'home' ? snapshot.homeBox : snapshot.awayBox;
  const myPlays = snapshot.userSide === 'home' ? snapshot.homePlayStats : snapshot.awayPlayStats;

  const topScorers = [...myBox]
    .sort((a, b) => b.pts - a.pts || b.ast - a.ast)
    .slice(0, 3)
    .map((p) => `• #${p.jersey} ${p.shortName}: ${p.pts}S ${p.reb}R ${p.ast}A (${p.fgm}/${p.fga} Şut, ${p.tpm}/${p.tpa} 3L)`)
    .join('\n');

  const topPlays = myPlays
    .slice(0, 6)
    .map((pl) => {
      const ppp = pl.possessions > 0 ? (pl.points / pl.possessions).toFixed(2) : '0.00';
      return `• ${pl.playName}: ${pl.possessions} hücum, ${pl.points} sayı (${ppp} PPP)`;
    })
    .join('\n');

  const statusLine =
    snapshot.status === 'finished' ? 'MAÇ SONU' : `CANLI (Q${snapshot.quarter} • ${snapshot.clockStr})`;

  const lines = [
    `🏀 NBA-RPG FM — KOÇ DEĞERLENDİRME RAPORU`,
    `${statusLine}: ${myTeam.abbrev} ${myScore} – ${oppScore} ${oppTeam.abbrev}`,
    ``,
    `📊 TAKIM İSTATİSTİKLERİ (${myTeam.abbrev} vs ${oppTeam.abbrev})`,
    `• Şut: ${pct(myStats.fgm, myStats.fga)} (${myStats.fgm}/${myStats.fga}) vs ${pct(oppStats.fgm, oppStats.fga)} (${oppStats.fgm}/${oppStats.fga})`,
    `• Üçlük: ${pct(myStats.tpm, myStats.tpa)} (${myStats.tpm}/${myStats.tpa}) vs ${pct(oppStats.tpm, oppStats.tpa)} (${oppStats.tpm}/${oppStats.tpa})`,
    `• Boyalı Alan: ${myStats.paintPts} vs ${oppStats.paintPts} | Fast Break: ${myStats.fastBreakPts} vs ${oppStats.fastBreakPts}`,
    `• Ribaund: ${myStats.reb} (${myStats.offReb}H) vs ${oppStats.reb} (${oppStats.offReb}H) | Ast/TK: ${myStats.ast}/${myStats.tov} vs ${oppStats.ast}/${oppStats.tov}`,
    ``,
    `⭐ ÖNE ÇIKAN OYUNCULAR (${myTeam.abbrev})`,
    topScorers,
    ``,
    `📐 SET VERİMLİLİĞİ (SYNERGY PPP)`,
    topPlays || '• Henüz set verisi yok',
  ];

  if (coachNote.trim()) {
    lines.push('', `🗣️ KOÇUN TEST NOTU:`, coachNote.trim());
  }

  return lines.join('\n');
}

export function BoxScoreModal({
  snapshot,
  onClose,
  onSimToEnd,
  onNewMatch,
  onInspectPlayer,
  finishLabel,
  exitLabel,
}: BoxScoreModalProps) {
  const [section, setSection] = useState<'box' | 'ppp' | 'report'>('box');
  const [teamTab, setTeamTab] = useState<TeamSide>(snapshot.userSide);
  const [coachNote, setCoachNote] = useState('');
  const [copied, setCopied] = useState(false);

  const rows = teamTab === 'home' ? snapshot.homeBox : snapshot.awayBox;
  const playStats: PlayEfficiencyStat[] = teamTab === 'home' ? snapshot.homePlayStats : snapshot.awayPlayStats;
  const isFinished = snapshot.status === 'finished';

  const handleCopyReport = async () => {
    const text = buildCoachShareReport(snapshot, coachNote);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2600);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Maç İstatistikleri ve Koç Raporu">
      <div className="modal-card modal-wide">
        <div className="section-head">
          <h2 className="section-title">
            {isFinished ? 'MAÇ SONU KARNESİ' : 'CANLI İSTATİSTİK & RAPOR'} • {snapshot.homeTeam.abbrev} {snapshot.homeScore}{' '}
            – {snapshot.awayScore} {snapshot.awayTeam.abbrev}
          </h2>
          {!isFinished && (
            <button type="button" className="modal-close-btn" onClick={onClose}>
              Kapat
            </button>
          )}
        </div>

        {/* Main Modal View Tabs */}
        <div className="mode-tabs">
          <button
            type="button"
            className={`mode-tab ${section === 'box' ? 'active' : ''}`}
            onClick={() => setSection('box')}
          >
            Box Score
          </button>
          <button
            type="button"
            className={`mode-tab ${section === 'ppp' ? 'active' : ''}`}
            onClick={() => setSection('ppp')}
          >
            📊 Set Verimliliği (PPP)
          </button>
          <button
            type="button"
            className={`mode-tab ${section === 'report' ? 'active' : ''}`}
            onClick={() => setSection('report')}
          >
            📋 Koç Raporu Kopyala
          </button>
        </div>

        {(section === 'box' || section === 'ppp') && (
          <div className="mode-tabs" style={{ marginTop: -4 }}>
            <button
              type="button"
              className={`mode-tab ${teamTab === 'home' ? 'active' : ''}`}
              onClick={() => setTeamTab('home')}
            >
              {snapshot.homeTeam.fullName} ({snapshot.homeScore})
            </button>
            <button
              type="button"
              className={`mode-tab ${teamTab === 'away' ? 'active' : ''}`}
              onClick={() => setTeamTab('away')}
            >
              {snapshot.awayTeam.fullName} ({snapshot.awayScore})
            </button>
          </div>
        )}

        {section === 'box' && (
          <div style={{ overflowX: 'auto' }}>
            <table className="box-table">
              <thead>
                <tr>
                  <th>Oyuncu (Tıkla: 24 Stat)</th>
                  <th>DK</th>
                  <th>SAY</th>
                  <th>RİB</th>
                  <th>AST</th>
                  <th>TÇ</th>
                  <th>BLK</th>
                  <th>ŞUT</th>
                  <th>3L</th>
                  <th>+/-</th>
                  <th>F</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 12).map((r) => (
                  <tr key={r.playerId} className={r.isOnCourt ? 'box-row-active' : ''}>
                    <td>
                      <button
                        type="button"
                        className="box-player-link"
                        onClick={() => onInspectPlayer(r.playerId)}
                      >
                        #{r.jersey} {r.shortName} {r.isOnCourt ? '●' : ''}
                        {r.hotCold === 'hot' ? ' 🔥' : ''}
                      </button>
                    </td>
                    <td>{Math.round(r.minSec / 60)}</td>
                    <td>
                      <strong>{r.pts}</strong>
                    </td>
                    <td>{r.reb}</td>
                    <td>{r.ast}</td>
                    <td>{r.stl}</td>
                    <td>{r.blk}</td>
                    <td>
                      {r.fgm}/{r.fga}
                    </td>
                    <td>
                      {r.tpm}/{r.tpa}
                    </td>
                    <td>{r.plusMinus > 0 ? `+${r.plusMinus}` : r.plusMinus}</td>
                    <td>{r.pf}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {section === 'ppp' && (
          <div className="ppp-modal-wrap">
            {playStats.length === 0 ? (
              <div className="ppp-empty">Henüz tamamlanan hücum seti verisi yok.</div>
            ) : (
              <div className="ppp-list ppp-list-tall">
                {playStats.map((st) => {
                  const ppp = st.possessions > 0 ? st.points / st.possessions : 0;
                  const pppClass = ppp >= 1.15 ? 'elite' : ppp >= 0.9 ? 'solid' : 'cold';
                  return (
                    <div key={st.playName} className="ppp-row">
                      <div className="ppp-name">
                        <strong>{st.playName}</strong>
                        <span>
                          {st.possessions} Hücum • {st.points} Sayı • {st.fgm}/{st.fga} Şut ({pct(st.fgm, st.fga)}) •{' '}
                          {st.foulsDrawn} Faul • {st.turnovers} TK
                        </span>
                      </div>
                      <span className={`ppp-badge ${pppClass}`}>{ppp.toFixed(2)} PPP</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {section === 'report' && (
          <div className="coach-report-panel">
            <div className="field">
              <label htmlFor="coach-note-area">Koçun Test / Gözlem Notu (Opsiyonel — Rapora Eklenir)</label>
              <textarea
                id="coach-note-area"
                className="coach-note-textarea"
                rows={3}
                placeholder="Örn: Spain PnR perde açıları çok gerçekçi; 2-3 alana karşı kısa köşe pasını da eklersek şahane olur..."
                value={coachNote}
                onChange={(e) => setCoachNote(e.target.value)}
              />
            </div>

            <pre className="coach-report-preview">{buildCoachShareReport(snapshot, coachNote)}</pre>

            <button type="button" className="cta-primary" onClick={handleCopyReport}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'Kopyalandı! WhatsApp / Sohbete Yapıştırabilirsin ✓' : 'Koç Raporunu Kopyala (WhatsApp / Sohbet)'}
            </button>
          </div>
        )}

        <div className="form-grid-equal">
          {!isFinished ? (
            <>
              <button type="button" className="modal-close-btn" onClick={onSimToEnd}>
                Maçı Hızlı Bitir
              </button>
              <button type="button" className="modal-close-btn" onClick={onNewMatch}>
                {exitLabel ?? 'Lobiye Dön'}
              </button>
            </>
          ) : (
            <button type="button" className="cta-primary" style={{ gridColumn: '1 / -1' }} onClick={onNewMatch}>
              {finishLabel ?? 'Yeni Maç Kur'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
