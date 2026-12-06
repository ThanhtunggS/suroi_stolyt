/**
 * All Automatic — Independent Action Layer
 *
 * Strictly enforces Action Priority Hierarchy (completely separate from Navigation):
 *   Tier 0: MELEE_OVERRIDE (< 0.5m ON .. > 1.75m OFF; disabled if Gun Only)
 *   Tier 1: ACTION_COMBAT  (Fires/aims feasible shot; interrupts Heal/Boost ONLY on enemy damage + clear LOS;
 *                           NEVER cancels reload if both guns have 0 clip ammo; switches to loaded gun if available)
 *   Tier 2: ACTION_HEAL    (Uses medical items when safe during Retreat or when no enemy nearby)
 *   Tier 3: ACTION_RELOAD  (Locks slot while reloading; switches to <20%/empty gun after 1s combat idle,
 *                           or partial gun while moving so checkAutoReload reloads; emits CAT_16 Out of Ammo)
 *   Tier 4: ACTION_ADRENALINE_BOOST (Lowest — only when NO enemy within < 45u)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';
import { getPlayerWorldPosition, getEntityKey } from '../core/kinematics.js';
import { getClosestPointOnObstacle, checkBulletObstacleIntersection } from '../core/obstacles.js';
import {
  aiEquipSlot,
  aiUseConsumable,
  aiSendLoot,
  aiSendInteract,
  aiSendReload,
  aiSendCancel
} from './sense.js';
import {
  wmRecordPickupAttempt,
  wmMarkUnreachable,
  wmEvaluateOpportunisticLoot
} from './worldMemory.js';

const AC_SCOPE_ORDER = ['16x_scope', '15x_scope', '8x_scope', '4x_scope', '2x_scope'];
const AC_USER_MOUSE_PAUSE_MS = 1500;

let acPrevPlayerId = null;
let acPrevHealth = null;
let acLastEnemyDamageAt = 0;
let acCancelHealUntil = 0;

let acMeleeOverrideActive = false;
let acMeleeTargetEnemy = null;

let acLastShotFiredAt = 0;
let acWasInCombatRange = false;

export function acResetState() {
  acPrevPlayerId = null;
  acPrevHealth = null;
  acLastEnemyDamageAt = 0;
  acCancelHealUntil = 0;
  acMeleeOverrideActive = false;
  acMeleeTargetEnemy = null;
  acLastShotFiredAt = 0;
  acWasInCombatRange = false;
}

export function acNotifyShotFired(now = performance.now()) {
  acLastShotFiredAt = now;
}

function acSetAimIfUserIdle(aimObj, now) {
  if (now - state.lastUserMouseMoveTime < AC_USER_MOUSE_PAUSE_MS) {
    state.allAutoAimTarget = null;
    return;
  }
  state.allAutoAimTarget = aimObj;
}

function acAutoEquipBestScope(sense, now) {
  for (const sc of AC_SCOPE_ORDER) {
    if ((sense.items[sc] || 0) > 0) {
      if (sense.activeScopeId !== sc) {
        aiUseConsumable(sc, now);
      }
      return;
    }
  }
}

function acPickBestHealthMed(sense, sameFloorEnemyDist) {
  if (sense.infected && sense.items.vaccine_syringe > 0) return 'vaccine_syringe';
  const hpMissing = sense.maxHealth - sense.health;
  const allowMedikit = sameFloorEnemyDist > 45;
  if (hpMissing >= 42 && sense.items.medikit > 0 && allowMedikit) return 'medikit';
  if (sense.health < sense.maxHealth - 8 && sense.items.gauze > 0) return 'gauze';
  if (hpMissing > 20 && sense.items.medikit > 0 && allowMedikit) return 'medikit';
  return null;
}

function acHasAnyEnemyDirectLOS(localPos, playerLayer, maxDist = 52) {
  if (!localPos) return false;
  for (const enemy of (state.enemies || [])) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
    if (enemy.isSameFloor === false) continue;
    const ep = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!ep) continue;
    const d = Math.hypot(ep.x - localPos.x, ep.y - localPos.y);
    if (d > maxDist) continue;
    if (!checkBulletObstacleIntersection(ep, localPos, playerLayer)) {
      return true;
    }
  }
  return false;
}

function acSelectGuns(sense) {
  const g0 = sense.guns[0];
  const g1 = sense.guns[1];
  const l0 = g0 && g0.clipAmmo > 0;
  const l1 = g1 && g1.clipAmmo > 0;

  let anyLoadedGun = null;
  if (l0 && l1) {
    anyLoadedGun = (g0.rank ?? g0.score ?? 0) >= (g1.rank ?? g1.score ?? 0) ? g0 : g1;
  } else if (l0) {
    anyLoadedGun = g0;
  } else if (l1) {
    anyLoadedGun = g1;
  }

  let bestGun = anyLoadedGun;
  if (!bestGun) {
    const u0 = g0 && g0.usable;
    const u1 = g1 && g1.usable;
    if (u0 && u1) bestGun = (g0.rank ?? g0.score ?? 0) >= (g1.rank ?? g1.score ?? 0) ? g0 : g1;
    else if (u0) bestGun = g0;
    else if (u1) bestGun = g1;
  }

  return { bestGun, anyLoadedGun };
}

function acFindEnemyByPlayer(targetPlayer) {
  if (!targetPlayer) return null;
  for (const enemy of (state.enemies || [])) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
    if (enemy.player === targetPlayer) return enemy;
  }
  return null;
}

/**
 * Runs BEFORE Navigation each frame:
 *  - Tracks HP drops for Combat damage trigger
 *  - Evaluates the single Melee Override rule (< 0.5m ON, > 0.8m OFF; disabled in Gun Only)
 *  - Computes CAT_16 Out-of-Ammo Retreat signal
 *  - Resolves feasible shooting lines & loaded guns
 */
