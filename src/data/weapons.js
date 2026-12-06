/**
 * Weapon Classification & Ballistics Database
 */
import { state } from '../core/state.js';

export const GUN_BALLISTICS = {
  // Shotguns (short range)
  badlander: { speed: 160, range: 48.0, length: 6.0 },
  flues: { speed: 160, range: 48.0, length: 7.95 },
  hp18: { speed: 120, range: 40.0, length: 7.4 },
  model_37: { speed: 160, range: 48.0, length: 8.15 },
  usas12: { speed: 220, range: 50.0, length: 7.35 },
  vepr12: { speed: 160, range: 48.0, length: 7.3 },
  m590m: { speed: 220, range: 50.0, length: 8.0 },
  dp12: { speed: 165, range: 50.0, length: 7.7 },
  m3k: { speed: 200, range: 80.0, length: 8.5 },
  stevens_555: { speed: 200, range: 80.0, length: 7.95 },
  mp153: { speed: 250, range: 120.0, length: 8.45 },
  revitalizer: { speed: 160, range: 48.0, length: 6.88 },

  // Pistols & SMGs
  shak12: { speed: 260, range: 60.0, length: 7.2 },
  cz75a: { speed: 180, range: 70.0, length: 5.3 },
  g17_scoped: { speed: 100, range: 70.0, length: 6.7 },
  vaccinator: { speed: 180, range: 70.0, length: 5.9 },
  vector: { speed: 270, range: 80.0, length: 6.1 },
  micro_uzi: { speed: 160, range: 85.0, length: 5.07 },
  mp5k: { speed: 250, range: 100.0, length: 5.6 },
  g19: { speed: 220, range: 120.0, length: 4.8 },
  rsh12: { speed: 300, range: 120.0, length: 6.6 },
  firework_launcher: { speed: 150, range: 120.0, length: 5.65, offset: 2.7, bulletOffset: 2.7 },
  deagle: { speed: 220, range: 130.0, length: 5.4 },
  mpx: { speed: 250, range: 130.0, length: 6.65 },
  m202: { speed: 150, range: 135.0, length: 7.35, offset: 3.0, bulletOffset: 3.0, bulletOffsets: [2.2, 3.95, 2.2, 3.95] },
  saf200: { speed: 280, range: 140.0, length: 6.25 },
  pp19: { speed: 250, range: 170.0, length: 7.3 },
  yesaul: { speed: 375, range: 170.0, length: 6.0 },

  // Assault & Battle Rifles
  ak47: { speed: 260, range: 160.0, length: 7.75 },
  m1895: { speed: 260, range: 160.0, length: 5.35 },
  psm: { speed: 260, range: 160.0, length: 4.8 },
  ots23: { speed: 260, range: 160.0, length: 5.1 },
  aug: { speed: 280, range: 160.0, length: 6.8 },
  arx160: { speed: 260, range: 160.0, length: 7.3 },
  acr: { speed: 280, range: 160.0, length: 7.5 },
  aks74u: { speed: 260, range: 160.0, length: 7.3 },
  an94: { speed: 320, range: 160.0, length: 7.8 },
  as_val: { speed: 250, range: 160.0, length: 7.2 },
  negev: { speed: 280, range: 160.0, length: 7.15 },
  mg36: { speed: 280, range: 160.0, length: 7.8 },
  vss: { speed: 250, range: 160.0, length: 7.2 },
  mcx_spear: { speed: 300, range: 180.0, length: 7.9 },
  svu: { speed: 300, range: 180.0, length: 8.4 },
  m16a2: { speed: 300, range: 180.0, length: 8.68 },
  fn_fal: { speed: 300, range: 180.0, length: 9.47 },
  stoner_63: { speed: 280, range: 180.0, length: 8.0 },
  mg5: { speed: 260, range: 180.0, length: 8.6 },
  rpk74: { speed: 280, range: 180.0, length: 8.3 },
  rpk16: { speed: 350, range: 180.0, length: 8.3 },
  sks: { speed: 270, range: 180.0, length: 7.9 },
  vks: { speed: 270, range: 180.0, length: 8.95 },
  seedshot: { speed: 220, range: 180.0, length: 7.9 },
  aged_seedshot: { speed: 245, range: 180.0, length: 7.9 },
  blr: { speed: 320, range: 200.0, length: 7.55 },
  mk14: { speed: 350, range: 200.0, length: 9.3 },

  // DMRs & Snipers
  sr25: { speed: 300, range: 230.0, length: 7.85 },
  mini14: { speed: 300, range: 230.0, length: 7.6 },
  m1_garand: { speed: 350, range: 230.0, length: 8.65 },
  pk61: { speed: 320, range: 250.0, length: 9.45 },
  mosin_nagant: { speed: 330, range: 250.0, length: 8.5 },
  cz600: { speed: 300, range: 250.0, length: 8.25 },
  model_89: { speed: 310, range: 250.0, length: 7.3 },
  mk18: { speed: 400, range: 250.0, length: 8.0 },
  rgs: { speed: 330, range: 270.0, length: 8.75 },
  icicle_bow: { speed: 390, range: 275.0, length: 7.0 },
  ssg82: { speed: 450, range: 275.0, length: 8.6 },
  tango_51: { speed: 400, range: 280.0, length: 8.85 },
  l115a1: { speed: 500, range: 300.0, length: 9.0 },
  ulr338: { speed: 450, range: 450.0, length: 9.5 },
  death_ray: { speed: 4000, range: 800.0, length: 8.4 }
};

