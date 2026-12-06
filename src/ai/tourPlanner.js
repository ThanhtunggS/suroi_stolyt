/**
 * All Automatic — Phase 3 (Layer A): Short-Horizon Multi-Goal Tour Planner
 * Solves exact Tiny-K permutations (k <= 3) to visit high-value nearby stops (e.g. Vest -> Gun -> Enemy)
 * with minimal detour distance, and emits a clean MovementOrder contract to movementController.js.
 */
import { state } from '../core/state.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { getClosestPointOnObstacle, canMeleeBreakObstacle, checkBulletObstacleIntersection } from '../core/obstacles.js';
import { wmIsUnreachable, wmMarkUnreachable, wmMarkVisited, wmGetObjectPos, wmIsBuildingEscapeActive } from './worldMemory.js';
import { pmEvaluateGroundLootDelta } from './priorityMatrix.js';

const TP_REPLAN_MS = 550;
const TP_MIN_COMMIT_MS = 3000;
const TP_EMERGENCY_PREEMPT_PRIORITY = 85;

let tpActiveTour = [];
let tpLastPlanAt = 0;
let tpProgressPos = null;
let tpProgressAt = 0;
let tpObsTrack = { key: null, scale: 1, hp: 100, at: 0 };
let tpCommittedKey = null;
let tpCommittedAt = 0;

export function tpResetState() {
  tpActiveTour = [];
  tpLastPlanAt = 0;
  tpProgressPos = null;
  tpProgressAt = 0;
  tpObsTrack = { key: null, scale: 1, hp: 100, at: 0 };
  tpCommittedKey = null;
  tpCommittedAt = 0;
  state.allAutoTourStops = [];
}

export function tpGetStickyKey() {
  return tpActiveTour.length > 0 && tpActiveTour[0] ? tpActiveTour[0].key : null;
}

function tpSyncGoalLiveRef(stop, ctx) {
  if (!stop) return null;
  if (wmIsUnreachable(stop.key, ctx.now)) return null;

  if (stop.kind === 'loot') {
    let lootObj = stop.lootRef;
    if (!lootObj || lootObj.destroyed || lootObj.dead) {
      lootObj = ctx.allLoots.find((l) => l && !l.destroyed && !l.dead && String(l.id ?? '') === stop.key) || null;
    }
    if (!lootObj || lootObj.destroyed || lootObj.dead) return null;
    const evalRes = pmEvaluateGroundLootDelta(lootObj, ctx.sense, ctx.localPos, ctx.nearestEnemyDist, ctx.allLoots);
    if (!evalRes) return null;
    const pos = wmGetObjectPos(lootObj);
    if (!pos) return null;
    stop.lootRef = lootObj;
    stop.pos = pos;
    stop.equipSlotBeforeLoot = evalRes.equipSlotBeforeLoot;
    stop.label = evalRes.label;
    return stop;
  }

  if (stop.kind === 'container') {
    const obs = stop.obsRef;
    if (!obs || obs.destroyed || obs.dead) return null;
    const def = obs.definition || {};
    const isUnlockable = !!(def.airdrop || def.isActivatable);
    const isUnlocking = !!(stop.isAirdrop && def.isActivatable && obs.activated);
    if (isUnlockable && obs.activated && !isUnlocking) return null;
    if (!isUnlockable && !isUnlocking && !canMeleeBreakObstacle(obs, ctx.sense.melee)) return null;
    const pos = wmGetObjectPos(obs);
    if (!pos) return null;
    stop.pos = pos;
    stop.isUnlockingAirdrop = isUnlocking;
    stop.requiresInteract = isUnlockable && !obs.activated;
    return stop;
  }

  if (stop.kind === 'enemy') {
    const p = stop.enemy?.player;
    if (!p || p.dead || p.destroyed) return null;
    const ep = stop.enemy.enemyWorldPos || getPlayerWorldPosition(p);
    if (!ep) return null;
    stop.pos = ep;
    stop.isSameFloor = stop.enemy.isSameFloor !== false;
    stop.layer = typeof p.layer === 'number' ? p.layer : ctx.sense.playerLayer;
    return stop;
  }

  if (stop.kind === 'hazard' || stop.cat === 'CAT_14') {
    const hzList = Array.isArray(ctx.hazards) ? ctx.hazards : [];
    const aliveHz = hzList.find((h) => {
      if (!h || (h.isC4 && !h.activated) || h.dist >= h.radius) return false;
      if (stop.hazardId !== undefined && h.id !== undefined && h.id === stop.hazardId) return true;
      return stop.hazard ? Math.hypot(h.x - stop.hazard.x, h.y - stop.hazard.y) <= 4.0 : false;
    });
    if (!aliveHz) return null;
    stop.hazard = aliveHz;
    return stop;
  }

  if (stop.kind === 'escape_building') {
    if (!wmIsBuildingEscapeActive(ctx.now)) return null;
    return stop;
  }

  if (stop.kind === 'explore') {
    const d = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
    if (d < 11.0) {
      wmMarkVisited(stop.key);
      return null;
    }
    return stop;
  }

  return stop;
}

