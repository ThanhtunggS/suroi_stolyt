/**
 * All Automatic: Smart Ground Loot Engine (Exact Lootability + Upgrades + Blacklist),
 * Container/Toilet Selector (Hardness/Piercing Aware), Building Exploration & Tactical Cover Finder
 */
import { config } from '../config/config.js';
import { lootRegistry, buildingRegistry } from '../core/hooks.js';
import {
  isObstacleBulletBlock,
  isObstacleOnSameLayer,
  canMeleeBreakObstacle,
  getClosestPointOnObstacle,
  checkBulletObstacleIntersection
} from '../core/obstacles.js';
import { getObstacleHitbox } from '../math/hitboxes.js';
import { isThrowableItem } from '../data/weapons.js';
import {
  AI_GUN_DB,
  AI_MELEE_DB,
  AI_EPHEMERAL_AMMO,
  aiNormalizeWeaponId,
  aiIsItemSlotFull,
  aiClassifyAndScoreGun,
  aiScoreMelee
} from './sense.js';

const wmVisitedBuildings = new Set();
const wmUnreachableMap = new Map();
const wmPickupAttempts = new Map();
let wmLastPlayerId = null;
let wmPatrolAngle = 0;
let wmLastInvRejectionMsg = '';
let wmLastInvRejectionTime = 0;

// Escape Building (CAT_17) indoor-staleness tracker
const WM_INDOOR_STALE_MS = 9000;
const WM_ESCAPE_MAX_MS = 12000;
let wmIndoorBuildingKey = null;
let wmIndoorEnteredAt = 0;
let wmIndoorLastProgressAt = 0;
let wmIndoorProgressSig = '';
let wmEscapeActiveUntil = 0;
let wmEscapeTargetPos = null;
let wmEscapeBuildingKey = null;
let wmEscapeBuildingRect = null;

const WM_COLA_BOOST_OBS = new Set(['fridge', 'vending_machine', 'cooler', 'mini_fridge', 'soda_machine', 'ice_machine']);
const WM_TOILET_HEAL_OBS = new Set([
  'toilet', 'porta_potty_toilet_closed', 'porta_potty_toilet_open', 'used_toilet',
  'medicine_cabinet', 'medical_crate', 'med_crate', 'first_aid_kit'
]);
const WM_HIGH_TIER_CRATES = new Set([
  'aegis_crate', 'flint_crate', 'nsd_crate', 'lansirama_crate', 'viking_chest',
  'river_chest', 'frozen_crate', 'airdrop_crate', 'gold_airdrop_crate', 'pumpkin_airdrop',
  'gun_case', 'gun_locker', 'memorial_crate', 'tango_crate', 'lux_crate',
  'loot_tree', 'loot_barrel', 'flint_lockbox', 'reinforced_crate', 'solid_crate',
  'hazel_crate', 'christmas_tree',
  'special_table_helmet', 'special_table_vest', 'special_table_pack'
]);
const WM_STANDARD_LOOT_OBS = new Set([
  'regular_crate', 'campsite_crate', 'dumpster', 'box', 'desk', 'small_desk',
  'large_drawer', 'small_drawer', 'filing_cabinet', 'bookshelf', 'small_table',
  'pumpkin', 'large_pumpkin', 'diseased_mini_plumpkin', 'grenade_crate', 'grenade_box',
  'ammo_crate', 'melee_crate', 'trash', 'birthday_cake', 'lighthouse_crate'
]);
const WM_COMMON_AMMO = new Set(['9mm', '556mm', '762mm', '12g']);

export function wmResetIfNewPlayer(playerId) {
  if (playerId !== undefined && playerId !== wmLastPlayerId) {
    wmLastPlayerId = playerId;
    wmVisitedBuildings.clear();
    wmUnreachableMap.clear();
    wmPickupAttempts.clear();
    wmLastInvRejectionMsg = '';
    wmLastInvRejectionTime = 0;
    wmIndoorBuildingKey = null;
    wmIndoorEnteredAt = 0;
    wmIndoorLastProgressAt = 0;
    wmIndoorProgressSig = '';
    wmEscapeActiveUntil = 0;
    wmEscapeTargetPos = null;
    wmEscapeBuildingKey = null;
    wmEscapeBuildingRect = null;
    wmCachedLootList = null;
    wmCachedLootAt = 0;
    wmCachedBldList = null;
    wmCachedBldAt = 0;
  }
}

export function wmGetObjectKey(obj) {
  if (!obj) return '';
  if (obj.id !== undefined) return String(obj.id);
  const p = wmGetObjectPos(obj);
  const idStr = obj.definition?.idString || obj.idString || 'obj';
  return p ? `${idStr}_${Math.round(p.x)}_${Math.round(p.y)}` : idStr;
}

export function wmMarkVisited(key) {
  if (key) wmVisitedBuildings.add(key);
}

export function wmMarkUnreachable(key, now, durationMs = 15000) {
  if (!key) return;
  wmUnreachableMap.set(key, now + durationMs);
  if (wmUnreachableMap.size > 160) {
    for (const [k, exp] of wmUnreachableMap.entries()) {
      if (now >= exp) wmUnreachableMap.delete(k);
    }
  }
}

export function wmIsUnreachable(key, now) {
  if (!key) return false;
  const exp = wmUnreachableMap.get(key);
  if (!exp) return false;
  if (now >= exp) {
    wmUnreachableMap.delete(key);
    return false;
  }
  return true;
}

export function wmRecordPickupAttempt(key, now, maxTries = 4) {
  if (!key) return true;
  const prev = wmPickupAttempts.get(key);
  if (!prev || now - prev.lastAt > 6000) {
    wmPickupAttempts.set(key, { count: 1, lastAt: now });
    return true;
  }
  prev.count++;
  prev.lastAt = now;
  if (prev.count > maxTries) {
    wmPickupAttempts.delete(key);
    wmMarkUnreachable(key, now, 25000);
    return false;
  }
  return true;
}

export function wmClearPickupAttempts(key) {
  if (key) wmPickupAttempts.delete(key);
}

const WM_LOOT_CACHE_MS = 25;
const WM_BLD_CACHE_MS = 180;
let wmCachedLootList = null;
let wmCachedLootAt = 0;
let wmCachedBldList = null;
let wmCachedBldAt = 0;

export function wmCollectAllLoot(pool) {
  const now = performance.now();
  if (wmCachedLootList && (now - wmCachedLootAt) < WM_LOOT_CACHE_MS) {
    return wmCachedLootList;
  }

  const out = [];
  const seen = new Set();

  function add(l) {
    if (!l || l.destroyed || l.dead || seen.has(l)) return;
    seen.add(l);
    out.push(l);
  }

  for (const l of lootRegistry) {
    if (!l || l.destroyed || l.dead) {
      lootRegistry.delete(l);
      continue;
    }
    add(l);
  }

  if (pool && typeof pool.getCategory === 'function') {
    try {
      const lootSet = pool.getCategory(3);
      if (lootSet) {
        for (const l of lootSet) add(l);
      }
    } catch (_) {}
  }

  wmCachedLootList = out;
  wmCachedLootAt = now;
  return out;
}

