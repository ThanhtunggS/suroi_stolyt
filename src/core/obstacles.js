/**
 * Obstacle Registry & Bullet Obstacle Collision Engine
 */
import { obstacleRegistry } from './hooks.js';
import { state } from './state.js';
import { getObstacleHitbox, checkHitboxLineIntersection } from '../math/hitboxes.js';

export function isObstacleBulletBlock(obs) {
  if (!obs || obs.dead || obs.destroyed) return false;
  if (obs.definition) {
    if (obs.definition.noCollisions || obs.definition.noBulletCollision || obs.definition.isStair) return false;
    if (obs.definition.idString === 'dummy') return false;
  }
  return true;
}

export function canReflectBullets(obs) {
  if (!obs || obs.dead || obs.destroyed) return false;
  if (obs.reflectBullets === true) return true;
  if (obs.definition) {
    return obs.definition.reflectBullets === true;
  }
  const mat = obs.material || '';
  if (mat === 'metal_light' || mat === 'metal_heavy' || mat === 'iron' || mat === 'appliance') return true;
  const id = (obs.idString || obs.typeString || '').toLowerCase();
  if (id.includes('metal') || id.includes('container') || id.includes('iron') || id.includes('steel') ||
      id.includes('safe') || id.includes('fridge') || id.includes('silo') || id.includes('warehouse') ||
      id.includes('humvee') || id.includes('train') || id.includes('garage') || id.includes('reinforced') ||
      id.includes('decayed_bridge') || id.includes('toolbox') || id.includes('buoy') || id.includes('barrier')) {
    return true;
  }
  return false;
}

export function isUnbreakableObstacle(obs) {
  if (!obs || obs.destroyed || obs.isBuilding || obs.type === 4) return true;
  if (obs.isLoot || obs.isPlayer || obs.isProjectile || obs.type === 0 || obs.type === 3 || obs.type === 7) return true;
  const def = obs.definition;
  if (def) {
    // Windows cannot be walked through even when broken (unless AdvancedAthletics perk)
    if (def.indestructible || def.noCollisions || def.isStair || def.explosion || def.isWindow) return true;
  }
  if (obs.dead) return true;
  if (obs.isDoor && obs.door?.locked) return true;
  return false;
}

export function canMeleeBreakObstacle(obs, meleeInfo) {
  if (isUnbreakableObstacle(obs)) return false;
  // Strictly only real Suroi Obstacles (never Loot, Players, Projectiles, or generic objects)
  if (!obs.isObstacle && obs.type !== 1) return false;
  const def = obs.definition;
  if (!def) return false;

  const hasPiercing = !!(meleeInfo && meleeInfo.hasPiercing);
  const maxHardness = (meleeInfo && typeof meleeInfo.maxHardness === 'number') ? meleeInfo.maxHardness : undefined;

  if (def.impenetrable === true) {
    if (!hasPiercing) return false;
    if (typeof def.hardness === 'number' && (maxHardness === undefined || def.hardness > maxHardness)) {
      return false;
    }
  }

  if (typeof def.hardness === 'number' && def.hardness > 0) {
    if (maxHardness !== undefined && def.hardness > maxHardness && !hasPiercing) return false;
    if (def.material === 'stone' && (obs.health ?? def.health ?? 100) >= 180 && !meleeInfo?.stonePiercing && !hasPiercing) {
      return false;
    }
  }

  return true;
}

function obsClosestPointOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return { x: ax, y: ay };
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return { x: ax + t * dx, y: ay + t * dy };
}

