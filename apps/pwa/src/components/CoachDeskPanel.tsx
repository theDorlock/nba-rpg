import { useState } from 'react';
import type {
  CoachMatchSnapshot,
  CoachTactics,
  CustomPlay,
  PlayerBoxScore,
  TeamDefenseScheme,
  TeamOffenseSystem,
  TeamPace,
  TeamReboundFocus,
  TeamSide,
} from '@nba-rpg/sim-core';
import { Activity, ClipboardList, PauseCircle, Shield, Users } from 'lucide-react';
import { ShotChartCanvas } from './ShotChartCanvas';

interface CoachDeskPanelProps {
  snapshot: CoachMatchSnapshot;
  playbook: CustomPlay[];
  onChangeTactics: (next: Partial<CoachTactics>) => void;
  onSubstitute: (outId: string, inId: string) => void;
  onCallTimeout: () => void;
  onOpenPlaybook: () => void;
  onCallPlay: (play: CustomPlay) => void;
  onInspectPlayer: (playerId: string) => void;
}

const OFFENSE_SYSTEMS: Array<{ id: TeamOffenseSystem; label: string }> = [
  { id: 'pnr_heavy', label: 'Pick & Roll' },
  { id: 'five_out', label: '5-Out Space' },
  { id: 'motion', label: 'Motion Pas' },
  { id: 'post_up', label: 'Alçak Post' },
  { id: 'iso_star', label: 'Yıldız Iso' },
];

const PACE_OPTIONS: Array<{ id: TeamPace; label: string }> = [
  { id: 'slow', label: 'Yavaş' },
  { id: 'balanced', label: 'Dengeli' },
  { id: 'fast', label: 'Hızlı Tempo' },
];

const DEFENSE_SCHEMES: Array<{ id: TeamDefenseScheme; label: string }> = [
  { id: 'man', label: 'Adam Adama' },
  { id: 'switch', label: 'Switch' },
  { id: 'zone_23', label: '2-3 Alan' },
  { id: 'drop', label: 'Drop (İçeri)' },
  { id: 'press', label: 'Baskı' },
];

const REBOUND_OPTIONS: Array<{ id: TeamReboundFocus; label: string; hint: string }> = [
  { id: 'crash_glass', label: 'Hücum Ribaundu', hint: '+OReb ama rakip hızlı hücum riski artar' },
  { id: 'balanced', label: 'Dengeli', hint: 'Standart ribaund / geçiş dengesi' },
  { id: 'protect_transition', label: 'Geçişi Kes', hint: 'Rakip Fast Break’i durdurur, OReb azalır' },
];

function pct(m: number, a: number): string {
  if (a === 0) return '0%';
  return `${Math.round((m / a) * 100)}%`;
}

