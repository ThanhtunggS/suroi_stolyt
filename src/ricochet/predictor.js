/**
 * Tier 3 & 4: Ricochet Prediction Coordinator (Proximity Culling & Time-Sliced Frame Interpolation)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { getActiveWeaponData } from '../data/weapons.js';
import { getPlayerWorldPosition, getEntityKey } from '../core/kinematics.js';
import { getObstaclesList, canReflectBullets, checkBulletObstacleIntersection, isObstacleOnSameLayer } from '../core/obstacles.js';
import { getReflectiveWallSegments } from './segments.js';
import { solveAnalytical1Bounce, solveAnalytical2Bounce } from './analytical.js';
import { solveTargetedSectorSweep } from './sectorSweep.js';
import { getInputManager } from '../guards.js';
import { normalizeAngle } from '../math/geometry.js';


/**
 * Reflective obstacles within 42m on the player's layer, sorted by distance.
 */
export function getNearbyReflectiveObstacles(localWorldPos, playerLayer) {
  const out = [];
  const maxRefDistSq = 48 * 48;
  for (const obs of getObstaclesList()) {
    if (!obs || obs.dead || obs.destroyed) continue;
    if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
    if (!canReflectBullets(obs)) continue;
    const oPos = obs.position;
    if (!oPos) continue;
    const dSq = (oPos.x - localWorldPos.x) ** 2 + (oPos.y - localWorldPos.y) ** 2;
    if (dSq <= maxRefDistSq) out.push(obs);
  }
  out.sort((a, b) => {
    const da = (a.position.x - localWorldPos.x) ** 2 + (a.position.y - localWorldPos.y) ** 2;
    const db = (b.position.x - localWorldPos.x) ** 2 + (b.position.y - localWorldPos.y) ** 2;
    return da - db;
  });
  return out;
}

/**
 * Muzzle world position for a given aim angle (matches Suroi: rotate(Vec(length, offset), angle)).
 */
export function getMuzzleWorld(localWorldPos, angle, weaponData) {
  const L = Math.max(1.8, weaponData.length || 3.0);
  const off = weaponData.offset || 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: localWorldPos.x + c * L - s * off, y: localWorldPos.y + s * L + c * off };
}

/**
 * Solves a ricochet shot to targetPos. The muzzle position depends on the aim angle itself,
 * so the solution is iterated to a fixed point: the returned angle, when fired from the muzzle
 * AT THAT angle, really passes through the wall hit point (exact aim point, no drift).
 */
export function solveRicochetShot(localWorldPos, targetPos, weaponData, playerLayer, seedAngle, nearbyReflective) {
  if (!nearbyReflective || nearbyReflective.length === 0) return null;
  const maxRange = Math.max(15, weaponData.range || 120);
  let angle = seedAngle;
  let solution = null;
  for (let i = 0; i < 4; i++) {
    const pMuzzle = getMuzzleWorld(localWorldPos, angle, weaponData);
    const walls = getReflectiveWallSegments(nearbyReflective, playerLayer, pMuzzle, 42);
    let sol = solveAnalytical1Bounce(pMuzzle, targetPos, maxRange, playerLayer, angle, walls);
    if (!sol) sol = solveAnalytical2Bounce(pMuzzle, targetPos, maxRange, playerLayer, angle, walls);
    if (!sol) sol = solveTargetedSectorSweep(pMuzzle, targetPos, maxRange, playerLayer, angle, nearbyReflective);
    if (!sol) return null;
    const delta = Math.abs(normalizeAngle(sol.angle - angle));
    solution = sol;
    angle = sol.angle;
    if (delta < 0.0015) break;
  }
  return solution;
}

let lastRicochetSolveTime = 0;
let cachedRicochetRawSolution = null;
let lastRicochetTargetPos = null;
let lastRicochetLocalPos = null;
let lastRicochetTargetKey = null;

