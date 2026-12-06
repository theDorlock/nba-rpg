import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  COURT_H,
  COURT_W,
  LEFT_HOOP,
  RIGHT_HOOP,
  type CourtFrame,
  type DefenseScheme,
  type Team,
  type TrailSample,
} from '@nba-rpg/sim-core';
import { getTeamLogoUrls } from './TeamCrest';

export interface CourtCanvasHandle {
  renderFrame: (frame: CourtFrame) => void;
}

interface CourtCanvasProps {
  homeTeam: Team;
  awayTeam: Team;
  showTrails: boolean;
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

/** True 1:1 isotropic fit of the full 94x50ft NBA court inside any landscape/portrait container */
function getFullCourtMetrics(viewW: number, viewH: number) {
  const padFtX = 2.6;
  const padFtY = 3.2;
  const pxPerFt = Math.min(viewW / (COURT_W + padFtX * 2), viewH / (COURT_H + padFtY * 2));
  const courtPxW = COURT_W * pxPerFt;
  const courtPxH = COURT_H * pxPerFt;
  const offsetX = (viewW - courtPxW) / 2;
  const offsetY = (viewH - courtPxH) / 2;
  return { pxPerFt, courtPxW, courtPxH, offsetX, offsetY };
}

function drawStaticFullCourt(canvas: HTMLCanvasElement, homeTeam: Team, centerLogoImg?: HTMLImageElement | null) {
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
  const { pxPerFt, courtPxW, courtPxH, offsetX, offsetY } = getFullCourtMetrics(w, h);
  const sx = (ftX: number) => offsetX + ftX * pxPerFt;
  const sy = (ftY: number) => offsetY + ftY * pxPerFt;
  const sLen = (ft: number) => ft * pxPerFt;

  // Dark stadium floor surround + subtle overhead vignette
  const stadiumGrad = ctx.createRadialGradient(w / 2, h / 2, courtPxH * 0.2, w / 2, h / 2, Math.max(w, h) * 0.72);
  stadiumGrad.addColorStop(0, '#182132');
  stadiumGrad.addColorStop(1, '#090c12');
  ctx.fillStyle = stadiumGrad;
  ctx.fillRect(0, 0, w, h);

  const [hr, hg, hb] = hexToRgb(homeTeam.primaryColor);
  const [sr, sg, sb] = hexToRgb(homeTeam.secondaryColor || '#facc15');

  // Home-team colored NBA court apron border (authentic arena perimeter!)
  const apronPadX = Math.max(8, pxPerFt * 2.1);
  const apronPadY = Math.max(7, pxPerFt * 1.9);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.86)`;
  ctx.beginPath();
  ctx.roundRect(offsetX - apronPadX, offsetY - apronPadY, courtPxW + apronPadX * 2, courtPxH + apronPadY * 2, 5);
  ctx.fill();
  ctx.restore();

  // Subtle darker apron bevel & bench markers along bottom sideline
  ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, 0.35)`;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(offsetX - apronPadX + 1, offsetY - apronPadY + 1, courtPxW + apronPadX * 2 - 2, courtPxH + apronPadY * 2 - 2);

