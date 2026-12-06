import { useMemo, useRef, useState } from 'react';
import {
  NBA_CBA,
  type FranchiseState,
  type FranchiseSummaryMeta,
  type NbaDatabase,
} from '@nba-rpg/sim-core';
import { Play, Plus, Trash2, Upload, Zap } from 'lucide-react';
import arenaHeroUrl from '../../assets/arena-hero.jpg';
import { parseFranchiseJson } from '../../storage/franchiseDb';
import { PlayerAvatar } from '../PlayerAvatar';
import { ovrTierClass, TeamCrest } from '../TeamCrest';

interface FranchiseStartScreenProps {
  db: NbaDatabase;
  saves: FranchiseSummaryMeta[];
  onContinueSave: (id: string) => void;
  onDeleteSave: (id: string) => void;
  onImportSave: (state: FranchiseState) => void;
  onStartNewCareer: (teamId: string, careerName: string) => void;
  onOpenQuickExhibition: () => void;
}

const PHASE_LABELS: Record<FranchiseSummaryMeta['phase'], string> = {
  regular_season: 'Normal Sezon',
  play_in: 'Play-In',
  playoffs: 'Playoff',
  offseason_awards: 'Sezon Sonu Ödülleri',
  offseason_draft: 'NBA Draft',
  offseason_free_agency: 'Free Agency',
};