function tpCheckStagnation(activeStop, ctx) {
  if (!activeStop) return false;
  if (activeStop.kind !== 'loot' && activeStop.kind !== 'container' && activeStop.kind !== 'explore') {
    tpProgressPos = null;
    return true;
  }

  if (activeStop.kind === 'container' && activeStop.obsRef) {
    const obs = activeStop.obsRef;
    const surf = getClosestPointOnObstacle(obs, ctx.localPos);
    const meleeReach = ctx.sense.melee.offsetDist + ctx.sense.melee.radius + 0.65;
    if (surf && surf.dist <= meleeReach) {
      const curScale = typeof obs.scale === 'number' ? obs.scale : 1;
      const curHp = typeof obs.health === 'number' ? obs.health : 100;
      if (tpObsTrack.key !== activeStop.key || curScale < tpObsTrack.scale - 0.005 || curHp < tpObsTrack.hp - 0.5) {
        tpObsTrack = { key: activeStop.key, scale: curScale, hp: curHp, at: ctx.now };
      } else if (ctx.now - tpObsTrack.at > (activeStop.isUnlockingAirdrop ? 2600 : 3200)) {
        wmMarkUnreachable(activeStop.key, ctx.now, 22000);
        return false;
      }
      return true;
    }
  }

  if (!tpProgressPos || Math.hypot(ctx.localPos.x - tpProgressPos.x, ctx.localPos.y - tpProgressPos.y) >= 1.2) {
    tpProgressPos = { x: ctx.localPos.x, y: ctx.localPos.y };
    tpProgressAt = ctx.now;
  } else if (ctx.now - tpProgressAt > 3400) {
    if (activeStop.kind === 'explore') wmMarkVisited(activeStop.key);
    wmMarkUnreachable(activeStop.key, ctx.now, 22000);
    return false;
  }
  return true;
}

function tpSegCostWithWalls(aPos, bPos, playerLayer, meleeInfo, ignoreObs) {
  const rawD = Math.hypot(bPos.x - aPos.x, bPos.y - aPos.y);
  if (rawD < 3.5) return rawD;
  const hit = checkBulletObstacleIntersection(aPos, bPos, playerLayer, ignoreObs || null);
  if (!hit) return rawD;
  const obs = hit.obstacle;
  const def = obs?.definition;
  const isRedWall = !obs || obs.isBuilding || obs.type === 4 || !!def?.isWall || !!def?.isWindow || !canMeleeBreakObstacle(obs, meleeInfo);
  return rawD + (isRedWall ? 28 : 8);
}

/**
 * Pure Score-First General Tour Builder (ZERO category special cases):
 *  1. Highest-priority goal `primary = rankedGoals[0]` goes FIRST.
 *  2. Only inserts another goal `g` before `primary` if `g` lies straight on the way
 *     (detour <= 3.0u with Red-wall penalty) and `primary.priority < 95`.
 *  3. Appends remaining top goals after `primary` as the short-horizon preview chain.
 */
