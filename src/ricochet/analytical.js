/**
 * Tier 1: Analytical Planar Mirror Reflection (O(1) Direct Math for 1-Bounce)
 */
import { normalizeAngle } from '../math/geometry.js';
import { checkBulletObstacleIntersection } from '../core/obstacles.js';

export function solveAnalytical1Bounce(pMuzzle, targetPos, maxRange, playerLayer, currentAimAngle, wallSegments) {
  const candidates = [];

  for (const seg of wallSegments) {
    const nx = seg.normal.x;
    const ny = seg.normal.y;

    // Distance of muzzle and target to wall plane along normal
    const dP = (pMuzzle.x - seg.p1.x) * nx + (pMuzzle.y - seg.p1.y) * ny;
    const dT = (targetPos.x - seg.p1.x) * nx + (targetPos.y - seg.p1.y) * ny;

    // Both shooter and target must be on the outward front side of the wall
    if (dP <= 0.2 || dT <= 0.2) continue;

    // Mirror reflection of target across wall plane
    const mirX = targetPos.x - 2 * dT * nx;
    const mirY = targetPos.y - 2 * dT * ny;

    // Intersection point H of ray (pMuzzle -> mir) with the wall plane
    const denom = dP + dT;
    if (denom <= 0.001) continue;
    const t = dP / denom;
    const hx = pMuzzle.x + t * (mirX - pMuzzle.x);
    const hy = pMuzzle.y + t * (mirY - pMuzzle.y);

    // Validate H lies on the segment [p1, p2] away from corners (4% margin prevents edge catching)
    const segDx = seg.p2.x - seg.p1.x;
    const segDy = seg.p2.y - seg.p1.y;
    const segLenSq = segDx * segDx + segDy * segDy;
    if (segLenSq < 0.1) continue;

    const u = ((hx - seg.p1.x) * segDx + (hy - seg.p1.y) * segDy) / segLenSq;
    if (u < 0.04 || u > 0.96) continue;

    // Total ballistic path distance check
    const dist1 = Math.hypot(hx - pMuzzle.x, hy - pMuzzle.y);
    const dist2 = Math.hypot(targetPos.x - hx, targetPos.y - hy);
    const totalDist = dist1 + dist2;
    if (totalDist > maxRange || dist1 < 0.6 || dist2 < 0.6) continue;

    // Ray 1 LOS Check: pMuzzle -> H (nudged 0.12m back along normal to catch intermediate blockers cleanly)
    const hit1 = checkBulletObstacleIntersection(
      pMuzzle,
      { x: hx - nx * 0.12, y: hy - ny * 0.12 },
      playerLayer,
      null
    );
    if (hit1) {
      const dHit1 = Math.hypot(hit1.point.x - pMuzzle.x, hit1.point.y - pMuzzle.y);
      if (dHit1 < dist1 - 0.35) continue;
    }

    // Ray 2 LOS Check: H -> targetPos (nudged 0.22m along normal, NEVER ignore whole GroupHitbox!)
    const hStart = { x: hx + nx * 0.22, y: hy + ny * 0.22 };
    const hit2 = checkBulletObstacleIntersection(hStart, targetPos, playerLayer, null);
    if (hit2) {
      const dHit2 = Math.hypot(hit2.point.x - hStart.x, hit2.point.y - hStart.y);
      if (dHit2 < dist2 - 0.85) continue;
    }

    const aimAngle = Math.atan2(hy - pMuzzle.y, hx - pMuzzle.x);
    const angleDiff = Math.abs(normalizeAngle(aimAngle - currentAimAngle));
    const score = angleDiff * 1.6 + (totalDist / maxRange);

    candidates.push({
      angle: aimAngle,
      bounces: 1,
      dist: dist2,
      pointsWorld: [
        { x: pMuzzle.x, y: pMuzzle.y },
        { x: hx, y: hy },
        { x: targetPos.x, y: targetPos.y }
      ],
      hitObstacle: seg.obstacle,
      score
    });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0];
}

