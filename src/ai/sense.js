/**
 * All Automatic: Self Sensing, Full Gun/Melee Database, Scope/DOM Readers & Throttled Action Dispatchers
 */
import { state } from '../core/state.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { GUN_BALLISTICS, GUN_DAMAGES, isThrowableItem } from '../data/weapons.js';
import { getInputManager } from '../guards.js';

export const AI_PACK_CAPACITIES = [
  {
    gauze: 5, medikit: 1, vaccine_syringe: 1, cola: 2, tablets: 1,
    '12g': 15, '556mm': 90, '762mm': 90, '9mm': 120, '50cal': 40, '338lap': 18, '545mm': 90,
    power_cell: Infinity, flare: 1, firework_rocket: 10, frag_grenade: 3, smoke_grenade: 3, c4: 2
  },
  {
    gauze: 10, medikit: 2, vaccine_syringe: 2, cola: 5, tablets: 2,
    '12g': 30, '556mm': 180, '762mm': 180, '9mm': 240, '50cal': 60, '338lap': 24, '545mm': 180,
    power_cell: Infinity, flare: 2, firework_rocket: 20, frag_grenade: 6, smoke_grenade: 6, c4: 4
  },
  {
    gauze: 15, medikit: 3, vaccine_syringe: 3, cola: 10, tablets: 3,
    '12g': 60, '556mm': 240, '762mm': 240, '9mm': 330, '50cal': 80, '338lap': 30, '545mm': 240,
    power_cell: Infinity, flare: 3, firework_rocket: 30, frag_grenade: 9, smoke_grenade: 9, c4: 6
  },
  {
    gauze: 30, medikit: 4, vaccine_syringe: 4, cola: 15, tablets: 4,
    '12g': 90, '556mm': 300, '762mm': 300, '9mm': 420, '50cal': 100, '338lap': 36, '545mm': 300,
    power_cell: Infinity, flare: 4, firework_rocket: 40, frag_grenade: 12, smoke_grenade: 12, c4: 8
  }
];

export const AI_EPHEMERAL_AMMO = new Set([
  'power_cell', 'seed', 'needle', 'plumpkin_ammo', 'bb', 'icicle'
]);

