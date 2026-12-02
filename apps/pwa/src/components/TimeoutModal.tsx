import { useState } from 'react';
import type { CoachMatchSnapshot, CustomPlay, TimeoutTalkType } from '@nba-rpg/sim-core';

interface TimeoutModalProps {
  snapshot: CoachMatchSnapshot;
  playbook: CustomPlay[];
  onResume: (talk: TimeoutTalkType, atoPlay: CustomPlay | null) => void;
  onOpenPlaybook: () => void;
}

const TALKS: Array<{ id: TimeoutTalkType; title: string; sub: string }> = [
  { id: 'calm', title: 'Sakin Olun & Akıllı Hücum', sub: 'Şut kalitesi ve pas isabeti artar (+6 hücum)' },
  { id: 'defense_intensity', title: 'Savunmayı Kilitleyin!', sub: 'Rakibin şut yüzdesini sert düşürür (+6 savunma)' },
  { id: 'feed_star', title: '1. Opsiyonu Besleyin', sub: 'Yıldız oyuncun topu daha çok alır ve sıcak şut bulur' },
  { id: 'pace_push', title: 'Koşun! Fast Break Zorlayın', sub: 'Hızlı hücum sıklığını ciddi artırır' },
];

export function TimeoutModal({ snapshot, playbook, onResume, onOpenPlaybook }: TimeoutModalProps) {
  const [selectedTalk, setSelectedTalk] = useState<TimeoutTalkType>('calm');
  const [selectedAtoId, setSelectedAtoId] = useState<string>('');

  const isHalftime = snapshot.status === 'halftime';
  const selectedPlay = playbook.find((p) => p.id === selectedAtoId) ?? null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Mola Konuşması">
      <div className="modal-card">
        <span className="crit-badge">
          {isHalftime ? 'DEVRE ARASI SOYUNMA ODASI' : `MOLA • KALAN HAK: ${snapshot.timeoutsLeft}`}
        </span>
        <h2 className="crit-title">
          {snapshot.homeTeam.abbrev} {snapshot.homeScore} – {snapshot.awayScore} {snapshot.awayTeam.abbrev}
        </h2>
        <p className="crit-desc">
          {isHalftime
            ? 'Oyuncular dinlendi (+%22 enerji). İkinci yarıya nasıl çıkacağınızı ve ilk hücum setini belirle!'
            : 'Rakibin serisi kırıldı, oyuncular nefes aldı (+%9 enerji). Kısa taktik konuşmanı yap ve istersen mola sonrası (ATO) özel set çiz!'}
        </p>

        <div className="crit-choices">
          {TALKS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`crit-choice-btn ${selectedTalk === t.id ? 'selected-talk' : ''}`}
              onClick={() => setSelectedTalk(t.id)}
            >
              <span className="crit-choice-label">{t.title}</span>
              <span className="crit-choice-sub">{t.sub}</span>
            </button>
          ))}
        </div>

        <div className="field">
          <label>Mola Sonrası Özel Set (ATO Play — {playbook.length} NBA Seti)</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <select
              className="select"
              value={selectedAtoId}
              onChange={(e) => setSelectedAtoId(e.target.value)}
            >
              <option value="">Standart Hücum Sistemi</option>
              {(['ATO & Son Top', 'PnR & Ball-Screen', 'Şutör & Hareketli', 'Alan Kırıcı & Sistem', 'Özel Setim'] as const).map(
                (cat) => {
                  const list = playbook.filter((p) => (cat === 'Özel Setim' ? !p.isBuiltIn : p.category === cat));
                  if (list.length === 0) return null;
                  return (
                    <optgroup key={cat} label={cat}>
                      {list.map((p) => {
                        const countersOpp = Boolean(p.counters?.includes(snapshot.oppDefenseScheme));
                        return (
                          <option key={p.id} value={p.id}>
                            {countersOpp ? '⚡ ' : '📐 '}
                            {p.name}
                          </option>
                        );
                      })}
                    </optgroup>
                  );
                },
              )}
            </select>
            <button type="button" className="modal-close-btn" onClick={onOpenPlaybook}>
              Çiz
            </button>
          </div>
        </div>

        <button type="button" className="cta-primary" onClick={() => onResume(selectedTalk, selectedPlay)}>
          Sahaya Dön
        </button>
      </div>
    </div>
  );
}
