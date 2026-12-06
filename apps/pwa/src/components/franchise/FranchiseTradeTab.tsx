import { useMemo, useState } from 'react';
import {
  canTradeNow,
  evaluateTradeProposal,
  findTradeBlockOffers,
  getPickValueTier,
  getPlayerValueTier,
  getTeamCapSummary,
  getTeamStrategyProfile,
  NBA_CBA,
  type FranchisePlayer,
  type FranchiseState,
  type GmReactionTier,
  type SuggestedTradeOffer,
  type TradePackage,
} from '@nba-rpg/sim-core';
import { ArrowLeftRight, CheckCircle2, Sparkles, XCircle } from 'lucide-react';
import { PlayerAvatar } from '../PlayerAvatar';

interface FranchiseTradeTabProps {
  state: FranchiseState;
  onExecuteTrade: (partnerTeamId: string, userOffers: TradePackage, partnerOffers: TradePackage) => void;
  onInspectPlayer: (player: FranchisePlayer, teamName: string) => void;
}

export function FranchiseTradeTab({
  state,
  onExecuteTrade,
  onInspectPlayer,
}: FranchiseTradeTabProps) {
  const otherTeams = useMemo(
    () => state.teams.filter((t) => t.id !== state.userTeamId).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [state.teams, state.userTeamId],
  );
  const [partnerTeamId, setPartnerTeamId] = useState(otherTeams[0]?.id ?? 'BOS');
  const [userSelPlayers, setUserSelPlayers] = useState<string[]>([]);
  const [userSelPicks, setUserSelPicks] = useState<string[]>([]);
  const [partnerSelPlayers, setPartnerSelPlayers] = useState<string[]>([]);
  const [partnerSelPicks, setPartnerSelPicks] = useState<string[]>([]);
  const [shopPlayerId, setShopPlayerId] = useState<string>('');
  const [blockOffers, setBlockOffers] = useState<SuggestedTradeOffer[]>([]);
  const [tradeFeedback, setTradeFeedback] = useState<string | null>(null);

  const userTeam = state.teams.find((t) => t.id === state.userTeamId)!;
  const partnerTeam = state.teams.find((t) => t.id === partnerTeamId) ?? otherTeams[0];

  const userCap = useMemo(() => getTeamCapSummary(state, state.userTeamId), [state]);
  const partnerCap = useMemo(() => getTeamCapSummary(state, partnerTeam.id), [state, partnerTeam.id]);
  const userStrategy = useMemo(() => getTeamStrategyProfile(state, state.userTeamId), [state]);
  const partnerStrategy = useMemo(() => getTeamStrategyProfile(state, partnerTeam.id), [state, partnerTeam.id]);
  const tradeWindow = useMemo(() => canTradeNow(state), [state]);

  const userRoster = useMemo(
    () => state.players.filter((p) => p.teamId === state.userTeamId).sort((a, b) => b.ovr - a.ovr),
    [state.players, state.userTeamId],
  );
  const partnerRoster = useMemo(
    () => state.players.filter((p) => p.teamId === partnerTeam.id).sort((a, b) => b.ovr - a.ovr),
    [state.players, partnerTeam.id],
  );
  const userPicks = useMemo(
    () =>
      state.draftPicks
        .filter((pk) => pk.ownerTeamId === state.userTeamId)
        .sort((a, b) => a.year - b.year || a.round - b.round),
    [state.draftPicks, state.userTeamId],
  );
  const partnerPicks = useMemo(
    () =>
      state.draftPicks
        .filter((pk) => pk.ownerTeamId === partnerTeam.id)
        .sort((a, b) => a.year - b.year || a.round - b.round),
    [state.draftPicks, partnerTeam.id],
  );

  const evaluation = useMemo(
    () =>
      evaluateTradeProposal(
        state,
        state.userTeamId,
        partnerTeam.id,
        { playerIds: userSelPlayers, pickIds: userSelPicks },
        { playerIds: partnerSelPlayers, pickIds: partnerSelPicks },
      ),
    [state, partnerTeam.id, userSelPlayers, userSelPicks, partnerSelPlayers, partnerSelPicks],
  );

  const toggleItem = (setList: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setTradeFeedback(null);
    setList((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePartnerChange = (nextId: string) => {
    setPartnerTeamId(nextId);
    setPartnerSelPlayers([]);
    setPartnerSelPicks([]);
    setTradeFeedback(null);
  };

  const handleConfirmTrade = () => {
    if (!evaluation.valid || !evaluation.aiAccepts) return;
    onExecuteTrade(
      partnerTeam.id,
      { playerIds: userSelPlayers, pickIds: userSelPicks },
      { playerIds: partnerSelPlayers, pickIds: partnerSelPicks },
    );
    setUserSelPlayers([]);
    setUserSelPicks([]);
    setPartnerSelPlayers([]);
    setPartnerSelPicks([]);
    setBlockOffers([]);
    setTradeFeedback(`✅ Takas tamamlandı! ${userTeam.abbrev} ↔ ${partnerTeam.abbrev}`);
  };

  const handleFindOffers = () => {
    const targetId = shopPlayerId || userRoster[2]?.id || userRoster[0]?.id;
    if (!targetId) return;
    setShopPlayerId(targetId);
    const found = findTradeBlockOffers(state, state.userTeamId, targetId);
    setBlockOffers(found);
    if (found.length === 0) {
      setTradeFeedback('Bu oyuncu için şu an maaş/değer açısından doğrudan 1-1 uygun AI teklifi bulunamadı; Takas Makinesinde paket kurmayı dene.');
    } else {
      setTradeFeedback(null);
    }
  };

  const applySuggestedOffer = (offer: SuggestedTradeOffer) => {
    setPartnerTeamId(offer.partnerTeamId);
    setUserSelPlayers(offer.userOffers.playerIds);
    setUserSelPicks(offer.userOffers.pickIds);
    setPartnerSelPlayers(offer.partnerOffers.playerIds);
    setPartnerSelPicks(offer.partnerOffers.pickIds);
    setTradeFeedback(null);
  };

  const capFillPct = Math.min(100, Math.round((userCap.payrollM / NBA_CBA.SECOND_APRON_M) * 100));

  return (
    <div className="fr-stack">
      {/* Salary Cap & Luxury Tax Meter */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">💰 Maaş Tavanı (Salary Cap) &amp; Lüks Vergisi — {userTeam.abbrev}</h2>
          <span className="fr-status-pill" style={{ color: userCap.statusColor, borderColor: userCap.statusColor }}>
            {userCap.statusLabel}
          </span>
        </div>

        <div className="mini-stats-strip fr-5-cols">
          <div className="mini-stat">
            <span className="mini-stat-label">Takım Maaşı</span>
            <span className="mini-stat-val">
              ${userCap.payrollM}M
              {userCap.deadCapM > 0 && (
                <span style={{ fontSize: 10, color: 'var(--accent-red)', display: 'block' }}>
                  (${userCap.deadCapM}M Dead Cap)
                </span>
              )}
            </span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Salary Cap</span>
            <span className="mini-stat-val">${NBA_CBA.SALARY_CAP_M}M</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Lüks Vergisi Sınırı</span>
            <span className="mini-stat-val">${NBA_CBA.LUXURY_TAX_M}M</span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Tahmini Vergi</span>
            <span className="mini-stat-val" style={{ color: userCap.luxuryTaxBillM > 0 ? 'var(--accent-red)' : 'var(--accent-green)' }}>
              ${userCap.luxuryTaxBillM}M
            </span>
          </div>
          <div className="mini-stat">
            <span className="mini-stat-label">Draft Hakları (7 Yıl)</span>
            <span className="mini-stat-val">{userPicks.length} Hak</span>
          </div>
        </div>

        <div className="fr-cap-bar-wrap">
          <div className="fr-cap-bar-track">
            <div className="fr-cap-bar-fill" style={{ width: `${capFillPct}%`, background: userCap.statusColor }} />
          </div>
          <div className="fr-cap-bar-legend">
            <span>Cap: ${NBA_CBA.SALARY_CAP_M}M</span>
            <span>Lüks: ${NBA_CBA.LUXURY_TAX_M}M</span>
            <span>1. Apron: ${NBA_CBA.FIRST_APRON_M}M</span>
            <span>2. Apron: ${NBA_CBA.SECOND_APRON_M}M</span>
          </div>
        </div>
      </section>

      {/* Trade Block (AI Offer Finder) */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">📣 Takas Bloğu — AI GM Teklifi İste</h2>
        </div>
        <div className="fr-shop-bar">
          <select
            className="select"
            value={shopPlayerId || userRoster[2]?.id || ''}
            onChange={(e) => setShopPlayerId(e.target.value)}
          >
            {userRoster.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.pos} • {p.ovr} OVR • ${p.salaryM}M)
              </option>
            ))}
          </select>
          <button
            type="button"
            className="cta-secondary"
            disabled={!tradeWindow.allowed}
            onClick={handleFindOffers}
          >
            <Sparkles size={15} />
            AI Tekliflerini Gör
          </button>
        </div>

        {blockOffers.length > 0 && (
          <div className="fr-offer-list">
            {blockOffers.map((off) => (
              <div key={off.partnerTeamId} className="fr-offer-card">
                <div>
                  <strong>{off.partnerTeamName} Teklifi:</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{off.summary}</div>
                </div>
                <button type="button" className="cta-primary" style={{ padding: '7px 12px', fontSize: 12 }} onClick={() => applySuggestedOffer(off)}>
                  Makineye Yükle
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Main 2-Team Trade Machine */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">🔁 NBA Takas Makinesi (Stepien &amp; 2. Apron CBA)</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              className="fr-strategy-badge"
              style={{ color: partnerStrategy.color, borderColor: partnerStrategy.color }}
              title="AI GM'in güncel sezon stratejisi takas değerlemesini doğrudan etkiler"
            >
              {partnerStrategy.label}
            </span>
            <label htmlFor="partner-team-sel" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Takas Ortağı:
            </label>
            <select
              id="partner-team-sel"
              className="select"
              style={{ width: 'auto', minWidth: 190 }}
              value={partnerTeam.id}
              onChange={(e) => handlePartnerChange(e.target.value)}
            >
              {otherTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.abbrev} — {t.fullName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!tradeWindow.allowed && <div className="fr-alert-error">{tradeWindow.reason}</div>}
        {tradeFeedback && <div className="fr-alert-info">{tradeFeedback}</div>}

        <div className="fr-two-col">
          {/* User Side */}
          <div className="fr-trade-pane">
            <div className="fr-trade-pane-head">
              <strong>{userTeam.fullName} (Gönderdiklerin)</strong>
              <span className="mono">
                -${evaluation.userOutgoingSalaryM}M • {userSelPlayers.length} Oyuncu, {userSelPicks.length} Hak
              </span>
            </div>

            <div className="fr-trade-list">
              {userRoster.map((p) => {
                const checked = userSelPlayers.includes(p.id);
                const tier = getPlayerValueTier(p, state.seasonYear, userStrategy);
                return (
                  <label key={p.id} className={`fr-trade-row ${checked ? 'selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(setUserSelPlayers, p.id)}
                    />
                    <PlayerAvatar
                      playerId={p.id}
                      name={p.name}
                      jersey={p.jersey}
                      ovr={p.ovr}
                      teamColor={userTeam.primaryColor}
                      size="xs"
                    />
                    <span className="fm-pos-tag">{p.pos}</span>
                    <button
                      type="button"
                      className="box-player-link"
                      style={{ flex: 1, textAlign: 'left' }}
                      onClick={(e) => {
                        e.preventDefault();
                        onInspectPlayer(p, userTeam.fullName);
                      }}
                    >
                      {p.name} ({p.ovr})
                    </button>
                    <span className="mono" style={{ fontSize: 11 }}>${p.salaryM}M</span>
                    <span className="fr-val-tag" style={{ color: tier.color }} title="Piyasa Değeri Sınıfı">
                      {tier.label}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="fr-pick-section-title">Draft Hakların (7 Yıl • Stepien Kuralı Aktif)</div>
            <div className="fr-pick-chips">
              {userPicks.map((pk) => {
                const checked = userSelPicks.includes(pk.id);
                const pTier = getPickValueTier(pk, state);
                return (
                  <button
                    key={pk.id}
                    type="button"
                    className={`fr-pick-chip ${checked ? 'active' : ''}`}
                    onClick={() => toggleItem(setUserSelPicks, pk.id)}
                  >
                    {pk.year} {pk.round}.T ({pk.originalTeamId}) • <span style={{ color: pTier.color }}>{pTier.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Partner Side */}
          <div className="fr-trade-pane">
            <div className="fr-trade-pane-head">
              <strong>{partnerTeam.fullName} (Aldıkların)</strong>
              <span className="mono">
                +${evaluation.partnerOutgoingSalaryM}M • Cap: {partnerCap.statusLabel}
              </span>
            </div>

            <div className="fr-trade-list">
              {partnerRoster.map((p) => {
                const checked = partnerSelPlayers.includes(p.id);
                const tier = getPlayerValueTier(p, state.seasonYear, partnerStrategy);
                return (
                  <label key={p.id} className={`fr-trade-row ${checked ? 'selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(setPartnerSelPlayers, p.id)}
                    />
                    <PlayerAvatar
                      playerId={p.id}
                      name={p.name}
                      jersey={p.jersey}
                      ovr={p.ovr}
                      teamColor={partnerTeam.primaryColor}
                      size="xs"
                    />
                    <span className="fm-pos-tag">{p.pos}</span>
                    <button
                      type="button"
                      className="box-player-link"
                      style={{ flex: 1, textAlign: 'left' }}
                      onClick={(e) => {
                        e.preventDefault();
                        onInspectPlayer(p, partnerTeam.fullName);
                      }}
                    >
                      {p.name} ({p.ovr})
                    </button>
                    <span className="mono" style={{ fontSize: 11 }}>${p.salaryM}M</span>
                    <span className="fr-val-tag" style={{ color: tier.color }} title="Piyasa Değeri Sınıfı">
                      {tier.label}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="fr-pick-section-title">{partnerTeam.abbrev} Draft Hakları</div>
            <div className="fr-pick-chips">
              {partnerPicks.map((pk) => {
                const checked = partnerSelPicks.includes(pk.id);
                const pTier = getPickValueTier(pk, state);
                return (
                  <button
                    key={pk.id}
                    type="button"
                    className={`fr-pick-chip ${checked ? 'active' : ''}`}
                    onClick={() => toggleItem(setPartnerSelPicks, pk.id)}
                  >
                    {pk.year} {pk.round}.T ({pk.originalTeamId}) • <span style={{ color: pTier.color }}>{pTier.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Trade Evaluation & GM Tepki Barı (No Raw Numeric Exploit Leak!) */}
        {(() => {
          const reactionColors: Record<GmReactionTier, string> = {
            invalid: '#ef4444',
            insulted: '#ef4444',
            far: '#f97316',
            close: '#facc15',
            deal: '#22c55e',
            steal: '#10b981',
          };
          const barColor = reactionColors[evaluation.gmReactionTier];
          return (
            <div className="fr-trade-verdict">
              <div className="fr-verdict-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {evaluation.valid && evaluation.aiAccepts ? (
                    <CheckCircle2 size={18} color="#22c55e" />
                  ) : (
                    <XCircle size={18} color={barColor} />
                  )}
                  <strong style={{ fontSize: 13 }}>{evaluation.aiMessage}</strong>
                </div>
                <span
                  className="fr-status-pill"
                  style={{ color: barColor, borderColor: barColor, fontSize: 11 }}
                >
                  GM Tepkisi: {evaluation.gmReactionLabel}
                </span>
              </div>

              {/* GM Tepki Barı */}
              <div className="fr-gm-meter">
                <div className="fr-gm-meter-track">
                  <div
                    className="fr-gm-meter-fill"
                    style={{ width: `${evaluation.gmReactionPct}%`, background: barColor }}
                  />
                  <div className="fr-gm-meter-threshold" title="Anlaşma Eşiği" />
                </div>
                <div className="fr-gm-meter-labels">
                  <span>Kesin Ret</span>
                  <span>Uzak</span>
                  <span>Pazarlık Yakın</span>
                  <span style={{ color: '#22c55e', fontWeight: 700 }}>El Sıkışma ✓</span>
                </div>
              </div>

              {evaluation.reasons.length > 0 && (
                <ul className="fr-trade-reasons">
                  {evaluation.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}

              <button
                type="button"
                className="cta-primary"
                disabled={!evaluation.valid || !evaluation.aiAccepts}
                onClick={handleConfirmTrade}
              >
                <ArrowLeftRight size={16} />
                Takası Onayla &amp; Tamamla
              </button>
            </div>
          );
        })()}
      </section>

      {/* Franchise History */}
      {state.history.length > 0 && (
        <section className="section-card">
          <div className="section-head">
            <h2 className="section-title">🏛️ Franchise Kariyer Tarihçen</h2>
          </div>
          <table className="fr-table compact">
            <thead>
              <tr>
                <th>Sezon</th>
                <th>Derecen</th>
                <th>Sonuç</th>
                <th>NBA Şampiyonu</th>
                <th>MVP</th>
              </tr>
            </thead>
            <tbody>
              {state.history.map((h) => (
                <tr key={h.seasonYear}>
                  <td className="mono"><strong>{h.seasonLabel}</strong></td>
                  <td className="mono">{h.userWins}G – {h.userLosses}M</td>
                  <td>{h.userPlayoffResult}</td>
                  <td>{h.championName}</td>
                  <td>{h.mvpName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