export function wmCollectAllBuildings(pool) {
  const now = performance.now();
  if (wmCachedBldList && (now - wmCachedBldAt) < WM_BLD_CACHE_MS) {
    return wmCachedBldList;
  }

  const out = [];
  const seen = new Set();

  function add(b) {
    if (!b || b.destroyed || b.dead || seen.has(b)) return;
    seen.add(b);
    out.push(b);
  }

  for (const b of buildingRegistry) {
    if (!b || b.destroyed || b.dead) {
      buildingRegistry.delete(b);
      continue;
    }
    add(b);
  }

  if (pool && typeof pool.getCategory === 'function') {
    try {
      const bSet = pool.getCategory(4);
      if (bSet) {
        for (const b of bSet) add(b);
      }
    } catch (_) {}
  }

  wmCachedBldList = out;
  wmCachedBldAt = now;
  return out;
}

export function wmCheckInventoryRejectionBanner(localPos, allLoots, now) {
  if (typeof document === 'undefined' || !localPos) return false;
  const el = document.getElementById('inventory-message');
  if (!el || el.offsetParent === null || el.style.display === 'none' || el.hidden) return false;
  const txt = (el.textContent || '').trim();
  if (!txt) return false;
  if (!/already|equipped|space|better|cannot|full|locked/i.test(txt)) return false;

  if (txt === wmLastInvRejectionMsg && now - wmLastInvRejectionTime < 750) {
    return false;
  }
  wmLastInvRejectionMsg = txt;
  wmLastInvRejectionTime = now;

  let flagged = false;
  if (Array.isArray(allLoots)) {
    // Only blacklist the SINGLE closest loot within 3.5u (the one Suroi actually tried to pick up),
    // so nearby valid armor/ammo/healing from the same crate is NEVER falsely blacklisted!
    let closestLoot = null;
    let closestD = 3.5;
    for (const loot of allLoots) {
      if (!loot || loot.destroyed || loot.dead) continue;
      const pos = wmGetObjectPos(loot);
      if (!pos) continue;
      const d = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
      if (d < closestD) {
        closestD = d;
        closestLoot = loot;
      }
    }
    if (closestLoot) {
      wmMarkUnreachable(wmGetObjectKey(closestLoot), now, 12000);
      flagged = true;
    }
  }
  return flagged;
}

export function wmIsPointSafeFromGas(pt, gasInfo, margin = 10) {
  if (!pt || !gasInfo || gasInfo.gasState === 0 || !gasInfo.hasLiveRedGas) return true;
  // Strictly guard against the LIVE RED DAMAGING GAS circle only (never restrict by future preview circle!)
  const safeMargin = Math.max(10, margin);
  const dCurrent = Math.hypot(pt.x - gasInfo.gasCenter.x, pt.y - gasInfo.gasCenter.y);
  if (dCurrent >= Math.max(6, gasInfo.gasRadius - safeMargin)) return false;
  return true;
}

export function wmGetObjectPos(obj) {
  if (!obj) return null;
  if (obj.position && typeof obj.position.x === 'number' && typeof obj.position.y === 'number') {
    return obj.position;
  }
  if (obj.container?.position && typeof obj.container.position.x === 'number') {
    return { x: obj.container.position.x / 20, y: obj.container.position.y / 20 };
  }
  return null;
}

export function wmGetObstacleRadius(obs) {
  const hb = getObstacleHitbox(obs);
  if (hb) {
    if (typeof hb.radius === 'number' && hb.radius > 0) return hb.radius;
    if (hb.min && hb.max) {
      return Math.max(Math.abs(hb.max.x - hb.min.x), Math.abs(hb.max.y - hb.min.y)) * 0.5;
    }
    if (typeof hb.toRectangle === 'function') {
      try {
        const r = hb.toRectangle();
        if (r && r.min && r.max) {
          return Math.max(Math.abs(r.max.x - r.min.x), Math.abs(r.max.y - r.min.y)) * 0.5;
        }
      } catch (_) {}
    }
  }
  const sc = typeof obs.scale === 'number' ? obs.scale : 1;
  return Math.max(1.6, sc * 2.2);
}

function wmIsGunDefinition(def, normId) {
  if (!def) return false;
  if (def.defType === 9 || def.defType === 'gun') return true;
  if (def.ammoType || def.ballistics) return true;
  const base = normId.replace(/^dual_/, '');
  return !!AI_GUN_DB[base];
}

function wmIsMeleeDefinition(def, normId) {
  if (!def) return false;
  if (def.defType === 13 || def.defType === 'melee') return true;
  if (def.obstacleMultiplier !== undefined && def.defType !== 9) return true;
  return !!AI_MELEE_DB[normId];
}

