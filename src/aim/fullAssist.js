/**
 * Full Assist Engine (aim + fire automation)
 *
 * For EVERY scanned enemy:
 *   1. Compute the predicted (lead) impact point using the existing ballistic intercept data.
 *   2. Build a bullet line from the gun muzzle to that predicted point.
 *   3. Test the line against obstacles (same collision engine as bullet trajectory preview).
 *
 * Among enemies whose bullet line is CLEAR and in weapon range, one is picked as the target.
 * The controller (aim/controller.js) rotates the player toward the line angle using the
 * user-configured rotation speed; once the bullet path actually hits the predicted point,
 * this module fires: hold-attack for full-auto guns, rapid clicks for the rest (snipers etc.).
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';
import { getActiveWeaponData, isMeleeWeapon, isThrowableItem } from '../data/weapons.js';
import { getPlayerWorldPosition, getEntityKey } from '../core/kinematics.js';
import { checkBulletObstacleIntersection } from '../core/obstacles.js';
import { getNearbyReflectiveObstacles, getMuzzleWorld, solveRicochetShot } from '../ricochet/predictor.js';
import { evaluateRicochetAngle2Bounce } from '../ricochet/sectorSweep.js';
import { checkRayBulletHit, executeAutoFire, disengageAutoFire, isGunReadyToFire } from './autoFire.js';

const BODY_RADIUS = 2.25;
const FULL_ASSIST_RESUME_DELAY_MS = 2000; // auto aim/fire resumes after 2s without mouse movement

const RICOCHET_MAX_TARGET_DIST = 55;   // same culling as the ricochet predictor
const RICOCHET_CACHE_MS = 100;
const ricochetCache = new Map();        // enemyKey -> { t, enemyPos, localPos, sol }

/**
 * Ricochet line for an enemy with no direct shot. The enemy position is led by the TOTAL bullet
 * path length (muzzle -> wall(s) -> enemy), refined over two iterations.
 */
function buildRicochetLine(enemy, localPos, weapon, playerLayer, nearbyReflective, now) {
  const enemyPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
  if (!enemyPos || !nearbyReflective.length) return null;
  const maxRicDist = Math.min(75, Math.max(55, (weapon.range || 120) * 0.85));
  if (Math.hypot(enemyPos.x - localPos.x, enemyPos.y - localPos.y) > maxRicDist) return null;

  const key = getEntityKey(enemy.player);
  const cached = ricochetCache.get(key);
  let sol;
  if (cached && now - cached.t < RICOCHET_CACHE_MS &&
      Math.hypot(enemyPos.x - cached.enemyPos.x, enemyPos.y - cached.enemyPos.y) < 0.8 &&
      Math.hypot(localPos.x - cached.localPos.x, localPos.y - cached.localPos.y) < 0.8) {
    sol = cached.sol;
  } else {
    const vel = enemy.enemyWorldVel || { vx: 0, vy: 0 };
    const Vb = Math.max(80, weapon.speed || 200);
    const seed = typeof state.assistedAngle === 'number' ? state.assistedAngle : 0;
    let targetPos = { x: enemyPos.x, y: enemyPos.y };
    sol = null;
    for (let i = 0; i < 2; i++) {
      const s = solveRicochetShot(localPos, targetPos, weapon, playerLayer, sol ? sol.angle : seed, nearbyReflective);
      if (!s) { sol = i === 0 ? null : sol; break; }
      sol = s;
      if (!config.leadPrediction) break;
      let len = 0;
      for (let k = 1; k < s.pointsWorld.length; k++) {
        len += Math.hypot(s.pointsWorld[k].x - s.pointsWorld[k - 1].x, s.pointsWorld[k].y - s.pointsWorld[k - 1].y);
      }
      const t = len / Vb;
      targetPos = { x: enemyPos.x + (vel.vx || 0) * t, y: enemyPos.y + (vel.vy || 0) * t };
    }
    ricochetCache.set(key, { t: now, enemyPos: { x: enemyPos.x, y: enemyPos.y }, localPos: { x: localPos.x, y: localPos.y }, sol });
    if (sol) sol = Object.assign({}, sol, { leadTarget: targetPos });
    ricochetCache.get(key).sol = sol;
  }
  if (!sol) return null;

  const pts = sol.pointsWorld;
  return {
    enemy,
    player: enemy.player,
    angle: sol.angle,
    start: pts[0],
    target: pts[pts.length - 1],
    end: pts[pts.length - 1],
    pointsWorld: pts,
    leadTarget: sol.leadTarget || enemyPos,
    dist: Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y),
    inRange: true,
    blocked: false,
    isRicochet: true,
    clear: true,
    hasLead: !!config.leadPrediction
  };
}