// Complete Suroi gun database matching common/src/definitions/items/guns.ts
// tier: S=4, A=3, B=2, C=1, D=0
export const AI_GUN_DB = {
  // Pistols
  g19: { ammoType: '9mm', tier: 0, capacity: 15, extendedCapacity: 24, fireDelay: 110, damage: 13, bulletCount: 1, range: 120, speed: 220, hasDual: true },
  cz75a: { ammoType: '9mm', tier: 2, capacity: 16, extendedCapacity: 26, fireDelay: 60, damage: 9, bulletCount: 1, range: 70, speed: 180, hasDual: true },
  m1895: { ammoType: '762mm', tier: 0, capacity: 7, extendedCapacity: 7, fireDelay: 375, damage: 24.5, bulletCount: 1, range: 160, speed: 260, hasDual: true },
  deagle: { ammoType: '50cal', tier: 1, capacity: 7, extendedCapacity: 9, fireDelay: 200, damage: 37, bulletCount: 1, range: 130, speed: 220, hasDual: true },
  rsh12: { ammoType: '50cal', tier: 1, capacity: 5, extendedCapacity: 5, fireDelay: 600, damage: 60, bulletCount: 1, range: 120, speed: 300, hasDual: true },
  mp5k: { ammoType: '9mm', tier: 3, capacity: 20, extendedCapacity: 30, fireDelay: 62, damage: 12.75, bulletCount: 1, range: 100, speed: 250, hasDual: true },
  psm: { ammoType: '545mm', tier: 0, capacity: 8, extendedCapacity: 12, fireDelay: 200, damage: 17, bulletCount: 1, range: 160, speed: 260, hasDual: true },
  ots23: { ammoType: '545mm', tier: 1, capacity: 15, extendedCapacity: 20, fireDelay: 100, damage: 12.5, bulletCount: 1, range: 160, speed: 260, hasDual: true },
  yesaul: { ammoType: '545mm', tier: 1, capacity: 5, extendedCapacity: 5, fireDelay: 350, damage: 35, bulletCount: 1, range: 170, speed: 375, hasDual: true },

  // SMGs (Top Bot Priority!)
  saf200: { ammoType: '9mm', tier: 3, capacity: 30, extendedCapacity: 42, fireDelay: 75, damage: 16, bulletCount: 1, range: 140, speed: 280 },
  micro_uzi: { ammoType: '9mm', tier: 3, capacity: 32, extendedCapacity: 50, fireDelay: 40, damage: 7.75, bulletCount: 1, range: 85, speed: 160 },
  mpx: { ammoType: '9mm', tier: 3, capacity: 32, extendedCapacity: 40, fireDelay: 90, damage: 11, bulletCount: 1, range: 130, speed: 250 },
  vector: { ammoType: '9mm', tier: 4, capacity: 33, extendedCapacity: 50, fireDelay: 40, damage: 9, bulletCount: 1, range: 80, speed: 270 },
  pp19: { ammoType: '9mm', tier: 4, capacity: 64, extendedCapacity: 96, fireDelay: 82, damage: 12.5, bulletCount: 1, range: 170, speed: 250 },

  // Assault Rifles
  ak47: { ammoType: '762mm', tier: 3, capacity: 30, extendedCapacity: 40, fireDelay: 100, damage: 14, bulletCount: 1, range: 160, speed: 260 },
  mcx_spear: { ammoType: '762mm', tier: 4, capacity: 20, extendedCapacity: 30, fireDelay: 87.5, damage: 16, bulletCount: 1, range: 180, speed: 300 },
  svu: { ammoType: '762mm', tier: 3, capacity: 30, extendedCapacity: 40, fireDelay: 120, damage: 19, bulletCount: 1, range: 180, speed: 300 },
  m16a2: { ammoType: '556mm', tier: 3, capacity: 20, extendedCapacity: 30, fireDelay: 75, damage: 19, bulletCount: 1, range: 180, speed: 300 },
  aug: { ammoType: '556mm', tier: 3, capacity: 30, extendedCapacity: 42, fireDelay: 70, damage: 10.5, bulletCount: 1, range: 160, speed: 280 },
  arx160: { ammoType: '762mm', tier: 3, capacity: 30, extendedCapacity: 40, fireDelay: 75, damage: 12.25, bulletCount: 1, range: 160, speed: 260 },
  acr: { ammoType: '556mm', tier: 4, capacity: 30, extendedCapacity: 45, fireDelay: 72.5, damage: 14.5, bulletCount: 1, range: 160, speed: 280 },
  shak12: { ammoType: '50cal', tier: 2, capacity: 10, extendedCapacity: 15, fireDelay: 125, damage: 17.5, bulletCount: 2, range: 60, speed: 260 },
  aks74u: { ammoType: '545mm', tier: 3, capacity: 30, extendedCapacity: 40, fireDelay: 85, damage: 10.45, bulletCount: 1, range: 160, speed: 260 },
  an94: { ammoType: '545mm', tier: 4, capacity: 45, extendedCapacity: 60, fireDelay: 50, damage: 24, bulletCount: 1, range: 160, speed: 320 },
  as_val: { ammoType: '9mm', tier: 4, capacity: 30, extendedCapacity: 45, fireDelay: 120, damage: 18, bulletCount: 1, range: 160, speed: 250 },

  // LMGs
  fn_fal: { ammoType: '762mm', tier: 3, capacity: 50, extendedCapacity: 100, fireDelay: 115, damage: 16.5, bulletCount: 1, range: 180, speed: 300 },
  stoner_63: { ammoType: '556mm', tier: 4, capacity: 75, extendedCapacity: 125, fireDelay: 90, damage: 14.25, bulletCount: 1, range: 180, speed: 280 },
  mg5: { ammoType: '762mm', tier: 4, capacity: 120, extendedCapacity: 160, fireDelay: 95, damage: 16.5, bulletCount: 1, range: 180, speed: 260 },
  negev: { ammoType: '556mm', tier: 4, capacity: 200, extendedCapacity: 250, fireDelay: 70, damage: 13.25, bulletCount: 1, range: 160, speed: 280 },
  mg36: { ammoType: '556mm', tier: 3, capacity: 50, extendedCapacity: 100, fireDelay: 75, damage: 11, bulletCount: 1, range: 160, speed: 280 },
  pk61: { ammoType: '762mm', tier: 4, capacity: 100, extendedCapacity: 150, fireDelay: 110, damage: 17, bulletCount: 1, range: 250, speed: 320 },
  rpk74: { ammoType: '545mm', tier: 3, capacity: 45, extendedCapacity: 60, fireDelay: 100, damage: 14, bulletCount: 1, range: 180, speed: 280 },
  rpk16: { ammoType: '545mm', tier: 4, capacity: 95, extendedCapacity: 145, fireDelay: 90, damage: 13, bulletCount: 1, range: 180, speed: 350 },

  // Shotguns
  m3k: { ammoType: '12g', tier: 1, capacity: 9, extendedCapacity: 12, fireDelay: 700, damage: 9, bulletCount: 9, range: 80, speed: 200 },
  model_37: { ammoType: '12g', tier: 1, capacity: 5, extendedCapacity: 8, fireDelay: 900, damage: 10, bulletCount: 10, range: 48, speed: 160 },
  hp18: { ammoType: '12g', tier: 1, capacity: 5, extendedCapacity: 8, fireDelay: 300, damage: 4, bulletCount: 18, range: 40, speed: 120 },
  badlander: { ammoType: '12g', tier: 1, capacity: 2, extendedCapacity: 2, fireDelay: 250, damage: 10, bulletCount: 10, range: 48, speed: 160 },
  flues: { ammoType: '12g', tier: 1, capacity: 2, extendedCapacity: 2, fireDelay: 200, damage: 10, bulletCount: 10, range: 48, speed: 160 },
  usas12: { ammoType: '12g', tier: 4, capacity: 10, extendedCapacity: 20, fireDelay: 525, damage: 50, bulletCount: 1, range: 50, speed: 220 },
  vepr12: { ammoType: '12g', tier: 2, capacity: 5, extendedCapacity: 8, fireDelay: 400, damage: 10, bulletCount: 10, range: 48, speed: 160 },
  stevens_555: { ammoType: '12g', tier: 1, capacity: 2, extendedCapacity: 2, fireDelay: 300, damage: 9, bulletCount: 9, range: 80, speed: 200 },
  m590m: { ammoType: '12g', tier: 2, capacity: 5, extendedCapacity: 10, fireDelay: 900, damage: 55, bulletCount: 1, range: 50, speed: 220 },
  mp153: { ammoType: '12g', tier: 2, capacity: 8, extendedCapacity: 12, fireDelay: 400, damage: 78, bulletCount: 1, range: 120, speed: 250 },
  dp12: { ammoType: '12g', tier: 2, capacity: 14, extendedCapacity: 14, fireDelay: 250, damage: 10, bulletCount: 7, range: 50, speed: 165 },
  revitalizer: { ammoType: '12g', tier: 2, capacity: 5, extendedCapacity: 8, fireDelay: 900, damage: 10, bulletCount: 10, range: 48, speed: 160, noSwap: true },

  // Snipers (Demoted below SMGs/ARs/LMGs for Bot!)
  mosin_nagant: { ammoType: '762mm', tier: 1, capacity: 5, extendedCapacity: 5, fireDelay: 900, damage: 70, bulletCount: 1, range: 250, speed: 330 },
  tango_51: { ammoType: '762mm', tier: 1, capacity: 5, extendedCapacity: 10, fireDelay: 900, damage: 79, bulletCount: 1, range: 280, speed: 400 },
  cz600: { ammoType: '556mm', tier: 1, capacity: 5, extendedCapacity: 10, fireDelay: 600, damage: 55, bulletCount: 1, range: 250, speed: 300 },
  l115a1: { ammoType: '338lap', tier: 1, capacity: 3, extendedCapacity: 5, fireDelay: 1500, damage: 150, bulletCount: 1, range: 300, speed: 500 },
  rgs: { ammoType: '556mm', tier: 1, capacity: 10, extendedCapacity: 15, fireDelay: 600, damage: 65, bulletCount: 1, range: 270, speed: 330 },
  vks: { ammoType: '50cal', tier: 1, capacity: 5, extendedCapacity: 10, fireDelay: 800, damage: 95, bulletCount: 1, range: 180, speed: 270 },
  ulr338: { ammoType: '338lap', tier: 1, capacity: 1, extendedCapacity: 1, fireDelay: 2000, damage: 185, bulletCount: 1, range: 450, speed: 450, noSwap: true },
  ssg82: { ammoType: '545mm', tier: 1, capacity: 5, extendedCapacity: 10, fireDelay: 650, damage: 65, bulletCount: 1, range: 275, speed: 450 },

  // DMRs
  vss: { ammoType: '9mm', tier: 2, capacity: 20, extendedCapacity: 30, fireDelay: 140, damage: 30, bulletCount: 1, range: 160, speed: 250 },
  sr25: { ammoType: '762mm', tier: 2, capacity: 20, extendedCapacity: 30, fireDelay: 200, damage: 33, bulletCount: 1, range: 230, speed: 300 },
  mini14: { ammoType: '556mm', tier: 2, capacity: 20, extendedCapacity: 30, fireDelay: 155, damage: 25.5, bulletCount: 1, range: 230, speed: 300 },
  m1_garand: { ammoType: '762mm', tier: 2, capacity: 8, extendedCapacity: 8, fireDelay: 250, damage: 48, bulletCount: 1, range: 230, speed: 350 },
  model_89: { ammoType: '50cal', tier: 1, capacity: 7, extendedCapacity: 10, fireDelay: 350, damage: 55, bulletCount: 1, range: 250, speed: 310 },
  sks: { ammoType: '762mm', tier: 2, capacity: 10, extendedCapacity: 20, fireDelay: 180, damage: 23, bulletCount: 1, range: 180, speed: 270 },
  blr: { ammoType: '556mm', tier: 1, capacity: 5, extendedCapacity: 10, fireDelay: 350, damage: 45, bulletCount: 1, range: 200, speed: 320 },
  mk18: { ammoType: '338lap', tier: 2, capacity: 5, extendedCapacity: 10, fireDelay: 450, damage: 90, bulletCount: 1, range: 250, speed: 400 },
  mk14: { ammoType: '762mm', tier: 3, capacity: 10, extendedCapacity: 20, fireDelay: 130, damage: 25, bulletCount: 1, range: 200, speed: 350 },

  // Special / Launchers / Fictional
  m202: { ammoType: 'plumpkin_ammo', tier: 4, capacity: 4, extendedCapacity: 4, fireDelay: 850, damage: 65, bulletCount: 1, range: 135, speed: 150, noSwap: true },
  seedshot: { ammoType: 'seed', tier: 4, capacity: 20, extendedCapacity: 30, fireDelay: 80, damage: 15, bulletCount: 1, range: 180, speed: 220, noSwap: true },
  vaccinator: { ammoType: 'needle', tier: 3, capacity: 30, extendedCapacity: 40, fireDelay: 70, damage: 11, bulletCount: 1, range: 70, speed: 180, noSwap: true },
  firework_launcher: { ammoType: 'firework_rocket', tier: 4, capacity: 3, extendedCapacity: 5, fireDelay: 1250, damage: 97, bulletCount: 1, range: 120, speed: 150, noSwap: true },
  aged_seedshot: { ammoType: 'seed', tier: 3, capacity: 12, extendedCapacity: 24, fireDelay: 110, damage: 20, bulletCount: 1, range: 180, speed: 245, noSwap: true },
  icicle_bow: { ammoType: 'icicle', tier: 4, capacity: 1, extendedCapacity: 1, fireDelay: 150, damage: 75, bulletCount: 1, range: 275, speed: 390 },
  g17_scoped: { ammoType: 'bb', tier: 1, capacity: 100, extendedCapacity: 250, fireDelay: 35, damage: 2, bulletCount: 1, range: 70, speed: 100, noSwap: true },
  death_ray: { ammoType: 'power_cell', tier: 4, capacity: 1, extendedCapacity: 1, fireDelay: 40, damage: 800, bulletCount: 1, range: 800, speed: 4000, noSwap: true }
};

