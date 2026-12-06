import { useMemo, useState } from 'react';
import {
  getMaxAllowedContractYears,
  getTeamCapSummary,
  NBA_CBA,
  type DraftProspectItem,
  type FranchisePlayer,
  type FranchiseState,
  type Position,
  type ProspectRiskTag,
} from '@nba-rpg/sim-core';
import { Award, FastForward, Play, Search, Sparkles, UserPlus } from 'lucide-react';
import { PlayerAvatar } from '../PlayerAvatar';
import { ovrTierClass, TeamCrest } from '../TeamCrest';

interface FranchiseOffseasonTabProps {
  state: FranchiseState;
  onStartDraft: () => void;
  onDraftSelect: (prospectId?: string) => void;
  onSimDraft: (stopAtUser: boolean) => void;
  onScoutProspect: (prospectId: string) => string;
  onEnterFreeAgency: () => void;
  onOfferFreeAgent: (playerId: string, salaryM: number, years: number) => string;
  onAdvanceFaDay: () => void;
  onStartNextSeason: () => void;
  onAcceptJobOffer: (teamId: string) => void;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
}

function formatHeight(inches: number): string {
  const ft = Math.floor(inches / 12);
  const rem = inches % 12;
  return `${ft}'${rem}"`;
}

const RISK_TAG_META: Record<ProspectRiskTag, { label: string; color: string }> = {
  steal: { label: '💎 Gizli Cevher', color: '#22c55e' },
  bust_risk: { label: '⚠️ Bust Riski', color: '#ef4444' },
  boom_bust: { label: '⚡ Yüksek Tavan', color: '#facc15' },
  safe: { label: '🎯 Güvenli', color: '#38bdf8' },
};

function formatProspectOvr(pr: DraftProspectItem): { text: string; exact: boolean } {
  const lvl = pr.scoutedLevel ?? 0;
  if (lvl >= 2 || (pr.scoutOvrMin === undefined && pr.scoutOvrMax === undefined)) {
    return { text: String(pr.ovr), exact: true };
  }
  return { text: `${pr.scoutOvrMin}–${pr.scoutOvrMax}`, exact: false };
}

function formatProspectPot(pr: DraftProspectItem): { text: string; exact: boolean } {
  const lvl = pr.scoutedLevel ?? 0;
  if (lvl >= 2 || (pr.scoutPotMin === undefined && pr.scoutPotMax === undefined)) {
    return { text: String(pr.potential), exact: true };
  }
  return { text: `${pr.scoutPotMin}–${pr.scoutPotMax}`, exact: false };
}

