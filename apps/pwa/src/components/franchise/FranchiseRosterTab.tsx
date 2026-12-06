import { useMemo, useState } from 'react';
import {
  buildDefaultMinutesMap,
  INJURY_TIER_META,
  NBA_CBA,
  TRAINING_FOCUS_META,
  type CoachTactics,
  type FranchisePlayer,
  type FranchiseState,
  type TrainingFocus,
} from '@nba-rpg/sim-core';
import { ClipboardList } from 'lucide-react';
import { PlayerAvatar } from '../PlayerAvatar';
import { ovrTierClass } from '../TeamCrest';

interface FranchiseRosterTabProps {
  state: FranchiseState;
  playbookCount: number;
  onToggleStarter: (playerId: string) => void;
  onChangeTraining: (focus: TrainingFocus) => void;
  onChangeTactics: (next: Partial<CoachTactics>) => void;
  onChangeMinutes: (playerId: string, minutes: number) => void;
  onAutoBalanceMinutes: () => void;
  onToggleLoadManagement: () => void;
  onWaivePlayer: (playerId: string) => string;
  onOpenPlaybook: () => void;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
}

export function FranchiseRosterTab({
  state,
  playbookCount,
  onToggleStarter,
  onChangeTraining,
  onChangeTactics,
  onChangeMinutes,
  onAutoBalanceMinutes,
  onToggleLoadManagement,
  onWaivePlayer,
  onOpenPlaybook,
  onInspectPlayer,
}: FranchiseRosterTabProps) {
  const [confirmWaiveId, setConfirmWaiveId] = useState<string | null>(null);
  const [waiveFeedback, setWaiveFeedback] = useState<string | null>(null);

  const userTeam = state.teams.find((t) => t.id === state.userTeamId)!;
  const starterSet = useMemo(() => new Set(state.customStarterIds), [state.customStarterIds]);

  const roster = useMemo(() => {
    return state.players
      .filter((p) => p.teamId === state.userTeamId)
      .sort((a, b) => {
        const aS = starterSet.has(a.id) ? 1 : 0;
        const bS = starterSet.has(b.id) ? 1 : 0;
        if (aS !== bS) return bS - aS;
        return b.ovr - a.ovr;
      });
  }, [state.players, state.userTeamId, starterSet]);

  const effectiveMinutesMap = useMemo(
    () =>
      state.customMinutesMap && Object.keys(state.customMinutesMap).length > 0
        ? state.customMinutesMap
        : buildDefaultMinutesMap(state.players, state.userTeamId, state.customStarterIds),
    [state.customMinutesMap, state.players, state.userTeamId, state.customStarterIds],
  );

  const totalPlannedMin = useMemo(
    () => roster.reduce((s, p) => s + (effectiveMinutesMap[p.id] ?? 0), 0),
    [roster, effectiveMinutesMap],
  );

  const canWaive = roster.length > NBA_CBA.MIN_ROSTER;
  const trainingDays = state.trainingDaysByFocus ?? {};
  const totalTrainingDays = Object.values(trainingDays).reduce((s, v) => s + (v ?? 0), 0);

  const handleWaiveClick = (p: FranchisePlayer) => {
    if (!canWaive) return;
    if (confirmWaiveId !== p.id) {
      setConfirmWaiveId(p.id);
      return;
    }
    const msg = onWaivePlayer(p.id);
    setConfirmWaiveId(null);
    setWaiveFeedback(msg);
  };

  const minColor =
    Math.abs(totalPlannedMin - 240) <= 5
      ? 'var(--accent-green)'
      : Math.abs(totalPlannedMin - 240) <= 15
        ? 'var(--accent-gold)'
        : 'var(--accent-red)';

  return (
    <div className="fr-stack">
      {/* Roster & 240-Min Rotation Table */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">
            👥 {userTeam.fullName} Kadro &amp; 240 Dk Rotasyon Planı ({roster.length}/{NBA_CBA.MAX_ROSTER})
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="season-tag" style={{ borderColor: minColor, color: minColor }}>
              Toplam: {totalPlannedMin} / 240 Dk
            </span>
            <button
              type="button"
              className="modal-close-btn"
              onClick={onAutoBalanceMinutes}
              title="İlk 5 ve en iyi 5 yedek arasında otomatik 240 dk dağıt"
            >
              Oto 240 Dk
            </button>
            <span className="season-tag">İlk 5: {state.customStarterIds.length}/5</span>
          </div>
        </div>

        {/* Back-to-Back Load Management Toggle Strip */}
        <div className="fr-load-toggle">
          <div>
            <strong>⚡ Back-to-Back Load Management</strong>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Açıkken üst üste 2. maçlarda 31+ yaş veya düşük dayanıklılıklı oyuncular <strong>-7 dk</strong> dinlendirilir ve B2B sakatlık riski <strong>%40</strong> düşer.
            </div>
          </div>
          <button
            type="button"
            className={`fr-pill-btn ${state.loadManagementB2B ? 'active' : ''}`}
            style={{ padding: '7px 14px', fontWeight: 700 }}
            onClick={onToggleLoadManagement}
          >
            {state.loadManagementB2B ? 'AÇIK ✓' : 'KAPALI'}
          </button>
        </div>

        {waiveFeedback && <div className="fr-alert-info">{waiveFeedback}</div>}

        <div style={{ overflowX: 'auto' }}>
          <table className="fr-table">
            <thead>
              <tr>
                <th>İlk 5</th>
                <th>Poz</th>
                <th>Oyuncu (24 Stat için dokun)</th>
                <th>Yaş</th>
                <th>OVR</th>
                <th>POT</th>
                <th>Hedef Dk</th>
                <th>Maaş</th>
                <th>PPG</th>
                <th>RPG</th>
                <th>APG</th>
                <th>Moral</th>
                <th>Sağlık</th>
                <th>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((p) => {
                const isStarter = starterSet.has(p.id);
                const st = state.playerStats[p.id];
                const gp = st?.gp ?? 0;
                const ppg = gp > 0 ? (st!.pts / gp).toFixed(1) : '—';
                const rpg = gp > 0 ? (st!.reb / gp).toFixed(1) : '—';
                const apg = gp > 0 ? (st!.ast / gp).toFixed(1) : '—';
                const moraleColor =
                  p.morale >= 80 ? 'var(--accent-green)' : p.morale >= 60 ? 'var(--accent-sky)' : p.morale >= 45 ? 'var(--accent-gold)' : 'var(--accent-red)';
                const injMeta = p.injury ? INJURY_TIER_META[p.injury.tier] : null;
                const isConfirming = confirmWaiveId === p.id;
                const targetMin = effectiveMinutesMap[p.id] ?? 0;
                return (
                  <tr key={p.id} className={isStarter ? 'fr-row-me' : ''}>
                    <td>
                      <button
                        type="button"
                        className={`fr-starter-toggle ${isStarter ? 'active' : ''}`}
                        onClick={() => onToggleStarter(p.id)}
                        title={isStarter ? 'İlk 5’ten çıkar' : 'İlk 5’e al'}
                      >
                        {isStarter ? '★' : '☆'}
                      </button>
                    </td>
                    <td>
                      <span className={`fm-pos-tag ${isStarter ? 'starter' : ''}`}>{p.pos}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="box-player-link fr-player-cell"
                        onClick={() => onInspectPlayer(p, userTeam.fullName)}
                      >
                        <PlayerAvatar
                          playerId={p.id}
                          name={p.name}
                          jersey={p.jersey}
                          ovr={p.ovr}
                          teamColor={userTeam.primaryColor}
                          size="xs"
                        />
                        <span>#{p.jersey} {p.name}</span>
                      </button>
                    </td>
                    <td>{p.age}</td>
                    <td>
                      <span className={ovrTierClass(p.ovr)}>{p.ovr}</span>
                    </td>
                    <td style={{ color: p.potential > p.ovr + 2 ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                      {p.potential}
                    </td>
                    <td>
                      <div className="fr-min-ctrl">
                        <input
                          type="range"
                          min={0}
                          max={42}
                          step={1}
                          value={targetMin}
                          onChange={(e) => onChangeMinutes(p.id, Number(e.target.value))}
                          aria-label={`${p.name} hedef dakika`}
                        />
                        <span className="mono" style={{ minWidth: 26, textAlign: 'right', fontSize: 11.5, color: targetMin > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          {targetMin}
                        </span>
                      </div>
                    </td>
                    <td className="mono">
                      ${p.salaryM}M <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>({p.contractExp})</span>
                    </td>
                    <td className="mono"><strong>{ppg}</strong></td>
                    <td className="mono">{rpg}</td>
                    <td className="mono">{apg}</td>
                    <td className="mono" style={{ color: moraleColor }}>{p.morale}</td>
                    <td>
                      {p.injury && injMeta ? (
                        <span
                          className="fr-status-pill"
                          style={{ color: injMeta.color, borderColor: injMeta.color, fontSize: 10 }}
                          title={`${p.injury.name} — ${injMeta.label}`}
                        >
                          {p.injury.daysRemaining}g • {injMeta.shortLabel}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--accent-green)', fontSize: 11 }}>Sağlıklı</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`fr-waive-btn ${isConfirming ? 'confirm' : ''}`}
                        disabled={!canWaive}
                        onClick={() => handleWaiveClick(p)}
                        onBlur={() => {
                          if (isConfirming) setConfirmWaiveId(null);
                        }}
                        title={
                          canWaive
                            ? `Oyuncuyu serbest bırak (Waive). $${p.salaryM}M maaş bu sezon Dead Cap kalır.`
                            : `Minimum ${NBA_CBA.MIN_ROSTER} oyuncu gereklidir.`
                        }
                      >
                        {isConfirming ? 'Emin misin?' : 'Waive'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom 2-column: Training Program + Default Coach Tactics */}
      <div className="fr-two-col">
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">🏋️ Sezonluk Antrenman Programı</h2>
            <span className="season-tag" title="Sezon sonu gelişimi yıl boyunca bu programda geçirilen gün oranına göre hesaplanır">
              {totalTrainingDays} Gün Birikimli
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--text-muted)' }}>
            Sezon arası gelişim bonusu, yıl boyunca bu programda geçirilen toplam gün payına göre verilir (son gün değiştirmek çalışmaz).
          </p>
          <div className="fr-training-grid">
            {(Object.keys(TRAINING_FOCUS_META) as TrainingFocus[]).map((key) => {
              const meta = TRAINING_FOCUS_META[key];
              const active = state.trainingFocus === key;
              const days = trainingDays[key] ?? 0;
              const pct = totalTrainingDays > 0 ? Math.round((days / totalTrainingDays) * 100) : 0;
              return (
                <button
                  key={key}
                  type="button"
                  className={`fr-training-card ${active ? 'active' : ''}`}
                  onClick={() => onChangeTraining(key)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                    <strong>{meta.label}</strong>
                    {days > 0 && (
                      <span className="mono" style={{ fontSize: 10, color: active ? 'var(--accent-orange)' : 'var(--text-muted)' }}>
                        {days}g (%{pct})
                      </span>
                    )}
                  </div>
                  <span className="fr-training-short">{meta.shortDesc}</span>
                  <span className="fr-training-detail">{meta.detail}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">📋 Varsayılan Maç Taktikleri &amp; Playbook</h2>
            <button type="button" className="cta-secondary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={onOpenPlaybook}>
              <ClipboardList size={14} />
              Koç Tahtası ({playbookCount} Set)
            </button>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            Bu ayarlar hem hızlı simüle edilen maçlarda hem de canlı 2D FM maçlarına başlarken otomatik olarak uygulanır.
          </p>

          <div className="form-grid-equal">
            <div className="field">
              <label htmlFor="fr-off-sys">Hücum Sistemi</label>
              <select
                id="fr-off-sys"
                className="select"
                value={state.userTactics.offenseSystem}
                onChange={(e) => onChangeTactics({ offenseSystem: e.target.value as CoachTactics['offenseSystem'] })}
              >
                <option value="pnr_heavy">Pick &amp; Roll Ağırlıklı</option>
                <option value="five_out">5-Out Spacing (Üçlük)</option>
                <option value="motion">Motion / Pas Trafiği</option>
                <option value="post_up">Alçak Post &amp; İçeriden</option>
                <option value="iso_star">Yıldız İzolasyon</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="fr-pace">Oyun Temposu</label>
              <select
                id="fr-pace"
                className="select"
                value={state.userTactics.pace}
                onChange={(e) => onChangeTactics({ pace: e.target.value as CoachTactics['pace'] })}
              >
                <option value="slow">Yavaş / Kontrollü</option>
                <option value="balanced">Dengeli</option>
                <option value="fast">Hızlı / Transition</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="fr-def-scheme">Savunma Şeması</label>
              <select
                id="fr-def-scheme"
                className="select"
                value={state.userTactics.defenseScheme}
                onChange={(e) => onChangeTactics({ defenseScheme: e.target.value as CoachTactics['defenseScheme'] })}
              >
                <option value="man">Adam Adama</option>
                <option value="switch">Switch (Her Şeyi Değiş)</option>
                <option value="zone_23">2-3 Alan Savunması</option>
                <option value="drop">Drop (Çember Koru)</option>
                <option value="press">Tam Saha Baskı</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="fr-reb-focus">Ribaund / Geçiş</label>
              <select
                id="fr-reb-focus"
                className="select"
                value={state.userTactics.reboundFocus}
                onChange={(e) => onChangeTactics({ reboundFocus: e.target.value as CoachTactics['reboundFocus'] })}
              >
                <option value="balanced">Dengeli</option>
                <option value="crash_glass">Hücum Ribaunduna Saldır</option>
                <option value="protect_transition">Geçiş Savunmasına Koş</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="fr-opt-1">1. Hücum Opsiyonu</label>
              <select
                id="fr-opt-1"
                className="select"
                value={state.userTactics.primaryOptionId ?? ''}
                onChange={(e) => onChangeTactics({ primaryOptionId: e.target.value || null })}
              >
                {roster.slice(0, 10).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.pos} • {p.ovr})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="fr-opt-2">2. Hücum Opsiyonu</label>
              <select
                id="fr-opt-2"
                className="select"
                value={state.userTactics.secondaryOptionId ?? ''}
                onChange={(e) => onChangeTactics({ secondaryOptionId: e.target.value || null })}
              >
                {roster.slice(0, 10).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.pos} • {p.ovr})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