export function acPreEvaluate(ctx) {
  const { sense, localPos, now } = ctx;
  const pid = ctx.player?.id ?? null;

  // 1. Track enemy combat damage with a persistent time window (survives server cancel-ping latency!)
  let hpDrop = 0;
  if (pid !== acPrevPlayerId || acPrevHealth === null) {
    acPrevPlayerId = pid;
    acPrevHealth = sense.health;
    acLastEnemyDamageAt = 0;
    acCancelHealUntil = 0;
  } else {
    hpDrop = acPrevHealth - sense.health;
    if (hpDrop > 0.5) {
      // Distinguish enemy bullet/melee hits from small red-zone gas ticks
      const isLikelyEnemyDamage =
        !sense.gas?.inGas ||
        hpDrop >= 4.5 ||
        (!!ctx.nearestEnemy && ctx.nearestEnemyDist < 85 && hpDrop >= 2.0);
      if (isLikelyEnemyDamage) {
        acLastEnemyDamageAt = now;
      }
    }
    acPrevHealth = sense.health;
  }
  const recentEnemyDamage = acLastEnemyDamageAt > 0 && (now - acLastEnemyDamageAt) < 1800;

  if (ctx.enemyInCombatRange) {
    if (!acWasInCombatRange) {
      acWasInCombatRange = true;
      acLastShotFiredAt = now;
    }
  } else {
    acWasInCombatRange = false;
  }

  // 2. Single Melee Override condition (< 0.5m edge-to-edge ON, > 1.75m OFF; disabled if Gun Only)
  if (config.allAutoGunOnly) {
    acMeleeOverrideActive = false;
    acMeleeTargetEnemy = null;
  } else {
    if (acMeleeOverrideActive && acMeleeTargetEnemy) {
      const aliveTarget = acFindEnemyByPlayer(acMeleeTargetEnemy.player);
      if (!aliveTarget) {
        acMeleeOverrideActive = false;
        acMeleeTargetEnemy = null;
      } else {
        const ep = aliveTarget.enemyWorldPos || getPlayerWorldPosition(aliveTarget.player);
        const centerDist = ep ? Math.hypot(ep.x - localPos.x, ep.y - localPos.y) : Infinity;
        const edgeDist = Math.max(0, centerDist - 4.5);
        if (edgeDist > 1.75) {
          acMeleeOverrideActive = false;
          acMeleeTargetEnemy = null;
        } else {
          acMeleeTargetEnemy = aliveTarget;
        }
      }
    }

    if (!acMeleeOverrideActive) {
      let bestClosest = null;
      let bestEdgeDist = Infinity;
      for (const enemy of (state.enemies || [])) {
        if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
        const ep = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
        if (!ep) continue;
        const edgeDist = Math.max(0, Math.hypot(ep.x - localPos.x, ep.y - localPos.y) - 4.5);
        if (edgeDist < 0.5 && edgeDist < bestEdgeDist) {
          bestEdgeDist = edgeDist;
          bestClosest = enemy;
        }
      }
      if (bestClosest) {
        acMeleeOverrideActive = true;
        acMeleeTargetEnemy = bestClosest;
      }
    }

    // Immediately dispatch slot-2 equip BEFORE Navigation runs so Melee Assist latches 1 frame faster
    if (acMeleeOverrideActive && sense.activeWeaponIndex !== 2) {
      aiEquipSlot(ctx.im, 2, sense.activeWeaponIndex, now);
    }
  }

  // 3. Out-of-Ammo state (both clips empty AND at least 1 gun has reserve ammo -> triggers CAT_16)
  const equippedGuns = sense.guns.filter(Boolean);
  const allClipsEmpty = equippedGuns.length > 0 && equippedGuns.every((g) => g.clipAmmo <= 0);
  const hasAnyReserve = equippedGuns.some((g) => g.reserveAmmo > 0);
  const outOfAmmoNeedRetreat = allClipsEmpty && hasAnyReserve;

  // 4. Feasible firing line & gun selection
  const { bestGun, anyLoadedGun } = acSelectGuns(sense);
  const curAimAng = typeof state.assistedAngle === 'number' ? state.assistedAngle : 0;
  const clearLines = ctx.enemyLines.filter((l) => l.clear && !l.diffLayer);
  const directLines = clearLines.filter((l) => !l.isRicochet);
  const linePool = directLines.length ? directLines : clearLines;

  let chosenLine = null;
  let bestScore = Infinity;
  for (const l of linePool) {
    const s = Math.abs(normalizeAngle(l.angle - curAimAng)) * 25 + l.dist;
    if (s < bestScore) {
      bestScore = s;
      chosenLine = l;
    }
  }

  return {
    meleeOverrideActive: acMeleeOverrideActive,
    meleeTargetEnemy: acMeleeTargetEnemy,
    outOfAmmoNeedRetreat,
    chosenLine,
    bestGun,
    anyLoadedGun,
    allClipsEmpty,
    recentEnemyDamage
  };
}