export function wmEvaluateLootItemUtility(loot, sense, localPos, nearestEnemyDist, allLoots) {
  if (!loot || loot.destroyed || loot.dead) return null;
  const def = loot.definition || loot;
  if (!def) return null;

  const rawId = def.idString || loot.idString || def.name || '';
  const id = aiNormalizeWeaponId(rawId, '');
  const defType = def.defType;
  const isGun = wmIsGunDefinition(def, id);

  const isArmorOrPack = (
    defType === 1 || defType === 'armor' || def.armorType !== undefined ||
    defType === 2 || defType === 'backpack' || !!def.maxCapacity
  );
  // Authoritative client-side check for non-Gun items.
  // For Armor/Backpack, skip canInteract if player's *Level is NaN (JS `level > NaN` is always false!)
  if (!isGun && typeof loot.canInteract === 'function' && sense.player) {
    const skipForNaNGear = isArmorOrPack && (
      !Number.isFinite(sense.player.helmetLevel) ||
      !Number.isFinite(sense.player.vestLevel) ||
      !Number.isFinite(sense.player.backpackLevel)
    );
    if (!skipForNaNGear) {
      try {
        if (!loot.canInteract(sense.player)) return null;
      } catch (_) {}
    }
  }

  const g0 = sense.guns[0];
  const g1 = sense.guns[1];
  const equippedGunIds = new Set([g0?.id, g1?.id, g0?.baseId, g1?.baseId].filter(Boolean));
  const equippedAmmoTypes = new Set([g0?.ammoType, g1?.ammoType].filter(Boolean));

  let utility = 0;
  let priorityTier = 1; // 5=Mythic/S-tier, 4=High/A-tier, 3=Mid/B-tier, 2=Common, 1=Filler
  let equipSlotBeforeLoot = null;
  let label = def.name || id || 'Loot';
  let kind = 'other';

  // 1. Guns (defType === 9)
  if (isGun) {
    kind = 'gun';
    const baseId = id.replace(/^dual_/, '');
    const dbMeta = AI_GUN_DB[baseId] || {};
    const ammoType = String(def.ammoType || dbMeta.ammoType || '');
    const isEphem = AI_EPHEMERAL_AMMO.has(ammoType);
    const reserve = ammoType ? (isEphem ? Infinity : (sense.items[ammoType] || 0)) : 0;

    // Check if matching ammo is lying right next to the gun
    let nearbyMatchingAmmo = false;
    const lootPos = wmGetObjectPos(loot);
    if (!isEphem && ammoType && reserve <= 0 && lootPos && Array.isArray(allLoots)) {
      for (const other of allLoots) {
        if (!other || other === loot || other.destroyed || other.dead) continue;
        const oid = String(other.definition?.idString || other.idString || '').toLowerCase();
        if (oid !== ammoType) continue;
        const op = wmGetObjectPos(other);
        if (op && Math.hypot(op.x - lootPos.x, op.y - lootPos.y) <= 14) {
          nearbyMatchingAmmo = true;
          break;
        }
      }
    }

    const effectiveAmmo = (reserve > 0 || isEphem || nearbyMatchingAmmo)
      ? Math.max(20, reserve)
      : (nearestEnemyDist > 38 && !sense.hasUsableGun ? 15 : 0);
    const rated = aiClassifyAndScoreGun(def, effectiveAmmo);
    const gunTier = rated.tier ?? 1; // S=4, A=3, B=2, C=1, D=0

    const isDualMatch =
      (g0 && !sense.gunSlotLocked[0] && (g0.def?.dualVariant === id || (g0.baseId === baseId && g0.def?.dualVariant))) ||
      (g1 && !sense.gunSlotLocked[1] && (g1.def?.dualVariant === id || (g1.baseId === baseId && g1.def?.dualVariant)));

    if (isDualMatch) {
      priorityTier = Math.min(5, Math.max(3, gunTier + 2));
      utility = 150 + gunTier * 35 + rated.score * 0.35;
    } else if ((!g0 && !sense.gunSlotLocked[0]) || (!g1 && !sense.gunSlotLocked[1])) {
      // Empty unlocked slot: rank strongly by gun tier so S/A guns beat weak pistols/SMGs!
      priorityTier = Math.min(5, Math.max(2, gunTier + 1));
      const unarmedBoost = !sense.hasUsableGun ? 45 : 0;
      utility = 85 + unarmedBoost + gunTier * 48 + rated.score * 0.45;
      equipSlotBeforeLoot = null;
    } else if (!equippedGunIds.has(id) && (!equippedGunIds.has(baseId) || rated.isDual)) {
      const candSlots = [0, 1].filter((s) => sense.guns[s] && !sense.gunSlotLocked[s]);
      if (candSlots.length === 0) return null;

      // Always pick the strictly WEAKEST unlocked gun slot by deterministic Gun Power Rank
      let weakSlot = candSlots[0];
      if (candSlots.length === 2 && (sense.guns[1].rank ?? sense.guns[1].score) < (sense.guns[0].rank ?? sense.guns[0].score)) {
        weakSlot = 1;
      }
      const weakGun = sense.guns[weakSlot];

      if (weakGun.totalAmmo > 0 && reserve <= 0 && !nearbyMatchingAmmo && !isEphem) {
        return null;
      }

      const candRank = rated.rank ?? rated.score;
      const weakRank = weakGun.rank ?? weakGun.score;
      const rankDelta = candRank - weakRank;
      // Strictly upgrade ONLY when the ground gun is genuinely higher ranked than our weakest gun!
      if (rankDelta > 15 && !(nearestEnemyDist < 36 && reserve <= 0 && !nearbyMatchingAmmo && weakGun.totalAmmo > 0)) {
        priorityTier = gunTier >= 4 ? 5 : (gunTier >= 3 ? 4 : 3);
        utility = 95 + gunTier * 42 + Math.min(140, rankDelta * 0.55);
        equipSlotBeforeLoot = weakSlot;
      }
    }
    label = `GUN: ${def.name || id}`;
  }
  // 2. Melee weapons (defType === 13)
  else if (wmIsMeleeDefinition(def, id)) {
    kind = 'melee';
    if (sense.melee.locked || id === sense.melee.id) return null;
    const dbMeta = AI_MELEE_DB[id] || {};
    const mScore = aiScoreMelee(def.damage !== undefined ? def : Object.assign({ idString: id }, dbMeta));
    if (mScore > sense.melee.score + 6) {
      const mTier = dbMeta.tier ?? 1;
      priorityTier = mTier >= 4 ? 5 : (mTier >= 3 ? 4 : 3);
      utility = 80 + mTier * 34 + (mScore - sense.melee.score) * 0.6;
      label = `MELEE: ${def.name || id}`;
    }
  }
  // 3. Armor (defType === 1) — Always upgrade to strictly higher-level Helmet / Vest!
  else if (defType === 1 || defType === 'armor' || def.armorType !== undefined) {
    kind = 'armor';
    const itemLv = typeof def.level === 'number'
      ? def.level
      : (id.includes('power_') || id.includes('halycon') || id.includes('ntk') || id.includes('erv') || id.includes('werewolf') ? 4 : (id.includes('tactical') || id.includes('heavy') ? 3 : (id.includes('regular') || id.includes('medium') ? 2 : 1)));
    const isHelmet = def.armorType === 0 || def.armorType === 'helmet' || id.includes('helmet') || id.includes('halycon') || id.includes('ntk');
    const curLv = isHelmet ? sense.helmetLevel : sense.vestLevel;
    if (itemLv > curLv) {
      priorityTier = itemLv >= 3 ? 5 : (itemLv === 2 ? 4 : 3);
      utility = (itemLv >= 3 ? 265 : (itemLv === 2 ? 195 : 115)) + (itemLv - curLv) * 30;
      label = isHelmet ? `HELMET Lv${itemLv}` : `VEST Lv${itemLv}`;
    }
  }
  // Perks (defType === 14)
  else if (defType === 14 || defType === 'perk') {
    kind = 'perk';
    if (!(sense.player && typeof sense.player.hasPerk === 'function' && sense.player.hasPerk(id))) {
      priorityTier = 5;
      utility = 250;
      label = `PERK: ${def.name || id}`;
    }
  }
  // 4. Backpack (defType === 2) — Always upgrade to strictly higher-level Backpack!
  else if (defType === 2 || defType === 'backpack' || def.maxCapacity) {
    kind = 'backpack';
    const itemLv = typeof def.level === 'number'
      ? def.level
      : (id.includes('power_') || id.includes('mule') || id.includes('amp') ? 4 : (id.includes('tactical') || id.includes('large') ? 3 : (id.includes('regular') || id.includes('medium') ? 2 : 1)));
    if (itemLv > sense.backpackLevel) {
      priorityTier = itemLv >= 3 ? 5 : (itemLv === 2 ? 4 : 3);
      utility = (itemLv >= 3 ? 255 : (itemLv === 2 ? 185 : 110)) + (itemLv - sense.backpackLevel) * 25;
      label = `PACK Lv${itemLv}`;
    }
  }
  // 5. Healing & Adrenaline (defType === 10) — ALWAYS-LOOT PRIORITY EXCEPTION whenever not full!
  else if (defType === 10 || defType === 'healing' || def.healType !== undefined) {
    kind = 'healing';
    const count = sense.items[id] || 0;
    const cap = sense.packCaps[id] || 5;
    if (!aiIsItemSlotFull(id, count, cap)) {
      if (id === 'medikit') {
        priorityTier = 4;
        utility = 215 + sense.needs.needHealthItems * 115;
      } else if (id === 'tablets') {
        priorityTier = 4;
        utility = 215 + sense.needs.needAdrenaline * 125;
      } else if (id === 'cola') {
        priorityTier = 4;
        utility = 190 + sense.needs.needAdrenaline * 115;
      } else {
        priorityTier = 4;
        utility = 155 + sense.needs.needHealthItems * 100;
      }
      label = `HEAL: ${def.name || id}`;
    }
  }
  // 6. Ammo (defType === 0) — ALWAYS-LOOT PRIORITY EXCEPTION for ALL ammo types whenever not full!
  else if (defType === 0 || defType === 'ammo') {
    kind = 'ammo';
    const count = sense.items[id] || 0;
    const cap = sense.packCaps[id] || 120;
    if (!def.ephemeral && !aiIsItemSlotFull(id, count, cap)) {
      if (equippedAmmoTypes.has(id)) {
        const lowReserve = (g0 && g0.ammoType === id && g0.totalAmmo < 35) || (g1 && g1.ammoType === id && g1.totalAmmo < 35);
        priorityTier = 4;
        utility = lowReserve ? 205 : 145;
      } else {
        priorityTier = 3;
        utility = WM_COMMON_AMMO.has(id) ? 115 : 100;
      }
      label = `AMMO: ${id}`;
    }
  }
  // 7. Scopes (defType === 17) — 8x / 16x Scopes are Top Priority!
  else if (defType === 17 || defType === 'scope' || typeof def.zoomLevel === 'number' || id.endsWith('_scope')) {
    kind = 'scope';
    const count = sense.items[id] || 0;
    if (count === 0 && id !== '1x_scope' && sense.activeScopeId !== id) {
      const isHighZoom = id === '16x_scope' || id === '15x_scope' || id === '8x_scope';
      const isMidZoom = id === '4x_scope';
      priorityTier = isHighZoom ? 5 : (isMidZoom ? 4 : 2);
      utility = isHighZoom ? 250 : (isMidZoom ? 165 : 75);
      label = `SCOPE: ${def.name || id}`;
    }
  }
  // 8. Throwables (defType === 19)
  else if (defType === 19 || isThrowableItem(loot)) {
    kind = 'throwable';
    const count = sense.items[id] || 0;
    const cap = sense.packCaps[id] || 3;
    if (!aiIsItemSlotFull(id, count, cap) && nearestEnemyDist > 26) {
      priorityTier = id === 'c4' ? 3 : 1;
      utility = id === 'c4' ? 58 : 34;
      label = `THROW: ${def.name || id}`;
    }
  }

  const isEssentialSupply = kind === 'ammo' || kind === 'healing';
  if (utility <= 0) return null;
  return { utility, priorityTier, equipSlotBeforeLoot, label, kind, id, isEssentialSupply };
}