export function isThrowableItem(item) {
  if (!item) return false;
  const def = item.definition || item;
  if (def.defType === 9 || def.defType === 'gun' || def.ammoType || def.ballistics) return false;
  if (def.defType === 19 || def.defType === 'throwable' || def.category === 19 || def.cookable === true) return true;
  const id = (def.idString || item.idString || def.name || item.name || '').toLowerCase();
  if (
    id.includes('grenade') ||
    id.includes('frag') ||
    id.includes('smoke') ||
    id === 'c4' ||
    id.includes('bomb') ||
    id === 'sm56' ||
    id === 's.e.e.d.' ||
    id === 'flare' ||
    id.includes('confetti') ||
    id.startsWith('proj_seed')
  ) {
    return true;
  }
  return !!(def.physics && typeof def.physics.maxThrowDistance === 'number');
}

export function isMeleeWeapon(player) {
  if (!player) return false;
  const item = player.activeItem || (window.InputManager && window.InputManager.item);
  if (!item) return true;
  if (item.defType === 9 || item.defType === 'gun') return false;
  if (item.ammoType || item.ballistics || (typeof item.capacity === 'number' && item.capacity > 0)) return false;
  if (typeof item.fireDelay === 'number' || typeof item.reloadTime === 'number') return false;
  if (item.defType === 19 || item.defType === 'throwable' || isThrowableItem(item)) return false;
  if (item.defType === 10 || item.defType === 'healing') return false;
  if (item.defType === 13 || item.defType === 'melee') return true;
  const id = (item.idString || item.name || '').toLowerCase();
  if (id === 'fists' || id.includes('fist')) return true;
  if (item.swingSound !== undefined || item.obstacleMultiplier !== undefined) return true;
  return false;
}