export function solveAnalytical2Bounce(pMuzzle, targetPos, maxRange, playerLayer, currentAimAngle, wallSegments) {
  if (!Array.isArray(wallSegments) || wallSegments.length < 2) return null;
  const segs = wallSegments.length > 28 ? wallSegments.slice(0, 28) : wallSegments;
  const candidates = [];

  for (let i = 0; i < segs.length; i++) {
    const seg1 = segs[i];
    const n1x = seg1.normal.x;
    const n1y = seg1.normal.y;
    const dP1 = (pMuzzle.x - seg1.p1.x) * n1x + (pMuzzle.y - seg1.p1.y) * n1y;
    if (dP1 <= 0.2) continue;

    // Reflect muzzle across seg1
    const m1x = pMuzzle.x - 2 * dP1 * n1x;
    const m1y = pMuzzle.y - 2 * dP1 * n1y;

    const s1Dx = seg1.p2.x - seg1.p1.x;
    const s1Dy = seg1.p2.y - seg1.p1.y;
    const s1LenSq = s1Dx * s1Dx + s1Dy * s1Dy;
    if (s1LenSq < 0.1) continue;

    for (let j = 0; j < segs.length; j++) {
      if (i === j) continue;
      const seg2 = segs[j];
      const n2x = seg2.normal.x;
      const n2y = seg2.normal.y;
      const dT2 = (targetPos.x - seg2.p1.x) * n2x + (targetPos.y - seg2.p1.y) * n2y;
      if (dT2 <= 0.2) continue;

      const s2Dx = seg2.p2.x - seg2.p1.x;
      const s2Dy = seg2.p2.y - seg2.p1.y;
      const s2LenSq = s2Dx * s2Dx + s2Dy * s2Dy;
      if (s2LenSq < 0.1) continue;

      // Reflect target across seg2
      const t1x = targetPos.x - 2 * dT2 * n2x;
      const t1y = targetPos.y - 2 * dT2 * n2y;

      const vx = t1x - m1x;
      const vy = t1y - m1y;
      const denom1 = vx * n1x + vy * n1y;
      if (denom1 <= 0.001) continue;

      const t1Param = dP1 / denom1;
      if (t1Param <= 0.01 || t1Param >= 0.99) continue;

      const h1x = m1x + t1Param * vx;
      const h1y = m1y + t1Param * vy;

      const u1 = ((h1x - seg1.p1.x) * s1Dx + (h1y - seg1.p1.y) * s1Dy) / s1LenSq;
      if (u1 < 0.04 || u1 > 0.96) continue;

      const dH1_2 = (h1x - seg2.p1.x) * n2x + (h1y - seg2.p1.y) * n2y;
      if (dH1_2 <= 0.2) continue;
      const denom2 = dH1_2 + dT2;
      if (denom2 <= 0.001) continue;

      const s2Param = dH1_2 / denom2;
      if (s2Param <= 0.01 || s2Param >= 0.99) continue;

      const h2x = h1x + s2Param * (t1x - h1x);
      const h2y = h1y + s2Param * (t1y - h1y);

      const u2 = ((h2x - seg2.p1.x) * s2Dx + (h2y - seg2.p1.y) * s2Dy) / s2LenSq;
      if (u2 < 0.04 || u2 > 0.96) continue;

      const d1 = Math.hypot(h1x - pMuzzle.x, h1y - pMuzzle.y);
      const d2 = Math.hypot(h2x - h1x, h2y - h1y);
      const d3 = Math.hypot(targetPos.x - h2x, targetPos.y - h2y);
      const totalDist = d1 + d2 + d3;
      if (totalDist > maxRange || d1 < 0.5 || d2 < 0.6 || d3 < 0.6) continue;

      // Validate all 3 rays clear with ignoreObs = null
      const hit1 = checkBulletObstacleIntersection(
        pMuzzle,
        { x: h1x - n1x * 0.12, y: h1y - n1y * 0.12 },
        playerLayer,
        null
      );
      if (hit1 && hit1.dist < d1 - 0.35) continue;

      const r2Start = { x: h1x + n1x * 0.22, y: h1y + n1y * 0.22 };
      const r2End = { x: h2x - n2x * 0.12, y: h2y - n2y * 0.12 };
      const hit2 = checkBulletObstacleIntersection(r2Start, r2End, playerLayer, null);
      if (hit2 && hit2.dist < d2 - 0.45) continue;

      const r3Start = { x: h2x + n2x * 0.22, y: h2y + n2y * 0.22 };
      const hit3 = checkBulletObstacleIntersection(r3Start, targetPos, playerLayer, null);
      if (hit3 && hit3.dist < d3 - 0.85) continue;

      const aimAngle = Math.atan2(h1y - pMuzzle.y, h1x - pMuzzle.x);
      const angleDiff = Math.abs(normalizeAngle(aimAngle - currentAimAngle));
      const score = 1.2 + angleDiff * 1.6 + (totalDist / maxRange);

      candidates.push({
        angle: aimAngle,
        bounces: 2,
        dist: d3,
        pointsWorld: [
          { x: pMuzzle.x, y: pMuzzle.y },
          { x: h1x, y: h1y },
          { x: h2x, y: h2y },
          { x: targetPos.x, y: targetPos.y }
        ],
        hitObstacle: seg1.obstacle,
        score
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0];
}
