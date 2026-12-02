import { useEffect, useRef } from 'react';
import { COURT_H, COURT_W, RIGHT_HOOP, type ShotRecord, type TeamSide } from '@nba-rpg/sim-core';

interface ShotChartCanvasProps {
  shots: ShotRecord[];
  filterSide: TeamSide;
}

const THREE_R = 23.75;
const CORNER_Y = 3.0;
const THREE_DX = Math.sqrt(THREE_R * THREE_R - 22 * 22);
const THREE_ANG = Math.asin(22 / THREE_R);

/** Miniature live half-court FM Shot Chart (green O = make, red X = miss) */
export function ShotChartCanvas({ shots, filterSide }: ShotChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const teamShots = shots.filter((s) => s.teamSide === filterSide);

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
    // Canonical half-court x: 47..94 (47ft) rotated so hoop is at TOP for clean vertical shot chart!
    const pxPerFt = Math.min((w - 14) / COURT_H, (h - 14) / 47);
    const ox = (w - COURT_H * pxPerFt) / 2;
    const oy = (h - 47 * pxPerFt) / 2;

    // Map canonical right-attacking (x:47..94, y:0..50) -> top-hoop chart (cx: y, cy: 94-x)
    const sx = (canonY: number) => ox + canonY * pxPerFt;
    const sy = (canonX: number) => oy + (COURT_W - canonX) * pxPerFt;
    const sLen = (ft: number) => ft * pxPerFt;

    ctx.fillStyle = '#0e141e';
    ctx.fillRect(0, 0, w, h);

    // Subtle court lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(ox, oy, COURT_H * pxPerFt, 47 * pxPerFt);
    ctx.strokeRect(sx(17), sy(COURT_W), sLen(16), sLen(19));

    // FT circle
    ctx.beginPath();
    ctx.arc(sx(25), sy(COURT_W - 19), sLen(6), 0, Math.PI);
    ctx.stroke();

    // 3PT line (top hoop)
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
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(sx(RIGHT_HOOP.y), sy(RIGHT_HOOP.x), sLen(1.15), 0, Math.PI * 2);
    ctx.stroke();

    // Plot shots!
    for (const s of teamShots) {
      const px = sx(s.y);
      const py = sy(s.x);
      if (s.made) {
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(34, 197, 94, 0.88)';
        ctx.fill();
        ctx.strokeStyle = '#052e16';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.82)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px - 2.8, py - 2.8);
        ctx.lineTo(px + 2.8, py + 2.8);
        ctx.moveTo(px + 2.8, py - 2.8);
        ctx.lineTo(px - 2.8, py + 2.8);
        ctx.stroke();
      }
    }
  }, [teamShots]);

  return (
    <div className="shot-chart-wrap">
      <canvas ref={canvasRef} className="shot-chart-canvas" />
      <div className="shot-chart-legend">
        <span><i className="leg-dot leg-make" /> İsabet ({teamShots.filter((s) => s.made).length})</span>
        <span><i className="leg-dot leg-miss" /> Kaçan ({teamShots.filter((s) => !s.made).length})</span>
      </div>
    </div>
  );
}