function obsClosestPointOnHitbox(hitbox, fromPos, fallbackPos, fallbackScale = 1) {
  if (!hitbox || !fromPos) {
    if (fallbackPos && fromPos) {
      const r = fallbackScale * 2.0;
      const dx = fromPos.x - fallbackPos.x;
      const dy = fromPos.y - fallbackPos.y;
      const d = Math.hypot(dx, dy);
      if (d <= r) return { x: fromPos.x, y: fromPos.y, dist: 0 };
      return { x: fallbackPos.x + (dx / d) * r, y: fallbackPos.y + (dy / d) * r, dist: d - r };
    }
    return null;
  }

  if (Array.isArray(hitbox.hitboxes)) {
    let best = null;
    for (const sub of hitbox.hitboxes) {
      const res = obsClosestPointOnHitbox(sub, fromPos, fallbackPos, fallbackScale);
      if (res && (!best || res.dist < best.dist)) best = res;
    }
    if (best) return best;
  }

  if (hitbox.type === 0 || (typeof hitbox.radius === 'number' && !hitbox.min)) {
    const center = hitbox.position || fallbackPos;
    const r = typeof hitbox.radius === 'number' ? hitbox.radius : fallbackScale * 2.0;
    if (center) {
      const dx = fromPos.x - center.x;
      const dy = fromPos.y - center.y;
      const d = Math.hypot(dx, dy);
      if (d <= r) return { x: fromPos.x, y: fromPos.y, dist: 0 };
      return { x: center.x + (dx / d) * r, y: center.y + (dy / d) * r, dist: d - r };
    }
  }

  if (hitbox.min && hitbox.max) {
    const minX = Math.min(hitbox.min.x, hitbox.max.x);
    const maxX = Math.max(hitbox.min.x, hitbox.max.x);
    const minY = Math.min(hitbox.min.y, hitbox.max.y);
    const maxY = Math.max(hitbox.min.y, hitbox.max.y);
    const cx = Math.max(minX, Math.min(maxX, fromPos.x));
    const cy = Math.max(minY, Math.min(maxY, fromPos.y));
    return { x: cx, y: cy, dist: Math.hypot(cx - fromPos.x, cy - fromPos.y) };
  }

  if (Array.isArray(hitbox.points) && hitbox.points.length >= 2) {
    const pts = hitbox.points;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      if (((yi > fromPos.y) !== (yj > fromPos.y)) &&
          (fromPos.x < (xj - xi) * (fromPos.y - yi) / (yj - yi + 1e-12) + xi)) {
        inside = !inside;
      }
    }
    if (inside) return { x: fromPos.x, y: fromPos.y, dist: 0 };

    let bestPt = null;
    let bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const pt = obsClosestPointOnSegment(fromPos.x, fromPos.y, a.x, a.y, b.x, b.y);
      const d = Math.hypot(pt.x - fromPos.x, pt.y - fromPos.y);
      if (d < bestD) {
        bestD = d;
        bestPt = pt;
      }
    }
    if (bestPt) return { x: bestPt.x, y: bestPt.y, dist: bestD };
  }

  if (typeof hitbox.toRectangle === 'function') {
    try {
      const r = hitbox.toRectangle();
      if (r && r.min && r.max) {
        return obsClosestPointOnHitbox(r, fromPos, fallbackPos, fallbackScale);
      }
    } catch (_) {}
  }

  if (fallbackPos) {
    const r = fallbackScale * 2.0;
    const dx = fromPos.x - fallbackPos.x;
    const dy = fromPos.y - fallbackPos.y;
    const d = Math.hypot(dx, dy);
    if (d <= r) return { x: fromPos.x, y: fromPos.y, dist: 0 };
    return { x: fallbackPos.x + (dx / d) * r, y: fallbackPos.y + (dy / d) * r, dist: d - r };
  }
  return null;
}

export function getClosestPointOnObstacle(obs, fromPos) {
  if (!obs || !fromPos) return null;
  const pos = obs.position || (obs.container?.position ? { x: obs.container.position.x / 20, y: obs.container.position.y / 20 } : null);
  const scale = typeof obs.scale === 'number' ? obs.scale : (typeof obs.definition?.scale === 'number' ? obs.definition.scale : 1);
  const hb = getObstacleHitbox(obs);
  const res = obsClosestPointOnHitbox(hb, fromPos, pos, scale);
  if (res) return res;
  if (pos) return { x: pos.x, y: pos.y, dist: Math.hypot(pos.x - fromPos.x, pos.y - fromPos.y) };
  return null;
}

export function isObstacleOnSameLayer(obs, playerLayer) {
  if (obs.layer === undefined || playerLayer === undefined) return true;
  if (obs.layer === playerLayer) return true;
  if (obs.definition) {
    if (obs.definition.isStair) return Math.abs(obs.layer - playerLayer) <= 1;
    if (obs.definition.collideWithLayers === 0) return true; // Layers.All
    if (obs.definition.collideWithLayers === 1) return Math.abs(obs.layer - playerLayer) <= 1; // Layers.Adjacent
  }
  return false;
}