export function FranchiseOffseasonTab({
  state,
  onStartDraft,
  onDraftSelect,
  onSimDraft,
  onScoutProspect,
  onEnterFreeAgency,
  onOfferFreeAgent,
  onAdvanceFaDay,
  onStartNextSeason,
  onAcceptJobOffer,
  onInspectPlayer,
}: FranchiseOffseasonTabProps) {
  const [posFilter, setPosFilter] = useState<'ALL' | Position>('ALL');
  const [faFilter, setFaFilter] = useState<'bird' | 'all' | Position>('all');
  const [offerPlayerId, setOfferPlayerId] = useState<string | null>(null);
  const [offerSalary, setOfferSalary] = useState<number>(10);
  const [offerYears, setOfferYears] = useState<number>(3);
  const [faMessage, setFaMessage] = useState<string | null>(null);
  const [scoutMessage, setScoutMessage] = useState<string | null>(null);

  const teamMap = useMemo(() => new Map(state.teams.map((t) => [t.id, t])), [state.teams]);
  const cap = useMemo(() => getTeamCapSummary(state, state.userTeamId), [state]);
  const scoutsLeft = state.scoutingPointsLeft ?? 10;

  const handleScoutClick = (prospectId: string) => {
    const msg = onScoutProspect(prospectId);
    setScoutMessage(msg);
  };

  // === IN-SEASON MOCK DRAFT & SCOUTING ROOM (Draft Fog of War!) ===
  if (
    state.phase !== 'offseason_awards' &&
    state.phase !== 'offseason_draft' &&
    state.phase !== 'offseason_free_agency'
  ) {
    const upcomingYear = state.seasonYear + 1;
    const myUpcomingPicks = state.draftPicks
      .filter((pk) => pk.ownerTeamId === state.userTeamId && pk.year === upcomingYear)
      .sort((a, b) => a.round - b.round);
    const mockList = state.draftClass.filter(
      (p) => !p.draftedByTeamId && (posFilter === 'ALL' || p.pos === posFilter),
    );

    return (
      <div className="fr-stack">
        <section className="section-card fr-hero-card">
          <div className="section-head">
            <h2 className="section-title">
              <Search size={17} /> {upcomingYear} Mock Draft &amp; Scouting Odası (Sis Perdesi)
            </h2>
            <span
              className="season-tag"
              style={{
                borderColor: scoutsLeft > 0 ? 'var(--accent-sky)' : 'var(--text-muted)',
                color: scoutsLeft > 0 ? 'var(--accent-sky)' : 'var(--text-muted)',
              }}
            >
              🔍 Kalan Scout Hakkı: {scoutsLeft} / 10
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            Gözlemlenmemiş adaylar <strong>belirsizlik aralığı (Fog of War)</strong> ile görünür — Mock Draft’ta gizli cevherler (💎 Steal) ve şişirilmiş riskler (⚠️ Bust) saklıdır!
            <strong> 1. Gözlem (-1 Hak):</strong> Aralığı daraltır ve güçlü yönü açar. <strong>2. Özel İdman (-1 Hak):</strong> Kesin OVR/POT ve risk etiketini açar.
          </p>
          <div className="fr-info-row">
            <span>🎟️ {upcomingYear} Draft Hakların:</span>
            <strong>
              {myUpcomingPicks.length > 0
                ? myUpcomingPicks.map((pk) => `${pk.round}. Tur (${pk.originalTeamId})`).join(' • ')
                : 'Bu yıl için draft hakkın yok (takasla alabilirsin)'}
            </strong>
          </div>
          {scoutMessage && <div className="fr-alert-info">{scoutMessage}</div>}
        </section>

        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">📋 {upcomingYear} Mock Draft Sıralaması ({mockList.length} Aday)</h2>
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

          {mockList.length === 0 ? (
            <div className="fr-empty-note">
              Draft sınıfı yeni sezon başında veya Draft Odası açıldığında otomatik yüklenir.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="fr-table compact">
                <thead>
                  <tr>
                    <th>Mock</th>
                    <th>Poz</th>
                    <th>Aday &amp; Scout Raporu</th>
                    <th>Okul / Kulüp</th>
                    <th>Yaş</th>
                    <th>Boy</th>
                    <th>OVR</th>
                    <th>POT</th>
                    <th>Scouting</th>
                  </tr>
                </thead>
                <tbody>
                  {mockList.slice(0, 40).map((pr, idx) => {
                    const lvl = pr.scoutedLevel ?? 0;
                    const ovrDisp = formatProspectOvr(pr);
                    const potDisp = formatProspectPot(pr);
                    const risk = pr.riserTag ? RISK_TAG_META[pr.riserTag] : null;
                    return (
                      <tr key={pr.id} className={lvl >= 2 ? 'fr-row-me' : ''}>
                        <td className="mono">#{idx + 1}</td>
                        <td><span className="fm-pos-tag">{pr.pos}</span></td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong>{pr.name}</strong>
                            {lvl >= 2 && risk && (
                              <span className="fr-scout-tag" style={{ color: risk.color, borderColor: risk.color }}>
                                {risk.label}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 10.5, color: lvl >= 1 ? 'var(--accent-sky)' : 'var(--text-muted)' }}>
                            {lvl >= 1 && pr.strengthsNote ? `✓ ${pr.strengthsNote}` : pr.archetypeLabel}
                          </div>
                        </td>
                        <td style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{pr.college}</td>
                        <td className="mono">{pr.age}</td>
                        <td className="mono">{formatHeight(pr.heightIn)}</td>
                        <td>
                          {ovrDisp.exact ? (
                            <span className="ovr-badge">{ovrDisp.text}</span>
                          ) : (
                            <span className="fr-fog-range">{ovrDisp.text}</span>
                          )}
                        </td>
                        <td className="mono" style={{ color: potDisp.exact ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                          <strong>{potDisp.text}</strong>
                        </td>
                        <td>
                          {lvl >= 2 ? (
                            <span style={{ fontSize: 11, color: 'var(--accent-green)', fontWeight: 700 }}>
                              Tam Rapor ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="cta-secondary"
                              style={{ padding: '4px 9px', fontSize: 11 }}
                              disabled={scoutsLeft <= 0}
                              onClick={() => handleScoutClick(pr.id)}
                            >
                              {lvl === 0 ? '🔍 Gözlemle (-1)' : '🏋️ Özel İdman (-1)'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  // === STEP 1: AWARDS, OWNER GM GRADE & PLAYER PROGRESSION ===
  if (state.phase === 'offseason_awards') {
    const aw = state.lastAwards;
    const champ = aw ? teamMap.get(aw.championTeamId) : null;
    const owner = state.ownerExpectation;
    const isFired = Boolean(owner?.firedByOwner && owner.jobOffers && owner.jobOffers.length > 0);
    const myReport = state.progressionReport.filter((r) => r.teamId === state.userTeamId);
    const leagueRetired = state.progressionReport.filter((r) => r.retired && r.teamId !== state.userTeamId).slice(0, 8);

    return (
      <div className="fr-stack">
        {isFired && owner?.jobOffers && (
          <section
            className="section-card"
            style={{
              borderColor: 'var(--accent-red)',
              background: 'linear-gradient(135deg, rgba(239,68,68,0.14), rgba(15,23,42,0.92))',
            }}
          >
            <div className="section-head">
              <h2 className="section-title" style={{ color: '#fca5a5' }}>
                🚨 GÖREVDEN ALINDIN — YENİ KULÜP TEKLİFLERİ
              </h2>
              <span className="season-tag" style={{ borderColor: 'var(--accent-red)', color: '#fca5a5' }}>
                Güven: %{owner.confidence}
              </span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '4px 0 12px' }}>
              {owner.lastSeasonSummary} Kariyerine devam etmek için aşağıdaki 3 kulüpten birinin GM teklifini kabul etmelisin:
            </p>
            <div className="fr-awards-grid">
              {owner.jobOffers.map((offer) => (
                <div
                  key={offer.teamId}
                  className="fr-award-card"
                  style={{
                    borderColor: offer.primaryColor,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <TeamCrest abbrev={offer.teamAbbrev} primaryColor={offer.primaryColor} size="md" />
                    <div>
                      <strong style={{ fontSize: 14 }}>{offer.teamName}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Geçen Sezon: {offer.lastWins}G–{offer.lastLosses}M • En İyi: {offer.topOvr} OVR • Cap: ${offer.capSpaceM}M
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{offer.reason}</div>
                  <button
                    type="button"
                    className="cta-primary"
                    style={{ width: '100%', justifyContent: 'center', padding: '7px 10px', fontSize: 12 }}
                    onClick={() => onAcceptJobOffer(offer.teamId)}
                  >
                    Teklifi Kabul Et &amp; GM Ol →
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {owner && owner.lastSeasonGrade && !isFired && (
          <section className="section-card fr-owner-card">
            <div className="section-head">
              <h2 className="section-title">🏛️ Kulüp Sahibi Sezon Sonu GM Karnesi</h2>
              <span className="season-tag">Yönetim Güveni: %{owner.confidence}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <div className="fr-grade-badge">{owner.lastSeasonGrade}</div>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Hedef: {owner.goalLabel}</div>
                <strong style={{ fontSize: 14 }}>{owner.lastSeasonSummary}</strong>
              </div>
            </div>
          </section>
        )}

        <section className="section-card fr-hero-card">
          <div className="section-head">
            <h2 className="section-title">
              <Award size={18} /> {state.seasonYear}-{String((state.seasonYear + 1) % 100).padStart(2, '0')} SEZON ÖDÜLLERİ
            </h2>
            <button
              type="button"
              className="cta-primary"
              disabled={isFired}
              title={isFired ? 'Önce yukarıdan yeni bir kulüp teklifi kabul etmelisin!' : undefined}
              onClick={onStartDraft}
            >
              <Sparkles size={16} />
              {isFired ? 'Önce Yeni Kulüp Seç ↑' : 'NBA Draft Odasına Geç →'}
            </button>
          </div>

          {aw && (
            <>
              <div className="fr-champ-banner" style={{ borderColor: champ?.primaryColor ?? 'var(--accent-gold)' }}>
                <TeamCrest
                  abbrev={champ?.abbrev ?? aw.championTeamId}
                  primaryColor={champ?.primaryColor ?? '#f97316'}
                  secondaryColor={champ?.secondaryColor}
                  size="xl"
                />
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
                ].map((card) => {
                  const tm = card.data ? teamMap.get(card.data.teamId) : null;
                  return (
                    <div key={card.title} className="fr-award-card">
                      <div className="fr-leader-row">
                        {card.data && (
                          <PlayerAvatar
                            playerId={card.data.playerId}
                            name={card.data.name}
                            teamColor={tm?.primaryColor}
                            ovr={90}
                            size="md"
                          />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                          <span className="mini-stat-label">{card.title}</span>
                          <strong>{card.data?.name ?? '—'}</strong>
                          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                            {card.data ? `${tm?.abbrev ?? card.data.teamId} • ${card.data.summary}` : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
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
          {/* Prospect Board (Fog of War preserved from regular season!) */}
          <section className="section-card fr-col-main">
            <div className="section-head">
              <h2 className="section-title">
                📋 Draft Aday Havuzu ({available.length} Kalan • 🔍 {scoutsLeft} Hak)
              </h2>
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

            {scoutMessage && <div className="fr-alert-info">{scoutMessage}</div>}

            <div style={{ overflowX: 'auto' }}>
              <table className="fr-table compact">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Poz</th>
                    <th>Aday &amp; Scout</th>
                    <th>Okul</th>
                    <th>Yaş</th>
                    <th>Boy</th>
                    <th>OVR</th>
                    <th>POT</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {available.slice(0, 35).map((pr, idx) => {
                    const lvl = pr.scoutedLevel ?? 0;
                    const ovrDisp = formatProspectOvr(pr);
                    const potDisp = formatProspectPot(pr);
                    const risk = pr.riserTag ? RISK_TAG_META[pr.riserTag] : null;
                    return (
                      <tr key={pr.id} className={lvl >= 2 ? 'fr-row-me' : ''}>
                        <td className="mono">{idx + 1}</td>
                        <td><span className="fm-pos-tag">{pr.pos}</span></td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <strong>{pr.name}</strong>
                            {lvl >= 2 && risk && (
                              <span className="fr-scout-tag" style={{ color: risk.color, borderColor: risk.color }}>
                                {risk.label}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 10, color: lvl >= 1 ? 'var(--accent-sky)' : 'var(--text-muted)' }}>
                            {lvl >= 1 && pr.strengthsNote ? `✓ ${pr.strengthsNote}` : pr.archetypeLabel}
                          </div>
                        </td>
                        <td style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{pr.college}</td>
                        <td className="mono">{pr.age}</td>
                        <td className="mono">{formatHeight(pr.heightIn)}</td>
                        <td>
                          {ovrDisp.exact ? (
                            <span className="ovr-badge">{ovrDisp.text}</span>
                          ) : (
                            <span className="fr-fog-range">{ovrDisp.text}</span>
                          )}
                        </td>
                        <td className="mono" style={{ color: potDisp.exact ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                          <strong>{potDisp.text}</strong>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                            {lvl < 2 && scoutsLeft > 0 && (
                              <button
                                type="button"
                                className="cta-secondary"
                                style={{ padding: '4px 7px', fontSize: 10.5 }}
                                title={lvl === 0 ? 'Gözlemle (-1 Scout Hakkı)' : 'Özel İdman (-1 Scout Hakkı)'}
                                onClick={() => handleScoutClick(pr.id)}
                              >
                                {lvl === 0 ? '🔍' : '🏋️'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="cta-primary"
                              style={{ padding: '5px 10px', fontSize: 11 }}
                              disabled={!isUserClock}
                              onClick={() => onDraftSelect(pr.id)}
                            >
                              Seç
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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
    const maxYrs = getMaxAllowedContractYears(p, Boolean(m?.isBirdRightsForUser));
    const suggestedSal = Math.max(m?.askingSalaryM ?? NBA_CBA.VET_MIN_M, m?.competingOfferM ?? 0);
    setOfferPlayerId(p.id);
    setOfferSalary(suggestedSal);
    setOfferYears(Math.min(maxYrs, m?.askingYears ?? 2));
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
  const offerMaxYears = offerTarget && offerMarket ? getMaxAllowedContractYears(offerTarget, offerMarket.isBirdRightsForUser) : 4;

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
              📝 Kontrat Teklifi: {offerTarget.name} ({offerTarget.pos} • {offerTarget.ovr} OVR • {offerTarget.age} Yaş)
            </h2>
            <button type="button" className="modal-close-btn" onClick={() => setOfferPlayerId(null)}>
              Vazgeç
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <span>
              Oyuncu beklentisi: <strong>${offerMarket.askingSalaryM}M / yıl × {offerMarket.askingYears} yıl</strong>
            </span>
            {offerMarket.competingTeamAbbrev && offerMarket.competingOfferM && (
              <span
                className="fr-scout-tag"
                style={{ color: '#fb923c', borderColor: '#fb923c', fontSize: 11 }}
              >
                🔥 Rakip Teklif: {offerMarket.competingTeamAbbrev} · ${offerMarket.competingOfferM}M × {offerMarket.competingYears ?? offerMarket.askingYears}Y
              </span>
            )}
            {offerMarket.isBirdRightsForUser && (
              <span style={{ color: 'var(--accent-gold)' }}>★ Bird Hakları (Cap üstünde + maks {offerMaxYears}Y!)</span>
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
              <label htmlFor="fa-yrs-sel">Kontrat Süresi (CBA Maks: {offerMaxYears} Yıl)</label>
              <select
                id="fa-yrs-sel"
                className="select"
                value={Math.min(offerYears, offerMaxYears)}
                onChange={(e) => setOfferYears(Number(e.target.value))}
              >
                {Array.from({ length: offerMaxYears }, (_, idx) => idx + 1).map((yr) => (
                  <option key={yr} value={yr}>
                    {yr} Yıl (${(offerSalary * yr).toFixed(1)}M Toplam)
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="button" className="cta-primary" onClick={handleSubmitOffer}>
            Teklifi Sun (${offerSalary.toFixed(1)}M × {Math.min(offerYears, offerMaxYears)} Yıl)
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
                <th>Beklenti &amp; Rakip</th>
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
                        className="box-player-link fr-player-cell"
                        onClick={() => onInspectPlayer(p, 'Serbest Oyuncu (FA)')}
                      >
                        <PlayerAvatar
                          playerId={p.id}
                          name={p.name}
                          jersey={p.jersey}
                          ovr={p.ovr}
                          size="xs"
                        />
                        <span>{p.name}</span>
                      </button>
                    </td>
                    <td className="mono">{p.age}</td>
                    <td><span className={ovrTierClass(p.ovr)}>{p.ovr}</span></td>
                    <td className="mono">{p.potential}</td>
                    <td className="mono">
                      <div>${m?.askingSalaryM ?? NBA_CBA.VET_MIN_M}M × {m?.askingYears ?? 1}Y</div>
                      {m?.competingTeamAbbrev && m?.competingOfferM && (
                        <div style={{ fontSize: 10, color: '#fb923c', fontWeight: 700 }}>
                          🔥 {m.competingTeamAbbrev}: ${m.competingOfferM}M
                        </div>
                      )}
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