export function getActiveWeaponData(player) {
  const activeItem = player?.activeItem || player?.activeItemDefinition || (window.InputManager && window.InputManager.item);
  if (!player || !activeItem) {
    return {
      name: 'Fists',
      speed: 260,
      length: 2.5,
      offset: 0,
      range: 20,
      isMelee: true
    };
  }

  const weapon = activeItem;
  if (isThrowableItem(weapon)) {
    return {
      name: weapon.name || weapon.idString || 'Throwable',
      speed: 0,
      length: 2.0,
      offset: 0,
      range: 35,
      isMelee: false,
      isThrowable: true
    };
  }

  const isMelee = isMeleeWeapon(player);
  const def = weapon?.definition || weapon;
  const name = def.name || weapon.name || def.idString || weapon.idString || (isMelee ? 'Fists' : 'Weapon');
  const idStr = (def.idString || weapon.idString || def.name || weapon.name || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const dbData = GUN_BALLISTICS[idStr] || null;

  let speed = 260;
  if (def.ballistics && typeof def.ballistics.speed === 'number') {
    speed = Math.max(50, Math.round(def.ballistics.speed * 1000));
  } else if (weapon.ballistics && typeof weapon.ballistics.speed === 'number') {
    speed = Math.max(50, Math.round(weapon.ballistics.speed * 1000));
  } else if (dbData && dbData.speed) {
    speed = dbData.speed;
  }

  let range = isMelee ? 20 : 120;
  if (def.ballistics && typeof def.ballistics.range === 'number') {
    range = def.ballistics.range;
  } else if (weapon.ballistics && typeof weapon.ballistics.range === 'number') {
    range = weapon.ballistics.range;
  } else if (typeof def.range === 'number') {
    range = def.range;
  } else if (typeof weapon.range === 'number') {
    range = weapon.range;
  } else if (dbData && dbData.range) {
    range = dbData.range;
  }

  const weaponId = (def.idString || weapon.idString || def.name || weapon.name || '').toLowerCase();
  if (state.lastActiveWeaponId !== weaponId) {
    state.lastActiveWeaponId = weaponId;
    state.dualAltFire = false;
  }

  const length = typeof def.length === 'number' ? def.length : (typeof weapon.length === 'number' ? weapon.length : (dbData ? dbData.length : (isMelee ? 2.5 : 5.0)));
  let offset = 0;
  const isDual = !!(def?.isDual || weapon?.isDual);
  const leftRightOffset = typeof def?.leftRightOffset === 'number'
    ? def.leftRightOffset
    : (typeof weapon?.leftRightOffset === 'number' ? weapon.leftRightOffset : 0);

  if (isDual && leftRightOffset !== 0) {
    // Suroi dual guns alternate between +leftRightOffset and -leftRightOffset per shot
    offset = (state.dualAltFire ? -1 : 1) * leftRightOffset;
  } else {
    const bulletOffsets = def?.bulletOffsets || weapon?.bulletOffsets || dbData?.bulletOffsets || null;
    const baseBulletOffset = typeof def?.bulletOffset === 'number'
      ? def.bulletOffset
      : (typeof weapon?.bulletOffset === 'number'
        ? weapon.bulletOffset
        : (typeof dbData?.offset === 'number' ? dbData.offset : 0));

    if (Array.isArray(bulletOffsets) && bulletOffsets.length > 0) {
      let clipAmmo = null;
      try {
        const game = typeof window !== 'undefined' ? (window.Game || window.__SUROI_GAME__) : null;
        const inv = game?.uiManager?.inventory;
        if (inv && typeof inv.activeWeaponIndex === 'number' && Array.isArray(inv.weapons)) {
          const wep = inv.weapons[inv.activeWeaponIndex];
          if (wep && typeof wep.count === 'number') clipAmmo = wep.count;
        }
      } catch (_) {}

      if (clipAmmo === null && typeof document !== 'undefined') {
        const clipCountElem = document.getElementById('weapon-clip-ammo-count');
        if (clipCountElem) {
          const parsed = parseInt((clipCountElem.textContent || '').trim(), 10);
          if (!isNaN(parsed) && parsed >= 0) clipAmmo = parsed;
        }
      }

      if (clipAmmo === null && player) {
        if (typeof player.ammo === 'number') clipAmmo = player.ammo;
        else if (player.activeItem && typeof player.activeItem.ammo === 'number') clipAmmo = player.activeItem.ammo;
      }

      // Suroi official server logic (server/src/inventory/gunItem.ts:156):
      // offset = ((definition.bulletOffsets ? definition.bulletOffsets[this.ammo - 1] : definition.bulletOffset) ?? 0)
      if (typeof clipAmmo === 'number' && clipAmmo > 0) {
        const idx = Math.min(bulletOffsets.length - 1, Math.max(0, clipAmmo - 1));
        offset = bulletOffsets[idx];
      } else {
        // Fallback when clip ammo is 0, reloading, or undetermined
        offset = baseBulletOffset || bulletOffsets[0] || 0;
      }
    } else {
      offset = baseBulletOffset;
    }
  }

  state.activeWeaponName = name;
  state.activeWeaponSpeed = speed;

  return { name, speed, length, offset, range, isMelee };
}

export const GUN_DAMAGES = {
  g19: { damage: 13.0, bulletCount: 1 },
  cz75a: { damage: 9.0, bulletCount: 1 },
  m1895: { damage: 24.5, bulletCount: 1 },
  deagle: { damage: 37.0, bulletCount: 1 },
  rsh12: { damage: 60.0, bulletCount: 1 },
  mp5k: { damage: 12.75, bulletCount: 1 },
  psm: { damage: 17.0, bulletCount: 1 },
  ots23: { damage: 12.5, bulletCount: 1 },
  yesaul: { damage: 35.0, bulletCount: 1 },
  saf200: { damage: 16.0, bulletCount: 1 },
  micro_uzi: { damage: 7.75, bulletCount: 1 },
  mpx: { damage: 11.0, bulletCount: 1 },
  vector: { damage: 9.0, bulletCount: 1 },
  pp19: { damage: 12.5, bulletCount: 1 },
  ak47: { damage: 14.0, bulletCount: 1 },
  mcx_spear: { damage: 16.0, bulletCount: 1 },
  svu: { damage: 19.0, bulletCount: 1 },
  m16a2: { damage: 19.0, bulletCount: 1 },
  aug: { damage: 10.5, bulletCount: 1 },
  arx160: { damage: 12.25, bulletCount: 1 },
  acr: { damage: 14.5, bulletCount: 1 },
  shak12: { damage: 17.5, bulletCount: 2 },
  aks74u: { damage: 10.45, bulletCount: 1 },
  an94: { damage: 24.0, bulletCount: 1 },
  as_val: { damage: 18.0, bulletCount: 1 },
  fn_fal: { damage: 16.5, bulletCount: 1 },
  stoner_63: { damage: 14.25, bulletCount: 1 },
  mg5: { damage: 16.5, bulletCount: 1 },
  negev: { damage: 13.25, bulletCount: 1 },
  mg36: { damage: 11.0, bulletCount: 1 },
  pk61: { damage: 17.0, bulletCount: 1 },
  rpk74: { damage: 14.0, bulletCount: 1 },
  rpk16: { damage: 13.0, bulletCount: 1 },
  m3k: { damage: 9.0, bulletCount: 9 },
  model_37: { damage: 10.0, bulletCount: 10 },
  hp18: { damage: 4.0, bulletCount: 18 },
  badlander: { damage: 10.0, bulletCount: 10 },
  usas12: { damage: 5.0, bulletCount: 1 },
  vepr12: { damage: 10.0, bulletCount: 10 },
  stevens_555: { damage: 9.0, bulletCount: 9 },
  m590m: { damage: 5.0, bulletCount: 1 },
  mp153: { damage: 78.0, bulletCount: 1 },
  dp12: { damage: 10.0, bulletCount: 7 },
  mosin_nagant: { damage: 70.0, bulletCount: 1 },
  tango_51: { damage: 79.0, bulletCount: 1 },
  cz600: { damage: 55.0, bulletCount: 1 },
  l115a1: { damage: 150.0, bulletCount: 1 },
  rgs: { damage: 65.0, bulletCount: 1 },
  vks: { damage: 95.0, bulletCount: 1 },
  ulr338: { damage: 185.0, bulletCount: 1 },
  ssg82: { damage: 65.0, bulletCount: 1 },
  vss: { damage: 30.0, bulletCount: 1 },
  sr25: { damage: 33.0, bulletCount: 1 },
  mini14: { damage: 25.5, bulletCount: 1 },
  m1_garand: { damage: 48.0, bulletCount: 1 },
  model_89: { damage: 55.0, bulletCount: 1 },
  sks: { damage: 23.0, bulletCount: 1 },
  blr: { damage: 45.0, bulletCount: 1 },
  mk18: { damage: 90.0, bulletCount: 1 },
  mk14: { damage: 25.0, bulletCount: 1 },
  m202: { damage: 20.0, bulletCount: 1 },
  seedshot: { damage: 2.0, bulletCount: 1 },
  vaccinator: { damage: 11.0, bulletCount: 1 },
  firework_launcher: { damage: 20.0, bulletCount: 1 },
  aged_seedshot: { damage: 8.0, bulletCount: 1 },
  icicle_bow: { damage: 75.0, bulletCount: 1 },
  g17_scoped: { damage: 2.0, bulletCount: 1 },
  death_ray: { damage: 800.0, bulletCount: 1 },
  revitalizer: { damage: 10.0, bulletCount: 10 }
};

export const MELEE_DAMAGES = {
  fists: 20.0,
  baseball_bat: 34.0,
  fire_hatchet: 50.0,
  kbar: 25.0,
  maul: 54.0,
  steelfang: 40.0,
  gas_can: 22.0,
  heap_sword: 75.0,
  ice_pick: 40.0,
  seax: 45.0,
  falchion: 41.0,
  pan: 42.0,
  kukri: 40.0,
  pipe_wrench: 36.0,
  scythe: 45.0
};

export const THROWABLE_DEFINITIONS = {
  frag_grenade: {
    name: 'Frag Grenade',
    shortLabel: 'FRAG',
    fuseTime: 4000,
    cookable: true,
    isC4: false,
    isBulletSpawned: false,
    damage: 120,
    min: 10,
    max: 25
  },
  confetti_grenade: {
    name: 'Confetti Grenade',
    shortLabel: 'CONFETTI',
    fuseTime: 4000,
    cookable: true,
    isC4: false,
    isBulletSpawned: false,
    damage: 97,
    min: 9,
    max: 19
  },
  sm56: {
    name: 'S.E.E.D.',
    shortLabel: 'S.E.E.D.',
    fuseTime: 3000,
    cookable: true,
    isC4: false,
    isBulletSpawned: false,
    damage: 100,
    min: 10,
    max: 25
  },
  smoke_grenade: {
    name: 'Smoke Grenade',
    shortLabel: 'SMOKE',
    fuseTime: 2000,
    cookable: false,
    isC4: false,
    isBulletSpawned: false,
    damage: 0,
    min: 0,
    max: 0
  },
  c4: {
    name: 'C4',
    shortLabel: 'C4',
    fuseTime: 750,
    cookable: false,
    isC4: true,
    isBulletSpawned: false,
    damage: 130,
    min: 10,
    max: 25
  },
  flare: {
    name: 'Flare',
    shortLabel: 'FLARE',
    fuseTime: 30000,
    cookable: false,
    isC4: false,
    isBulletSpawned: false,
    damage: 0,
    min: 0,
    max: 0
  },
  proj_seed: {
    name: 'Seed',
    shortLabel: 'SEED',
    fuseTime: 1500,
    cookable: true,
    isC4: false,
    isBulletSpawned: true,
    damage: 10,
    min: 8,
    max: 16
  },
  proj_seed_infected: {
    name: 'Seed',
    shortLabel: 'INFECTED SEED',
    fuseTime: 1500,
    cookable: true,
    isC4: false,
    isBulletSpawned: true,
    damage: 10,
    min: 8,
    max: 16
  },
  proj_seed_infected_m202: {
    name: 'Seed',
    shortLabel: 'M202 SEED',
    fuseTime: 1500,
    cookable: true,
    isC4: false,
    isBulletSpawned: true,
    damage: 10,
    min: 8,
    max: 16
  }
};

export const EXPLOSION_DAMAGES = {
  frag_grenade: { damage: 120, min: 10, max: 25 },
  frag_grenade_explosion: { damage: 120, min: 10, max: 25 },
  c4: { damage: 130, min: 10, max: 25 },
  c4_explosion: { damage: 130, min: 10, max: 25 },
  sm56: { damage: 100, min: 10, max: 25 },
  sm56_explosion: { damage: 100, min: 10, max: 25 },
  confetti_grenade: { damage: 97, min: 9, max: 19 },
  confetti_grenade_explosion: { damage: 97, min: 9, max: 19 },
  smoke_grenade_explosion: { damage: 0, min: 0, max: 0 },
  seed_explosion: { damage: 10, min: 8, max: 16 },
  infected_seed_explosion: { damage: 10, min: 8, max: 16 },
  infected_seed_explosion_m202: { damage: 10, min: 8, max: 16 },
  pumpkin_explosion: { damage: 100, min: 8, max: 25 },
  coal_explosion: { damage: 97, min: 9, max: 19 },
  m202_explosion: { damage: 65, min: 9, max: 19 },
  firework_launcher_explosion: { damage: 97, min: 9, max: 19 },
  barrel_explosion: { damage: 130, min: 8, max: 25 },
  stove_explosion: { damage: 130, min: 8, max: 25 },
  fireplace_explosion: { damage: 180, min: 10, max: 30 },
  super_barrel_explosion: { damage: 160, min: 8, max: 25 },
  small_refinery_barrel_explosion: { damage: 200, min: 16, max: 40 },
  propane_tank_explosion: { damage: 80, min: 5, max: 15 },
  usas_explosion: { damage: 30, min: 6, max: 16 },
  m590m_explosion: { damage: 40, min: 6, max: 16 }
};

export const HELMET_REDUCTIONS = {
  0: 0.00,
  1: 0.10,
  2: 0.15,
  3: 0.20,
  4: 0.25
};

export const VEST_REDUCTIONS = {
  0: 0.00,
  1: 0.20,
  2: 0.35,
  3: 0.45,
  4: 0.35,
  5: 0.20,  // Werewolf fur
  99: 0.72  // Developer vest
};

export function getGunDamageData(gunId) {
  if (!gunId) return { damage: 12.0, bulletCount: 1 };
  const cleanId = String(gunId).toLowerCase().replace(/[^a-z0-9_]/g, '');
  return GUN_DAMAGES[cleanId] || { damage: 12.0, bulletCount: 1 };
}

export function getMeleeDamageData(meleeId) {
  if (!meleeId) return 20.0;
  const cleanId = String(meleeId).toLowerCase().replace(/[^a-z0-9_]/g, '');
  return MELEE_DAMAGES[cleanId] || 20.0;
}

export function getExplosionDamageData(explosionId) {
  if (!explosionId) return { damage: 100, min: 8, max: 25 };
  const cleanId = String(explosionId).toLowerCase().replace(/[^a-z0-9_]/g, '');
  return EXPLOSION_DAMAGES[cleanId] || { damage: 100, min: 8, max: 25 };
}

export function getThrowableMeta(defOrId) {
  const def = (defOrId && typeof defOrId === 'object') ? (defOrId.definition || defOrId) : null;
  const rawId = def
    ? (def.idString || def.name || '')
    : (typeof defOrId === 'string' ? defOrId : '');
  const cleanId = String(rawId).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const known = THROWABLE_DEFINITIONS[cleanId] || null;

  const isC4 = !!(def?.c4 || cleanId === 'c4' || known?.isC4);
  const isBulletSpawned = !!(known?.isBulletSpawned || cleanId.startsWith('proj_seed'));
  const baseFuseTime = (def && typeof def.fuseTime === 'number' && def.fuseTime > 0)
    ? def.fuseTime
    : (known?.fuseTime || 4000);
  const cookable = (def && typeof def.cookable === 'boolean')
    ? def.cookable
    : (known ? known.cookable : !isC4);

  let expData = null;
  const expRef = def?.detonation?.explosion;
  if (typeof expRef === 'string' && expRef) {
    expData = EXPLOSION_DAMAGES[expRef.toLowerCase().replace(/[^a-z0-9_]/g, '')] || null;
  } else if (expRef && typeof expRef === 'object') {
    expData = {
      damage: typeof expRef.damage === 'number' ? expRef.damage : 100,
      min: typeof expRef.radius?.min === 'number' ? expRef.radius.min : 8,
      max: typeof expRef.radius?.max === 'number' ? expRef.radius.max : 25
    };
  }
  if (!expData) {
    if (known) {
      expData = { damage: known.damage, min: known.min, max: known.max };
    } else if (def?.detonation && !def.detonation.explosion) {
      expData = { damage: 0, min: 0, max: 0 };
    } else {
      expData = { damage: 120, min: 10, max: 25 };
    }
  }

  let shortLabel = known?.shortLabel || 'FRAG';
  if (!known) {
    if (cleanId.includes('smoke')) shortLabel = 'SMOKE';
    else if (cleanId.includes('sm56') || cleanId.includes('seed') && !cleanId.startsWith('proj_seed')) shortLabel = 'S.E.E.D.';
    else if (cleanId.includes('proj_seed')) shortLabel = 'SEED';
    else if (cleanId.includes('confetti')) shortLabel = 'CONFETTI';
    else if (cleanId.includes('flare')) shortLabel = 'FLARE';
    else if (isC4) shortLabel = 'C4';
    else if (def?.name) shortLabel = String(def.name).toUpperCase();
  }

  return {
    idString: def?.idString || cleanId || 'frag_grenade',
    name: def?.name || known?.name || (isC4 ? 'C4' : 'Frag Grenade'),
    shortLabel,
    fuseTime: baseFuseTime,
    cookable,
    isC4,
    isBulletSpawned,
    damage: expData.damage,
    blastRadiusMin: expData.min,
    blastRadiusMax: expData.max
  };
}

/**
 * Calculates net damage dealt to target after armor, bubble shield, and perk reductions
 */
export function calculateNetDamage(baseDamage, attacker, target, hitType = 'bullet', extraMultiplier = 1.0) {
  if (!target || typeof baseDamage !== 'number' || baseDamage <= 0) {
    return { netDamage: 0, shieldDamage: 0, isShieldHit: false, isArmorHit: false };
  }

  // 1. Attacker Perks / Multipliers
  let attackerMod = extraMultiplier;
  if (attacker && typeof attacker.hasPerk === 'function') {
      if (attacker.hasPerk('flechettes') && hitType === 'bullet') attackerMod *= 0.4;
      if (attacker.hasPerk('sabot_rounds') && hitType === 'bullet') attackerMod *= 0.9;
      if (attacker.hasPerk('hollow_points') && hitType === 'bullet') attackerMod *= 1.1;
      if (attacker.hasPerk('berserker')) attackerMod *= 1.2;
      if (attacker.hasPerk('close_quarters_combat')) attackerMod *= 1.2;
      if (attacker.hasPerk('lycanthropy') && hitType === 'melee') attackerMod *= 2.0;
      if (attacker.hasPerk('plumpkin_bomb') && hitType === 'explosion') attackerMod *= 1.2;
  }

  const grossDamage = baseDamage * attackerMod;

  // 2. Bubble Shield (Forcefield) Absorption (100 HP max, ignores armor reductions while active)
  if (target.hasBubble || (typeof target.__currentShield === 'number' && target.__currentShield > 0)) {
    if (typeof target.__currentShield !== 'number' || isNaN(target.__currentShield)) {
      target.__currentShield = 100;
    }
    const currentShield = target.__currentShield;
    if (currentShield >= grossDamage) {
      target.__currentShield = Math.max(0, currentShield - grossDamage);
      if (target.__currentShield <= 0) target.hasBubble = false;
      return {
        netDamage: 0,
        shieldDamage: Math.round(grossDamage * 10) / 10,
        isShieldHit: true,
        isArmorHit: false
      };
    } else {
      // Shield broke; surplus damage pierces through and suffers normal armor reduction
      const absorbed = currentShield;
      const piercingGross = grossDamage - absorbed;
      target.__currentShield = 0;
      target.hasBubble = false;

      const subResult = calculateNetDamage(piercingGross, null, target, hitType, 1.0);
      return {
        netDamage: subResult.netDamage,
        shieldDamage: Math.round(absorbed * 10) / 10,
        isShieldHit: true,
        isArmorHit: subResult.isArmorHit
      };
    }
  }

  // 3. Target Armor Reductions
  const hLevel = typeof target.helmetLevel === 'number' && !isNaN(target.helmetLevel)
    ? target.helmetLevel
    : (target.equipment?.helmet?.level ?? 0);
  const vLevel = typeof target.vestLevel === 'number' && !isNaN(target.vestLevel)
    ? target.vestLevel
    : (target.equipment?.vest?.level ?? 0);

  const helmetRed = target.equipment?.helmet?.damageReduction ?? (HELMET_REDUCTIONS[hLevel] || 0);
  const vestRed = target.equipment?.vest?.damageReduction ?? (VEST_REDUCTIONS[vLevel] || 0);
  const totalArmorRed = Math.min(0.9, helmetRed + vestRed);

  // 4. Target Defensive Perks
  let targetDefMod = 1.0;
  if (target && typeof target.hasPerk === 'function') {
    if (target.hasPerk('last_stand')) targetDefMod *= 0.8;
    if (target.hasPerk('low_profile') && hitType === 'explosion') targetDefMod *= 0.8;
  }

  const net = grossDamage * (1 - totalArmorRed) * targetDefMod;
  return {
    netDamage: Math.round(net * 10) / 10,
    shieldDamage: 0,
    isShieldHit: false,
    isArmorHit: totalArmorRed > 0
  };
}
