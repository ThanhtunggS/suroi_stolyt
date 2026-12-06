/**
 * Configuration Manager & Persistence Engine
 */
import { clamp } from '../math/geometry.js';

export const CONFIG_STORAGE_KEY = 'suroi_ff_aim_config';

export const defaultConfig = {
  enabled: true,                  // Engine master active
  gunAimAssist: true,             // Gun auto-aim lock (toggled via key [V])
  showAngularVelocityMeter: true, // Display real-time angular velocity telemetry meter
  autoReload: true,               // Automatically reload weapon when clip is not full
  naturalVelocityAim: true,       // 30 rad/s smooth sweep (zero cumulative ramp, no jerk)
  naturalVelocityAimVersion: 3,   // Version 3: 30 rad/s lock & return
  lockAngularVelocity: 30.0,      // rad/s (~1718 deg/s) speed when entering zone
  returnAngularVelocity: 30.0,    // rad/s (~1718 deg/s) speed when leaving zone
  showMapRadar: true,             // Display all players as white circles on minimap & big map
  showDirectionIndicators: true,  // Direction indicator pointing to enemies (HUD & screen edge)
  zoneScale: 1.5,                 // Slider: Base size scale (1.0x to 3.0x, default 1.5x)
  leadPrediction: true,           // Firearm-specific lead calculation
  adaptiveRadius: true,           // Distance-adaptive scaling
  bulletTrajectoryPreview: true,  // Bullet trajectory ray preview & collision warning
  autoCeaseFire: true,            // Auto cease-fire if obstacle blocks line of sight
  ricochetPrediction: true,       // Ricochet bullet reflection prediction & trickshot assist
  enemyGunSight: true,            // Core: simulate enemy firearm sight rays & obstacle blocking
  enemyGunSightRicochet: true,    // Sub-toggle under Enemy Gun Sight: simulate enemy ricochet bounces
  autoEvade: false,               // Sub-toggle under Enemy Gun Sight: additive perpendicular auto-evade (manual/non-bot only)
  radiusMaxMultiplier: 3.0,       // Max scale: 3.0x enemy body size
  radiusMinMultiplier: 1.0,       // Min scale: 1.0x enemy body size
  closeRangePx: 120,              // Screen px distance for max radius
  farRangePx: 500,                // Screen px distance for min radius
  showAssistCircle: true,         // Display see-through red circle around opponents
  showRedCrosshair: true,         // Turn reticle red when enemy is targeted
  showLeadIndicator: false,       // Show predicted lead point
  targetDummies: true,            // Target dummies and bots
  targetTeammates: false,         // Target teammates (for testing in party)
  showBunkerGlitchZone: true,     // Hiển thị vùng đỏ cảnh báo mép lỗi hầm [B]
  showEnemyHealth: true,          // Hiển thị thanh đếm lượng sát thương gây ra lên địch (Reset sau 10s)
  showFloatingDamage: true,       // Hiển thị số sát thương nhảy nổi khi bắn trúng
  highlightGrenades: true,        // Highlight lựu đạn và C4 bằng vòng hào quang cảnh báo
  showGrenadeTimer: true,         // Đếm ngược thời gian phát nổ của lựu đạn & C4
  showGrenadeBlastRadius: true,   // Hiển thị vòng tròn phạm vi sát thương nổ (Danger Zone)
  fullAssist: false,              // Full Assist: auto aim (predicted lead) + auto rotate + auto fire [H]
  fullAssistFollowRotationSpeed: true, // When true, Full Assist rotates at configured Entry Rotation Speed; when false, snaps instantly
  allAutomatic: false,            // All Automatic: autonomous loot, navigate, heal/cover, engage & shoot [J]
  allAutoHealRetreat: true,       // Retreat behind cover & heal when low HP
  allAutoRetreatHp: 55,           // HP threshold (%) to prioritize cover retreat & healing
  allAutoBreakContainers: true,   // Break toilets, fridges, crates for cola/meds/weapons
  allAutoHuntEnemies: true,       // Actively hunt & engage enemies when armed/healthy
  allAutoGunOnly: false,          // Fight strictly at range with guns (disables <0.5m melee override)
  allAutoShowVisuals: true,       // Show AI navigation path, cover & goal overlay
  allAutoShowObstacles: true,     // Highlight detected walls, obstacles, doors & stairs on overlay
  allAutoAutoEvade: true,         // Additive perpendicular auto-evade for All Auto Bot mode only
  allAutoAutoRejoin: false,       // Automatically click Play Again / Play Solo after match ends
  autoLoot: false,                // Auto pickup ammo, healing, grenades, higher-level armor (never weapons)
  autoLootAmmo: true,
  autoLootHealing: true,
  autoLootThrowables: true,
  autoLootArmor: true,
  autoLootKeyCode: 'KeyF',        // Fallback key if bind cannot be detected
  autoFire: false,                // Auto fire / triggerbot when hovering in hit zone [Y]
  autoFireShowWedge: true,        // Display the 2 red hit zone boundary rays on screen
  shootWhileReloading: true       // Bắn ngay cả khi đang nạp đạn (hủy nạp đạn để bắn ngay lập tức)
};

export const config = Object.assign({}, defaultConfig);