export const AI_MELEE_DB = {
  fists: { tier: 0, damage: 20, obstacleMultiplier: 1, radius: 1.5, offsetX: 2.5, offsetY: 0, cooldown: 250, fireMode: 0 },
  baseball_bat: { tier: 1, damage: 34, obstacleMultiplier: 1.5, radius: 4, offsetX: 3.8, offsetY: 2.2, cooldown: 450, fireMode: 0 },
  kbar: { tier: 1, damage: 25, obstacleMultiplier: 1.25, radius: 2.7, offsetX: 3.1, offsetY: 0.9, cooldown: 225, fireMode: 0 },
  gas_can: { tier: 2, damage: 22, obstacleMultiplier: 1, radius: 1.75, offsetX: 3.1, offsetY: 0.5, cooldown: 250, fireMode: 0 },
  sickle: { tier: 2, damage: 20, obstacleMultiplier: 1.3, radius: 2.7, offsetX: 4, offsetY: 0, cooldown: 160, fireMode: 2 },
  vaibhav_sickle: { tier: 2, damage: 20, obstacleMultiplier: 1.3, radius: 2.7, offsetX: 4, offsetY: 0, cooldown: 160, fireMode: 2 },
  hatchet: { tier: 2, damage: 40, obstacleMultiplier: 2, piercingMultiplier: 1.5, radius: 2, offsetX: 5.2, offsetY: -0.5, cooldown: 420, fireMode: 0 },
  hatchet_bloodstained: { tier: 2, damage: 40, obstacleMultiplier: 2, piercingMultiplier: 1.5, radius: 2, offsetX: 5.2, offsetY: -0.5, cooldown: 420, fireMode: 0 },
  falchion: { tier: 2, damage: 41, obstacleMultiplier: 1.1, piercingMultiplier: 0.95, radius: 4.1, offsetX: 7.2, offsetY: 0.5, cooldown: 450, fireMode: 0 },
  kukri: { tier: 3, damage: 40, obstacleMultiplier: 1, radius: 2.5, offsetX: 4.25, offsetY: -0.8, cooldown: 350, fireMode: 0 },
  pipe_wrench: { tier: 3, damage: 36, obstacleMultiplier: 1.5, radius: 2.6, offsetX: 4.25, offsetY: -0.05, cooldown: 450, fireMode: 0 },
  seax: { tier: 3, damage: 45, obstacleMultiplier: 1.5, radius: 2.7, offsetX: 5.4, offsetY: -0.5, cooldown: 410, fireMode: 0 },
  scythe: { tier: 3, damage: 45, obstacleMultiplier: 2.25, piercingMultiplier: 0.8, radius: 3, offsetX: 6, offsetY: -0.8, cooldown: 725, fireMode: 0 },
  crowbar: { tier: 3, damage: 40, obstacleMultiplier: 2.2, piercingMultiplier: 2, radius: 2.58, offsetX: 5.9, offsetY: 1.7, cooldown: 560, fireMode: 0 },
  crowbar_rusted: { tier: 3, damage: 40, obstacleMultiplier: 2.2, piercingMultiplier: 2, radius: 2.58, offsetX: 5.9, offsetY: 1.7, cooldown: 560, fireMode: 0 },
  crowbar_halloween: { tier: 3, damage: 40, obstacleMultiplier: 2.2, piercingMultiplier: 2, radius: 2.58, offsetX: 5.9, offsetY: 1.7, cooldown: 560, fireMode: 0 },
  hand_saw: { tier: 3, damage: 23, obstacleMultiplier: 2, piercingMultiplier: 1.2, radius: 2.9, offsetX: 6.4, offsetY: -0.5, cooldown: 725, fireMode: 0 },
  tenon_saw: { tier: 3, damage: 23, obstacleMultiplier: 2, piercingMultiplier: 1.2, radius: 2.9, offsetX: 6.4, offsetY: -0.5, cooldown: 725, fireMode: 0 },
  fire_hatchet: { tier: 3, damage: 50, obstacleMultiplier: 2, piercingMultiplier: 2, radius: 2.05, offsetX: 5.2, offsetY: -0.5, cooldown: 420, fireMode: 0 },
  ice_pick: { tier: 4, damage: 40, obstacleMultiplier: 1.9, piercingMultiplier: 1, radius: 2.8, offsetX: 5.4, offsetY: -0.5, cooldown: 350, fireMode: 0 },
  pan: { tier: 4, damage: 42, obstacleMultiplier: 1.5, radius: 2.7, offsetX: 5.5, offsetY: 2, cooldown: 500, fireMode: 0 },
  maul: { tier: 4, damage: 54, obstacleMultiplier: 2, piercingMultiplier: 1, maxHardness: 5, stonePiercing: true, radius: 2.7, offsetX: 5.4, offsetY: -0.5, cooldown: 450, fireMode: 0 },
  chainsaw: { tier: 4, damage: 8, obstacleMultiplier: 4, piercingMultiplier: 4, radius: 2.7, offsetX: 6.8, offsetY: 0.5, cooldown: 10, fireMode: 2, noSwap: true },
  chainsaw_leatherfaced: { tier: 4, damage: 8, obstacleMultiplier: 4, piercingMultiplier: 4, radius: 2.7, offsetX: 6.8, offsetY: 0.5, cooldown: 10, fireMode: 2, noSwap: true },
  steelfang: { tier: 4, damage: 40, obstacleMultiplier: 1, piercingMultiplier: 1, stonePiercing: true, radius: 2.7, offsetX: 3.1, offsetY: 0.9, cooldown: 200, fireMode: 0, noSwap: true },
  heap_sword: { tier: 4, damage: 75, obstacleMultiplier: 2.5, piercingMultiplier: 1, stonePiercing: true, radius: 4, offsetX: 5, offsetY: 0, cooldown: 300, fireMode: 0, noSwap: true }
};

