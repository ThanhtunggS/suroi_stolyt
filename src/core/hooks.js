/**
 * Suroi Entity Interceptor, ObjectPool & Native PIXI Scene Graph Hooks
 */
import { state } from './state.js';
import { config } from '../config/config.js';
import {
  getGunDamageData,
  getMeleeDamageData,
  getThrowableMeta,
  calculateNetDamage
} from '../data/weapons.js';

export const playerRegistry = new Set();
export const projectileRegistry = new Map();
export let ContainerProto = null;
export const floatingCombatTexts = [];

export const obstacleRegistry = (typeof window !== 'undefined' && (window.__SUROI_AIM_OBSTACLES__ || window.__SUROI_SHARED_OBSTACLES__)) || new Set();
export const lootRegistry = (typeof window !== 'undefined' && window.__SUROI_AIM_LOOTS__) || new Set();
export const buildingRegistry = (typeof window !== 'undefined' && window.__SUROI_AIM_BUILDINGS__) || new Set();
if (typeof window !== 'undefined') {
  window.__SUROI_SHARED_OBSTACLES__ = obstacleRegistry;
  window.__SUROI_AIM_OBSTACLES__ = obstacleRegistry;
  window.__SUROI_AIM_LOOTS__ = lootRegistry;
  window.__SUROI_AIM_BUILDINGS__ = buildingRegistry;
}

export const playerDamageMap = new Map();
let lastHitBullet = null;
let lastHitTarget = null;
let lastHitTime = 0;

export function getLocalPlayerID() {
  if (state.localPlayer && typeof state.localPlayer.id === 'number') {
    return state.localPlayer.id;
  }
  const game = window.Game || window.__SUROI_GAME__;
  if (game) {
    if (typeof game.activePlayerID === 'number' && game.activePlayerID >= 0) {
      return game.activePlayerID;
    }
    if (typeof game._suroiActivePlayerID === 'number' && game._suroiActivePlayerID >= 0) {
      return game._suroiActivePlayerID;
    }
    if (game.activePlayer && typeof game.activePlayer.id === 'number') {
      return game.activePlayer.id;
    }
  }
  return -1;
}

export function getPlayerDamageRecord(target) {
  if (!target) return null;
  const id = target.id !== undefined ? target.id : target._suroiTargetId;
  if (id === undefined) return null;
  let record = playerDamageMap.get(id);
  if (!record) {
    record = {
      id,
      target,
      damageDealt: 0,
      bodyDamageDealt: 0,
      shieldDamageDealt: 0,
      lastDamageDealtTime: 0,
      lastCombatTime: 0,
      hitCount: 0
    };
    playerDamageMap.set(id, record);
  }
  return record;
}

export function getPlayerDamageData(player) {
  if (!player) {
    return {
      damageDealt: 0,
      bodyDamageDealt: 0,
      shieldDamageDealt: 0,
      hitCount: 0,
      inCombat: false,
      combatTimeLeft: 0,
      lastCombatTime: 0
    };
  }

  const record = getPlayerDamageRecord(player);
  if (!record) {
    return {
      damageDealt: 0,
      bodyDamageDealt: 0,
      shieldDamageDealt: 0,
      hitCount: 0,
      inCombat: false,
      combatTimeLeft: 0,
      lastCombatTime: 0
    };
  }

  const now = performance.now();

  // Reset damage dealt to 0 after exiting combat (>10s without damage dealt between the two players)
  if (record.damageDealt > 0 && record.lastCombatTime > 0) {
    if (now - record.lastCombatTime > 10000) {
      if (!player.dead) {
        record.damageDealt = 0;
        record.bodyDamageDealt = 0;
        record.shieldDamageDealt = 0;
        record.hitCount = 0;
        record.lastDamageDealtTime = 0;
        record.lastCombatTime = 0;
      }
    }
  }

  const combatElapsed = record.lastCombatTime > 0 ? (now - record.lastCombatTime) : Infinity;
  const inCombat = combatElapsed < 10000 && record.damageDealt > 0;
  const combatTimeLeft = inCombat ? Math.max(0, (10000 - combatElapsed) / 1000) : 0;

  return {
    damageDealt: record.damageDealt,
    bodyDamageDealt: record.bodyDamageDealt,
    shieldDamageDealt: record.shieldDamageDealt,
    hitCount: record.hitCount,
    inCombat,
    combatTimeLeft,
    lastCombatTime: record.lastCombatTime
  };
}

export const getPlayerHealthData = getPlayerDamageData;

export function applyDamageToPlayer(target, netDamage, shieldDamage, isShieldHit, hitPos, hitType, isOurHit = true) {
  if (!target) return;
  const now = performance.now();
  const record = getPlayerDamageRecord(target);

  if (isOurHit && record) {
    const totalHit = Math.max(0, netDamage || 0) + Math.max(0, shieldDamage || 0);
    if (totalHit > 0) {
      record.damageDealt += totalHit;
      record.bodyDamageDealt += Math.max(0, netDamage || 0);
      record.shieldDamageDealt += Math.max(0, shieldDamage || 0);
      record.hitCount++;
      record.lastDamageDealtTime = now;
      record.lastCombatTime = now;
    }

    // Floating combat damage text (No emojis, clean typography) - ONLY shown for hits dealt by us!
    let text = '';
    let color = '#ef4444';
    if (isShieldHit && shieldDamage > 0) {
      text = `SHIELD -${Math.round(shieldDamage)}`;
      color = '#38bdf8';
    } else if (netDamage > 0) {
      text = `-${Math.round(netDamage)}`;
      color = target.equipment?.vest || target.equipment?.helmet ? '#facc15' : '#ef4444';
    }

    if (text) {
      floatingCombatTexts.push({
        id: Math.random(),
        text,
        color,
        worldX: hitPos?.x ?? target.position?.x ?? 0,
        worldY: hitPos?.y ?? target.position?.y ?? 0,
        startTime: now,
        duration: 850
      });
      if (floatingCombatTexts.length > 30) {
        floatingCombatTexts.shift();
      }
    }
  } else if (record) {
    // Enemy hit local player or interaction occurred
    record.lastCombatTime = now;
  }
}