function tpBuildScoreFirstTour(localPos, rankedGoals, enemyHasDirectLOS, playerLayer, meleeInfo) {
  if (!Array.isArray(rankedGoals) || rankedGoals.length === 0) return [];
  const primary = rankedGoals[0];
  if (!primary || !primary.pos) return [];

  // High-urgency survival emergencies: go straight to primary with zero detours
  if (primary.isSurvivalEmergency || primary.priority >= 95 && !primary.isMandatoryGearUpgrade) {
    return [primary];
  }

  const baseCost = tpSegCostWithWalls(localPos, primary.pos, playerLayer, meleeInfo, primary.obsRef);
  const onWay = [];
  const afterPrimary = [];

  const maxCheck = Math.min(rankedGoals.length, 6);
  for (let i = 1; i < maxCheck; i++) {
    const g = rankedGoals[i];
    if (!g || !g.pos || g.key === primary.key) continue;
    if (g.priority < 4.5) continue;

    // Never prepend a non-gear item ahead of a mandatory higher-level Vest/Helmet/Backpack upgrade
    const canPrepend =
      g.isSameFloor !== false &&
      (!primary.isMandatoryGearUpgrade || !!g.isMandatoryGearUpgrade) &&
      !(enemyHasDirectLOS && g.cat === 'CAT_10' && !g.isAirdrop);

    if (canPrepend && onWay.length < 2) {
      const c1 = tpSegCostWithWalls(localPos, g.pos, playerLayer, meleeInfo, g.obsRef);
      const c2 = tpSegCostWithWalls(g.pos, primary.pos, playerLayer, meleeInfo, primary.obsRef);
      const detour = (c1 + c2) - baseCost;
      if (detour <= 3.0 && c1 < baseCost) {
        onWay.push({ goal: g, dFromBot: Math.hypot(g.pos.x - localPos.x, g.pos.y - localPos.y) });
        continue;
      }
    }

    if (afterPrimary.length < 2) {
      afterPrimary.push(g);
    }
  }

  onWay.sort((a, b) => a.dFromBot - b.dFromBot);

  const out = [];
  const seen = new Set();
  for (const item of onWay) {
    if (!seen.has(item.goal.key)) {
      seen.add(item.goal.key);
      // Tag on-way stops so their own primary anchor NEVER preempts them on the next frame!
      out.push(Object.assign({}, item.goal, { _isOnWayFor: primary.key }));
    }
  }
  if (!seen.has(primary.key)) {
    seen.add(primary.key);
    out.push(primary);
  }
  for (const g of afterPrimary) {
    if (!seen.has(g.key) && out.length < 4) {
      seen.add(g.key);
      out.push(g);
    }
  }
  return out;
}

/**
 * Computes / refreshes the active short-horizon tour with strict Stop_1 lock (+20 preempt threshold)
 * and returns a clean MovementOrder for movementController.js.
 */