const AI_DISPLAY_NAME_ALIASES = {
  ak47: 'ak47',
  cz75a: 'cz75a',
  rsh12: 'rsh12',
  ots23: 'ots23',
  saf200: 'saf200',
  pp19bizon: 'pp19',
  svua: 'svu',
  arx160: 'arx160',
  shak12: 'shak12',
  aks74u: 'aks74u',
  an94: 'an94',
  asval: 'as_val',
  fnfal: 'fn_fal',
  stoner63: 'stoner_63',
  negevsf: 'negev',
  pk61: 'pk61',
  rpk74: 'rpk74',
  rpk16: 'rpk16',
  model37: 'model_37',
  hp18: 'hp18',
  usas12: 'usas12',
  vepr12: 'vepr12',
  stevens555: 'stevens_555',
  mp153: 'mp153',
  dp12: 'dp12',
  mosinnagant: 'mosin_nagant',
  tango51: 'tango_51',
  cz600: 'cz600',
  rgscout: 'rgs',
  vksvykhlop: 'vks',
  ulr338: 'ulr338',
  vssvintorez: 'vss',
  sr25: 'sr25',
  mini14: 'mini14',
  m1garand: 'm1_garand',
  model89: 'model_89',
  blr556: 'blr',
  mk18mjolnir: 'mk18',
  mk14ebr: 'mk14',
  m202f: 'm202',
  fireworklauncher: 'firework_launcher',
  iciclebow: 'icicle_bow',
  g17scoped: 'g17_scoped',
  deathray: 'death_ray',
  microuzi: 'micro_uzi',
  mcxspear: 'mcx_spear',
  boooveryscary: 'aged_seedshot',
  kbar: 'kbar',
  baseballbat: 'baseball_bat',
  firehatchet: 'fire_hatchet',
  hatchetbloodstained: 'hatchet_bloodstained',
  crowbarrusted: 'crowbar_rusted',
  crowbarhalloween: 'crowbar_halloween',
  vaibhavsickle: 'vaibhav_sickle',
  gascan: 'gas_can',
  heapsword: 'heap_sword',
  icepick: 'ice_pick',
  pipewrench: 'pipe_wrench',
  handsaw: 'hand_saw',
  tenonsaw: 'tenon_saw',
  chainsaw: 'chainsaw',
  chainsawleatherfaced: 'chainsaw_leatherfaced'
};

const AI_TOP_GUN_BONUSES = {
  death_ray: 95,
  negev: 76,
  pp19: 74,
  mg5: 72,
  vector: 70,
  acr: 68,
  stoner_63: 66,
  rpk16: 64,
  as_val: 62,
  pk61: 62,
  an94: 60,
  mcx_spear: 60,
  usas12: 60,
  saf200: 58,
  mpx: 56,
  micro_uzi: 54,
  mg36: 54,
  aug: 52,
  arx160: 50,
  ak47: 48,
  aks74u: 48,
  rpk74: 46,
  fn_fal: 46,
  mk14: 46,
  svu: 44,
  m16a2: 42,
  mp5k: 40,
  vepr12: 36,
  vss: 34,
  mini14: 32,
  sr25: 30,
  mp153: 28,
  m590m: 26,
  m1_garand: 24,
  mk18: 22,
  ulr338: 16,
  l115a1: 14,
  vks: 12,
  tango_51: 10,
  rgs: 8,
  mosin_nagant: 6
};

const AI_HEAL_IDS = ['gauze', 'medikit', 'vaccine_syringe', 'cola', 'tablets'];
const AI_SCOPE_IDS = ['2x_scope', '4x_scope', '8x_scope', '16x_scope', '15x_scope'];
const AI_THROWABLE_IDS = ['frag_grenade', 'smoke_grenade', 'c4', 'confetti_grenade', 'sm56'];
const AI_AMMO_IDS = ['9mm', '12g', '556mm', '762mm', '545mm', '50cal', '338lap', '127mm', 'curadell', 'power_cell', 'firework_rocket', 'flare'];

const aiLastActionTimes = {
  equip: 0,
  use: 0,
  loot: 0,
  interact: 0,
  reload: 0,
  cancel: 0
};

export function aiNormalizeWeaponId(rawIdOrName, bgImageStyle = '') {
  if (bgImageStyle) {
    const imgMatch = /\/weapons\/([a-z0-9_]+?)(?:_halloween)?\.svg/i.exec(String(bgImageStyle));
    if (imgMatch && imgMatch[1]) {
      return imgMatch[1].toLowerCase();
    }
  }
  const raw = String(rawIdOrName || '').trim().toLowerCase();
  if (!raw) return '';
  if (AI_GUN_DB[raw] || AI_MELEE_DB[raw]) return raw;
  if (raw.startsWith('dual_')) {
    const base = raw.slice(5);
    if (AI_GUN_DB[base]) return `dual_${base}`;
  }
  const isDualPrefix = raw.startsWith('dual ') || raw.startsWith('dual_');
  const strippedDual = isDualPrefix ? raw.slice(5) : raw;
  const alnum = strippedDual.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const mapped = AI_DISPLAY_NAME_ALIASES[alnum];
  if (mapped) return isDualPrefix ? `dual_${mapped}` : mapped;
  if (AI_GUN_DB[alnum] || AI_MELEE_DB[alnum]) {
    return isDualPrefix ? `dual_${alnum}` : alnum;
  }
  const under = raw.replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  if (AI_GUN_DB[under] || AI_MELEE_DB[under]) return under;
  return under || alnum;
}

export function aiGetUIManager() {
  return window.__SUROI_UI_MANAGER__ || window.UIManager || null;
}

export function aiGetItemCount(id, uim) {
  const items = uim?.inventory?.items;
  if (items && typeof items[id] === 'number') return items[id];

  if (typeof document === 'undefined') return 0;

  // Scopes have NO #*-count span in Suroi (ui.ts:2196); visibility + .has-item indicates ownership
  if (id && id.endsWith('_scope')) {
    const slotEl = document.getElementById(`${id}-slot`);
    if (!slotEl || slotEl.offsetParent === null || slotEl.style.display === 'none' || slotEl.hidden) return 0;
    if (slotEl.classList.contains('has-item') || slotEl.classList.contains('active')) {
      return 1;
    }
    return 0;
  }

  const el = document.getElementById(`${id}-count`);
  if (el) {
    const parsed = parseInt((el.textContent || '').trim(), 10);
    if (!isNaN(parsed)) return parsed;
  }
  return 0;
}

export function aiIsItemSlotFull(id, count, cap) {
  if (typeof document !== 'undefined') {
    const slotEl = document.getElementById(`${id}-slot`);
    if (slotEl && slotEl.classList.contains('full')) return true;
  }
  return count >= cap;
}

export function aiGetActiveWeaponIndex(uim) {
  const idx = uim?.inventory?.activeWeaponIndex;
  if (typeof idx === 'number' && idx >= 0 && idx <= 3) return idx;
  if (typeof document !== 'undefined') {
    for (let s = 0; s < 4; s++) {
      const el = document.getElementById(`weapon-slot-${s + 1}`);
      if (el && el.classList.contains('active')) return s;
    }
  }
  return 0;
}

export function aiGetActiveClipAmmo(uim) {
  const activeIdx = aiGetActiveWeaponIndex(uim);
  if (typeof activeIdx === 'number') {
    const w = uim?.inventory?.weapons?.[activeIdx];
    if (typeof w?.count === 'number') return w.count;
  }
  const el = document.getElementById('weapon-clip-ammo-count');
  if (el) {
    const parsed = parseInt((el.textContent || '').trim(), 10);
    if (!isNaN(parsed)) return parsed;
  }
  return null;
}