export function handleBulletCollisions(bullet, collisions) {
  if (!bullet || !collisions || !Array.isArray(collisions) || collisions.length === 0) return;

  const localID = getLocalPlayerID();
  const isOurBullet = (localID >= 0 && bullet.sourceID === localID)
    || (state.localPlayer && bullet.sourceID === state.localPlayer.id)
    || (window.__SUROI_GAME__ && bullet.sourceID === window.__SUROI_GAME__.activePlayerID);

  if (!bullet.__processedHitIDs) {
    bullet.__processedHitIDs = new Set();
  }

  for (const col of collisions) {
    if (!col || !col.dealDamage || !col.object) continue;
    const target = col.object;
    if (!target.isPlayer || target.dead) continue;

    // If enemy bullet hit local player, refresh lastCombatTime for that enemy
    if (target.id === localID || target === state.localPlayer) {
      const enemyID = bullet.sourceID;
      if (typeof enemyID === 'number' && enemyID >= 0 && enemyID !== localID) {
        const rec = playerDamageMap.get(enemyID);
        if (rec) rec.lastCombatTime = performance.now();
      }
      continue;
    }

    if (bullet.__processedHitIDs.has(target.id)) continue;
    bullet.__processedHitIDs.add(target.id);

    lastHitBullet = bullet;
    lastHitTarget = target;
    lastHitTime = performance.now();

    const bulletDef = bullet.definition;
    const activeGun = state.localPlayer?.activeItem;
    const rawId = bulletDef?.idString || '';
    const gunId = rawId.endsWith('_bullet') ? rawId.slice(0, -7) : (rawId || activeGun?.idString || '');
    const gunData = getGunDamageData(gunId);
    const baseDmg = typeof bulletDef?.damage === 'number' && bulletDef.damage > 0 ? bulletDef.damage : gunData.damage;

    const reflectionCount = typeof bullet.reflectionCount === 'number' ? bullet.reflectionCount : 0;
    const reflectionMod = 1 / (reflectionCount + 1);
    const damageMod = (bullet.modifiers?.damage ?? 1) * reflectionMod;

    const netResult = calculateNetDamage(baseDmg, isOurBullet ? state.localPlayer : null, target, 'bullet', damageMod);

    applyDamageToPlayer(
      target,
      netResult.netDamage,
      netResult.shieldDamage,
      netResult.isShieldHit,
      col.intersection?.point || target.position,
      'bullet',
      isOurBullet
    );
  }
}

export function handlePlayerHitEffect(targetPlayer, position, angle, sound) {
  if (!targetPlayer || targetPlayer.dead) return;
  const localID = getLocalPlayerID();
  if (targetPlayer.id === localID || targetPlayer === state.localPlayer) return;

  const now = performance.now();

  // If already handled by bullet collision in the last 60ms, skip duplicate
  if (lastHitTarget === targetPlayer && (now - lastHitTime < 60)) {
    return;
  }

  // 1. Fallback Gun Bullet Hit via active bullet
  const bullet = window.__currentActiveBullet;
  if (bullet) {
    const isOurBullet = (localID >= 0 && bullet.sourceID === localID)
      || (state.localPlayer && bullet.sourceID === state.localPlayer.id)
      || (window.__SUROI_GAME__ && bullet.sourceID === window.__SUROI_GAME__.activePlayerID);

    const bulletDef = bullet.definition;
    const activeGun = state.localPlayer?.activeItem;
    const rawId = bulletDef?.idString || '';
    const gunId = rawId.endsWith('_bullet') ? rawId.slice(0, -7) : (rawId || activeGun?.idString || '');
    const baseDmg = typeof bulletDef?.damage === 'number' && bulletDef.damage > 0 ? bulletDef.damage : getGunDamageData(gunId).damage;
    const reflectionCount = bullet.reflectionCount || 0;
    const damageMod = (bullet.modifiers?.damage ?? 1) / (reflectionCount + 1);

    const netResult = calculateNetDamage(baseDmg, isOurBullet ? state.localPlayer : null, targetPlayer, 'bullet', damageMod);
    applyDamageToPlayer(targetPlayer, netResult.netDamage, netResult.shieldDamage, netResult.isShieldHit, position, 'bullet', isOurBullet);
    return;
  }

  // 2. MELEE HIT
  if (state.localMeleeActiveUntil && now < state.localMeleeActiveUntil) {
    const tPos = targetPlayer.position;
    const lPos = state.localPlayer?.position;
    if (tPos && lPos) {
      const dist = Math.hypot(tPos.x - lPos.x, tPos.y - lPos.y);
      if (dist <= 5.5) {
        const meleeItem = state.localMeleeItem || state.localPlayer?.activeItem;
        const meleeId = meleeItem?.idString || 'fists';
        const baseDmg = getMeleeDamageData(meleeId);

        const netResult = calculateNetDamage(baseDmg, state.localPlayer, targetPlayer, 'melee', 1.0);
        applyDamageToPlayer(targetPlayer, netResult.netDamage, netResult.shieldDamage, netResult.isShieldHit, position, 'melee');
        return;
      }
    }
  }

  // 3. BLEED DAMAGE
  if (sound === 'bleed') {
    applyDamageToPlayer(targetPlayer, 4.0, 0, false, position, 'bleed');
    return;
  }
}

