import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  COURT_H,
  COURT_W,
  LEFT_HOOP,
  RIGHT_HOOP,
  type CourtDot,
  type CourtFrame,
  type DefenseScheme,
  type Team,
  type TrailSample,
} from '@nba-rpg/sim-core';
import { PlayerAvatar, getPlayerHeadshotUrl } from './PlayerAvatar';
import { getTeamLogoUrls } from './TeamCrest';

export type CourtCameraMode = 'tv25d' | 'top2d';

export interface BroadcastHighlight {
  id: string;
  tag: string;
  accentColor: string;
  playerId: string;
  playerName: string;
  jersey?: number;
  ovr?: number;
  teamAbbrev: string;
  teamColor: string;
  statLine: string;
  heavyImpact?: boolean;
}

export interface CourtCanvasHandle {
  renderFrame: (frame: CourtFrame) => void;
}

interface CourtCanvasProps {
  homeTeam: Team;
  awayTeam: Team;
  showTrails: boolean;
  cameraMode: CourtCameraMode;
  playerHeights?: Record<string, number>;
  highlight?: BroadcastHighlight | null;
  momentum?: number;
}

const THREE_PT_RADIUS_FT = 23.75;
const CORNER_Y_FT = 3.0;
const THREE_PT_DY_FT = 25 - CORNER_Y_FT; // 22.0
const THREE_PT_DX_FT = Math.sqrt(THREE_PT_RADIUS_FT * THREE_PT_RADIUS_FT - THREE_PT_DY_FT * THREE_PT_DY_FT);
const THREE_PT_ANGLE = Math.asin(THREE_PT_DY_FT / THREE_PT_RADIUS_FT);

const DEFENSE_LABELS: Record<DefenseScheme, string> = {
  man: 'Adam Adama',
  switch: 'Switch',
  zone_23: '2-3 Alan',
  drop: 'Drop',
  press: 'Tam Saha Baskı',
};


function hashId(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function colorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 158;
}

/** Unified projection interface for both Classic 2D and Broadcast 2.5D TV Camera */
interface CourtProjection {
  mode: CourtCameraMode;
  w: number;
  h: number;
  pxPerFt: number;
  offsetX: number;
  offsetY: number;
  courtPxW: number;
  courtPxH: number;
  topY: number;
  botY: number;
  topHalfW: number;
  botHalfW: number;
  ledTopY: number;
  ledH: number;
  project: (ftX: number, ftY: number, zFt?: number) => { x: number; y: number; scale: number };
}

function createProjection(viewW: number, viewH: number, mode: CourtCameraMode): CourtProjection {
  if (mode === 'top2d') {
    const padFtX = 2.6;
    const padFtY = 3.2;
    const pxPerFt = Math.min(viewW / (COURT_W + padFtX * 2), viewH / (COURT_H + padFtY * 2));
    const courtPxW = COURT_W * pxPerFt;
    const courtPxH = COURT_H * pxPerFt;
    const offsetX = (viewW - courtPxW) / 2;
    const offsetY = (viewH - courtPxH) / 2;
    return {
      mode,
      w: viewW,
      h: viewH,
      pxPerFt,
      offsetX,
      offsetY,
      courtPxW,
      courtPxH,
      topY: offsetY,
      botY: offsetY + courtPxH,
      topHalfW: courtPxW / 2,
      botHalfW: courtPxW / 2,
      ledTopY: 0,
      ledH: 0,
      project: (ftX, ftY, zFt = 0) => ({
        x: offsetX + ftX * pxPerFt,
        y: offsetY + ftY * pxPerFt - zFt * pxPerFt * 0.52,
        scale: 1,
      }),
    };
  }

  // === 2.5D NBA TV BROADCAST PERSPECTIVE CAMERA ===
  // Leaves ~22% upper bowl for crowd + arena spotlights + live LED fascia board
  const cx = viewW / 2;
  const maxBotW = viewW * 0.94;
  const maxCourtH = viewH * 0.67;
  // Maintain realistic foreshortened NBA broadcast aspect (~2.18:1)
  const targetRatio = 2.22;
  let botW = maxBotW;
  let courtPxH = botW / targetRatio;
  if (courtPxH > maxCourtH) {
    courtPxH = maxCourtH;
    botW = courtPxH * targetRatio;
  }
  const topWidthRatio = 0.82;
  const topW = botW * topWidthRatio;
  const botY = Math.min(viewH - 12, viewH * 0.935);
  const topY = botY - courtPxH;
  const ledH = Math.max(15, Math.min(24, viewH * 0.052));
  const ledTopY = Math.max(8, topY - ledH - 6);
  const pxPerFt = (botW * 0.91) / COURT_W;

  const project = (ftX: number, ftY: number, zFt = 0) => {
    const u = ftX / COURT_W; // 0..1
    const v = ftY / COURT_H; // 0 (far) .. 1 (near)
    // Gentle perspective curve so far half compresses slightly more than near half
    const vPersp = Math.pow(Math.max(0, Math.min(1, v)), 1.07);
    const rowW = topW + (botW - topW) * vPersp;
    const scale = topWidthRatio + (1 - topWidthRatio) * vPersp;
    const x = cx + (u - 0.5) * rowW;
    const yFloor = topY + vPersp * courtPxH;
    // Vertical 3D height rises UP on screen proportional to perspective depth
    const zPx = zFt * pxPerFt * 0.92 * scale;
    return { x, y: yFloor - zPx, scale };
  };

  return {
    mode,
    w: viewW,
    h: viewH,
    pxPerFt,
    offsetX: cx - botW / 2,
    offsetY: topY,
    courtPxW: botW,
    courtPxH,
    topY,
    botY,
    topHalfW: topW / 2,
    botHalfW: botW / 2,
    ledTopY,
    ledH,
    project,
  };
}

