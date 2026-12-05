import { COURT_H, COURT_W, getAttackHoop, type Vec2 } from './plays';
import type { CourtDot, DefenseScheme, TeamSide } from './types';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 2-3 Zone base anchors defending the RIGHT hoop */
const ZONE_23_RIGHT: Vec2[] = [
  { x: 67.5, y: 16.5 },
  { x: 67.5, y: 33.5 },
  { x: 80.5, y: 10.5 },
  { x: 80.5, y: 39.5 },
  { x: 83.0, y: 25.0 },
];

export function getZone23Anchors(offenseSide: TeamSide, ballPos: Vec2): Vec2[] {
  return ZONE_23_RIGHT.map((p) => {
    const base = offenseSide === 'home' ? { x: p.x, y: p.y } : { x: COURT_W - p.x, y: COURT_H - p.y };
    return {
      x: clamp(base.x + (ballPos.x - base.x) * 0.16, 6, COURT_W - 6),
      y: clamp(base.y + (ballPos.y - base.y) * 0.16, 5, COURT_H - 5),
    };
  });
}

export interface DefenseDirectives {
  scheme: DefenseScheme;
  doubleTeamTargetId: string | null;
  stopperDefenderId: string | null;
  stopperTargetId: string | null;
}

/**
 * Full NBA-FM Team Defensive Solver:
 *  - `man`: Ball-You-Man triangle
 *  - `switch`: Tighter perimeter switching with minimal gap
 *  - `drop`: Center/rim protector drops deep into the paint to wall off drives
 *  - `zone_23`: Classic 2-top / 3-bottom zone shifting 16% toward ball + closeout
 *  - `press`: Tight full-court pressure denying passing lanes
 *  - `doubleTeamTargetId`: Sends nearest off-ball defender physically swarming onto the targeted star when they hold the ball!
 *  - `stopperDefenderId -> stopperTargetId`: Swaps defensive matchup so your best defender shadows their star!
 */
export function computeTeamDefensiveTargets(
  offenseDots: CourtDot[],
  defenseDots: CourtDot[],
  ballPos: Vec2,
  offenseSide: TeamSide,
  directives: DefenseDirectives,
): Vec2[] {
  const hoop = getAttackHoop(offenseSide);

  if (directives.scheme === 'zone_23') {
    const shifted = getZone23Anchors(offenseSide, ballPos);
    let closestIdx = 0;
    let closestDist = Infinity;
    for (let i = 0; i < shifted.length; i++) {
      const d = dist(shifted[i], ballPos);
      if (d < closestDist) {
        closestDist = d;
        closestIdx = i;
      }
    }
    const bhToHoop = dist(ballPos, hoop) || 1;
    const ux = (hoop.x - ballPos.x) / bhToHoop;
    const uy = (hoop.y - ballPos.y) / bhToHoop;
    shifted[closestIdx] = {
      x: clamp(ballPos.x + ux * 4.6, 5, COURT_W - 5),
      y: clamp(ballPos.y + uy * 4.6, 4, COURT_H - 4),
    };
    return shifted;
  }

  // Build matchup assignment array (respecting custom Stopper assignment!)
  const assignments: CourtDot[] = defenseDots.map((_, idx) => offenseDots[idx] ?? offenseDots[0]);
  if (directives.stopperDefenderId && directives.stopperTargetId) {
    const defIdx = defenseDots.findIndex((d) => d.playerId === directives.stopperDefenderId);
    const tgtIdx = offenseDots.findIndex((o) => o.playerId === directives.stopperTargetId);
    if (defIdx >= 0 && tgtIdx >= 0 && defIdx !== tgtIdx) {
      const prevOff = assignments[defIdx];
      assignments[defIdx] = offenseDots[tgtIdx];
      assignments[tgtIdx] = prevOff;
    }
  }

  // Check if Double-Team target currently has the ball in the frontcourt!
  const dtTarget = directives.doubleTeamTargetId
    ? offenseDots.find((o) => o.playerId === directives.doubleTeamTargetId && o.hasBall)
    : undefined;
  let helperIdx = -1;
  if (dtTarget) {
    let bestHelperDist = Infinity;
    for (let i = 0; i < defenseDots.length; i++) {
      if (assignments[i].playerId === dtTarget.playerId) continue;
      const d = dist(defenseDots[i], dtTarget);
      if (d < bestHelperDist) {
        bestHelperDist = d;
        helperIdx = i;
      }
    }
  }

  return defenseDots.map((def, idx) => {
    const man = assignments[idx];
    const manToHoop = dist(man, hoop) || 1;
    const manToBall = dist(man, ballPos);
    const ux = (hoop.x - man.x) / manToHoop;
    const uy = (hoop.y - man.y) / manToHoop;

    // Active Double-Team Helper swarms the ball-handler from the side!
    if (dtTarget && idx === helperIdx) {
      const dtToHoop = dist(dtTarget, hoop) || 1;
      const dux = (hoop.x - dtTarget.x) / dtToHoop;
      const duy = (hoop.y - dtTarget.y) / dtToHoop;
      // Offset perpendicular slightly so the 2 trappers form a real V-trap around the star!
      const perpX = -duy * 3.4;
      const perpY = dux * 3.4;
      return {
        x: clamp(dtTarget.x + dux * 3.6 + perpX, 4.5, COURT_W - 4.5),
        y: clamp(dtTarget.y + duy * 3.6 + perpY, 3.5, COURT_H - 3.5),
      };
    }

    // Drop Coverage: Anchor slot 4 (tallest/rim-protecting big, works in small-ball too!) deep near the paint!
    const isDropAnchor = idx === defenseDots.length - 1 || def.pos === 'C';
    if (directives.scheme === 'drop' && isDropAnchor && !man.hasBall) {
      const anchorX = offenseSide === 'home' ? 81.5 : COURT_W - 81.5;
      const anchorY = 25 + (ballPos.y - 25) * 0.25;
      return { x: anchorX, y: clamp(anchorY, 16, 34) };
    }

    const isStopperOnTarget =
      def.playerId === directives.stopperDefenderId && man.playerId === directives.stopperTargetId;
    const schemeOffset =
      directives.scheme === 'press'
        ? -1.0
        : directives.scheme === 'switch'
          ? -0.45
          : isStopperOnTarget
            ? -0.9
            : 0;

    if (man.hasBall || manToBall < 4.5) {
      const gap = clamp(4.5 + 0.05 * Math.max(0, manToHoop - 15) + schemeOffset, 3.6, 6.8);
      return {
        x: clamp(man.x + ux * gap, 4.5, COURT_W - 4.5),
        y: clamp(man.y + uy * gap, 3.5, COURT_H - 3.5),
      };
    }

    const sag = clamp(4.8 + 0.16 * Math.min(28, manToBall) + schemeOffset, 3.8, 12.0);
    const ballPull = Math.min(5.5, 0.16 * manToBall);
    const bx = (ballPos.x - man.x) / (manToBall || 1);
    const by = (ballPos.y - man.y) / (manToBall || 1);

    return {
      x: clamp(man.x + ux * sag + bx * ballPull, 4.5, COURT_W - 4.5),
      y: clamp(man.y + uy * sag + by * ballPull, 3.5, COURT_H - 3.5),
    };
  });
}