export function updateRicochetPrediction() {
  if (!config.ricochetPrediction || !config.enabled || !state.localPlayer) {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
    cachedRicochetRawSolution = null;
    return;
  }

  const weaponData = getActiveWeaponData(state.localPlayer);
  if (weaponData.isMelee || weaponData.isThrowable) {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
    cachedRicochetRawSolution = null;
    return;
  }

  const localWorldPos = getPlayerWorldPosition(state.localPlayer);
  if (!localWorldPos) {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
    return;
  }

  let targetEnemy = state.lockedTarget;
  // Keep ricochet target pinned while mouse hovers the yellow ricochet circle (no target jumping or drift)
  const prevRic = state.ricochetSolution;
  if (!targetEnemy && prevRic?.hitScreen && prevRic?.targetEnemy?.player) {
    const hoverDist = Math.hypot(state.mouseX - prevRic.hitScreen.x, state.mouseY - prevRic.hitScreen.y);
    if (hoverDist <= (prevRic.assistRadiusScreen || 40) * 1.25 || state.isAimingAtRicochet) {
      const prevPlayer = prevRic.targetEnemy.player;
      targetEnemy = state.enemies.find((en) =>
        en && en.player === prevPlayer && !en.player.dead && !en.player.destroyed && en.isSameFloor !== false
      ) || null;
    }
  }
  if (!targetEnemy && state.enemies.length > 0) {
    let minDist = Infinity;
    for (const en of state.enemies) {
      if (!en || en.isSameFloor === false) continue;
      const d = Math.hypot(state.mouseX - en.screenX, state.mouseY - en.screenY);
      if (d < minDist) {
        minDist = d;
        targetEnemy = en;
      }
    }
  }

  if (!targetEnemy || !targetEnemy.player || targetEnemy.player.dead || targetEnemy.player.destroyed || targetEnemy.isSameFloor === false) {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
    cachedRicochetRawSolution = null;
    return;
  }

  const rawTargetPos = getPlayerWorldPosition(targetEnemy.player) || {
    x: localWorldPos.x + (targetEnemy.screenX - window.innerWidth / 2) / (state.pixelsPerWorldUnit || 16),
    y: localWorldPos.y + (targetEnemy.screenY - window.innerHeight / 2) / (state.pixelsPerWorldUnit || 16)
  };
  const targetPos = (config.leadPrediction && targetEnemy.hasLead &&
    typeof targetEnemy.impactWorldX === 'number' && typeof targetEnemy.impactWorldY === 'number')
    ? { x: targetEnemy.impactWorldX, y: targetEnemy.impactWorldY }
    : rawTargetPos;

  // Tier 3: Target Distance Culling (trickshots beyond 65m are impractical)
  const distTarget = Math.hypot(rawTargetPos.x - localWorldPos.x, rawTargetPos.y - localWorldPos.y);
  if (distTarget > 65.0) {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
    cachedRicochetRawSolution = null;
    return;
  }

  const playerLayer = state.localPlayer.layer ?? 0;

  // Tier 3: Direct Line of Sight Check
  // If target is locked and has clear direct LOS, direct aim assist takes precedence
  if (state.lockedTarget) {
    const directHit = checkBulletObstacleIntersection(localWorldPos, rawTargetPos, playerLayer, null);
    if (!directHit) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      cachedRicochetRawSolution = null;
      return;
    }
  }

  // Tier 3: Proximity Culling on Reflective Obstacles
  const nearbyReflective = getNearbyReflectiveObstacles(localWorldPos, playerLayer);

  if (nearbyReflective.length === 0) {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
    cachedRicochetRawSolution = null;
    return;
  }

  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const pixelsPerWorldUnit = state.pixelsPerWorldUnit || (targetEnemy.bodyRadiusScreen ? (targetEnemy.bodyRadiusScreen / 2.25) : 16);
  const targetKey = getEntityKey(targetEnemy.player);
  const now = performance.now();

  // Tier 4: Time-Slicing & Frame Interpolation (re-use cached world solution at 60-144 FPS)
  const dt = now - lastRicochetSolveTime;
  const dTargetMoved = lastRicochetTargetPos ? Math.hypot(targetPos.x - lastRicochetTargetPos.x, targetPos.y - lastRicochetTargetPos.y) : 999;
  const dPlayerMoved = lastRicochetLocalPos ? Math.hypot(localWorldPos.x - lastRicochetLocalPos.x, localWorldPos.y - lastRicochetLocalPos.y) : 999;
  const canUseCache = cachedRicochetRawSolution &&
    targetKey === lastRicochetTargetKey &&
    dt < 80 &&
    dTargetMoved < 0.8 &&
    dPlayerMoved < 0.8;

  let solution = cachedRicochetRawSolution;

  if (!canUseCache) {
    let currentAimAngle;
    if (prevRic && prevRic.targetEnemy?.player === targetEnemy.player && typeof prevRic.aimAngle === 'number') {
      currentAimAngle = prevRic.aimAngle;
    } else if ((config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse) && typeof state.assistedAngle === 'number') {
      currentAimAngle = state.assistedAngle;
    } else {
      const im = getInputManager();
      if (im && typeof im.rotation === 'number' && !isNaN(im.rotation)) {
        currentAimAngle = im.rotation;
      } else if (state.localPlayer?.container && typeof state.localPlayer.container.rotation === 'number' && !isNaN(state.localPlayer.container.rotation)) {
        currentAimAngle = state.localPlayer.container.rotation;
      } else {
        currentAimAngle = Math.atan2(state.mouseY - cy, state.mouseX - cx);
      }
    }

    solution = solveRicochetShot(localWorldPos, targetPos, weaponData, playerLayer, currentAimAngle, nearbyReflective);

    cachedRicochetRawSolution = solution;
    lastRicochetSolveTime = now;
    lastRicochetTargetPos = { x: targetPos.x, y: targetPos.y };
    lastRicochetLocalPos = { x: localWorldPos.x, y: localWorldPos.y };
    lastRicochetTargetKey = targetKey;
  }

  if (solution && solution.pointsWorld && solution.pointsWorld.length > 1) {
    // Exact camera world-to-screen projection (accurate at all scope zoom levels 1x..15x)
    const parent = state.localPlayer?.container && !state.localPlayer.container.destroyed
      ? state.localPlayer.container.parent
      : null;
    const projectPt = (pt) => {
      if (parent && typeof parent.toGlobal === 'function') {
        try {
          const g = parent.toGlobal({ x: pt.x * 20, y: pt.y * 20 });
          if (g && !isNaN(g.x) && !isNaN(g.y)) return { x: g.x, y: g.y };
        } catch (_) {}
      }
      return {
        x: cx + (pt.x - localWorldPos.x) * pixelsPerWorldUnit,
        y: cy + (pt.y - localWorldPos.y) * pixelsPerWorldUnit
      };
    };

    const initialWallHit = solution.pointsWorld[1];
    const hitScreen = projectPt(initialWallHit);
    const pointsScreen = solution.pointsWorld.map(projectPt);

    const assistRadiusScreen = targetEnemy.assistRadiusScreen || (targetEnemy.bodyRadiusScreen * (config.zoneScale || 1.5));

    state.ricochetSolution = {
      aimAngle: solution.angle,
      bounceCount: solution.bounces,
      pointsWorld: solution.pointsWorld,
      pointsScreen,
      hitScreen,
      assistRadiusScreen,
      targetEnemy
    };
  } else {
    state.ricochetSolution = null;
    state.isAimingAtRicochet = false;
  }
}
