import { useMemo, useState } from 'react';
import {
  getTeamCapSummary,
  NBA_CBA,
  type FranchisePlayer,
  type FranchiseState,
  type Position,
} from '@nba-rpg/sim-core';
import { Award, FastForward, Play, Sparkles, UserPlus } from 'lucide-react';

interface FranchiseOffseasonTabProps {
  state: FranchiseState;
  onStartDraft: () => void;
  onDraftSelect: (prospectId?: string) => void;
  onSimDraft: (stopAtUser: boolean) => void;
  onEnterFreeAgency: () => void;
  onOfferFreeAgent: (playerId: string, salaryM: number, years: number) => string;
  onAdvanceFaDay: () => void;
  onStartNextSeason: () => void;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
}

function formatHeight(inches: number): string {
  const ft = Math.floor(inches / 12);
  const rem = inches % 12;
  return `${ft}'${rem}"`;
}

export function FranchiseOffseasonTab({
  state,
  onStartDraft,
  onDraftSelect,
  onSimDraft,
  onEnterFreeAgency,
  onOfferFreeAgent,
  onAdvanceFaDay,
  onStartNextSeason,
  onInspectPlayer,
}: FranchiseOffseasonTabProps) {
  const [posFilter, setPosFilter] = useState<'ALL' | Position>('ALL');
  const [faFilter, setFaFilter] = useState<'bird' | 'all' | Position>('all');
  const [offerPlayerId, setOfferPlayerId] = useState<string | null>(null);
  const [offerSalary, setOfferSalary] = useState<number>(10);
  const [offerYears, setOfferYears] = useState<number>(3);
  const [faMessage, setFaMessage] = useState<string | null>(null);

  const teamMap = useMemo(() => new Map(state.teams.map((t) => [t.id, t])), [state.teams]);
  const cap = useMemo(() => getTeamCapSummary(state, state.userTeamId), [state]);

  if (
    state.phase !== 'offseason_awards' &&
    state.phase !== 'offseason_draft' &&
    state.phase !== 'offseason_free_agency'
  ) {
    return (
      <section className="section-card">
        <div className="fr-empty-note">
          Sezon Arası Merkezi (Ödüller, Oyuncu Gelişimi, 120 Adaylı NBA Draft Odası ve Free Agency) NBA Finali tamamlandığında burada açılır.
        </div>
      </section>
    );
  }

  // === STEP 1: AWARDS & PLAYER PROGRESSION ===
  if (state.phase === 'offseason_awards') {
    const aw = state.lastAwards;
    const champ = aw ? teamMap.get(aw.championTeamId) : null;
    const myReport = state.progressionReport.filter((r) => r.teamId === state.userTeamId);
    const leagueRetired = state.progressionReport.filter((r) => r.retired && r.teamId !== state.userTeamId).slice(0, 8);

    return (
      <div className="fr-stack">
        <section className="section-card fr-hero-card">
          <div className="section-head">
            <h2 className="section-title">
              <Award size={18} /> {state.seasonYear}-{String((state.seasonYear + 1) % 100).padStart(2, '0')} SEZON ÖDÜLLERİ
            </h2>
            <button type="button" className="cta-primary" onClick={onStartDraft}>
              <Sparkles size={16} />
              NBA Draft Odasına Geç →
            </button>
          </div>

          {aw && (
            <>
              <div className="fr-champ-banner" style={{ borderColor: champ?.primaryColor ?? 'var(--accent-gold)' }}>
                <span className="fr-team-pill lg" style={{ background: champ?.primaryColor ?? '#f97316' }}>
                  {champ?.abbrev ?? aw.championTeamId}
                </span>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--accent-gold)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    🏆 NBA Şampiyonu
                  </div>
                  <strong style={{ fontFamily: 'var(--font-display)', fontSize: 26 }}>
                    {champ?.fullName ?? aw.championTeamId}
                  </strong>
                  {aw.finalsMvp && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Finaller MVP: <strong>{aw.finalsMvp.name}</strong> ({aw.finalsMvp.summary})
                    </div>
                  )}
                </div>
              </div>

              <div className="fr-awards-grid">
                {[
                  { title: 'MVP (En Değerli Oyuncu)', data: aw.mvp },
                  { title: 'DPOY (Yılın Savunmacısı)', data: aw.dpoy },
                  { title: 'ROY (Yılın Çaylağı)', data: aw.roy },
                  { title: '6MOY (Yılın 6. Adamı)', data: aw.sixthMan },
                  { title: 'MIP (En Çok Gelişen)', data: aw.mip },
                ].map((card) => (
                  <div key={card.title} className="fr-award-card">
                    <span className="mini-stat-label">{card.title}</span>
                    <strong>{card.data?.name ?? '—'}</strong>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {card.data ? `${teamMap.get(card.data.teamId)?.abbrev ?? card.data.teamId} • ${card.data.summary}` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Player Progression / Aging / Retirements */}
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">📈 Kadro Gelişim, Yaşlanma &amp; Emeklilik Raporu</h2>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="fr-table compact">
              <thead>
                <tr>
                  <th>Oyuncu</th>
                  <th>Poz</th>
                  <th>Yeni Yaş</th>
                  <th>Eski OVR</th>
                  <th>Yeni OVR</th>
                  <th>Değişim</th>
                  <th>Not</th>
                </tr>
              </thead>
              <tbody>
                {myReport.map((r) => (
                  <tr key={r.playerId}>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.pos}</td>
                    <td className="mono">{r.age}</td>
                    <td className="mono">{r.oldOvr}</td>
                    <td className="mono"><strong>{r.retired ? '—' : r.newOvr}</strong></td>
                    <td
                      className="mono"
                      style={{
                        color: r.retired
                          ? 'var(--accent-gold)'
                          : r.delta > 0
                            ? 'var(--accent-green)'
                            : r.delta < 0
                              ? 'var(--accent-red)'
                              : 'var(--text-muted)',
                      }}
                    >
                      {r.retired ? 'EMEKLİ' : r.delta > 0 ? `+${r.delta}` : r.delta}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {leagueRetired.length > 0 && (
            <div className="fr-empty-note" style={{ marginTop: 6 }}>
              <strong>Ligde Emekli Olanlar:</strong>{' '}
              {leagueRetired.map((r) => `${r.name} (${r.age})`).join(', ')}
            </div>
          )}
        </section>
      </div>
    );
  }

  // === STEP 2: NBA DRAFT ROOM ===
  if (state.phase === 'offseason_draft') {
    const isFinished = state.draftCurrentIndex >= state.draftOrder.length;
    const currentSlot = !isFinished ? state.draftOrder[state.draftCurrentIndex] : null;
    const isUserClock = currentSlot?.teamId === state.userTeamId;
    const available = state.draftClass.filter(
      (p) => !p.draftedByTeamId && (posFilter === 'ALL' || p.pos === posFilter),
    );
    const recentPicks = state.draftOrder.slice(Math.max(0, state.draftCurrentIndex - 8), state.draftCurrentIndex).reverse();
    const userDrafted = state.draftOrder.filter((s) => s.teamId === state.userTeamId && s.selectedPlayerName);

    return (
      <div className="fr-stack">
        <section className="section-card fr-hero-card">
          <div className="section-head">
            <h2 className="section-title">🎓 {state.seasonYear + 1} NBA DRAFT ODASI (2 Tur • 60 Seçim)</h2>
            <span className="season-tag">
              {isFinished
                ? 'Draft Tamamlandı ✓'
                : `Sıra #${currentSlot!.pickNumber} (${currentSlot!.round}. Tur) — ${currentSlot!.teamId}`}
            </span>
          </div>

          {isFinished ? (
            <div className="fr-action-row">
              <button type="button" className="cta-primary" onClick={onEnterFreeAgency}>
                <UserPlus size={16} />
                Free Agency Pazarına Geç →
              </button>
            </div>
          ) : (
            <>
              <div className={isUserClock ? 'fr-alert-info' : 'fr-empty-note'}>
                {isUserClock
                  ? `🔥 SIRA SENDE! #${currentSlot!.pickNumber} numaralı seçimle aşağıdaki listeden bir aday seçebilir veya AI'ye seçtirebilirsin.`
                  : `Şu an seçim sırası ${teamMap.get(currentSlot!.teamId)?.fullName ?? currentSlot!.teamId} takımında.`}
              </div>
              <div className="fr-sim-btn-grid">
                {isUserClock ? (
                  <button type="button" className="cta-secondary" onClick={() => onDraftSelect()}>
                    AI Benim Yerime Seçsin
                  </button>
                ) : (
                  <>
                    <button type="button" className="cta-primary" onClick={() => onSimDraft(true)}>
                      <FastForward size={15} />
                      Sırama Kadar Simüle Et
                    </button>
                    <button type="button" className="cta-secondary" onClick={() => onDraftSelect()}>
                      1 Seçim İlerlet
                    </button>
                  </>
                )}
                <button type="button" className="modal-close-btn" onClick={() => onSimDraft(false)}>
                  Draft’ı Tamamla
                </button>
              </div>
            </>
          )}
        </section>

        <div className="fr-tab-grid">
          {/* Prospect Board */}
          <section className="section-card fr-col-main">
            <div className="section-head">
              <h2 className="section-title">📋 Draft Aday Havuzu ({available.length} Kalan)</h2>
              <div className="fr-pill-group">
                {(['ALL', 'PG', 'SG', 'SF', 'PF', 'C'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    className={`fr-pill-btn ${posFilter === pos ? 'active' : ''}`}
                    onClick={() => setPosFilter(pos)}
                  >
                    {pos === 'ALL' ? 'Tümü' : pos}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="fr-table compact">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Poz</th>
                    <th>Aday</th>
                    <th>Okul / Kulüp</th>
                    <th>Yaş</th>
                    <th>Boy</th>
                    <th>OVR</th>
                    <th>POT</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {available.slice(0, 35).map((pr, idx) => (
                    <tr key={pr.id}>
                      <td className="mono">{idx + 1}</td>
                      <td><span className="fm-pos-tag">{pr.pos}</span></td>
                      <td>
                        <strong>{pr.name}</strong>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{pr.archetypeLabel}</div>
                      </td>
                      <td style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{pr.college}</td>
                      <td className="mono">{pr.age}</td>
                      <td className="mono">{formatHeight(pr.heightIn)}</td>
                      <td><span className="ovr-badge">{pr.ovr}</span></td>
                      <td className="mono" style={{ color: 'var(--accent-green)' }}><strong>{pr.potential}</strong></td>
                      <td>
                        <button
                          type="button"
                          className="cta-primary"
                          style={{ padding: '5px 10px', fontSize: 11 }}
                          disabled={!isUserClock}
                          onClick={() => onDraftSelect(pr.id)}
                        >
                          Seç
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Draft Ticker & User Picks */}
          <div className="fr-col-side">
            <section className="section-card">
              <div className="section-head">
                <h2 className="section-title">⭐ Senin Seçimlerin ({userDrafted.length})</h2>
              </div>
              {userDrafted.length === 0 ? (
                <div className="fr-empty-note">Henüz draft seçimi yapmadın.</div>
              ) : (
                <div className="fr-news-list">
                  {userDrafted.map((s) => (
                    <div key={s.pickId} className="fr-news-item important">
                      <strong>#{s.pickNumber} • {s.selectedPlayerName}</strong>
                      <span className="fr-news-detail">{s.round}. Tur (Orijinal: {s.originalTeamId})</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="section-card">
              <div className="section-head">
                <h2 className="section-title">📣 Son Seçimler</h2>
              </div>
              <div className="fr-news-list">
                {recentPicks.length === 0 ? (
                  <div className="fr-empty-note">Draft henüz başlamadı.</div>
                ) : (
                  recentPicks.map((s) => (
                    <div key={s.pickId} className="fr-news-item">
                      <div className="fr-news-head">
                        <strong>#{s.pickNumber} {s.teamId}: {s.selectedPlayerName}</strong>
                        <span className="fr-news-date">{s.round}. Tur</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  // === STEP 3: FREE AGENCY MARKET ===
  const faList = state.freeAgents.filter((p) => {
    const m = state.faMarket[p.id];
    if (faFilter === 'bird') return m?.isBirdRightsForUser;
    if (faFilter !== 'all') return p.pos === faFilter;
    return true;
  });

  const openOfferFor = (p: FranchisePlayer) => {
    const m = state.faMarket[p.id];
    setOfferPlayerId(p.id);
    setOfferSalary(m?.askingSalaryM ?? NBA_CBA.VET_MIN_M);
    setOfferYears(m?.askingYears ?? 2);
    setFaMessage(null);
  };

  const handleSubmitOffer = () => {
    if (!offerPlayerId) return;
    const msg = onOfferFreeAgent(offerPlayerId, offerSalary, offerYears);
    setFaMessage(msg);
    if (!state.freeAgents.some((x) => x.id === offerPlayerId)) {
      setOfferPlayerId(null);
    }
  };

  const offerTarget = offerPlayerId ? state.freeAgents.find((p) => p.id === offerPlayerId) ?? null : null;
  const offerMarket = offerPlayerId ? state.faMarket[offerPlayerId] : null;

  return (
    <div className="fr-stack">
      <section className="section-card fr-hero-card">
        <div className="section-head">
          <h2 className="section-title">✍️ {state.seasonYear + 1} FREE AGENCY PAZARI (Gün {state.faDay})</h2>
          <span className="fr-status-pill" style={{ color: cap.statusColor, borderColor: cap.statusColor }}>
            {cap.statusLabel} • ${cap.payrollM}M
          </span>
        </div>

        <div className="mini-stats-strip">
          <div className="mini-stat">
            <span className="mini-stat-label">Cap Boşluğu</span>
            <span className="mini-stat-val" style={{ color: cap.capSpaceM > 0 ? 'var(--accent-green)' : 'var(--text-muted)' }}>
              ${Math.max(0, cap.capSpaceM).toFixed(1)}M
            </span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">MLE Hakkı</span>
            <span className="mini-stat-val" style={{ color: !state.userMleUsed ? 'var(--accent-sky)' : 'var(--text-muted)' }}>
              {state.userMleUsed ? 'Kullanıldı' : `$${NBA_CBA.MLE_M}M`}
            </span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Vet Min</span>
            <span className="mini-stat-val">${NBA_CBA.VET_MIN_M}M</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Kadro Sayısı</span>
            <span className="mini-stat-val">{cap.rosterCount} / {NBA_CBA.MAX_ROSTER}</span>
          </div>
        </div>

        {faMessage && <div className="fr-alert-info">{faMessage}</div>}

        <div className="fr-action-row">
          <button type="button" className="cta-secondary" onClick={onAdvanceFaDay}>
            <FastForward size={15} />
            1 FA Günü İlerlet (AI İmzalar &amp; Fiyatlar Düşer)
          </button>
          <button type="button" className="cta-primary" onClick={onStartNextSeason}>
            <Play size={16} fill="currentColor" />
            Free Agency’yi Bitir &amp; {state.seasonYear + 1}-{String((state.seasonYear + 2) % 100).padStart(2, '0')} Sezonunu Başlat!
          </button>
        </div>
      </section>

      {/* Active Offer Drawer */}
      {offerTarget && offerMarket && (
        <section className="section-card" style={{ borderColor: 'var(--accent-orange)' }}>
          <div className="section-head">
            <h2 className="section-title">
              📝 Kontrat Teklifi: {offerTarget.name} ({offerTarget.pos} • {offerTarget.ovr} OVR)
            </h2>
            <button type="button" className="modal-close-btn" onClick={() => setOfferPlayerId(null)}>
              Vazgeç
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Oyuncu beklentisi: <strong>${offerMarket.askingSalaryM}M / yıl × {offerMarket.askingYears} yıl</strong>
            {offerMarket.isBirdRightsForUser && (
              <span style={{ color: 'var(--accent-gold)', marginLeft: 8 }}>★ Bird Hakları (Cap üstünde imzalayabilirsin!)</span>
            )}
          </div>
          <div className="form-grid-equal">
            <div className="field">
              <label htmlFor="fa-sal-range">Yıllık Maaş: ${offerSalary.toFixed(1)}M</label>
              <input
                id="fa-sal-range"
                type="range"
                min={NBA_CBA.VET_MIN_M}
                max={NBA_CBA.MAX_CONTRACT_M}
                step={0.4}
                value={offerSalary}
                onChange={(e) => setOfferSalary(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="fa-yrs-sel">Kontrat Süresi</label>
              <select
                id="fa-yrs-sel"
                className="select"
                value={offerYears}
                onChange={(e) => setOfferYears(Number(e.target.value))}
              >
                <option value={1}>1 Yıl (${offerSalary.toFixed(1)}M Toplam)</option>
                <option value={2}>2 Yıl (${(offerSalary * 2).toFixed(1)}M Toplam)</option>
                <option value={3}>3 Yıl (${(offerSalary * 3).toFixed(1)}M Toplam)</option>
                <option value={4}>4 Yıl (${(offerSalary * 4).toFixed(1)}M Toplam)</option>
              </select>
            </div>
          </div>
          <button type="button" className="cta-primary" onClick={handleSubmitOffer}>
            Teklifi Sun (${offerSalary.toFixed(1)}M × {offerYears} Yıl)
          </button>
        </section>
      )}

      {/* Free Agent Pool */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">Serbest Oyuncular ({faList.length})</h2>
          <div className="fr-pill-group">
            {(
              [
                ['all', 'Tümü'],
                ['bird', 'Kendi Oyuncularım (Bird)'],
                ['PG', 'PG'],
                ['SG', 'SG'],
                ['SF', 'SF'],
                ['PF', 'PF'],
                ['C', 'C'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`fr-pill-btn ${faFilter === k ? 'active' : ''}`}
                onClick={() => setFaFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="fr-table compact">
            <thead>
              <tr>
                <th>Poz</th>
                <th>Oyuncu</th>
                <th>Yaş</th>
                <th>OVR</th>
                <th>POT</th>
                <th>Beklenti</th>
                <th>Hak</th>
                <th>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {faList.slice(0, 45).map((p) => {
                const m = state.faMarket[p.id];
                const isRejected = Boolean(m?.rejectedByUserOffer);
                const isCooldown = Boolean(!isRejected && m?.cooldownUntilFaDay && state.faDay < m.cooldownUntilFaDay);
                const offersLeft = Math.max(0, 2 - (m?.userOfferCount ?? 0));
                return (
                  <tr key={p.id} className={m?.isBirdRightsForUser ? 'fr-row-me' : ''}>
                    <td><span className="fm-pos-tag">{p.pos}</span></td>
                    <td>
                      <button
                        type="button"
                        className="box-player-link"
                        onClick={() => onInspectPlayer(p, 'Serbest Oyuncu (FA)')}
                      >
                        {p.name}
                      </button>
                    </td>
                    <td className="mono">{p.age}</td>
                    <td><span className="ovr-badge">{p.ovr}</span></td>
                    <td className="mono">{p.potential}</td>
                    <td className="mono">
                      ${m?.askingSalaryM ?? NBA_CBA.VET_MIN_M}M × {m?.askingYears ?? 1}Y
                    </td>
                    <td>
                      {m?.isBirdRightsForUser ? (
                        <span style={{ color: 'var(--accent-gold)', fontSize: 11, fontWeight: 700 }}>★ Bird</span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>FA</span>
                      )}
                    </td>
                    <td>
                      {isRejected ? (
                        <span style={{ color: 'var(--accent-red)', fontSize: 11, fontWeight: 700 }}>
                          Görüşmeyi Kesti
                        </span>
                      ) : isCooldown ? (
                        <span style={{ color: 'var(--accent-gold)', fontSize: 11, fontWeight: 600 }}>
                          1 Gün Bekle ({offersLeft} hak)
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="cta-secondary"
                          style={{ padding: '5px 10px', fontSize: 11 }}
                          onClick={() => openOfferFor(p)}
                        >
                          {offersLeft === 1 ? 'Son Teklif' : 'Teklif Ver'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
