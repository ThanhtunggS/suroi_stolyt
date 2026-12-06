/**
 * @file scanner.js
 * @description Scene scanner and entity detection: identifies local player, enemy players,
 * computes lead positions via ballistic intercept solver, and populates state.enemies.
 */

import { state } from './core/state.js';
import { config } from './config/config.js';
import { clamp } from './math/geometry.js';
import {
  playerRegistry,
  projectileRegistry,
  registerPlayerInstance,
  registerProjectileInstance,
  registerLootInstance,
  registerBuildingInstance,
  bindLocalPlayerRotation,
  hookBulletsCollection,
  getPlayerDamageData,
  getLocalPlayerID,
  playerDamageMap
} from './core/hooks.js';
import { getActiveWeaponData, isThrowableItem } from './data/weapons.js';
import {
  getPlayerWorldPosition,
  getLocalPlayerVelocity,
  getEntityKey,
  updateEntityVelocity,
  trackedWorldVelocities
} from './core/kinematics.js';
import { calculateBallisticIntercept } from './ballistics/intercept.js';
import { resolveDecisiveHoverAutoAim } from './aim/controller.js';

export function scanGameEntities() {
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const now = performance.now();
  const enemies = [];

  // Hook bullets collection if Game singleton is present
  const game = window.Game || window.__SUROI_GAME__;
  if (game && game.bullets) {
    hookBulletsCollection(game.bullets);
  }

  // Sync live players (category 0) & projectiles (category 7) from ObjectPool
  const pool = window.__SUROI_OBJECT_POOL__ || (game && game.objects);
  if (pool && typeof pool.getCategory === 'function') {
    try {
      const playerSet = pool.getCategory(0);
      if (playerSet) {
        for (const pl of playerSet) {
          if (pl) registerPlayerInstance(pl);
        }
      }
      const projSet = pool.getCategory(7);
      if (projSet) {
        for (const p of projSet) {
          if (p) registerProjectileInstance(p);
        }
      }
      const lootSet = pool.getCategory(3);
      if (lootSet) {
        for (const l of lootSet) {
          if (l) registerLootInstance(l);
        }
      }
      const bldSet = pool.getCategory(4);
      if (bldSet) {
        for (const b of bldSet) {
          if (b) registerBuildingInstance(b);
        }
      }
    } catch (_) {}
  }

  // Sync C4 activation states & purge dead projectiles
  if (projectileRegistry.size > 0) {
    for (const [id, rec] of projectileRegistry.entries()) {
      const p = rec.projectile;
      if (!p || p.destroyed || p.dead) {
        projectileRegistry.delete(id);
        continue;
      }
      if (rec.isC4 && p.activated && !rec.c4Activated) {
        rec.c4Activated = true;
        rec.c4ActivatedTime = now;
        rec.fuseTime = rec.baseFuseTime || 750;
      }
    }
  }

  // 1. Identify Local Player first
  let detectedLocal = null;
  const gameInstance = window.Game || window.__SUROI_GAME__;
  if (gameInstance && gameInstance.activePlayer && !gameInstance.activePlayer.dead && !gameInstance.activePlayer.destroyed) {
    detectedLocal = gameInstance.activePlayer;
  } else {
    const activeID = gameInstance
      ? (typeof gameInstance.activePlayerID === 'number' && gameInstance.activePlayerID >= 0
          ? gameInstance.activePlayerID
          : (typeof gameInstance._suroiActivePlayerID === 'number' && gameInstance._suroiActivePlayerID >= 0
              ? gameInstance._suroiActivePlayerID
              : -1))
      : -1;

    for (const player of playerRegistry) {
      if (!player || player.destroyed || player.dead) continue;
      if (player.isActivePlayer === true || (activeID >= 0 && player.id === activeID)) {
        detectedLocal = player;
        break;
      }
    }
  }

  // Fallback: pick the SINGLE player closest to screen center only if no localPlayer is currently known
  if (!detectedLocal && (!state.localPlayer || state.localPlayer.dead || state.localPlayer.destroyed)) {
    let minLocalDist = 35;
    for (const player of playerRegistry) {
      if (!player || player.destroyed || player.dead) continue;
      const container = player.container;
      if (!container || container.destroyed) continue;

      let globalPos;
      try {
        globalPos = container.toGlobal({ x: 0, y: 0 });
      } catch (_) {
        continue;
      }
      if (!globalPos || isNaN(globalPos.x) || isNaN(globalPos.y)) continue;

      const distFromCenter = Math.hypot(globalPos.x - cx, globalPos.y - cy);
      if (distFromCenter < minLocalDist) {
        minLocalDist = distFromCenter;
        detectedLocal = player;
      }
    }
  }

  if (detectedLocal) {
    state.localPlayer = detectedLocal;
    if (detectedLocal.container) {
      bindLocalPlayerRotation(detectedLocal.container);
    }
  } else if (state.localPlayer && (state.localPlayer.dead || state.localPlayer.destroyed)) {
    state.localPlayer = null;
  }

  // Keep true camera pixelsPerWorldUnit updated from localPlayer container
  if (state.localPlayer?.container && !state.localPlayer.container.destroyed) {
    try {
      const p0 = state.localPlayer.container.toGlobal({ x: 0, y: 0 });
      const p1 = state.localPlayer.container.toGlobal({ x: 20, y: 0 });
      if (p0 && p1 && !isNaN(p0.x) && !isNaN(p1.x)) {
        const pxPerUnit = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (pxPerUnit > 0.5) {
          state.pixelsPerWorldUnit = pxPerUnit;
        }
      }
    } catch (_) {}
  }

  const localID = getLocalPlayerID();
  const localLayer = typeof state.localPlayer?.layer === 'number' ? state.localPlayer.layer : 0;
  const weaponData = getActiveWeaponData(state.localPlayer);
  const localWorldPos = getPlayerWorldPosition(state.localPlayer) || { x: 0, y: 0 };
  const localWorldVel = state.localPlayer
    ? getLocalPlayerVelocity(state.localPlayer, localWorldPos, now)
    : { vx: 0, vy: 0 };
  state.localWorldVel = localWorldVel;

  // 2. Scan all enemy players & dummies (INCLUDING underground / different-floor players)
  for (const player of playerRegistry) {
    if (!player || player.destroyed || player.dead) {
      playerRegistry.delete(player);
      if (player.id !== undefined) {
        trackedWorldVelocities.delete(player.id);
        playerDamageMap.delete(player.id);
      }
      continue;
    }

    if (player === state.localPlayer || player.isActivePlayer === true) continue;
    if (localID >= 0 && player.id === localID) continue;

    const container = player.container;
    if (!container || container.destroyed) {
      playerRegistry.delete(player);
      continue;
    }

    // Filter teammates in squad mode (unless testing with teammates enabled)
    if (player.teammateName && !config.targetTeammates) {
      continue;
    }

    const fallbackPxPerUnit = state.pixelsPerWorldUnit || 20;
    const rawWorldPos = getPlayerWorldPosition(player);
    let globalPos = null;
    let radiusPos = null;

    if (container.visible !== false && container.renderable !== false) {
      try {
        globalPos = container.toGlobal({ x: 0, y: 0 });
        radiusPos = container.toGlobal({ x: 45, y: 0 });
      } catch (_) {}
    }

    if ((!globalPos || isNaN(globalPos.x) || isNaN(globalPos.y)) && rawWorldPos) {
      globalPos = {
        x: cx + (rawWorldPos.x - localWorldPos.x) * fallbackPxPerUnit,
        y: cy + (rawWorldPos.y - localWorldPos.y) * fallbackPxPerUnit
      };
      radiusPos = {
        x: globalPos.x + 2.25 * fallbackPxPerUnit,
        y: globalPos.y
      };
    }

    if (!globalPos || isNaN(globalPos.x) || isNaN(globalPos.y)) continue;

    const distFromCenter = Math.hypot(globalPos.x - cx, globalPos.y - cy);
    // Only use screen-center guard if localPlayer identity is somehow completely unknown
    if (!state.localPlayer && localID < 0 && distFromCenter < 2) {
      continue;
    }

    const enemyScreenX = globalPos.x;
    const enemyScreenY = globalPos.y;

    const rawRadiusPx = (radiusPos && !isNaN(radiusPos.x) && !isNaN(radiusPos.y))
      ? Math.hypot(radiusPos.x - globalPos.x, radiusPos.y - globalPos.y)
      : (2.25 * fallbackPxPerUnit);
    const bodyRadiusScreen = Math.max(16, rawRadiusPx);
    const pixelsPerWorldUnit = rawRadiusPx > 1
      ? (rawRadiusPx / 2.25)
      : (state.pixelsPerWorldUnit || bodyRadiusScreen / 2.25);

    const enemyLayer = typeof player.layer === 'number' ? player.layer : localLayer;
    const layerDiff = enemyLayer - localLayer;
    const isSameFloor = Math.abs(layerDiff) <= 1;

    const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (window.InputManager && isThrowableItem(window.InputManager.item));
    const targetScale = clamp(config.zoneScale || 1.5, 1.0, 3.0);
    let radiusMultiplier = targetScale;
    if (isHoldingThrowable) {
      radiusMultiplier = 8.5; // Significantly wider assist circle for grenade locking
    } else if (config.adaptiveRadius) {
      const t = clamp((distFromCenter - config.closeRangePx) / (config.farRangePx - config.closeRangePx), 0, 1);
      const minScale = Math.max(1.0, targetScale * 0.75);
      radiusMultiplier = targetScale - (targetScale - minScale) * t;
    }

    const assistRadiusScreen = bodyRadiusScreen * radiusMultiplier;

    // Track enemy in pure WORLD coordinates
    const enemyWorldPos = rawWorldPos || {
      x: localWorldPos.x + (enemyScreenX - cx) / pixelsPerWorldUnit,
      y: localWorldPos.y + (enemyScreenY - cy) / pixelsPerWorldUnit
    };

    const entityKey = getEntityKey(player);
    const enemyWorldVel = updateEntityVelocity(entityKey, enemyWorldPos, now);

    // Exact Ballistic Intercept Calculation
    const intercept = calculateBallisticIntercept(
      localWorldPos,
      localWorldVel,
      enemyWorldPos,
      enemyWorldVel,
      weaponData
    );

    // Project impact world position to screen coordinates
    const leadScreenX = cx + (intercept.impactWorldX - localWorldPos.x) * pixelsPerWorldUnit;
    const leadScreenY = cy + (intercept.impactWorldY - localWorldPos.y) * pixelsPerWorldUnit;

    const damageData = getPlayerDamageData(player);

    enemies.push({
      player,
      container,
      enemyWorldPos,
      layer: enemyLayer,
      layerDiff,
      isSameFloor,
      screenX: enemyScreenX,
      screenY: enemyScreenY,
      distFromCenter,
      bodyRadiusScreen,
      radiusMultiplier,
      assistRadiusScreen,
      grenadeAssistRadiusScreen: assistRadiusScreen,
      isThrowableZone: isHoldingThrowable,
      leadScreenX,
      leadScreenY,
      predictedAimAngle: intercept.aimAngle,
      directAimAngle: intercept.directAimAngle,
      impactWorldX: intercept.impactWorldX,
      impactWorldY: intercept.impactWorldY,
      hasLead: intercept.hasLead,
      flightTime: intercept.flightTime,
      enemySpeed: Math.hypot(enemyWorldVel.vx, enemyWorldVel.vy),
      enemyWorldVel,
      damageDealt: damageData.damageDealt,
      bodyDamageDealt: damageData.bodyDamageDealt,
      shieldDamageDealt: damageData.shieldDamageDealt,
      hitCount: damageData.hitCount,
      inCombat: damageData.inCombat,
      combatTimeLeft: damageData.combatTimeLeft,
      isDowned: !!player.downed,
      isDead: !!player.dead
    });
  }

  state.enemies = enemies;
}