export function wmEvaluateBestGroundLoot(pool, sense, localPos, playerLayer, nearestEnemyDist, now, allLootsInput = null) {
  if (!localPos) return null;
  const allLoots = allLootsInput || wmCollectAllLoot(pool);
  if (!allLoots.length) return null;

  let best = null;
  for (const loot of allLoots) {
    if (!loot || loot.destroyed || loot.dead) continue;

    const lootLayer = typeof loot.layer === 'number' ? loot.layer : playerLayer;
    const isSameFloor = Math.abs(lootLayer - playerLayer) <= 1;

    const pos = wmGetObjectPos(loot);
    if (!pos) continue;

    const key = wmGetObjectKey(loot);
    if (wmIsUnreachable(key, now)) continue;

    const dist = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
    if (dist > 85) continue;

    const def = loot.definition || loot;
    const isHealingLoot = def.defType === 10 || def.defType === 'healing' || def.healType !== undefined;
    if (!sense.gas.inGas && !wmIsPointSafeFromGas(pos, sense.gas, 4)) continue;
    if (sense.gas.inGas && !isHealingLoot && dist > 10) continue;

    const evalRes = wmEvaluateLootItemUtility(loot, sense, localPos, nearestEnemyDist, allLoots);
    if (!evalRes) continue;

    let effectiveDist = dist;
    if (!isSameFloor) {
      effectiveDist += 22;
    } else if (dist > 4.5 && checkBulletObstacleIntersection(localPos, pos, playerLayer, null)) {
      effectiveDist += 12;
    }

    // Gentler distance decay for Tier 4-5 rare loot so S/A guns, Lv3 armor, 8x/16x scopes outrank nearby junk!
    const distPow = evalRes.priorityTier >= 4 ? 0.62 : 0.88;
    const score = evalRes.utility / Math.pow(Math.max(4, effectiveDist), distPow);
    if (!best || score > best.score) {
      best = {
        loot,
        key,
        pos,
        layer: lootLayer,
        isSameFloor,
        dist,
        utility: evalRes.utility,
        priorityTier: evalRes.priorityTier,
        score,
        label: evalRes.label,
        kind: evalRes.kind,
        isEssentialSupply: !!evalRes.isEssentialSupply,
        equipSlotBeforeLoot: evalRes.equipSlotBeforeLoot
      };
    }
  }

  return best;
}

export function wmEvaluateOpportunisticLoot(pool, sense, localPos, playerLayer, now, allLootsInput = null) {
  if (!localPos) return null;
  const allLoots = allLootsInput || wmCollectAllLoot(pool);
  if (!allLoots.length) return null;

  // Gather nearby ground loot within 3.15u and sort ascending by distance, matching Suroi's pickup priority:
  // Suroi skips items that fail client canInteract (full ammo/meds, duplicate scopes, equal armor, guns while holding melee)
  const nearby = [];
  for (const loot of allLoots) {
    if (!loot || loot.destroyed || loot.dead) continue;
    const lootLayer = typeof loot.layer === 'number' ? loot.layer : playerLayer;
    if (Math.abs(lootLayer - playerLayer) > 1) continue;
    const pos = wmGetObjectPos(loot);
    if (!pos) continue;
    const d = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
    if (d <= 3.15) {
      nearby.push({ loot, d });
    }
  }
  if (nearby.length === 0) return null;
  nearby.sort((a, b) => a.d - b.d);

  for (const entry of nearby) {
    const { loot, d } = entry;
    const def = loot.definition || loot;
    const defType = def?.defType;
    const rawId = def?.idString || loot.idString || def?.name || '';
    const normId = aiNormalizeWeaponId(rawId, '');
    const isGun = wmIsGunDefinition(def, normId);

    // When both gun slots are occupied and bot is sprinting with Melee/Throwable active, Suroi skips non-dual guns
    if (isGun && sense.guns[0] && sense.guns[1] && sense.activeWeaponIndex >= 2) {
      const baseId = normId.replace(/^dual_/, '');
      const hasDual = (sense.guns[0].baseId === baseId && sense.guns[0].def?.dualVariant) ||
        (sense.guns[1].baseId === baseId && sense.guns[1].def?.dualVariant);
      if (!hasDual) continue;
    }

    // Respect full stacks / already-owned scopes / equal armor so they don't shadow desirable items right next to them
    if (defType === 0 || defType === 'ammo' || defType === 10 || defType === 'healing' || def.healType !== undefined || defType === 19 || isThrowableItem(loot)) {
      const cap = sense.packCaps?.[normId] || (defType === 0 || defType === 'ammo' ? 120 : 5);
      if (aiIsItemSlotFull(normId, sense.items?.[normId] || 0, cap)) continue;
    }

    const key = wmGetObjectKey(loot);
    if (wmIsUnreachable(key, now)) continue;

    const evalRes = wmEvaluateLootItemUtility(loot, sense, localPos, 999, allLoots);
    if (!evalRes) continue;
    // Opportunistic pass-by only grabs non-gun items (or dual gun / empty slot gun)
    if (evalRes.kind === 'gun' && evalRes.equipSlotBeforeLoot !== null) continue;

    return { loot, key, dist: d, kind: evalRes.kind, label: evalRes.label };
  }

  return null;
}

