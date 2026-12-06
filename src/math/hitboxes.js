/**
 * Suroi Hitbox Extraction & Ray Intersection Engine
 */
import { getLineCircleIntersection, getLineAABBIntersection } from './geometry.js';

export function getObstacleHitbox(obs) {
  if (!obs) return null;
  if (obs.door && obs.door.hitbox) return obs.door.hitbox;
  if (obs.hitbox) return obs.hitbox;
  if (obs.definition && obs.definition.hitbox && obs.position) {
    const scale = typeof obs.scale === 'number' ? obs.scale : (typeof obs.definition.scale === 'number' ? obs.definition.scale : 1);
    const orientation = obs.orientation || 0;
    const px = obs.position.x;
    const py = obs.position.y;
    const cached = obs._suroiHbCache;
    if (cached && cached.x === px && cached.y === py && cached.scale === scale && cached.ori === orientation) {
      return cached.hb;
    }
    if (typeof obs.definition.hitbox.transform === 'function') {
      try {
        const transformed = obs.definition.hitbox.transform(obs.position, scale, orientation);
        if (transformed) {
          obs._suroiHbCache = { x: px, y: py, scale, ori: orientation, hb: transformed };
          return transformed;
        }
      } catch (_) {}
    }
  }
  return null;
}

export function checkHitboxLineIntersection(hitbox, pStart, pEnd, fallbackPos, fallbackScale = 1) {
  if (!hitbox) {
    if (fallbackPos) {
      const radius = fallbackScale * 2.2;
      const pt = getLineCircleIntersection(pStart, pEnd, fallbackPos, radius);
      if (pt) {
        const nx = pt.x - fallbackPos.x;
        const ny = pt.y - fallbackPos.y;
        const nl = Math.hypot(nx, ny) || 1;
        return { point: pt, normal: { x: nx / nl, y: ny / nl } };
      }
    }
    return null;
  }

  try {
    if (typeof hitbox.intersectsLine === 'function') {
      const res = hitbox.intersectsLine(pStart, pEnd);
      if (res) {
        const pt = res.point ? res.point : res;
        let nm = res.normal ? res.normal : null;
        if (!nm && fallbackPos) {
          const nx = pt.x - fallbackPos.x;
          const ny = pt.y - fallbackPos.y;
          const nl = Math.hypot(nx, ny) || 1;
          nm = { x: nx / nl, y: ny / nl };
        }
        return { point: pt, normal: nm };
      }
      return null;
    }

    if (Array.isArray(hitbox.hitboxes)) {
      let nearest = null;
      let minDist = Infinity;
      for (const sub of hitbox.hitboxes) {
        const subHit = checkHitboxLineIntersection(sub, pStart, pEnd, fallbackPos, fallbackScale);
        if (subHit && subHit.point) {
          const d = Math.hypot(subHit.point.x - pStart.x, subHit.point.y - pStart.y);
          if (d < minDist) {
            minDist = d;
            nearest = subHit;
          }
        }
      }
      return nearest;
    }

    if (hitbox.type === 0 || typeof hitbox.radius === 'number') {
      const center = hitbox.position || fallbackPos;
      const radius = typeof hitbox.radius === 'number' ? hitbox.radius : fallbackScale * 2.2;
      const pt = getLineCircleIntersection(pStart, pEnd, center, radius);
      if (pt) {
        const nx = pt.x - center.x;
        const ny = pt.y - center.y;
        const nl = Math.hypot(nx, ny) || 1;
        return { point: pt, normal: { x: nx / nl, y: ny / nl } };
      }
      return null;
    }

    if (hitbox.type === 1 || (hitbox.min && hitbox.max)) {
      const pt = getLineAABBIntersection(pStart, pEnd, hitbox.min, hitbox.max);
      if (pt) {
        const cx = (hitbox.min.x + hitbox.max.x) * 0.5;
        const cy = (hitbox.min.y + hitbox.max.y) * 0.5;
        const hw = Math.max(0.01, (hitbox.max.x - hitbox.min.x) * 0.5);
        const hh = Math.max(0.01, (hitbox.max.y - hitbox.min.y) * 0.5);
        const dx = (pt.x - cx) / hw;
        const dy = (pt.y - cy) / hh;
        const normal = Math.abs(dx) > Math.abs(dy)
          ? { x: dx > 0 ? 1 : -1, y: 0 }
          : { x: 0, y: dy > 0 ? 1 : -1 };
        return { point: pt, normal };
      }
      return null;
    }
  } catch (_) {}

  return null;
}