function resetFullAssistState() {
  if (state.fullAssistFiring) {
    state.fullAssistFiring = false;
    disengageAutoFire();
  }
  state.fullAssistLines = [];
  state.fullAssistTarget = null;
  state.fullAssistLine = null;
}

/**
 * Builds the bullet line from the muzzle to the predicted point of one enemy.
 */
function buildEnemyLine(enemy, localPos, weapon, playerLayer) {
  const enemyPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
  if (!enemyPos) return null;

  if (enemy.isSameFloor === false) {
    const dist = Math.hypot(enemyPos.x - localPos.x, enemyPos.y - localPos.y);
    return {
      enemy,
      player: enemy.player,
      angle: Math.atan2(enemyPos.y - localPos.y, enemyPos.x - localPos.x),
      start: { x: localPos.x, y: localPos.y },
      target: { x: enemyPos.x, y: enemyPos.y },
      end: { x: enemyPos.x, y: enemyPos.y },
      dist,
      inRange: false,
      blocked: true,
      diffLayer: true,
      clear: false,
      hasLead: false
    };
  }

  const useLead = config.leadPrediction && enemy.hasLead &&
    typeof enemy.impactWorldX === 'number' && typeof enemy.impactWorldY === 'number' &&
    typeof enemy.predictedAimAngle === 'number';

  const target = useLead ? { x: enemy.impactWorldX, y: enemy.impactWorldY } : { x: enemyPos.x, y: enemyPos.y };
  let angle = useLead ? enemy.predictedAimAngle : enemy.directAimAngle;
  if (typeof angle !== 'number' || isNaN(angle)) {
    angle = Math.atan2(target.y - localPos.y, target.x - localPos.x);
  }

  const offset = weapon.offset || 0;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const start = {
    x: localPos.x + cosA * 0.8 - sinA * offset,
    y: localPos.y + sinA * 0.8 + cosA * offset
  };
  const dist = Math.hypot(target.x - start.x, target.y - start.y);
  const end = { x: start.x + cosA * dist, y: start.y + sinA * dist };

  const maxRange = weapon.range || 120;
  const inRange = Math.hypot(target.x - localPos.x, target.y - localPos.y) <= maxRange;

  const hit = checkBulletObstacleIntersection(start, end, playerLayer);
  const blocked = !!(hit && hit.dist < dist - 1.2);

  return {
    enemy,
    player: enemy.player,
    angle,
    start,
    target,
    end: blocked ? hit.point : end,
    dist,
    inRange,
    blocked,
    clear: inRange && !blocked,
    hasLead: !!useLead
  };
}

export function computeAllEnemyBulletLines(localPos, weapon, playerLayer, now = performance.now()) {
  const lines = [];
  let nearbyReflective = null;
  for (const enemy of state.enemies) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
    let line = buildEnemyLine(enemy, localPos, weapon, playerLayer);
    if (line && line.blocked && !line.diffLayer && config.ricochetPrediction) {
      if (!nearbyReflective) nearbyReflective = getNearbyReflectiveObstacles(localPos, playerLayer);
      const ric = buildRicochetLine(enemy, localPos, weapon, playerLayer, nearbyReflective, now);
      if (ric) line = ric;
    }
    if (line) lines.push(line);
  }
  if (ricochetCache.size > 64) ricochetCache.clear();
  return lines;
}

export function isBulletLineAlignedAndClear(chosen, curAngle, localPos, weapon, playerLayer) {
  if (!chosen) return false;
  const diff = Math.abs(normalizeAngle(curAngle - chosen.angle));
  const tol = Math.max(0.02, Math.asin(Math.min(0.95, BODY_RADIUS * 0.7 / Math.max(BODY_RADIUS + 0.1, chosen.dist))));

  let aligned = diff <= tol;
  if (chosen.isRicochet) {
    const pm = getMuzzleWorld(localPos, curAngle, weapon);
    const maxRange = Math.max(15, weapon.range || 120);
    aligned = diff <= 0.015 ||
      !!evaluateRicochetAngle2Bounce(curAngle, pm, chosen.leadTarget, maxRange, playerLayer);
    if (aligned && diff > 0.035) aligned = false;
    return aligned;
  }

  if (!aligned) {
    const rc = checkRayBulletHit(localPos, state.localWorldVel, chosen.enemy, weapon, curAngle);
    aligned = !!(rc && rc.isHit);
  }
  if (!aligned) return false;

  const offset = weapon.offset || 0;
  const cosA = Math.cos(curAngle);
  const sinA = Math.sin(curAngle);
  const s = { x: localPos.x + cosA * 0.8 - sinA * offset, y: localPos.y + sinA * 0.8 + cosA * offset };
  const e = { x: s.x + cosA * chosen.dist, y: s.y + sinA * chosen.dist };
  const h = checkBulletObstacleIntersection(s, e, playerLayer);
  return !(h && h.dist < chosen.dist - 1.2);
}

