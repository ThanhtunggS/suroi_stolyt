/**
 * All Automatic: Central Coordinator (Navigation Layer <-> Action Layer)
 *
 * Cleanly orchestrates each tick:
 *   1. Sense Context + Kill Celebration Emotes + Auto Rejoin
 *   2. Action Pre-Check (acPreEvaluate: Melee <0.5m Override, Out-of-Ammo CAT_16, Damage Trigger, Gun/Line)
 *   3. Navigation Layer (priorityMatrix -> tourPlanner -> movementController -> navigator + Auto Evade)
 *   4. Action Layer     (acExecuteActionLayer: Combat > Heal > Reload > Adrenaline + Loot/Breach)
 *   5. Action Execution (updateAllAutomaticActions: Fire / Breach / Melee Strikes)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { getObstaclesList } from '../core/obstacles.js';
import { projectileRegistry } from '../core/hooks.js';
import { getActiveWeaponData, isMeleeWeapon } from '../data/weapons.js';
import { getInputManager } from '../guards.js';
import { computeAllEnemyBulletLines, isBulletLineAlignedAndClear } from '../aim/fullAssist.js';
import { isGunReadyToFire, executeAutoFire, disengageAutoFire } from '../aim/autoFire.js';
import { aiReadSelfSense } from './sense.js';
import {
  wmResetIfNewPlayer,
  wmCollectAllLoot,
  wmCollectAllBuildings,
  wmCheckInventoryRejectionBanner,
  wmGetObjectPos
} from './worldMemory.js';
import { pmBuildGoalPriorityMatrix } from './priorityMatrix.js';
import { tpResetState, tpGetStickyKey, tpBuildMovementOrder } from './tourPlanner.js';
import { mcDisengage, mcExecuteMovementOrder } from './movementController.js';
import {
  acResetState,
  acNotifyShotFired,
  acPreEvaluate,
  acExecuteActionLayer
} from './actionController.js';

let brainWasActive = false;
let brainActionResult = null;
let brainMeleePulsePhase = true;
let brainLastMeleeToggle = 0;

let brainAutoRejoinVisibleSince = 0;
let brainLastAutoRejoinClickAt = 0;

const BRAIN_MATRIX_CACHE_MS = 75;
let brainCachedMatrix = null;
let brainLastMatrixAt = 0;
let brainLastHazardCount = 0;
let brainLastOutOfAmmo = false;
let brainLastStickyKey = null;

export function disengageAllAutomatic() {
  tpResetState();
  acResetState();
  const im = getInputManager();
  mcDisengage(im);

  brainCachedMatrix = null;
  brainLastMatrixAt = 0;
  brainLastHazardCount = 0;
  brainLastOutOfAmmo = false;
  brainLastStickyKey = null;

  if (!brainWasActive && !state.allAutoAimTarget && state.allAutoModeLabel === 'IDLE') return;
  brainWasActive = false;
  brainActionResult = null;
  brainMeleePulsePhase = true;
  brainLastMeleeToggle = 0;

  state.allAutoModeLabel = 'IDLE';
  state.allAutoGoalPos = null;
  state.allAutoGoalLabel = '';
  state.allAutoAimTarget = null;
  state.allAutoLastAimKey = null;
  state.allAutoTargetObs = null;
  state.allAutoCoverPos = null;
  state.allAutoPathPoints = [];
  state.allAutoTourStops = [];
  state.allAutoBypassObstacles = false;
  state.hasTarget = false;
  state.isAimLocked = false;
  state.lockedTarget = null;

  disengageAutoFire();
}

function brainCollectHazards(localPos, nowMs = performance.now()) {
  const hazards = [];
  if (!localPos || projectileRegistry.size === 0) return hazards;
  for (const [id, rec] of projectileRegistry.entries()) {
    const p = rec?.projectile;
    if (!p || p.dead || p.destroyed || p._suroiExploded) continue;

    // Only REAL lethal throwables: definition must be hydrated (otherwise meta defaults to a phantom 120-dmg frag!)
    if (!rec.hasDefinition || rec.isBulletSpawned) continue;
    if (!(rec.damage > 0) || !(rec.blastRadiusMax > 0)) continue;
    if (/smoke|confetti|flare|seed/.test(String(rec.idString || '').toLowerCase()) && !(rec.damage > 0)) continue;

    // Purge already-exploded / stale projectiles immediately so they cannot lock DODGE EXPLOSIVE
    if (!rec.isC4) {
      const age = nowMs - (rec.spawnTime || 0);
      if (age > (rec.fuseTime || 4000) + 250) {
        p._suroiExploded = true;
        projectileRegistry.delete(id);
        continue;
      }
    } else if (!rec.c4Activated) {
      continue;
    } else if (nowMs - (rec.c4ActivatedTime || 0) > (rec.fuseTime || 750) + 350) {
      p._suroiExploded = true;
      projectileRegistry.delete(id);
      continue;
    }

    const pos = wmGetObjectPos(p);
    if (!pos) continue;
    const radius = (rec.blastRadiusMax || 8) + 4.0;
    const d = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
    if (d < radius + 14) {
      hazards.push({ id, x: pos.x, y: pos.y, radius, dist: d, isC4: !!rec.isC4, activated: !!rec.c4Activated });
    }
  }
  return hazards;
}

function brainIsElementVisible(el) {
  if (!el) return false;
  try {
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch (_) {
    return false;
  }
}

function brainCheckAutoRejoin(now) {
  if (typeof document === 'undefined') {
    brainAutoRejoinVisibleSince = 0;
    return false;
  }

  let overlayVisible = false;
  let targetBtn = null;
  const gameOverOverlay = document.getElementById('game-over-overlay');
  if (brainIsElementVisible(gameOverOverlay)) {
    overlayVisible = true;
    const playAgainBtn = document.getElementById('btn-play-again');
    if (brainIsElementVisible(playAgainBtn) && !playAgainBtn.disabled && !playAgainBtn.classList.contains('btn-disabled')) {
      targetBtn = playAgainBtn;
    }
  } else {
    const splashUi = document.getElementById('splash-ui');
    if (brainIsElementVisible(splashUi)) {
      overlayVisible = true;
      const playSoloBtn = document.getElementById('btn-play-solo');
      if (brainIsElementVisible(playSoloBtn) && !playSoloBtn.disabled && !playSoloBtn.classList.contains('btn-disabled')) {
        targetBtn = playSoloBtn;
      }
    }
  }

  if (!overlayVisible) {
    brainAutoRejoinVisibleSince = 0;
    return false;
  }

  if (!config.allAutoAutoRejoin || !targetBtn) {
    brainAutoRejoinVisibleSince = 0;
    return true;
  }

  if (!brainAutoRejoinVisibleSince) {
    brainAutoRejoinVisibleSince = now;
    return true;
  }

  if (now - brainAutoRejoinVisibleSince >= 1200 && now - brainLastAutoRejoinClickAt >= 1800) {
    brainLastAutoRejoinClickAt = now;
    try { targetBtn.click(); } catch (_) {}
  }
  return true;
}

function brainBuildDecisionContext(player, now) {
  const im = getInputManager();
  const sense = aiReadSelfSense(now);
  const localPos = sense.localPos;
  if (!localPos) return null;

  const game = window.Game || window.__SUROI_GAME__;
  const pool = window.__SUROI_OBJECT_POOL__ || (game && game.objects);
  const obstacles = getObstaclesList();
  const buildings = wmCollectAllBuildings(pool);
  const allLoots = wmCollectAllLoot(pool);
  const hazards = brainCollectHazards(localPos, now);

  wmCheckInventoryRejectionBanner(localPos, allLoots, now);

  let nearestEnemy = null;
  let nearestEnemyDist = Infinity;
  let nearestEnemyPos = null;
  let nearestSameFloorEnemy = null;
  let nearestSameFloorDist = Infinity;

  for (const enemy of (state.enemies || [])) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
    const ep = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!ep) continue;
    const d = Math.hypot(ep.x - localPos.x, ep.y - localPos.y);
    if (d < nearestEnemyDist) {
      nearestEnemyDist = d;
      nearestEnemy = enemy;
      nearestEnemyPos = ep;
    }
    if (enemy.isSameFloor !== false && d < nearestSameFloorDist) {
      nearestSameFloorDist = d;
      nearestSameFloorEnemy = enemy;
    }
  }

  const combatRadius = config.allAutoHuntEnemies ? 400 : 75;
  const enemyInCombatRange = !!nearestEnemy && nearestEnemyDist < combatRadius;
  const enemySameFloor = !!nearestSameFloorEnemy && nearestSameFloorDist < 70;

  let weaponData = getActiveWeaponData(player);
  if ((weaponData.isMelee || weaponData.isThrowable) && sense.usableGuns.length > 0) {
    const sortedUsable = sense.usableGuns.slice().sort((a, b) => (b.rank ?? b.score ?? 0) - (a.rank ?? a.score ?? 0));
    const probeGun = sortedUsable[0];
    if (probeGun && (probeGun.def || probeGun.item)) {
      weaponData = getActiveWeaponData({ activeItem: probeGun.def || probeGun.item });
    }
  }
  let enemyLines = [];
  if (!weaponData.isMelee && !weaponData.isThrowable) {
    enemyLines = computeAllEnemyBulletLines(localPos, weaponData, sense.playerLayer, now);
    state.fullAssistLines = enemyLines;
  } else {
    state.fullAssistLines = [];
  }

  const hasHealthMeds = sense.items.gauze > 0 || sense.items.medikit > 0 || (sense.infected && sense.items.vaccine_syringe > 0);

  return {
    now,
    player,
    im,
    sense,
    localPos,
    pool,
    obstacles,
    buildings,
    allLoots,
    hazards,
    enemyLines,
    nearestEnemy,
    nearestEnemyDist,
    nearestEnemyPos,
    nearestSameFloorEnemy,
    nearestSameFloorDist,
    enemyInCombatRange,
    enemySameFloor,
    hasHealthMeds,
    outOfAmmoNeedRetreat: false
  };
}

export function updateAllAutomaticTargeting() {
  if (!config.enabled || !config.allAutomatic) {
    if (brainWasActive) disengageAllAutomatic();
    brainAutoRejoinVisibleSince = 0;
    return;
  }

  const now = performance.now();
  if (brainCheckAutoRejoin(now)) {
    disengageAllAutomatic();
    return;
  }

  const player = state.localPlayer;
  if (!player || player.dead || player.destroyed || player.downed) {
    disengageAllAutomatic();
    return;
  }

  brainAutoRejoinVisibleSince = 0;
  brainWasActive = true;
  wmResetIfNewPlayer(player.id);

  brainActionResult = null;
  state.allAutoTargetObs = null;
  state.allAutoCoverPos = null;
  state.allAutoBypassObstacles = false;

  const ctx = brainBuildDecisionContext(player, now);
  if (!ctx) return;

  // 1. Pre-evaluate Action Signals (Melee <0.5m Override, Out-of-Ammo CAT_16, Damage Trigger, Lines)
  const pre = acPreEvaluate(ctx);
  ctx.outOfAmmoNeedRetreat = pre.outOfAmmoNeedRetreat;

  // 2. Navigation Layer (Priority Matrix + Tour Planner + Movement Controller)
  // Cache priorityMatrix for 75ms on steady frames (immediately bypass on hazards / ammo / damage / gas / missing stop)
  const curStickyKey = tpGetStickyKey();
  const canReuseMatrix = !!(
    brainCachedMatrix &&
    (now - brainLastMatrixAt) < BRAIN_MATRIX_CACHE_MS &&
    ctx.hazards.length === 0 &&
    brainLastHazardCount === 0 &&
    ctx.outOfAmmoNeedRetreat === brainLastOutOfAmmo &&
    curStickyKey !== null &&
    curStickyKey === brainLastStickyKey &&
    !pre.recentEnemyDamage &&
    !ctx.sense.gas?.inGas
  );

  let matrix = brainCachedMatrix;
  if (canReuseMatrix) {
    // Keep live enemy positions & distances fresh during matrix reuse ticks
    for (const g of matrix.rankedGoals) {
      if (g && g.cat === 'CAT_11' && g.enemy?.player && !g.enemy.player.dead && !g.enemy.player.destroyed) {
        const ep = g.enemy.enemyWorldPos || getPlayerWorldPosition(g.enemy.player);
        if (ep) {
          g.pos = ep;
          g.dist = Math.hypot(ep.x - ctx.localPos.x, ep.y - ctx.localPos.y);
        }
      }
    }
  } else {
    matrix = pmBuildGoalPriorityMatrix(ctx, curStickyKey);
    brainCachedMatrix = matrix;
    brainLastMatrixAt = now;
    brainLastHazardCount = ctx.hazards.length;
    brainLastOutOfAmmo = ctx.outOfAmmoNeedRetreat;
    brainLastStickyKey = curStickyKey;
  }

  const order = tpBuildMovementOrder(matrix, ctx);
  const moveRes = mcExecuteMovementOrder(order, ctx, {
    chosenLine: pre.chosenLine,
    bestGun: pre.bestGun,
    meleeOverrideActive: pre.meleeOverrideActive,
    meleeTargetEnemy: pre.meleeTargetEnemy
  });

  // 3. Action Layer (Combat > Heal > Reload > Adrenaline + Melee Override + Hands Loot/Breach)
  brainActionResult = acExecuteActionLayer(ctx, pre, order, moveRes);
}

function brainPulseMeleeAttack(im, player, now) {
  const item = player?.activeItem;
  const def = item?.definition || item;
  const fireMode = def?.fireMode !== undefined ? def.fireMode : (item?.fireMode !== undefined ? item.fireMode : 0);

  if (fireMode === 2 || fireMode === 'auto') {
    im.attacking = true;
    state.autoFireActive = true;
    return;
  }

  const holdMs = brainMeleePulsePhase ? 55 : 45;
  if (now - brainLastMeleeToggle >= holdMs) {
    brainMeleePulsePhase = !brainMeleePulsePhase;
    brainLastMeleeToggle = now;
  }
  im.attacking = brainMeleePulsePhase;
  state.autoFireActive = true;
}

export function updateAllAutomaticActions() {
  if (!config.enabled || !config.allAutomatic) return;

  const player = state.localPlayer;
  const im = getInputManager();
  if (!player || player.dead || player.destroyed || player.downed || !im) {
    disengageAutoFire();
    return;
  }

  const now = performance.now();
  const localPos = getPlayerWorldPosition(player);
  if (!localPos) {
    disengageAutoFire();
    return;
  }

  const act = brainActionResult;
  const weapon = getActiveWeaponData(player);
  const playerLayer = typeof player.layer === 'number' ? player.layer : 0;
  const curAngle = typeof state.assistedAngle === 'number' ? state.assistedAngle : (im.rotation || 0);

  // 1. Melee Override Combat Strikes (< 0.5m .. > 0.8m)
  if (!config.allAutoGunOnly && act?.isMeleeCombat && isMeleeWeapon(player)) {
    const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
    const pursuingLocked = !!(meleeApi && meleeApi.isPursuing && meleeApi.targetPlayer === act.activeEnemy?.player);
    const inMeleeStrike = (pursuingLocked && meleeApi.inHitRange) || act.meleeCombatDist <= act.meleeCombatReach;
    const diff = Math.abs(normalizeAngle(curAngle - act.meleeCombatAngle));
    if (inMeleeStrike && (pursuingLocked || diff < 0.65)) {
      brainPulseMeleeAttack(im, player, now);
      return;
    }
    disengageAutoFire();
    return;
  }

  // 2. Action Layer Firearm Firing (Tier 1 Combat)
  if (act?.hasFireableGunTarget && act.activeCombatLine && !weapon.isMelee && !weapon.isThrowable) {
    if (isBulletLineAlignedAndClear(act.activeCombatLine, curAngle, localPos, weapon, playerLayer) && isGunReadyToFire(player)) {
      acNotifyShotFired(now);
      executeAutoFire(player, weapon);
      return;
    }
    disengageAutoFire();
    return;
  }

  // 3. Container / Yellow-Wall Breaching Strikes
  if (state.allAutoTargetObs && !state.allAutoTargetObs.dead && !state.allAutoTargetObs.destroyed && isMeleeWeapon(player) && act) {
    const diff = Math.abs(normalizeAngle(curAngle - act.targetObsAngle));
    if (act.targetObsDist <= act.targetObsReach && diff < 0.65) {
      brainPulseMeleeAttack(im, player, now);
      return;
    }
    disengageAutoFire();
    return;
  }

  if (state.autoFireActive) {
    disengageAutoFire();
  }
}