/** Draws a projected polygon or polyline in court feet coordinates */
function traceFtPoly(
  ctx: CanvasRenderingContext2D,
  proj: CourtProjection,
  pts: Array<[number, number]>,
  close = false,
) {
  ctx.beginPath();
  pts.forEach(([fx, fy], idx) => {
    const p = proj.project(fx, fy);
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  if (close) ctx.closePath();
}

function traceFtArc(
  ctx: CanvasRenderingContext2D,
  proj: CourtProjection,
  cxFt: number,
  cyFt: number,
  rFt: number,
  aStart: number,
  aEnd: number,
  steps = 28,
) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const ang = aStart + ((aEnd - aStart) * i) / steps;
    const p = proj.project(cxFt + Math.cos(ang) * rFt, cyFt + Math.sin(ang) * rFt);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
}

/** Draws the complete static arena + court floor for either 2.5D TV or Classic 2D mode */
function drawStaticCourt(
  canvas: HTMLCanvasElement,
  homeTeam: Team,
  mode: CourtCameraMode,
  centerLogoImg?: HTMLImageElement | null,
) {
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
  const proj = createProjection(w, h, mode);
  const { pxPerFt } = proj;
  const [hr, hg, hb] = hexToRgb(homeTeam.primaryColor);
  const [sr, sg, sb] = hexToRgb(homeTeam.secondaryColor || '#facc15');

  // 1. Dark Arena Backdrop + Overhead Spotlights
  const stadiumGrad = ctx.createRadialGradient(w / 2, h * 0.25, h * 0.08, w / 2, h * 0.5, Math.max(w, h) * 0.78);
  stadiumGrad.addColorStop(0, '#182132');
  stadiumGrad.addColorStop(0.65, '#0d111a');
  stadiumGrad.addColorStop(1, '#07090e');
  ctx.fillStyle = stadiumGrad;
  ctx.fillRect(0, 0, w, h);

  // Upper Bowl Seating Rows in 2.5D TV Mode
  if (mode === 'tv25d') {
    const bowlBottom = proj.ledTopY;
    const tierCount = 5;
    for (let t = 0; t < tierCount; t++) {
      const y1 = (bowlBottom * t) / tierCount;
      const y2 = (bowlBottom * (t + 1)) / tierCount;
      ctx.fillStyle = t % 2 === 0 ? 'rgba(18, 24, 38, 0.85)' : 'rgba(13, 18, 29, 0.92)';
      ctx.fillRect(0, y1, w, y2 - y1 + 0.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.fillRect(0, y2 - 1, w, 1);
    }

    // Warm overhead stadium spotlight cones casting down from rafters
    const spotXs = [w * 0.22, w * 0.5, w * 0.78];
    for (const sxPos of spotXs) {
      const cone = ctx.createLinearGradient(sxPos, 0, sxPos, proj.botY * 0.85);
      cone.addColorStop(0, 'rgba(255, 232, 188, 0.14)');
      cone.addColorStop(0.45, 'rgba(255, 232, 188, 0.04)');
      cone.addColorStop(1, 'rgba(255, 232, 188, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(sxPos - 14, 0);
      ctx.lineTo(sxPos + 14, 0);
      ctx.lineTo(sxPos + w * 0.18, proj.botY * 0.85);
      ctx.lineTo(sxPos - w * 0.18, proj.botY * 0.85);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 2. Home-Team Colored Court Apron (Trapezoid in 2.5D, Rect in 2D)
  const apronFtX = 3.2;
  const apronFtY = 2.6;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 22;
  traceFtPoly(
    ctx,
    proj,
    [
      [-apronFtX, -apronFtY],
      [COURT_W + apronFtX, -apronFtY],
      [COURT_W + apronFtX, COURT_H + apronFtY],
      [-apronFtX, COURT_H + apronFtY],
    ],
    true,
  );
  ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.88)`;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, 0.42)`;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 3. Staggered Maple Hardwood Parquet Floor Planks (Clipped to Court Boundary!)
  ctx.save();
  traceFtPoly(
    ctx,
    proj,
    [
      [0, 0],
      [COURT_W, 0],
      [COURT_W, COURT_H],
      [0, COURT_H],
    ],
    true,
  );
  ctx.clip();

  const plankRows = 22;
  const ftPerRow = COURT_H / plankRows;
  const mapleTones = ['#d9aa71', '#cf9c61', '#deb37c', '#c89457', '#d4a369'];
  for (let row = 0; row < plankRows; row++) {
    const fy0 = row * ftPerRow;
    const fy1 = (row + 1) * ftPerRow;
    const cols = 7;
    const colFt = COURT_W / cols;
    const stagger = (row % 2) * (colFt * 0.5);
    for (let col = -1; col <= cols; col++) {
      const fx0 = Math.max(0, col * colFt + stagger);
      const fx1 = Math.min(COURT_W, (col + 1) * colFt + stagger);
      if (fx1 <= fx0) continue;
      const toneIdx = (row * 3 + col * 5 + 21) % mapleTones.length;
      traceFtPoly(
        ctx,
        proj,
        [
          [fx0, fy0],
          [fx1, fy0],
          [fx1, fy1],
          [fx0, fy1],
        ],
        true,
      );
      ctx.fillStyle = mapleTones[toneIdx];
      ctx.fill();
    }
    // Hairline horizontal wood seam
    const pL = proj.project(0, fy0);
    const pR = proj.project(COURT_W, fy0);
    ctx.beginPath();
    ctx.moveTo(pL.x, pL.y);
    ctx.lineTo(pR.x, pR.y);
    ctx.strokeStyle = 'rgba(78, 45, 16, 0.14)';
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }

  // Polished broadcast arena overhead glare & reflection sheen
  const midPt = proj.project(47, 25);
  const centerSpot = ctx.createRadialGradient(midPt.x, midPt.y, proj.courtPxH * 0.08, midPt.x, midPt.y, proj.courtPxW * 0.6);
  centerSpot.addColorStop(0, 'rgba(255, 250, 236, 0.2)');
  centerSpot.addColorStop(0.55, 'rgba(255, 245, 224, 0.04)');
  centerSpot.addColorStop(1, 'rgba(12, 8, 4, 0.24)');
  ctx.fillStyle = centerSpot;
  ctx.fillRect(0, 0, w, h);

  // 4. Painted Keys + Secondary Lane Accent Stripes
  const drawKeyFill = (x0: number, x1: number) => {
    traceFtPoly(
      ctx,
      proj,
      [
        [x0, 17],
        [x1, 17],
        [x1, 33],
        [x0, 33],
      ],
      true,
    );
    ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.66)`;
    ctx.fill();

    // Inner secondary trim stripes
    for (const [sy0, sy1] of [
      [17, 17.75],
      [32.25, 33],
    ]) {
      traceFtPoly(
        ctx,
        proj,
        [
          [x0, sy0],
          [x1, sy0],
          [x1, sy1],
          [x0, sy1],
        ],
        true,
      );
      ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, 0.28)`;
      ctx.fill();
    }
  };
  drawKeyFill(0, 19);
  drawKeyFill(COURT_W - 19, COURT_W);

  // 5. Center-Court Official NBA Logo (foreshortened cleanly in 2.5D!)
  if (centerLogoImg && centerLogoImg.complete && centerLogoImg.naturalWidth > 0) {
    ctx.save();
    ctx.globalAlpha = 0.84;
    const pC = proj.project(47, 25);
    const pR = proj.project(47 + 7.2, 25);
    const pB = proj.project(47, 25 + 7.2);
    const radX = Math.abs(pR.x - pC.x);
    const radY = Math.abs(pB.y - pC.y);
    ctx.drawImage(centerLogoImg, pC.x - radX, pC.y - radY, radX * 2, radY * 2);
    ctx.restore();
  } else {
    traceFtArc(ctx, proj, 47, 25, 6.4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.56)`;
    ctx.fill();
    const pC = proj.project(47, 25);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.44)';
    ctx.font = `800 ${Math.max(12, Math.round(pxPerFt * 6.0))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(homeTeam.abbrev, pC.x, pC.y);
  }

  // 6. Crisp NBA Court Markings (Projected!)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = Math.max(1.25, pxPerFt * 0.21);

  // Outer Boundary
  traceFtPoly(
    ctx,
    proj,
    [
      [0, 0],
      [COURT_W, 0],
      [COURT_W, COURT_H],
      [0, COURT_H],
    ],
    true,
  );
  ctx.stroke();

  // Half-Court Line
  traceFtPoly(ctx, proj, [
    [47, 0],
    [47, COURT_H],
  ]);
  ctx.stroke();

  // Center Circles
  traceFtArc(ctx, proj, 47, 25, 6, 0, Math.PI * 2, 36);
  ctx.stroke();
  traceFtArc(ctx, proj, 47, 25, 2, 0, Math.PI * 2, 24);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';

  // Painted Key Borders + Authentic NBA Lane Hash Blocks
  for (const [x0, x1] of [
    [0, 19],
    [COURT_W - 19, COURT_W],
  ]) {
    traceFtPoly(
      ctx,
      proj,
      [
        [x0, 17],
        [x1, 17],
        [x1, 33],
        [x0, 33],
      ],
      true,
    );
    ctx.stroke();
  }
  for (const ft of [7, 8, 11, 14]) {
    for (const [bx, by1, by2] of [
      [ft, 17, 16.1],
      [ft, 33, 33.9],
      [COURT_W - ft, 17, 16.1],
      [COURT_W - ft, 33, 33.9],
    ]) {
      traceFtPoly(ctx, proj, [
        [bx, by1],
        [bx, by2],
      ]);
      ctx.stroke();
    }
  }

  // Free Throw Outer Solid & Inner Dashed Semicircles
  traceFtArc(ctx, proj, 19, 25, 6, -Math.PI / 2, Math.PI / 2, 24);
  ctx.stroke();
  traceFtArc(ctx, proj, COURT_W - 19, 25, 6, Math.PI / 2, (Math.PI * 3) / 2, 24);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([4, 3.5]);
  traceFtArc(ctx, proj, 19, 25, 6, Math.PI / 2, (Math.PI * 3) / 2, 20);
  ctx.stroke();
  traceFtArc(ctx, proj, COURT_W - 19, 25, 6, -Math.PI / 2, Math.PI / 2, 20);
  ctx.stroke();
  ctx.restore();

  // Restricted Area Arcs
  traceFtArc(ctx, proj, LEFT_HOOP.x, LEFT_HOOP.y, 4, -Math.PI / 2, Math.PI / 2, 18);
  ctx.stroke();
  traceFtArc(ctx, proj, RIGHT_HOOP.x, RIGHT_HOOP.y, 4, Math.PI / 2, (Math.PI * 3) / 2, 18);
  ctx.stroke();

  // Exact Tangent NBA 3-Point Lines
  const drawThreePoint = (isLeft: boolean) => {
    const hoopX = isLeft ? LEFT_HOOP.x : RIGHT_HOOP.x;
    const cornerEndX = isLeft ? LEFT_HOOP.x + THREE_PT_DX_FT : RIGHT_HOOP.x - THREE_PT_DX_FT;
    const startX = isLeft ? 0 : COURT_W;
    traceFtPoly(ctx, proj, [
      [startX, CORNER_Y_FT],
      [cornerEndX, CORNER_Y_FT],
    ]);
    ctx.stroke();
    traceFtPoly(ctx, proj, [
      [startX, COURT_H - CORNER_Y_FT],
      [cornerEndX, COURT_H - CORNER_Y_FT],
    ]);
    ctx.stroke();
    if (isLeft) traceFtArc(ctx, proj, hoopX, 25, THREE_PT_RADIUS_FT, -THREE_PT_ANGLE, THREE_PT_ANGLE, 36);
    else traceFtArc(ctx, proj, hoopX, 25, THREE_PT_RADIUS_FT, Math.PI - THREE_PT_ANGLE, Math.PI + THREE_PT_ANGLE, 36);
    ctx.stroke();
  };
  drawThreePoint(true);
  drawThreePoint(false);

  ctx.restore(); // End court clip

  // 7. Classic 2D Flat Backboards & Rims (in 2.5D mode, raised 3D hoops are drawn in dynamic layer for true Z-depth!)
  if (mode === 'top2d') {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.96)';
    ctx.lineWidth = Math.max(2.2, pxPerFt * 0.36);
    for (const bx of [4, COURT_W - 4]) {
      traceFtPoly(ctx, proj, [
        [bx, 22],
        [bx, 28],
      ]);
      ctx.stroke();
    }
    for (const hp of [LEFT_HOOP, RIGHT_HOOP]) {
      const p = proj.project(hp.x, hp.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.15 * pxPerFt, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = Math.max(1.9, pxPerFt * 0.3);
      ctx.stroke();
    }
  }
}

/** Draws a fading basketball playbook wavy dribble line (〰〰) or smooth solid cut line (───➤) */
function drawPlaybookTrail(ctx: CanvasRenderingContext2D, trail: TrailSample[], proj: CourtProjection) {
  if (trail.length < 2) return;
  const maxAge = 1.45;

  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const alpha = Math.max(0, 1 - b.age / maxAge) * 0.7;
    if (alpha <= 0.03) continue;

    const p1 = proj.project(a.x, a.y);
    const p2 = proj.project(b.x, b.y);
    ctx.strokeStyle =
      b.kind === 'dribble' ? `rgba(255, 232, 138, ${alpha})` : `rgba(255, 255, 255, ${alpha * 0.85})`;
    ctx.lineWidth = b.kind === 'dribble' ? 1.7 : 1.45;
    ctx.lineCap = 'round';

    if (b.kind === 'dribble') {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.8) continue;
      const nx = -dy / len;
      const ny = dx / len;
      const waveAmp = Math.min(3.0, proj.pxPerFt * 0.36);
      const sign = i % 2 === 0 ? 1 : -1;
      const mx = (p1.x + p2.x) / 2 + nx * waveAmp * sign;
      const my = (p1.y + p2.y) / 2 + ny * waveAmp * sign;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
  }
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  size: number,
  color: string,
) {
  const ang = Math.atan2(toY - fromY, toX - fromX);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(ang - 0.42), toY - size * Math.sin(ang - 0.42));
  ctx.lineTo(toX - size * Math.cos(ang + 0.42), toY - size * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
}

/** Draws animated upper-bowl crowd + live digital LED sideline boards in 2.5D TV mode */
function drawCrowdAndLedBoards(
  ctx: CanvasRenderingContext2D,
  proj: CourtProjection,
  homeTeam: Team,
  frame: CourtFrame,
  timeSec: number,
  momentum: number,
) {
  const { w, ledTopY, ledH } = proj;
  const [hr, hg, hb] = hexToRgb(homeTeam.primaryColor);
  const [sr, sg, sb] = hexToRgb(homeTeam.secondaryColor || '#facc15');

  const isBigEvent =
    frame.hoopEffect?.kind === 'swish' ||
    Boolean(frame.blockBurst) ||
    Math.abs(momentum) >= 48 ||
    Boolean(frame.calloutText);

  // 1. Animated Spectator Crowd in Upper Bowl (deterministic positions, zero flicker!)
  const rows = 4;
  const cols = Math.max(26, Math.floor(w / 18));
  for (let r = 0; r < rows; r++) {
    const baseY = (ledTopY * (r + 0.55)) / rows;
    const personR = 2.6 + r * 0.45;
    for (let c = 0; c < cols; c++) {
      const seed = (r * 97 + c * 31 + 13) % 100;
      if (seed < 14) continue; // subtle empty aisle seats
      const px = ((c + 0.5 + ((seed % 7) - 3) * 0.06) * w) / cols;
      const bounce = isBigEvent
        ? Math.abs(Math.sin(timeSec * 9.5 + seed * 0.7)) * (2.6 + r * 0.5)
        : Math.sin(timeSec * 1.8 + seed) * 0.4;
      const py = baseY - bounce;

      // Occasional home-team jersey pops among dark arena crowd
      const wearsHome = seed > 78;
      const wearsGold = seed === 76 || seed === 77;
      ctx.fillStyle = wearsHome
        ? `rgba(${hr}, ${hg}, ${hb}, 0.78)`
        : wearsGold
          ? `rgba(${sr}, ${sg}, ${sb}, 0.65)`
          : `rgba(${32 + (seed % 26)}, ${40 + (seed % 24)}, ${58 + (seed % 28)}, 0.82)`;
      // Shoulders
      ctx.beginPath();
      ctx.ellipse(px, py + personR * 1.15, personR * 1.35, personR * 0.85, 0, Math.PI, 0);
      ctx.fill();
      // Head
      ctx.fillStyle = wearsHome ? 'rgba(218, 175, 140, 0.78)' : 'rgba(148, 130, 118, 0.52)';
      ctx.beginPath();
      ctx.arc(px, py, personR * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Live Digital LED Sideline Marquee Boards (just behind far sideline!)
  const ledLeft = w / 2 - proj.topHalfW * 1.03;
  const ledW = proj.topHalfW * 2.06;

  // Bezel casing
  ctx.fillStyle = '#070a10';
  ctx.fillRect(ledLeft - 2, ledTopY - 1, ledW + 4, ledH + 2);

  // Determine active LED broadcast theme
  let ledBgA = `rgba(${hr}, ${hg}, ${hb}, 0.88)`;
  let ledBgB = '#111827';
  let ledText = `${homeTeam.fullName.toUpperCase()} ARENA   •   NBA CANLI YAYIN   •   ${frame.playLabel.toUpperCase()}   •   ${DEFENSE_LABELS[frame.defenseScheme].toUpperCase()}`;
  let ledTextColor = '#f8fafc';

  if (frame.blockBurst) {
    ledBgA = '#b91c1c';
    ledBgB = '#450a0a';
    ledText = '🖐️  REJECTED!  •  DEV BLOK!  •  SAVUNMA DUVARI!  🖐️';
    ledTextColor = '#fef08a';
  } else if (frame.hoopEffect?.kind === 'swish') {
    ledBgA = '#ea580c';
    ledBgB = '#9a3412';
    ledText = frame.calloutText
      ? `🔥  ${frame.calloutText}  •  ${homeTeam.abbrev} ARENA  •  ${frame.calloutText}  🔥`
      : '🔥  SWISH!  •  ISABETLİ ŞUT!  •  NBA CANLI YAYIN  🔥';
    ledTextColor = '#fef08a';
  } else if (frame.calloutText) {
    ledBgA = '#1d4ed8';
    ledBgB = '#0f172a';
    ledText = `⚡  ${frame.calloutText}  •  ${frame.playLabel.toUpperCase()}  ⚡`;
    ledTextColor = '#fde047';
  }

  const ledGrad = ctx.createLinearGradient(ledLeft, ledTopY, ledLeft + ledW, ledTopY);
  ledGrad.addColorStop(0, ledBgB);
  ledGrad.addColorStop(0.25, ledBgA);
  ledGrad.addColorStop(0.75, ledBgA);
  ledGrad.addColorStop(1, ledBgB);

  ctx.save();
  ctx.beginPath();
  ctx.rect(ledLeft, ledTopY, ledW, ledH);
  ctx.clip();
  ctx.fillStyle = ledGrad;
  ctx.fillRect(ledLeft, ledTopY, ledW, ledH);

  // Subtle LED pixel scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let sy = ledTopY; sy < ledTopY + ledH; sy += 3) {
    ctx.fillRect(ledLeft, sy, ledW, 1);
  }

  // Scrolling crisp LED text
  ctx.font = `800 ${Math.max(9.5, Math.round(ledH * 0.6))}px "Barlow Condensed", sans-serif`;
  ctx.fillStyle = ledTextColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const repeated = `${ledText}        ★        ${ledText}        ★        `;
  const textW = ctx.measureText(`${ledText}        ★        `).width;
  const scrollX = (timeSec * 42) % Math.max(1, textW);
  ctx.fillText(repeated, ledLeft - scrollX, ledTopY + ledH / 2 + 0.5);
  ctx.restore();

  // Top & bottom LED glow trim
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(ledLeft, ledTopY, ledW, ledH);
}

/** Draws a 3D rising NBA stanchion, glass backboard, rim & animated swishing net in 2.5D TV mode */
function draw3dHoopAssembly(
  ctx: CanvasRenderingContext2D,
  proj: CourtProjection,
  side: 'left' | 'right',
  hoopEffect: CourtFrame['hoopEffect'],
) {
  const isLeft = side === 'left';
  const hoopFt = isLeft ? LEFT_HOOP : RIGHT_HOOP;
  const baseFtX = isLeft ? -1.4 : COURT_W + 1.4;
  const boardFtX = isLeft ? 4.0 : COURT_W - 4.0;
  const dir = isLeft ? 1 : -1;

  const baseFloor = proj.project(baseFtX, 25, 0);
  const poleTop = proj.project(baseFtX, 25, 11.2);
  const boardCenter = proj.project(boardFtX, 25, 10.6);
  const rimPos = proj.project(hoopFt.x, hoopFt.y, 9.6);
  const s = rimPos.scale;

  // Stanchion base padding on apron
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(baseFloor.x - 5 * s, baseFloor.y - 4 * s, 10 * s, 7 * s, 2);
  ctx.fill();
  ctx.stroke();

  // Dark steel vertical pole & angled boom arm
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = Math.max(3, 4.2 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(baseFloor.x, baseFloor.y);
  ctx.lineTo(poleTop.x, poleTop.y);
  ctx.lineTo(boardCenter.x, boardCenter.y);
  ctx.stroke();

  // Specular highlight along stanchion
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(baseFloor.x - 1, baseFloor.y);
  ctx.lineTo(poleTop.x - 1, poleTop.y);
  ctx.lineTo(boardCenter.x, boardCenter.y - 1);
  ctx.stroke();

  // Translucent 3D Glass Backboard (angled slightly to match broadcast perspective!)
  const bw = 4.2 * s;
  const bh = 16.5 * s;
  const skewY = 5.5 * s;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(boardCenter.x - dir * bw, boardCenter.y - bh * 0.55 - skewY * 0.5);
  ctx.lineTo(boardCenter.x + dir * bw, boardCenter.y - bh * 0.55 + skewY * 0.5);
  ctx.lineTo(boardCenter.x + dir * bw, boardCenter.y + bh * 0.45 + skewY * 0.5);
  ctx.lineTo(boardCenter.x - dir * bw, boardCenter.y + bh * 0.45 - skewY * 0.5);
  ctx.closePath();
  ctx.fillStyle = 'rgba(226, 240, 255, 0.24)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Red/White inner shooter's square
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
  ctx.lineWidth = 1;
  ctx.strokeRect(boardCenter.x - 2.2 * s, boardCenter.y - 2.2 * s, 4.4 * s, 5.2 * s);
  ctx.restore();

  // Animated Braided White Net (physically whips on swish!)
  const isSwishing =
    hoopEffect &&
    hoopEffect.kind === 'swish' &&
    ((hoopEffect.side === 'home' && !isLeft) || (hoopEffect.side === 'away' && isLeft));
  const whip = isSwishing ? Math.sin(hoopEffect.progress * Math.PI * 3) * 5.2 * (1 - hoopEffect.progress) : 0;

  const rimRx = Math.max(4.5, proj.pxPerFt * 1.05 * s);
  const rimRy = rimRx * 0.44;
  const netH = Math.max(7, proj.pxPerFt * 1.45 * s);

  ctx.save();
  ctx.strokeStyle = isSwishing ? 'rgba(254, 240, 138, 0.92)' : 'rgba(241, 245, 249, 0.78)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  // Outer net tapered sides + cross-mesh
  ctx.moveTo(rimPos.x - rimRx * 0.9, rimPos.y);
  ctx.quadraticCurveTo(rimPos.x - rimRx * 0.55 + whip * 0.6, rimPos.y + netH * 0.6, rimPos.x - rimRx * 0.45 + whip, rimPos.y + netH);
  ctx.moveTo(rimPos.x + rimRx * 0.9, rimPos.y);
  ctx.quadraticCurveTo(rimPos.x + rimRx * 0.55 + whip * 0.6, rimPos.y + netH * 0.6, rimPos.x + rimRx * 0.45 + whip, rimPos.y + netH);
  ctx.moveTo(rimPos.x - rimRx * 0.45 + whip, rimPos.y + netH);
  ctx.lineTo(rimPos.x + rimRx * 0.45 + whip, rimPos.y + netH);
  // Diagonal mesh lines
  ctx.moveTo(rimPos.x - rimRx * 0.5, rimPos.y + rimRy * 0.5);
  ctx.lineTo(rimPos.x + rimRx * 0.35 + whip * 0.8, rimPos.y + netH * 0.85);
  ctx.moveTo(rimPos.x + rimRx * 0.5, rimPos.y + rimRy * 0.5);
  ctx.lineTo(rimPos.x - rimRx * 0.35 + whip * 0.8, rimPos.y + netH * 0.85);
  ctx.stroke();
  ctx.restore();

  // Bright 3D Orange Rim Ellipse
  ctx.beginPath();
  ctx.ellipse(rimPos.x, rimPos.y, rimRx, rimRy, 0, 0, Math.PI * 2);
  ctx.strokeStyle = '#ff6a00';
  ctx.lineWidth = Math.max(1.9, 2.2 * s);
  ctx.stroke();
}

interface DribbleAnchor {
  handX: number;
  handY: number;
  floorY: number;
  bounce01: number;
  scale: number;
}

/** Draws a sculpted tapered limb segment (thigh, shin, upper arm, forearm) — zero stick-figure lines! */
function drawTaperedLimb(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number,
  fill: string,
  stroke?: string,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.25) {
    ctx.beginPath();
    ctx.arc(x1, y1, Math.max(r1, r2), 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    return;
  }
  const angle = Math.atan2(dy, dx);
  const nx = -dy / len;
  const ny = dx / len;

  ctx.beginPath();
  ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
  ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
  ctx.arc(x2, y2, r2, angle + Math.PI / 2, angle - Math.PI / 2, true);
  ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
  ctx.arc(x1, y1, r1, angle - Math.PI / 2, angle + Math.PI / 2, true);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }
}

/**
 * Draws a Broadcast Stil 1 2.5D NBA Athlete:
 * - Real NBA ESPN headshot inside a crisp circular broadcast head (zero random skin tones!)
 * - Sculpted 2-segment limbs in NBA compression sleeves & full-length leg tights
 * - Authentic visibly distinct NBA height & position build scaling (5'11" guard -> 7'4" center!)
 * - Gravity-synced, hand-locked dribble anchor returned so the ball bounces straight into the palm
 */
function drawStylizedPlayer25D(
  ctx: CanvasRenderingContext2D,
  d: CourtDot,
  proj: CourtProjection,
  jerseyFill: string,
  trimColor: string,
  isOffense: boolean,
  attackDir: 1 | -1,
  heightIn: number,
  timeSec: number,
  isJumping: boolean,
  headshotImg: HTMLImageElement | null,
): DribbleAnchor | null {
  const floor = proj.project(d.x, d.y, 0);

  // Real, clearly visible NBA height scaling: 71" (5'11") -> 0.78x, 79" (6'7") -> 1.04x, 87" (7'3") -> 1.30x!
  const heightRatio = Math.max(0, Math.min(1.18, (heightIn - 71) / 16));
  const hScale = 0.78 + heightRatio * 0.52;
  const buildScale =
    d.pos === 'C' ? 1.11 : d.pos === 'PF' ? 1.06 : d.pos === 'SF' ? 1.0 : d.pos === 'SG' ? 0.95 : 0.91;

  const baseUnit = Math.max(8.2, proj.pxPerFt * 1.44) * floor.scale;
  const unit = baseUnit * hScale;

  const moveSpeed = Math.hypot(d.vx, d.vy);
  const moveFactor = Math.min(1, Math.max(0, (moveSpeed - 0.35) / 8.5));
  const hash = hashId(d.playerId);

  // Compression gear palette (ZERO random skin tones — matches NBA sleeves & leg tights!)
  const lightJersey = isLightColor(jerseyFill);
  const sleeveFill = lightJersey ? '#dce3ec' : '#181f2c';
  const sleeveStroke = lightJersey ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.16)';
  const gloveFill = lightJersey ? '#cbd5e1' : '#252f42';

  // Smooth athletic facing direction (leading velocity when moving, attacking hoop when stationary)
  const facing: 1 | -1 = Math.abs(d.vx) > 0.7 ? (d.vx > 0 ? 1 : -1) : attackDir;

  // Smooth velocity-weighted stride & vertical cadence (zero frantic jitter!)
  const stridePhase = timeSec * 7.6 + (hash % 19) * 0.37;
  const strideSin = Math.sin(stridePhase) * moveFactor;
  const strideCos = Math.cos(stridePhase) * moveFactor;

  const jumpLift = isJumping ? unit * 0.68 : 0;
  const runBob = !isJumping ? Math.abs(strideCos) * unit * 0.065 : 0;
  const idleBreathe = !isJumping && moveFactor < 0.15 ? Math.sin(timeSec * 2.6 + (hash % 11)) * unit * 0.022 : 0;
  const defCrouch = !isOffense && !isJumping ? unit * 0.12 : 0;
  const leanX = Math.max(-1, Math.min(1, d.vx / 13)) * unit * 0.14;

  const px = floor.x;
  const py = floor.y;

  // 1. Active Ball-Handler Floor Spotlight Halo
  if (d.hasBall) {
    const spot = ctx.createRadialGradient(px, py, unit * 0.18, px, py, unit * 1.6);
    spot.addColorStop(0, 'rgba(255, 245, 210, 0.36)');
    spot.addColorStop(1, 'rgba(255, 245, 210, 0)');
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.ellipse(px, py, unit * 1.6, unit * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Grounded Drop Shadow (scales with build & shrinks cleanly during jumps)
  const shScale = isJumping ? 0.68 : 1.0;
  ctx.beginPath();
  ctx.ellipse(px, py + 1.2, unit * 0.56 * buildScale * shScale, unit * 0.22 * shScale, 0, 0, Math.PI * 2);
  ctx.fillStyle = isJumping ? 'rgba(0, 0, 0, 0.20)' : 'rgba(0, 0, 0, 0.40)';
  ctx.fill();

  // 3. Status Floor Rings (Double-Team Trap / Hot Hand / Ball-Handler Ring)
  if (d.isDoubleTeamed) {
    ctx.save();
    ctx.setLineDash([3.5, 3]);
    ctx.beginPath();
    ctx.ellipse(px, py + 1.2, unit * 0.94, unit * 0.38, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.9;
    ctx.stroke();
    ctx.restore();
  } else if (d.hotCold === 'hot') {
    ctx.beginPath();
    ctx.ellipse(px, py + 1.2, unit * 0.84, unit * 0.34, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.92)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (d.hasBall) {
    ctx.beginPath();
    ctx.ellipse(px, py + 1.2, unit * 0.78, unit * 0.3, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Skeleton vertical anchors
  const footY = py - jumpLift - runBob;
  const hipY = footY - unit * 0.96 + defCrouch + idleBreathe;
  const torsoH = unit * 0.92;
  const torsoW = unit * 0.78 * buildScale;
  const shoulderY = hipY - torsoH;
  const torsoCx = px + leanX;

  // Broadcast head scales gently with height while staying crisp & readable for guards too
  const headR = Math.max(5.6, baseUnit * (0.45 + heightRatio * 0.08));
  const headX = torsoCx + leanX * 0.22;
  const headY = shoulderY - headR * 0.92;

  // 4. Sculpted 2-Segment Legs in Full-Length NBA Compression Tights + Crew Socks + Sneakers
  const stanceHalf = d.isScreening
    ? unit * 0.30 * buildScale
    : !isOffense && !isJumping
      ? unit * 0.28 * buildScale
      : unit * 0.19 * buildScale;

  const hipLX = px - unit * 0.15 * buildScale;
  const hipRX = px + unit * 0.15 * buildScale;

  let lAnkleX = px - stanceHalf + strideSin * unit * 0.30;
  let rAnkleX = px + stanceHalf - strideSin * unit * 0.30;
  let lAnkleY = footY - Math.max(0, -strideSin) * unit * 0.22;
  let rAnkleY = footY - Math.max(0, strideSin) * unit * 0.22;

  if (isJumping) {
    lAnkleX = px - unit * 0.18;
    rAnkleX = px + unit * 0.18;
    lAnkleY = footY - unit * 0.14;
    rAnkleY = footY - unit * 0.06;
  }

  const kneeBendX = isJumping ? facing * unit * 0.16 : !isOffense ? 0 : facing * unit * 0.09 * moveFactor;
  const lKneeX = (hipLX + lAnkleX) * 0.5 + kneeBendX - (!isOffense ? unit * 0.08 : 0);
  const rKneeX = (hipRX + rAnkleX) * 0.5 + kneeBendX + (!isOffense ? unit * 0.08 : 0);
  const lKneeY = (hipY + unit * 0.24 + lAnkleY) * 0.5 - (isJumping ? unit * 0.08 : 0);
  const rKneeY = (hipY + unit * 0.24 + rAnkleY) * 0.5 - (isJumping ? unit * 0.05 : 0);

  const thighR = Math.max(1.8, unit * 0.145 * buildScale);
  const kneeR = Math.max(1.5, unit * 0.112 * buildScale);
  const ankleR = Math.max(1.2, unit * 0.082 * buildScale);

  // Left & Right Legs (Thigh -> Knee -> Shin)
  for (const [hx, hy, kx, ky, ax, ay] of [
    [hipLX, hipY + unit * 0.22, lKneeX, lKneeY, lAnkleX, lAnkleY - unit * 0.06],
    [hipRX, hipY + unit * 0.22, rKneeX, rKneeY, rAnkleX, rAnkleY - unit * 0.06],
  ]) {
    drawTaperedLimb(ctx, hx, hy, kx, ky, thighR, kneeR, sleeveFill, sleeveStroke);
    drawTaperedLimb(ctx, kx, ky, ax, ay, kneeR, ankleR, sleeveFill, sleeveStroke);

    // Subtle team-accent knee compression band
    ctx.beginPath();
    ctx.arc(kx, ky, kneeR * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = trimColor;
    ctx.lineWidth = Math.max(0.9, unit * 0.045);
    ctx.stroke();

    // White NBA Crew Sock cuff above sneaker
    const sockTopX = kx + (ax - kx) * 0.72;
    const sockTopY = ky + (ay - ky) * 0.72;
    drawTaperedLimb(ctx, sockTopX, sockTopY, ax, ay, ankleR * 1.06, ankleR * 0.98, '#f8fafc');
  }

  // Chunky Stylized NBA Sneakers (dark outsole + white midsole + team upper)
  for (const [sx, sy] of [
    [lAnkleX, lAnkleY],
    [rAnkleX, rAnkleY],
  ]) {
    const shoeX = sx + facing * unit * 0.06;
    const shoeW = unit * 0.21 * buildScale;
    const shoeH = unit * 0.095;
    // Upper
    ctx.fillStyle = lightJersey ? jerseyFill : '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(shoeX, sy - shoeH * 0.25, shoeW, shoeH, 0, 0, Math.PI * 2);
    ctx.fill();
    // Team trim accent stripe
    ctx.fillStyle = trimColor;
    ctx.fillRect(shoeX - shoeW * 0.5, sy - shoeH * 0.45, shoeW, Math.max(1.1, shoeH * 0.42));
    // Dark rubber outsole
    ctx.beginPath();
    ctx.ellipse(shoeX, sy + shoeH * 0.3, shoeW * 1.02, shoeH * 0.55, 0, 0, Math.PI);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
  }

  // 5. Athletic NBA Shorts with Waistband & Side Trim
  const shortsW = torsoW * 0.96;
  const shortsH = unit * 0.45;
  ctx.fillStyle = jerseyFill;
  ctx.strokeStyle = lightJersey ? 'rgba(15, 23, 42, 0.72)' : 'rgba(11, 14, 19, 0.85)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.roundRect(px - shortsW / 2, hipY - unit * 0.04, shortsW, shortsH, [unit * 0.08, unit * 0.08, unit * 0.14, unit * 0.14]);
  ctx.fill();
  ctx.stroke();

  // Shorts hem/waist accent trim
  ctx.fillStyle = trimColor;
  ctx.fillRect(px - shortsW / 2 + 1.2, hipY - unit * 0.03, shortsW - 2.4, Math.max(1.4, unit * 0.075));

  // 6. V-Taper Athletic Jersey Torso
  const topW = torsoW;
  const waistW = torsoW * 0.86;
  ctx.beginPath();
  ctx.moveTo(torsoCx - topW / 2, shoulderY + unit * 0.12);
  ctx.quadraticCurveTo(torsoCx, shoulderY - unit * 0.06, torsoCx + topW / 2, shoulderY + unit * 0.12);
  ctx.lineTo(px + waistW / 2, hipY + unit * 0.04);
  ctx.lineTo(px - waistW / 2, hipY + unit * 0.04);
  ctx.closePath();
  ctx.fillStyle = jerseyFill;
  ctx.fill();
  ctx.strokeStyle = lightJersey ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  // Subtle torso shading & side trim panels
  const sideW = Math.max(1.5, unit * 0.1);
  ctx.fillStyle = trimColor;
  ctx.fillRect(torsoCx - topW * 0.44, shoulderY + unit * 0.18, sideW, torsoH * 0.72);
  ctx.fillRect(torsoCx + topW * 0.44 - sideW, shoulderY + unit * 0.18, sideW, torsoH * 0.72);

  // Collar V-neck trim
  ctx.beginPath();
  ctx.arc(torsoCx, shoulderY + unit * 0.06, torsoW * 0.22, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.strokeStyle = trimColor;
  ctx.lineWidth = Math.max(1.2, unit * 0.075);
  ctx.stroke();

  // 7. Pose-Aware 2-Segment Compression-Sleeve Arms & Gravity-Synced Dribble Anchor!
  const lShX = torsoCx - topW * 0.48;
  const rShX = torsoCx + topW * 0.48;
  const shY = shoulderY + unit * 0.17;
  const upperArmR = Math.max(1.5, unit * 0.125 * buildScale);
  const elbowR = Math.max(1.3, unit * 0.102 * buildScale);
  const wristR = Math.max(1.1, unit * 0.08 * buildScale);

  const drawArm = (sx: number, sy: number, ex: number, ey: number, wx: number, wy: number) => {
    drawTaperedLimb(ctx, sx, sy, ex, ey, upperArmR, elbowR, sleeveFill, sleeveStroke);
    drawTaperedLimb(ctx, ex, ey, wx, wy, elbowR, wristR, sleeveFill, sleeveStroke);
    // Hand / wrist cuff
    ctx.beginPath();
    ctx.arc(wx, wy, wristR * 1.15, 0, Math.PI * 2);
    ctx.fillStyle = gloveFill;
    ctx.fill();
  };

  let dribbleAnchor: DribbleAnchor | null = null;

  if (d.isScreening) {
    // Solid screen stance: forearms locked across chest
    drawArm(lShX, shY, lShX - unit * 0.12, shY + unit * 0.30, torsoCx + unit * 0.10, shY + unit * 0.38);
    drawArm(rShX, shY, rShX + unit * 0.12, shY + unit * 0.30, torsoCx - unit * 0.10, shY + unit * 0.38);
  } else if (isJumping) {
    // Authentic Jump Shot / Contest follow-through!
    const shootShX = facing > 0 ? rShX : lShX;
    const guideShX = facing > 0 ? lShX : rShX;
    // Shooting arm extended high above head
    drawArm(
      shootShX,
      shY,
      shootShX + facing * unit * 0.24,
      headY - unit * 0.08,
      torsoCx + facing * unit * 0.22,
      headY - headR - unit * 0.38,
    );
    // Guide hand up near forehead
    drawArm(
      guideShX,
      shY,
      guideShX - facing * unit * 0.24,
      shoulderY + unit * 0.06,
      torsoCx - facing * unit * 0.16,
      headY - headR * 0.35,
    );
  } else if (d.hasBall) {
    // Gravity-Synced, Hand-Locked Dribbling Physics!
    // Smooth continuous NBA dribble cadence (~1.85 bounces/sec, ZERO phase jumps!)
    const dribblePhase = (timeSec * 1.85 + (hash % 7) * 0.13) % 1;
    const u = 2 * dribblePhase - 1; // -1..+1
    const rawBounce = Math.max(0, 1 - u * u); // True parabolic gravity curve!
    // Natural palm cushion dwell at apex before pushing cleanly to floor
    const bounce01 = Math.pow(rawBounce, 0.78);

    const dribShX = facing > 0 ? rShX : lShX;
    const guardShX = facing > 0 ? lShX : rShX;

    // Off-arm protecting the ball cleanly
    drawArm(
      guardShX,
      shY,
      guardShX - facing * unit * 0.26,
      shY + unit * 0.28,
      guardShX - facing * unit * 0.44,
      shY + unit * 0.40,
    );

    // Dribbling arm pumps smoothly in exact sync with bounce01!
    const dribElbowX = dribShX + facing * unit * 0.30;
    const dribElbowY = shY + unit * (0.24 + (1 - bounce01) * 0.12);
    const dribHandX = dribShX + facing * (unit * 0.46 + torsoW * 0.18);
    const dribHandY = hipY + unit * (0.18 - bounce01 * 0.26);

    drawArm(dribShX, shY, dribElbowX, dribElbowY, dribHandX, dribHandY);

    dribbleAnchor = {
      handX: dribHandX,
      handY: dribHandY,
      floorY: py + 1.4,
      bounce01,
      scale: floor.scale,
    };
  } else if (!isOffense) {
    // Active NBA Defensive Slide Stance: wide active hands contesting lanes
    const wave = Math.sin(timeSec * 4.2 + hash) * unit * 0.08;
    drawArm(lShX, shY, lShX - unit * 0.32, shY + unit * 0.16, lShX - unit * 0.56, shY + unit * 0.02 + wave);
    drawArm(rShX, shY, rShX + unit * 0.32, shY + unit * 0.16, rShX + unit * 0.56, shY + unit * 0.02 - wave);
  } else {
    // Off-ball smooth athletic running / ready arms
    const armSwing = strideSin * unit * 0.22;
    drawArm(lShX, shY, lShX - unit * 0.18 - armSwing * 0.4, shY + unit * 0.32, lShX - unit * 0.24 - armSwing, shY + unit * 0.56);
    drawArm(rShX, shY, rShX + unit * 0.18 + armSwing * 0.4, shY + unit * 0.32, rShX + unit * 0.24 + armSwing, shY + unit * 0.56);
  }

  // 8. Crisp Jersey Number on Torso
  const numColor = lightJersey ? '#0b0e13' : '#ffffff';
  ctx.fillStyle = numColor;
  ctx.font = `800 ${Math.max(7.5, Math.round(unit * 0.54))}px "Barlow Condensed", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(d.jersey), torsoCx, shoulderY + torsoH * 0.54);

  // 9. Broadcast Stil 1 Head: Real NBA ESPN Headshot (ZERO random skin tones!)
  ctx.save();
  // Clean dark circular portrait backdrop
  ctx.beginPath();
  ctx.arc(headX, headY, headR, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  if (headshotImg && headshotImg.naturalWidth > 0 && headshotImg.naturalHeight > 0) {
    // Clip to circle & draw upper-center face crop cleanly
    ctx.save();
    ctx.beginPath();
    ctx.arc(headX, headY, Math.max(2, headR - 0.8), 0, Math.PI * 2);
    ctx.clip();

    const iw = headshotImg.naturalWidth;
    const ih = headshotImg.naturalHeight;
    const sx = iw * 0.17;
    const sy = ih * 0.01;
    const sw = iw * 0.66;
    const sh = ih * 0.86;
    ctx.drawImage(headshotImg, sx, sy, sw, sh, headX - headR, headY - headR * 0.94, headR * 2, headR * 2.04);
    ctx.restore();
  } else {
    // Sleek dark silhouette/number portrait fallback for drafted rookies / offline
    const grad = ctx.createRadialGradient(headX - headR * 0.25, headY - headR * 0.25, headR * 0.1, headX, headY, headR);
    grad.addColorStop(0, '#334155');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `800 ${Math.max(6.5, Math.round(headR * 0.95))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(d.jersey), headX, headY + 0.5);
  }

  // Crisp Broadcast Head Rim Ring (orange glow if Hot Hand, white/trim otherwise)
  ctx.beginPath();
  ctx.arc(headX, headY, headR, 0, Math.PI * 2);
  ctx.strokeStyle = d.hotCold === 'hot' ? '#f97316' : lightJersey ? '#0f172a' : 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = d.hotCold === 'hot' ? 1.7 : 1.25;
  ctx.stroke();
  ctx.restore();

  // 10. Clean Broadcast Name Pill + Live Fatigue Mini-Bar if Energy < 65%
  const labelY = py + 7.8;
  const labelText = d.hotCold === 'hot' ? `🔥${d.shortName}` : d.shortName;
  ctx.font = `600 ${Math.max(7.2, Math.round(baseUnit * 0.56))}px "Inter", sans-serif`;
  const textW = ctx.measureText(labelText).width;
  const pillW = textW + 6;
  const pillH = 10.5;

  ctx.fillStyle = 'rgba(9, 12, 18, 0.82)';
  ctx.beginPath();
  ctx.roundRect(px - pillW / 2, labelY - pillH / 2, pillW, pillH, 3.5);
  ctx.fill();

  ctx.fillStyle = d.hotCold === 'hot' ? '#fdba74' : '#f1f5f9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, px, labelY + 0.5);

  if (d.energy < 65) {
    const barW = Math.max(18, pillW - 4);
    const barX = px - barW / 2;
    const barY = labelY + pillH / 2 + 1.5;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(barX, barY, barW, 2.4);
    ctx.fillStyle = d.energy < 45 ? '#ef4444' : '#facc15';
    ctx.fillRect(barX, barY, barW * Math.max(0.08, d.energy / 100), 2.4);
  }

  return dribbleAnchor;
}

export const CourtCanvas = forwardRef<CourtCanvasHandle, CourtCanvasProps>(function CourtCanvas(
  { homeTeam, awayTeam, showTrails, cameraMode, playerHeights, highlight, momentum = 0 },
  ref,
) {
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dynamicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<CourtFrame | null>(null);
  const shotTrailPtsRef = useRef<Array<{ x: number; y: number }>>([]);
  const headshotCacheRef = useRef<Map<string, HTMLImageElement | 'loading' | 'failed'>>(new Map());
  const showTrailsRef = useRef(showTrails);
  const cameraModeRef = useRef<CourtCameraMode>(cameraMode);
  const heightsRef = useRef<Record<string, number>>(playerHeights ?? {});
  const momentumRef = useRef(momentum);
  const startTimeRef = useRef(performance.now());

  showTrailsRef.current = showTrails;
  cameraModeRef.current = cameraMode;
  heightsRef.current = playerHeights ?? {};
  momentumRef.current = momentum;

  const getCachedHeadshot = (playerId: string): HTMLImageElement | null => {
    const cache = headshotCacheRef.current;
    const existing = cache.get(playerId);
    if (existing) {
      return typeof existing === 'object' ? existing : null;
    }
    const url = getPlayerHeadshotUrl(playerId);
    if (!url) {
      cache.set(playerId, 'failed');
      return null;
    }
    cache.set(playerId, 'loading');
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      cache.set(playerId, img);
      if (lastFrameRef.current) drawDynamic(lastFrameRef.current);
    };
    img.onerror = () => {
      cache.set(playerId, 'failed');
    };
    img.src = url;
    return null;
  };

  const drawDynamic = (frame: CourtFrame) => {
    const canvas = dynamicCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const mode = cameraModeRef.current;
    const proj = createProjection(w, h, mode);
    const { pxPerFt } = proj;
    const timeSec = (performance.now() - startTimeRef.current) / 1000;

    // 0. Live Animated Crowd & Glowing Digital LED Sideline Boards (2.5D TV Mode!)
    if (mode === 'tv25d') {
      drawCrowdAndLedBoards(ctx, proj, homeTeam, frame, timeSec, momentumRef.current);
    }

    // Away contrast jersey fill if two teams share similar primary color
    const colorClash = colorDistance(homeTeam.primaryColor, awayTeam.primaryColor) < 115;
    const awayFill = colorClash ? '#f8fafc' : awayTeam.primaryColor;
    const awayTrim = colorClash ? awayTeam.primaryColor : awayTeam.secondaryColor || '#facc15';
    const awayStroke = colorClash ? awayTeam.primaryColor : 'rgba(255,255,255,0.92)';

    // 1. 2-3 Zone Coverage Anchors
    if (frame.zoneAnchors && frame.zoneAnchors.length > 0) {
      const defColor = frame.offenseSide === 'home' ? awayTeam.primaryColor : homeTeam.primaryColor;
      const [zr, zg, zb] = hexToRgb(defColor);
      for (const za of frame.zoneAnchors) {
        const zp = proj.project(za.x, za.y);
        ctx.beginPath();
        ctx.ellipse(
          zp.x,
          zp.y,
          pxPerFt * 6.5 * zp.scale,
          pxPerFt * (mode === 'tv25d' ? 3.5 : 6.5) * zp.scale,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = `rgba(${zr}, ${zg}, ${zb}, 0.13)`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${zr}, ${zg}, ${zb}, 0.34)`;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 2. Playbook Movement Trails + Fading Past Pass Arrows
    if (showTrailsRef.current) {
      for (const d of frame.dots) {
        if (d.teamSide === frame.offenseSide) {
          drawPlaybookTrail(ctx, d.trail, proj);
        }
      }
      for (const fp of frame.fadingPasses) {
        const alpha = Math.max(0, 1 - fp.age / 1.15) * 0.72;
        if (alpha <= 0.04) continue;
        const p1 = proj.project(fp.fromX, fp.fromY);
        const p2 = proj.project(fp.toX, fp.toY);
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        drawArrowHead(ctx, p1.x, p1.y, p2.x, p2.y, Math.max(5.5, pxPerFt * 0.85), `rgba(255, 255, 255, ${alpha})`);
      }
    }

    // 3. Active Pass Line (- - - ➤)
    if (frame.passLine) {
      const p1 = proj.project(frame.passLine.fromX, frame.passLine.fromY);
      const p2 = proj.project(frame.passLine.toX, frame.passLine.toY);
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, p1.x, p1.y, p2.x, p2.y, Math.max(6, pxPerFt * 0.95), 'rgba(255, 255, 255, 0.92)');
    }

    // 4. Screen Chalkboard Marks (───┤)
    const allScreens =
      frame.screenVisuals.length > 0 ? frame.screenVisuals : frame.screenVisual ? [frame.screenVisual] : [];
    for (const sv of allScreens) {
      const sp = proj.project(sv.x, sv.y);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sv.angle);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      const barDist = pxPerFt * 2.0 * sp.scale;
      const barHalf = pxPerFt * 1.35 * sp.scale;
      ctx.beginPath();
      ctx.moveTo(barDist, -barHalf);
      ctx.lineTo(barDist, barHalf);
      ctx.moveTo(barDist * 0.4, 0);
      ctx.lineTo(barDist, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Draw 3D Hoops Behind Players (in 2.5D mode, baseline stanchions sit cleanly at y=25)
    if (mode === 'tv25d') {
      draw3dHoopAssembly(ctx, proj, 'left', frame.hoopEffect);
      draw3dHoopAssembly(ctx, proj, 'right', frame.hoopEffect);
    }

    // 6. Draw all 10 Players (Stylized Animated Athletes in 2.5D OR Crisp 3D Tokens in Classic 2D!)
    const sortedDots = mode === 'tv25d' ? [...frame.dots].sort((a, b) => a.y - b.y) : frame.dots;
    const dotR = Math.max(7.2, Math.min(11.8, pxPerFt * 1.56));

    // Detect if a shooter or blocker is mid-jump right now
    const ballInAir = frame.ball.inFlight && frame.ball.isShot;
    let activeDribble: DribbleAnchor | null = null;

    for (const d of sortedDots) {
      const fill = d.teamSide === 'home' ? homeTeam.primaryColor : awayFill;
      const trim = d.teamSide === 'home' ? homeTeam.secondaryColor || '#facc15' : awayTrim;

      if (mode === 'tv25d') {
        const isOff = d.teamSide === frame.offenseSide;
        const attackDir: 1 | -1 = isOff ? (d.teamSide === 'home' ? 1 : -1) : frame.ball.x >= d.x ? 1 : -1;
        const nearBallRelease =
          ballInAir &&
          frame.ball.trail.length > 0 &&
          frame.ball.trail.length < 14 &&
          Math.hypot(d.x - frame.ball.trail[0].x, d.y - frame.ball.trail[0].y) < 3.5;
        const nearBlock =
          Boolean(frame.blockBurst) &&
          Math.hypot(d.x - frame.blockBurst!.x, d.y - frame.blockBurst!.y) < 4.5;
        const hIn =
          heightsRef.current[d.playerId] ?? (d.pos === 'C' ? 84 : d.pos === 'PF' ? 81 : d.pos === 'SF' ? 79 : d.pos === 'SG' ? 77 : 75);
        const anchor = drawStylizedPlayer25D(
          ctx,
          d,
          proj,
          fill,
          trim,
          isOff,
          attackDir,
          hIn,
          timeSec,
          nearBallRelease || nearBlock,
          getCachedHeadshot(d.playerId),
        );
        if (anchor && d.playerId === frame.ball.holderId) {
          activeDribble = anchor;
        }
      } else {
        // Classic 2D Tactical Token Rendering
        const p = proj.project(d.x, d.y);
        const px = p.x;
        const py = p.y;

        if (d.hasBall) {
          const spot = ctx.createRadialGradient(px, py, dotR * 0.4, px, py, dotR * 2.5);
          spot.addColorStop(0, 'rgba(255, 245, 210, 0.34)');
          spot.addColorStop(1, 'rgba(255, 245, 210, 0)');
          ctx.fillStyle = spot;
          ctx.beginPath();
          ctx.arc(px, py, dotR * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.beginPath();
        ctx.ellipse(px, py + dotR * 0.78, dotR * 0.9, dotR * 0.36, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.fill();

        if (d.isDoubleTeamed) {
          ctx.beginPath();
          ctx.setLineDash([3, 3]);
          ctx.arc(px, py, dotR + 4.4, 0, Math.PI * 2);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 1.9;
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (d.hotCold === 'hot') {
          ctx.beginPath();
          ctx.arc(px, py, dotR + 3.2, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(249, 115, 22, 0.95)';
          ctx.lineWidth = 1.9;
          ctx.stroke();
        } else if (d.hasBall) {
          ctx.beginPath();
          ctx.arc(px, py, dotR + 2.6, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        const stroke = d.teamSide === 'home' ? 'rgba(255,255,255,0.92)' : awayStroke;
        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();

        const tokGloss = ctx.createRadialGradient(px - dotR * 0.32, py - dotR * 0.36, dotR * 0.08, px, py, dotR);
        tokGloss.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
        tokGloss.addColorStop(0.55, 'rgba(255, 255, 255, 0.03)');
        tokGloss.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
        ctx.fillStyle = tokGloss;
        ctx.fill();

        ctx.lineWidth = 1.5;
        ctx.strokeStyle = stroke;
        ctx.stroke();

        if (d.energy < 65) {
          const ratio = Math.max(0.08, Math.min(1, d.energy / 100));
          ctx.beginPath();
          ctx.arc(px, py, dotR + 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          ctx.strokeStyle = d.energy < 45 ? '#ef4444' : '#facc15';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        const numColor = isLightColor(fill) ? '#0b0e13' : '#ffffff';
        ctx.fillStyle = numColor;
        ctx.font = `800 ${Math.max(7.5, Math.round(dotR * 0.96))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(d.jersey), px, py + 0.5);

        const labelY = py + dotR + 6.2;
        const labelText = d.hotCold === 'hot' ? `🔥${d.shortName}` : d.shortName;
        ctx.font = `600 ${Math.max(7.2, Math.round(dotR * 0.78))}px "Inter", sans-serif`;
        const textW = ctx.measureText(labelText).width;
        const pillW = textW + 6;
        const pillH = 10.8;

        ctx.fillStyle = 'rgba(9, 12, 18, 0.78)';
        ctx.beginPath();
        ctx.roundRect(px - pillW / 2, labelY - pillH / 2, pillW, pillH, 3.5);
        ctx.fill();

        ctx.fillStyle = d.hotCold === 'hot' ? '#fdba74' : '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, px, labelY + 0.5);
      }
    }

    // 7. Compute 3D Shaded Broadcast Basketball Position FIRST so shot trail tracks it 1:1!
    const floorBall = proj.project(frame.ball.x, frame.ball.y, 0);
    let zFt = Math.max(0, frame.ball.z);
    if (mode === 'tv25d') {
      if (frame.ball.isShot) {
        // Elevate shot ball to authentic NBA arc height up to the 10ft rim
        zFt = 5.5 + Math.min(18, frame.ball.z) * 0.72;
      } else if (activeDribble && !frame.ball.inFlight) {
        zFt = activeDribble.bounce01 * 3.4;
      } else {
        zFt = 4.2 + frame.ball.z * 0.45;
      }
    }

    const ballR =
      Math.max(4.4, dotR * 0.5) *
      floorBall.scale *
      (mode === 'tv25d' ? 1 + Math.min(16, zFt) * 0.015 : 1 + Math.min(18, zFt) * 0.028);

    const isHandDribbling = mode === 'tv25d' && !frame.ball.inFlight && activeDribble !== null;
    const airBall = proj.project(frame.ball.x, frame.ball.y, mode === 'tv25d' ? zFt : 0);

    let drawX: number;
    let drawY: number;
    let shadowY: number;

    if (isHandDribbling && activeDribble) {
      // Hand-locked, gravity-synced dribble: ball physically leaves palm, bounces on floor, returns cleanly!
      drawX = activeDribble.handX;
      const floorContactY = activeDribble.floorY - ballR * 0.86;
      const palmContactY = activeDribble.handY + ballR * 0.68;
      drawY = floorContactY + (palmContactY - floorContactY) * activeDribble.bounce01;
      shadowY = activeDribble.floorY;
    } else {
      drawX = airBall.x;
      drawY = mode === 'tv25d' ? airBall.y : floorBall.y - zFt * 0.58;
      shadowY = floorBall.y + (mode === 'tv25d' ? 1.5 : zFt * 0.44 + 2.8);
    }

    // True 1:1 Tapered Shot Trail (glued directly to actual rendered basketball coordinates!)
    if (frame.ball.isShot && frame.ball.inFlight) {
      const pts = shotTrailPtsRef.current;
      const last = pts[pts.length - 1];
      // Reset if a brand new shot started or jumped across court
      if (frame.ball.trail.length <= 1 || (last && Math.hypot(drawX - last.x, drawY - last.y) > 90)) {
        pts.length = 0;
      }
      if (!last || Math.hypot(drawX - last.x, drawY - last.y) >= 1.5) {
        pts.push({ x: drawX, y: drawY });
        if (pts.length > 26) pts.shift();
      }
      if (pts.length > 1) {
        ctx.lineCap = 'round';
        for (let i = 1; i < pts.length; i++) {
          const frac = i / (pts.length - 1);
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.strokeStyle = `rgba(255, 160, 48, ${(frac * frac * 0.82).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.9, frac * 3.1 * floorBall.scale);
          ctx.stroke();
        }
      }
    } else if (shotTrailPtsRef.current.length > 0) {
      shotTrailPtsRef.current.length = 0;
    }

    // 8. Dynamic Ground Shadow & 3D Spherical Basketball (with subtle floor-bounce squash!)
    const shadowScale = isHandDribbling && activeDribble
      ? 0.62 + (1 - activeDribble.bounce01) * 0.42
      : Math.max(0.45, 1 - zFt * 0.026);
    ctx.beginPath();
    ctx.ellipse(
      drawX,
      shadowY,
      ballR * 0.88 * shadowScale,
      ballR * 0.36 * shadowScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = `rgba(0, 0, 0, ${isHandDribbling && activeDribble ? (0.20 + (1 - activeDribble.bounce01) * 0.24).toFixed(3) : Math.max(0.14, 0.38 - zFt * 0.012)})`;
    ctx.fill();

    // Subtle realistic bounce squash right as ball strikes the hardwood
    const impactSquash = isHandDribbling && activeDribble && activeDribble.bounce01 < 0.1 ? (0.1 - activeDribble.bounce01) * 1.4 : 0;
    const rx = ballR * (1 + impactSquash * 0.55);
    const ry = ballR * (1 - impactSquash * 0.45);

    // 3D Spherical Basketball
    const ballGrad = ctx.createRadialGradient(drawX - rx * 0.32, drawY - ry * 0.32, ballR * 0.1, drawX, drawY, Math.max(rx, ry));
    ballGrad.addColorStop(0, '#ff9f43');
    ballGrad.addColorStop(0.55, '#f97316');
    ballGrad.addColorStop(1, '#9a3412');

    ctx.beginPath();
    ctx.ellipse(drawX, drawY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = ballGrad;
    ctx.fill();
    ctx.lineWidth = 1.05;
    ctx.strokeStyle = '#1b120c';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(drawX - rx, drawY);
    ctx.lineTo(drawX + rx, drawY);
    ctx.moveTo(drawX, drawY - ry);
    ctx.lineTo(drawX, drawY + ry);
    ctx.strokeStyle = 'rgba(20, 12, 6, 0.72)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 9. Swish / Rim Bounce Burst & Mid-Air Block Shockwave (aligned to raised 3D rim in 2.5D!)
    if (frame.hoopEffect) {
      const hoop = frame.hoopEffect.side === 'home' ? RIGHT_HOOP : LEFT_HOOP;
      const hp = proj.project(hoop.x, hoop.y, mode === 'tv25d' ? 9.6 : 0);
      const p = frame.hoopEffect.progress;
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, pxPerFt * (1.2 + p * 3.8) * hp.scale, 0, Math.PI * 2);
      ctx.strokeStyle =
        frame.hoopEffect.kind === 'swish'
          ? `rgba(250, 204, 21, ${(1 - p) * 0.95})`
          : `rgba(239, 68, 68, ${(1 - p) * 0.75})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Golden spark burst on swish!
      if (frame.hoopEffect.kind === 'swish') {
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4 + p * 0.6;
          const r1 = pxPerFt * (1.0 + p * 2.2) * hp.scale;
          const r2 = pxPerFt * (1.6 + p * 3.2) * hp.scale;
          ctx.beginPath();
          ctx.moveTo(hp.x + Math.cos(ang) * r1, hp.y + Math.sin(ang) * r1);
          ctx.lineTo(hp.x + Math.cos(ang) * r2, hp.y + Math.sin(ang) * r2);
          ctx.strokeStyle = `rgba(253, 224, 71, ${(1 - p) * 0.9})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    if (frame.blockBurst) {
      const { x, y, progress } = frame.blockBurst;
      const bp = proj.project(x, y, mode === 'tv25d' ? 7.5 : 0);
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, pxPerFt * (1.1 + progress * 2.8) * bp.scale, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(239, 68, 68, ${(1 - progress) * 0.95})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      const ray = pxPerFt * (0.9 + progress * 1.6) * bp.scale;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - progress) * 0.92})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(bp.x - ray, bp.y - ray);
      ctx.lineTo(bp.x + ray, bp.y + ray);
      ctx.moveTo(bp.x + ray, bp.y - ray);
      ctx.lineTo(bp.x - ray, bp.y + ray);
      ctx.stroke();
    }

    // 10. Top-Left Play/Defense Pill & Center Callout Pill (positioned cleanly below LED in 2.5D)
    const hudY = mode === 'tv25d' ? proj.botY - 22 : proj.offsetY + 5;
    const hudX = mode === 'tv25d' ? Math.max(8, proj.offsetX + 8) : proj.offsetX + 5;
    const tagText = `${frame.playLabel} • ${DEFENSE_LABELS[frame.defenseScheme]} • ${frame.phaseLabel}`;
    ctx.font = '700 10px "Inter", sans-serif';
    const tagW = ctx.measureText(tagText).width + 12;
    ctx.fillStyle = 'rgba(9, 12, 18, 0.84)';
    ctx.beginPath();
    ctx.roundRect(hudX, hudY, tagW, 18, 4.5);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagText, hudX + 6, hudY + 9);

    if (frame.calloutText && mode === 'top2d') {
      ctx.font = '800 12.5px "Barlow Condensed", sans-serif';
      const cwPill = ctx.measureText(frame.calloutText).width + 18;
      ctx.fillStyle = 'rgba(11, 14, 19, 0.92)';
      ctx.beginPath();
      ctx.roundRect(w / 2 - cwPill / 2, proj.offsetY + 5, cwPill, 20, 5);
      ctx.fill();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frame.calloutText, w / 2, proj.offsetY + 15.5);
    }
  };

  useImperativeHandle(ref, () => ({
    renderFrame(frame: CourtFrame) {
      lastFrameRef.current = frame;
      drawDynamic(frame);
    },
  }));

  useEffect(() => {
    let cancelled = false;
    let loadedLogo: HTMLImageElement | null = null;

    const redraw = () => {
      shotTrailPtsRef.current.length = 0;
      if (staticCanvasRef.current) drawStaticCourt(staticCanvasRef.current, homeTeam, cameraMode, loadedLogo);
      if (lastFrameRef.current) drawDynamic(lastFrameRef.current);
    };

    redraw();

    const urls = getTeamLogoUrls(homeTeam.abbrev);
    const tryLoad = (idx: number) => {
      if (cancelled || idx >= urls.length) return;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        loadedLogo = img;
        redraw();
      };
      img.onerror = () => tryLoad(idx + 1);
      img.src = urls[idx];
    };
    tryLoad(0);

    const ro = new ResizeObserver(redraw);
    if (staticCanvasRef.current) ro.observe(staticCanvasRef.current);
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [homeTeam, awayTeam, cameraMode]);

  const [shaking, setShaking] = useState(false);

  useEffect(() => {
    if (!highlight?.heavyImpact) return;
    setShaking(true);
    const t = window.setTimeout(() => setShaking(false), 260);
    return () => window.clearTimeout(t);
  }, [highlight?.id, highlight?.heavyImpact]);

  return (
    <div
      className={`fm-court-stage ${shaking ? 'impact-shake' : ''}`}
      aria-label="Canlı NBA Yayın Sahası"
    >
      <canvas ref={staticCanvasRef} className="court-canvas" />
      <canvas ref={dynamicCanvasRef} className="court-canvas" />

      {/* TNT / ESPN Broadcast Highlight Lower-Third Pop-Up! */}
      {highlight && (
        <div
          key={highlight.id}
          className="broadcast-hl-card"
          style={{ borderLeftColor: highlight.teamColor }}
          aria-live="polite"
        >
          <PlayerAvatar
            playerId={highlight.playerId}
            name={highlight.playerName}
            jersey={highlight.jersey}
            ovr={highlight.ovr}
            teamColor={highlight.teamColor}
            size="md"
          />
          <div className="broadcast-hl-body">
            <span className="broadcast-hl-tag" style={{ color: highlight.accentColor }}>
              {highlight.tag}
            </span>
            <strong className="broadcast-hl-name">{highlight.playerName}</strong>
            <span className="broadcast-hl-stat">
              {highlight.teamAbbrev} • {highlight.statLine}
            </span>
          </div>
        </div>
      )}
    </div>
  );
});