export function FranchiseStartScreen({
  db,
  saves,
  onContinueSave,
  onDeleteSave,
  onImportSave,
  onStartNewCareer,
  onOpenQuickExhibition,
}: FranchiseStartScreenProps) {
  const [selectedTeamId, setSelectedTeamId] = useState('LAL');
  const [confFilter, setConfFilter] = useState<'ALL' | 'East' | 'West'>('ALL');
  const [teamQuery, setTeamQuery] = useState('');
  const [careerName, setCareerName] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const teamCards = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    return db.teams
      .filter((t) => confFilter === 'ALL' || t.conference === confFilter)
      .map((t) => {
        const roster = db.players.filter((p) => p.teamId === t.id).sort((a, b) => b.ovr - a.ovr);
        const top5Ovr = Math.round(roster.slice(0, 5).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(5, roster.length)));
        const payroll = Math.round(roster.reduce((s, p) => s + p.salaryM, 0) * 10) / 10;
        return {
          team: t,
          top5Ovr,
          payroll,
          capSpace: Math.round((NBA_CBA.SALARY_CAP_M - payroll) * 10) / 10,
          stars: roster.slice(0, 3),
        };
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.team.fullName.toLowerCase().includes(q) ||
          c.team.abbrev.toLowerCase().includes(q) ||
          c.stars.some((s) => s.name.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.top5Ovr - a.top5Ovr);
  }, [db.players, db.teams, confFilter, teamQuery]);

  const selectedInfo = useMemo(
    () => teamCards.find((c) => c.team.id === selectedTeamId) ?? teamCards[0],
    [teamCards, selectedTeamId],
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = parseFranchiseJson(txt);
      if (!parsed) {
        setImportError('Geçersiz kariyer yedek dosyası (.json).');
        return;
      }
      setImportError(null);
      onImportSave(parsed);
    } catch {
      setImportError('Dosya okunamadı.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <main className="lobby-scroll">
      <header className="arena-hero-banner" style={{ backgroundImage: `url(${arenaHeroUrl})` }}>
        <div className="arena-hero-scrim">
          <div className="arena-hero-top">
            <span className="season-tag">{db.meta.season} NBA • FM EDITION</span>
            <button
              type="button"
              className="cta-secondary"
              style={{ width: 'auto', padding: '7px 12px', fontSize: 12 }}
              onClick={onOpenQuickExhibition}
            >
              <Zap size={14} />
              Hızlı 2D Dostluk Maçı
            </button>
          </div>
          <div className="arena-hero-body">
            <h1 className="arena-hero-title">NBA-RPG • MYCOACH &amp; MYGM</h1>
            <p className="arena-hero-sub">
              30 Gerçek NBA Kulübü • Canlı 2D Taktik Tahtası • 32 NBA Seti • CBA Maaş Tavanı, Draft &amp; Free Agency
            </p>
          </div>
        </div>
      </header>

      {/* Saved Careers Section */}
      <section className="section-card">
        <div className="section-head">
          <h2 className="section-title">💾 Kayıtlı Franchise Kariyerlerin ({saves.length})</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="modal-close-btn"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} />
              Yedek İçe Aktar
            </button>
          </div>
        </div>

        {importError && <div className="fr-alert-error">{importError}</div>}

        {saves.length === 0 ? (
          <div className="fr-empty-note">
            Henüz kayıtlı bir Franchise kariyerin yok. Aşağıdan 30 NBA takımından birini seçip 82 maçlık GM &amp; Koç kariyerini başlatabilirsin (tüm ilerlemen tarayıcıdaki <strong>IndexedDB</strong> veritabanına otomatik kaydedilir).
          </div>
        ) : (
          <div className="fr-saves-grid">
            {saves.map((s) => (
              <div key={s.id} className="fr-save-card" style={{ borderLeftColor: s.primaryColor }}>
                <div className="fr-save-top">
                  <TeamCrest abbrev={s.userTeamAbbrev} primaryColor={s.primaryColor} size="md" />
                  <div className="fr-save-meta">
                    <strong>{s.name}</strong>
                    <span>
                      {s.seasonYear}-{String((s.seasonYear + 1) % 100).padStart(2, '0')} • {s.wins}G – {s.losses}M •{' '}
                      {PHASE_LABELS[s.phase]}
                    </span>
                    <span className="fr-save-date">
                      Tarih: {s.currentDateStr} • Son kayıt: {new Date(s.updatedAt).toLocaleDateString('tr-TR')}
                    </span>
                  </div>
                </div>
                <div className="fr-save-actions">
                  <button type="button" className="cta-primary" style={{ padding: '8px 14px', fontSize: 13 }} onClick={() => onContinueSave(s.id)}>
                    <Play size={14} fill="currentColor" />
                    Devam Et
                  </button>
                  <button
                    type="button"
                    className="modal-close-btn"
                    title="Kariyeri Sil"
                    onClick={() => {
                      if (window.confirm(`"${s.name}" kaydını silmek istediğine emin misin?`)) {
                        onDeleteSave(s.id);
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* New Franchise Career Creator */}
      <section className="section-card">
        <div className="section-head" style={{ flexWrap: 'wrap' }}>
          <h2 className="section-title">🏆 Yeni Franchise Kariyeri Başlat ({teamCards.length} Takım)</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              id="team-search-input"
              type="search"
              className="fr-input fr-search-input"
              placeholder="Takım veya yıldız ara (örn. Lakers, Jokic)..."
              value={teamQuery}
              onChange={(e) => setTeamQuery(e.target.value)}
            />
            <div className="fr-pill-group">
              {(['ALL', 'East', 'West'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`fr-pill-btn ${confFilter === c ? 'active' : ''}`}
                  onClick={() => setConfFilter(c)}
                >
                  {c === 'ALL' ? 'Tümü (30)' : c === 'East' ? 'Doğu (15)' : 'Batı (15)'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="fr-new-layout">
          {/* Team Picker Grid */}
          <div className="fr-team-picker-grid">
            {teamCards.length === 0 ? (
              <div className="fr-empty-note" style={{ gridColumn: '1 / -1' }}>
                &ldquo;{teamQuery}&rdquo; aramasına uygun takım veya yıldız bulunamadı.
              </div>
            ) : (
              teamCards.map((c) => {
                const active = c.team.id === selectedInfo?.team.id;
                return (
                  <button
                    key={c.team.id}
                    type="button"
                    className={`fr-team-tile ${active ? 'active' : ''}`}
                    style={active ? { borderColor: c.team.primaryColor, boxShadow: `0 0 0 1px ${c.team.primaryColor}` } : undefined}
                    onClick={() => setSelectedTeamId(c.team.id)}
                  >
                    <div className="fr-team-tile-head">
                      <TeamCrest
                        abbrev={c.team.abbrev}
                        primaryColor={c.team.primaryColor}
                        secondaryColor={c.team.secondaryColor}
                        size="sm"
                      />
                      <span className={ovrTierClass(c.top5Ovr)}>{c.top5Ovr}</span>
                    </div>
                    <div className="fr-team-tile-name">{c.team.name}</div>
                    <div className="fr-team-tile-sub">
                      {c.stars[0]?.shortName} • ${c.payroll}M
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Selected Team Preview + Launch */}
          {selectedInfo && (
            <div
              className="fr-selected-preview"
              style={
                {
                  borderTopColor: selectedInfo.team.primaryColor,
                  '--preview-accent': selectedInfo.team.primaryColor,
                } as React.CSSProperties
              }
            >
              <div className="fr-preview-header">
                <TeamCrest
                  abbrev={selectedInfo.team.abbrev}
                  primaryColor={selectedInfo.team.primaryColor}
                  secondaryColor={selectedInfo.team.secondaryColor}
                  size="lg"
                />
                <div>
                  <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 23, letterSpacing: '0.02em' }}>
                    {selectedInfo.team.fullName}
                  </h3>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {selectedInfo.team.conference === 'East' ? 'Doğu' : 'Batı'} Konferansı • {selectedInfo.team.division} • Koç: {selectedInfo.team.coach.name}
                  </span>
                </div>
              </div>

              <div className="mini-stats-strip">
                <div className="mini-stat">
                  <span className="mini-stat-label">İlk 5 OVR</span>
                  <span className="mini-stat-val" style={{ color: 'var(--accent-gold)' }}>{selectedInfo.top5Ovr}</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Maaş Yükü</span>
                  <span className="mini-stat-val">${selectedInfo.payroll}M</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Cap Boşluğu</span>
                  <span
                    className="mini-stat-val"
                    style={{ color: selectedInfo.capSpace >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}
                  >
                    {selectedInfo.capSpace >= 0 ? `+$${selectedInfo.capSpace}M` : `-$${Math.abs(selectedInfo.capSpace)}M`}
                  </span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Draft Hakları</span>
                  <span className="mini-stat-val">7 Yıl (14)</span>
                </div>
              </div>

              <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Çekirdek Yıldızlar
              </div>
              <div className="lobby-roster-list">
                {selectedInfo.stars.map((p) => (
                  <div key={p.id} className="lobby-player-btn" style={{ cursor: 'default' }}>
                    <PlayerAvatar
                      playerId={p.id}
                      name={p.name}
                      jersey={p.jersey}
                      ovr={p.ovr}
                      teamColor={selectedInfo.team.primaryColor}
                      size="sm"
                    />
                    <span className="fm-pos-tag starter">{p.pos}</span>
                    <div className="lobby-p-meta">
                      <span className="lobby-p-name">#{p.jersey} {p.name}</span>
                      <span className="lobby-p-sub">Yaş {p.age} • ${p.salaryM}M ({p.contractExp})</span>
                    </div>
                    <span className={ovrTierClass(p.ovr)}>{p.ovr}</span>
                  </div>
                ))}
              </div>

              <div className="field">
                <label htmlFor="career-name-input">Kariyer Adı (Opsiyonel)</label>
                <input
                  id="career-name-input"
                  type="text"
                  className="fr-input"
                  placeholder={`${selectedInfo.team.fullName} Hanedanlığı`}
                  value={careerName}
                  onChange={(e) => setCareerName(e.target.value)}
                />
              </div>

              <button
                type="button"
                className="cta-primary"
                style={{ fontSize: 16, padding: '12px 16px' }}
                onClick={() => onStartNewCareer(selectedInfo.team.id, careerName)}
              >
                <Plus size={18} />
                82 Maçlık Franchise Kariyerini Başlat
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