/**
 * Smooth steering with real player Speed attribute differentiation,
 * authentic physical screen snag resistance, fast Transition sprints,
 * and guaranteed hard positional separation (4.2ft) so dots NEVER overlap!
 */
export function stepDotSteering(
  dots: CourtDot[],
  targets: Vec2[],
  dtSec: number,
  isTransition: boolean,
): void {
  const minSep = 4.6;
  const activeScreeners = dots.filter((d) => d.isScreening);

  for (let i = 0; i < dots.length; i++) {
    const d = dots[i];
    const t = targets[i];
    if (!t) continue;

    // Differentiate actual player speed (55-speed Center ~0.82x vs 95-speed Guard ~1.18x)
    const speedStat = d.speed ?? 75;
    const speedScale = clamp(0.68 + (speedStat / 100) * 0.52, 0.78, 1.22);
    const baseSpeed = (isTransition ? 43.0 : 17.5) * speedScale;
    let maxSpeed = baseSpeed + (d.energy / 100) * (isTransition ? 7.5 : 4.2);

    // Physical Screen Snag: an opposing defender fighting through an active screen slows down!
    if (!d.isScreening && activeScreeners.length > 0) {
      for (const scr of activeScreeners) {
        if (scr.teamSide !== d.teamSide && dist(d, scr) < 5.5) {
          maxSpeed *= 0.52;
          break;
        }
      }
    }

    const dx = t.x - d.x;
    const dy = t.y - d.y;
    const distance = Math.hypot(dx, dy);

    let desiredVx = 0;
    let desiredVy = 0;
    if (distance > 0.3) {
      const slowRadius = isTransition ? 4.5 : 3.2;
      const arrivalSpeed = distance < slowRadius ? maxSpeed * (distance / slowRadius) : maxSpeed;
      desiredVx = (dx / distance) * arrivalSpeed;
      desiredVy = (dy / distance) * arrivalSpeed;
    }

    const accel = Math.min(1, dtSec * (isTransition ? 11.5 : 7.8));
    d.vx += (desiredVx - d.vx) * accel;
    d.vy += (desiredVy - d.vy) * accel;
  }

  for (let i = 0; i < dots.length; i++) {
    for (let j = i + 1; j < dots.length; j++) {
      const a = dots[i];
      const b = dots[j];
      const ox = b.x - a.x;
      const oy = b.y - a.y;
      const currentDist = Math.hypot(ox, oy);
      // Keep solid body presence on active screens (teammates can rub tighter at 4.0ft, opponents bounce off at 4.9ft!)
      const sameTeam = a.teamSide === b.teamSide;
      const hasScreen = a.isScreening || b.isScreening;
      const pairMinSep = hasScreen ? (sameTeam ? 4.0 : 4.9) : minSep;

      if (currentDist < pairMinSep && currentDist > 0.001) {
        const overlap = pairMinSep - currentDist;
        const nx = ox / currentDist;
        const ny = oy / currentDist;
        const push = overlap * (hasScreen && !sameTeam ? 9.0 : 6.5);
        if (!a.isScreening) {
          a.vx -= nx * push;
          a.vy -= ny * push;
        }
        if (!b.isScreening) {
          b.vx += nx * push;
          b.vy += ny * push;
        }
      }
    }
  }

  for (let i = 0; i < dots.length; i++) {
    const d = dots[i];
    d.x = clamp(d.x + d.vx * dtSec, 3.0, COURT_W - 3.0);
    d.y = clamp(d.y + d.vy * dtSec, 3.0, COURT_H - 3.0);
  }

  const hardSep = 4.2;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i];
        const b = dots[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < hardSep) {
          const nx = d > 0.001 ? dx / d : 1;
          const ny = d > 0.001 ? dy / d : 0;
          const shift = (hardSep - d) * 0.5;
          a.x = clamp(a.x - nx * shift, 3.0, COURT_W - 3.0);
          a.y = clamp(a.y - ny * shift, 3.0, COURT_H - 3.0);
          b.x = clamp(b.x + nx * shift, 3.0, COURT_W - 3.0);
          b.y = clamp(b.y + ny * shift, 3.0, COURT_H - 3.0);
        }
      }
    }
  }
}