const OBS_LIST_TTL_MS = 12;
const OBS_SCENE_SCAN_MS = 400;
let obsCachedList = null;
let obsCachedAt = 0;
let obsCachedPlayer = null;
let obsSceneOwners = [];
let obsLastSceneScanAt = 0;

export function getObstaclesList() {
  const now = performance.now();
  const curPlayer = state.localPlayer || null;
  if (obsCachedList && obsCachedPlayer === curPlayer && (now - obsCachedAt) < OBS_LIST_TTL_MS) {
    return obsCachedList;
  }

  const list = [];
  const seen = new Set();

  function add(obs) {
    if (!obs || seen.has(obs)) return;
    if (obs.destroyed) return;
    // Broken windows (obs.dead === true && def.isWindow) STILL block player movement!
    // Bullets ignore them via isObstacleBulletBlock(obs) which checks obs.dead.
    if (obs.dead && !obs.definition?.isWindow) return;
    if (obs.isLoot || obs.isPlayer || obs.isProjectile || obs.type === 0 || obs.type === 3 || obs.type === 7) return;
    // Never add hitbox-less Buildings (e.g. outhouse, container, small_house) as obstacles — avoids phantom center circles!
    if ((obs.isBuilding || obs.type === 4) && !obs.hitbox) return;
    seen.add(obs);
    list.push(obs);
  }

  // 1. From obstacleRegistry
  for (const obs of obstacleRegistry) {
    if (!obs || obs.destroyed || (obs.dead && !obs.definition?.isWindow)) {
      obstacleRegistry.delete(obs);
      continue;
    }
    add(obs);
  }

  // 2. From ObjectPool singleton if captured
  const pool = window.__SUROI_OBJECT_POOL__ || (window.__SUROI_GAME__ && window.__SUROI_GAME__.objects) || (window.Game && window.Game.objects);
  if (pool && typeof pool.getCategory === 'function') {
    try {
      const obsCat = pool.getCategory(1); // 1 = Obstacle
      if (obsCat) {
        for (const o of obsCat) add(o);
      }
      const bldCat = pool.getCategory(4); // 4 = Building
      if (bldCat) {
        for (const b of bldCat) add(b);
      }
    } catch (_) {}
  }

  // 3. Shared pool from Frag Assist
  if (window.__SUROI_FRAG_ASSIST_OBSTACLES__ && typeof window.__SUROI_FRAG_ASSIST_OBSTACLES__.forEach === 'function') {
    try { window.__SUROI_FRAG_ASSIST_OBSTACLES__.forEach(add); } catch (_) {}
  }

  // 4. Throttled scan of Pixi scene graph from local player container (at most once every 400ms)
  if (curPlayer && curPlayer.container) {
    if (now - obsLastSceneScanAt >= OBS_SCENE_SCAN_MS || obsCachedPlayer !== curPlayer) {
      obsLastSceneScanAt = now;
      const nextSceneOwners = [];
      try {
        const pCont = curPlayer.container;
        const lCont = pCont.parent;
        const cameraCont = lCont ? lCont.parent : null;
        if (cameraCont && Array.isArray(cameraCont.children)) {
          for (const layer of cameraCont.children) {
            if (!layer || !Array.isArray(layer.children)) continue;
            for (const child of layer.children) {
              if (!child) continue;
              const owner = child._ownerObject;
              if (owner && !owner.isLoot && !owner.isPlayer && !owner.isProjectile &&
                  (owner.isObstacle || owner.isBuilding || owner.type === 1 || owner.type === 4)) {
                nextSceneOwners.push(owner);
              }
            }
          }
        } else if (lCont && Array.isArray(lCont.children)) {
          for (const child of lCont.children) {
            if (!child) continue;
            const owner = child._ownerObject;
            if (owner && !owner.isLoot && !owner.isPlayer && !owner.isProjectile &&
                (owner.isObstacle || owner.isBuilding || owner.type === 1 || owner.type === 4)) {
              nextSceneOwners.push(owner);
            }
          }
        }
      } catch (_) {}
      obsSceneOwners = nextSceneOwners;
    }
    for (let i = 0; i < obsSceneOwners.length; i++) {
      add(obsSceneOwners[i]);
    }
  }

  obsCachedList = list;
  obsCachedAt = now;
  obsCachedPlayer = curPlayer;
  return list;
}