/**
 * Mutually exclusive combat modes: only ONE of gunAimAssist / autoFire / fullAssist / allAutomatic may be on.
 * mode: 'gunAimAssist' | 'autoFire' | 'fullAssist' | 'allAutomatic' | 'none'
 */
export function setCombatMode(mode) {
  config.gunAimAssist = mode === 'gunAimAssist';
  config.autoFire = mode === 'autoFire';
  config.fullAssist = mode === 'fullAssist';
  config.allAutomatic = mode === 'allAutomatic';
  config.enabled = true;
}

export function saveConfig() {
  try {
    config.enabled = true;
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch (_) {}
}

export function loadConfig() {
  try {
    const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (saved) {
      Object.assign(config, JSON.parse(saved));
      config.enabled = true;
      if (config.gunAimAssist === undefined) config.gunAimAssist = true;
      if (config.showBunkerGlitchZone === undefined) config.showBunkerGlitchZone = true;
      if (config.showAngularVelocityMeter === undefined) config.showAngularVelocityMeter = true;
      if (config.showEnemyHealth === undefined) config.showEnemyHealth = true;
      if (config.showFloatingDamage === undefined) config.showFloatingDamage = true;
      if (config.highlightGrenades === undefined) config.highlightGrenades = true;
      if (config.showGrenadeTimer === undefined) config.showGrenadeTimer = true;
      if (config.showGrenadeBlastRadius === undefined) config.showGrenadeBlastRadius = true;
      if (config.naturalVelocityAimVersion !== 3) {
        config.naturalVelocityAim = true;
        config.naturalVelocityAimVersion = 3;
        config.lockAngularVelocity = 30.0;
        config.returnAngularVelocity = 30.0;
        saveConfig();
      }
      if (typeof config.lockAngularVelocity !== 'number' || isNaN(config.lockAngularVelocity) || config.lockAngularVelocity <= 0) {
        config.lockAngularVelocity = 30.0;
      }
      if (typeof config.zoneScale !== 'number' || isNaN(config.zoneScale) || config.zoneScale < 1.0 || config.zoneScale > 3.0) {
        config.zoneScale = clamp(config.zoneScale || 1.5, 1.0, 3.0);
        saveConfig();
      }
      if (config.bulletTrajectoryPreview === undefined) config.bulletTrajectoryPreview = true;
      if (config.autoCeaseFire === undefined) config.autoCeaseFire = true;
      if (config.ricochetPrediction === undefined) config.ricochetPrediction = true;
      if (config.enemyGunSight === undefined) config.enemyGunSight = true;
      if (config.enemyGunSightRicochet === undefined) config.enemyGunSightRicochet = true;
      if (config.autoEvade === undefined) config.autoEvade = false;
      if (config.autoFire === undefined) config.autoFire = false;
      if (config.autoFireShowWedge === undefined) config.autoFireShowWedge = true;
      if (config.shootWhileReloading === undefined) config.shootWhileReloading = true;
      if (config.autoLoot === undefined) config.autoLoot = false;
      if (config.autoLootAmmo === undefined) config.autoLootAmmo = true;
      if (config.autoLootHealing === undefined) config.autoLootHealing = true;
      if (config.autoLootThrowables === undefined) config.autoLootThrowables = true;
      if (config.autoLootArmor === undefined) config.autoLootArmor = true;
      if (!config.autoLootKeyCode) config.autoLootKeyCode = 'KeyF';
      if (config.fullAssist === undefined) config.fullAssist = false;
      if (config.fullAssistFollowRotationSpeed === undefined) config.fullAssistFollowRotationSpeed = true;
      if (config.allAutomatic === undefined) config.allAutomatic = false;
      if (config.allAutoHealRetreat === undefined) config.allAutoHealRetreat = true;
      if (typeof config.allAutoRetreatHp !== 'number' || isNaN(config.allAutoRetreatHp)) {
        config.allAutoRetreatHp = 55;
      } else {
        config.allAutoRetreatHp = clamp(config.allAutoRetreatHp, 25, 80);
      }
      if (config.allAutoBreakContainers === undefined) config.allAutoBreakContainers = true;
      if (config.allAutoHuntEnemies === undefined) config.allAutoHuntEnemies = true;
      config.allAutoGunOnly = !!config.allAutoGunOnly;
      if (config.allAutoShowVisuals === undefined) config.allAutoShowVisuals = true;
      if (config.allAutoShowObstacles === undefined) config.allAutoShowObstacles = true;
      if (config.allAutoAutoEvade === undefined) config.allAutoAutoEvade = true;
      if (config.allAutoAutoRejoin === undefined) config.allAutoAutoRejoin = false;
      if (typeof config.returnAngularVelocity !== 'number' || isNaN(config.returnAngularVelocity) || config.returnAngularVelocity <= 0) {
        config.returnAngularVelocity = config.lockAngularVelocity || 30.0;
      }
      // Enforce exclusivity: allAutomatic > fullAssist > autoFire > gunAimAssist
      if (config.allAutomatic) setCombatMode('allAutomatic');
      else if (config.fullAssist) setCombatMode('fullAssist');
      else if (config.autoFire) setCombatMode('autoFire');
    }
  } catch (_) {}
}

loadConfig();
