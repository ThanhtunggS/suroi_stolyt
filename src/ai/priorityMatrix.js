/**
 * All Automatic — Phase 2: Goal Priority Matrix Engine
 * Computes marginal utility gain (ΔV), applies Category Weights (W_cat),
 * spatial distance decay (EffectiveDist / D_0), sticky hysteresis (+8), and exposure risk (R_danger).
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { clamp } from '../math/geometry.js';
import { isThrowableItem } from '../data/weapons.js';
import { getPlayerWorldPosition, getEntityKey } from '../core/kinematics.js';
import {
  canMeleeBreakObstacle,
  getClosestPointOnObstacle,
  checkBulletObstacleIntersection
} from '../core/obstacles.js';
import {
  AI_GUN_DB,
  AI_EPHEMERAL_AMMO,
  aiNormalizeWeaponId,
  aiIsItemSlotFull
} from './sense.js';
import {
  wmGetObjectKey,
  wmGetObjectPos,
  wmIsUnreachable,
  wmIsPointSafeFromGas,
  wmFindExplorationTarget,
  wmFindTacticalCover,
  wmUpdateAndGetBuildingEscape
} from './worldMemory.js';
import {
  US_VEST_SCORES,
  US_HELMET_SCORES,
  US_BACKPACK_SCORES,
  US_SCOPE_SCORES,
  US_CATEGORY_WEIGHTS,
  US_CATEGORY_D0,
  usGetGunScore,
  usGetMeleeScore,
  usGetAmmoScore,
  usGetCapacityScore,
  usGetThrowableScore,
  usGetKillScore,
  usGetRetreatScore,
  usGetGasScore,
  usGetHazardScore,
  usClassifyContainer
} from './utilityScale.js';

const PM_COMMON_AMMO = new Set(['9mm', '556mm', '762mm', '12g', '545mm']);
const PM_RARE_AMMO = new Set(['50cal', '338lap', 'firework_rocket', 'flare']);
const PM_SCOPE_KEYS = ['2x_scope', '4x_scope', '8x_scope', '15x_scope', '16x_scope'];
const PM_PACK_CAP_FALLBACK = {
  gauze: 5,
  medikit: 1,
  vaccine_syringe: 1,
  cola: 2,
  tablets: 1,
  frag_grenade: 3,
  smoke_grenade: 3,
  c4: 2,
  '9mm': 120,
  '556mm': 90,
  '762mm': 90,
  '545mm': 90,
  '12g': 15
};

function pmGetWallPenalty(pStart, pEnd, playerLayer, ignoreObs, meleeInfo) {
  const hit = checkBulletObstacleIntersection(pStart, pEnd, playerLayer, ignoreObs);
  if (!hit) return 0;
  const obs = hit.obstacle;
  const def = obs?.definition;
  const isRedWall = !obs || obs.isBuilding || obs.type === 4 || !!def?.isWall || !!def?.isWindow || !canMeleeBreakObstacle(obs, meleeInfo);
  return isRedWall ? 32 : 10;
}

function pmScoreCandidate(rawDeltaV, weight, distWorld, wallPenalty, diffFloor, d0, key, stickyKey, exposureRisk = 0) {
  if (rawDeltaV <= 0) return null;
  const weightedV = rawDeltaV * weight;
  const effDist = distWorld + (wallPenalty || 0) + (diffFloor ? 22 : 0);
  const decay = Number.isFinite(d0) && d0 > 0 ? Math.pow(1 + effDist / d0, 0.75) : 1.0;
  const sticky = stickyKey && key === stickyKey ? 8.0 : 0;
  const priority = weightedV / decay + sticky - exposureRisk;
  return { weightedV, effDist, decay, priority };
}

function pmIsGunDef(def, normId) {
  if (!def) return false;
  if (def.defType === 9 || def.defType === 'gun') return true;
  if (def.ammoType || def.ballistics) return true;
  return !!AI_GUN_DB[normId.replace(/^dual_/, '')];
}

function pmIsMeleeDef(def, normId) {
  if (!def) return false;
  if (def.defType === 13 || def.defType === 'melee') return true;
  if (def.obstacleMultiplier !== undefined && def.defType !== 9) return true;
  return usGetMeleeScore(normId) > 10 && def.defType === undefined;
}

function pmComputeExposureRisk(candPos, localPos, threatPos, playerLayer, enemyHasDirectLOS, hasUsableGun) {
  if (!enemyHasDirectLOS || !hasUsableGun || !threatPos || !candPos) return 0;
  const dtX = threatPos.x - localPos.x;
  const dtY = threatPos.y - localPos.y;
  const dtLen = Math.hypot(dtX, dtY) || 1;
  const dcX = candPos.x - localPos.x;
  const dcY = candPos.y - localPos.y;
  const dcLen = Math.hypot(dcX, dcY);
  if (dcLen < 1.5) return 0;

  const forwardDot = (dtX / dtLen) * (dcX / dcLen) + (dtY / dtLen) * (dcY / dcLen);
  if (forwardDot <= 0.35) return 0;

  const candToThreat = Math.hypot(threatPos.x - candPos.x, threatPos.y - candPos.y);
  if (candToThreat > dtLen + 2) return 0;

  // Exposed only if no obstacle shelters candPos from threatPos
  if (checkBulletObstacleIntersection(candPos, threatPos, playerLayer, null)) return 0;
  return 12 + 13 * clamp(1 - candToThreat / 35, 0, 1);
}

function pmGetMaxOwnedScopeScore(sense) {
  let maxS = US_SCOPE_SCORES[sense.activeScopeId] || 0;
  for (const sc of PM_SCOPE_KEYS) {
    if ((sense.items[sc] || 0) > 0) {
      const s = US_SCOPE_SCORES[sc] || 0;
      if (s > maxS) maxS = s;
    }
  }
  return maxS;
}

export function pmEvaluateGroundLootDelta(loot, sense, localPos, nearestEnemyDist, allLoots) {
  if (!loot || loot.destroyed || loot.dead) return null;
  const def = loot.definition || loot;
  if (!def) return null;

  const rawId = def.idString || loot.idString || def.name || '';
  const id = aiNormalizeWeaponId(rawId, '');
  if (!id) return null;

  const defType = def.defType;
  const isGun = pmIsGunDef(def, id);
  const isArmorOrPack = (
    defType === 1 || defType === 'armor' || def.armorType !== undefined ||
    defType === 2 || defType === 'backpack' || !!def.maxCapacity
  );

  // Client interactability check (skip for Guns AND Armor/Backpack because we check itemLv > curLv authoritatively!)
  if (!isGun && !isArmorOrPack && typeof loot.canInteract === 'function' && sense.player) {
    try {
      if (!loot.canInteract(sense.player)) return null;
    } catch (_) {}
  }

  const g0 = sense.guns[0];
  const g1 = sense.guns[1];
  const dropCount = typeof loot.count === 'number' && loot.count > 0 ? loot.count : 1;

  // CAT 01: Guns
  if (isGun) {
    const baseId = id.replace(/^dual_/, '');
    const dbMeta = AI_GUN_DB[baseId] || {};
    const ammoType = String(def.ammoType || dbMeta.ammoType || '');
    const isEphem = AI_EPHEMERAL_AMMO.has(ammoType);
    const reserve = ammoType ? (isEphem ? Infinity : (sense.items[ammoType] || 0)) : 0;

    let nearbyAmmo = false;
    const lootPos = wmGetObjectPos(loot);
    if (!isEphem && ammoType && reserve <= 0 && lootPos && Array.isArray(allLoots)) {
      for (const other of allLoots) {
        if (!other || other === loot || other.destroyed || other.dead) continue;
        const oid = String(other.definition?.idString || other.idString || '').toLowerCase();
        if (oid !== ammoType) continue;
        const op = wmGetObjectPos(other);
        if (op && Math.hypot(op.x - lootPos.x, op.y - lootPos.y) <= 14) {
          nearbyAmmo = true;
          break;
        }
      }
    }

    const hasAmmoForGun = isEphem || reserve > 0 || nearbyAmmo;
    if (!hasAmmoForGun && (sense.hasUsableGun || nearestEnemyDist <= 38)) {
      return null;
    }

    const newScore = usGetGunScore(def.idString ? def : id);
    const isDualMatch =
      (g0 && !sense.gunSlotLocked[0] && (g0.def?.dualVariant === id || (g0.baseId === baseId && g0.def?.dualVariant))) ||
      (g1 && !sense.gunSlotLocked[1] && (g1.def?.dualVariant === id || (g1.baseId === baseId && g1.def?.dualVariant)));

    let rawDeltaV = 0;
    let equipSlotBeforeLoot = null;

    if (isDualMatch) {
      const matchGun = (g0 && (g0.def?.dualVariant === id || g0.baseId === baseId)) ? g0 : g1;
      const curDualScore = usGetGunScore(matchGun.def || matchGun.id, matchGun.isDual);
      const dualTargetScore = usGetGunScore(baseId, true);
      rawDeltaV = Math.max(10, dualTargetScore - curDualScore);
    } else if ((!g0 && !sense.gunSlotLocked[0]) || (!g1 && !sense.gunSlotLocked[1])) {
      rawDeltaV = newScore + (!sense.hasUsableGun ? 35 : 0);
    } else {
      const candSlots = [0, 1].filter((s) => sense.guns[s] && !sense.gunSlotLocked[s]);
      if (candSlots.length === 0) return null;
      let weakSlot = candSlots[0];
      if (candSlots.length === 2) {
        const s0 = usGetGunScore(sense.guns[0].def || sense.guns[0].id, sense.guns[0].isDual);
        const s1 = usGetGunScore(sense.guns[1].def || sense.guns[1].id, sense.guns[1].isDual);
        if (s1 < s0) weakSlot = 1;
      }
      const weakGun = sense.guns[weakSlot];
      if (weakGun.totalAmmo > 0 && !hasAmmoForGun) return null;

      const weakScore = usGetGunScore(weakGun.def || weakGun.id, weakGun.isDual);
      const delta = newScore - weakScore;
      if (delta < 2) return null;
      rawDeltaV = delta;
      equipSlotBeforeLoot = weakSlot;
    }

    rawDeltaV = clamp(rawDeltaV, 0, 100);
    if (rawDeltaV <= 0) return null;
    return {
      cat: 'CAT_01',
      kind: 'loot',
      subKind: 'gun',
      rawDeltaV,
      weight: US_CATEGORY_WEIGHTS.CAT_01,
      d0: US_CATEGORY_D0.CAT_01,
      equipSlotBeforeLoot,
      label: `GUN: ${def.name || id}`
    };
  }

  // CAT 02: Melee
  if (pmIsMeleeDef(def, id)) {
    if (sense.melee.locked || id === sense.melee.id) return null;
    const curS = usGetMeleeScore(sense.melee.id);
    const newS = usGetMeleeScore(id);
    const delta = newS - curS;
    if (delta <= 2) return null;
    return {
      cat: 'CAT_02',
      kind: 'loot',
      subKind: 'melee',
      rawDeltaV: clamp(delta, 0, 100),
      weight: US_CATEGORY_WEIGHTS.CAT_02,
      d0: US_CATEGORY_D0.CAT_02,
      equipSlotBeforeLoot: null,
      label: `MELEE: ${def.name || id}`
    };
  }

  // CAT 04: Protection (Vest, Helmet & Perks)
  if (defType === 1 || defType === 'armor' || def.armorType !== undefined) {
    const itemLv = typeof def.level === 'number'
      ? clamp(def.level, 0, 4)
      : (id.includes('power_') || id.includes('halycon') || id.includes('ntk') || id.includes('erv') || id.includes('werewolf')
        ? 4
        : (id.includes('tactical') || id.includes('heavy') ? 3 : (id.includes('regular') || id.includes('medium') ? 2 : 1)));
    const isHelmet = def.armorType === 0 || def.armorType === 'helmet' || id.includes('helmet') || id.includes('halycon') || id.includes('ntk');
    const curLv = clamp(isHelmet ? sense.helmetLevel : sense.vestLevel, 0, 4);
    if (itemLv <= curLv) return null;

    const table = isHelmet ? US_HELMET_SCORES : US_VEST_SCORES;
    const delta = table[itemLv] - table[curLv];
    if (delta <= 0) return null;
    return {
      cat: 'CAT_04',
      kind: 'loot',
      subKind: isHelmet ? 'helmet' : 'vest',
      rawDeltaV: delta,
      weight: US_CATEGORY_WEIGHTS.CAT_04,
      d0: US_CATEGORY_D0.CAT_04,
      equipSlotBeforeLoot: null,
      isMandatoryGearUpgrade: true,
      label: isHelmet ? `HELMET Lv${itemLv}` : `VEST Lv${itemLv}`
    };
  }

  // Perks
  if (defType === 14 || defType === 'perk') {
    if (sense.player && typeof sense.player.hasPerk === 'function' && sense.player.hasPerk(id)) return null;
    return {
      cat: 'CAT_04',
      kind: 'loot',
      subKind: 'perk',
      rawDeltaV: 62,
      weight: US_CATEGORY_WEIGHTS.CAT_04,
      d0: US_CATEGORY_D0.CAT_04,
      equipSlotBeforeLoot: null,
      label: `PERK: ${def.name || id}`
    };
  }

  // CAT 05: Backpack
  if (defType === 2 || defType === 'backpack' || def.maxCapacity) {
    const itemLv = typeof def.level === 'number'
      ? clamp(def.level, 0, 4)
      : (id.includes('power_') || id.includes('mule') || id.includes('amp') ? 4 : (id.includes('tactical') || id.includes('large') ? 3 : (id.includes('regular') || id.includes('medium') ? 2 : 1)));
    const curLv = clamp(sense.backpackLevel, 0, 4);
    if (itemLv <= curLv) return null;
    const delta = US_BACKPACK_SCORES[itemLv] - US_BACKPACK_SCORES[curLv];
    if (delta <= 0) return null;
    return {
      cat: 'CAT_05',
      kind: 'loot',
      subKind: 'backpack',
      rawDeltaV: delta,
      weight: US_CATEGORY_WEIGHTS.CAT_05,
      d0: US_CATEGORY_D0.CAT_05,
      equipSlotBeforeLoot: null,
      isMandatoryGearUpgrade: true,
      label: `PACK Lv${itemLv}`
    };
  }

  // CAT 06: Scopes
  if (defType === 17 || defType === 'scope' || typeof def.zoomLevel === 'number' || id.endsWith('_scope')) {
    if ((sense.items[id] || 0) > 0 || sense.activeScopeId === id || id === '1x_scope') return null;
    const newS = US_SCOPE_SCORES[id] || 0;
    const maxCur = pmGetMaxOwnedScopeScore(sense);
    const delta = Math.max(0, newS - maxCur);
    if (delta <= 0) return null;
    return {
      cat: 'CAT_06',
      kind: 'loot',
      subKind: 'scope',
      rawDeltaV: delta,
      weight: US_CATEGORY_WEIGHTS.CAT_06,
      d0: US_CATEGORY_D0.CAT_06,
      equipSlotBeforeLoot: null,
      label: `SCOPE: ${def.name || id}`
    };
  }

  // CAT 03: Ammo
  if (defType === 0 || defType === 'ammo') {
    if (def.ephemeral) return null;
    const curReserve = sense.items[id] || 0;
    const packCap = sense.packCaps[id] || PM_PACK_CAP_FALLBACK[id] || 120;
    if (aiIsItemSlotFull(id, curReserve, packCap)) return null;

    let bestDelta = 0;
    for (const g of [g0, g1]) {
      if (g && g.ammoType === id) {
        const curTotal = g.totalAmmo;
        const magCap = Math.max(1, g.capacity || 20);
        const beforeS = usGetAmmoScore(curTotal, magCap, packCap + magCap);
        const afterS = usGetAmmoScore(curTotal + dropCount, magCap, packCap + magCap);
        const d = afterS - beforeS;
        if (d > bestDelta) bestDelta = d;
      }
    }
    if (bestDelta <= 0) {
      if (PM_COMMON_AMMO.has(id)) {
        bestDelta = curReserve <= 0 ? 15 : 5;
      } else if (PM_RARE_AMMO.has(id)) {
        bestDelta = id === '338lap' || id === 'flare' ? (curReserve <= 0 ? 22 : 10) : (curReserve <= 0 ? 15 : 6);
      } else {
        bestDelta = curReserve <= 0 ? 12 : 4;
      }
    }

    if (bestDelta <= 0) return null;
    return {
      cat: 'CAT_03',
      kind: 'loot',
      subKind: 'ammo',
      rawDeltaV: clamp(bestDelta, 0, 100),
      weight: US_CATEGORY_WEIGHTS.CAT_03,
      d0: US_CATEGORY_D0.CAT_03,
      equipSlotBeforeLoot: null,
      label: `AMMO: ${id}`
    };
  }

  // CAT 07 (Heal Inventory) & CAT 08 (Adrenaline Inventory)
  if (defType === 10 || defType === 'healing' || def.healType !== undefined) {
    const count = sense.items[id] || 0;
    const cap = sense.packCaps[id] || PM_PACK_CAP_FALLBACK[id] || 5;
    if (aiIsItemSlotFull(id, count, cap)) return null;

    const effDrop = (typeof loot.count === 'number' && loot.count > 0) ? loot.count : (id === 'gauze' ? 5 : 1);
    const isAdren = id === 'cola' || id === 'tablets';
    const beforeS = usGetCapacityScore(count, cap);
    const afterS = usGetCapacityScore(Math.min(cap, count + effDrop), cap);
    let delta = Math.max(0, afterS - beforeS);
    if (!isAdren && id === 'vaccine_syringe' && sense.infected && count === 0) {
      delta = Math.max(delta, 95);
    }

    const healUnits = (sense.items.gauze || 0) * 15 + (sense.items.medikit || 0) * 100;
    const boostUnits = (sense.items.cola || 0) * 25 + (sense.items.tablets || 0) * 50;

    if (isAdren) {
      let scarcityMult = 1.0;
      if (boostUnits === 0) {
        delta = Math.max(delta, id === 'tablets' ? 100 : 86);
        scarcityMult = 1.60;
      } else if (boostUnits <= 50) {
        delta = Math.max(delta, id === 'tablets' ? 85 : 68);
        scarcityMult = 1.30;
      } else if (boostUnits <= 100) {
        delta = Math.max(delta, id === 'tablets' ? 65 : 46);
        scarcityMult = 1.12;
      } else {
        delta = Math.max(delta, id === 'tablets' ? 45 : 30);
      }
      if (delta <= 0) return null;
      const adrenUrgency = sense.adrenaline < 85
        ? (sense.adrenaline <= 20
          ? 1.25 + ((20 - sense.adrenaline) / 20) * 0.20
          : 1.0 + ((85 - sense.adrenaline) / 65) * 0.25)
        : 1.0;
      return {
        cat: 'CAT_08',
        kind: 'loot',
        subKind: id,
        rawDeltaV: clamp(delta, 0, 100),
        weight: US_CATEGORY_WEIGHTS.CAT_08 * scarcityMult * adrenUrgency,
        d0: US_CATEGORY_D0.CAT_08,
        equipSlotBeforeLoot: null,
        label: `BOOST: ${def.name || id}`
      };
    }

    let scarcityMult = 1.0;
    if (healUnits === 0) {
      delta = Math.max(delta, id === 'medikit' ? 98 : 82);
      scarcityMult = 1.70;
    } else if (healUnits <= 60) {
      delta = Math.max(delta, id === 'medikit' ? 84 : 62);
      scarcityMult = 1.35;
    } else if (healUnits <= 120) {
      delta = Math.max(delta, id === 'medikit' ? 64 : 40);
      scarcityMult = 1.10;
    } else {
      delta = Math.max(delta, id === 'medikit' ? 46 : 26);
    }
    if (delta <= 0) return null;
    const baseHealW = id === 'gauze' ? US_CATEGORY_WEIGHTS.CAT_07_GAUZE : US_CATEGORY_WEIGHTS.CAT_07;
    const hpUrgency = sense.hpPercent < 90 ? (1 + ((100 - sense.hpPercent) / 100) * 0.95) : 1.0;
    return {
      cat: 'CAT_07',
      kind: 'loot',
      subKind: id,
      rawDeltaV: clamp(delta, 0, 100),
      weight: baseHealW * scarcityMult * hpUrgency,
      d0: US_CATEGORY_D0.CAT_07,
      equipSlotBeforeLoot: null,
      label: `HEAL: ${def.name || id}`
    };
  }

  // CAT 09: Throwables
  if (defType === 19 || isThrowableItem(loot)) {
    const count = sense.items[id] || 0;
    const cap = sense.packCaps[id] || PM_PACK_CAP_FALLBACK[id] || 3;
    if (aiIsItemSlotFull(id, count, cap)) return null;

    const beforeS = usGetThrowableScore(count, cap);
    const afterS = usGetThrowableScore(Math.min(cap, count + dropCount), cap);
    const delta = afterS - beforeS;
    if (delta <= 0.5) return null;

    return {
      cat: 'CAT_09',
      kind: 'loot',
      subKind: id,
      rawDeltaV: clamp(delta, 0, 100),
      weight: US_CATEGORY_WEIGHTS.CAT_09,
      d0: US_CATEGORY_D0.CAT_09,
      equipSlotBeforeLoot: null,
      label: `THROW: ${def.name || id}`
    };
  }

  return null;
}

/**
 * Builds the complete Goal Priority Matrix (Phase 2) for the current frame.
 */