function acTryOpportunisticPickup(ctx) {
  if (ctx.sense.isHealing || ctx.sense.isReviving) return;
  const opp = wmEvaluateOpportunisticLoot(ctx.pool, ctx.sense, ctx.localPos, ctx.sense.playerLayer, ctx.now, ctx.allLoots);
  if (!opp || opp.dist > 3.15) return;
  // Only count retry budget once inside actual server pickup range (<= 2.45u) so approaching items are never prematurely blacklisted!
  if (opp.dist <= 2.45) {
    if (wmRecordPickupAttempt(opp.key, ctx.now, 8)) {
      aiSendLoot(ctx.im, ctx.now);
    }
  } else {
    aiSendLoot(ctx.im, ctx.now);
  }
}

function acTriggerAutoReloadHelper(ctx, slot) {
  const { sense, im, now } = ctx;
  if (sense.activeWeaponIndex !== slot) {
    aiEquipSlot(im, slot, sense.activeWeaponIndex, now);
    return;
  }
  // In browser, src/ui/autoReload.js automatically triggers reload on active gun;
  // in headless (no DOM), dispatch Reload action directly.
  if (typeof document === 'undefined' && !sense.isReloading) {
    aiSendReload(im, now);
  }
}

/**
 * Executes the Action Layer (Combat > Heal > Reload > Adrenaline + Hands Loot/Breach)
 * after Navigation has steered the legs.
 */
