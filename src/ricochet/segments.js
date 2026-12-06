/**
 * Planar Reflective Wall Segment Extractor
 */
import { isObstacleOnSameLayer, canReflectBullets } from '../core/obstacles.js';
import { getObstacleHitbox } from '../math/hitboxes.js';

export function getReflectiveWallSegments(obstacles, playerLayer, pMuzzle, maxDist = 42) {
  const segments = [];
  const maxDistSq = maxDist * maxDist;

  for (const obs of obstacles) {
    if (!obs || obs.dead || obs.destroyed) continue;
    if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
    if (!canReflectBullets(obs)) continue;

    const obsPos = obs.position;
    if (!obsPos) continue;

    const dShooterSq = (obsPos.x - pMuzzle.x) * (obsPos.x - pMuzzle.x) + (obsPos.y - pMuzzle.y) * (obsPos.y - pMuzzle.y);
    if (dShooterSq > maxDistSq) continue;

    const hitbox = getObstacleHitbox(obs);

    function addBox(min, max) {
      if (!min || !max) return;
      const x1 = Math.min(min.x, max.x);
      const x2 = Math.max(min.x, max.x);
      const y1 = Math.min(min.y, max.y);
      const y2 = Math.max(min.y, max.y);

      if (Math.abs(x2 - x1) < 0.2 || Math.abs(y2 - y1) < 0.2) return;

      // North face (y = max, outward normal [0, 1])
      segments.push({ p1: { x: x1, y: y2 }, p2: { x: x2, y: y2 }, normal: { x: 0, y: 1 }, obstacle: obs });
      // South face (y = min, outward normal [0, -1])
      segments.push({ p1: { x: x2, y: y1 }, p2: { x: x1, y: y1 }, normal: { x: 0, y: -1 }, obstacle: obs });
      // East face (x = max, outward normal [1, 0])
      segments.push({ p1: { x: x2, y: y2 }, p2: { x: x2, y: y1 }, normal: { x: 1, y: 0 }, obstacle: obs });
      // West face (x = min, outward normal [-1, 0])
      segments.push({ p1: { x: x1, y: y1 }, p2: { x: x1, y: y2 }, normal: { x: -1, y: 0 }, obstacle: obs });
    }

    function processHitbox(hb) {
      if (!hb) return;
      if (Array.isArray(hb.hitboxes)) {
        for (const sub of hb.hitboxes) processHitbox(sub);
        return;
      }
      if (Array.isArray(hb.points) && hb.points.length >= 3) {
        const pts = hb.points;
        for (let i = 0; i < pts.length; i++) {
          const next = (i + 1) % pts.length;
          const p1 = pts[i];
          const p2 = pts[next];
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy);
          if (len < 0.3) continue;
          let nx = dy / len;
          let ny = -dx / len;
          const midX = (p1.x + p2.x) * 0.5;
          const midY = (p1.y + p2.y) * 0.5;
          if ((midX - obsPos.x) * nx + (midY - obsPos.y) * ny < 0) {
            nx = -nx;
            ny = -ny;
          }
          segments.push({ p1, p2, normal: { x: nx, y: ny }, obstacle: obs });
        }
        return;
      }
      if (hb.min && hb.max) {
        addBox(hb.min, hb.max);
        return;
      }
      if (typeof hb.toRectangle === 'function') {
        try {
          const rect = hb.toRectangle();
          if (rect && rect.min && rect.max) {
            addBox(rect.min, rect.max);
            return;
          }
        } catch (_) {}
      }
      if (hb.type === 0 || typeof hb.radius === 'number') {
        const r = typeof hb.radius === 'number' ? hb.radius : 2.5;
        const c = hb.position || obsPos;
        addBox({ x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r });
        return;
      }
      const scale = typeof obs.scale === 'number' ? obs.scale : 1;
      const r = Math.max(1.8, scale * 2.2);
      addBox({ x: obsPos.x - r, y: obsPos.y - r }, { x: obsPos.x + r, y: obsPos.y + r });
    }

    processHitbox(hitbox);
  }

  return segments;
}