export function handlePlayerPlayAnimation(player, anim) {
  if (!player) return;
  const localID = getLocalPlayerID();
  const isLocal = player.isActivePlayer || (localID >= 0 && player.id === localID) || player === state.localPlayer;
  const now = performance.now();

  // Track throwable cooking (3 = ThrowableCook) and throwing (4 = ThrowableThrow) for all players
  if (anim === 3 || anim === 'ThrowableCook' || (typeof anim === 'number' && anim === 3)) {
    player.__cookStartTime = now;
    player.__cookingItem = player.activeItem;
  } else if (anim === 4 || anim === 'ThrowableThrow' || (typeof anim === 'number' && anim === 4)) {
    const active = player.activeItem;
    const cookingItem = player.__cookingItem;
    const thrownItem = (active && (active.defType === 19 || active.defType === 'throwable' || typeof active.fuseTime === 'number'))
      ? active
      : (cookingItem || active);
    const sameCookedItem = !cookingItem || !thrownItem || cookingItem === thrownItem || cookingItem.idString === thrownItem.idString;
    const isCookable = thrownItem?.cookable === true;
    const cookDuration = (player.__cookStartTime && sameCookedItem && isCookable)
      ? Math.max(0, now - player.__cookStartTime)
      : 0;
    player.__lastCookDuration = cookDuration;
    player.__cookStartTime = 0;
    player.__cookingItem = null;
    player.__lastThrowTime = now;
    player.__lastThrownItem = thrownItem;
    if (isLocal) {
      state.lastThrownGrenadeTime = now;
      state.lastThrownGrenadeItem = thrownItem;
    }
  }

  if (!isLocal) return;

  // anim: 1 = Melee
  if (anim === 1 || anim === 'Melee') {
    state.localMeleeActiveUntil = now + (player.activeItem?.hitDelay ?? 50) + 250;
    state.localMeleeItem = player.activeItem;
  }
}

function purgeExplodedProjectilesNear(exp) {
  if (!exp || !exp.position || projectileRegistry.size === 0) return;
  const ex = exp.position.x;
  const ey = exp.position.y;
  for (const [id, rec] of projectileRegistry.entries()) {
    const p = rec?.projectile;
    if (!p) {
      projectileRegistry.delete(id);
      continue;
    }
    if (rec.isC4 && !rec.c4Activated) continue;
    const pos = p.position || (p.container?.position ? { x: p.container.position.x / 20, y: p.container.position.y / 20 } : null);
    if (!pos) continue;
    if (Math.hypot(pos.x - ex, pos.y - ey) <= 4.5) {
      p._suroiExploded = true;
      projectileRegistry.delete(id);
    }
  }
}

export function handleExplosionEvent(exp) {
  if (!exp || !exp.position) return;
  purgeExplodedProjectilesNear(exp);
  if (!exp.definition) return;
  const now = performance.now();
  const isOurGrenade = state.lastThrownGrenadeTime && (now - state.lastThrownGrenadeTime < 6000);
  if (!isOurGrenade) return;

  const expDef = exp.definition;
  const baseDmg = expDef.damage ?? 100;
  const minR = expDef.radius?.min ?? 8;
  const maxR = expDef.radius?.max ?? 25;
  const localID = getLocalPlayerID();

  for (const enemy of (state.enemies || [])) {
    const player = enemy.player;
    if (!player || player.dead || player.id === localID || player === state.localPlayer) continue;
    const pos = player.position;
    if (!pos) continue;

    const dist = Math.hypot(pos.x - exp.position.x, pos.y - exp.position.y);
    if (dist < maxR) {
      const falloff = dist <= minR ? 1.0 : Math.max(0, (maxR - dist) / (maxR - minR));
      const grossDmg = baseDmg * falloff;
      if (grossDmg > 0) {
        const netResult = calculateNetDamage(grossDmg, state.localPlayer, player, 'explosion', 1.0);
        applyDamageToPlayer(player, netResult.netDamage, netResult.shieldDamage, netResult.isShieldHit, pos, 'explosion');
      }
    }
  }
}

export function hookBulletPrototypes(bullet) {
  if (!bullet) return;
  let p = bullet;
  while (p && p !== Object.prototype) {
    if (typeof p.updateAndGetCollisions === 'function' && !p._suroiCollisionsHooked) {
      p._suroiCollisionsHooked = true;
      const origCollisions = p.updateAndGetCollisions;
      p.updateAndGetCollisions = function (delta, objects) {
        if (objects && !window.__SUROI_OBJECT_POOL__) {
          window.__SUROI_OBJECT_POOL__ = objects;
        }
        const collisions = origCollisions.apply(this, arguments);
        try {
          handleBulletCollisions(this, collisions);
        } catch (_) {}
        return collisions;
      };
    }

    if (typeof p.update === 'function' && !p._suroiUpdateHooked) {
      p._suroiUpdateHooked = true;
      const origUpdate = p.update;
      p.update = function (...args) {
        window.__currentActiveBullet = this;
        try {
          return origUpdate.apply(this, args);
        } finally {
          window.__currentActiveBullet = null;
        }
      };
    }

    p = Object.getPrototypeOf(p);
  }
}

export function hookBulletsCollection(bulletsSet) {
  if (!bulletsSet) return;
  if (typeof window !== 'undefined') {
    window.__SUROI_BULLETS_SET__ = bulletsSet;
  }
  if (bulletsSet._suroiHooked) return;
  bulletsSet._suroiHooked = true;

  const origAdd = bulletsSet.add;
  bulletsSet.add = function (bullet) {
    if (bullet) {
      hookBulletPrototypes(bullet);
    }
    return origAdd.apply(this, arguments);
  };

  for (const bullet of bulletsSet) {
    hookBulletPrototypes(bullet);
  }
}

