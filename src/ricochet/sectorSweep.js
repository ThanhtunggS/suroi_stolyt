/**
 * Tier 2: Targeted Sector Sweep Fallback (2-Bounce Focused Cone Sweeper)
 */
import { clamp, normalizeAngle } from '../math/geometry.js';
import { canReflectBullets, checkBulletObstacleIntersection } from '../core/obstacles.js';

export function checkSegmentHitsTarget(p1, p2, targetPos, targetRadius = 2.5) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const d = Math.hypot(p1.x - targetPos.x, p1.y - targetPos.y);
    return d <= targetRadius ? { hit: true, dist: d, point: { x: p1.x, y: p1.y } } : null;
  }
  const t = clamp(((targetPos.x - p1.x) * dx + (targetPos.y - p1.y) * dy) / lenSq, 0, 1);
  const px = p1.x + t * dx;
  const py = p1.y + t * dy;
  const dist = Math.hypot(targetPos.x - px, targetPos.y - py);
  if (dist <= targetRadius) {
    return { hit: true, dist, point: { x: px, y: py } };
  }
  return null;
}

export function evaluateRicochetAngle2Bounce(angle, pMuzzle, targetPos, maxRange, playerLayer) {
  const dir0 = { x: Math.cos(angle), y: Math.sin(angle) };
  const pEnd0 = { x: pMuzzle.x + dir0.x * maxRange, y: pMuzzle.y + dir0.y * maxRange };
  const hit1 = checkBulletObstacleIntersection(pMuzzle, pEnd0, playerLayer, null);
  if (!hit1 || !canReflectBullets(hit1.obstacle) || !hit1.normal) return null;

  // Bounce 1
  const dot1 = dir0.x * hit1.normal.x + dir0.y * hit1.normal.y;
  let rx1 = dir0.x - 2 * dot1 * hit1.normal.x;
  let ry1 = dir0.y - 2 * dot1 * hit1.normal.y;
  const rl1 = Math.hypot(rx1, ry1) || 1;
  const dir1 = { x: rx1 / rl1, y: ry1 / rl1 };
  const start1 = { x: hit1.point.x + hit1.normal.x * 0.22 + dir1.x * 0.08, y: hit1.point.y + hit1.normal.y * 0.22 + dir1.y * 0.08 };
  const remRange1 = Math.max(0, maxRange - hit1.dist);
  if (remRange1 < 2) return null;
  const end1Max = { x: start1.x + dir1.x * remRange1, y: start1.y + dir1.y * remRange1 };
  const hit2 = checkBulletObstacleIntersection(start1, end1Max, playerLayer, null);
  const end1 = hit2 ? hit2.point : end1Max;

  const hitEnemy1 = checkSegmentHitsTarget(start1, end1, targetPos);
  if (hitEnemy1) {
    return {
      bounces: 1,
      dist: hitEnemy1.dist,
      pointsWorld: [pMuzzle, hit1.point, hitEnemy1.point]
    };
  }

  // Bounce 2
  if (!hit2 || !canReflectBullets(hit2.obstacle) || !hit2.normal) return null;
  const dot2 = dir1.x * hit2.normal.x + dir1.y * hit2.normal.y;
  let rx2 = dir1.x - 2 * dot2 * hit2.normal.x;
  let ry2 = dir1.y - 2 * dot2 * hit2.normal.y;
  const rl2 = Math.hypot(rx2, ry2) || 1;
  const dir2 = { x: rx2 / rl2, y: ry2 / rl2 };
  const start2 = { x: hit2.point.x + hit2.normal.x * 0.22 + dir2.x * 0.08, y: hit2.point.y + hit2.normal.y * 0.22 + dir2.y * 0.08 };
  const remRange2 = Math.max(0, remRange1 - hit2.dist);
  if (remRange2 < 2) return null;
  const end2Max = { x: start2.x + dir2.x * remRange2, y: start2.y + dir2.y * remRange2 };
  const hit3 = checkBulletObstacleIntersection(start2, end2Max, playerLayer, null);
  const end2 = hit3 ? hit3.point : end2Max;

  const hitEnemy2 = checkSegmentHitsTarget(start2, end2, targetPos);
  if (hitEnemy2) {
    return {
      bounces: 2,
      dist: hitEnemy2.dist,
      pointsWorld: [pMuzzle, hit1.point, hit2.point, hitEnemy2.point]
    };
  }

  return null;
}

export function solveTargetedSectorSweep(pMuzzle, targetPos, maxRange, playerLayer, currentAimAngle, nearbyObstacles) {
  const candidates = [];
  const topObs = nearbyObstacles.slice(0, 6);

  for (const obs of topObs) {
    const obsPos = obs.position;
    if (!obsPos) continue;
    const dx = obsPos.x - pMuzzle.x;
    const dy = obsPos.y - pMuzzle.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1.0) continue;

    const baseAngle = Math.atan2(dy, dx);
    const scale = typeof obs.scale === 'number' ? obs.scale : 1;
    const halfWidth = clamp(Math.asin(Math.min(0.95, (scale * 2.4) / dist)), 0.1, 0.34);

    for (let k = 0; k < 9; k++) {
      const offset = (k - 4) * (halfWidth / 4.0);
      const angle = normalizeAngle(baseAngle + offset);
      const res = evaluateRicochetAngle2Bounce(angle, pMuzzle, targetPos, maxRange, playerLayer);
      if (!res) continue;

      const angleDiff = Math.abs(normalizeAngle(angle - currentAimAngle));
      const score = (res.bounces - 1) * 3.0 + angleDiff * 1.5 + (res.dist / 2.5);
      candidates.push({ angle, score, ...res });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0];
}
