/**
 * All Automatic — Phase 1: Unified [0 - 100] Orthogonal Utility Scale
 * Single source of truth for item values, container expected values, and combat/survival states
 * across 15 zero-overlap categories.
 */
import { clamp } from '../math/geometry.js';
import { AI_GUN_DB, aiNormalizeWeaponId } from './sense.js';

export const US_GUN_SCORES = {
  // Tier D — Starter Pistols (18 - 34)
  g17_scoped: 18,
  m1895: 25,
  psm: 28,
  g19: 32,

  // Tier C — Bolt-Action Snipers, Pump Shotguns & Heavy Pistols (44 - 59)
  // (Bot performs much better with sustained-fire SMGs/ARs/LMGs than slow bolt snipers)
  hp18: 44,
  blr: 45,
  cz600: 46,
  stevens_555: 46,
  icicle_bow: 47,
  model_37: 48,
  model_89: 48,
  ots23: 48,
  ssg82: 49,
  mosin_nagant: 50,
  yesaul: 50,
  m3k: 51,
  badlander: 52,
  rgs: 52,
  rsh12: 52,
  deagle: 54,
  tango_51: 54,
  flues: 55,
  vks: 56,
  l115a1: 58,
  ulr338: 59,

  // Tier B — Fast DMRs, Auto/Heavy Shotguns & Machine Pistols (60 - 73)
  sks: 60,
  cz75a: 61,
  mk18: 62,
  m1_garand: 63,
  revitalizer: 64,
  shak12: 64,
  aged_seedshot: 65,
  m590m: 66,
  vaccinator: 66,
  dp12: 67,
  mp153: 68,
  sr25: 69,
  mini14: 70,
  vss: 71,
  vepr12: 72,

  // Tier A — Full-Auto SMGs, ARs, LMGs & Launchers (74 - 87)
  firework_launcher: 74,
  m202: 75,
  mp5k: 75,
  m16a2: 76,
  seedshot: 76,
  svu: 77,
  fn_fal: 78,
  mk14: 78,
  rpk74: 78,
  ak47: 79,
  aks74u: 79,
  arx160: 80,
  aug: 81,
  mg36: 82,
  micro_uzi: 82,
  mpx: 84,
  saf200: 85,

  // Tier S / Mythic — Top Spray SMGs, LMGs & Elite ARs (88 - 100)
  an94: 88,
  mcx_spear: 88,
  usas12: 88,
  as_val: 89,
  pk61: 89,
  rpk16: 90,
  stoner_63: 91,
  acr: 92,
  vector: 93,
  mg5: 94,
  pp19: 95,
  negev: 96,
  death_ray: 100
};

export const US_MELEE_SCORES = {
  fists: 10,
  kbar: 28,
  gas_can: 30,
  baseball_bat: 34,
  sickle: 45,
  vaibhav_sickle: 45,
  hatchet: 54,
  hatchet_bloodstained: 54,
  falchion: 56,
  pipe_wrench: 58,
  kukri: 60,
  hand_saw: 62,
  tenon_saw: 62,
  seax: 65,
  scythe: 67,
  crowbar: 70,
  crowbar_rusted: 70,
  crowbar_halloween: 70,
  fire_hatchet: 75,
  pan: 80,
  ice_pick: 82,
  steelfang: 88,
  maul: 92,
  chainsaw: 95,
  chainsaw_leatherfaced: 95,
  heap_sword: 100
};

export const US_VEST_SCORES = [0, 100, 200, 300, 400];
export const US_HELMET_SCORES = [0, 100, 200, 300, 400];
export const US_BACKPACK_SCORES = [0, 100, 200, 300, 400];

export const US_SCOPE_SCORES = {
  '1x_scope': 0,
  '2x_scope': 38,
  '4x_scope': 70,
  '8x_scope': 90,
  '15x_scope': 100,
  '16x_scope': 100
};

export const US_CATEGORY_WEIGHTS = {
  CAT_01: 1.20,
  CAT_02: 0.45,
  CAT_03: 0.70,
  CAT_04: 1.00,
  CAT_05: 0.95,
  CAT_06: 0.65,
  CAT_07: 1.18,
  CAT_07_GAUZE: 0.98,
  CAT_08: 1.22,
  CAT_09: 0.30,
  CAT_10: 0.75,
  CAT_11: 1.15,
  CAT_12: 1.10,
  CAT_13: 1.25,
  CAT_14: 1.40,
  CAT_15: 0.50,
  CAT_16: 1.00,
  CAT_17: 0.90
};