export function updateFullAssistTargeting() {
  const player = state.localPlayer;
  if (!config.enabled || !config.fullAssist || !player || player.dead || player.destroyed ||
      isMeleeWeapon(player) || isThrowableItem(player.activeItem)) {
    if (state.fullAssistFiring) {
      state.fullAssistFiring = false;
      disengageAutoFire();
    }
    if (!config.allAutomatic) {
      state.fullAssistLines = [];
    }
    state.fullAssistTarget = null;
    state.fullAssistLine = null;
    return;
  }

  const localPos = getPlayerWorldPosition(player);
  if (!localPos) {
    resetFullAssistState();
    return;
  }
  const weapon = getActiveWeaponData(player);
  const playerLayer = typeof player.layer === 'number' ? player.layer : 0;

  // 1. Line to EVERY scanned enemy
  const lines = computeAllEnemyBulletLines(localPos, weapon, playerLayer, performance.now());
  state.fullAssistLines = lines;

  // 1b. User is moving the mouse: hand control back for FULL_ASSIST_RESUME_DELAY_MS
  if (performance.now() - state.lastUserMouseMoveTime < FULL_ASSIST_RESUME_DELAY_MS) {
    state.fullAssistTarget = null;
    state.fullAssistLine = null;
    if (state.fullAssistFiring) {
      state.fullAssistFiring = false;
      disengageAutoFire();
    }
    return;
  }

  // 2. Pick target among clear lines (sticky on previous target to avoid flicker)
  // Direct shots take precedence; ricochet lines are used only when no direct shot exists
  const clearLines = lines.filter((l) => l.clear);
  const directLines = clearLines.filter((l) => !l.isRicochet);
  const candidates = directLines.length ? directLines : clearLines;
  let chosen = null;
  const prev = state.fullAssistLine;
  if (prev) chosen = candidates.find((l) => l.player === prev.player) || null;
  if (!chosen && candidates.length) {
    const cur = typeof state.assistedAngle === 'number' ? state.assistedAngle : 0;
    let best = Infinity;
    for (const l of candidates) {
      const score = Math.abs(normalizeAngle(l.angle - cur)) * 40 + l.dist; // angle first, distance as tiebreak
      if (score < best) { best = score; chosen = l; }
    }
  }
  state.fullAssistLine = chosen;
  state.fullAssistTarget = chosen ? chosen.enemy : null;

  if (!chosen && state.fullAssistFiring) {
    state.fullAssistFiring = false;
    disengageAutoFire();
  }
}

export function updateFullAssistFiring() {
  const player = state.localPlayer;
  const chosen = state.fullAssistLine;
  if (!config.enabled || !config.fullAssist || !player || player.dead || player.destroyed ||
      !chosen || isMeleeWeapon(player) || isThrowableItem(player.activeItem)) {
    if (state.fullAssistFiring) {
      state.fullAssistFiring = false;
      disengageAutoFire();
    }
    return;
  }

  const localPos = getPlayerWorldPosition(player);
  if (!localPos) return;
  const weapon = getActiveWeaponData(player);
  const playerLayer = typeof player.layer === 'number' ? player.layer : 0;

  // 3. Fire only when the CURRENT bullet path (after rotation) really reaches the predicted point
  const curAngle = typeof state.assistedAngle === 'number' ? state.assistedAngle : chosen.angle;
  const ready = isBulletLineAlignedAndClear(chosen, curAngle, localPos, weapon, playerLayer);

  if (ready && isGunReadyToFire(player)) {
    executeAutoFire(player, weapon);
    state.fullAssistFiring = true;
  } else if (state.fullAssistFiring) {
    state.fullAssistFiring = false;
    disengageAutoFire();
  }
}

export function updateFullAssist() {
  updateFullAssistTargeting();
  updateFullAssistFiring();
}