export function aiGetWeaponSlotInfo(uim, slotIndex, player) {
  const slotEl = typeof document !== 'undefined' ? document.getElementById(`weapon-slot-${slotIndex + 1}`) : null;
  const slotLocked = !!(
    (uim?.inventory?.lockedSlots & (1 << slotIndex)) ||
    slotEl?.classList.contains('locked')
  );

  const w = uim?.inventory?.weapons?.[slotIndex];
  if (w && w.definition) {
    const def = w.definition;
    const id = String(def.idString || '').toLowerCase();
    const clipAmmo = typeof w.count === 'number' ? w.count : null;
    return { slot: slotIndex, def, id, clipAmmo, item: w, locked: slotLocked || !!def.noSwap };
  }

  // Fallback to DOM slot if UIManager not yet captured
  if (slotEl && slotEl.classList.contains('has-item')) {
    const nameTxt = (slotEl.querySelector('.item-name')?.textContent || '').trim();
    const imgEl = slotEl.querySelector('.item-image');
    const bgStyle = imgEl ? (imgEl.style.backgroundImage || '') : '';
    const ammoTxt = (slotEl.querySelector('.item-ammo')?.textContent || '').trim();
    const parsedAmmo = ammoTxt !== '' ? parseInt(ammoTxt, 10) : null;
    const isActive = slotEl.classList.contains('active') || uim?.inventory?.activeWeaponIndex === slotIndex;
    const activeDef = isActive ? (player?.activeItem?.definition || player?.activeItem) : null;
    const id = activeDef?.idString
      ? String(activeDef.idString).toLowerCase()
      : aiNormalizeWeaponId(nameTxt, bgStyle);
    const dbMeta = AI_GUN_DB[id.replace(/^dual_/, '')] || AI_MELEE_DB[id] || null;
    return {
      slot: slotIndex,
      def: activeDef || (dbMeta ? Object.assign({ idString: id, name: nameTxt, isDual: id.startsWith('dual_') }, dbMeta) : { idString: id, name: nameTxt }),
      id,
      clipAmmo: !isNaN(parsedAmmo) ? parsedAmmo : null,
      item: activeDef,
      locked: slotLocked || !!activeDef?.noSwap || !!dbMeta?.noSwap
    };
  }
  return null;
}

export function aiClassifyAndScoreGun(def, totalAmmo = Infinity) {
  if (!def) {
    return { id: '', baseId: '', role: 'none', score: 0, tier: 0, minIdealDist: 8, maxIdealDist: 20, range: 100, ammoType: '', fireDelay: 120 };
  }
  const rawId = aiNormalizeWeaponId(def.idString || def.name || '', '');
  const isDual = !!(def.isDual || rawId.startsWith('dual_'));
  const baseId = rawId.replace(/^dual_/, '');
  const db = AI_GUN_DB[baseId] || {};
  const bal = GUN_BALLISTICS[baseId] || {};
  const dmgEntry = GUN_DAMAGES[baseId] || {};

  const range = def.ballistics?.range || def.range || db.range || bal.range || 140;
  const speed = (def.ballistics?.speed && def.ballistics.speed < 10 ? def.ballistics.speed * 1000 : def.ballistics?.speed)
    || def.speed || db.speed || bal.speed || 250;
  const ammoType = String(def.ammoType || db.ammoType || '');
  const baseDelay = typeof def.fireDelay === 'number' && def.fireDelay > 0 ? def.fireDelay : (db.fireDelay || 120);
  const fireDelay = isDual && typeof def.fireDelay !== 'number' ? Math.round(baseDelay * 0.65) : baseDelay;
  const bulletCount = def.bulletCount || db.bulletCount || dmgEntry.bulletCount || 1;
  const baseDmg = def.ballistics?.damage || db.damage || dmgEntry.damage || 15;
  const tier = (typeof db.tier === 'number')
    ? db.tier
    : (typeof def.tier === 'number' ? Math.max(0, 4 - def.tier) : 1); // Consistent across active & inactive slots (S=4..D=0)
  const dps = baseDmg * bulletCount * (1000 / Math.max(40, fireDelay));

  let role = 'ar';
  if (ammoType === '12g' || range <= 60 || bulletCount > 2) {
    role = 'shotgun';
  } else if (range >= 220 && fireDelay >= 400) {
    role = 'sniper';
  } else if (range <= 145 && fireDelay <= 105) {
    role = 'smg';
  }

  let minIdealDist = 18;
  let maxIdealDist = 38;
  if (role === 'shotgun') { minIdealDist = 6; maxIdealDist = 13; }
  else if (role === 'smg') { minIdealDist = 11; maxIdealDist = 22; }
  else if (role === 'sniper') { minIdealDist = 28; maxIdealDist = 55; }

  const bonus = AI_TOP_GUN_BONUSES[baseId] || 0;
  const dualBonus = isDual ? 16 : 0;
  const tierBonus = tier * 14;
  const speedFactor = Math.min(25, speed * 0.05);
  let score = dps * 0.40 + tierBonus + bonus + dualBonus + speedFactor;

  // Deterministic Gun Power Rank (200..1000) so bot NEVER swaps a stronger gun for a weaker one:
  // Strictly ordered by Suroi Tier (S=4 -> 800+, A=3 -> 650+, B=2 -> 500+, C=1 -> 350+, D=0 -> 200+)
  // + top-meta bonus + dual bonus + capped DPS tie-breaker (lower tier NEVER outranks higher tier).
  const tierBaseRank = 200 + tier * 150;
  const dpsTieBreak = Math.min(95, dps * 0.22);
  const rank = Math.round(tierBaseRank + bonus * 2.2 + (isDual ? 55 : 0) + dpsTieBreak);

  if (totalAmmo <= 0 && !AI_EPHEMERAL_AMMO.has(ammoType)) {
    score *= 0.25;
  }
  return { id: rawId || baseId, baseId, isDual, role, tier, score, rank, dps, range, speed, ammoType, fireDelay, minIdealDist, maxIdealDist };
}

export function aiScoreMelee(def) {
  if (!def) return 0;
  const id = aiNormalizeWeaponId(def.idString || def.name || '', '');
  if (!id || id === 'fists') return 0;
  const db = AI_MELEE_DB[id] || {};
  const dmg = typeof def.damage === 'number' ? def.damage : (db.damage ?? 30);
  const obsMult = typeof def.obstacleMultiplier === 'number' ? def.obstacleMultiplier : (db.obstacleMultiplier ?? 1);
  const piercingBonus = (def.piercingMultiplier !== undefined || db.piercingMultiplier !== undefined) ? 35 : 0;
  const maxHard = typeof def.maxHardness === 'number' ? def.maxHardness : (db.maxHardness ?? 0);
  const stoneBonus = (def.stonePiercing || db.stonePiercing) ? 25 : 0;
  const tierBonus = (db.tier ?? 1) * 10;
  return dmg * Math.min(2.5, obsMult) * 0.45 + maxHard * 18 + piercingBonus + stoneBonus + tierBonus;
}

let aiGasTrackPlayerId = null;
let aiInGasLatched = false;
let aiNearAdvancingGasLatched = false;

