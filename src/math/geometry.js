/**
 * Pure Geometric & Vector Math Utilities
 */

export const TWO_PI = Math.PI * 2;

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function normalizeAngle(a) {
  while (a > Math.PI) a -= TWO_PI;
  while (a < -Math.PI) a += TWO_PI;
  return a;
}

export function getLineCircleIntersection(p1, p2, center, radius) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return null;

  const fx = p1.x - center.x;
  const fy = p1.y - center.y;

  const a = lenSq;
  const b = 2 * (fx * dx + fy * dy);
  const c = (fx * fx + fy * fy) - radius * radius;

  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);

  if (t1 >= 0 && t1 <= 1) {
    return { x: p1.x + t1 * dx, y: p1.y + t1 * dy };
  }
  if (t2 >= 0 && t2 <= 1) {
    return { x: p1.x + t2 * dx, y: p1.y + t2 * dy };
  }
  return null;
}

export function getLineAABBIntersection(p1, p2, min, max) {
  let tmin = 0;
  let tmax = 1;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const p = [-dx, dx, -dy, dy];
  const q = [p1.x - min.x, max.x - p1.x, p1.y - min.y, max.y - p1.y];

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > tmax) return null;
        if (t > tmin) tmin = t;
      } else {
        if (t < tmin) return null;
        if (t > tmax) tmax = t;
      }
    }
  }
  if (tmin <= tmax && tmin >= 0 && tmin <= 1) {
    return { x: p1.x + tmin * dx, y: p1.y + tmin * dy };
  }
  return null;
}

export function doSegmentsIntersect(p1, p2, p3, p4) {
  if (!p1 || !p2 || !p3 || !p4) return false;
  function ccw(a, b, c) {
    return (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
  }
  return (ccw(p1, p3, p4) !== ccw(p2, p3, p4)) && (ccw(p1, p2, p3) !== ccw(p1, p2, p4));
}