export function pmBuildGoalPriorityMatrix(ctx, stickyKey = null) {
  const { sense, localPos, obstacles, allLoots, hazards, now } = ctx;
  const playerLayer = sense.playerLayer;
  const combatRadius = config.allAutoHuntEnemies ? 400 : 75;

  // Determine enemy direct LOS status & nearest threat for risk/detour penalties
  let enemyHasDirectLOS = false;
  let threatPos = ctx.nearestEnemyPos;
  let nearestThreatDist = ctx.nearestEnemyDist;
  for (const enemy of (state.enemies || [])) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
    if (enemy.isSameFloor === false) continue;
    const ep = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!ep) continue;
    const d = Math.hypot(ep.x - localPos.x, ep.y - localPos.y);
    if (d <= 75 && !checkBulletObstacleIntersection(ep, localPos, playerLayer, null)) {
      enemyHasDirectLOS = true;
      if (d <= nearestThreatDist) {
        nearestThreatDist = d;
        threatPos = ep;
      }
    }
  }

  const rankedGoals = [];

  // 1. CAT 14 — Lethal Hazards (Live Grenades / Activated C4)
  if (Array.isArray(hazards)) {
    for (let i = 0; i < hazards.length; i++) {
      const hz = hazards[i];
      if (!hz || (hz.isC4 && !hz.activated) || hz.dist >= hz.radius) continue;
      const awayAng = Math.atan2(localPos.y - hz.y, localPos.x - hz.x);
      const dodgePos = {
        x: clamp(localPos.x + Math.cos(awayAng) * 18, 18, sense.map.mapWidth - 18),
        y: clamp(localPos.y + Math.sin(awayAng) * 18, 18, sense.map.mapHeight - 18)
      };
      const raw = usGetHazardScore(hz);
      const hid = hz.id ?? i;
      const key = `hazard_${hid}`;
      const scored = pmScoreCandidate(raw, US_CATEGORY_WEIGHTS.CAT_14, 0, false, false, US_CATEGORY_D0.CAT_14, key, stickyKey, 0);
      if (scored) {
        rankedGoals.push({
          key,
          cat: 'CAT_14',
          kind: 'hazard',
          hazardId: hid,
          pos: dodgePos,
          layer: playerLayer,
          dist: 0,
          rawDeltaV: raw,
          weightedV: scored.weightedV,
          priority: scored.priority,
          isSurvivalEmergency: true,
          isAnchorEligible: true,
          isStopEligible: false,
          label: 'DODGE EXPLOSIVE',
          modeLabel: 'DODGE',
          hazard: hz
        });
      }
    }
  }

  // 2. CAT 13 — Avoid Red Zone / Safe Zone Rotation
  const gasScore = usGetGasScore(sense.gas);
  if (gasScore > 0 && sense.gas.safeCenter) {
    const sc = sense.gas.safeCenter;
    const dGas = Math.hypot(sc.x - localPos.x, sc.y - localPos.y);
    const key = 'gas_safe';
    const scored = pmScoreCandidate(gasScore, US_CATEGORY_WEIGHTS.CAT_13, dGas, false, false, US_CATEGORY_D0.CAT_13, key, stickyKey, 0);
    if (scored) {
      rankedGoals.push({
        key,
        cat: 'CAT_13',
        kind: 'gas',
        pos: sc,
        layer: 0,
        dist: dGas,
        rawDeltaV: gasScore,
        weightedV: scored.weightedV,
        priority: scored.priority,
        inGas: !!sense.gas.inGas,
        isSurvivalEmergency: true,
        isAnchorEligible: true,
        isStopEligible: false,
        label: sense.gas.inGas ? 'ESCAPE GAS' : 'ROTATE SAFE ZONE',
        modeLabel: 'GAS'
      });
    }
  }

  // 3. CAT 12 — Combat Retreat Movement (STRICTLY movement away from enemy — NO auto-heal action!)
  if (config.allAutoHealRetreat && ctx.enemySameFloor && ctx.nearestSameFloorEnemy) {
    const retreatRaw = usGetRetreatScore(sense.hpPercent);
    if (retreatRaw > 0) {
      const tEnemy = ctx.nearestSameFloorEnemy;
      const tPos = tEnemy.enemyWorldPos || getPlayerWorldPosition(tEnemy.player) || ctx.nearestEnemyPos;
      if (tPos) {
        const coverPos = wmFindTacticalCover(localPos, tPos, obstacles, sense, playerLayer, ctx.buildings, state.enemies);
        const retreatPos = coverPos || {
          x: clamp(localPos.x + Math.cos(Math.atan2(localPos.y - tPos.y, localPos.x - tPos.x)) * 36, 20, sense.map.mapWidth - 20),
          y: clamp(localPos.y + Math.sin(Math.atan2(localPos.y - tPos.y, localPos.x - tPos.x)) * 36, 20, sense.map.mapHeight - 20)
        };
        const key = 'combat_retreat';
        const scored = pmScoreCandidate(retreatRaw, US_CATEGORY_WEIGHTS.CAT_12, 0, false, false, US_CATEGORY_D0.CAT_12, key, stickyKey, 0);
        if (scored) {
          rankedGoals.push({
            key,
            cat: 'CAT_12',
            kind: 'retreat',
            pos: retreatPos,
            coverPos,
            threatPos: tPos,
            layer: playerLayer,
            dist: Math.hypot(retreatPos.x - localPos.x, retreatPos.y - localPos.y),
            rawDeltaV: retreatRaw,
            weightedV: scored.weightedV,
            priority: scored.priority,
            isUrgentRetreat: sense.hpPercent <= 20,
            isSurvivalEmergency: sense.hpPercent <= 20,
            isAnchorEligible: true,
            isStopEligible: false,
            label: 'RETREAT MOVE',
            modeLabel: 'RETREAT'
          });
        }
      }
    }
  }

  // 3b. CAT 16 — Out of Ammo Retreat (Score 100, Weight 1.0 -> Urgent reload retreat requested by Action Layer!)
  if (ctx.outOfAmmoNeedRetreat && (ctx.nearestSameFloorEnemy || ctx.nearestEnemy)) {
    const tEnemy = ctx.nearestSameFloorEnemy || ctx.nearestEnemy;
    const tPos = tEnemy.enemyWorldPos || getPlayerWorldPosition(tEnemy.player) || ctx.nearestEnemyPos;
    if (tPos) {
      const coverPos = wmFindTacticalCover(localPos, tPos, obstacles, sense, playerLayer, ctx.buildings, state.enemies);
      const retreatPos = coverPos || {
        x: clamp(localPos.x + Math.cos(Math.atan2(localPos.y - tPos.y, localPos.x - tPos.x)) * 36, 20, sense.map.mapWidth - 20),
        y: clamp(localPos.y + Math.sin(Math.atan2(localPos.y - tPos.y, localPos.x - tPos.x)) * 36, 20, sense.map.mapHeight - 20)
      };
      const key = 'out_of_ammo_retreat';
      const scored = pmScoreCandidate(100, US_CATEGORY_WEIGHTS.CAT_16, 0, 0, false, US_CATEGORY_D0.CAT_16, key, stickyKey, 0);
      if (scored) {
        rankedGoals.push({
          key,
          cat: 'CAT_16',
          kind: 'retreat',
          pos: retreatPos,
          coverPos,
          threatPos: tPos,
          layer: playerLayer,
          dist: Math.hypot(retreatPos.x - localPos.x, retreatPos.y - localPos.y),
          rawDeltaV: 100,
          weightedV: scored.weightedV,
          priority: scored.priority,
          isOutOfAmmoRetreat: true,
          isSurvivalEmergency: true,
          isAnchorEligible: true,
          isStopEligible: false,
          label: 'OUT OF AMMO: RETREAT',
          modeLabel: 'RELOAD'
        });
      }
    }
  }

  // 3c. CAT 17 — Escape Building (triggered when bot lingers indoors too long with no new loot / progress)
  const escapeBld = wmUpdateAndGetBuildingEscape(ctx);
  if (escapeBld && escapeBld.pos) {
    const dEsc = Math.hypot(escapeBld.pos.x - localPos.x, escapeBld.pos.y - localPos.y);
    const scored = pmScoreCandidate(80, US_CATEGORY_WEIGHTS.CAT_17, dEsc, 0, playerLayer !== 0, US_CATEGORY_D0.CAT_17, escapeBld.key, stickyKey, 0);
    if (scored) {
      rankedGoals.push({
        key: escapeBld.key,
        cat: 'CAT_17',
        kind: 'escape_building',
        pos: escapeBld.pos,
        layer: 0,
        isSameFloor: playerLayer === 0,
        dist: dEsc,
        rawDeltaV: 80,
        weightedV: scored.weightedV,
        priority: scored.priority,
        isAnchorEligible: true,
        isStopEligible: false,
        label: 'ESCAPE BUILDING',
        modeLabel: 'ESCAPE'
      });
    }
  }

  // 4. CAT 11 — Kill & Combat Pressure
  for (const enemy of (state.enemies || [])) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
    const ep = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!ep) continue;
    const d = Math.hypot(ep.x - localPos.x, ep.y - localPos.y);
    if (d >= combatRadius) continue;

    const killRaw = usGetKillScore(enemy, sense.hasUsableGun);
    if (killRaw <= 0) continue;

    const eLayer = typeof enemy.layer === 'number' ? enemy.layer : playerLayer;
    const diffFloor = enemy.isSameFloor === false;
    const key = `enemy_${getEntityKey(enemy.player)}`;
    const isCriticalKill = !enemy.isDowned && (enemy.damageDealt || 0) >= 80;
    const scored = pmScoreCandidate(killRaw, US_CATEGORY_WEIGHTS.CAT_11, d, false, diffFloor, US_CATEGORY_D0.CAT_11, key, stickyKey, 0);
    if (scored) {
      rankedGoals.push({
        key,
        cat: 'CAT_11',
        kind: 'enemy',
        pos: ep,
        layer: eLayer,
        isSameFloor: !diffFloor,
        dist: d,
        rawDeltaV: killRaw,
        weightedV: scored.weightedV,
        priority: scored.priority,
        enemy,
        isCriticalKill,
        isAnchorEligible: true,
        isStopEligible: false,
        label: isCriticalKill ? 'FINISH ENEMY' : (enemy.isDowned ? 'FINISH KNOCK' : 'ENGAGE ENEMY'),
        modeLabel: isCriticalKill ? 'KILL' : 'ENGAGE'
      });
    }
  }

  // Fallback Kite anchor in Gun Only mode when completely unarmed near an enemy
  if (config.allAutoGunOnly && !sense.hasUsableGun && ctx.nearestEnemy && ctx.nearestEnemyPos && ctx.nearestEnemyDist < 32) {
    const awayAng = Math.atan2(localPos.y - ctx.nearestEnemyPos.y, localPos.x - ctx.nearestEnemyPos.x);
    const kitePt = {
      x: clamp(localPos.x + Math.cos(awayAng) * 20, 18, sense.map.mapWidth - 18),
      y: clamp(localPos.y + Math.sin(awayAng) * 20, 18, sense.map.mapHeight - 18)
    };
    rankedGoals.push({
      key: 'kite_unarmed',
      cat: 'CAT_12',
      kind: 'retreat',
      pos: kitePt,
      threatPos: ctx.nearestEnemyPos,
      layer: playerLayer,
      dist: 20,
      rawDeltaV: 35,
      weightedV: 38.5,
      priority: 38.5,
      isUrgentRetreat: false,
      isAnchorEligible: true,
      isStopEligible: false,
      label: 'GUN ONLY: KITE',
      modeLabel: 'KITE'
    });
  }

  // 5. CAT 01 - 09 — Ground Loot Candidates
  if (Array.isArray(allLoots)) {
    for (const loot of allLoots) {
      if (!loot || loot.destroyed || loot.dead) continue;
      const pos = wmGetObjectPos(loot);
      if (!pos) continue;
      const key = wmGetObjectKey(loot);
      if (wmIsUnreachable(key, now)) continue;

      const d = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
      if (d > 85) continue;

      const def = loot.definition || loot;
      const isHealingLoot = def.defType === 10 || def.defType === 'healing' || def.healType !== undefined;
      if (!sense.gas.inGas && !wmIsPointSafeFromGas(pos, sense.gas, 4)) continue;
      if (sense.gas.inGas && !isHealingLoot && d > 10) continue;

      const evalRes = pmEvaluateGroundLootDelta(loot, sense, localPos, ctx.nearestEnemyDist, allLoots);
      if (!evalRes) continue;

      const lootLayer = typeof loot.layer === 'number' ? loot.layer : playerLayer;
      const diffFloor = Math.abs(lootLayer - playerLayer) > 1;
      const wallPenalty = (!diffFloor && d > 4.5)
        ? pmGetWallPenalty(localPos, pos, playerLayer, null, sense.melee)
        : 0;
      const risk = (!diffFloor && !(evalRes.cat === 'CAT_01' && !sense.hasUsableGun) && !evalRes.isMandatoryGearUpgrade)
        ? pmComputeExposureRisk(pos, localPos, threatPos, playerLayer, enemyHasDirectLOS, sense.hasUsableGun)
        : 0;

      const scored = pmScoreCandidate(evalRes.rawDeltaV, evalRes.weight, d, wallPenalty, diffFloor, evalRes.d0, key, stickyKey, risk);
      if (!scored || scored.priority <= 0) continue;

      rankedGoals.push({
        key,
        cat: evalRes.cat,
        kind: 'loot',
        subKind: evalRes.subKind,
        pos,
        layer: lootLayer,
        isSameFloor: !diffFloor,
        dist: d,
        rawDeltaV: evalRes.rawDeltaV,
        weightedV: scored.weightedV,
        priority: scored.priority,
        lootRef: loot,
        equipSlotBeforeLoot: evalRes.equipSlotBeforeLoot,
        isMandatoryGearUpgrade: !!evalRes.isMandatoryGearUpgrade,
        isAnchorEligible: true,
        isStopEligible: !diffFloor,
        label: evalRes.label,
        modeLabel: 'LOOTING'
      });
    }
  }

  // 6. CAT 10 — Containers, Lv4 Armor Tables & Airdrops
  const colaCap = sense.packCaps.cola || 2;
  const boostUnitsStock = (sense.items.cola || 0) * 25 + (sense.items.tablets || 0) * 50;
  const healUnitsStock = (sense.items.gauze || 0) * 15 + (sense.items.medikit || 0) * 100;
  const colaS = usGetCapacityScore(sense.items.cola || 0, colaCap);
  const gauzeCap = sense.packCaps.gauze || 5;
  const healS = Math.max(
    usGetCapacityScore(sense.items.gauze || 0, gauzeCap),
    usGetCapacityScore(sense.items.medikit || 0, sense.packCaps.medikit || 1)
  );
  const vestLv = clamp(sense.vestLevel, 0, 4);
  const helmLv = clamp(sense.helmetLevel, 0, 4);
  const packLv = clamp(sense.backpackLevel, 0, 4);
  const avgGunS = (sense.guns[0] ? usGetGunScore(sense.guns[0].def || sense.guns[0].id, sense.guns[0].isDual) : 0) * 0.5
    + (sense.guns[1] ? usGetGunScore(sense.guns[1].def || sense.guns[1].id, sense.guns[1].isDual) : 0) * 0.5;
  const avgGearS = (avgGunS + (US_VEST_SCORES[vestLv] + US_HELMET_SCORES[helmLv] + US_BACKPACK_SCORES[packLv]) * 0.25) / 4.0;

  if (Array.isArray(obstacles)) {
    for (const obs of obstacles) {
      if (!obs || obs.dead || obs.destroyed) continue;
      const def = obs.definition;
      if (!def || def.isStair || def.isWindow || def.isTree || obs.isDoor || def.explosion) continue;

      const cMeta = usClassifyContainer(obs);
      if (cMeta.baseScore <= 0) continue;
      const allowNoColl = cMeta.kind === 'lv4_table' || cMeta.kind === 'rare' || cMeta.isAirdrop || !!def.isActivatable;
      if (def.noCollisions && !allowNoColl) continue;
      if (!cMeta.isAirdrop && cMeta.kind !== 'lv4_table' && !config.allAutoBreakContainers) continue;

      const id = String(def.idString || obs.idString || '').toLowerCase();
      const isUnlockable = !!(def.airdrop || def.isActivatable) && !obs.activated;
      const isUnlockingAirdrop = !!(cMeta.isAirdrop && def.isActivatable && obs.activated);
      if (def.isActivatable && obs.activated && !isUnlockingAirdrop) continue;
      if (def.indestructible && !isUnlockable && !isUnlockingAirdrop) continue;
      if (!isUnlockable && !isUnlockingAirdrop && !canMeleeBreakObstacle(obs, sense.melee)) continue;

      // Skip Lv4 gear table if bot already wears Lv4 in that slot
      if (cMeta.kind === 'lv4_table') {
        if ((id.includes('helmet') || id.includes('ntk') || id.includes('halycon')) && helmLv >= 4) continue;
        if ((id.includes('vest') || id.includes('erv')) && vestLv >= 4) continue;
        if ((id.includes('pack') || id.includes('amp') || id.includes('mule')) && packLv >= 4) continue;
      }

      const pos = wmGetObjectPos(obs);
      if (!pos) continue;
      const key = wmGetObjectKey(obs);
      if (wmIsUnreachable(key, now)) continue;
      if (!wmIsPointSafeFromGas(pos, sense.gas, 5)) continue;

      const d = Math.hypot(pos.x - localPos.x, pos.y - localPos.y);
      const maxScanDist = cMeta.isAirdrop
        ? 160
        : (cMeta.kind === 'lv4_table'
          ? 115
          : ((cMeta.kind === 'rare' || cMeta.kind === 'fridge' || cMeta.kind === 'toilet') ? 105 : 65));
      if (d > maxScanDist) continue;

      let needMult = 1.0;
      if (cMeta.kind === 'fridge') {
        const adrenLowFactor = sense.adrenaline < 50 ? (1.0 + ((50 - sense.adrenaline) / 50) * 0.65) : 1.0;
        const stockMult = boostUnitsStock === 0
          ? 2.15
          : (boostUnitsStock <= 50 ? 1.55 : (0.55 + 0.65 * (1 - colaS / 100)));
        needMult = stockMult * adrenLowFactor;
      } else if (cMeta.kind === 'toilet') {
        const needMedUrg = (sense.hpPercent < 80 ? (1.0 + ((80 - sense.hpPercent) / 80) * 0.55) : 1.0)
          * (sense.adrenaline < 40 ? 1.25 : 1.0);
        const medStockMult = (healUnitsStock === 0 || boostUnitsStock === 0)
          ? 1.85
          : ((healUnitsStock <= 60 || boostUnitsStock <= 50) ? 1.35 : (0.45 + 0.65 * (1 - Math.min(healS, colaS) / 100)));
        needMult = medStockMult * needMedUrg;
      } else if (cMeta.kind === 'standard') {
        needMult = clamp(1.0 - avgGearS / 100, 0.10, 1.0);
      }

      const rawDeltaV = cMeta.baseScore * needMult;
      const obsLayer = typeof obs.layer === 'number' ? obs.layer : playerLayer;
      const diffFloor = Math.abs(obsLayer - playerLayer) > 1;
      const surf = getClosestPointOnObstacle(obs, localPos);
      const surfDist = surf ? surf.dist : d;
      const skipExpensiveRays = cMeta.kind === 'standard' && d > 26 && rankedGoals.length >= 3;
      const wallPenalty = (!skipExpensiveRays && !diffFloor && surfDist > 5.0 && !cMeta.isAirdrop)
        ? pmGetWallPenalty(localPos, pos, playerLayer, obs, sense.melee)
        : 0;
      const risk = (!skipExpensiveRays && !diffFloor)
        ? pmComputeExposureRisk(pos, localPos, threatPos, playerLayer, enemyHasDirectLOS, sense.hasUsableGun)
        : 0;

      const scored = pmScoreCandidate(rawDeltaV, US_CATEGORY_WEIGHTS.CAT_10, d, wallPenalty, diffFloor, cMeta.d0, key, stickyKey, risk);
      if (!scored || scored.priority <= 1.0) continue;

      rankedGoals.push({
        key,
        cat: 'CAT_10',
        kind: 'container',
        subKind: cMeta.kind,
        pos,
        layer: obsLayer,
        isSameFloor: !diffFloor,
        dist: d,
        rawDeltaV,
        weightedV: scored.weightedV,
        priority: scored.priority,
        obsRef: obs,
        isAirdrop: !!cMeta.isAirdrop,
        isUnlockingAirdrop,
        requiresInteract: isUnlockable,
        isAnchorEligible: !!cMeta.isAirdrop || cMeta.kind === 'lv4_table' || cMeta.kind === 'rare' || cMeta.kind === 'fridge' || cMeta.kind === 'toilet' || rankedGoals.length === 0,
        isStopEligible: !diffFloor,
        label: isUnlockingAirdrop ? 'AIRDROP: UNLOCKING' : (cMeta.isAirdrop ? 'AIRDROP' : (cMeta.kind === 'lv4_table' ? `LV4 TABLE: ${(def.name || id).toUpperCase()}` : `LOOT: ${id.toUpperCase()}`)),
        modeLabel: cMeta.isAirdrop ? 'AIRDROP' : 'FARMING'
      });
    }
  }

  // 7. CAT 15 — High-Value Major Landmarks ONLY (ordinary house exploration removed so bot breaks crates & loots!)
  const exploreGoal = wmFindExplorationTarget(ctx.pool, sense, localPos, playerLayer, now, rankedGoals.length > 0);
  if (exploreGoal && exploreGoal.pos) {
    const dExp = Math.hypot(exploreGoal.pos.x - localPos.x, exploreGoal.pos.y - localPos.y);
    const expLayer = exploreGoal.layer ?? playerLayer;
    const diffFloor = Math.abs(expLayer - playerLayer) > 1;
    // Major landmarks get a modest score (~5.6 max); generic safe-zone patrol stays ultra-low (~1.5) as pure idle fallback
    const rawExp = exploreGoal.isMajorLandmark ? 14 : 3.5;
    const scored = pmScoreCandidate(rawExp, 0.40, Math.min(40, dExp * 0.25), 0, diffFloor, US_CATEGORY_D0.CAT_15, exploreGoal.key, stickyKey, 0);
    if (scored) {
      rankedGoals.push({
        key: exploreGoal.key,
        cat: 'CAT_15',
        kind: 'explore',
        pos: exploreGoal.pos,
        layer: expLayer,
        isSameFloor: !diffFloor,
        dist: dExp,
        rawDeltaV: rawExp,
        weightedV: scored.weightedV,
        priority: scored.priority,
        isBuilding: !!exploreGoal.isBuilding,
        isMajorLandmark: !!exploreGoal.isMajorLandmark,
        isAnchorEligible: true,
        isStopEligible: false,
        label: exploreGoal.label,
        modeLabel: 'EXPLORE'
      });
    }
  }

  // Survival emergencies (Grenade Dodge / Red Gas / Out-of-Ammo / Urgent Low-HP Retreat) ALWAYS outrank everything;
  // below survival emergencies, strictly sort by utility priority (so Vest/Helmet/Backpack upgrades [100..400] always dominate!)
  rankedGoals.sort((a, b) => {
    const emDiff = (b.isSurvivalEmergency ? 1 : 0) - (a.isSurvivalEmergency ? 1 : 0);
    if (emDiff !== 0) return emDiff;
    return b.priority - a.priority;
  });

  const topGoal = rankedGoals[0] || null;
  return {
    rankedGoals,
    topGoal,
    enemyHasDirectLOS
  };
}