/** Right-side Football Manager Coach Desk (5'Lİ | TAKTİK | ANALİZ + Sticky Timeout & Call Play bar) */
export function CoachDeskPanel({
  snapshot,
  playbook,
  onChangeTactics,
  onSubstitute,
  onCallTimeout,
  onOpenPlaybook,
  onCallPlay,
  onInspectPlayer,
}: CoachDeskPanelProps) {
  const [tab, setTab] = useState<'lineup' | 'tactics' | 'analytics'>('lineup');
  const [subbingOutId, setSubbingOutId] = useState<string | null>(null);
  const [chartSide, setChartSide] = useState<TeamSide>(snapshot.userSide);
  const [playCat, setPlayCat] = useState<
    'Önerilen' | 'Tümü' | 'PnR & Ball-Screen' | 'Şutör & Hareketli' | 'Alan Kırıcı & Sistem' | 'ATO & Son Top' | 'Özel Setim'
  >('Önerilen');

  const filteredQuickPlays = playbook.filter((p) => {
    if (playCat === 'Tümü') return true;
    if (playCat === 'Önerilen') return Boolean(p.counters?.includes(snapshot.oppDefenseScheme));
    if (playCat === 'Özel Setim') return !p.isBuiltIn;
    return p.category === playCat;
  });

  const userBox = snapshot.userSide === 'home' ? snapshot.homeBox : snapshot.awayBox;
  const oppBox = snapshot.userSide === 'home' ? snapshot.awayBox : snapshot.homeBox;
  const onCourt = userBox.filter((p) => p.isOnCourt);
  const bench = userBox.filter((p) => !p.isOnCourt && p.pf < 6);
  const oppOnCourt = oppBox.filter((p) => p.isOnCourt);

  const myStats = snapshot.userSide === 'home' ? snapshot.homeStats : snapshot.awayStats;
  const oppStats = snapshot.userSide === 'home' ? snapshot.awayStats : snapshot.homeStats;

  const userMomentum = snapshot.userSide === 'home' ? snapshot.momentum : -snapshot.momentum;
  const momPct = Math.round(((userMomentum + 100) / 200) * 100);

  const renderPlayerRow = (p: PlayerBoxScore, isBench: boolean) => {
    const energyColor =
      p.energy > 65 ? 'var(--accent-green)' : p.energy > 42 ? 'var(--accent-gold)' : 'var(--accent-red)';
    const isSelected = subbingOutId === p.playerId;
    const isQueuedOut = snapshot.pendingSubs.some((s) => s.outId === p.playerId);
    const isQueuedIn = snapshot.pendingSubs.some((s) => s.inId === p.playerId);

    return (
      <div
        key={p.playerId}
        className={`fm-player-row ${isSelected ? 'selected' : ''} ${p.pf >= 4 ? 'foul-warn' : ''}`}
      >
        <button
          type="button"
          className="fm-player-main"
          onClick={() => {
            if (!isBench) {
              setSubbingOutId(isSelected ? null : p.playerId);
            } else if (subbingOutId) {
              onSubstitute(subbingOutId, p.playerId);
              setSubbingOutId(null);
            }
          }}
        >
          <span className="fm-pos-tag">{p.pos}</span>
          <div className="fm-p-info">
            <span className="fm-p-name">
              #{p.jersey} {p.shortName}
              {p.hotCold === 'hot' && ' 🔥'}
              {p.hotCold === 'cold' && ' ❄️'}
              {isQueuedOut && ' ⏳Çıkacak'}
              {isQueuedIn && ' ⏳Masada'}
            </span>
            <span className="fm-p-line">
              {p.pts}S {p.reb}R {p.ast}A • {p.pf}F{p.pf >= 3 ? ' ⚠️' : ''}
            </span>
          </div>
          <div className="fm-p-energy">
            <span className="fm-energy-num">%{Math.round(p.energy)}</span>
            <div className="hud-energy-bar">
              <div className="hud-energy-fill" style={{ width: `${p.energy}%`, background: energyColor }} />
            </div>
          </div>
        </button>

        <button
          type="button"
          className="fm-scout-btn"
          onClick={() => onInspectPlayer(p.playerId)}
          title="24 Stat Scouting Kartı"
        >
          i
        </button>
      </div>
    );
  };

  return (
    <aside className="fm-desk" aria-label="FM Koç Masası">
      {/* Top 3 FM Tabs */}
      <nav className="fm-desk-tabs">
        <button
          type="button"
          className={`fm-desk-tab ${tab === 'lineup' ? 'active' : ''}`}
          onClick={() => setTab('lineup')}
        >
          <Users size={13} /> 5’Lİ
        </button>
        <button
          type="button"
          className={`fm-desk-tab ${tab === 'tactics' ? 'active' : ''}`}
          onClick={() => setTab('tactics')}
        >
          <Shield size={13} /> TAKTİK
        </button>
        <button
          type="button"
          className={`fm-desk-tab ${tab === 'analytics' ? 'active' : ''}`}
          onClick={() => setTab('analytics')}
        >
          <Activity size={13} /> ANALİZ
        </button>
      </nav>

      {/* Scrollable Desk Body */}
      <div className="fm-desk-body">
        {tab === 'lineup' && (
          <div className="fm-stack">
            <div className="fm-sub-header">
              <span>SAHADAKİ 5’Lİ {subbingOutId ? '— Yedekten birini seç!' : '(Değiştirmek için dokun)'}</span>
              <label className="fm-auto-toggle">
                <input
                  type="checkbox"
                  checked={snapshot.userTactics.autoSubs}
                  onChange={(e) => onChangeTactics({ autoSubs: e.target.checked })}
                />
                Oto Rotasyon
              </label>
            </div>
            <div className="fm-player-list">{onCourt.map((p) => renderPlayerRow(p, false))}</div>

            <div className="fm-sub-header" style={{ marginTop: 6 }}>
              <span>YEDEK KULÜBESİ ({bench.length})</span>
            </div>
            <div className="fm-player-list">{bench.slice(0, 7).map((p) => renderPlayerRow(p, true))}</div>
          </div>
        )}

        {tab === 'tactics' && (
          <div className="fm-stack">
            <div className="fm-tac-block" style={{ background: 'rgba(56, 189, 248, 0.08)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '6px 8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, gap: 6 }}>
                <span style={{ color: 'var(--accent-sky)', fontWeight: 700 }}>
                  🧠 Rakip Savunma: {DEFENSE_SCHEMES.find((d) => d.id === snapshot.oppDefenseScheme)?.label ?? snapshot.oppDefenseScheme}
                </span>
                <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: 10 }}>
                  Mola: {snapshot.oppTimeoutsLeft ?? 7}
                </span>
              </div>
              {snapshot.oppDoubleTeamTargetId && (
                <div style={{ fontSize: 10.5, color: 'var(--accent-gold)', marginTop: 3 }}>
                  🔒 İkili Sıkıştırma Hedefi:{' '}
                  <strong>{userBox.find((p) => p.playerId === snapshot.oppDoubleTeamTargetId)?.shortName ?? ''}</strong>
                </div>
              )}
              {!snapshot.oppDoubleTeamTargetId && snapshot.oppStopperTargetId && (
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                  🛡️ Özel Kilit Hedefi:{' '}
                  <strong>{userBox.find((p) => p.playerId === snapshot.oppStopperTargetId)?.shortName ?? ''}</strong>
                </div>
              )}
            </div>

            <div className="fm-tac-block">
              <span className="tactics-label">Hücum Sistemi</span>
              <div className="fm-chip-wrap">
                {OFFENSE_SYSTEMS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`tac-btn ${snapshot.userTactics.offenseSystem === o.id ? 'active-offense' : ''}`}
                    onClick={() => onChangeTactics({ offenseSystem: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="fm-tac-block">
              <span className="tactics-label">Tempo</span>
              <div className="tactics-row-3">
                {PACE_OPTIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`tac-btn ${snapshot.userTactics.pace === p.id ? 'active-offense' : ''}`}
                    onClick={() => onChangeTactics({ pace: p.id })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid-equal">
              <div className="field">
                <label>1. Skor Opsiyonu</label>
                <select
                  className="select select-sm"
                  value={snapshot.userTactics.primaryOptionId ?? ''}
                  onChange={(e) => onChangeTactics({ primaryOptionId: e.target.value || null })}
                >
                  {userBox.slice(0, 10).map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      #{p.jersey} {p.shortName} ({p.ovr})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>2. Skor Opsiyonu</label>
                <select
                  className="select select-sm"
                  value={snapshot.userTactics.secondaryOptionId ?? ''}
                  onChange={(e) => onChangeTactics({ secondaryOptionId: e.target.value || null })}
                >
                  <option value="">Dengeli</option>
                  {userBox.slice(0, 10).map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      #{p.jersey} {p.shortName} ({p.ovr})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="fm-tac-block">
              <span className="tactics-label">Savunma Şeması (Taş-Kâğıt-Makas!)</span>
              <div className="fm-chip-wrap">
                {DEFENSE_SCHEMES.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`tac-btn ${snapshot.userTactics.defenseScheme === d.id ? 'active-effort' : ''}`}
                    onClick={() => onChangeTactics({ defenseScheme: d.id })}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="fm-tac-block">
              <span className="tactics-label">🏀 Ribaund / Geçiş Savunması Dengesi</span>
              <div className="fm-chip-wrap">
                {REBOUND_OPTIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`tac-btn ${snapshot.userTactics.reboundFocus === r.id ? 'active-offense' : ''}`}
                    title={r.hint}
                    onClick={() => onChangeTactics({ reboundFocus: r.id })}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="fm-tac-block">
              <span className="tactics-label">⏱️ Son Dakika (Clutch) Faul Kuralları</span>
              <div className="fm-chip-wrap">
                <button
                  type="button"
                  className={`tac-btn ${snapshot.userTactics.intentionalFoul ? 'active-clutch-warn' : ''}`}
                  title="Savunmada saati durdurmak için rakibe anında taktik faul yap (2 serbest atış)"
                  onClick={() => onChangeTactics({ intentionalFoul: !snapshot.userTactics.intentionalFoul })}
                >
                  ⏱️ Kasıtlı Faul: {snapshot.userTactics.intentionalFoul ? 'AÇIK' : 'Kapalı'}
                </button>
                <button
                  type="button"
                  className={`tac-btn ${snapshot.userTactics.foulUpThree ? 'active-defense' : ''}`}
                  title="Son 35 sn’de 3 sayı öndeysen üçlük şansı vermeden faul yap (NBA kuralı)"
                  onClick={() => onChangeTactics({ foulUpThree: !snapshot.userTactics.foulUpThree })}
                >
                  🧠 3 Öndeyken Faul: {snapshot.userTactics.foulUpThree ? 'AÇIK' : 'Kapalı'}
                </button>
              </div>
            </div>

            <div className="fm-tac-block">
              <span className="tactics-label">🔒 Özel Rakip Kilidi & İkili Sıkıştırma</span>
              <div className="form-grid-equal">
                <div className="field">
                  <label>İkili Sıkıştırma</label>
                  <select
                    className="select select-sm"
                    value={snapshot.userTactics.doubleTeamTargetId ?? ''}
                    onChange={(e) => onChangeTactics({ doubleTeamTargetId: e.target.value || null })}
                  >
                    <option value="">Kapalı</option>
                    {oppOnCourt.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        #{p.jersey} {p.shortName} ({p.pts}S{p.hotCold === 'hot' ? ' 🔥' : ''})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Özel Savunmacın</label>
                  <select
                    className="select select-sm"
                    value={snapshot.userTactics.stopperDefenderId ?? ''}
                    onChange={(e) =>
                      onChangeTactics({
                        stopperDefenderId: e.target.value || null,
                        stopperTargetId: e.target.value
                          ? (snapshot.userTactics.stopperTargetId ?? oppOnCourt[0]?.playerId ?? null)
                          : null,
                      })
                    }
                  >
                    <option value="">Standart</option>
                    {onCourt.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        #{p.jersey} {p.shortName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {snapshot.userTactics.stopperDefenderId && (
                <div className="field" style={{ marginTop: 6 }}>
                  <label>🎯 Kimi Kilitlesin? (Stopper Hedefi)</label>
                  <select
                    className="select select-sm"
                    value={snapshot.userTactics.stopperTargetId ?? ''}
                    onChange={(e) => onChangeTactics({ stopperTargetId: e.target.value || null })}
                  >
                    {oppOnCourt.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        #{p.jersey} {p.shortName} ({p.pts}S{p.hotCold === 'hot' ? ' 🔥' : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Quick Call NBA Playbook Row (Categorized + Live Defense Counter Highlight!) */}
            <div className="fm-tac-block">
              <span className="tactics-label">
                📐 Hızlı NBA Seti Çağır ({playbook.length} Set){' '}
                {snapshot.queuedCustomPlayName ? `• Sırada: ${snapshot.queuedCustomPlayName}` : ''}
              </span>
              <div className="play-cat-tabs">
                {(['Önerilen', 'Tümü', 'PnR & Ball-Screen', 'Şutör & Hareketli', 'Alan Kırıcı & Sistem', 'ATO & Son Top', 'Özel Setim'] as const).map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`play-cat-pill ${playCat === cat ? 'active' : ''}`}
                      onClick={() => setPlayCat(cat)}
                    >
                      {cat === 'Önerilen' ? '⚡ Rakibi Kıran' : cat === 'Özel Setim' ? '⭐ Özel' : cat}
                    </button>
                  ),
                )}
              </div>
              <div className="fm-quick-play-list">
                {filteredQuickPlays.map((p) => {
                  const isCounter = Boolean(p.counters?.includes(snapshot.oppDefenseScheme));
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`tac-btn ${snapshot.queuedCustomPlayName === p.name ? 'active-offense' : ''}`}
                      title={p.description}
                      onClick={() => onCallPlay(p)}
                    >
                      {isCounter ? '⚡ ' : ''}
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab === 'analytics' && (
          <div className="fm-stack">
            {/* Momentum Bar */}
            <div className="fm-tac-block">
              <div className="fm-sub-header">
                <span>MAÇ MOMENTUMU</span>
                <span style={{ color: userMomentum >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                  {userMomentum >= 15 ? 'Senin Serin 🔥' : userMomentum <= -15 ? 'Rakip Serisi ⚠️' : 'Dengeli'}
                </span>
              </div>
              <div className="momentum-bar">
                <div className="momentum-fill" style={{ width: `${momPct}%` }} />
              </div>
            </div>

            {/* Assistant Coach Live Tips */}
            <div className="fm-tips-list">
              {snapshot.assistantTips.map((tip) => (
                <div key={tip.id} className={`fm-tip-card ${tip.severity}`}>
                  <strong>{tip.title}</strong>
                  <span>{tip.detail}</span>
                </div>
              ))}
            </div>

            {/* Live Shot Chart */}
            <div className="fm-tac-block">
              <div className="fm-sub-header">
                <span>CANLI ŞUT HARİTASI</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className={`mini-tab-btn ${chartSide === snapshot.userSide ? 'active' : ''}`}
                    onClick={() => setChartSide(snapshot.userSide)}
                  >
                    Biz
                  </button>
                  <button
                    type="button"
                    className={`mini-tab-btn ${chartSide !== snapshot.userSide ? 'active' : ''}`}
                    onClick={() => setChartSide(snapshot.userSide === 'home' ? 'away' : 'home')}
                  >
                    Rakip
                  </button>
                </div>
              </div>
              <ShotChartCanvas shots={snapshot.shots} filterSide={chartSide} />
            </div>

            {/* Team Stat Comparison */}
            <div className="fm-comp-table">
              <div className="fm-comp-row head">
                <span>BİZ</span>
                <span>İSTATİSTİK</span>
                <span>RAKİP</span>
              </div>
              <div className="fm-comp-row">
                <strong>{pct(myStats.fgm, myStats.fga)} ({myStats.fgm}/{myStats.fga})</strong>
                <span>Şut %</span>
                <strong>{pct(oppStats.fgm, oppStats.fga)} ({oppStats.fgm}/{oppStats.fga})</strong>
              </div>
              <div className="fm-comp-row">
                <strong>{pct(myStats.tpm, myStats.tpa)} ({myStats.tpm}/{myStats.tpa})</strong>
                <span>Üçlük %</span>
                <strong>{pct(oppStats.tpm, oppStats.tpa)} ({oppStats.tpm}/{oppStats.tpa})</strong>
              </div>
              <div className="fm-comp-row">
                <strong>{myStats.paintPts}</strong>
                <span>Boyalı Alan</span>
                <strong>{oppStats.paintPts}</strong>
              </div>
              <div className="fm-comp-row">
                <strong>{myStats.reb} ({myStats.offReb}H)</strong>
                <span>Ribaund</span>
                <strong>{oppStats.reb} ({oppStats.offReb}H)</strong>
              </div>
              <div className="fm-comp-row">
                <strong>{myStats.ast} / {myStats.tov}</strong>
                <span>Asist / TK</span>
                <strong>{oppStats.ast} / {oppStats.tov}</strong>
              </div>
            </div>

            {/* Synergy Play Efficiency (PPP) Analytics */}
            <div className="fm-tac-block">
              <div className="fm-sub-header">
                <span>📊 SET VERİMLİLİĞİ (PPP — {chartSide === snapshot.userSide ? 'BİZ' : 'RAKİP'})</span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>Hücum Başına Sayı</span>
              </div>
              {(() => {
                const playList = chartSide === 'home' ? snapshot.homePlayStats : snapshot.awayPlayStats;
                if (playList.length === 0) {
                  return <div className="ppp-empty">Henüz tamamlanan hücum seti yok.</div>;
                }
                return (
                  <div className="ppp-list">
                    {playList.slice(0, 8).map((st) => {
                      const ppp = st.possessions > 0 ? st.points / st.possessions : 0;
                      const pppClass = ppp >= 1.15 ? 'elite' : ppp >= 0.9 ? 'solid' : 'cold';
                      return (
                        <div key={st.playName} className="ppp-row">
                          <div className="ppp-name" title={st.playName}>
                            <strong>{st.playName}</strong>
                            <span>
                              {st.possessions} Hcm • {st.points}S • {st.fgm}/{st.fga} Şut
                              {st.turnovers > 0 ? ` • ${st.turnovers}TK` : ''}
                            </span>
                          </div>
                          <span className={`ppp-badge ${pppClass}`}>{ppp.toFixed(2)} PPP</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom Coach Actions: TIMEOUT + CUSTOM PLAYBOOK */}
      <div className="fm-desk-footer">
        <button
          type="button"
          className="fm-footer-btn timeout-btn"
          onClick={onCallTimeout}
          disabled={!snapshot.canCallTimeout}
          title={
            snapshot.timeoutsLeft <= 0
              ? 'Mola hakkın kalmadı'
              : !snapshot.canCallTimeout
                ? 'NBA Kuralı: Mola yalnızca top sendeyken veya ölü topta alınabilir'
                : 'Mola al ve ATO seti çiz'
          }
        >
          <PauseCircle size={15} />
          {snapshot.timeoutsLeft <= 0
            ? 'MOLA (0)'
            : !snapshot.canCallTimeout && snapshot.status === 'live'
              ? `MOLA (${snapshot.timeoutsLeft}) • Top Rakipte`
              : `MOLA (${snapshot.timeoutsLeft})`}
        </button>
        <button type="button" className="fm-footer-btn play-btn" onClick={onOpenPlaybook}>
          <ClipboardList size={15} />
          {snapshot.queuedCustomPlayName ? 'SET HAZIR ✓' : 'SET ÇİZ / ÇAĞIR'}
        </button>
      </div>
    </aside>
  );
}