export function aiReadGasAndMap(localPos) {
  const gm = window.__SUROI_GAS_MANAGER__;
  const gs = window.__SUROI_GAS_STATE__;
  const mm = window.__SUROI_MAP_MANAGER__;
  const mapSafe = window.__SUROI_MAP_SAFE_ZONE__;
  const mapGasGfx = window.__SUROI_MAP_GAS_GFX__;

  const pid = state.localPlayer?.id ?? null;
  if (pid !== aiGasTrackPlayerId) {
    aiGasTrackPlayerId = pid;
    aiInGasLatched = false;
    aiNearAdvancingGasLatched = false;
  }

  const mapWidth = typeof mm?.width === 'number' && mm.width > 0 ? mm.width : 1924;
  const mapHeight = typeof mm?.height === 'number' && mm.height > 0 ? mm.height : 1924;
  const defaultCenter = { x: mapWidth * 0.5, y: mapHeight * 0.5 };

  const src = (gm && typeof gm.state === 'number' && gm.radius > 0) ? gm : (gs || gm || {});
  let gasState = typeof src.state === 'number' ? src.state : 0; // 0=Inactive, 1=Waiting, 2=Advancing

  // Live GasRender (zIndex 996 on MapManager, scale=1): position = exact server RED gasCenter, scale.x = exact RED gasRadius!
  let gfxGasCenter = null;
  let gfxGasRadius = NaN;
  if (mapGasGfx && !mapGasGfx.destroyed && mapGasGfx.position && mapGasGfx.scale) {
    const gx = mapGasGfx.position.x;
    const gy = mapGasGfx.position.y;
    const gr = mapGasGfx.scale.x;
    if (Number.isFinite(gx) && Number.isFinite(gy) && Number.isFinite(gr) && gr > 0 && gr < 2040 && Math.abs(gx) < 5000 && Math.abs(gy) < 5000) {
      gfxGasCenter = { x: gx, y: gy };
      gfxGasRadius = gr;
    }
  }

  // DOM fallback for gasState & timeLeft (100% immune to minification!)
  let timeLeft = typeof src.time === 'number' ? src.time : (typeof src.timeLeft === 'number' ? src.timeLeft : 999);
  if (typeof document !== 'undefined') {
    const timerEl = document.getElementById('gas-timer');
    const tEl = document.getElementById('gas-timer-text');
    if (tEl && timeLeft === 999) {
      const m = /(\d+):(\d+)/.exec((tEl.textContent || '').trim());
      if (m) timeLeft = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }
    if (gasState === 0) {
      if (timerEl && timerEl.classList.contains('advancing')) gasState = 2;
      else if (Number.isFinite(gfxGasRadius) && gfxGasRadius < 2000) gasState = 1;
      else if (mapSafe && mapSafe.radius < 2000) gasState = 1;
      else if (timeLeft < 999 && timeLeft > 0) gasState = 1;
    }
  }

  // CRITICAL: gasCenter & gasRadius MUST strictly reflect the LIVE RED DAMAGING GAS ONLY!
  // NEVER fall back to mapSafe (the white future preview circle) — when red gas hasn't entered the map yet, gasRadius stays 2048!
  const hasLiveSrcGas = typeof src.radius === 'number' && src.radius > 0 && src.radius < 2040;
  const gasCenter = gfxGasCenter
    || (hasLiveSrcGas && src.position && typeof src.position.x === 'number' ? src.position : defaultCenter);
  const gasRadius = Number.isFinite(gfxGasRadius)
    ? gfxGasRadius
    : (hasLiveSrcGas ? src.radius : 2048);
  const hasLiveRedGas = gasRadius < 2040;

  const safeCenter = (mapSafe && typeof mapSafe.x === 'number')
    ? { x: mapSafe.x, y: mapSafe.y }
    : ((src.newPosition && typeof src.newPosition.x === 'number' && src.newRadius < 2040) ? src.newPosition : gasCenter);
  const safeRadius = (mapSafe && typeof mapSafe.radius === 'number' && mapSafe.radius > 0 && mapSafe.radius < 2040)
    ? mapSafe.radius
    : ((typeof src.newRadius === 'number' && src.newRadius > 0 && src.newRadius < 2040) ? src.newRadius : gasRadius);

  const distFromGasCenter = localPos ? Math.hypot(localPos.x - gasCenter.x, localPos.y - gasCenter.y) : 0;
  const distFromSafeCenter = localPos ? Math.hypot(localPos.x - safeCenter.x, localPos.y - safeCenter.y) : 0;

  // Hysteresis-latched live RED gas avoidance (zero boundary jitter, ignores future preview circle!):
  // 1. inGas: enters at gasRadius - 7u, releases ONLY once safely inside gasRadius - 22u (15u hysteresis band)
  // 2. needGasRotate: ONLY when red gas is actually advancing (state 2) and approaching within 18u (releases at 32u inside)
  if (!hasLiveRedGas || gasState === 0) {
    aiInGasLatched = false;
    aiNearAdvancingGasLatched = false;
  } else {
    const enterInGasR = Math.max(2, gasRadius - 7.0);
    const exitInGasR = Math.max(0, gasRadius - Math.min(22.0, gasRadius * 0.45));
    if (distFromGasCenter > enterInGasR) {
      aiInGasLatched = true;
    } else if (distFromGasCenter <= exitInGasR) {
      aiInGasLatched = false;
    }

    const enterAdvR = Math.max(4, gasRadius - 18.0);
    const exitAdvR = Math.max(0, gasRadius - Math.min(32.0, gasRadius * 0.55));
    if (gasState === 2 && distFromGasCenter > enterAdvR) {
      aiNearAdvancingGasLatched = true;
    } else if (gasState !== 2 || distFromGasCenter <= exitAdvR) {
      aiNearAdvancingGasLatched = false;
    }
  }

  const inGas = aiInGasLatched;
  const needGasRotate = aiNearAdvancingGasLatched;

  return {
    gas: {
      gasState,
      hasLiveRedGas,
      gasCenter,
      gasRadius,
      safeCenter,
      safeRadius,
      timeLeft,
      distFromGasCenter,
      distFromSafeCenter,
      inGas,
      needGasRotate
    },
    map: {
      mapWidth,
      mapHeight,
      terrain: mm?.terrain || null,
      mapObjects: Array.isArray(mm?._objects) ? mm._objects : []
    }
  };
}

function aiReadEquipmentLevel(player, slotType) {
  const directProp = slotType === 'helmet' ? 'helmetLevel' : (slotType === 'vest' ? 'vestLevel' : 'backpackLevel');
  if (typeof player?.[directProp] === 'number' && Number.isFinite(player[directProp])) {
    return player[directProp];
  }
  const eq = player?.equipment?.[slotType];
  if (typeof eq?.level === 'number' && Number.isFinite(eq.level)) {
    return eq.level;
  }
  if (typeof document !== 'undefined') {
    const el = document.getElementById(`${slotType}-slot`);
    if (el) {
      if (el.offsetParent === null || el.style.display === 'none' || el.hidden) return 0;
      const txt = (el.textContent || '').trim();
      const m = /(\d)/.exec(txt);
      if (m) return parseInt(m[1], 10);
    }
  }
  return 0;
}

const AI_SENSE_TTL_MS = 28;
let aiCachedSense = null;
let aiCachedSenseAt = 0;
let aiCachedSensePlayer = null;