export function checkBulletObstacleIntersection(pStart, pEnd, playerLayer = 0, ignoreObs = null) {
  if (!pStart || !pEnd) return null;

  const dx = pEnd.x - pStart.x;
  const dy = pEnd.y - pStart.y;
  const totalDist = Math.hypot(dx, dy);
  if (totalDist < 0.2) return null;

  const obstacles = getObstaclesList();
  let closestHit = null;
  let minHitDist = Infinity;

  // Compute ray bounding box once before the loop
  const minRayX = Math.min(pStart.x, pEnd.x) - 10.0;
  const maxRayX = Math.max(pStart.x, pEnd.x) + 10.0;
  const minRayY = Math.min(pStart.y, pEnd.y) - 10.0;
  const maxRayY = Math.max(pStart.y, pEnd.y) + 10.0;

  for (const obs of obstacles) {
    if (ignoreObs && obs === ignoreObs) continue;
    if (!isObstacleBulletBlock(obs)) continue;
    if (!isObstacleOnSameLayer(obs, playerLayer)) continue;

    const obsPos = obs.position;
    if (!obsPos) continue;

    // Coarse position pre-filter BEFORE getObstacleHitbox() / toRectangle() transforms!
    const isBld = !!(obs.isBuilding || obs.type === 4);
    const coarsePad = isBld ? 95.0 : 18.0;
    if (obsPos.x < minRayX - coarsePad || obsPos.x > maxRayX + coarsePad || obsPos.y < minRayY - coarsePad || obsPos.y > maxRayY + coarsePad) {
      continue;
    }

    const hitbox = getObstacleHitbox(obs);
    const scale = typeof obs.scale === 'number' ? obs.scale : (typeof obs.definition?.scale === 'number' ? obs.definition.scale : 1);

    if (hitbox) {
      if (hitbox.min && hitbox.max) {
        const bMinX = Math.min(hitbox.min.x, hitbox.max.x);
        const bMaxX = Math.max(hitbox.min.x, hitbox.max.x);
        const bMinY = Math.min(hitbox.min.y, hitbox.max.y);
        const bMaxY = Math.max(hitbox.min.y, hitbox.max.y);
        if (bMaxX < minRayX || bMinX > maxRayX || bMaxY < minRayY || bMinY > maxRayY) {
          continue;
        }
      } else if (typeof hitbox.toRectangle === 'function') {
        try {
          const rect = hitbox.toRectangle();
          if (rect && rect.min && rect.max) {
            const bMinX = Math.min(rect.min.x, rect.max.x);
            const bMaxX = Math.max(rect.min.x, rect.max.x);
            const bMinY = Math.min(rect.min.y, rect.max.y);
            const bMaxY = Math.max(rect.min.y, rect.max.y);
            if (bMaxX < minRayX || bMinX > maxRayX || bMaxY < minRayY || bMinY > maxRayY) {
              continue;
            }
          }
        } catch (_) {}
      }
    }

    const hitRes = checkHitboxLineIntersection(hitbox, pStart, pEnd, obsPos, scale);
    if (!hitRes) continue;

    const hitPoint = hitRes.point;
    let hitNormal = hitRes.normal;

    const hitDist = Math.hypot(hitPoint.x - pStart.x, hitPoint.y - pStart.y);
    if (hitDist > 0.05 && hitDist <= totalDist + 0.01) {
      if (hitDist < minHitDist) {
        minHitDist = hitDist;

        if (hitNormal) {
          const dot = (pEnd.x - pStart.x) * hitNormal.x + (pEnd.y - pStart.y) * hitNormal.y;
          if (dot > 0) {
            hitNormal = { x: -hitNormal.x, y: -hitNormal.y };
          }
        } else {
          const nx = pStart.x - hitPoint.x;
          const ny = pStart.y - hitPoint.y;
          const nl = Math.hypot(nx, ny) || 1;
          hitNormal = { x: nx / nl, y: ny / nl };
        }

        closestHit = {
          obstacle: obs,
          point: hitPoint,
          normal: hitNormal,
          dist: hitDist
        };
      }
    }
  }

  return closestHit;
}
