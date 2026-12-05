import { useEffect, useRef, useState } from 'react';
import {
  BUILTIN_CUSTOM_PLAYS,
  COURT_H,
  COURT_W,
  RIGHT_HOOP,
  type CustomPlay,
  type CustomPlayStep,
  type DefenseScheme,
  type PlayCategory,
} from '@nba-rpg/sim-core';

interface PlaybookEditorModalProps {
  existingPlays: CustomPlay[];
  oppDefenseScheme?: DefenseScheme;
  onSavePlay: (play: CustomPlay) => void;
  onDeletePlay: (playId: string) => void;
  onCallNow?: (play: CustomPlay) => void;
  onClose: () => void;
}

const DEF_LABELS: Record<DefenseScheme, string> = {
  man: 'Adam Adama',
  switch: 'Switch',
  zone_23: '2-3 Alan',
  drop: 'Drop',
  press: 'Baskı',
};

const PLAYBOOK_CATS: Array<'Tümü' | 'Önerilen' | PlayCategory> = [
  'Tümü',
  'Önerilen',
  'PnR & Ball-Screen',
  'Şutör & Hareketli',
  'Alan Kırıcı & Sistem',
  'ATO & Son Top',
  'Özel Setim',
];

const SLOT_LABELS = ['1 PG', '2 SG', '3 SF', '4 PF', '5 C'] as const;
const THREE_R = 23.75;
const CORNER_Y = 3.0;
const THREE_DX = Math.sqrt(THREE_R * THREE_R - 22 * 22);
const THREE_ANG = Math.asin(22 / THREE_R);

function getStepScreeners(step: CustomPlayStep): number[] {
  if (step.screenerSlots && step.screenerSlots.length > 0) return step.screenerSlots;
  if (step.screenerSlot !== undefined) return [step.screenerSlot];
  return [];
}

function cloneSteps(steps: CustomPlayStep[]): CustomPlayStep[] {
  return steps.map((s) => {
    const screeners = getStepScreeners(s);
    return {
      ...s,
      coords: s.coords.map((c) => ({ x: c.x, y: c.y })) as CustomPlayStep['coords'],
      screenerSlot: screeners[0],
      screenerSlots: screeners.length > 0 ? [...screeners] : undefined,
    };
  });
}

function defaultBlankPlay(): CustomPlay {
  return {
    id: `custom-${Date.now()}`,
    name: 'Yeni Özel Setim',
    description: 'Koç tahtasında çizilen özel hücum seti.',
    shooterSlot: 1,
    steps: [
      {
        duration: 1.25,
        phaseLabel: 'Adım 1: Dizilim',
        coords: [
          { x: 58, y: 25 },
          { x: 70, y: 6 },
          { x: 87.5, y: 48 },
          { x: 87.5, y: 2 },
          { x: 66, y: 31 },
        ],
        ballSlot: 0,
        screenerSlot: 4,
      },
      {
        duration: 1.5,
        phaseLabel: 'Adım 2: Aksiyon',
        coords: [
          { x: 69, y: 34 },
          { x: 62, y: 12 },
          { x: 87.5, y: 48 },
          { x: 87.5, y: 2 },
          { x: 82, y: 26 },
        ],
        ballSlot: 0,
        screenerSlot: 4,
      },
      {
        duration: 1.35,
        phaseLabel: 'Adım 3: Bitiriş',
        coords: [
          { x: 71, y: 34 },
          { x: 60.5, y: 15 },
          { x: 87.5, y: 48 },
          { x: 87.5, y: 2 },
          { x: 86, y: 25 },
        ],
        ballSlot: 1,
      },
    ],
  };
}

function drawWavyLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const waves = Math.max(4, Math.floor(len / 9));

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i <= waves; i++) {
    const t0 = (i - 0.5) / waves;
    const t1 = i / waves;
    const sign = i % 2 === 0 ? 1 : -1;
    const cx = x1 + dx * t0 + nx * 4.5 * sign;
    const cy = y1 + dy * t0 + ny * 4.5 * sign;
    const ex = x1 + dx * t1;
    const ey = y1 + dy * t1;
    ctx.quadraticCurveTo(cx, cy, ex, ey);
  }
  ctx.stroke();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  dashed = false,
) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 8) return;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const endX = x2 - Math.cos(angle) * 14;
  const endY = y2 - Math.sin(angle) * 14;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  if (dashed) ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(endX, endY);
  ctx.lineTo(endX - 8 * Math.cos(angle - Math.PI / 6), endY - 8 * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(endX - 8 * Math.cos(angle + Math.PI / 6), endY - 8 * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Interactive Touch/Mouse NBA Playbook Editor ("Koç Tahtası — Kendin Set Çiz").
 * Drag any of the 5 players across 3 steps, assign Ball Holder & Screen (T), and watch
 * live basketball playbook diagrams (〰 dribble, ───➤ cut, - - ➤ pass, ┤ screen)!
 */
export function PlaybookEditorModal({
  existingPlays,
  oppDefenseScheme,
  onSavePlay,
  onDeletePlay,
  onCallNow,
  onClose,
}: PlaybookEditorModalProps) {
  const [selectedId, setSelectedId] = useState<string>(existingPlays[0]?.id ?? 'new');
  const [name, setName] = useState(existingPlays[0]?.name ?? 'Yeni Özel Setim');
  const [steps, setSteps] = useState<CustomPlayStep[]>(() =>
    existingPlays[0] ? cloneSteps(existingPlays[0].steps) : defaultBlankPlay().steps,
  );
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
  const [catFilter, setCatFilter] = useState<'Tümü' | 'Önerilen' | PlayCategory>('Tümü');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const metricsRef = useRef({ pxPerFt: 5, ox: 10, oy: 10 });

  const loadPlay = (p: CustomPlay) => {
    setSelectedId(p.id);
    setName(p.isBuiltIn ? `${p.name} (Kopya)` : p.name);
    setSteps(cloneSteps(p.steps));
    setActiveStepIdx(0);
  };

  const handleNewBlank = () => {
    const blank = defaultBlankPlay();
    setSelectedId('new');
    setName(blank.name);
    setSteps(blank.steps);
    setActiveStepIdx(0);
  };

  const curStep = steps[activeStepIdx];

  // Draw interactive vertical-hoop half-court chalkboard with full basketball playbook notation!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    const pxPerFt = Math.min((w - 20) / COURT_H, (h - 20) / 47);
    const ox = (w - COURT_H * pxPerFt) / 2;
    const oy = (h - 47 * pxPerFt) / 2;
    metricsRef.current = { pxPerFt, ox, oy };

    // Map canonical attacking-RIGHT half-court (x:47..94, y:0..50) -> top-hoop chalkboard
    const sx = (cy: number) => ox + cy * pxPerFt;
    const sy = (cx: number) => oy + (COURT_W - cx) * pxPerFt;
    const sLen = (ft: number) => ft * pxPerFt;

    // Warm dark chalkboard surface
    ctx.fillStyle = '#131b26';
    ctx.fillRect(0, 0, w, h);

    // Subtle hardwood tint inside half-court
    ctx.fillStyle = '#1a2433';
    ctx.fillRect(ox, oy, COURT_H * pxPerFt, 47 * pxPerFt);

    // Court markings
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(ox, oy, COURT_H * pxPerFt, 47 * pxPerFt);
    ctx.strokeRect(sx(17), sy(COURT_W), sLen(16), sLen(19));

    ctx.beginPath();
    ctx.arc(sx(25), sy(COURT_W - 19), sLen(6), 0, Math.PI);
    ctx.stroke();

    const cornerEndX = RIGHT_HOOP.x - THREE_DX;
    ctx.beginPath();
    ctx.moveTo(sx(CORNER_Y), sy(COURT_W));
    ctx.lineTo(sx(CORNER_Y), sy(cornerEndX));
    ctx.moveTo(sx(COURT_H - CORNER_Y), sy(COURT_W));
    ctx.lineTo(sx(COURT_H - CORNER_Y), sy(cornerEndX));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx(RIGHT_HOOP.y), sy(RIGHT_HOOP.x), sLen(THREE_R), Math.PI / 2 - THREE_ANG, Math.PI / 2 + THREE_ANG);
    ctx.stroke();

    // Rim
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx(RIGHT_HOOP.y), sy(RIGHT_HOOP.x), sLen(1.15), 0, Math.PI * 2);
    ctx.stroke();

    // Draw movement diagram from previous step -> current step (using authentic NBA playbook notation!)
    if (activeStepIdx > 0) {
      const prev = steps[activeStepIdx - 1];
      for (let i = 0; i < 5; i++) {
        const p1 = prev.coords[i];
        const p2 = curStep.coords[i];
        const x1 = sx(p1.y);
        const y1 = sy(p1.x);
        const x2 = sx(p2.y);
        const y2 = sy(p2.x);

        // Ghost origin circle
        ctx.beginPath();
        ctx.arc(x1, y1, 8, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        if (prev.ballSlot === i && curStep.ballSlot === i) {
          // Dribble wavy line (〰〰)
          drawWavyLine(ctx, x1, y1, x2, y2, '#facc15');
        } else {
          // Off-ball cut solid arrow (───➤)
          drawArrow(ctx, x1, y1, x2, y2, 'rgba(241, 245, 249, 0.85)', false);
        }
      }

      // If ball changed hands between steps -> Dashed Pass Arrow (- - - ➤)!
      if (prev.ballSlot !== curStep.ballSlot) {
        const from = prev.coords[prev.ballSlot];
        const to = curStep.coords[curStep.ballSlot];
        drawArrow(ctx, sx(from.y), sy(from.x), sx(to.y), sy(to.x), '#38bdf8', true);
      }
    }

    // Draw T-screen marks for ALL active screeners in this step (single, double, stagger, elevator!)
    const activeScreeners = getStepScreeners(curStep);
    for (const scrSlot of activeScreeners) {
      const sc = curStep.coords[scrSlot];
      if (!sc) continue;
      const scX = sx(sc.y);
      const scY = sy(sc.x);
      const hoopX = sx(RIGHT_HOOP.y);
      const hoopY = sy(RIGHT_HOOP.x);
      const ang = Math.atan2(hoopY - scY, hoopX - scX);
      ctx.save();
      ctx.translate(scX, scY);
      ctx.rotate(ang);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(16, -10);
      ctx.lineTo(16, 10);
      ctx.moveTo(9, 0);
      ctx.lineTo(16, 0);
      ctx.stroke();
      ctx.restore();
    }

    // Draw all 5 draggable player tokens (1..5)
    for (let i = 0; i < 5; i++) {
      const c = curStep.coords[i];
      const px = sx(c.y);
      const py = sy(c.x);
      const hasBall = curStep.ballSlot === i;
      const isScr = activeScreeners.includes(i);

      if (hasBall) {
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(px, py, 12.5, 0, Math.PI * 2);
      ctx.fillStyle = hasBall ? '#f97316' : isScr ? '#eab308' : '#2563eb';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = hasBall || isScr ? '#0b0e13' : '#ffffff';
      ctx.font = '800 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), px, py + 0.5);
    }
  }, [steps, activeStepIdx, curStep]);

  const pointerToCanonical = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 70, y: 25 };
    const rect = canvas.getBoundingClientRect();
    const { pxPerFt, ox, oy } = metricsRef.current;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const canonY = Math.max(1.5, Math.min(COURT_H - 1.5, (localX - ox) / pxPerFt));
    const canonX = Math.max(50, Math.min(COURT_W - 2.5, COURT_W - (localY - oy) / pxPerFt));
    return { x: Number(canonX.toFixed(1)), y: Number(canonY.toFixed(1)) };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = pointerToCanonical(e.clientX, e.clientY);
    let bestIdx = -1;
    let bestDist = 4.6;
    for (let i = 0; i < 5; i++) {
      const c = curStep.coords[i];
      const d = Math.hypot(c.x - pt.x, c.y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) setDraggingSlot(bestIdx);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingSlot === null) return;
    const pt = pointerToCanonical(e.clientX, e.clientY);
    setSteps((prev) =>
      prev.map((st, idx) => {
        if (idx !== activeStepIdx) return st;
        const nextCoords = [...st.coords] as CustomPlayStep['coords'];
        nextCoords[draggingSlot] = pt;
        return { ...st, coords: nextCoords };
      }),
    );
  };

  const handlePointerUp = () => setDraggingSlot(null);

  const setBallSlot = (slot: number) => {
    setSteps((prev) => prev.map((st, idx) => (idx === activeStepIdx ? { ...st, ballSlot: slot } : st)));
  };

  const toggleScreener = (slot: number) => {
    setSteps((prev) =>
      prev.map((st, idx) => {
        if (idx !== activeStepIdx) return st;
        const cur = getStepScreeners(st);
        const next = cur.includes(slot) ? cur.filter((s) => s !== slot) : [...cur, slot].sort((a, b) => a - b);
        return {
          ...st,
          screenerSlot: next[0],
          screenerSlots: next.length > 0 ? next : undefined,
        };
      }),
    );
  };

  const buildCurrentPlay = (): CustomPlay => {
    const isEditingCustom = existingPlays.some((p) => p.id === selectedId && !p.isBuiltIn);
    const lastStep = steps[steps.length - 1];
    const shooterSlot = lastStep.ballSlot;
    const endPt = lastStep.coords[shooterSlot] ?? { x: 80, y: 25 };
    const distRim = Math.hypot(endPt.x - 88.75, endPt.y - 25);
    const totalScreens = steps.reduce((sum, st) => sum + getStepScreeners(st).length, 0);
    const inferredCounters: Array<'man' | 'zone_23' | 'switch' | 'drop' | 'press'> = [];
    if (distRim > 23.5) {
      inferredCounters.push('zone_23', 'drop');
    } else if (distRim <= 10.5) {
      inferredCounters.push('switch', 'press');
    } else {
      inferredCounters.push('drop');
    }
    if (totalScreens >= 2 && !inferredCounters.includes('man')) {
      inferredCounters.push('man');
    }
    return {
      id: isEditingCustom ? selectedId : `custom-${Date.now()}`,
      name: name.trim() || 'Özel Set',
      description: 'Koç tahtasında tasarlanan özel hücum seti.',
      category: 'Özel Setim',
      counters: inferredCounters,
      steps: cloneSteps(steps),
      shooterSlot,
      isBuiltIn: false,
    };
  };

  const handleSave = (alsoCall: boolean) => {
    const play = buildCurrentPlay();
    onSavePlay(play);
    setSelectedId(play.id);
    if (alsoCall && onCallNow) {
      onCallNow(play);
      onClose();
    }
  };

  const allLibrary = [...BUILTIN_CUSTOM_PLAYS, ...existingPlays.filter((p) => !p.isBuiltIn)];
  const visibleLibrary = allLibrary.filter((p) => {
    if (catFilter === 'Tümü') return true;
    if (catFilter === 'Önerilen') {
      return oppDefenseScheme ? Boolean(p.counters?.includes(oppDefenseScheme)) : true;
    }
    if (catFilter === 'Özel Setim') return !p.isBuiltIn;
    return p.category === catFilter;
  });

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Özel Set Çizici">
      <div className="modal-card modal-playbook">
        <div className="section-head">
          <div>
            <h2 className="section-title" style={{ fontSize: 20 }}>
              📐 KOÇ TAHTASI — NBA PLAYBOOK ({allLibrary.length} SET)
            </h2>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Oyuncuları (1–5) sahada sürükle • 〰 Dripling • ──➤ Cut • - -➤ Pas • ┤ Perde
            </span>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            Kapat
          </button>
        </div>

        <div className="playbook-grid">
          {/* Left: Interactive Half-Court Chalkboard */}
          <div className="playbook-board-col">
            <div className="playbook-step-tabs">
              {['1. Dizilim', '2. Aksiyon', '3. Bitiriş (Şut)'].map((lbl, idx) => (
                <button
                  key={lbl}
                  type="button"
                  className={`chip-btn ${activeStepIdx === idx ? 'active' : ''}`}
                  onClick={() => setActiveStepIdx(idx)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="playbook-canvas-wrap">
              <canvas
                ref={canvasRef}
                className="playbook-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              />
            </div>
          </div>

          {/* Right: Step Controls + Categorized 32-Play Library */}
          <div className="playbook-controls-col">
            <div className="field">
              <label htmlFor="play-name-input">Set Adı</label>
              <input
                id="play-name-input"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={38}
              />
            </div>

            <div className="field">
              <label>Bu Adımda Top Kimde? (🏀)</label>
              <div className="pos-row">
                {SLOT_LABELS.map((lbl, i) => (
                  <button
                    key={lbl}
                    type="button"
                    className={`chip-btn ${curStep.ballSlot === i ? 'active' : ''}`}
                    onClick={() => setBallSlot(i)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>
                Bu Adımda Perde (T) Kuranlar — Çoklu Seçim ({getStepScreeners(curStep).length} Seçili)
              </label>
              <div className="pos-row">
                {SLOT_LABELS.map((lbl, i) => (
                  <button
                    key={lbl}
                    type="button"
                    className={`chip-btn ${getStepScreeners(curStep).includes(i) ? 'active-sky-chip' : ''}`}
                    onClick={() => toggleScreener(i)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid-equal">
              <button type="button" className="cta-secondary" onClick={() => handleSave(false)}>
                Playbook’a Kaydet
              </button>
              {onCallNow ? (
                <button type="button" className="cta-primary" style={{ padding: '9px 10px', fontSize: 15 }} onClick={() => handleSave(true)}>
                  Kaydet & Sahada Oyna
                </button>
              ) : (
                <button type="button" className="modal-close-btn" onClick={handleNewBlank}>
                  + Temiz Set
                </button>
              )}
            </div>

            <div className="field">
              <label>
                Hazır NBA & Özel Setler ({visibleLibrary.length}/{allLibrary.length})
                {oppDefenseScheme ? ` • Rakip: ${DEF_LABELS[oppDefenseScheme]}` : ''}
              </label>
              <div className="play-cat-tabs">
                {PLAYBOOK_CATS.filter((c) => c !== 'Önerilen' || Boolean(oppDefenseScheme)).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`play-cat-pill ${catFilter === cat ? 'active' : ''}`}
                    onClick={() => setCatFilter(cat)}
                  >
                    {cat === 'Önerilen' ? '⚡ Rakibi Kıran' : cat === 'Özel Setim' ? '⭐ Özel' : cat}
                  </button>
                ))}
              </div>
              <div className="play-lib-list">
                {visibleLibrary.map((p) => {
                  const matchesOpp = Boolean(oppDefenseScheme && p.counters?.includes(oppDefenseScheme));
                  return (
                    <div
                      key={p.id}
                      className={`play-lib-item ${selectedId === p.id ? 'selected' : ''} ${matchesOpp ? 'counter-match' : ''}`}
                    >
                      <button type="button" className="play-lib-btn" onClick={() => loadPlay(p)}>
                        <strong>
                          {p.isBuiltIn ? (matchesOpp ? '⚡' : '📘') : '⭐'} {p.name}
                        </strong>
                        <span>{p.description}</span>
                        {p.counters && p.counters.length > 0 && (
                          <div className="play-meta-row">
                            {p.counters.map((def) => (
                              <span
                                key={def}
                                className={`play-counter-pill ${oppDefenseScheme === def ? 'live-match' : ''}`}
                              >
                                {oppDefenseScheme === def ? '✓ ' : ''}
                                {DEF_LABELS[def]} Kırar
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                      <div className="play-lib-actions">
                        {onCallNow && (
                          <button
                            type="button"
                            className="mini-action-btn"
                            onClick={() => {
                              onCallNow(p);
                              onClose();
                            }}
                          >
                            Çağır
                          </button>
                        )}
                        {!p.isBuiltIn && (
                          <button type="button" className="mini-action-btn danger" onClick={() => onDeletePlay(p.id)}>
                            Sil
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