export function aiReadSelfSense(now = performance.now()) {
  const player = state.localPlayer;
  if (aiCachedSense && aiCachedSensePlayer === player && (now - aiCachedSenseAt) < AI_SENSE_TTL_MS) {
    return aiCachedSense;
  }
  const uim = aiGetUIManager();
  const localPos = getPlayerWorldPosition(player);

  let health = typeof uim?.health === 'number' ? uim.health : NaN;
  if (isNaN(health)) {
    const hEl = document.getElementById('health-bar-amount');
    health = hEl ? parseFloat(hEl.textContent || '100') : 100;
    if (isNaN(health)) health = 100;
  }
  const maxHealth = typeof uim?.maxHealth === 'number' && uim.maxHealth > 0 ? uim.maxHealth : 100;

  let adrenaline = typeof uim?.adrenaline === 'number' ? uim.adrenaline : NaN;
  if (isNaN(adrenaline)) {
    const aEl = document.getElementById('adrenaline-bar-amount');
    adrenaline = aEl ? parseFloat(aEl.textContent || '0') : 0;
    if (isNaN(adrenaline)) adrenaline = 0;
  }
  const maxAdrenaline = typeof uim?.maxAdrenaline === 'number' && uim.maxAdrenaline > 0 ? uim.maxAdrenaline : 100;

  const items = {};
  for (const id of [...AI_HEAL_IDS, ...AI_SCOPE_IDS, ...AI_THROWABLE_IDS, ...AI_AMMO_IDS]) {
    items[id] = aiGetItemCount(id, uim);
  }

  const helmetLevel = aiReadEquipmentLevel(player, 'helmet');
  const vestLevel = aiReadEquipmentLevel(player, 'vest');
  const backpackLevel = aiReadEquipmentLevel(player, 'backpack');
  const packCaps = player?.equipment?.backpack?.maxCapacity || AI_PACK_CAPACITIES[Math.max(0, Math.min(3, backpackLevel))] || AI_PACK_CAPACITIES[0];

  const activeWeaponIndex = aiGetActiveWeaponIndex(uim);

  const guns = [];
  const gunSlotLocked = [
    !!(uim?.inventory?.lockedSlots & 1),
    !!(uim?.inventory?.lockedSlots & 2)
  ];
  for (let s = 0; s < 2; s++) {
    const info = aiGetWeaponSlotInfo(uim, s, player);
    if (info && info.def && info.id) {
      if (info.locked) gunSlotLocked[s] = true;
      const baseId = info.id.replace(/^dual_/, '');
      const db = AI_GUN_DB[baseId] || {};
      const ammoType = info.def.ammoType || db.ammoType || '';
      const isEphem = AI_EPHEMERAL_AMMO.has(ammoType);
      const reserve = ammoType ? (isEphem ? Infinity : (items[ammoType] || 0)) : 0;
      const clip = info.clipAmmo ?? 0;
      const totalAmmo = clip + reserve;
      const rated = aiClassifyAndScoreGun(info.def, totalAmmo);
      const hasExtMags = !!(player && typeof player.hasPerk === 'function' && player.hasPerk('extended_mags'));
      const baseCap = (typeof info.def.capacity === 'number' && info.def.capacity > 0) ? info.def.capacity : (db.capacity || 0);
      const extCap = (typeof info.def.extendedCapacity === 'number' && info.def.extendedCapacity > 0) ? info.def.extendedCapacity : (db.extendedCapacity || baseCap);
      const capacity = hasExtMags ? extCap : baseCap;
      guns.push({
        slot: s,
        def: info.def,
        id: rated.id || info.id,
        baseId: rated.baseId || baseId,
        isDual: !!rated.isDual,
        role: rated.role,
        tier: rated.tier,
        score: rated.score,
        rank: rated.rank,
        range: rated.range,
        ammoType,
        clipAmmo: clip,
        reserveAmmo: reserve,
        totalAmmo,
        capacity,
        minIdealDist: rated.minIdealDist,
        maxIdealDist: rated.maxIdealDist,
        locked: !!info.locked,
        usable: totalAmmo > 0 || isEphem
      });
    } else {
      guns.push(null);
    }
  }

  const meleeInfo = aiGetWeaponSlotInfo(uim, 2, player);
  const activeMeleeDef = (player?.activeItem && !isThrowableItem(player.activeItem) && !player.activeItem.ammoType && !player.activeItem.ballistics)
    ? (player.activeItem.definition || player.activeItem)
    : null;
  const meleeDef = meleeInfo?.def || activeMeleeDef || null;
  const meleeId = aiNormalizeWeaponId(meleeDef?.idString || meleeInfo?.id || 'fists', '') || 'fists';
  const meleeDb = AI_MELEE_DB[meleeId] || AI_MELEE_DB.fists;
  const melee = {
    slot: 2,
    def: meleeDef,
    id: meleeId,
    tier: meleeDb.tier ?? 0,
    score: aiScoreMelee(meleeDef || { idString: meleeId, ...meleeDb }),
    hasPiercing: meleeDef?.piercingMultiplier !== undefined || meleeDb.piercingMultiplier !== undefined,
    stonePiercing: !!(meleeDef?.stonePiercing || meleeDb.stonePiercing),
    maxHardness: typeof meleeDef?.maxHardness === 'number'
      ? meleeDef.maxHardness
      : (typeof meleeDb.maxHardness === 'number' ? meleeDb.maxHardness : 0),
    fireMode: meleeDef?.fireMode !== undefined ? meleeDef.fireMode : (meleeDb.fireMode ?? 0),
    locked: !!(meleeInfo?.locked || (uim?.inventory?.lockedSlots & 4)),
    radius: typeof meleeDef?.radius === 'number' && meleeDef.radius > 0 ? meleeDef.radius : (meleeDb.radius || 1.5),
    offsetX: typeof meleeDef?.offset?.x === 'number' ? meleeDef.offset.x : (meleeDb.offsetX ?? 2.5),
    offsetY: typeof meleeDef?.offset?.y === 'number' ? meleeDef.offset.y : (meleeDb.offsetY ?? 0)
  };
  melee.offsetDist = Math.hypot(melee.offsetX, melee.offsetY);
  melee.offsetAngle = Math.atan2(melee.offsetY, melee.offsetX);

  const usableGuns = guns.filter((g) => g && g.usable);
  const hasUsableGun = usableGuns.length > 0;
  const gunCount = guns.filter(Boolean).length;

  const hpFrac = health / maxHealth;
  const adrenFrac = adrenaline / maxAdrenaline;
  const healStock = items.gauze * 20 + items.medikit * 100;
  const boostStock = items.cola * 25 + items.tablets * 50;

  const needGun = !hasUsableGun ? 1.0 : (gunCount < 2 ? 0.65 : 0.2);
  const needAmmo = usableGuns.some((g) => !AI_EPHEMERAL_AMMO.has(g.ammoType) && g.totalAmmo < 25)
    ? 0.9
    : (guns.some((g) => g && !AI_EPHEMERAL_AMMO.has(g.ammoType) && g.reserveAmmo < 40) ? 0.55 : 0.15);
  const needAdrenaline = Math.max(adrenFrac < 0.75 ? (0.85 - adrenFrac) : 0, boostStock < 75 ? (1 - boostStock / 100) * 0.85 : 0);
  const needHealthItems = Math.max(hpFrac < 0.85 ? (1 - hpFrac) : 0, healStock < 80 ? (1 - healStock / 100) * 0.8 : 0);
  const needArmor = ((3 - helmetLevel) + (3 - vestLevel) + (3 - backpackLevel)) / 9;

  const gasAndMap = aiReadGasAndMap(localPos);
  const actionType = player?.action?.type || 0; // 0=None, 1=Reload, 2=UseItem, 3=Revive

  let activeScopeId = uim?.inventory?.scope?.idString || '';
  if (!activeScopeId && typeof document !== 'undefined') {
    for (const sc of ['16x_scope', '15x_scope', '8x_scope', '4x_scope', '2x_scope', '1x_scope']) {
      const el = document.getElementById(`${sc}-slot`);
      if (el && el.classList.contains('active')) {
        activeScopeId = sc;
        break;
      }
    }
  }
  if (!activeScopeId) activeScopeId = '1x_scope';

  const senseResult = {
    now,
    player,
    uim,
    localPos,
    playerLayer: typeof player?.layer === 'number' ? player.layer : 0,
    health,
    maxHealth,
    hpPercent: hpFrac * 100,
    adrenaline,
    maxAdrenaline,
    infected: !!player?.infected,
    actionType,
    isHealing: actionType === 2,
    isReviving: actionType === 3,
    isReloading: actionType === 1,
    activeWeaponIndex,
    guns,
    gunSlotLocked,
    usableGuns,
    hasUsableGun,
    gunCount,
    melee,
    items,
    packCaps,
    helmetLevel,
    vestLevel,
    backpackLevel,
    activeScopeId,
    needs: {
      needGun,
      needAmmo,
      needAdrenaline: Math.min(1, Math.max(0, needAdrenaline)),
      needHealthItems: Math.min(1, Math.max(0, needHealthItems)),
      needArmor: Math.min(1, Math.max(0, needArmor))
    },
    gas: gasAndMap.gas,
    map: gasAndMap.map
  };
  aiCachedSense = senseResult;
  aiCachedSenseAt = now;
  aiCachedSensePlayer = player;
  state.lastSense = senseResult;
  return senseResult;
}