export function acExecuteActionLayer(ctx, pre, order, moveRes) {
  const { sense, im, now, localPos } = ctx;
  const activeStop = order?.activeStop || null;

  acAutoEquipBestScope(sense, now);
  acTryOpportunisticPickup(ctx);

  let hasFireableGunTarget = false;
  let activeCombatLine = null;
  let activeEnemy = null;
  let isMeleeCombat = false;
  let usingMeleeAssistThisTick = false;
  let meleeCombatAngle = 0;
  let meleeCombatDist = 999;
  let meleeCombatReach = 6.6;
  let targetObsDist = 999;
  let targetObsAngle = 0;
  let targetObsReach = 4.0;

  // Stop-level loot / airdrop interact helpers
  let swappingWeakSlotForLoot = false;
  if (activeStop?.kind === 'loot') {
    const diffFloor = typeof activeStop.layer === 'number' && activeStop.layer !== sense.playerLayer;
    const dist = Math.hypot(activeStop.pos.x - localPos.x, activeStop.pos.y - localPos.y);
    const canSwapWeak = !diffFloor && !sense.isReloading && !sense.isHealing && !sense.isReviving && activeStop.equipSlotBeforeLoot !== null && dist <= 5.0;
    if (canSwapWeak && (!pre.chosenLine || !pre.anyLoadedGun || dist <= 3.9)) {
      swappingWeakSlotForLoot = true;
      if (sense.activeWeaponIndex !== activeStop.equipSlotBeforeLoot) {
        aiEquipSlot(im, activeStop.equipSlotBeforeLoot, sense.activeWeaponIndex, now);
      }
    }
    if (!diffFloor && dist <= 3.35) {
      if (activeStop.equipSlotBeforeLoot === null || (!sense.isReloading && !sense.isHealing && sense.activeWeaponIndex === activeStop.equipSlotBeforeLoot)) {
        if (dist <= 2.45) {
          if (wmRecordPickupAttempt(activeStop.key, now, 8)) {
            aiSendLoot(im, now);
          } else {
            wmMarkUnreachable(activeStop.key, now, 22000);
          }
        } else {
          aiSendLoot(im, now);
        }
      }
    }
  } else if (activeStop?.kind === 'container' && activeStop.requiresInteract && !moveRes.containerWallBetween && moveRes.containerSurfDist <= 3.8) {
    aiSendInteract(im, now);
  }

  // ========================================================
  // TIER 0: MELEE OVERRIDE (< 0.5m .. > 0.8m)
  // ========================================================
  if (pre.meleeOverrideActive && pre.meleeTargetEnemy) {
    if (sense.isHealing) aiSendCancel(im, now);
    isMeleeCombat = true;
    usingMeleeAssistThisTick = !!moveRes.usingMeleeAssist;
    activeEnemy = pre.meleeTargetEnemy;
    meleeCombatAngle = moveRes.meleeAngle;
    meleeCombatDist = moveRes.meleeDist;
    meleeCombatReach = moveRes.meleeReach;
    aiEquipSlot(im, 2, sense.activeWeaponIndex, now);
    acSetAimIfUserIdle({
      angle: moveRes.navAngle !== null && activeStop?.isSameFloor === false ? moveRes.navAngle : moveRes.meleeAngle,
      isRicochet: false,
      dist: moveRes.meleeDist * 28,
      key: `melee_${getEntityKey(pre.meleeTargetEnemy.player)}`,
      enemy: pre.meleeTargetEnemy,
      player: pre.meleeTargetEnemy.player
    }, now);

    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  // ========================================================
  // TIER 1: ACTION_COMBAT (Highest Priority in Action Layer)
  // ========================================================
  // Heal/Boost interrupt rule (proactive — does NOT wait to get hit):
  //  Cancel immediately if ANY of:
  //   1. Any same-floor enemy enters < 24u (R_heal_break, regardless of LOS or damage)
  //   2. Any clear firing line exists within < 45u with a loaded gun (proactive counter-fire)
  //   3. Bot took enemy combat damage from any range (e.g. long-range sniper > 45u)
  //  - Reload safety: NEVER cancel reload if BOTH guns have 0 clip ammo; if the other gun has ammo, switch & fire!
  const reloadLocksOutCombat = !!(sense.isReloading && pre.allClipsEmpty);
  const sameFloorEnemyDist = ctx.nearestSameFloorEnemy ? ctx.nearestSameFloorDist : Infinity;
  const enemyWithinBreakRadius = sameFloorEnemyDist < 24;
  const enemyInClearLOS = !!(pre.chosenLine && pre.chosenLine.dist < 45 && !!pre.anyLoadedGun);
  const healBreakTriggered = enemyWithinBreakRadius || enemyInClearLOS || pre.recentEnemyDamage;

  if (sense.isHealing && healBreakTriggered) {
    acCancelHealUntil = Math.max(acCancelHealUntil, now + 1500);
  }
  if (!sense.isHealing && now >= acCancelHealUntil) {
    acCancelHealUntil = 0;
  }
  const shouldCancelRunningHeal = sense.isHealing && (now < acCancelHealUntil || healBreakTriggered);
  if (shouldCancelRunningHeal) {
    aiSendCancel(im, now);
  }

  const canBreakRunningHeal =
    (now < acCancelHealUntil || healBreakTriggered) &&
    !!pre.chosenLine &&
    !!pre.anyLoadedGun;

  const combatShouldEngage =
    !swappingWeakSlotForLoot &&
    !reloadLocksOutCombat &&
    !!pre.chosenLine &&
    !!pre.anyLoadedGun &&
    (!sense.isHealing || canBreakRunningHeal);

  if (combatShouldEngage) {
    if (sense.isHealing) {
      aiSendCancel(im, now);
    }
    hasFireableGunTarget = true;
    activeCombatLine = pre.chosenLine;
    activeEnemy = pre.chosenLine.enemy;

    if (sense.activeWeaponIndex !== pre.anyLoadedGun.slot) {
      aiEquipSlot(im, pre.anyLoadedGun.slot, sense.activeWeaponIndex, now);
    }

    acSetAimIfUserIdle({
      angle: pre.chosenLine.angle,
      isRicochet: !!pre.chosenLine.isRicochet,
      dist: pre.chosenLine.enemy.distFromCenter || pre.chosenLine.dist * 28,
      key: `enemy_${getEntityKey(pre.chosenLine.player)}`,
      enemy: pre.chosenLine.enemy,
      player: pre.chosenLine.player
    }, now);

    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  // ========================================================
  // TIER 2: ACTION_HEAL (Strict Distance-Gated — NO Soft Wall Exception)
  // ========================================================
  //  - Gauze / Syringe requires NO same-floor enemy within <= 34u
  //  - Medikit requires NO same-floor enemy within <= 45u
  //  - Also requires no direct enemy LOS within 55u and no recent enemy damage (1.5s)
  const needsHealthHeal = (sense.health < sense.maxHealth - 8 || (sense.infected && sense.items.vaccine_syringe > 0)) && ctx.hasHealthMeds;
  const recentlyDamaged = acLastEnemyDamageAt > 0 && (now - acLastEnemyDamageAt) < 1500;
  const anyEnemyHasLOS = sameFloorEnemyDist <= 55 ? acHasAnyEnemyDirectLOS(localPos, sense.playerLayer, 55) : false;
  const safeToHeal =
    sameFloorEnemyDist > 34 &&
    !anyEnemyHasLOS &&
    !recentlyDamaged &&
    now >= acCancelHealUntil &&
    (!sense.isReloading || !pre.allClipsEmpty);

  if (needsHealthHeal && safeToHeal && !sense.isReviving) {
    if (!sense.isHealing && !(sense.isReloading && pre.allClipsEmpty)) {
      const med = acPickBestHealthMed(sense, sameFloorEnemyDist);
      if (med) {
        aiUseConsumable(med, now);
      }
    }
    if (sense.isHealing && !shouldCancelRunningHeal) {
      // Keep aim watchful while healing
      if (ctx.nearestSameFloorEnemy && ctx.nearestSameFloorDist < 48) {
        const tp = ctx.nearestSameFloorEnemy.enemyWorldPos || ctx.nearestEnemyPos;
        acSetAimIfUserIdle({
          angle: Math.atan2(tp.y - localPos.y, tp.x - localPos.x),
          isRicochet: false,
          dist: ctx.nearestSameFloorDist * 28,
          key: `watch_${getEntityKey(ctx.nearestSameFloorEnemy.player)}`
        }, now);
      } else if (moveRes.navAngle !== null) {
        acSetAimIfUserIdle({ angle: moveRes.navAngle, dist: 165, key: 'heal_move' }, now);
      }
      return {
        hasFireableGunTarget,
        activeCombatLine,
        activeEnemy,
        isMeleeCombat,
        usingMeleeAssistThisTick,
        meleeCombatAngle,
        meleeCombatDist,
        meleeCombatReach,
        targetObsDist,
        targetObsAngle,
        targetObsReach
      };
    }
  }

  // If Heal or Adrenaline Boost is ALREADY running (and NOT being cancelled by Combat/Damage above), let it finish!
  if ((sense.isHealing && !shouldCancelRunningHeal) || sense.isReviving) {
    if (moveRes.navAngle !== null) {
      acSetAimIfUserIdle({ angle: moveRes.navAngle, dist: 165, key: 'action_move' }, now);
    }
    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  // ========================================================
  // TIER 3: ACTION_RELOAD (Powered by autoReload.js + Strict Slot Lock)
  // ========================================================
  // Rule: While currently reloading, NEVER switch to another weapon slot!
  if (sense.isReloading) {
    state.allAutoModeLabel = 'RELOAD';
    if (ctx.nearestSameFloorEnemy && ctx.nearestSameFloorDist < 48) {
      const tp = ctx.nearestSameFloorEnemy.enemyWorldPos || ctx.nearestEnemyPos;
      acSetAimIfUserIdle({
        angle: Math.atan2(tp.y - localPos.y, tp.x - localPos.x),
        isRicochet: false,
        dist: ctx.nearestSameFloorDist * 28,
        key: `reload_watch_${getEntityKey(ctx.nearestSameFloorEnemy.player)}`
      }, now);
    } else if (moveRes.navAngle !== null) {
      acSetAimIfUserIdle({ angle: moveRes.navAngle, dist: 165, key: 'reload_move' }, now);
    }
    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  // Pre-check whether a yellow obstacle is actively blocking our movement path right now
  const breachSurf = (moveRes.breachObstacle && !swappingWeakSlotForLoot)
    ? getClosestPointOnObstacle(moveRes.breachObstacle, localPos)
    : null;
  const breachMeleeReach = sense.melee.offsetDist + sense.melee.radius + 0.55;
  const canBreachPathObsNow = !!(breachSurf && breachSurf.dist <= breachMeleeReach + 1.4);

  // 3A. Combat Reload: if >= 1.0s elapsed without firing a shot, switch to empty / <20% clip gun and let autoReload reload it
  let acKeepGunEquipped = false;
  if (ctx.enemyInCombatRange) {
    acKeepGunEquipped = true;
    if (now - acLastShotFiredAt >= 1000) {
      let combatReloadTarget = null;
      let lowestRatio = Infinity;
      for (const g of sense.guns) {
        if (!g || g.capacity <= 0 || g.reserveAmmo <= 0) continue;
        const ratio = g.clipAmmo / g.capacity;
        if (g.clipAmmo === 0 || ratio < 0.20) {
          if (ratio < lowestRatio) {
            lowestRatio = ratio;
            combatReloadTarget = g;
          }
        }
      }
      if (combatReloadTarget) {
        acTriggerAutoReloadHelper(ctx, combatReloadTarget.slot);
        if (ctx.nearestSameFloorEnemy && ctx.nearestSameFloorDist < 48) {
          const tp = ctx.nearestSameFloorEnemy.enemyWorldPos || ctx.nearestEnemyPos;
          acSetAimIfUserIdle({
            angle: Math.atan2(tp.y - localPos.y, tp.x - localPos.x),
            isRicochet: false,
            dist: ctx.nearestSameFloorDist * 28,
            key: `reload_watch_${getEntityKey(ctx.nearestSameFloorEnemy.player)}`
          }, now);
        }
        return {
          hasFireableGunTarget,
          activeCombatLine,
          activeEnemy,
          isMeleeCombat,
          usingMeleeAssistThisTick,
          meleeCombatAngle,
          meleeCombatDist,
          meleeCombatReach,
          targetObsDist,
          targetObsAngle,
          targetObsReach
        };
      }
    }
    // Only pre-equip gun here if we are NOT about to breach a yellow path obstacle in the same tick
    if (!canBreachPathObsNow && pre.bestGun && sense.activeWeaponIndex !== pre.bestGun.slot) {
      aiEquipSlot(im, pre.bestGun.slot, sense.activeWeaponIndex, now);
    }
  } else {
    // 3B. Moving / Out-of-Combat Reload: equip any partially empty gun so checkAutoReload() tops it up!
    const partialGuns = sense.guns
      .filter((g) => g && g.capacity > 0 && g.clipAmmo < g.capacity && g.reserveAmmo > 0)
      .sort((a, b) => (b.rank ?? b.score ?? 0) - (a.rank ?? a.score ?? 0));
    if (partialGuns.length > 0 && !swappingWeakSlotForLoot) {
      acTriggerAutoReloadHelper(ctx, partialGuns[0].slot);
      if (moveRes.navAngle !== null) {
        acSetAimIfUserIdle({ angle: moveRes.navAngle, dist: 165, key: 'bg_reload_move' }, now);
      }
      return {
        hasFireableGunTarget,
        activeCombatLine,
        activeEnemy,
        isMeleeCombat,
        usingMeleeAssistThisTick,
        meleeCombatAngle,
        meleeCombatDist,
        meleeCombatReach,
        targetObsDist,
        targetObsAngle,
        targetObsReach
      };
    }
  }

  // ========================================================
  // TIER 4: ACTION_ADRENALINE_BOOST (Lowest Priority — strictly NO enemies nearby!)
  // ========================================================
  const noEnemiesAround = (!ctx.nearestEnemy || ctx.nearestEnemyDist >= 45) && !anyEnemyHasLOS && !recentlyDamaged && now >= acCancelHealUntil;
  if (noEnemiesAround && !ctx.enemyInCombatRange) {
    let boostItem = null;
    if (sense.adrenaline <= sense.maxAdrenaline - 45 && sense.items.tablets > 0) {
      boostItem = 'tablets';
    } else if (sense.adrenaline < sense.maxAdrenaline - 15 && sense.items.cola > 0) {
      boostItem = 'cola';
    } else if (sense.adrenaline < sense.maxAdrenaline - 15 && sense.items.tablets > 0) {
      boostItem = 'tablets';
    }
    if (boostItem) {
      aiUseConsumable(boostItem, now);
    }
  }

  // ========================================================
  // HANDS FALLBACK: Wall/Obstacle Breach, Container Smashing, Travel Look
  // ========================================================
  if (canBreachPathObsNow) {
    state.allAutoModeLabel = 'BREACH';
    state.allAutoTargetObs = moveRes.breachObstacle;
    state.allAutoBypassObstacles = true;
    targetObsDist = breachSurf.dist;
    targetObsReach = breachMeleeReach;
    targetObsAngle = normalizeAngle(Math.atan2(breachSurf.y - localPos.y, breachSurf.x - localPos.x) - sense.melee.offsetAngle);
    aiEquipSlot(im, 2, sense.activeWeaponIndex, now);
    acSetAimIfUserIdle({
      angle: targetObsAngle,
      dist: 140,
      key: `breach_${moveRes.breachObstacle.id ?? Math.round(breachSurf.x)}_${Math.round(breachSurf.y)}`
    }, now);
    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  if (activeStop?.kind === 'container' && !activeStop.requiresInteract && !activeStop.isUnlockingAirdrop && !moveRes.containerWallBetween && !swappingWeakSlotForLoot) {
    state.allAutoTargetObs = activeStop.obsRef;
    state.allAutoBypassObstacles = true;
    targetObsDist = moveRes.containerSurfDist;
    targetObsReach = sense.melee.offsetDist + sense.melee.radius + 0.55;
    targetObsAngle = moveRes.containerSurfAngle;
    aiEquipSlot(im, 2, sense.activeWeaponIndex, now);
    acSetAimIfUserIdle({
      angle: moveRes.containerSurfAngle,
      dist: 150,
      key: `obs_${activeStop.key}`
    }, now);
    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  if (ctx.nearestSameFloorEnemy && ctx.nearestSameFloorDist < 42 && pre.bestGun && !swappingWeakSlotForLoot) {
    if (sense.activeWeaponIndex !== pre.bestGun.slot) {
      aiEquipSlot(im, pre.bestGun.slot, sense.activeWeaponIndex, now);
    }
    const tp = ctx.nearestSameFloorEnemy.enemyWorldPos || ctx.nearestEnemyPos;
    const lookAng = (config.leadPrediction && ctx.nearestSameFloorEnemy.hasLead && typeof ctx.nearestSameFloorEnemy.predictedAimAngle === 'number')
      ? ctx.nearestSameFloorEnemy.predictedAimAngle
      : Math.atan2(tp.y - localPos.y, tp.x - localPos.x);
    acSetAimIfUserIdle({
      angle: lookAng,
      isRicochet: false,
      dist: ctx.nearestSameFloorDist * 28,
      key: `watch_${getEntityKey(ctx.nearestSameFloorEnemy.player)}`,
      enemy: ctx.nearestSameFloorEnemy,
      player: ctx.nearestSameFloorEnemy.player
    }, now);
    return {
      hasFireableGunTarget,
      activeCombatLine,
      activeEnemy,
      isMeleeCombat,
      usingMeleeAssistThisTick,
      meleeCombatAngle,
      meleeCombatDist,
      meleeCombatReach,
      targetObsDist,
      targetObsAngle,
      targetObsReach
    };
  }

  // Running empty-handed with melee for sprint speed ONLY when strictly out of combat & all guns are full
  const safeToHolsterForSprint =
    !acKeepGunEquipped &&
    !ctx.enemyInCombatRange &&
    (!ctx.nearestSameFloorEnemy || ctx.nearestSameFloorDist >= 65) &&
    !swappingWeakSlotForLoot &&
    (!activeStop || activeStop.kind !== 'loot' || Math.hypot(activeStop.pos.x - localPos.x, activeStop.pos.y - localPos.y) > 10);
  if (sense.hasUsableGun && safeToHolsterForSprint) {
    aiEquipSlot(im, 2, sense.activeWeaponIndex, now);
  }

  acSetAimIfUserIdle(
    moveRes.navAngle !== null
      ? { angle: moveRes.navAngle, dist: 165, key: `nav_${activeStop?.key || 'idle'}` }
      : null,
    now
  );

  return {
    hasFireableGunTarget,
    activeCombatLine,
    activeEnemy,
    isMeleeCombat,
    usingMeleeAssistThisTick,
    meleeCombatAngle,
    meleeCombatDist,
    meleeCombatReach,
    targetObsDist,
    targetObsAngle,
    targetObsReach
  };
}
