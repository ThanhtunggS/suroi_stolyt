/**
 * Enemy Gun Sight Simulator (Direct + Ricochet) & Additive Future-Position Auto Evade
 * Strictly separates Manual Auto Evade (General tab) from Bot Auto Evade (All Auto tab).
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { clamp } from '../math/geometry.js';
import { GUN_BALLISTICS, isThrowableItem } from '../data/weapons.js';
import { getPlayerWorldPosition, getEntityKey, movementKeys } from '../core/kinematics.js';
import { canReflectBullets, checkBulletObstacleIntersection } from '../core/obstacles.js';
import { getInputManager } from '../guards.js';

const esLastEvadeSideMap = new Map();
let esManualEvadeWasActive = false;

/**
 * Side-effect-free resolver for an enemy player's equipped firearm ballistics.
 * Never reads local InputManager/DOM HUD and never mutates global state.
 */
function esGetEnemyWeaponData(enemyPlayer) {
  const item = enemyPlayer?.activeItem || enemyPlayer?.activeItemDefinition;
  if (!item) return null;
  if (isThrowableItem(item)) return null;

  const def = item.definition || item;
  if (
    def.defType === 13 || def.defType === 'melee' ||
    def.defType === 10 || def.defType === 'healing' ||
    def.defType === 19 || def.defType === 'throwable'
  ) {
    return null;
  }

  const isGun = (
    def.defType === 9 || def.defType === 'gun' ||
    !!def.ammoType || !!def.ballistics ||
    (typeof def.capacity === 'number' && def.capacity > 0) ||
    typeof def.fireDelay === 'number' || typeof def.reloadTime === 'number'
  );
  if (!isGun) return null;

  const idStr = (def.idString || item.idString || def.name || item.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const db = GUN_BALLISTICS[idStr] || null;

  let speed = 260;
  if (def.ballistics && typeof def.ballistics.speed === 'number') {
    speed = Math.max(50, Math.round(def.ballistics.speed * 1000));
  } else if (item.ballistics && typeof item.ballistics.speed === 'number') {
    speed = Math.max(50, Math.round(item.ballistics.speed * 1000));
  } else if (db && db.speed) {
    speed = db.speed;
  }

  let range = 120;
  if (def.ballistics && typeof def.ballistics.range === 'number') {
    range = def.ballistics.range;
  } else if (item.ballistics && typeof item.ballistics.range === 'number') {
    range = item.ballistics.range;
  } else if (typeof def.range === 'number') {
    range = def.range;
  } else if (typeof item.range === 'number') {
    range = item.range;
  } else if (db && db.range) {
    range = db.range;
  }

  const length = typeof def.length === 'number'
    ? def.length
    : (typeof item.length === 'number' ? item.length : (db ? db.length : 5.0));

  let offset = 0;
  if (typeof def.bulletOffset === 'number') offset = def.bulletOffset;
  else if (typeof item.bulletOffset === 'number') offset = item.bulletOffset;
  else if (db && typeof db.offset === 'number') offset = db.offset;

  return {
    name: def.name || item.name || idStr || 'Gun',
    speed,
    range,
    length,
    offset
  };
}

/**
 * Evaluates closest approach between a bullet ray segment and our simulated future position:
 *   P_me(t) = P_me_now + V_me * t, where t = t0 + s / Vb
 */
function esEvaluateSegmentThreat(segStart, segEnd, t0, speed, localPos, localVel, localLayer, enemyKey, now) {
  const sdx = segEnd.x - segStart.x;
  const sdy = segEnd.y - segStart.y;
  const segLen = Math.hypot(sdx, sdy);
  if (segLen < 0.5) return null;

  const ux = sdx / segLen;
  const uy = sdy / segLen;
  const Vb = Math.max(60, speed || 260);

  const Dx = (localPos.x + localVel.x * t0) - segStart.x;
  const Dy = (localPos.y + localVel.y * t0) - segStart.y;
  const Wx = (localVel.x / Vb) - ux;
  const Wy = (localVel.y / Vb) - uy;
  const wLenSq = Wx * Wx + Wy * Wy;

  const sStar = wLenSq > 1e-9 ? clamp(-(Dx * Wx + Dy * Wy) / wLenSq, 0, segLen) : 0;
  const relX = Dx + Wx * sStar;
  const relY = Dy + Wy * sStar;
  const dMin = Math.hypot(relX, relY);
  const tHit = t0 + sStar / Vb;

  // Player radius is 2.25u -> 3.5u includes safe dodging margin before grazes
  if (sStar <= 0.25 || dMin > 3.5 || tHit > 1.25) return null;

  // Choose perpendicular normal (-uy, ux) pointing away from the incoming bullet ray
  const pLeftX = -uy;
  const pLeftY = ux;
  const sideDot = relX * pLeftX + relY * pLeftY;

  let side = 1;
  if (Math.abs(sideDot) >= 0.35) {
    side = sideDot >= 0 ? 1 : -1;
  } else {
    const prev = esLastEvadeSideMap.get(enemyKey);
    if (prev && now - prev.time < 350) {
      side = prev.side;
    } else {
      const velDot = localVel.x * pLeftX + localVel.y * pLeftY;
      side = velDot >= 0 ? 1 : -1;
    }
  }

  // Flip evade side if blocked by an obstacle/wall and the opposite perpendicular side has more clearance
  const probeDist = 4.2;
  const probeMain = {
    x: localPos.x + pLeftX * side * probeDist,
    y: localPos.y + pLeftY * side * probeDist
  };
  const blkMain = checkBulletObstacleIntersection(localPos, probeMain, localLayer);
  if (blkMain && blkMain.dist < 3.6) {
    const probeOpp = {
      x: localPos.x - pLeftX * side * probeDist,
      y: localPos.y - pLeftY * side * probeDist
    };
    const blkOpp = checkBulletObstacleIntersection(localPos, probeOpp, localLayer);
    const oppDist = blkOpp ? blkOpp.dist : probeDist;
    if (!blkOpp || oppDist > blkMain.dist + 0.6) {
      side = -side;
    }
  }

  esLastEvadeSideMap.set(enemyKey, { side, time: now });

  const evadeX = pLeftX * side;
  const evadeY = pLeftY * side;
  const predictedSelfPos = {
    x: localPos.x + localVel.x * tHit,
    y: localPos.y + localVel.y * tHit
  };
  const hitPointWorld = {
    x: segStart.x + ux * sStar,
    y: segStart.y + uy * sStar
  };
  const urgency = (1 / Math.max(0.08, tHit)) * Math.max(0.2, 1 - dMin / 4.2);

  return {
    dMin,
    tHit,
    urgency,
    evadeX,
    evadeY,
    rayDirX: ux,
    rayDirY: uy,
    predictedSelfPos,
    hitPointWorld,
    segStart,
    segEnd
  };
}

/**
 * Simulates all same-floor enemy firearm sights (direct + optional ricochets) and
 * computes future-position interception (P_me(t) = P_me_now + V_me * t using enemy gun bullet speed)
 * for Auto Evade (both Manual and Bot modes).
 */
export function updateEnemyGunSightsAndAutoEvade() {
  state.enemyGunSights = [];
  state.autoEvadeActive = false;
  state.autoEvadeVector = null;
  state.autoEvadeFuturePos = null;
  state.autoEvadeThreat = null;

  if (!config.enabled || !state.localPlayer) return;

  const manualEvadeEnabled = !config.allAutomatic && !!config.enemyGunSight && !!config.autoEvade;
  const botEvadeEnabled = !!config.allAutomatic && !!config.allAutoAutoEvade;
  const wantSights = !!config.enemyGunSight || botEvadeEnabled;
  if (!wantSights) return;

  const localPos = getPlayerWorldPosition(state.localPlayer);
  if (!localPos) return;

  const localLayer = typeof state.localPlayer.layer === 'number' ? state.localPlayer.layer : 0;
  const rawVx = state.localWorldVel?.vx || 0;
  const rawVy = state.localWorldVel?.vy || 0;
  const vMag = Math.hypot(rawVx, rawVy);
  const vScale = vMag > 45 ? (45 / vMag) : 1;
  const localVel = { x: rawVx * vScale, y: rawVy * vScale };

  const traceRicochet = (!!config.enemyGunSight && !!config.enemyGunSightRicochet) || botEvadeEnabled;
  const now = performance.now();

  for (const [k, rec] of esLastEvadeSideMap) {
    if (now - rec.time > 1500) esLastEvadeSideMap.delete(k);
  }

  let sumEvX = 0;
  let sumEvY = 0;
  let bestThreat = null;

  for (const enemy of state.enemies) {
    if (!enemy || !enemy.player || enemy.isDead || enemy.isDowned || enemy.player.dead || enemy.player.destroyed) continue;
    if (enemy.isSameFloor === false) continue;

    const w = esGetEnemyWeaponData(enemy.player);
    if (!w) continue;

    const ePos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!ePos) continue;

    const rot = (typeof enemy.player.rotation === 'number' && !isNaN(enemy.player.rotation))
      ? enemy.player.rotation
      : enemy.player.container?.rotation;
    if (typeof rot !== 'number' || isNaN(rot)) continue;

    const cosA = Math.cos(rot);
    const sinA = Math.sin(rot);
    const muzzleLen = Math.max(1.8, w.length || 3.0);
    const offset = w.offset || 0;
    const maxRange = Math.max(15, w.range || 120);

    const pMuzzle = {
      x: ePos.x + cosA * muzzleLen - sinA * offset,
      y: ePos.y + sinA * muzzleLen + cosA * offset
    };
    const pRayStart = {
      x: ePos.x + cosA * 0.8 - sinA * offset,
      y: ePos.y + sinA * 0.8 + cosA * offset
    };
    const pEndMax = {
      x: pMuzzle.x + cosA * maxRange,
      y: pMuzzle.y + sinA * maxRange
    };

    const enemyLayer = typeof enemy.layer === 'number' ? enemy.layer : localLayer;
    const hit = checkBulletObstacleIntersection(pRayStart, pEndMax, enemyLayer);
    const primaryEnd = hit ? hit.point : pEndMax;
    const primaryDist = Math.hypot(primaryEnd.x - pMuzzle.x, primaryEnd.y - pMuzzle.y);
    const isReflectiveHit = !!(hit && canReflectBullets(hit.obstacle) && hit.normal);

    const reflectedRays = [];
    if (traceRicochet && isReflectiveHit) {
      let currDir = { x: cosA, y: sinA };
      let currHit = hit;
      let remainingRange = Math.max(15, maxRange - hit.dist);
      let bounceCount = 0;

      while (currHit && canReflectBullets(currHit.obstacle) && currHit.normal && bounceCount < 3 && remainingRange > 1.0) {
        bounceCount++;
        const dot = currDir.x * currHit.normal.x + currDir.y * currHit.normal.y;
        const rx = currDir.x - 2 * dot * currHit.normal.x;
        const ry = currDir.y - 2 * dot * currHit.normal.y;
        const rl = Math.hypot(rx, ry) || 1;
        const nextDir = { x: rx / rl, y: ry / rl };

        const startNudged = {
          x: currHit.point.x + currHit.normal.x * 0.22 + nextDir.x * 0.08,
          y: currHit.point.y + currHit.normal.y * 0.22 + nextDir.y * 0.08
        };
        const endMax = {
          x: startNudged.x + nextDir.x * remainingRange,
          y: startNudged.y + nextDir.y * remainingRange
        };

        const nextHit = checkBulletObstacleIntersection(startNudged, endMax, enemyLayer, null);
        const endPt = nextHit ? nextHit.point : endMax;
        const segDist = Math.hypot(endPt.x - startNudged.x, endPt.y - startNudged.y);
        remainingRange -= segDist;

        reflectedRays.push({
          bounceIndex: bounceCount,
          startWorld: currHit.point,
          endWorld: endPt,
          dir: nextDir,
          distWorld: segDist,
          hitObstacle: nextHit ? nextHit.obstacle : null,
          isReflectiveEnd: !!(nextHit && canReflectBullets(nextHit.obstacle))
        });

        currDir = nextDir;
        currHit = nextHit;
      }
    }

    const eKey = getEntityKey(enemy.player);
    let sightBestThreat = esEvaluateSegmentThreat(
      pMuzzle, primaryEnd, 0, w.speed, localPos, localVel, localLayer, `${eKey}_0`, now
    );

    let accumTime = primaryDist / Math.max(60, w.speed || 260);
    for (let rIdx = 0; rIdx < reflectedRays.length; rIdx++) {
      const seg = reflectedRays[rIdx];
      const rThreat = esEvaluateSegmentThreat(
        seg.startWorld, seg.endWorld, accumTime, w.speed, localPos, localVel, localLayer, `${eKey}_r${rIdx + 1}`, now
      );
      if (rThreat && (!sightBestThreat || rThreat.urgency > sightBestThreat.urgency)) {
        sightBestThreat = rThreat;
      }
      accumTime += seg.distWorld / Math.max(60, w.speed || 260);
    }

    if (sightBestThreat && (manualEvadeEnabled || botEvadeEnabled || config.enemyGunSight)) {
      sumEvX += sightBestThreat.evadeX * sightBestThreat.urgency;
      sumEvY += sightBestThreat.evadeY * sightBestThreat.urgency;
      if (!bestThreat || sightBestThreat.urgency > bestThreat.urgency) {
        bestThreat = {
          enemy,
          dist: sightBestThreat.dMin,
          time: sightBestThreat.tHit,
          urgency: sightBestThreat.urgency,
          rayDir: { x: sightBestThreat.rayDirX, y: sightBestThreat.rayDirY },
          hitPointWorld: sightBestThreat.hitPointWorld,
          predictedSelfPos: sightBestThreat.predictedSelfPos,
          segStart: sightBestThreat.segStart,
          segEnd: sightBestThreat.segEnd
        };
      }
    }

    state.enemyGunSights.push({
      enemy,
      player: enemy.player,
      weaponName: w.name,
      speed: w.speed,
      range: w.range,
      startWorld: pMuzzle,
      endWorld: primaryEnd,
      dir: { x: cosA, y: sinA },
      blocked: !!hit,
      hitPointWorld: hit ? hit.point : null,
      hitObstacle: hit ? hit.obstacle : null,
      isReflectiveHit,
      reflectedRays,
      threatensPlayer: !!sightBestThreat,
      threatDist: sightBestThreat ? sightBestThreat.dMin : Infinity,
      threatTime: sightBestThreat ? sightBestThreat.tHit : Infinity,
      predictedSelfPos: sightBestThreat ? sightBestThreat.predictedSelfPos : null
    });
  }

  const evMag = Math.hypot(sumEvX, sumEvY);
  if (evMag > 1e-6 && bestThreat) {
    state.autoEvadeActive = true;
    state.autoEvadeVector = { x: sumEvX / evMag, y: sumEvY / evMag };
    state.autoEvadeFuturePos = bestThreat.predictedSelfPos;
    state.autoEvadeThreat = bestThreat;
  }
}