export const US_CATEGORY_D0 = {
  CAT_01: 45,
  CAT_02: 22,
  CAT_03: 22,
  CAT_04: 75,
  CAT_05: 75,
  CAT_06: 45,
  CAT_07: 55,
  CAT_08: 65,
  CAT_09: 22,
  CAT_10_HIGH: 45,
  CAT_10_LOW: 22,
  CAT_11: 80,
  CAT_12: Infinity,
  CAT_13: Infinity,
  CAT_14: Infinity,
  CAT_15: 22,
  CAT_16: Infinity,
  CAT_17: Infinity
};

const US_FRIDGE_SET = new Set(['fridge', 'vending_machine', 'cooler', 'mini_fridge', 'soda_machine', 'ice_machine']);
const US_ADREN_CONTAINER_RE = /(fridge|cooler|vending|soda_machine|ice_machine)/i;
const US_TOILET_SET = new Set([
  'toilet', 'porta_potty_toilet_closed', 'porta_potty_toilet_open', 'used_toilet',
  'medicine_cabinet', 'medical_crate', 'med_crate', 'first_aid_kit'
]);
const US_HEAL_CONTAINER_RE = /(toilet|medicine_cabinet|med_cabinet|medical_crate|med_crate|first_aid)/i;
const US_LV4_TABLE_SET = new Set([
  'special_table_helmet',
  'special_table_vest',
  'special_table_pack',
  'flint_lockbox',
  'ntk_11_table',
  'erv_3_table',
  'amp_4_table',
  'halycon_table'
]);
const US_LV4_TABLE_RE = /(special_table|armor_table|helmet_table|vest_table|pack_table|power_table|perk_table|ntk|halycon|erv|amp_?4|loot_table|gear_table)/i;
const US_NON_LOOT_ACTIVATABLE_RE = /(bunker|button|lever|generator|recorder|speaker|terminal|control_panel|switch|valve|keypad|puzzle)/i;
const US_RARE_CRATE_SET = new Set([
  'aegis_crate', 'flint_crate', 'nsd_crate', 'lansirama_crate', 'viking_chest',
  'river_chest', 'frozen_crate', 'gun_case', 'gun_locker', 'memorial_crate',
  'tango_crate', 'lux_crate', 'loot_tree', 'loot_barrel', 'reinforced_crate',
  'solid_crate', 'hazel_crate', 'christmas_tree'
]);
const US_STANDARD_CRATE_SET = new Set([
  'regular_crate', 'campsite_crate', 'dumpster', 'box', 'desk', 'small_desk',
  'large_drawer', 'small_drawer', 'filing_cabinet', 'bookshelf', 'small_table',
  'pumpkin', 'large_pumpkin', 'diseased_mini_plumpkin', 'grenade_crate', 'grenade_box',
  'ammo_crate', 'melee_crate', 'trash', 'birthday_cake', 'lighthouse_crate'
]);

export function usGetGunScore(defOrId, isDualOverride = false) {
  if (!defOrId) return 0;
  const raw = typeof defOrId === 'string' ? defOrId : (defOrId.idString || defOrId.name || '');
  const norm = aiNormalizeWeaponId(raw, '');
  if (!norm) return 0;

  const isDual = !!(isDualOverride || (typeof defOrId === 'object' && defOrId.isDual) || norm.startsWith('dual_'));
  const baseId = norm.replace(/^dual_/, '');
  let baseScore = US_GUN_SCORES[baseId];

  if (typeof baseScore !== 'number') {
    const db = AI_GUN_DB[baseId];
    const tier = typeof db?.tier === 'number'
      ? db.tier
      : (typeof defOrId === 'object' && typeof defOrId.tier === 'number' ? Math.max(0, 4 - defOrId.tier) : 1);
    const tierFallbacks = [25, 45, 60, 75, 88];
    baseScore = tierFallbacks[clamp(tier, 0, 4)];
  }

  return clamp(baseScore + (isDual ? 10 : 0), 0, 100);
}

export function usGetMeleeScore(defOrId) {
  if (!defOrId) return 10;
  const raw = typeof defOrId === 'string' ? defOrId : (defOrId.idString || defOrId.name || '');
  const norm = aiNormalizeWeaponId(raw, '');
  if (!norm) return 10;
  if (typeof US_MELEE_SCORES[norm] === 'number') return US_MELEE_SCORES[norm];
  return 34;
}