export function hookGameInstance(game) {
  if (!game) return;
  if (game.bullets) {
    hookBulletsCollection(game.bullets);
  }

  const proto = Object.getPrototypeOf(game);
  if (proto && !proto._suroiProcessUpdateHooked && typeof proto.processUpdate === 'function') {
    proto._suroiProcessUpdateHooked = true;
    const origProcessUpdate = proto.processUpdate;
    proto.processUpdate = function (updateData) {
      try {
        if (updateData?.explosions && Array.isArray(updateData.explosions)) {
          for (const exp of updateData.explosions) {
            handleExplosionEvent(exp);
          }
        }
        if (updateData?.emotes && Array.isArray(updateData.emotes) && updateData.emotes.length > 0) {
          const buf = window.__SUROI_INCOMING_EMOTES__ || (window.__SUROI_INCOMING_EMOTES__ = []);
          const nowEm = performance.now();
          for (const em of updateData.emotes) {
            if (!em) continue;
            const senderId = em.playerID ?? em.playerId ?? em.id;
            if (senderId === undefined || senderId === null) continue;
            buf.push({
              playerID: senderId,
              definition: em.definition || em.emote || null,
              time: nowEm
            });
          }
          if (buf.length > 32) {
            buf.splice(0, buf.length - 32);
          }
        }
        if (updateData?.gas || updateData?.gasProgress !== undefined) {
          const gs = window.__SUROI_GAS_STATE__ || (window.__SUROI_GAS_STATE__ = {
            state: 0,
            currentDuration: 0,
            oldPosition: { x: 962, y: 962 },
            newPosition: { x: 962, y: 962 },
            position: { x: 962, y: 962 },
            oldRadius: 2048,
            newRadius: 2048,
            radius: 2048,
            progress: 0,
            timeLeft: 999
          });
          if (updateData.gas) {
            const g = updateData.gas;
            if (typeof g.state === 'number') gs.state = g.state;
            if (typeof g.currentDuration === 'number') gs.currentDuration = g.currentDuration;
            if (g.oldPosition && typeof g.oldPosition.x === 'number') gs.oldPosition = { x: g.oldPosition.x, y: g.oldPosition.y };
            if (g.newPosition && typeof g.newPosition.x === 'number') gs.newPosition = { x: g.newPosition.x, y: g.newPosition.y };
            if (typeof g.oldRadius === 'number') gs.oldRadius = g.oldRadius;
            if (typeof g.newRadius === 'number') gs.newRadius = g.newRadius;
            if (gs.state !== 2) {
              gs.position = { x: gs.oldPosition.x, y: gs.oldPosition.y };
              gs.radius = gs.oldRadius;
            }
          }
          if (typeof updateData.gasProgress === 'number') {
            const prog = Math.max(0, Math.min(1, updateData.gasProgress));
            gs.progress = prog;
            gs.timeLeft = Math.max(0, gs.currentDuration * (1 - prog));
            if (gs.state === 2) {
              gs.position = {
                x: gs.oldPosition.x + (gs.newPosition.x - gs.oldPosition.x) * prog,
                y: gs.oldPosition.y + (gs.newPosition.y - gs.oldPosition.y) * prog
              };
              gs.radius = gs.oldRadius + (gs.newRadius - gs.oldRadius) * prog;
            } else {
              gs.position = { x: gs.oldPosition.x, y: gs.oldPosition.y };
              gs.radius = gs.oldRadius;
            }
          }
        }
      } catch (_) {}
      return origProcessUpdate.apply(this, arguments);
    };
  }
}

export function registerPlayerInstance(playerObj) {
  if (!playerObj || playerRegistry.has(playerObj)) return;
  playerRegistry.add(playerObj);

  if (typeof playerObj.__normalizedHealth !== 'number') {
    playerObj.__normalizedHealth = 1.0;
  }
  if (typeof playerObj.__estimatedHP !== 'number') {
    playerObj.__estimatedHP = 100;
  }

  const proto = Object.getPrototypeOf(playerObj);
  if (proto) {
    if (!proto._suroiHealthHooked && typeof proto.updateHealthBar === 'function') {
      proto._suroiHealthHooked = true;
      const origProtoUpdate = proto.updateHealthBar;
      proto.updateHealthBar = function (normalizedHealth) {
        this.__normalizedHealth = typeof normalizedHealth === 'number' ? Math.max(0, Math.min(1, normalizedHealth)) : 1.0;
        this.__lastHealthUpdate = performance.now();
        return origProtoUpdate.apply(this, arguments);
      };
    }

    if (!proto._suroiHitEffectHooked && typeof proto.hitEffect === 'function') {
      proto._suroiHitEffectHooked = true;
      const origProtoHitEffect = proto.hitEffect;
      proto.hitEffect = function (position, angle, sound) {
        try {
          handlePlayerHitEffect(this, position, angle, sound);
        } catch (_) {}
        return origProtoHitEffect.apply(this, arguments);
      };
    }

    if (!proto._suroiPlayAnimationHooked && typeof proto.playAnimation === 'function') {
      proto._suroiPlayAnimationHooked = true;
      const origProtoPlayAnimation = proto.playAnimation;
      proto.playAnimation = function (anim) {
        try {
          handlePlayerPlayAnimation(this, anim);
        } catch (_) {}
        return origProtoPlayAnimation.apply(this, arguments);
      };
    }
  }

  if (!ContainerProto && playerObj.container) {
    ContainerProto = Object.getPrototypeOf(playerObj.container);
    hookContainerPrototype(ContainerProto);
  }
}