export function tpBuildMovementOrder(matrix, ctx) {
  let forceReplan = false;
  if (tpActiveTour.length > 0) {
    const syncedFirst = tpSyncGoalLiveRef(tpActiveTour[0], ctx);
    if (!syncedFirst || !tpCheckStagnation(syncedFirst, ctx)) {
      tpActiveTour.shift();
      tpProgressPos = null;
      forceReplan = true;
    } else {
      tpActiveTour[0] = syncedFirst;
    }
  }

  const topGoal = matrix.topGoal;
  const curFirst = tpActiveTour[0] || null;
  const curLive = curFirst ? matrix.rankedGoals.find((g) => g.key === curFirst.key) : null;
  const curEffective = curLive || curFirst;

  // Keep transient computed goals (gas / hazard / dodge / retreat) synced with matrix existence;
  // concrete physical goals (loot / container / enemy / escape_building) stay locked as long as tpSyncGoalLiveRef says they are alive!
  const isTransientGoal = !!(
    curFirst &&
    (curFirst.kind === 'gas' || curFirst.kind === 'hazard' || curFirst.kind === 'dodge' || curFirst.kind === 'retreat' || curFirst.cat === 'CAT_14' || curFirst.cat === 'CAT_16')
  );
  const curDroppedFromMatrix = !!(isTransientGoal && !curLive);

  // Track commitment timestamp whenever Stop_1 changes
  if (curFirst && curFirst.key !== tpCommittedKey) {
    tpCommittedKey = curFirst.key;
    tpCommittedAt = ctx.now;
  } else if (!curFirst) {
    tpCommittedKey = null;
    tpCommittedAt = 0;
  }

  const isConcreteGoal = !!(curFirst && curFirst.kind !== 'explore');
  const inMinCommitWindow = isConcreteGoal && (ctx.now - tpCommittedAt < TP_MIN_COMMIT_MS);
  const isSelfPrimaryPreempt = !!(topGoal && curFirst && curFirst._isOnWayFor && topGoal.key === curFirst._isOnWayFor);

  const curPriority = curEffective ? (curEffective.priority || 0) : 0;
  const emergencyPreempt = !!(
    topGoal &&
    curEffective &&
    topGoal.key !== curEffective.key &&
    !isSelfPrimaryPreempt &&
    (
      (topGoal.isSurvivalEmergency && !curEffective.isSurvivalEmergency) ||
      (topGoal.isSurvivalEmergency && curEffective.isSurvivalEmergency && topGoal.priority > curPriority + 10) ||
      (!curEffective.isSurvivalEmergency && !curEffective.isMandatoryGearUpgrade && topGoal.isMandatoryGearUpgrade) ||
      (!curEffective.isSurvivalEmergency && topGoal.priority >= TP_EMERGENCY_PREEMPT_PRIORITY && topGoal.priority > curPriority + 10)
    )
  );
  const preemptByPlus20 = !!(
    !inMinCommitWindow &&
    topGoal &&
    curEffective &&
    topGoal.key !== curEffective.key &&
    !isSelfPrimaryPreempt &&
    !curEffective.isSurvivalEmergency &&
    topGoal.priority > curPriority + 20
  );

  if (forceReplan || tpActiveTour.length === 0 || emergencyPreempt || preemptByPlus20 || curDroppedFromMatrix) {
    tpActiveTour = tpBuildScoreFirstTour(
      ctx.localPos,
      matrix.rankedGoals,
      matrix.enemyHasDirectLOS,
      ctx.sense.playerLayer,
      ctx.sense.melee
    );
    tpLastPlanAt = ctx.now;
    if (tpActiveTour.length > 0 && tpActiveTour[0].key !== tpCommittedKey) {
      tpCommittedKey = tpActiveTour[0].key;
      tpCommittedAt = ctx.now;
    }
  } else {
    // Keep Stop_1 strictly locked (preserve _isOnWayFor tag); softly refresh preview stops every TP_REPLAN_MS
    const lockedStop = curLive
      ? (curFirst._isOnWayFor ? Object.assign({}, curLive, { _isOnWayFor: curFirst._isOnWayFor }) : curLive)
      : curFirst;
    tpActiveTour[0] = lockedStop;
    if (ctx.now - tpLastPlanAt >= TP_REPLAN_MS) {
      const rest = [];
      for (const g of matrix.rankedGoals) {
        if (g.key === lockedStop.key || g.priority < 4.5) continue;
        rest.push(g);
        if (rest.length >= 2) break;
      }
      tpActiveTour = [lockedStop, ...rest];
      tpLastPlanAt = ctx.now;
    }
  }

  const activeStop = tpActiveTour[0] || null;
  const previewStops = tpActiveTour.slice(1);
  const anchor = tpActiveTour.length > 0 ? tpActiveTour[tpActiveTour.length - 1] : null;

  state.allAutoTourStops = tpActiveTour.map((s, idx) => ({
    pos: s.pos,
    label: s.label,
    priority: Math.round(s.priority || 0),
    cat: s.cat,
    isAnchor: idx === tpActiveTour.length - 1,
    index: idx + 1
  }));

  let modeLabel = activeStop?.modeLabel || 'IDLE';
  if (activeStop && typeof activeStop.layer === 'number' && activeStop.layer !== ctx.sense.playerLayer && modeLabel !== 'DODGE' && modeLabel !== 'GAS') {
    modeLabel = 'STAIRS';
  }

  return {
    activeStop,
    previewStops,
    anchor,
    urgent: !!(activeStop && activeStop.priority >= 95),
    enemyHasDirectLOS: !!matrix.enemyHasDirectLOS,
    modeLabel,
    goalLabel: activeStop?.label || ''
  };
}