function esRestorePhysicalMovement(im) {
  if (!im || !im.movement) return;
  const up = !!movementKeys.up;
  const down = !!movementKeys.down;
  const left = !!movementKeys.left;
  const right = !!movementKeys.right;
  im.movement.up = up;
  im.movement.down = down;
  im.movement.left = left;
  im.movement.right = right;
  im.movement.moving = up || down || left || right;
}

/**
 * Applies additive perpendicular auto-evade ONLY during manual/non-bot play.
 * Never overwrites player's own movement direction — adds perpendicular evasion vector to it.
 */
export function applyManualAutoEvade() {
  const allowManualEvade = config.enabled && !config.allAutomatic && !!config.enemyGunSight && !!config.autoEvade;
  const im = getInputManager();

  if (!allowManualEvade || !state.autoEvadeActive || !state.autoEvadeVector) {
    if (esManualEvadeWasActive) {
      esRestorePhysicalMovement(im);
      esManualEvadeWasActive = false;
    }
    return;
  }

  if (!im || !im.movement) return;

  let bx = (movementKeys.right ? 1 : 0) - (movementKeys.left ? 1 : 0);
  let by = (movementKeys.down ? 1 : 0) - (movementKeys.up ? 1 : 0);
  const bLen = Math.hypot(bx, by);
  if (bLen > 0) {
    bx /= bLen;
    by /= bLen;
  }

  const ev = state.autoEvadeVector;
  let cx = bx + ev.x;
  let cy = by + ev.y;

  // Anti-cancellation guard: if user movement opposes ev, prefer perpendicular user key if safe, else evade vector
  if (bLen > 0 && Math.hypot(cx, cy) < 0.35) {
    const threatDir = state.autoEvadeThreat?.rayDir;
    const perpToBullet = threatDir && Math.abs(bx * threatDir.x + by * threatDir.y) < 0.45;
    if (perpToBullet) {
      cx = bx;
      cy = by;
    } else {
      cx = ev.x;
      cy = ev.y;
    }
  }

  const cLen = Math.hypot(cx, cy) || 1;
  const ux = cx / cLen;
  const uy = cy / cLen;
  const thresh = 0.3827;

  const up = uy < -thresh;
  const down = uy > thresh;
  const left = ux < -thresh;
  const right = ux > thresh;

  im.movement.up = up;
  im.movement.down = down;
  im.movement.left = left;
  im.movement.right = right;
  im.movement.moving = up || down || left || right;
  im.movementAngle = Math.atan2(uy, ux);
  esManualEvadeWasActive = true;
}