export function wmEvaluateBestContainer(obstacles, sense, localPos, playerLayer, now) {
  if (!Array.isArray(obstacles) || !localPos) return null;

  let best = null;
  for (const obs of obstacles) {
    if (!obs || obs.dead || obs.destroyed) continue;

    const obsLayer = typeof obs.layer === 'number' ? obs.layer : playerLayer;
    const isSameFloor = Math.abs(obsLayer - playerLayer) <= 1;

    const def = obs.definition;
    if (!def) continue;
    if (def.noCollisions || def.isStair || def.isWindow || def.isTree || obs.isDoor) continue;
    if (def.explosion) continue;

    const id = String(def.idString || obs.idString || '').toLowerCase();
    const isAirdrop = !!(def.airdrop || id.includes('airdrop'));
    const isUnlockable = !!(def.airdrop || (def.isActivatable && (def.hasLoot || isAirdrop))) && !obs.activated;
    const isUnlockingAirdrop = !!(isAirdrop && def.isActivatable && obs.activated);

    // Locked airdrops have def.indestructible === true; allow them when unlockable/unlocking!
    if (def.indestructible && !isUnlockable && !isUnlockingAirdrop) continue;

    const pos = wmGetObjectPos(obs);
    if (!pos) continue;

    const key = wmGetObjectKey(obs);
    if (wmIsUnreachable(key, now)) continue;
    if (!wmIsPointSafeFromGas(pos, sense.gas, 5)) continue;

    const dist = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
    const isRareCrate = WM_HIGH_TIER_CRATES.has(id) || id.startsWith('gun_mount');
    const maxScanDist = isAirdrop ? 160 : (isRareCrate ? 105 : 68);
    if (dist > maxScanDist) continue;

    if (!isUnlockable && !isUnlockingAirdrop && !canMeleeBreakObstacle(obs, sense.melee)) continue;

    let utility = 0;
    let priorityTier = 1;
    let label = def.name || id || 'Crate';

    if (isUnlockingAirdrop) {
      priorityTier = 5;
      utility = 420;
      label = 'AIRDROP: UNLOCKING';
    } else if (isAirdrop && isUnlockable) {
      priorityTier = 5;
      utility = id.includes('gold') || id.includes('force') ? 430 : 380;
      label = 'AIRDROP: UNLOCK';
    } else if (isAirdrop) {
      priorityTier = 5;
      utility = id.includes('gold') ? 410 : 350;
      label = id.includes('gold') ? 'GOLD AIRDROP' : 'AIRDROP CRATE';
    } else if (isUnlockable) {
      priorityTier = 4;
      utility = 210;
      label = `UNLOCK: ${id}`;
    } else if (isRareCrate) {
      // Rare / Military / Vault crates strongly prioritized over regular crates
      priorityTier = 4;
      utility = 175 + sense.needs.needGun * 85 + sense.needs.needArmor * 70;
      label = `RARE: ${id.toUpperCase()}`;
    } else if (WM_COLA_BOOST_OBS.has(id)) {
      priorityTier = 3;
      utility = 55 + sense.needs.needAdrenaline * 115 + sense.needs.needHealthItems * 40;
      label = `COLA: ${id.toUpperCase()}`;
    } else if (WM_TOILET_HEAL_OBS.has(id)) {
      priorityTier = 3;
      utility = 45 + sense.needs.needAdrenaline * 95 + sense.needs.needHealthItems * 95 + sense.needs.needGun * 25;
      label = sense.needs.needAdrenaline > 0.35 ? `COLA: ${id.toUpperCase()}` : `HEAL: ${id.toUpperCase()}`;
    } else if (WM_STANDARD_LOOT_OBS.has(id) || def.hasLoot) {
      const avgNeed = Math.max(
        sense.needs.needGun * 0.9,
        sense.needs.needAmmo * 0.75,
        sense.needs.needHealthItems * 0.85,
        sense.needs.needAdrenaline * 0.75,
        sense.needs.needArmor * 0.65
      );
      if (avgNeed < 0.16) continue;
      priorityTier = 2;
      utility = 28 + avgNeed * 55;
      label = `LOOT: ${id.toUpperCase()}`;
    } else {
      continue;
    }

    const surf = getClosestPointOnObstacle(obs, localPos);
    const surfDist = surf ? surf.dist : dist;

    let effectiveDist = dist;
    if (!isSameFloor) {
      effectiveDist += 22;
    } else if (surfDist > 5.0 && !isAirdrop) {
      const los = checkBulletObstacleIntersection(localPos, pos, playerLayer, obs);
      if (los) effectiveDist += 11;
    }

    const distPow = priorityTier >= 4 ? 0.65 : 0.90;
    const score = utility / Math.pow(Math.max(4, effectiveDist), distPow);
    if (!best || score > best.score) {
      best = {
        obs,
        key,
        pos,
        layer: obsLayer,
        isSameFloor,
        isAirdrop,
        isUnlockingAirdrop,
        priorityTier,
        radius: wmGetObstacleRadius(obs),
        dist,
        surfDist,
        utility,
        score,
        label,
        requiresInteract: isUnlockable
      };
    }
  }

  return best;
}