export function usGetAmmoScore(totalBullets, magCapacity, packCap = Infinity) {
  if (totalBullets <= 0) return 0;
  if (Number.isFinite(packCap) && packCap > 0 && totalBullets >= packCap) return 100;

  const mag = Math.max(1, magCapacity || 20);
  const mags = totalBullets / mag;
  if (mags >= 4.0) return 100;

  const anchors = [
    [0.0, 0],
    [0.5, 30],
    [1.0, 55],
    [2.0, 75],
    [3.0, 90],
    [4.0, 100]
  ];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [m0, s0] = anchors[i];
    const [m1, s1] = anchors[i + 1];
    if (mags >= m0 && mags <= m1) {
      const t = (mags - m0) / (m1 - m0);
      return s0 + t * (s1 - s0);
    }
  }
  return 100;
}

export function usGetCapacityScore(count, maxCap) {
  if (!Number.isFinite(maxCap) || maxCap <= 0) return 100;
  if (count <= 0) return 0;
  return clamp(Math.pow(clamp(count / maxCap, 0, 1), 0.52) * 100, 0, 100);
}

export function usGetThrowableScore(count, maxCap) {
  if (count <= 0) return 0;
  const cap = Math.max(1, Number.isFinite(maxCap) ? maxCap : 3);
  const n = Math.min(cap, count);
  const denom = 1 - Math.pow(0.55, cap);
  if (denom <= 1e-6) return 100;
  return clamp(100 * ((1 - Math.pow(0.55, n)) / denom), 0, 100);
}

export function usGetKillScore(enemy, hasUsableGun) {
  if (!enemy || !hasUsableGun) return 0;
  if (enemy.isDowned) return 30;
  const dmg = typeof enemy.damageDealt === 'number' ? enemy.damageDealt : 0;
  if (dmg >= 80) return 100;
  if (dmg >= 50) return 68;
  if (dmg >= 25) return 55;
  return 40;
}

/**
 * Pure movement retreat score (CAT 12) — NEVER triggers healing items.
 */
export function usGetRetreatScore(hpPercent) {
  if (hpPercent <= 20) return 80;
  if (hpPercent <= 35) return 20;
  if (hpPercent <= 55) return 10;
  return 0;
}

export function usGetGasScore(gas) {
  if (!gas || gas.gasState === 0 || !gas.hasLiveRedGas) return 0;
  if (gas.inGas) return 95;
  if (gas.needGasRotate) return 76;
  return 0;
}

export function usGetHazardScore(hazard) {
  if (!hazard) return 0;
  const r = Math.max(4, hazard.radius || 10);
  return hazard.dist < r * 0.7 ? 100 : 96;
}

export function usClassifyContainer(obs) {
  if (!obs || !obs.definition) return { kind: 'none', baseScore: 0, d0: US_CATEGORY_D0.CAT_10_LOW };
  const def = obs.definition;
  const id = String(def.idString || obs.idString || '').toLowerCase();

  if (id.includes('gold_airdrop')) {
    return { kind: 'airdrop', baseScore: 96, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: true };
  }
  if (def.airdrop || id.includes('airdrop')) {
    return { kind: 'airdrop', baseScore: 88, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: true };
  }
  if (US_LV4_TABLE_SET.has(id) || US_LV4_TABLE_RE.test(id) || US_LV4_TABLE_RE.test(String(def.name || ''))) {
    return { kind: 'lv4_table', baseScore: 92, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: false };
  }
  if (def.isActivatable && !obs.isDoor && !def.isStair && !US_NON_LOOT_ACTIVATABLE_RE.test(id)) {
    return { kind: 'rare', baseScore: 76, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: false };
  }
  if (US_RARE_CRATE_SET.has(id) || id.startsWith('gun_mount')) {
    return { kind: 'rare', baseScore: 66, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: false };
  }
  if (US_FRIDGE_SET.has(id) || US_ADREN_CONTAINER_RE.test(id)) {
    return { kind: 'fridge', baseScore: 62, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: false };
  }
  if (US_TOILET_SET.has(id) || US_HEAL_CONTAINER_RE.test(id)) {
    return { kind: 'toilet', baseScore: 54, d0: US_CATEGORY_D0.CAT_10_HIGH, isAirdrop: false };
  }
  if (US_STANDARD_CRATE_SET.has(id) || def.hasLoot) {
    return { kind: 'standard', baseScore: 10, d0: US_CATEGORY_D0.CAT_10_LOW, isAirdrop: false };
  }
  return { kind: 'none', baseScore: 0, d0: US_CATEGORY_D0.CAT_10_LOW, isAirdrop: false };
}

export function usGetContainerBaseScore(obs) {
  return usClassifyContainer(obs).baseScore;
}