// ==========================================
// THROTTLED SUROI ACTION DISPATCHERS
// ==========================================

function aiPushInputAction(im, actionObjOrNum) {
  if (!im) return false;
  const actionObj = typeof actionObjOrNum === 'number' ? { type: actionObjOrNum } : actionObjOrNum;
  const queueArr = Array.isArray(im.actions) ? im.actions : (Array.isArray(im._actions) ? im._actions : null);
  const beforeLen = queueArr ? queueArr.length : 0;

  if (typeof im.addAction === 'function') {
    try {
      im.addAction(actionObjOrNum);
      if (!queueArr || queueArr.length > beforeLen) return true;
    } catch (_) {}
  }
  if (queueArr && queueArr.length <= 7) {
    queueArr.push(actionObj);
    return true;
  }
  return false;
}

function aiTryClickVisiblePrompt(allowPattern, rejectPattern) {
  if (typeof document === 'undefined') return false;
  const msg = document.getElementById('interact-message');
  if (!msg || msg.offsetParent === null || msg.style.display === 'none' || msg.hidden) return false;
  const textEl = document.getElementById('interact-text') || msg;
  const txt = (textEl.textContent || '').trim();
  if (!txt) return false;
  if (rejectPattern && rejectPattern.test(txt)) return false;
  if (allowPattern && !allowPattern.test(txt)) return false;
  try {
    msg.click();
    return true;
  } catch (_) {}
  return false;
}

export function aiEquipSlot(im, slot, currentActiveSlot, now = performance.now()) {
  if (currentActiveSlot === slot) return false;
  if (now - aiLastActionTimes.equip < 120) return false;
  aiLastActionTimes.equip = now;

  let dispatched = aiPushInputAction(im, { type: 0, slot }); // InputActions.EquipItem = 0
  if (typeof document !== 'undefined') {
    const slotEl = document.getElementById(`weapon-slot-${slot + 1}`);
    if (slotEl && slotEl.classList.contains('has-item')) {
      try {
        const pDown = new PointerEvent('pointerdown', { button: 0, bubbles: false, cancelable: true });
        pDown.__suroiAssistSynthetic = true;
        slotEl.dispatchEvent(pDown);
        const pUp = new PointerEvent('pointerup', { button: 0, bubbles: false, cancelable: true });
        pUp.__suroiAssistSynthetic = true;
        slotEl.dispatchEvent(pUp);
        dispatched = true;
      } catch (_) {}
    }
  }
  return dispatched;
}

export function aiUseConsumable(idString, now = performance.now()) {
  if (!idString || now - aiLastActionTimes.use < 420) return false;
  const slotEl = document.getElementById(`${idString}-slot`);
  if (slotEl) {
    aiLastActionTimes.use = now;
    try {
      const pDown = new PointerEvent('pointerdown', { button: 0, bubbles: false, cancelable: true });
      pDown.__suroiAssistSynthetic = true;
      slotEl.dispatchEvent(pDown);
      const pUp = new PointerEvent('pointerup', { button: 0, bubbles: false, cancelable: true });
      pUp.__suroiAssistSynthetic = true;
      slotEl.dispatchEvent(pUp);
      return true;
    } catch (_) {}
  }

  const gc = window.__SUROI_GAMECONSOLE__ || window.GameConsole;
  if (gc && typeof gc.handleQuery === 'function') {
    aiLastActionTimes.use = now;
    try {
      gc.handleQuery(`use_consumable ${idString}`, 'always');
      return true;
    } catch (_) {}
  }
  return false;
}

export function aiSendLoot(im, now = performance.now()) {
  if (!im) return false;
  if (now - aiLastActionTimes.loot < 140) return false;
  aiLastActionTimes.loot = now;
  const sent = aiPushInputAction(im, 15); // InputActions.Loot = 15
  if ((!sent || typeof im.addAction !== 'function') && typeof document !== 'undefined') {
    aiTryClickVisiblePrompt(null, /\b(open|close|revive|door|gate|lever|button|airdrop|launcher|gun|rifle|pistol|shotgun|sniper|smg|lmg|dmr)\b/i);
  }
  return sent;
}

export function aiSendInteract(im, now = performance.now()) {
  if (!im) return false;
  if (now - aiLastActionTimes.interact < 240) return false;
  aiLastActionTimes.interact = now;
  const sent = aiPushInputAction(im, 9); // InputActions.Interact = 9
  if ((!sent || typeof im.addAction !== 'function') && typeof document !== 'undefined') {
    aiTryClickVisiblePrompt(null, /\b(revive)\b/i);
  }
  return sent;
}

export function aiSendReload(im, now = performance.now()) {
  if (!im) return false;
  if (now - aiLastActionTimes.reload < 350) return false;
  aiLastActionTimes.reload = now;
  return aiPushInputAction(im, 10); // InputActions.Reload = 10
}

export function aiSendCancel(im, now = performance.now()) {
  if (!im) return false;
  if (now - aiLastActionTimes.cancel < 200) return false;
  aiLastActionTimes.cancel = now;
  return aiPushInputAction(im, 11); // InputActions.Cancel = 11
}

export function aiGetReloadRemainingSec(uim, player, reloadStartedAt, now = performance.now()) {
  if (uim?.action && typeof uim.action.time === 'number' && typeof uim.action.start === 'number' && uim.action.time > 0) {
    const rem = uim.action.time - (Date.now() - uim.action.start) / 1000;
    if (Number.isFinite(rem) && rem >= 0 && rem <= 15) return rem;
  }
  if (typeof document !== 'undefined') {
    const cont = document.getElementById('action-container');
    const timeEl = document.getElementById('action-time');
    if (cont && timeEl) {
      try {
        const disp = cont.style.display || window.getComputedStyle(cont).display;
        if (disp !== 'none') {
          const parsed = parseFloat((timeEl.textContent || '').trim());
          if (Number.isFinite(parsed) && parsed >= 0) return parsed;
        }
      } catch (_) {}
    }
  }
  if (reloadStartedAt > 0) {
    const item = player?.activeItem;
    const def = item?.definition || item;
    const total = typeof def?.reloadTime === 'number' && def.reloadTime > 0 ? def.reloadTime : 2.0;
    return Math.max(0, total - (now - reloadStartedAt) / 1000);
  }
  return Infinity;
}

export function aiGetKillCount(uim) {
  if (typeof uim?.kills === 'number' && !isNaN(uim.kills)) {
    return uim.kills;
  }
  if (typeof document !== 'undefined') {
    const el = document.getElementById('ui-kills');
    if (el) {
      const parsed = parseInt((el.textContent || '').trim(), 10);
      if (!isNaN(parsed)) return parsed;
    }
  }
  return 0;
}

export function aiSendRandomEquippedEmote(im) {
  const joinedRef = window.__SUROI_JOINED_EMOTES_REF__;
  if (Array.isArray(joinedRef)) {
    const equippedDefs = joinedRef.slice(0, 6).filter((e) => e && typeof e === 'object' && e.idString);
    if (equippedDefs.length > 0) {
      const chosen = equippedDefs[Math.floor(Math.random() * equippedDefs.length)];
      return aiPushInputAction(im, { type: 13, emote: chosen }); // InputActions.Emote = 13
    }
  }

  const wheel = window.__SUROI_EMOTE_WHEEL__;
  if (wheel && Array.isArray(wheel.emotes) && wheel.emotes.length > 0 && typeof wheel.emitEmote === 'function') {
    const valid = wheel.emotes.filter(Boolean);
    if (valid.length > 0) {
      const chosen = valid[Math.floor(Math.random() * valid.length)];
      try {
        wheel.emitEmote(chosen);
        return true;
      } catch (_) {}
    }
  }
  return false;
}