export function registerObstacleInstance(inst) {
  if (!inst || typeof inst !== 'object') return;
  if (inst.isLoot || inst.isPlayer || inst.isProjectile || inst.type === 0 || inst.type === 3 || inst.type === 7) return;
  if (!obstacleRegistry.has(inst)) {
    obstacleRegistry.add(inst);
  }
  if (inst.container && typeof inst.container === 'object') {
    try { inst.container._ownerObject = inst; } catch (_) {}
  }
}

export function registerLootInstance(inst) {
  if (inst && typeof inst === 'object' && !inst.destroyed && !inst.dead) {
    if (!lootRegistry.has(inst)) {
      lootRegistry.add(inst);
    }
    if (inst.container && typeof inst.container === 'object') {
      try { inst.container._ownerObject = inst; } catch (_) {}
    }
  }
}

export function registerBuildingInstance(inst) {
  if (inst && typeof inst === 'object' && !inst.destroyed && !inst.dead) {
    if (!buildingRegistry.has(inst)) {
      buildingRegistry.add(inst);
    }
    registerObstacleInstance(inst);
  }
}

function resolveProjectileOwnership(inst, meta, now) {
  let isOurThrowable = false;
  let cookOffset = 0;

  // Bullet-spawned projectiles (e.g. proj_seed, proj_seed_infected, proj_seed_infected_m202)
  // are never hand-thrown or cooked in hand.
  if (meta.isBulletSpawned) {
    return { isOurThrowable: false, cookOffset: 0 };
  }

  const localID = getLocalPlayerID();
  const projPos = (inst.position && (inst.position.x !== 0 || inst.position.y !== 0))
    ? inst.position
    : (inst.container?.position && (inst.container.position.x !== 0 || inst.container.position.y !== 0)
        ? { x: inst.container.position.x / 20, y: inst.container.position.y / 20 }
        : null);

  for (const p of playerRegistry) {
    if (!p || p.destroyed || p.dead) continue;
    const isLocal = p.isActivePlayer || (localID >= 0 && p.id === localID) || p === state.localPlayer;
    if (p.__lastThrowTime && (now - p.__lastThrowTime < 500)) {
      const thrownId = p.__lastThrownItem?.idString;
      if (thrownId && meta.idString && thrownId !== meta.idString) {
        continue;
      }
      if (projPos && p.position) {
        const d = Math.hypot(projPos.x - p.position.x, projPos.y - p.position.y);
        if (d < 8) {
          if (isLocal) isOurThrowable = true;
          if (meta.cookable) {
            cookOffset = p.__lastCookDuration || 0;
          }
          break;
        }
      } else if (isLocal) {
        isOurThrowable = true;
        if (meta.cookable) {
          cookOffset = p.__lastCookDuration || 0;
        }
        break;
      }
    }
  }

  if (!isOurThrowable && state.lastThrownGrenadeTime && (now - state.lastThrownGrenadeTime < 450)) {
    const localThrownId = state.lastThrownGrenadeItem?.idString;
    if (!localThrownId || !meta.idString || localThrownId === meta.idString) {
      isOurThrowable = true;
    }
  }

  return { isOurThrowable, cookOffset };
}

export function registerProjectileInstance(inst) {
  if (!inst || typeof inst !== 'object' || inst._suroiExploded) return;
  if (inst.isLoot === true || (typeof inst.type === 'number' && inst.type !== 7)) return;
  const id = inst.id !== undefined ? inst.id : (inst._suroiProjId || (inst._suroiProjId = Math.random()));
  const def = inst.definition || null;
  const hasDefinition = !!(def && (def.idString || typeof def.fuseTime === 'number'));
  const hasPosition = !!(
    (inst.position && (inst.position.x !== 0 || inst.position.y !== 0)) ||
    (inst.container?.position && (inst.container.position.x !== 0 || inst.container.position.y !== 0))
  );
  const now = performance.now();
  const firstSpawn = inst._suroiFirstSpawnTime || (inst._suroiFirstSpawnTime = now);

  if (projectileRegistry.has(id)) {
    const existing = projectileRegistry.get(id);

    // Hydrate real definition once updateFromData() assigns inst.definition after super(id)
    if (!existing.hasDefinition && hasDefinition) {
      const meta = getThrowableMeta(def);
      existing.definition = def;
      existing.idString = meta.idString;
      existing.name = meta.name;
      existing.shortLabel = meta.shortLabel;
      existing.isC4 = meta.isC4;
      existing.cookable = meta.cookable;
      existing.isBulletSpawned = meta.isBulletSpawned;
      existing.baseFuseTime = meta.fuseTime;
      existing.blastRadiusMin = meta.blastRadiusMin;
      existing.blastRadiusMax = meta.blastRadiusMax;
      existing.damage = meta.damage;
      existing.fuseTime = meta.fuseTime;
      existing.hasDefinition = true;
    }

    // Resolve owner and cook time once both definition and position are available
    if (existing.hasDefinition && !existing.ownerResolved && hasPosition) {
      const { isOurThrowable, cookOffset } = resolveProjectileOwnership(inst, existing, existing.spawnTime || now);
      existing.isOurThrowable = isOurThrowable;
      existing.fuseTime = existing.isC4
        ? existing.baseFuseTime
        : Math.max(50, existing.baseFuseTime - cookOffset);
      existing.ownerResolved = true;
    }

    if (existing.isC4 && inst.activated && !existing.c4Activated) {
      existing.c4Activated = true;
      existing.c4ActivatedTime = now;
      existing.fuseTime = existing.baseFuseTime || 750;
    }
    return;
  }

  const meta = getThrowableMeta(def || {});
  const { isOurThrowable, cookOffset } = (hasDefinition && hasPosition)
    ? resolveProjectileOwnership(inst, meta, firstSpawn)
    : { isOurThrowable: false, cookOffset: 0 };

  const finalFuseTime = meta.isC4
    ? meta.fuseTime
    : Math.max(50, meta.fuseTime - cookOffset);

  const rec = {
    id,
    projectile: inst,
    definition: def || {},
    idString: meta.idString,
    name: meta.name,
    shortLabel: meta.shortLabel,
    fuseTime: finalFuseTime,
    baseFuseTime: meta.fuseTime,
    cookable: meta.cookable,
    isBulletSpawned: meta.isBulletSpawned,
    spawnTime: firstSpawn,
    isC4: meta.isC4,
    c4Activated: !!inst.activated,
    c4ActivatedTime: inst.activated ? now : 0,
    isOurThrowable,
    blastRadiusMin: meta.blastRadiusMin,
    blastRadiusMax: meta.blastRadiusMax,
    damage: meta.damage,
    hasDefinition,
    ownerResolved: hasDefinition && hasPosition
  };

  projectileRegistry.set(id, rec);

  const origDestroy = inst.destroy;
  if (typeof origDestroy === 'function' && !inst._suroiDestroyHooked) {
    inst._suroiDestroyHooked = true;
    inst.destroy = function () {
      projectileRegistry.delete(id);
      return origDestroy.apply(this, arguments);
    };
  }
}

