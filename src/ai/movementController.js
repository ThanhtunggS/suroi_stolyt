/**
 * All Automatic — Phase 3 (Layers B & C): Independent Movement Controller
 * Exclusively owns bot leg steering: consumes a single MovementOrder from tourPlanner.js,
 * executes A* / stair transitions / tactical strafe / retreat / Melee Assist pursuit,
 * and delegates final WASD + additive Auto Evade output to navigator.js.
 *
 * Strictly NEVER fires guns, reloads, loots items, or triggers consumables.
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { clamp, normalizeAngle } from '../math/geometry.js';
import { getObstacleHitbox, checkHitboxLineIntersection } from '../math/hitboxes.js';
import { getPlayerWorldPosition, getEntityKey } from '../core/kinematics.js';
import {
  isObstacleOnSameLayer,
  getClosestPointOnObstacle,
  checkBulletObstacleIntersection
} from '../core/obstacles.js';
import { wmMarkUnreachable } from './worldMemory.js';
import {
  navResetState,
  navTryAutoOpenNearbyDoor,
  navPlanMovement,
  navApplyBotMovement,
  navReleaseBotMovement
} from './navigator.js';

let mcStrafeDir = 1;
let mcNextStrafeFlip = 0;
let mcJukeDir = 1;
let mcNextJukeFlip = 0;
let mcUsingMeleeAssistThisTick = false;

export function mcStopMeleeAssistPursuit() {
  try {
    const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
    if (meleeApi && meleeApi.isPursuing && typeof meleeApi.stopPursuit === 'function') {
      meleeApi.stopPursuit();
    }
  } catch (_) {}
}

export function mcResetState() {
  mcStrafeDir = 1;
  mcNextStrafeFlip = 0;
  mcJukeDir = 1;
  mcNextJukeFlip = 0;
  mcUsingMeleeAssistThisTick = false;
  mcStopMeleeAssistPursuit();
}

export function mcDisengage(im) {
  mcResetState();
  navReleaseBotMovement(im);
  navResetState();
}

export function mcHasWalkObstacleBetween(pStart, pEnd, playerLayer, obstacles, buildings) {
  if (!pStart || !pEnd) return false;
  if (checkBulletObstacleIntersection(pStart, pEnd, playerLayer)) return true;

  const minX = Math.min(pStart.x, pEnd.x) - 6;
  const maxX = Math.max(pStart.x, pEnd.x) + 6;
  const minY = Math.min(pStart.y, pEnd.y) - 6;
  const maxY = Math.max(pStart.y, pEnd.y) + 6;

  if (Array.isArray(obstacles)) {
    for (const obs of obstacles) {
      if (!obs || obs.destroyed || obs.isBuilding || obs.type === 4) continue;
      const def = obs.definition;
      if (obs.dead && !def?.isWindow) continue;
      if (def?.noCollisions || def?.isStair) continue;
      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
      const pos = obs.position;
      if (!pos || pos.x < minX || pos.x > maxX || pos.y < minY || pos.y > maxY) continue;
      const hb = getObstacleHitbox(obs);
      if (!hb) continue;
      if (checkHitboxLineIntersection(hb, pStart, pEnd, pos, obs.scale || 1)) return true;
    }
  }

  if (Array.isArray(buildings)) {
    for (const b of buildings) {
      if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
      if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
      if (checkHitboxLineIntersection(b.hitbox, pStart, pEnd, b.position, 1)) return true;
    }
  }
  return false;
}

function mcRunAStarMove(ctx, goalPos, goalKey, goalLayer, ignoreGoalObs, wantsMove) {
  navTryAutoOpenNearbyDoor(ctx.localPos, null, ctx.obstacles, ctx.sense.playerLayer, ctx.im, ctx.now);
  if (!wantsMove || !goalPos) {
    state.allAutoPathPoints = [];
    navApplyBotMovement(ctx.im, 0, false, ctx.now);
    return { angle: null, breachObstacle: null, unreachable: false, stuckTargetAbort: false, isStairTransition: false };
  }

  const nav = navPlanMovement(
    ctx.localPos,
    goalPos,
    goalKey,
    goalLayer,
    ignoreGoalObs,
    ctx.buildings,
    ctx.obstacles,
    ctx.hazards,
    ctx.sense,
    ctx.sense.playerLayer,
    true,
    ctx.now
  );

  if (nav.stuckTargetAbort && goalKey) {
    wmMarkUnreachable(goalKey, ctx.now, 18000);
  }
  navTryAutoOpenNearbyDoor(ctx.localPos, nav.angle, ctx.obstacles, ctx.sense.playerLayer, ctx.im, ctx.now);
  let shouldMoveNow = true;
  if (nav.breachObstacle && !ctx.sense.isReloading && !ctx.sense.isHealing) {
    const bSurf = getClosestPointOnObstacle(nav.breachObstacle, ctx.localPos);
    const stopBreachDist = Math.max(0.8, (ctx.sense.melee?.offsetDist || 2.5) + (ctx.sense.melee?.radius || 1.2) - 0.55);
    if (bSurf && bSurf.dist <= stopBreachDist) {
      shouldMoveNow = false;
    }
  }
  navApplyBotMovement(ctx.im, nav.angle, shouldMoveNow, ctx.now);
  return nav;
}

function mcExecuteMeleePursuit(ctx, stop) {
  const targetEnemy = stop.enemy;
  const targetPos = stop.pos;
  const targetLayer = typeof stop.layer === 'number' ? stop.layer : ctx.sense.playerLayer;
  const sameFloor = stop.isSameFloor !== false;
  const curDist = Math.hypot(targetPos.x - ctx.localPos.x, targetPos.y - ctx.localPos.y);

  const item = ctx.player?.activeItem;
  const hitDelay = typeof item?.hitDelay === 'number'
    ? item.hitDelay
    : (typeof item?.definition?.hitDelay === 'number' ? item.definition.hitDelay : 50);
  const leadDt = (hitDelay + 35) / 1000;
  const localVel = state.localWorldVel || { vx: 0, vy: 0 };
  const enemyVel = targetEnemy?.enemyWorldVel || { vx: 0, vy: 0 };
  const predDx = (targetPos.x + (enemyVel.vx || 0) * leadDt) - (ctx.localPos.x + (localVel.vx || 0) * leadDt);
  const predDy = (targetPos.y + (enemyVel.vy || 0) * leadDt) - (ctx.localPos.y + (localVel.vy || 0) * leadDt);
  let meleeAngle = normalizeAngle(Math.atan2(predDy, predDx) - ctx.sense.melee.offsetAngle);
  const meleeReach = ctx.sense.melee.offsetDist + ctx.sense.melee.radius + 2.65;

  const walkBlocked = sameFloor
    ? mcHasWalkObstacleBetween(ctx.localPos, targetPos, ctx.sense.playerLayer, ctx.obstacles, ctx.buildings)
    : true;

  if (sameFloor && !walkBlocked && curDist <= 22 && targetEnemy?.player) {
    const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
    if (meleeApi && typeof meleeApi.startPursuit === 'function') {
      if (meleeApi.config && !meleeApi.config.enabled) meleeApi.config.enabled = true;
      if (!meleeApi.isPursuing || meleeApi.targetPlayer !== targetEnemy.player) {
        meleeApi.startPursuit(targetEnemy.player);
      }
      // ONLY hand over steering if Melee Assist ACTUALLY latched (startPursuit rejects while server is still switching from gun -> slot 2!)
      if (meleeApi.isPursuing && meleeApi.targetPlayer === targetEnemy.player) {
        mcUsingMeleeAssistThisTick = true;
        if (typeof meleeApi.optimalMeleeAngle === 'number') {
          meleeAngle = meleeApi.optimalMeleeAngle;
        }
        state.allAutoPathPoints = [{ x: ctx.localPos.x, y: ctx.localPos.y }, { x: targetPos.x, y: targetPos.y }];
        return {
          navAngle: Math.atan2(predDy, predDx),
          breachObstacle: null,
          unreachable: false,
          usingMeleeAssist: true,
          meleeAngle,
          meleeDist: curDist,
          meleeReach,
          containerSurfDist: 999,
          containerSurfAngle: 0,
          containerWallBetween: true
        };
      }
    }

    // Immediate zero-stall pursuit fallback (used during gun->melee switch ping & in headless mode)
    const chaseAngle = Math.atan2(predDy, predDx);
    navApplyBotMovement(ctx.im, chaseAngle, curDist > 0.1, ctx.now);
    state.allAutoPathPoints = [{ x: ctx.localPos.x, y: ctx.localPos.y }, { x: targetPos.x, y: targetPos.y }];
    return {
      navAngle: chaseAngle,
      breachObstacle: null,
      unreachable: false,
      usingMeleeAssist: false,
      meleeAngle,
      meleeDist: curDist,
      meleeReach,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  }

  mcStopMeleeAssistPursuit();
  const nav = mcRunAStarMove(ctx, targetPos, stop.key, targetLayer, null, true);
  return {
    navAngle: !sameFloor && nav.angle !== null ? nav.angle : meleeAngle,
    breachObstacle: nav.breachObstacle,
    unreachable: !!nav.unreachable,
    usingMeleeAssist: false,
    meleeAngle,
    meleeDist: sameFloor ? curDist : 999,
    meleeReach,
    containerSurfDist: 999,
    containerSurfAngle: 0,
    containerWallBetween: true
  };
}

/**
 * Executes a single MovementOrder emitted by tourPlanner.js.
 */