export function wmFindExplorationTarget(pool, sense, localPos, playerLayer, now, hasLocalGoalNearby) {
  const buildings = wmCollectAllBuildings(pool);

  for (const b of buildings) {
    if (!b.position) continue;
    const bKey = `b_${Math.round(b.position.x)}_${Math.round(b.position.y)}`;
    let inside = false;
    if (b.ceilingHitbox && typeof b.ceilingHitbox.isPointInside === 'function') {
      try { inside = b.ceilingHitbox.isPointInside(localPos); } catch (_) {}
    }
    const dist = Math.hypot(b.position.x - localPos.x, b.position.y - localPos.y);
    if ((inside && !hasLocalGoalNearby) || dist < 13.5) {
      wmVisitedBuildings.add(bKey);
    }
  }

  const candidates = [];
  const seenKeys = new Set();

  const WM_MAJOR_LANDMARK_RE = /(bunker|armory|headquarters|\bhq\b|refinery|port|cargo|ship|barracks|mansion|police|aegis|flint|vault|lighthouse|warehouse|factory|tugboat|moai|barn|greenhouse|plumpkin|lodge|observatory)/i;

  for (const b of buildings) {
    if (!b.position) continue;
    const bName = String(b.definition?.idString || b.definition?.name || '').toLowerCase();
    if (bName.includes('bridge') || !WM_MAJOR_LANDMARK_RE.test(bName)) continue;
    const bLayer = typeof b.layer === 'number' ? b.layer : playerLayer;
    const key = `b_${Math.round(b.position.x)}_${Math.round(b.position.y)}`;
    if (seenKeys.has(key) || wmVisitedBuildings.has(key) || wmIsUnreachable(key, now)) continue;
    seenKeys.add(key);
    candidates.push({
      key,
      pos: b.position,
      layer: bLayer,
      label: b.definition?.name || b.definition?.idString || 'LANDMARK',
      isMajorLandmark: true
    });
  }

  for (const mo of sense.map.mapObjects) {
    if (!mo || !mo.position) continue;
    const isBld = mo.isBuilding || mo.type === 4;
    if (!isBld) continue;
    const moName = String(mo.definition?.idString || mo.definition?.name || '').toLowerCase();
    if (moName.includes('bridge') || !WM_MAJOR_LANDMARK_RE.test(moName)) continue;
    const key = `b_${Math.round(mo.position.x)}_${Math.round(mo.position.y)}`;
    if (seenKeys.has(key) || wmVisitedBuildings.has(key) || wmIsUnreachable(key, now)) continue;
    seenKeys.add(key);
    candidates.push({
      key,
      pos: mo.position,
      layer: typeof mo.layer === 'number' ? mo.layer : 0,
      label: mo.definition?.name || mo.definition?.idString || 'LANDMARK',
      isMajorLandmark: true
    });
  }

  let bestBuilding = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!wmIsPointSafeFromGas(c.pos, sense.gas, 12)) continue;
    const d = Math.hypot(c.pos.x - localPos.x, c.pos.y - localPos.y);
    if (d < 9 || d > 550) continue;
    const eff = d + (Math.abs((c.layer ?? playerLayer) - playerLayer) > 1 ? 25 : 0);
    if (eff < bestDist) {
      bestDist = eff;
      bestBuilding = c;
    }
  }

  if (bestBuilding) {
    return {
      key: bestBuilding.key,
      pos: bestBuilding.pos,
      layer: bestBuilding.layer,
      label: `LANDMARK: ${String(bestBuilding.label).toUpperCase()}`,
      isBuilding: true,
      isMajorLandmark: true
    };
  }

  const sc = sense.gas.safeCenter;
  const maxPatrolR = Math.max(25, Math.min(125, sense.gas.safeRadius * 0.55));
  const pt = {
    x: Math.max(28, Math.min(sense.map.mapWidth - 28, sc.x + Math.cos(wmPatrolAngle) * maxPatrolR)),
    y: Math.max(28, Math.min(sense.map.mapHeight - 28, sc.y + Math.sin(wmPatrolAngle) * maxPatrolR))
  };
  if (Math.hypot(pt.x - localPos.x, pt.y - localPos.y) < 16) {
    wmPatrolAngle = (wmPatrolAngle + 1.15) % (Math.PI * 2);
  }
  return {
    key: 'patrol',
    pos: pt,
    layer: playerLayer,
    label: 'PATROL SAFE ZONE',
    isBuilding: false
  };
}

function wmIsPointInsideSolid(pt, obstacles, buildings, playerLayer, ignoreObs = null) {
  if (Array.isArray(buildings)) {
    for (const b of buildings) {
      if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
      if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
      if (b.position && Math.hypot(b.position.x - pt.x, b.position.y - pt.y) > 75) continue;
      const surf = getClosestPointOnObstacle(b, pt);
      if (surf && surf.dist < 1.55) return true;
    }
  }
  if (Array.isArray(obstacles)) {
    for (const o of obstacles) {
      if (!o || o === ignoreObs || o.dead || o.destroyed || o.isBuilding || o.type === 4) continue;
      if (o.definition?.noCollisions || o.definition?.isStair) continue;
      if (o.isDoor && !o.door?.locked) continue;
      if (!isObstacleOnSameLayer(o, playerLayer)) continue;
      const op = wmGetObjectPos(o);
      if (op && Math.hypot(op.x - pt.x, op.y - pt.y) > 20) continue;
      const surf = getClosestPointOnObstacle(o, pt);
      if (surf && surf.dist < 1.55) return true;
    }
  }
  return false;
}

export function wmFindTacticalCover(localPos, threatPos, obstacles, sense, playerLayer, buildings = null, enemies = null) {
  if (!localPos || !threatPos) return null;

  // Gather all nearby same-floor threats within 65u for multi-enemy cover evaluation
  const threats = [{ x: threatPos.x, y: threatPos.y }];
  if (Array.isArray(enemies)) {
    for (const e of enemies) {
      if (!e || !e.player || e.player.dead || e.player.destroyed || e.isSameFloor === false) continue;
      const ep = e.enemyWorldPos || (e.player.position ? { x: e.player.position.x, y: e.player.position.y } : null);
      if (!ep) continue;
      if (Math.hypot(ep.x - threatPos.x, ep.y - threatPos.y) < 1.5) continue;
      if (Math.hypot(ep.x - localPos.x, ep.y - localPos.y) <= 65) {
        threats.push(ep);
      }
    }
  }

  const curThreatDist = Math.hypot(localPos.x - threatPos.x, localPos.y - threatPos.y);
  const toThreatX = (threatPos.x - localPos.x) / (curThreatDist || 1);
  const toThreatY = (threatPos.y - localPos.y) / (curThreatDist || 1);

  let bestPt = null;
  let bestScore = Infinity;

  if (Array.isArray(obstacles)) {
    for (const obs of obstacles) {
      if (!obs || obs.dead || obs.destroyed || obs.isDoor || obs.isBuilding || obs.type === 4) continue;
      if (!isObstacleBulletBlock(obs) || !isObstacleOnSameLayer(obs, playerLayer)) continue;
      if (obs.definition?.explosion || obs.definition?.isWindow) continue;
      const obsPos = wmGetObjectPos(obs);
      if (!obsPos) continue;

      const dLocal = Math.hypot(obsPos.x - localPos.x, obsPos.y - localPos.y);
      if (dLocal > 55 || dLocal < 1.5) continue;

      const obsRadius = wmGetObstacleRadius(obs);
      if (obsRadius < 1.1) continue;

      const dx = obsPos.x - threatPos.x;
      const dy = obsPos.y - threatPos.y;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;

      const shadowPt = {
        x: obsPos.x + (dx / len) * (obsRadius + 3.8),
        y: obsPos.y + (dy / len) * (obsRadius + 3.8)
      };

      if (shadowPt.x < 18 || shadowPt.x > sense.map.mapWidth - 18 || shadowPt.y < 18 || shadowPt.y > sense.map.mapHeight - 18) continue;
      if (!wmIsPointSafeFromGas(shadowPt, sense.gas, 5)) continue;

      const distFromThreat = Math.hypot(shadowPt.x - threatPos.x, shadowPt.y - threatPos.y);
      const isHardCover = !!(obs.definition?.indestructible || obs.definition?.isWall || !canMeleeBreakObstacle(obs, sense?.melee));

      // Never pick a cover point that leaves us dangerously close to the enemy (unless it's hard cover and >= 14u)
      const minSafeDist = isHardCover ? 14 : 20;
      if (distFromThreat < minSafeDist && distFromThreat < curThreatDist + 3) continue;

      // Primary threat MUST be blocked by cover at shadowPt
      if (!checkBulletObstacleIntersection(threatPos, shadowPt, playerLayer)) continue;

      // Ensure shadowPt isn't wedged inside another solid wall/obstacle
      if (wmIsPointInsideSolid(shadowPt, obstacles, buildings, playerLayer, obs)) continue;

      // Count how many OTHER nearby threats still have direct LOS to shadowPt
      let exposedOtherThreats = 0;
      for (let t = 1; t < threats.length; t++) {
        if (!checkBulletObstacleIntersection(threats[t], shadowPt, playerLayer)) {
          exposedOtherThreats++;
        }
      }

      const distToShadow = Math.hypot(shadowPt.x - localPos.x, shadowPt.y - localPos.y);
      const moveLen = distToShadow || 1;
      const forwardDot = ((shadowPt.x - localPos.x) / moveLen) * toThreatX + ((shadowPt.y - localPos.y) / moveLen) * toThreatY;

      // Strongly reward distance AWAY from threat + indestructible hard cover; penalize running toward threat or fragile crates
      let score = distToShadow * 0.85 - distFromThreat * 1.15;
      if (isHardCover) score -= 18;
      else if (obsRadius < 2.3) score += 16;
      if (forwardDot > 0.35) score += 22;
      score += exposedOtherThreats * 45;

      if (score < bestScore) {
        bestScore = score;
        bestPt = shadowPt;
      }
    }
  }

  if (bestPt) return bestPt;

  // Multi-threat retreat escape vector: run 36u away from combined enemy pressure + slight safe-zone bias
  let awayX = 0;
  let awayY = 0;
  for (const tp of threats) {
    const dx = localPos.x - tp.x;
    const dy = localPos.y - tp.y;
    const d = Math.hypot(dx, dy) || 1;
    const w = 1 / Math.max(8, d);
    awayX += (dx / d) * w;
    awayY += (dy / d) * w;
  }
  const al = Math.hypot(awayX, awayY) || 1;
  const sx = sense.gas.safeCenter.x - localPos.x;
  const sy = sense.gas.safeCenter.y - localPos.y;
  const sl = Math.hypot(sx, sy) || 1;
  const rx = (awayX / al) * 0.80 + (sx / sl) * 0.20;
  const ry = (awayY / al) * 0.80 + (sy / sl) * 0.20;
  const rl = Math.hypot(rx, ry) || 1;
  return {
    x: Math.max(20, Math.min(sense.map.mapWidth - 20, localPos.x + (rx / rl) * 36)),
    y: Math.max(20, Math.min(sense.map.mapHeight - 20, localPos.y + (ry / rl) * 36))
  };
}