export function hookContainerPrototype(proto) {
  if (!proto || proto._suroiAimHooked) return;
  proto._suroiAimHooked = true;

  const origAddChild = proto.addChild;
  proto.addChild = function (...children) {
    for (const child of children) {
      if (child) {
        if (child._ownerObject) {
          if (child._ownerObject.isObstacle || child._ownerObject.isBuilding) {
            registerObstacleInstance(child._ownerObject);
          }
        }
        if (this._ownerObject) {
          child._ownerObject = this._ownerObject;
          if (this._ownerObject.isObstacle || this._ownerObject.isBuilding) {
            registerObstacleInstance(this._ownerObject);
          }
        }
        if (child.zIndex === 13 || child.zIndex === 12) {
          if (child._ownerPlayer) {
            registerPlayerInstance(child._ownerPlayer);
          }
        }
        if (child.zIndex === 1000 || child.zIndex === 997 || child.zIndex === 998 || child.zIndex === 999) {
          if (!state.mapObjectsContainer) {
            state.mapObjectsContainer = this;
          }
        }
      }
    }
    return origAddChild.apply(this, children);
  };
}

// Hook Suroi isPlayer property assignment
Object.defineProperty(Object.prototype, 'isPlayer', {
  set(val) {
    if (val === true) {
      registerPlayerInstance(this);
    }
    Object.defineProperty(this, 'isPlayer', {
      value: val,
      writable: true,
      configurable: true,
      enumerable: true
    });
  },
  configurable: true
});

// Hook Suroi isProjectile property assignment (Grenades, C4, Throwables)
Object.defineProperty(Object.prototype, 'isProjectile', {
  set(val) {
    Object.defineProperty(this, 'isProjectile', {
      value: val,
      writable: true,
      configurable: true,
      enumerable: true
    });
    if (val === true) {
      registerProjectileInstance(this);
    }
  },
  configurable: true
});