export function mcExecuteMovementOrder(order, ctx, combatInfo) {
  mcUsingMeleeAssistThisTick = false;

  // Highest executive override: Melee Override (< 0.5m .. > 0.8m) takes direct leg control (unless Gun Only)
  if (!config.allAutoGunOnly && combatInfo?.meleeOverrideActive && combatInfo.meleeTargetEnemy) {
    const mEnemy = combatInfo.meleeTargetEnemy;
    const ep = mEnemy.enemyWorldPos || getPlayerWorldPosition(mEnemy.player);
    if (ep) {
      const sameFloor = mEnemy.isSameFloor !== false;
      const eLayer = typeof mEnemy.player?.layer === 'number' ? mEnemy.player.layer : (mEnemy.layer ?? ctx.sense.playerLayer);
      state.allAutoModeLabel = sameFloor ? 'MELEE' : 'STAIRS';
      state.allAutoGoalPos = ep;
      state.allAutoGoalLabel = sameFloor ? 'MELEE < 0.5m' : 'STAIRS MELEE';
      const syntheticStop = {
        enemy: mEnemy,
        pos: ep,
        layer: eLayer,
        isSameFloor: sameFloor,
        key: `melee_${getEntityKey(mEnemy.player)}`
      };
      const meleeRes = mcExecuteMeleePursuit(ctx, syntheticStop);
      if (!mcUsingMeleeAssistThisTick) mcStopMeleeAssistPursuit();
      return meleeRes;
    }
  }

  const stop = order?.activeStop;
  if (!stop || !stop.pos) {
    mcStopMeleeAssistPursuit();
    state.allAutoModeLabel = 'IDLE';
    state.allAutoGoalPos = null;
    state.allAutoGoalLabel = '';
    state.allAutoPathPoints = [];
    navApplyBotMovement(ctx.im, 0, false, ctx.now);
    return {
      navAngle: null,
      breachObstacle: null,
      unreachable: false,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  }

  state.allAutoModeLabel = order.modeLabel || 'IDLE';
  state.allAutoGoalLabel = order.goalLabel || '';
  state.allAutoGoalPos = stop.pos;

  let result = null;

  if (stop.cat === 'CAT_14') {
    const nav = mcRunAStarMove(ctx, stop.pos, 'dodge', ctx.sense.playerLayer, null, true);
    result = {
      navAngle: nav.angle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  } else if (stop.cat === 'CAT_13') {
    const nav = mcRunAStarMove(ctx, stop.pos, 'gas', 0, null, true);
    result = {
      navAngle: nav.angle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  } else if (stop.cat === 'CAT_12' || stop.cat === 'CAT_16') {
    // Pure retreat / out-of-ammo retreat movement (NEVER triggers healing consumables)
    state.allAutoCoverPos = stop.coverPos || null;
    const tPos = stop.threatPos;
    const exposed = tPos ? !checkBulletObstacleIntersection(tPos, ctx.localPos, ctx.sense.playerLayer) : false;
    const distGoal = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
    const wantsMove = distGoal > 2.2;

    let moveGoal = stop.pos;
    if (wantsMove && exposed && stop.coverPos) {
      if (ctx.now >= mcNextJukeFlip) {
        mcJukeDir = -mcJukeDir;
        mcNextJukeFlip = ctx.now + 350 + Math.random() * 250;
      }
      const ang = Math.atan2(stop.pos.y - ctx.localPos.y, stop.pos.x - ctx.localPos.x) + mcJukeDir * 0.42;
      moveGoal = {
        x: clamp(ctx.localPos.x + Math.cos(ang) * 12, 18, ctx.sense.map.mapWidth - 18),
        y: clamp(ctx.localPos.y + Math.sin(ang) * 12, 18, ctx.sense.map.mapHeight - 18)
      };
    }
    state.allAutoGoalPos = moveGoal;
    const nav = mcRunAStarMove(ctx, moveGoal, stop.cat === 'CAT_16' ? 'out_of_ammo_retreat' : 'retreat', ctx.sense.playerLayer, null, wantsMove);
    result = {
      navAngle: nav.angle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  } else if (stop.cat === 'CAT_11') {
    let moveTarget = stop.pos;
    let moveLayer = stop.layer;
    const dist = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
    const bestGun = combatInfo?.bestGun;
    const hasClearLine = !!(combatInfo?.chosenLine && combatInfo.chosenLine.player === stop.enemy?.player);

    if (!stop.isCriticalKill && hasClearLine && stop.isSameFloor !== false && bestGun && dist <= bestGun.range * 0.92) {
      if (ctx.now >= mcNextStrafeFlip) {
        mcStrafeDir = -mcStrafeDir;
        mcNextStrafeFlip = ctx.now + 700 + Math.random() * 450;
      }
      const toTargetAng = Math.atan2(stop.pos.y - ctx.localPos.y, stop.pos.x - ctx.localPos.x);
      const tangentAng = toTargetAng + mcStrafeDir * (Math.PI * 0.5);
      let radialBias = 0;
      if (dist < bestGun.minIdealDist) radialBias = -0.65;
      else if (dist > bestGun.maxIdealDist) radialBias = 0.65;
      const strafeAng = Math.atan2(
        Math.sin(tangentAng) + Math.sin(toTargetAng) * radialBias,
        Math.cos(tangentAng) + Math.cos(toTargetAng) * radialBias
      );
      moveTarget = {
        x: clamp(ctx.localPos.x + Math.cos(strafeAng) * 14, 18, ctx.sense.map.mapWidth - 18),
        y: clamp(ctx.localPos.y + Math.sin(strafeAng) * 14, 18, ctx.sense.map.mapHeight - 18)
      };
      moveLayer = ctx.sense.playerLayer;
    }

    const nav = mcRunAStarMove(ctx, moveTarget, stop.key, moveLayer, null, true);
    result = {
      navAngle: nav.angle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  } else if (stop.kind === 'loot') {
    const diffFloor = typeof stop.layer === 'number' && stop.layer !== ctx.sense.playerLayer;
    const dist = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
    const nav = mcRunAStarMove(ctx, stop.pos, stop.key, stop.layer, null, diffFloor || dist > 1.7);
    if (nav.unreachable) wmMarkUnreachable(stop.key, ctx.now, 18000);
    result = {
      navAngle: nav.angle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  } else if (stop.kind === 'container') {
    const obs = stop.obsRef;
    const diffFloor = typeof stop.layer === 'number' && stop.layer !== ctx.sense.playerLayer;
    const surf = obs ? getClosestPointOnObstacle(obs, ctx.localPos) : null;
    const surfPt = surf || { x: stop.pos.x, y: stop.pos.y, dist: Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y) };
    const wallBetween = diffFloor ? true : !!checkBulletObstacleIntersection(ctx.localPos, stop.pos, ctx.sense.playerLayer, obs);
    const navTarget = (diffFloor || wallBetween) ? stop.pos : { x: surfPt.x, y: surfPt.y };
    const stopDist = stop.isUnlockingAirdrop
      ? 2.6
      : (stop.requiresInteract ? 2.2 : Math.max(0.8, ctx.sense.melee.offsetDist + ctx.sense.melee.radius - 1.15));
    const wantsMove = diffFloor || wallBetween || surfPt.dist > stopDist;

    state.allAutoGoalPos = diffFloor ? stop.pos : { x: surfPt.x, y: surfPt.y };
    const nav = mcRunAStarMove(ctx, navTarget, stop.key, stop.layer, diffFloor ? null : obs, wantsMove);
    if (nav.unreachable) wmMarkUnreachable(stop.key, ctx.now, 18000);

    const surfAng = normalizeAngle(Math.atan2(surfPt.y - ctx.localPos.y, surfPt.x - ctx.localPos.x) - ctx.sense.melee.offsetAngle);
    result = {
      navAngle: nav.angle,
      breachObstacle: (nav.breachObstacle && nav.breachObstacle !== obs) ? nav.breachObstacle : null,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: wallBetween ? 999 : surfPt.dist,
      containerSurfAngle: surfAng,
      containerWallBetween: wallBetween
    };
  } else {
    // CAT_15 Exploration / Safe Zone Patrol
    const nav = mcRunAStarMove(ctx, stop.pos, stop.key, stop.layer, null, true);
    if (nav.unreachable) wmMarkUnreachable(stop.key, ctx.now, 20000);
    result = {
      navAngle: nav.angle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle: 0,
      meleeDist: 999,
      meleeReach: 6.6,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  }

  if (!mcUsingMeleeAssistThisTick) {
    mcStopMeleeAssistPursuit();
  }
  return result;
}