// ============================================================================
// ESCAPE BUILDING (CAT_17): Detects stale indoor linger and routes cleanly outside
// ============================================================================

function wmGetBuildingRect(b) {
  if (!b) return null;
  const hb = b.ceilingHitbox || b.scopeHitbox || b.hitbox;
  if (!hb) return null;
  if (hb.min && hb.max) {
    return {
      minX: Math.min(hb.min.x, hb.max.x),
      minY: Math.min(hb.min.y, hb.max.y),
      maxX: Math.max(hb.min.x, hb.max.x),
      maxY: Math.max(hb.min.y, hb.max.y)
    };
  }
  if (typeof hb.toRectangle === 'function') {
    try {
      const r = hb.toRectangle();
      if (r && r.min && r.max) {
        return {
          minX: Math.min(r.min.x, r.max.x),
          minY: Math.min(r.min.y, r.max.y),
          maxX: Math.max(r.min.x, r.max.x),
          maxY: Math.max(r.min.y, r.max.y)
        };
      }
    } catch (_) {}
  }
  return null;
}

function wmGetContainingBuilding(localPos, buildings, playerLayer) {
  if (!localPos || !Array.isArray(buildings)) return null;
  let best = null;
  let bestArea = Infinity;
  for (const b of buildings) {
    if (!b || b.destroyed || b.dead) continue;
    const bName = String(b.definition?.idString || b.definition?.name || '').toLowerCase();
    if (bName.includes('bridge')) continue;
    if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
    const rect = wmGetBuildingRect(b);
    if (!rect) continue;
    if (
      localPos.x >= rect.minX - 1.2 && localPos.x <= rect.maxX + 1.2 &&
      localPos.y >= rect.minY - 1.2 && localPos.y <= rect.maxY + 1.2
    ) {
      const area = (rect.maxX - rect.minX) * (rect.maxY - rect.minY);
      if (area > 9 && area < bestArea) {
        bestArea = area;
        const cx = (rect.minX + rect.maxX) * 0.5;
        const cy = (rect.minY + rect.maxY) * 0.5;
        best = {
          building: b,
          key: b.position ? `b_${Math.round(b.position.x)}_${Math.round(b.position.y)}` : `b_${Math.round(cx)}_${Math.round(cy)}`,
          rect,
          center: { x: cx, y: cy }
        };
      }
    }
  }
  return best;
}

function wmBuildProgressSignature(sense) {
  if (!sense) return '';
  const g0 = sense.guns?.[0] ? `${sense.guns[0].id}:${sense.guns[0].totalAmmo}` : 'none';
  const g1 = sense.guns?.[1] ? `${sense.guns[1].id}:${sense.guns[1].totalAmmo}` : 'none';
  const it = sense.items || {};
  const meds = (it.gauze || 0) + (it.medikit || 0) * 10 + (it.cola || 0) * 100 + (it.tablets || 0) * 1000;
  const throwables = (it.frag_grenade || 0) + (it.smoke_grenade || 0) * 10 + (it.c4 || 0) * 100;
  return `${g0}|${g1}|${sense.melee?.id || ''}|v${sense.vestLevel}|h${sense.helmetLevel}|p${sense.backpackLevel}|s${sense.activeScopeId || ''}|m${meds}|t${throwables}`;
}