// Hook Suroi updateHealthBar method definition on Player prototype
try {
  let origProtoUpdateHealthBar;
  Object.defineProperty(Object.prototype, 'updateHealthBar', {
    set(fn) {
      origProtoUpdateHealthBar = fn;
      const wrapped = function (normalizedHealth) {
        this.__normalizedHealth = typeof normalizedHealth === 'number' ? Math.max(0, Math.min(1, normalizedHealth)) : 1.0;
        this.__lastHealthUpdate = performance.now();
        if (typeof fn === 'function') {
          return fn.apply(this, arguments);
        }
      };
      wrapped._suroiHealthHooked = true;
      Object.defineProperty(this, 'updateHealthBar', {
        value: wrapped,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    get() {
      return origProtoUpdateHealthBar;
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi ObjectPool singleton (_byCategory initialization)
try {
  Object.defineProperty(Object.prototype, '_byCategory', {
    set(val) {
      if (val && typeof val === 'object') {
        window.__SUROI_OBJECT_POOL__ = this;
      }
      Object.defineProperty(this, '_byCategory', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

// Universal Bullet & Game Collection Interceptor via Set.prototype
try {
  const origSetAdd = Set.prototype.add;
  let hooksInSetAdd = false;
  Set.prototype.add = function (item) {
    if (
      hooksInSetAdd ||
      this === playerRegistry ||
      this === obstacleRegistry ||
      this === lootRegistry ||
      this === buildingRegistry
    ) {
      return origSetAdd.apply(this, arguments);
    }
    if (item && typeof item === 'object') {
      hooksInSetAdd = true;
      try {
        // 1. Detect Bullet instances (Bullet extends BaseBullet — NEVER match generic GameObjects via updateLayer!)
        if (
          !item.isPlayer && !item.isObstacle && !item.isLoot && !item.isBuilding && !item.isProjectile &&
          (
            typeof item.updateAndGetCollisions === 'function' ||
            item.tracerLength !== undefined ||
            (item.initialPosition && item.sourceID !== undefined)
          )
        ) {
          hookBulletPrototypes(item);
          if (!this._suroiHooked) {
            hookBulletsCollection(this);
          }
        }
        // 2. Detect Player in ObjectPool category Set
        if (item.isPlayer === true) {
          registerPlayerInstance(item);
        }
        // 3. Detect Projectile (Grenades, C4, Throwables) in ObjectPool category Set
        if (item.isProjectile === true || (item.type === 7 && (item.id !== undefined || item.position !== undefined))) {
          registerProjectileInstance(item);
        }
        // 4. Detect Loot (category 3), Buildings (category 4), and Obstacles (category 1)
        const isGameObj = item.id !== undefined || item.position !== undefined || item.container !== undefined;
        if (item.isLoot === true || (item.type === 3 && isGameObj)) {
          registerLootInstance(item);
        }
        if (item.isBuilding === true || (item.type === 4 && isGameObj)) {
          registerBuildingInstance(item);
        }
        if (item.isObstacle === true || (item.type === 1 && isGameObj)) {
          registerObstacleInstance(item);
        }
      } catch (_) {
      } finally {
        hooksInSetAdd = false;
      }
    }
    return origSetAdd.apply(this, arguments);
  };

  const origSetDelete = Set.prototype.delete;
  let hooksInSetDelete = false;
  Set.prototype.delete = function (item) {
    if (
      hooksInSetDelete ||
      this === playerRegistry ||
      this === obstacleRegistry ||
      this === lootRegistry ||
      this === buildingRegistry
    ) {
      return origSetDelete.apply(this, arguments);
    }
    if (item && typeof item === 'object') {
      hooksInSetDelete = true;
      try {
        if (
          typeof item.updateAndGetCollisions === 'function' ||
          item.tracerLength !== undefined ||
          (item.initialPosition && item.sourceID !== undefined)
        ) {
          hookBulletPrototypes(item);
          if (!this._suroiHooked) {
            hookBulletsCollection(this);
          }
        }
        if (item.isProjectile === true || (item.type === 7 && item.id !== undefined)) {
          if (item.id !== undefined) {
            projectileRegistry.delete(item.id);
          }
        }
        if (item.isLoot === true || item.type === 3) {
          lootRegistry.delete(item);
        }
        if (item.isBuilding === true || item.type === 4) {
          buildingRegistry.delete(item);
        }
      } catch (_) {
      } finally {
        hooksInSetDelete = false;
      }
    }
    return origSetDelete.apply(this, arguments);
  };
} catch (_) {}

// Hook Game singleton state properties to capture Game & ObjectPool
try {
  Object.defineProperty(Object.prototype, 'activePlayerID', {
    set(val) {
      if (this && this.objects) {
        window.__SUROI_GAME__ = this;
        window.__SUROI_OBJECT_POOL__ = this.objects;
        hookGameInstance(this);
      }
      this._suroiActivePlayerID = val;
    },
    get() {
      return this._suroiActivePlayerID;
    },
    configurable: true
  });
} catch (_) {}

try {
  Object.defineProperty(Object.prototype, 'gameStarted', {
    set(val) {
      if (this && this.objects) {
        window.__SUROI_GAME__ = this;
        window.__SUROI_OBJECT_POOL__ = this.objects;
        hookGameInstance(this);
      }
      this._suroiGameStarted = val;
    },
    get() {
      return this._suroiGameStarted;
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi GameObject container initialization
try {
  Object.defineProperty(Object.prototype, 'container', {
    set(val) {
      if (val && typeof val === 'object') {
        try { val._ownerObject = this; } catch (_) {}
        if (!ContainerProto) {
          ContainerProto = Object.getPrototypeOf(val);
          hookContainerPrototype(ContainerProto);
        }
      }
      this._suroiContainer = val;
      if (this.isObstacle || this.isBuilding) {
        registerObstacleInstance(this);
      }
    },
    get() {
      return this._suroiContainer;
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi object definition assignment
try {
  Object.defineProperty(Object.prototype, 'definition', {
    set(val) {
      Object.defineProperty(this, 'definition', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
      if (val && typeof val === 'object') {
        if (val.idString === 'dummy') {
          registerPlayerInstance(this);
        } else if (this.isLoot === true || this.type === 3) {
          registerLootInstance(this);
        } else if (this.isProjectile === true || this.type === 7) {
          registerProjectileInstance(this);
        } else if (this.isBuilding === true || this.type === 4) {
          registerBuildingInstance(this);
        } else if (this.isObstacle || val.hitbox || val.wall || val.material || val.door) {
          registerObstacleInstance(this);
        }
      }
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi isObstacle (for obstacle dummies & obstacle registry)
try {
  Object.defineProperty(Object.prototype, 'isObstacle', {
    set(val) {
      if (val === true) {
        if (this.definition && this.definition.idString === 'dummy') {
          registerPlayerInstance(this);
        } else {
          registerObstacleInstance(this);
        }
      }
      Object.defineProperty(this, 'isObstacle', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi isBuilding (for walls and structures)
try {
  Object.defineProperty(Object.prototype, 'isBuilding', {
    set(val) {
      if (val === true) {
        registerBuildingInstance(this);
      }
      Object.defineProperty(this, 'isBuilding', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi isLoot (for ground loot objects)
try {
  Object.defineProperty(Object.prototype, 'isLoot', {
    set(val) {
      Object.defineProperty(this, 'isLoot', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
      if (val === true) {
        registerLootInstance(this);
      }
    },
    configurable: true
  });
} catch (_) {}

// Hook GameObject type assignment (1 = Obstacle, 3 = Loot, 4 = Building, 7 = Projectile)
try {
  Object.defineProperty(Object.prototype, 'type', {
    set(val) {
      Object.defineProperty(this, 'type', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
      const isGameObj = this && (this.id !== undefined || this.container !== undefined || this.isObstacle || this.isLoot || this.isBuilding || this.isProjectile);
      if (!isGameObj) return;
      if (val === 1) {
        registerObstacleInstance(this);
      } else if (val === 3) {
        registerLootInstance(this);
      } else if (val === 4) {
        registerBuildingInstance(this);
      } else if (val === 7) {
        registerProjectileInstance(this);
      }
    },
    configurable: true
  });
} catch (_) {}

// Hook Suroi ceilingHitbox (only buildings possess ceilingHitbox)
try {
  Object.defineProperty(Object.prototype, 'ceilingHitbox', {
    set(val) {
      if (val) {
        registerBuildingInstance(this);
      }
      Object.defineProperty(this, 'ceilingHitbox', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

// Hook Game objects ObjectPool singleton
try {
  Object.defineProperty(Object.prototype, 'objects', {
    set(val) {
      if (val && typeof val.getCategory === 'function') {
        window.__SUROI_GAME__ = this;
        window.__SUROI_OBJECT_POOL__ = val;
        hookGameInstance(this);
      }
      Object.defineProperty(this, 'objects', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

// Capture Suroi UIManager, GasManager, and MapManager singletons safely
try {
  Object.defineProperty(Object.prototype, 'weaponCache', {
    set(val) {
      if (Array.isArray(val)) {
        window.__SUROI_UI_MANAGER__ = this;
      }
      Object.defineProperty(this, 'weaponCache', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

try {
  Object.defineProperty(Object.prototype, 'hasC4s', {
    set(val) {
      if (this && this.inventory && this.ui) {
        window.__SUROI_UI_MANAGER__ = this;
      }
      Object.defineProperty(this, 'hasC4s', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

try {
  Object.defineProperty(Object.prototype, 'oldRadius', {
    set(val) {
      if (this && typeof val === 'number' && ('oldPosition' in this || 'newRadius' in this || 'currentDuration' in this)) {
        window.__SUROI_GAS_MANAGER__ = this;
      }
      Object.defineProperty(this, 'oldRadius', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

try {
  Object.defineProperty(Object.prototype, 'placesContainer', {
    set(val) {
      if (val && typeof val === 'object') {
        window.__SUROI_MAP_MANAGER__ = this;
      }
      Object.defineProperty(this, 'placesContainer', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}

// ==========================================
// NATIVE PIXI ROTATION INTERCEPTOR
// ==========================================

export function findNativeRotationDescriptor(obj) {
  if (!obj) return null;
  let curr = Object.getPrototypeOf(obj);
  while (curr && curr !== Object.prototype) {
    const desc = Object.getOwnPropertyDescriptor(curr, 'rotation');
    if (desc && (desc.set || desc.get)) {
      return desc;
    }
    curr = Object.getPrototypeOf(curr);
  }
  return null;
}

export function setNativeContainerRotation(container, angle) {
  if (!container) return;
  const desc = container._nativeRotationDesc || findNativeRotationDescriptor(container);
  if (desc && desc.set) {
    try {
      desc.set.call(container, angle);
    } catch (_) {
      container.rotation = angle;
    }
  } else {
    container.rotation = angle;
  }
  if (container.transform && typeof container.transform.rotation === 'number') {
    container.transform.rotation = angle;
  }
  if (container._transform && typeof container._transform.rotation === 'number') {
    container._transform.rotation = angle;
  }
}

export function bindLocalPlayerRotation(container) {
  if (!container || container._suroiRotHooked) return;
  container._suroiRotHooked = true;
  state.hookedContainerRotation = container;

  const nativeDesc = findNativeRotationDescriptor(container);
  container._nativeRotationDesc = nativeDesc;

  let internalRot = 0;
  if (nativeDesc && nativeDesc.get) {
    try {
      internalRot = nativeDesc.get.call(container);
    } catch (_) {}
  } else {
    internalRot = container.rotation || 0;
  }

  try {
    Object.defineProperty(container, 'rotation', {
      get() {
        if (config.enabled && (config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse) && typeof state.assistedAngle === 'number') {
          return state.assistedAngle;
        }
        if (nativeDesc && nativeDesc.get) {
          try {
            return nativeDesc.get.call(this);
          } catch (_) {}
        }
        return internalRot;
      },
      set(val) {
        const finalAngle = (config.enabled && (config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse) && typeof state.assistedAngle === 'number')
          ? state.assistedAngle
          : val;
        internalRot = finalAngle;
        if (nativeDesc && nativeDesc.set) {
          try {
            nativeDesc.set.call(this, finalAngle);
          } catch (_) {}
        } else {
          this._suroiInternalRot = finalAngle;
        }
        if (this.transform && typeof this.transform.rotation === 'number') {
          this.transform.rotation = finalAngle;
        }
        if (this._transform && typeof this._transform.rotation === 'number') {
          this._transform.rotation = finalAngle;
        }
      },
      configurable: true,
      enumerable: true
    });
  } catch (_) {}
}

// Capture equipped emote bar (real EmoteDefinition objects) from JoinedPacket.deserialize (`data.emotes = new Array(8)`)
// and EmoteWheelManager as fallback
try {
  Object.defineProperty(Object.prototype, 'emotes', {
    set(val) {
      if (Array.isArray(val)) {
        if (this && typeof this.emitEmote === 'function') {
          window.__SUROI_EMOTE_WHEEL__ = this;
        } else if (val.length === 8) {
          window.__SUROI_JOINED_EMOTES_REF__ = val;
        }
      }
      Object.defineProperty(this, 'emotes', {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true
      });
    },
    configurable: true
  });
} catch (_) {}
// `this._ui` (in init()) and `this.time` (in updateFrom()) are NOT initialized as class fields,
// so Object.prototype setters fire reliably even on minified live suroi.io!
for (const prop of ['time', '_ui', 'newRadius']) {
  try {
    Object.defineProperty(Object.prototype, prop, {
      set(val) {
        if (this && typeof this.oldRadius === 'number' && typeof this.newRadius === 'number' && this.oldPosition && this.newPosition) {
          window.__SUROI_GAS_MANAGER__ = this;
        }
        Object.defineProperty(this, prop, {
          value: val,
          writable: true,
          configurable: true,
          enumerable: true
        });
      },
      configurable: true
    });
  } catch (_) {}
}