  // Staggered Maple Hardwood Parquet Floor Planks (authentic NBA wood tones!)
  const plankRows = 22;
  const plankH = courtPxH / plankRows;
  const mapleTones = ['#d9aa71', '#cf9c61', '#deb37c', '#c89457', '#d4a369'];
  for (let row = 0; row < plankRows; row++) {
    const y0 = offsetY + row * plankH;
    const cols = 7;
    const colW = courtPxW / cols;
    const stagger = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const bx0 = Math.max(offsetX, offsetX + col * colW + stagger);
      const bx1 = Math.min(offsetX + courtPxW, offsetX + (col + 1) * colW + stagger);
      if (bx1 <= bx0) continue;
      const toneIdx = (row * 3 + col * 5 + 21) % mapleTones.length;
      ctx.fillStyle = mapleTones[toneIdx];
      ctx.fillRect(bx0, y0, bx1 - bx0 + 0.5, plankH + 0.5);
    }
    // Hairline horizontal plank seam
    ctx.fillStyle = 'rgba(78, 45, 16, 0.14)';
    ctx.fillRect(offsetX, y0, courtPxW, 0.6);
  }

  // Polished broadcast arena overhead spotlight pools & subtle specular glare
  const centerSpot = ctx.createRadialGradient(w / 2, h / 2, courtPxH * 0.06, w / 2, h / 2, courtPxW * 0.62);
  centerSpot.addColorStop(0, 'rgba(255, 250, 236, 0.16)');
  centerSpot.addColorStop(0.55, 'rgba(255, 245, 224, 0.04)');
  centerSpot.addColorStop(1, 'rgba(15, 9, 4, 0.22)');
  ctx.fillStyle = centerSpot;
  ctx.fillRect(offsetX, offsetY, courtPxW, courtPxH);

  // Subtle diagonal gloss sheen across hardwood
  const diagSheen = ctx.createLinearGradient(offsetX, offsetY, offsetX + courtPxW, offsetY + courtPxH);
  diagSheen.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
  diagSheen.addColorStop(0.38, 'rgba(255, 255, 255, 0)');
  diagSheen.addColorStop(0.65, 'rgba(255, 255, 255, 0.05)');
  diagSheen.addColorStop(1, 'rgba(0, 0, 0, 0.08)');
  ctx.fillStyle = diagSheen;
  ctx.fillRect(offsetX, offsetY, courtPxW, courtPxH);

  // Home team painted keys with rich broadcast finish
  ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.62)`;
  ctx.fillRect(sx(0), sy(17), sLen(19), sLen(16));
  ctx.fillRect(sx(COURT_W - 19), sy(17), sLen(19), sLen(16));

  // Secondary accent inner lane border stripes
  ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, 0.24)`;
  ctx.fillRect(sx(0), sy(17), sLen(19), Math.max(1.8, sLen(0.65)));
  ctx.fillRect(sx(0), sy(33) - Math.max(1.8, sLen(0.65)), sLen(19), Math.max(1.8, sLen(0.65)));
  ctx.fillRect(sx(COURT_W - 19), sy(17), sLen(19), Math.max(1.8, sLen(0.65)));
  ctx.fillRect(sx(COURT_W - 19), sy(33) - Math.max(1.8, sLen(0.65)), sLen(19), Math.max(1.8, sLen(0.65)));

  // Center-Court Official NBA Logo (painted cleanly onto hardwood) or Monogram fallback
  if (centerLogoImg && centerLogoImg.complete && centerLogoImg.naturalWidth > 0) {
    ctx.save();
    ctx.globalAlpha = 0.82;
    const logoSize = sLen(14.5);
    ctx.drawImage(centerLogoImg, sx(47) - logoSize / 2, sy(25) - logoSize / 2, logoSize, logoSize);
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.arc(sx(47), sy(25), sLen(6.6), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, 0.24)`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx(47), sy(25), sLen(5.9), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.56)`;
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.font = `800 ${Math.max(12, Math.round(sLen(6.6)))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(homeTeam.abbrev, sx(47), sy(25) + 0.5);
  }

  // Flush 1:1 NBA court markings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = Math.max(1.25, pxPerFt * 0.22);

  ctx.strokeRect(offsetX, offsetY, courtPxW, courtPxH);
  ctx.beginPath();
  ctx.moveTo(sx(47), offsetY);
  ctx.lineTo(sx(47), offsetY + courtPxH);
  ctx.stroke();

  // Center circles (outer 6ft + inner 2ft tip circle)
  ctx.beginPath();
  ctx.arc(sx(47), sy(25), sLen(6), 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx(47), sy(25), sLen(2), 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';

  // Painted keys + authentic NBA lane hash blocks
  ctx.strokeRect(sx(0), sy(17), sLen(19), sLen(16));
  ctx.strokeRect(sx(COURT_W - 19), sy(17), sLen(19), sLen(16));
  const laneTicks = [7, 8, 11, 14];
  for (const ft of laneTicks) {
    const tickLen = sLen(0.9);
    ctx.beginPath();
    // Left key top & bottom
    ctx.moveTo(sx(ft), sy(17));
    ctx.lineTo(sx(ft), sy(17) - tickLen);
    ctx.moveTo(sx(ft), sy(33));
    ctx.lineTo(sx(ft), sy(33) + tickLen);
    // Right key top & bottom
    ctx.moveTo(sx(COURT_W - ft), sy(17));
    ctx.lineTo(sx(COURT_W - ft), sy(17) - tickLen);
    ctx.moveTo(sx(COURT_W - ft), sy(33));
    ctx.lineTo(sx(COURT_W - ft), sy(33) + tickLen);
    ctx.stroke();
  }

  // Free throw solid outer & dashed inner semicircles
  ctx.beginPath();
  ctx.arc(sx(19), sy(25), sLen(6), -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx(COURT_W - 19), sy(25), sLen(6), Math.PI / 2, (Math.PI * 3) / 2);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([Math.max(3, sLen(0.8)), Math.max(2.5, sLen(0.7))]);
  ctx.beginPath();
  ctx.arc(sx(19), sy(25), sLen(6), Math.PI / 2, (Math.PI * 3) / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx(COURT_W - 19), sy(25), sLen(6), -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.restore();

  // Restricted area arcs
  ctx.beginPath();
  ctx.arc(sx(LEFT_HOOP.x), sy(LEFT_HOOP.y), sLen(4), -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx(RIGHT_HOOP.x), sy(RIGHT_HOOP.y), sLen(4), Math.PI / 2, (Math.PI * 3) / 2);
  ctx.stroke();

  // Coaching box hash marks along sidelines
  ctx.beginPath();
  ctx.moveTo(sx(28), offsetY);
  ctx.lineTo(sx(28), offsetY + sLen(1.8));
  ctx.moveTo(sx(COURT_W - 28), offsetY);
  ctx.lineTo(sx(COURT_W - 28), offsetY + sLen(1.8));
  ctx.moveTo(sx(28), offsetY + courtPxH);
  ctx.lineTo(sx(28), offsetY + courtPxH - sLen(1.8));
  ctx.moveTo(sx(COURT_W - 28), offsetY + courtPxH);
  ctx.lineTo(sx(COURT_W - 28), offsetY + courtPxH - sLen(1.8));
  ctx.stroke();

  // Exact tangent NBA 3-point lines
  const drawThreePoint = (isLeft: boolean) => {
    const hoopX = isLeft ? LEFT_HOOP.x : RIGHT_HOOP.x;
    const cornerEndX = isLeft ? LEFT_HOOP.x + THREE_PT_DX_FT : RIGHT_HOOP.x - THREE_PT_DX_FT;
    const startX = isLeft ? 0 : COURT_W;
    ctx.beginPath();
    ctx.moveTo(sx(startX), sy(CORNER_Y_FT));
    ctx.lineTo(sx(cornerEndX), sy(CORNER_Y_FT));
    ctx.moveTo(sx(startX), sy(COURT_H - CORNER_Y_FT));
    ctx.lineTo(sx(cornerEndX), sy(COURT_H - CORNER_Y_FT));
    ctx.stroke();

    ctx.beginPath();
    if (isLeft) ctx.arc(sx(hoopX), sy(25), sLen(THREE_PT_RADIUS_FT), -THREE_PT_ANGLE, THREE_PT_ANGLE);
    else ctx.arc(sx(hoopX), sy(25), sLen(THREE_PT_RADIUS_FT), Math.PI - THREE_PT_ANGLE, Math.PI + THREE_PT_ANGLE);
    ctx.stroke();
  };
  drawThreePoint(true);
  drawThreePoint(false);

  // Backboards, Support Stanchions & Orange Rims with White Net Highlight
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.96)';
  ctx.lineWidth = Math.max(2.2, pxPerFt * 0.36);
  ctx.beginPath();
  ctx.moveTo(sx(4), sy(22));
  ctx.lineTo(sx(4), sy(28));
  ctx.moveTo(sx(COURT_W - 4), sy(22));
  ctx.lineTo(sx(COURT_W - 4), sy(28));
  ctx.stroke();

  // Rim net subtle fill + bright orange rim
  for (const hp of [LEFT_HOOP, RIGHT_HOOP]) {
    ctx.beginPath();
    ctx.arc(sx(hp.x), sy(hp.y), sLen(1.15), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = Math.max(1.9, pxPerFt * 0.3);
    ctx.stroke();
  }
}

/** Draws a fading basketball playbook wavy dribble line (〰〰) or smooth solid cut line (───➤) */
function drawPlaybookTrail(
  ctx: CanvasRenderingContext2D,
  trail: TrailSample[],
  sx: (x: number) => number,
  sy: (y: number) => number,
  pxPerFt: number,
) {
  if (trail.length < 2) return;
  const maxAge = 1.45;

  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const alpha = Math.max(0, 1 - b.age / maxAge) * 0.72;
    if (alpha <= 0.03) continue;

    const x1 = sx(a.x);
    const y1 = sy(a.y);
    const x2 = sx(b.x);
    const y2 = sy(b.y);

    ctx.strokeStyle =
      b.kind === 'dribble' ? `rgba(255, 232, 138, ${alpha})` : `rgba(255, 255, 255, ${alpha * 0.85})`;
    ctx.lineWidth = b.kind === 'dribble' ? Math.max(1.4, pxPerFt * 0.24) : Math.max(1.2, pxPerFt * 0.2);
    ctx.lineCap = 'round';

    if (b.kind === 'dribble') {
      // Iconic basketball playbook wavy/zigzag dribble stroke (〰〰)
      const dx = x2 - x1;
      const dy = y2 - y1;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.5) continue;
      const nx = -dy / segLen;
      const ny = dx / segLen;
      const amp = Math.max(2.0, pxPerFt * 0.42);
      const sign = i % 2 === 0 ? 1 : -1;
      const mx = (x1 + x2) / 2 + nx * amp * sign;
      const my = (y1 + y2) / 2 + ny * amp * sign;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
    } else {
      // Smooth solid off-ball cut trail (───)
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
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
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle - Math.PI / 6), toY - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(toX - size * Math.cos(angle + Math.PI / 6), toY - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

export const CourtCanvas = forwardRef<CourtCanvasHandle, CourtCanvasProps>(function CourtCanvas(
  { homeTeam, awayTeam, showTrails },
  ref,
) {
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dynamicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<CourtFrame | null>(null);
  const showTrailsRef = useRef(showTrails);

  useEffect(() => {
    showTrailsRef.current = showTrails;
    if (lastFrameRef.current) drawDynamic(lastFrameRef.current);
  }, [showTrails]);

  const awayDotFill =
    colorDistance(homeTeam.primaryColor, awayTeam.primaryColor) < 115 ? '#f8fafc' : awayTeam.primaryColor;
  const awayDotStroke = awayDotFill === '#f8fafc' ? awayTeam.primaryColor : '#ffffff';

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

    const { pxPerFt, offsetX, offsetY } = getFullCourtMetrics(w, h);
    const sx = (ftX: number) => offsetX + ftX * pxPerFt;
    const sy = (ftY: number) => offsetY + ftY * pxPerFt;

    // 1. Subtle 2-3 Zone Defense Floor Shields
    if (frame.zoneAnchors) {
      const defTeam = frame.offenseSide === 'home' ? awayTeam : homeTeam;
      const [dr, dg, db] = hexToRgb(defTeam.primaryColor);
      for (const a of frame.zoneAnchors) {
        ctx.beginPath();
        ctx.arc(sx(a.x), sy(a.y), pxPerFt * 5.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${dr}, ${dg}, ${db}, 0.14)`;
        ctx.fill();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = `rgba(${dr}, ${dg}, ${db}, 0.35)`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 2. Living Playbook Telestrator Trails (〰 Dribble, ─── Cut, - - ➤ Fading Pass Arrows!)
    if (showTrailsRef.current) {
      for (const d of frame.dots) {
        if (d.trail.length > 1) {
          drawPlaybookTrail(ctx, d.trail, sx, sy, pxPerFt);
        }
      }

      for (const fp of frame.fadingPasses) {
        const alpha = Math.max(0, 1 - fp.age / 1.15) * 0.78;
        if (alpha <= 0.04) continue;
        const x1 = sx(fp.fromX);
        const y1 = sy(fp.fromY);
        const x2 = sx(fp.toX);
        const y2 = sy(fp.toY);
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        drawArrowHead(ctx, x1, y1, x2, y2, Math.max(5.5, pxPerFt * 0.9), `rgba(255, 255, 255, ${alpha})`);
      }
    }

    // 3. Active Pass Line (- - - ➤)
    if (frame.passLine) {
      const x1 = sx(frame.passLine.fromX);
      const y1 = sy(frame.passLine.fromY);
      const x2 = sx(frame.passLine.toX);
      const y2 = sy(frame.passLine.toY);
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, x1, y1, x2, y2, Math.max(6, pxPerFt * 1.0), 'rgba(255, 255, 255, 0.9)');
    }

    // 4. Shot Arc Trail
    if (frame.ball.trail.length > 1 && frame.ball.isShot) {
      ctx.beginPath();
      for (let i = 0; i < frame.ball.trail.length; i++) {
        const pt = frame.ball.trail[i];
        if (i === 0) ctx.moveTo(sx(pt.x), sy(pt.y));
        else ctx.lineTo(sx(pt.x), sy(pt.y));
      }
      ctx.strokeStyle = 'rgba(255, 130, 20, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 5. Screen "T"-Bar Chalkboard Marks (───┤) — supports double/triple simultaneous screens!
    const allScreens = frame.screenVisuals.length > 0 ? frame.screenVisuals : frame.screenVisual ? [frame.screenVisual] : [];
    for (const sv of allScreens) {
      ctx.save();
      ctx.translate(sx(sv.x), sy(sv.y));
      ctx.rotate(sv.angle);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      const barDist = pxPerFt * 2.1;
      const barHalf = pxPerFt * 1.45;
      ctx.beginPath();
      ctx.moveTo(barDist, -barHalf);
      ctx.lineTo(barDist, barHalf);
      ctx.moveTo(barDist * 0.4, 0);
      ctx.lineTo(barDist, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Swish / Rim Bounce & Mid-Air Block Burst
    if (frame.hoopEffect) {
      const hoop = frame.hoopEffect.side === 'home' ? RIGHT_HOOP : LEFT_HOOP;
      const p = frame.hoopEffect.progress;
      ctx.beginPath();
      ctx.arc(sx(hoop.x), sy(hoop.y), pxPerFt * (1.2 + p * 3.5), 0, Math.PI * 2);
      ctx.strokeStyle =
        frame.hoopEffect.kind === 'swish'
          ? `rgba(250, 204, 21, ${(1 - p) * 0.95})`
          : `rgba(239, 68, 68, ${(1 - p) * 0.75})`;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    if (frame.blockBurst) {
      const { x, y, progress } = frame.blockBurst;
      const bx = sx(x);
      const by = sy(y);
      ctx.beginPath();
      ctx.arc(bx, by, pxPerFt * (1.1 + progress * 2.8), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(239, 68, 68, ${(1 - progress) * 0.95})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      const ray = pxPerFt * (0.9 + progress * 1.5);
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - progress) * 0.9})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(bx - ray, by - ray);
      ctx.lineTo(bx + ray, by + ray);
      ctx.moveTo(bx + ray, by - ray);
      ctx.lineTo(bx - ray, by + ray);
      ctx.stroke();
    }

    // 7. Draw all 10 Player Dots (crisp broadcast 3D tokens with ball spotlight & fatigue arc!)
    const dotR = Math.max(7.2, Math.min(11.8, pxPerFt * 1.56));
    for (const d of frame.dots) {
      const px = sx(d.x);
      const py = sy(d.y);

      // Subtle arena floor spotlight halo under active ball-handler
      if (d.hasBall) {
        const spot = ctx.createRadialGradient(px, py, dotR * 0.4, px, py, dotR * 2.5);
        spot.addColorStop(0, 'rgba(255, 245, 210, 0.34)');
        spot.addColorStop(1, 'rgba(255, 245, 210, 0)');
        ctx.fillStyle = spot;
        ctx.beginPath();
        ctx.arc(px, py, dotR * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Grounded drop shadow
      ctx.beginPath();
      ctx.ellipse(px, py + dotR * 0.78, dotR * 0.9, dotR * 0.36, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.fill();

      // Double-Team Trap Indicator (red dashed alert ring)
      if (d.isDoubleTeamed) {
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.arc(px, py, dotR + 4.4, 0, Math.PI * 2);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (d.hotCold === 'hot') {
        // Hot Hand orange flame ring 🔥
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

      const fill = d.teamSide === 'home' ? homeTeam.primaryColor : awayDotFill;
      const stroke = d.teamSide === 'home' ? 'rgba(255,255,255,0.92)' : awayDotStroke;

      ctx.beginPath();
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();

      // Subtle 3D token gloss highlight
      const tokGloss = ctx.createRadialGradient(
        px - dotR * 0.32,
        py - dotR * 0.36,
        dotR * 0.08,
        px,
        py,
        dotR,
      );
      tokGloss.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
      tokGloss.addColorStop(0.55, 'rgba(255, 255, 255, 0.03)');
      tokGloss.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
      ctx.fillStyle = tokGloss;
      ctx.fill();

      ctx.lineWidth = 1.5;
      ctx.strokeStyle = stroke;
      ctx.stroke();

      // Live Fatigue Arc Warning when energy < 65% (spot tired players right on the court!)
      if (d.energy < 65) {
        const ratio = Math.max(0.08, Math.min(1, d.energy / 100));
        ctx.beginPath();
        ctx.arc(px, py, dotR + 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.strokeStyle = d.energy < 45 ? '#ef4444' : '#facc15';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Jersey number
      const numColor = isLightColor(fill) ? '#0b0e13' : '#ffffff';
      ctx.fillStyle = numColor;
      ctx.font = `800 ${Math.max(7.5, Math.round(dotR * 0.96))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(d.jersey), px, py + 0.5);

      // Clean surname pill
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

    // 8. 3D Shaded Broadcast Basketball with dynamic flight shadow & seams
    const bx = sx(frame.ball.x);
    const by = sy(frame.ball.y);
    const zLift = Math.max(0, frame.ball.z);
    const ballR = Math.max(4.5, dotR * 0.53) * (1 + Math.min(18, zLift) * 0.028);

    ctx.beginPath();
    const shadowScale = Math.max(0.55, 1 - zLift * 0.025);
    ctx.ellipse(bx, by + zLift * 0.44 + 2.8, ballR * 0.86 * shadowScale, ballR * 0.36 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.16, 0.38 - zLift * 0.012)})`;
    ctx.fill();

    const drawY = by - zLift * 0.58;
    const ballGrad = ctx.createRadialGradient(bx - ballR * 0.32, drawY - ballR * 0.32, ballR * 0.1, bx, drawY, ballR);
    ballGrad.addColorStop(0, '#ff9a3c');
    ballGrad.addColorStop(0.55, '#f97316');
    ballGrad.addColorStop(1, '#9a3412');

    ctx.beginPath();
    ctx.arc(bx, drawY, ballR, 0, Math.PI * 2);
    ctx.fillStyle = ballGrad;
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = '#1b120c';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bx - ballR, drawY);
    ctx.lineTo(bx + ballR, drawY);
    ctx.moveTo(bx, drawY - ballR);
    ctx.lineTo(bx, drawY + ballR);
    ctx.strokeStyle = 'rgba(20, 12, 6, 0.72)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 9. Broadcast Top-Left Set + Defense + Live Phase Pill
    const tagText = `${frame.playLabel} • ${DEFENSE_LABELS[frame.defenseScheme]} • ${frame.phaseLabel}`;
    ctx.font = '700 10px "Inter", sans-serif';
    const tagW = ctx.measureText(tagText).width + 12;
    ctx.fillStyle = 'rgba(11, 14, 19, 0.84)';
    ctx.beginPath();
    ctx.roundRect(offsetX + 5, offsetY + 5, tagW, 18, 4.5);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagText, offsetX + 11, offsetY + 14);

    // 10. Event Callout Pill
    if (frame.calloutText) {
      ctx.font = '800 12.5px "Barlow Condensed", sans-serif';
      const cwPill = ctx.measureText(frame.calloutText).width + 18;
      ctx.fillStyle = 'rgba(11, 14, 19, 0.92)';
      ctx.beginPath();
      ctx.roundRect(w / 2 - cwPill / 2, offsetY + 5, cwPill, 20, 5);
      ctx.fill();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frame.calloutText, w / 2, offsetY + 15.5);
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
      if (staticCanvasRef.current) drawStaticFullCourt(staticCanvasRef.current, homeTeam, loadedLogo);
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
  }, [homeTeam, awayTeam]);

  return (
    <div className="fm-court-stage" aria-label="2D Canlı NBA Taktik Sahası">
      <canvas ref={staticCanvasRef} className="court-canvas" />
      <canvas ref={dynamicCanvasRef} className="court-canvas" />
    </div>
  );
});