function wmFindBuildingEscapePoint(localPos, bInfo, obstacles, buildings, sense, playerLayer) {
  const mapW = sense?.map?.mapWidth || 1924;
  const mapH = sense?.map?.mapHeight || 1924;
  const safeCenter = sense?.gas?.safeCenter || { x: mapW * 0.5, y: mapH * 0.5 };
  const rect = bInfo?.rect || {
    minX: localPos.x - 14,
    minY: localPos.y - 14,
    maxX: localPos.x + 14,
    maxY: localPos.y + 14
  };
  const cx = (rect.minX + rect.maxX) * 0.5;
  const cy = (rect.minY + rect.maxY) * 0.5;

  const isPointValidOutdoor = (pt) => {
    if (pt.x < 18 || pt.x > mapW - 18 || pt.y < 18 || pt.y > mapH - 18) return false;
    if (!wmIsPointSafeFromGas(pt, sense.gas, 4)) return false;
    if (wmIsPointInsideSolid(pt, obstacles, buildings, 0, null)) return false;
    return true;
  };

  // Priority A (Ground floor): Unlocked exterior doors on the building's perimeter -> project 8u outside
  if (playerLayer === 0 && Array.isArray(obstacles)) {
    let bestDoorExit = null;
    let bestDoorScore = Infinity;

    for (const obs of obstacles) {
      if (!obs || obs.dead || obs.destroyed || !obs.isDoor || obs.door?.locked) continue;
      if (!isObstacleOnSameLayer(obs, 0)) continue;
      const dp = wmGetObjectPos(obs);
      if (!dp) continue;
      if (dp.x < rect.minX - 3 || dp.x > rect.maxX + 3 || dp.y < rect.minY - 3 || dp.y > rect.maxY + 3) continue;

      // Project outward away from nearest perimeter edge (or building center)
      const dLeft = Math.abs(dp.x - rect.minX);
      const dRight = Math.abs(dp.x - rect.maxX);
      const dTop = Math.abs(dp.y - rect.minY);
      const dBottom = Math.abs(dp.y - rect.maxY);
      const minEdge = Math.min(dLeft, dRight, dTop, dBottom);
      if (minEdge > 3.5) continue; // Interior room door, not exterior exit

      let ox = 0;
      let oy = 0;
      if (minEdge === dLeft) ox = -1;
      else if (minEdge === dRight) ox = 1;
      else if (minEdge === dTop) oy = -1;
      else oy = 1;

      const exitPt = { x: dp.x + ox * 8.5, y: dp.y + oy * 8.5 };
      if (!isPointValidOutdoor(exitPt)) continue;

      const dSelf = Math.hypot(exitPt.x - localPos.x, exitPt.y - localPos.y);
      const dSafe = Math.hypot(exitPt.x - safeCenter.x, exitPt.y - safeCenter.y);
      const sc = dSelf + dSafe * 0.08;
      if (sc < bestDoorScore) {
        bestDoorScore = sc;
        bestDoorExit = exitPt;
      }
    }
    if (bestDoorExit) return bestDoorExit;
  }

  // Priority B: Perimeter outdoor sample points (handles open warehouses, barns, and underground stair exits)
  const margin = 9.5;
  const midX = (rect.minX + rect.maxX) * 0.5;
  const midY = (rect.minY + rect.maxY) * 0.5;
  const q1X = rect.minX + (rect.maxX - rect.minX) * 0.25;
  const q3X = rect.minX + (rect.maxX - rect.minX) * 0.75;
  const q1Y = rect.minY + (rect.maxY - rect.minY) * 0.25;
  const q3Y = rect.minY + (rect.maxY - rect.minY) * 0.75;

  const candidates = [
    { x: midX, y: rect.minY - margin },
    { x: q1X, y: rect.minY - margin },
    { x: q3X, y: rect.minY - margin },
    { x: midX, y: rect.maxY + margin },
    { x: q1X, y: rect.maxY + margin },
    { x: q3X, y: rect.maxY + margin },
    { x: rect.minX - margin, y: midY },
    { x: rect.minX - margin, y: q1Y },
    { x: rect.minX - margin, y: q3Y },
    { x: rect.maxX + margin, y: midY },
    { x: rect.maxX + margin, y: q1Y },
    { x: rect.maxX + margin, y: q3Y }
  ];

  let bestPt = null;
  let bestScore = Infinity;
  for (const pt of candidates) {
    if (!isPointValidOutdoor(pt)) continue;
    const dSelf = Math.hypot(pt.x - localPos.x, pt.y - localPos.y);
    const dSafe = Math.hypot(pt.x - safeCenter.x, pt.y - safeCenter.y);
    const sc = dSelf + dSafe * 0.12;
    if (sc < bestScore) {
      bestScore = sc;
      bestPt = pt;
    }
  }

  if (bestPt) return bestPt;

  // Final fallback: step 24u toward safe zone center outside the building
  const dx = safeCenter.x - cx;
  const dy = safeCenter.y - cy;
  const dl = Math.hypot(dx, dy) || 1;
  return {
    x: Math.max(20, Math.min(mapW - 20, cx + (dx / dl) * 24)),
    y: Math.max(20, Math.min(mapH - 20, cy + (dy / dl) * 24))
  };
}

export function wmIsBuildingEscapeActive(now = performance.now()) {
  return !!(wmEscapeTargetPos && now < wmEscapeActiveUntil);
}

export function wmUpdateAndGetBuildingEscape(ctx) {
  const { localPos, buildings, obstacles, sense, now } = ctx;
  const playerLayer = sense?.playerLayer ?? 0;
  if (!localPos || !sense) return null;

  const bInfo = wmGetContainingBuilding(localPos, buildings, playerLayer);
  const isIndoors = !!bInfo || playerLayer !== 0;

  // Check if an active Escape Building order has completed (bot is safely outdoors)
  if (wmEscapeTargetPos) {
    const expired = now >= wmEscapeActiveUntil;
    const r = wmEscapeBuildingRect;
    const clearOfEscapedRect = !r || (
      localPos.x < r.minX - 3.0 || localPos.x > r.maxX + 3.0 ||
      localPos.y < r.minY - 3.0 || localPos.y > r.maxY + 3.0
    );
    const reachedExit = Math.hypot(wmEscapeTargetPos.x - localPos.x, wmEscapeTargetPos.y - localPos.y) <= 4.2;

    if (expired || (playerLayer === 0 && (!isIndoors || (clearOfEscapedRect && reachedExit)))) {
      wmEscapeActiveUntil = 0;
      wmEscapeTargetPos = null;
      wmEscapeBuildingKey = null;
      wmEscapeBuildingRect = null;
      wmIndoorBuildingKey = null;
      wmIndoorLastProgressAt = now;
    } else {
      return {
        key: `escape_building_${wmEscapeBuildingKey || 'indoor'}`,
        pos: wmEscapeTargetPos,
        layer: 0,
        buildingKey: wmEscapeBuildingKey
      };
    }
  }

  if (!isIndoors) {
    wmIndoorBuildingKey = null;
    wmIndoorEnteredAt = 0;
    wmIndoorLastProgressAt = now;
    wmIndoorProgressSig = wmBuildProgressSignature(sense);
    return null;
  }

  const curKey = bInfo ? bInfo.key : `layer_${playerLayer}`;
  const sig = wmBuildProgressSignature(sense);

  // Entering a new building resets the indoor timer
  if (wmIndoorBuildingKey !== curKey) {
    wmIndoorBuildingKey = curKey;
    wmIndoorEnteredAt = now;
    wmIndoorLastProgressAt = now;
    wmIndoorProgressSig = sig;
    return null;
  }

  // Any loot pickup / ammo / armor / med / throwable gain OR active close combat resets staleness timer
  const inCloseCombat = !!(ctx.nearestSameFloorEnemy && ctx.nearestSameFloorDist <= 38);
  if (sig !== wmIndoorProgressSig || inCloseCombat) {
    wmIndoorProgressSig = sig;
    wmIndoorLastProgressAt = now;
    return null;
  }

  // Trigger ESCAPE BUILDING when bot lingered indoors >= 9s without gaining loot or completing anything
  if (now - wmIndoorLastProgressAt >= WM_INDOOR_STALE_MS) {
    const exitPos = wmFindBuildingEscapePoint(localPos, bInfo, obstacles, buildings, sense, playerLayer);
    if (bInfo?.key) wmMarkVisited(bInfo.key);
    wmEscapeBuildingKey = curKey;
    wmEscapeBuildingRect = bInfo ? bInfo.rect : null;
    wmEscapeTargetPos = exitPos;
    wmEscapeActiveUntil = now + WM_ESCAPE_MAX_MS;
    return {
      key: `escape_building_${curKey}`,
      pos: exitPos,
      layer: 0,
      buildingKey: curKey
    };
  }

  return null;
}
