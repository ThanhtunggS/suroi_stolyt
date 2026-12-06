// ==UserScript==
// @name         StolyT Suroi
// @namespace    https://suroi.io/
// @version      1.4.0
// @description  Play and feel it
// @author       Antigravity
// @match        https://suroi.io/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/**
 * StolyT Suroi
 * Standalone Client Extension Engine
 *
 * Generated automatically from modular ES source code in src/
 * Build tool: build.py
 */

(function () {
  'use strict';

  // Prevent multiple injections
  if (typeof window !== 'undefined') {
    if (window.__SUROI_AIM_ASSIST_LOADED__) return;
    window.__SUROI_AIM_ASSIST_LOADED__ = true;
  }

  // ==========================================================
  // MODULE: src/guards.js
  // ==========================================================
  /**
   * Safety & Popup Guards, InputManager & GameConsole Capture Hooks
   */

  // Block unwanted popup windows and blob navigation
  const origWindowOpen = window.open;
  window.open = function (url, ...args) {
    if (typeof url === 'string' && url.startsWith('blob:')) {
      return null;
    }
    return origWindowOpen.call(this, url, ...args);
  };

  if (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype) {
    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      if (typeof callback === 'function') {
        const wrapped = function (blob) {
          callback(blob);
        };
        return origToBlob.call(this, wrapped, ...args);
      }
      return origToBlob.call(this, callback, ...args);
    };
  }

  // Strict identification of Suroi's genuine InputManager instance
  function isRealInputManager(inst) {
    if (!inst || typeof inst !== 'object') return false;
    // Strictly reject WebGL contexts, PIXI renderers, DOM elements, and canvases
    if (inst.gl || inst._renderer || inst.canvas || inst.webGLVersion || inst.tagName || inst.nodeType) {
      return false;
    }
    // Positively identify genuine Suroi InputManager
    return (
      typeof inst.handleInputEvent === 'function' ||
      ('gameMousePosition' in inst && 'shootOnReleaseAngle' in inst) ||
      (inst.binds && inst.actions && inst.movement)
    );
  }

  // Capture Suroi InputManager instance for zero-latency auto-movement
  let suroiInputManager = (typeof window !== 'undefined' && isRealInputManager(window.__SUROI_INPUT_MANAGER__))
    ? window.__SUROI_INPUT_MANAGER__
    : null;
  function captureInputManager(inst) {
    if (isRealInputManager(inst)) {
      suroiInputManager = inst;
      if (typeof window !== 'undefined') {
        window.__SUROI_INPUT_MANAGER__ = inst;
        window.InputManager = inst;
      }
    }
  }
  function getInputManager() {
    if (suroiInputManager && isRealInputManager(suroiInputManager)) {
      return suroiInputManager;
    }
    const winIm = (typeof window !== 'undefined' && (window.__SUROI_INPUT_MANAGER__ || window.InputManager)) || null;
    if (winIm && isRealInputManager(winIm)) {
      suroiInputManager = winIm;
      return winIm;
    }
    return null;
  }

  // Intercept InputManager instantiation via handleInputEvent.bind(this) without Object.prototype pollution
  try {
    const origBind = Function.prototype.bind;
    Function.prototype.bind = function (thisArg, ...args) {
      if (thisArg && isRealInputManager(thisArg)) {
        captureInputManager(thisArg);
      }
      return origBind.apply(this, [thisArg, ...args]);
    };
  } catch (_) {}

  // Hook GameConsole capture
  let origGameConsole = window.GameConsole;
  Object.defineProperty(window, 'GameConsole', {
    set(gc) {
      origGameConsole = gc;
      window.__SUROI_GAMECONSOLE__ = gc;
    },
    get() {
      return origGameConsole;
    },
    configurable: true
  });

  // ==========================================================
  // MODULE: src/math/geometry.js
  // ==========================================================
  /**
   * Pure Geometric & Vector Math Utilities
   */
  const TWO_PI = Math.PI * 2;
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }
  function normalizeAngle(a) {
    while (a > Math.PI) a -= TWO_PI;
    while (a < -Math.PI) a += TWO_PI;
    return a;
  }
  function getLineCircleIntersection(p1, p2, center, radius) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return null;

    const fx = p1.x - center.x;
    const fy = p1.y - center.y;

    const a = lenSq;
    const b = 2 * (fx * dx + fy * dy);
    const c = (fx * fx + fy * fy) - radius * radius;

    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;

    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / (2 * a);
    const t2 = (-b + sqrtDisc) / (2 * a);

    if (t1 >= 0 && t1 <= 1) {
      return { x: p1.x + t1 * dx, y: p1.y + t1 * dy };
    }
    if (t2 >= 0 && t2 <= 1) {
      return { x: p1.x + t2 * dx, y: p1.y + t2 * dy };
    }
    return null;
  }
  function getLineAABBIntersection(p1, p2, min, max) {
    let tmin = 0;
    let tmax = 1;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const p = [-dx, dx, -dy, dy];
    const q = [p1.x - min.x, max.x - p1.x, p1.y - min.y, max.y - p1.y];

    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return null;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > tmax) return null;
          if (t > tmin) tmin = t;
        } else {
          if (t < tmin) return null;
          if (t > tmax) tmax = t;
        }
      }
    }
    if (tmin <= tmax && tmin >= 0 && tmin <= 1) {
      return { x: p1.x + tmin * dx, y: p1.y + tmin * dy };
    }
    return null;
  }
  function doSegmentsIntersect(p1, p2, p3, p4) {
    if (!p1 || !p2 || !p3 || !p4) return false;
    function ccw(a, b, c) {
      return (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
    }
    return (ccw(p1, p3, p4) !== ccw(p2, p3, p4)) && (ccw(p1, p2, p3) !== ccw(p1, p2, p4));
  }

  // ==========================================================
  // MODULE: src/math/hitboxes.js
  // ==========================================================
  /**
   * Suroi Hitbox Extraction & Ray Intersection Engine
   */
  function getObstacleHitbox(obs) {
    if (!obs) return null;
    if (obs.door && obs.door.hitbox) return obs.door.hitbox;
    if (obs.hitbox) return obs.hitbox;
    if (obs.definition && obs.definition.hitbox && obs.position) {
      const scale = typeof obs.scale === 'number' ? obs.scale : (typeof obs.definition.scale === 'number' ? obs.definition.scale : 1);
      const orientation = obs.orientation || 0;
      const px = obs.position.x;
      const py = obs.position.y;
      const cached = obs._suroiHbCache;
      if (cached && cached.x === px && cached.y === py && cached.scale === scale && cached.ori === orientation) {
        return cached.hb;
      }
      if (typeof obs.definition.hitbox.transform === 'function') {
        try {
          const transformed = obs.definition.hitbox.transform(obs.position, scale, orientation);
          if (transformed) {
            obs._suroiHbCache = { x: px, y: py, scale, ori: orientation, hb: transformed };
            return transformed;
          }
        } catch (_) {}
      }
    }
    return null;
  }
  function checkHitboxLineIntersection(hitbox, pStart, pEnd, fallbackPos, fallbackScale = 1) {
    if (!hitbox) {
      if (fallbackPos) {
        const radius = fallbackScale * 2.2;
        const pt = getLineCircleIntersection(pStart, pEnd, fallbackPos, radius);
        if (pt) {
          const nx = pt.x - fallbackPos.x;
          const ny = pt.y - fallbackPos.y;
          const nl = Math.hypot(nx, ny) || 1;
          return { point: pt, normal: { x: nx / nl, y: ny / nl } };
        }
      }
      return null;
    }

    try {
      if (typeof hitbox.intersectsLine === 'function') {
        const res = hitbox.intersectsLine(pStart, pEnd);
        if (res) {
          const pt = res.point ? res.point : res;
          let nm = res.normal ? res.normal : null;
          if (!nm && fallbackPos) {
            const nx = pt.x - fallbackPos.x;
            const ny = pt.y - fallbackPos.y;
            const nl = Math.hypot(nx, ny) || 1;
            nm = { x: nx / nl, y: ny / nl };
          }
          return { point: pt, normal: nm };
        }
        return null;
      }

      if (Array.isArray(hitbox.hitboxes)) {
        let nearest = null;
        let minDist = Infinity;
        for (const sub of hitbox.hitboxes) {
          const subHit = checkHitboxLineIntersection(sub, pStart, pEnd, fallbackPos, fallbackScale);
          if (subHit && subHit.point) {
            const d = Math.hypot(subHit.point.x - pStart.x, subHit.point.y - pStart.y);
            if (d < minDist) {
              minDist = d;
              nearest = subHit;
            }
          }
        }
        return nearest;
      }

      if (hitbox.type === 0 || typeof hitbox.radius === 'number') {
        const center = hitbox.position || fallbackPos;
        const radius = typeof hitbox.radius === 'number' ? hitbox.radius : fallbackScale * 2.2;
        const pt = getLineCircleIntersection(pStart, pEnd, center, radius);
        if (pt) {
          const nx = pt.x - center.x;
          const ny = pt.y - center.y;
          const nl = Math.hypot(nx, ny) || 1;
          return { point: pt, normal: { x: nx / nl, y: ny / nl } };
        }
        return null;
      }

      if (hitbox.type === 1 || (hitbox.min && hitbox.max)) {
        const pt = getLineAABBIntersection(pStart, pEnd, hitbox.min, hitbox.max);
        if (pt) {
          const cx = (hitbox.min.x + hitbox.max.x) * 0.5;
          const cy = (hitbox.min.y + hitbox.max.y) * 0.5;
          const hw = Math.max(0.01, (hitbox.max.x - hitbox.min.x) * 0.5);
          const hh = Math.max(0.01, (hitbox.max.y - hitbox.min.y) * 0.5);
          const dx = (pt.x - cx) / hw;
          const dy = (pt.y - cy) / hh;
          const normal = Math.abs(dx) > Math.abs(dy)
            ? { x: dx > 0 ? 1 : -1, y: 0 }
            : { x: 0, y: dy > 0 ? 1 : -1 };
          return { point: pt, normal };
        }
        return null;
      }
    } catch (_) {}

    return null;
  }

  // ==========================================================
  // MODULE: src/config/config.js
  // ==========================================================
  /**
   * Configuration Manager & Persistence Engine
   */
  const CONFIG_STORAGE_KEY = 'suroi_ff_aim_config';
  const defaultConfig = {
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
  const config = Object.assign({}, defaultConfig);

  /**
   * Mutually exclusive combat modes: only ONE of gunAimAssist / autoFire / fullAssist / allAutomatic may be on.
   * mode: 'gunAimAssist' | 'autoFire' | 'fullAssist' | 'allAutomatic' | 'none'
   */
  function setCombatMode(mode) {
    config.gunAimAssist = mode === 'gunAimAssist';
    config.autoFire = mode === 'autoFire';
    config.fullAssist = mode === 'fullAssist';
    config.allAutomatic = mode === 'allAutomatic';
    config.enabled = true;
  }
  function saveConfig() {
    try {
      config.enabled = true;
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch (_) {}
  }
  function loadConfig() {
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

  // ==========================================================
  // MODULE: src/core/state.js
  // ==========================================================
  /**
   * Central State Store (Single Source of Truth)
   */
  const state = {
    activeSocket: null,
    isAiming: false,
    isMouseDown: false,
    mouseX: typeof window !== 'undefined' ? window.innerWidth / 2 : 0,
    mouseY: typeof window !== 'undefined' ? window.innerHeight / 2 : 0,
    rawAimAngle: 0,
    assistedAngle: 0,
    hasTarget: false,
    hasPreviousTarget: false,
    wasAimAssisting: false,        // True only while actively aiming at an enemy inside assist zone
    isReturningToMouse: false,     // True during smooth progressive return to mouse
    lockedTarget: null,
    localPlayer: null,
    localWorldVel: { vx: 0, vy: 0 },
    lastPointerAngle: 0,
    lastPointerAngleTime: 0,
    humanAngularVelocity: 0,       // Current human mouse angular sweep velocity in rad/s
    smoothAimAngle: 0,            // Interpolated aim angle transitioning towards target
    currentAimVelocity: 0,        // Active rotational velocity rotating towards target in rad/s
    isAimLocked: false,           // True once crosshair firmly pins target ("ghim tâm")
    lastAimUpdateTime: 0,         // Timestamp of last aim smoothing update
    activeWeaponName: 'None',
    activeWeaponSpeed: 260,
    hookedContainerRotation: null,
    mapObjectsContainer: null,
    mapRadarGraphics: null,
    pillDirectionElem: null,
    pillArrowElem: null,
    pillDistElem: null,
    bulletTrajectory: {
      hasObstacle: false,
      hitPointWorld: null,
      hitPointScreen: null,
      hitDistWorld: 0,
      obstacle: null,
      rayStartScreen: null,
      rayEndScreen: null,
      targetBlocked: false,
      reflectedRays: [],
      isReflectiveHit: false
    },
    isCeaseFireActive: false,
    ricochetSolution: null,
    isAimingAtRicochet: false,
    enemies: [], // Array of target enemy objects
    autoFireActive: false,
    autoFireTarget: null,
    autoFireHitZone: null,
    autoFireTrackingSector: null,  // Yellow tactical tracking sector { origin, aimAngle, halfFov, range, leftRayEnd, rightRayEnd, hasTargetInTracking }
    autoFireShadows: [],          // Predicted future shadow positions { enemy, shadowScreenX, shadowScreenY, shadowRadiusScreen, shadowWorldX, shadowWorldY, hasLead, isInsideTracking, isMatched }
    fullAssistLines: [],          // Full Assist: bullet line to every scanned enemy { enemy, player, angle, start, target, end, dist, inRange, blocked, clear }
    fullAssistTarget: null,       // Full Assist: enemy currently being rotated to / fired at
    fullAssistLine: null,
    fullAssistFiring: false,
    lastUserMouseMoveTime: 0,     // Timestamp of last real (non-synthetic) mouse movement by the user
    lastUserKeyMoveTime: 0,       // Timestamp of last manual WASD/Arrow key press by the user
    allAutoModeLabel: 'IDLE',
    allAutoGoalPos: null,
    allAutoGoalLabel: '',
    allAutoAimTarget: null,       // { angle, isRicochet, dist, key, enemy, player } | null
    allAutoLastAimKey: null,
    allAutoTargetObs: null,
    allAutoCoverPos: null,
    allAutoPathPoints: [],        // Planned A* path waypoints in world coords
    allAutoTourStops: [],         // Ordered multi-goal short-horizon stops [{ pos, label, priority, cat, isAnchor, index }]
    allAutoBypassObstacles: false,
    lastSense: null,              // Cached snapshot from aiReadSelfSense for visual overlays (avoids redundant reads)
    enemyGunSights: [],           // Simulated enemy firearm sight rays, obstacle hits & ricochets
    autoEvadeActive: false,       // True when enemy bullet path threatens simulated future self position
    autoEvadeVector: null,        // Normalized { x, y } perpendicular evasion direction vector
    autoEvadeFuturePos: null,     // Simulated future self position { x, y } at closest bullet approach
    autoEvadeThreat: null,        // Primary threatening ray metadata for visuals & anti-cancellation
    dualAltFire: false,
    lastActiveWeaponId: null
  };

  // ==========================================================
  // MODULE: src/data/weapons.js
  // ==========================================================
  /**
   * Weapon Classification & Ballistics Database
   */
  const GUN_BALLISTICS = {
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
  function isThrowableItem(item) {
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
  function isMeleeWeapon(player) {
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
  function getActiveWeaponData(player) {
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
  const GUN_DAMAGES = {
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
  const MELEE_DAMAGES = {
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
  const THROWABLE_DEFINITIONS = {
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
  const EXPLOSION_DAMAGES = {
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
  const HELMET_REDUCTIONS = {
    0: 0.00,
    1: 0.10,
    2: 0.15,
    3: 0.20,
    4: 0.25
  };
  const VEST_REDUCTIONS = {
    0: 0.00,
    1: 0.20,
    2: 0.35,
    3: 0.45,
    4: 0.35,
    5: 0.20,  // Werewolf fur
    99: 0.72  // Developer vest
  };
  function getGunDamageData(gunId) {
    if (!gunId) return { damage: 12.0, bulletCount: 1 };
    const cleanId = String(gunId).toLowerCase().replace(/[^a-z0-9_]/g, '');
    return GUN_DAMAGES[cleanId] || { damage: 12.0, bulletCount: 1 };
  }
  function getMeleeDamageData(meleeId) {
    if (!meleeId) return 20.0;
    const cleanId = String(meleeId).toLowerCase().replace(/[^a-z0-9_]/g, '');
    return MELEE_DAMAGES[cleanId] || 20.0;
  }
  function getExplosionDamageData(explosionId) {
    if (!explosionId) return { damage: 100, min: 8, max: 25 };
    const cleanId = String(explosionId).toLowerCase().replace(/[^a-z0-9_]/g, '');
    return EXPLOSION_DAMAGES[cleanId] || { damage: 100, min: 8, max: 25 };
  }
  function getThrowableMeta(defOrId) {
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
  function calculateNetDamage(baseDamage, attacker, target, hitType = 'bullet', extraMultiplier = 1.0) {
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

  // ==========================================================
  // MODULE: src/core/hooks.js
  // ==========================================================
  /**
   * Suroi Entity Interceptor, ObjectPool & Native PIXI Scene Graph Hooks
   */
  const playerRegistry = new Set();
  const projectileRegistry = new Map();
  let ContainerProto = null;
  const floatingCombatTexts = [];
  const obstacleRegistry = (typeof window !== 'undefined' && (window.__SUROI_AIM_OBSTACLES__ || window.__SUROI_SHARED_OBSTACLES__)) || new Set();
  const lootRegistry = (typeof window !== 'undefined' && window.__SUROI_AIM_LOOTS__) || new Set();
  const buildingRegistry = (typeof window !== 'undefined' && window.__SUROI_AIM_BUILDINGS__) || new Set();
  if (typeof window !== 'undefined') {
    window.__SUROI_SHARED_OBSTACLES__ = obstacleRegistry;
    window.__SUROI_AIM_OBSTACLES__ = obstacleRegistry;
    window.__SUROI_AIM_LOOTS__ = lootRegistry;
    window.__SUROI_AIM_BUILDINGS__ = buildingRegistry;
  }
  const playerDamageMap = new Map();
  let lastHitBullet = null;
  let lastHitTarget = null;
  let lastHitTime = 0;
  function getLocalPlayerID() {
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
  function getPlayerDamageRecord(target) {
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
  function getPlayerDamageData(player) {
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
  const getPlayerHealthData = getPlayerDamageData;
  function applyDamageToPlayer(target, netDamage, shieldDamage, isShieldHit, hitPos, hitType, isOurHit = true) {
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
  function handleBulletCollisions(bullet, collisions) {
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
  function handlePlayerHitEffect(targetPlayer, position, angle, sound) {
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
  function handlePlayerPlayAnimation(player, anim) {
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
  function handleExplosionEvent(exp) {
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
  function hookBulletPrototypes(bullet) {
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
  function hookBulletsCollection(bulletsSet) {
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
  function hookGameInstance(game) {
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
  function registerPlayerInstance(playerObj) {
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
  function registerObstacleInstance(inst) {
    if (!inst || typeof inst !== 'object') return;
    if (inst.isLoot || inst.isPlayer || inst.isProjectile || inst.type === 0 || inst.type === 3 || inst.type === 7) return;
    if (!obstacleRegistry.has(inst)) {
      obstacleRegistry.add(inst);
    }
    if (inst.container && typeof inst.container === 'object') {
      try { inst.container._ownerObject = inst; } catch (_) {}
    }
  }
  function registerLootInstance(inst) {
    if (inst && typeof inst === 'object' && !inst.destroyed && !inst.dead) {
      if (!lootRegistry.has(inst)) {
        lootRegistry.add(inst);
      }
      if (inst.container && typeof inst.container === 'object') {
        try { inst.container._ownerObject = inst; } catch (_) {}
      }
    }
  }
  function registerBuildingInstance(inst) {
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
  function registerProjectileInstance(inst) {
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
  function hookContainerPrototype(proto) {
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
  function findNativeRotationDescriptor(obj) {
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
  function setNativeContainerRotation(container, angle) {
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
  function bindLocalPlayerRotation(container) {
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

  // ==========================================================
  // MODULE: src/core/websocket.js
  // ==========================================================
  /**
   * WebSocket Outgoing Packet Interceptor (InputPacket Angle & Cease-Fire)
   */
  const OriginalWebSocket = window.WebSocket;
  function modifyOutgoingInputPacket(buffer) {
    const view = new DataView(buffer);
    const packetType = view.getUint8(0);
    if (packetType !== 1) return; // 1 = InputPacket

    const pingSeq = view.getUint8(1);
    if ((pingSeq & 128) !== 0) return; // ping seq only

    let flags = view.getUint8(2);
    const isMobile = (flags & (1 << 4)) !== 0;
    const isTurning = (flags & (1 << 6)) !== 0;

    const im = getInputManager();

    const fragApi = window.__SUROI_FRAG_ASSIST_API__;
    const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (im && isThrowableItem(im.item));

    // STRICT GRENADE LAW: ONLY override angle/force if mouse has locked on a target (hovered yellow zone at least once)
    const isFragTargetLocked = !!(fragApi && fragApi.fragState && (
      fragApi.fragState.hasLockedTarget ||
      fragApi.fragState.targetEnemy ||
      (performance.now() < fragApi.fragState.throwLockEndTime && fragApi.fragState.wasMaxSpeedThrow)
    ));

    const isFragActive = isHoldingThrowable && fragApi && fragApi.fragState && (
      fragApi.fragState.isCooking ||
      (fragApi.fragState.throwLockEndTime && performance.now() < fragApi.fragState.throwLockEndTime) ||
      fragApi.fragState.pendingRelease
    );

    // Auto Cease-Fire on Obstacle: Suppress attacking if target is obstructed (bypass if intentionally doing ricochet trickshot)
    const isGun = state.localPlayer && !isMeleeWeapon(state.localPlayer) && !isHoldingThrowable;
    const isTargetBlocked = (state.hasTarget || state.lockedTarget) && state.bulletTrajectory && state.bulletTrajectory.targetBlocked;
    const shouldCeaseFire = config.autoCeaseFire && isGun && !state.isAimingAtRicochet && !state.allAutoBypassObstacles && isTargetBlocked;

    state.isCeaseFireActive = shouldCeaseFire;

    if (shouldCeaseFire) {
      // Clear attacking bit (bit 7 = 128) so weapon does not fire into the obstacle
      flags = flags & ~128;
      view.setUint8(2, flags);
      // Do NOT clear im.attacking if player is actively holding down the mouse button (isMouseDown),
      // ensuring that when exiting behind an obstacle, full-auto / continuous fire resumes without manual re-click!
      if (im && 'attacking' in im && !state.isMouseDown) {
        im.attacking = false;
      }
    } else if (state.isMouseDown && isGun && !isFragActive) {
      // Player is holding down mouse (e.g. continuous spray with SMG / rifle) and target path is clear:
      // Ensure weapon continues firing seamlessly without requiring the player to release and click again
      flags = flags | 128;
      view.setUint8(2, flags);
      if (im && 'attacking' in im) {
        im.attacking = true;
      }
    } else if (state.autoFireActive) {
      if (im && !im.attacking && !state.isMouseDown) {
        // Allow clean release for semi-auto / single-fire weapons so server registers subsequent clicks
        flags = flags & ~128;
      } else {
        // Set attacking bit (bit 7 = 128) when auto-fire is actively discharging weapon
        flags = flags | 128;
      }
      view.setUint8(2, flags);
    }

    const rotationOffset = isMobile ? 5 : 3;
    if (buffer.byteLength < rotationOffset + 2) return;

    const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
    const isMeleePursuing = meleeApi && meleeApi.isPursuing && typeof meleeApi.optimalMeleeAngle === 'number';

    if (isFragActive && fragApi) {
      if (fragApi.fragState.pendingRelease) {
        // Clear attacking bit (bit 7) so grenade releases cleanly on server
        flags = flags & ~128;
        view.setUint8(2, flags);
        fragApi.fragState.pendingRelease = false;
        if (im && 'attacking' in im) {
          im.attacking = false;
        }
      }

      // ONLY OVERWRITE ROTATION AND FORCE IF A TARGET HAS ACTUALLY BEEN LOCKED!
      // If not locked, do NOT touch rotation or distance (100% authentic in-game default throw)!
      if (isFragTargetLocked && isTurning && typeof fragApi.fragState.optimalAimAngle === 'number') {
        const assistedNormalized = normalizeAngle(fragApi.fragState.optimalAimAngle);
        const assistedVal = Math.round((assistedNormalized / TWO_PI + 0.5) * 65535);
        view.setUint16(rotationOffset, assistedVal, false); // big-endian

        const distOffset = rotationOffset + 2;
        if (buffer.byteLength >= distOffset + 2) {
          // 128 distanceToMouse = 32768 (0x8000) max throw force
          view.setUint16(distOffset, 0x8000, false);
        }
      }
    } else if ((((config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse)) || isMeleePursuing) && isTurning) {
      // Overwrite aim rotation with assisted target angle or optimal melee angle
      const finalAngle = isMeleePursuing ? meleeApi.optimalMeleeAngle : state.assistedAngle;
      const assistedNormalized = normalizeAngle(finalAngle);
      const assistedVal = Math.round((assistedNormalized / TWO_PI + 0.5) * 65535);
      view.setUint16(rotationOffset, assistedVal, false); // big-endian
    }
  }

  window.WebSocket = class extends OriginalWebSocket {
    constructor(...args) {
      super(...args);
      state.activeSocket = this;

      this.addEventListener('close', () => {
        if (state.activeSocket === this) state.activeSocket = null;
      });

      const origSend = this.send.bind(this);
      this.send = function (data) {
        if (config.enabled && data instanceof ArrayBuffer && data.byteLength >= 3) {
          try {
            modifyOutgoingInputPacket(data);
          } catch (_) {}
        }
        return origSend(data);
      };
    }
  };

  // ==========================================================
  // MODULE: src/core/kinematics.js
  // ==========================================================
  /**
   * Pure World Kinematics & Velocity Measurement (WASD + EMA Filter)
   */
  function getPlayerWorldPosition(player) {
    if (!player) return null;
    // Prefer smoothly interpolated container position (60 FPS rendering coordinates)
    if (player.container && player.container.position && typeof player.container.position.x === 'number' && !isNaN(player.container.position.x)) {
      return {
        x: player.container.position.x / 20,
        y: player.container.position.y / 20
      };
    }
    if (player.position && typeof player.position.x === 'number' && !isNaN(player.position.x)) {
      return {
        x: player.position.x,
        y: player.position.y
      };
    }
    return null;
  }
  const movementKeys = {
    up: false,
    down: false,
    left: false,
    right: false
  };
  function isMovementKey(e) {
    const k = e.key ? e.key.toLowerCase() : '';
    const code = e.code || '';
    if (k === 'w' || code === 'KeyW' || k === 'arrowup') return 'up';
    if (k === 's' || code === 'KeyS' || k === 'arrowdown') return 'down';
    if (k === 'a' || code === 'KeyA' || k === 'arrowleft') return 'left';
    if (k === 'd' || code === 'KeyD' || k === 'arrowright') return 'right';
    return null;
  }
  const trackedWorldVelocities = new Map(); // id -> { vx, vy, lastX, lastY, lastTime }
  function getEntityKey(player) {
    if (!player) return null;
    return player.id !== undefined ? player.id : (player.definition?.idString || player);
  }
  function updateEntityVelocity(id, worldPos, now) {
    const prev = trackedWorldVelocities.get(id);
    if (!prev) {
      trackedWorldVelocities.set(id, {
        vx: 0,
        vy: 0,
        lastX: worldPos.x,
        lastY: worldPos.y,
        lastTime: now
      });
      return { vx: 0, vy: 0 };
    }

    const dt = (now - prev.lastTime) / 1000;
    if (dt < 0.005 || dt > 0.35) {
      prev.lastX = worldPos.x;
      prev.lastY = worldPos.y;
      prev.lastTime = now;
      return { vx: prev.vx, vy: prev.vy };
    }

    const rawVx = (worldPos.x - prev.lastX) / dt;
    const rawVy = (worldPos.y - prev.lastY) / dt;

    // Filter anomalous velocity spikes (e.g. teleport or respawn)
    const rawSpeed = Math.hypot(rawVx, rawVy);
    let clampedVx = rawVx;
    let clampedVy = rawVy;
    if (rawSpeed > 40) {
      const scale = 40 / rawSpeed;
      clampedVx *= scale;
      clampedVy *= scale;
    }

    // Exponential Moving Average filter (alpha = 0.65)
    let vx = prev.vx * 0.35 + clampedVx * 0.65;
    let vy = prev.vy * 0.35 + clampedVy * 0.65;

    // Nullify near-zero micro-jitter when stationary
    if (Math.hypot(vx, vy) < 0.8) {
      vx = 0;
      vy = 0;
    }

    prev.vx = vx;
    prev.vy = vy;
    prev.lastX = worldPos.x;
    prev.lastY = worldPos.y;
    prev.lastTime = now;

    return { vx, vy };
  }
  function getLocalPlayerVelocity(localPlayer, localWorldPos, now) {
    let ix = (movementKeys.right ? 1 : 0) - (movementKeys.left ? 1 : 0);
    let iy = (movementKeys.down ? 1 : 0) - (movementKeys.up ? 1 : 0);

    if (ix === 0 && iy === 0 && window.InputManager && window.InputManager.movement) {
      const m = window.InputManager.movement;
      ix = (m.right ? 1 : 0) - (m.left ? 1 : 0);
      iy = (m.down ? 1 : 0) - (m.up ? 1 : 0);
    }

    if (ix !== 0 || iy !== 0) {
      if (ix !== 0 && iy !== 0) {
        ix *= Math.SQRT1_2;
        iy *= Math.SQRT1_2;
      }

      // Base player speed in Suroi is 0.03 units/ms = 30 world units/sec
      let speed = 30.0;

      if (localPlayer && localPlayer.activeItem) {
        const item = localPlayer.activeItem;
        const speedMod = item.speedMultiplier ?? (item.definition && item.definition.speedMultiplier);
        if (typeof speedMod === 'number' && speedMod > 0) {
          speed *= speedMod;
        }
      }

      if (localPlayer && typeof localPlayer.adrenaline === 'number' && localPlayer.adrenaline > 0) {
        const adrenBoost = 1.0 + Math.min(0.15, (localPlayer.adrenaline / 100) * 0.15);
        speed *= adrenBoost;
      }

      return { vx: ix * speed, vy: iy * speed };
    }

    return updateEntityVelocity('__local__', localWorldPos, now);
  }

  // ==========================================================
  // MODULE: src/core/obstacles.js
  // ==========================================================
  /**
   * Obstacle Registry & Bullet Obstacle Collision Engine
   */
  function isObstacleBulletBlock(obs) {
    if (!obs || obs.dead || obs.destroyed) return false;
    if (obs.definition) {
      if (obs.definition.noCollisions || obs.definition.noBulletCollision || obs.definition.isStair) return false;
      if (obs.definition.idString === 'dummy') return false;
    }
    return true;
  }
  function canReflectBullets(obs) {
    if (!obs || obs.dead || obs.destroyed) return false;
    if (obs.reflectBullets === true) return true;
    if (obs.definition) {
      return obs.definition.reflectBullets === true;
    }
    const mat = obs.material || '';
    if (mat === 'metal_light' || mat === 'metal_heavy' || mat === 'iron' || mat === 'appliance') return true;
    const id = (obs.idString || obs.typeString || '').toLowerCase();
    if (id.includes('metal') || id.includes('container') || id.includes('iron') || id.includes('steel') ||
        id.includes('safe') || id.includes('fridge') || id.includes('silo') || id.includes('warehouse') ||
        id.includes('humvee') || id.includes('train') || id.includes('garage') || id.includes('reinforced') ||
        id.includes('decayed_bridge') || id.includes('toolbox') || id.includes('buoy') || id.includes('barrier')) {
      return true;
    }
    return false;
  }
  function isUnbreakableObstacle(obs) {
    if (!obs || obs.destroyed || obs.isBuilding || obs.type === 4) return true;
    if (obs.isLoot || obs.isPlayer || obs.isProjectile || obs.type === 0 || obs.type === 3 || obs.type === 7) return true;
    const def = obs.definition;
    if (def) {
      // Windows cannot be walked through even when broken (unless AdvancedAthletics perk)
      if (def.indestructible || def.noCollisions || def.isStair || def.explosion || def.isWindow) return true;
    }
    if (obs.dead) return true;
    if (obs.isDoor && obs.door?.locked) return true;
    return false;
  }
  function canMeleeBreakObstacle(obs, meleeInfo) {
    if (isUnbreakableObstacle(obs)) return false;
    // Strictly only real Suroi Obstacles (never Loot, Players, Projectiles, or generic objects)
    if (!obs.isObstacle && obs.type !== 1) return false;
    const def = obs.definition;
    if (!def) return false;

    const hasPiercing = !!(meleeInfo && meleeInfo.hasPiercing);
    const maxHardness = (meleeInfo && typeof meleeInfo.maxHardness === 'number') ? meleeInfo.maxHardness : undefined;

    if (def.impenetrable === true) {
      if (!hasPiercing) return false;
      if (typeof def.hardness === 'number' && (maxHardness === undefined || def.hardness > maxHardness)) {
        return false;
      }
    }

    if (typeof def.hardness === 'number' && def.hardness > 0) {
      if (maxHardness !== undefined && def.hardness > maxHardness && !hasPiercing) return false;
      if (def.material === 'stone' && (obs.health ?? def.health ?? 100) >= 180 && !meleeInfo?.stonePiercing && !hasPiercing) {
        return false;
      }
    }

    return true;
  }

  function obsClosestPointOnSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-9) return { x: ax, y: ay };
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return { x: ax + t * dx, y: ay + t * dy };
  }

  function obsClosestPointOnHitbox(hitbox, fromPos, fallbackPos, fallbackScale = 1) {
    if (!hitbox || !fromPos) {
      if (fallbackPos && fromPos) {
        const r = fallbackScale * 2.0;
        const dx = fromPos.x - fallbackPos.x;
        const dy = fromPos.y - fallbackPos.y;
        const d = Math.hypot(dx, dy);
        if (d <= r) return { x: fromPos.x, y: fromPos.y, dist: 0 };
        return { x: fallbackPos.x + (dx / d) * r, y: fallbackPos.y + (dy / d) * r, dist: d - r };
      }
      return null;
    }

    if (Array.isArray(hitbox.hitboxes)) {
      let best = null;
      for (const sub of hitbox.hitboxes) {
        const res = obsClosestPointOnHitbox(sub, fromPos, fallbackPos, fallbackScale);
        if (res && (!best || res.dist < best.dist)) best = res;
      }
      if (best) return best;
    }

    if (hitbox.type === 0 || (typeof hitbox.radius === 'number' && !hitbox.min)) {
      const center = hitbox.position || fallbackPos;
      const r = typeof hitbox.radius === 'number' ? hitbox.radius : fallbackScale * 2.0;
      if (center) {
        const dx = fromPos.x - center.x;
        const dy = fromPos.y - center.y;
        const d = Math.hypot(dx, dy);
        if (d <= r) return { x: fromPos.x, y: fromPos.y, dist: 0 };
        return { x: center.x + (dx / d) * r, y: center.y + (dy / d) * r, dist: d - r };
      }
    }

    if (hitbox.min && hitbox.max) {
      const minX = Math.min(hitbox.min.x, hitbox.max.x);
      const maxX = Math.max(hitbox.min.x, hitbox.max.x);
      const minY = Math.min(hitbox.min.y, hitbox.max.y);
      const maxY = Math.max(hitbox.min.y, hitbox.max.y);
      const cx = Math.max(minX, Math.min(maxX, fromPos.x));
      const cy = Math.max(minY, Math.min(maxY, fromPos.y));
      return { x: cx, y: cy, dist: Math.hypot(cx - fromPos.x, cy - fromPos.y) };
    }

    if (Array.isArray(hitbox.points) && hitbox.points.length >= 2) {
      const pts = hitbox.points;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x, yi = pts[i].y;
        const xj = pts[j].x, yj = pts[j].y;
        if (((yi > fromPos.y) !== (yj > fromPos.y)) &&
            (fromPos.x < (xj - xi) * (fromPos.y - yi) / (yj - yi + 1e-12) + xi)) {
          inside = !inside;
        }
      }
      if (inside) return { x: fromPos.x, y: fromPos.y, dist: 0 };

      let bestPt = null;
      let bestD = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const pt = obsClosestPointOnSegment(fromPos.x, fromPos.y, a.x, a.y, b.x, b.y);
        const d = Math.hypot(pt.x - fromPos.x, pt.y - fromPos.y);
        if (d < bestD) {
          bestD = d;
          bestPt = pt;
        }
      }
      if (bestPt) return { x: bestPt.x, y: bestPt.y, dist: bestD };
    }

    if (typeof hitbox.toRectangle === 'function') {
      try {
        const r = hitbox.toRectangle();
        if (r && r.min && r.max) {
          return obsClosestPointOnHitbox(r, fromPos, fallbackPos, fallbackScale);
        }
      } catch (_) {}
    }

    if (fallbackPos) {
      const r = fallbackScale * 2.0;
      const dx = fromPos.x - fallbackPos.x;
      const dy = fromPos.y - fallbackPos.y;
      const d = Math.hypot(dx, dy);
      if (d <= r) return { x: fromPos.x, y: fromPos.y, dist: 0 };
      return { x: fallbackPos.x + (dx / d) * r, y: fallbackPos.y + (dy / d) * r, dist: d - r };
    }
    return null;
  }
  function getClosestPointOnObstacle(obs, fromPos) {
    if (!obs || !fromPos) return null;
    const pos = obs.position || (obs.container?.position ? { x: obs.container.position.x / 20, y: obs.container.position.y / 20 } : null);
    const scale = typeof obs.scale === 'number' ? obs.scale : (typeof obs.definition?.scale === 'number' ? obs.definition.scale : 1);
    const hb = getObstacleHitbox(obs);
    const res = obsClosestPointOnHitbox(hb, fromPos, pos, scale);
    if (res) return res;
    if (pos) return { x: pos.x, y: pos.y, dist: Math.hypot(pos.x - fromPos.x, pos.y - fromPos.y) };
    return null;
  }
  function isObstacleOnSameLayer(obs, playerLayer) {
    if (obs.layer === undefined || playerLayer === undefined) return true;
    if (obs.layer === playerLayer) return true;
    if (obs.definition) {
      if (obs.definition.isStair) return Math.abs(obs.layer - playerLayer) <= 1;
      if (obs.definition.collideWithLayers === 0) return true; // Layers.All
      if (obs.definition.collideWithLayers === 1) return Math.abs(obs.layer - playerLayer) <= 1; // Layers.Adjacent
    }
    return false;
  }

  const OBS_LIST_TTL_MS = 12;
  const OBS_SCENE_SCAN_MS = 400;
  let obsCachedList = null;
  let obsCachedAt = 0;
  let obsCachedPlayer = null;
  let obsSceneOwners = [];
  let obsLastSceneScanAt = 0;
  function getObstaclesList() {
    const now = performance.now();
    const curPlayer = state.localPlayer || null;
    if (obsCachedList && obsCachedPlayer === curPlayer && (now - obsCachedAt) < OBS_LIST_TTL_MS) {
      return obsCachedList;
    }

    const list = [];
    const seen = new Set();

    function add(obs) {
      if (!obs || seen.has(obs)) return;
      if (obs.destroyed) return;
      // Broken windows (obs.dead === true && def.isWindow) STILL block player movement!
      // Bullets ignore them via isObstacleBulletBlock(obs) which checks obs.dead.
      if (obs.dead && !obs.definition?.isWindow) return;
      if (obs.isLoot || obs.isPlayer || obs.isProjectile || obs.type === 0 || obs.type === 3 || obs.type === 7) return;
      // Never add hitbox-less Buildings (e.g. outhouse, container, small_house) as obstacles — avoids phantom center circles!
      if ((obs.isBuilding || obs.type === 4) && !obs.hitbox) return;
      seen.add(obs);
      list.push(obs);
    }

    // 1. From obstacleRegistry
    for (const obs of obstacleRegistry) {
      if (!obs || obs.destroyed || (obs.dead && !obs.definition?.isWindow)) {
        obstacleRegistry.delete(obs);
        continue;
      }
      add(obs);
    }

    // 2. From ObjectPool singleton if captured
    const pool = window.__SUROI_OBJECT_POOL__ || (window.__SUROI_GAME__ && window.__SUROI_GAME__.objects) || (window.Game && window.Game.objects);
    if (pool && typeof pool.getCategory === 'function') {
      try {
        const obsCat = pool.getCategory(1); // 1 = Obstacle
        if (obsCat) {
          for (const o of obsCat) add(o);
        }
        const bldCat = pool.getCategory(4); // 4 = Building
        if (bldCat) {
          for (const b of bldCat) add(b);
        }
      } catch (_) {}
    }

    // 3. Shared pool from Frag Assist
    if (window.__SUROI_FRAG_ASSIST_OBSTACLES__ && typeof window.__SUROI_FRAG_ASSIST_OBSTACLES__.forEach === 'function') {
      try { window.__SUROI_FRAG_ASSIST_OBSTACLES__.forEach(add); } catch (_) {}
    }

    // 4. Throttled scan of Pixi scene graph from local player container (at most once every 400ms)
    if (curPlayer && curPlayer.container) {
      if (now - obsLastSceneScanAt >= OBS_SCENE_SCAN_MS || obsCachedPlayer !== curPlayer) {
        obsLastSceneScanAt = now;
        const nextSceneOwners = [];
        try {
          const pCont = curPlayer.container;
          const lCont = pCont.parent;
          const cameraCont = lCont ? lCont.parent : null;
          if (cameraCont && Array.isArray(cameraCont.children)) {
            for (const layer of cameraCont.children) {
              if (!layer || !Array.isArray(layer.children)) continue;
              for (const child of layer.children) {
                if (!child) continue;
                const owner = child._ownerObject;
                if (owner && !owner.isLoot && !owner.isPlayer && !owner.isProjectile &&
                    (owner.isObstacle || owner.isBuilding || owner.type === 1 || owner.type === 4)) {
                  nextSceneOwners.push(owner);
                }
              }
            }
          } else if (lCont && Array.isArray(lCont.children)) {
            for (const child of lCont.children) {
              if (!child) continue;
              const owner = child._ownerObject;
              if (owner && !owner.isLoot && !owner.isPlayer && !owner.isProjectile &&
                  (owner.isObstacle || owner.isBuilding || owner.type === 1 || owner.type === 4)) {
                nextSceneOwners.push(owner);
              }
            }
          }
        } catch (_) {}
        obsSceneOwners = nextSceneOwners;
      }
      for (let i = 0; i < obsSceneOwners.length; i++) {
        add(obsSceneOwners[i]);
      }
    }

    obsCachedList = list;
    obsCachedAt = now;
    obsCachedPlayer = curPlayer;
    return list;
  }
  function checkBulletObstacleIntersection(pStart, pEnd, playerLayer = 0, ignoreObs = null) {
    if (!pStart || !pEnd) return null;

    const dx = pEnd.x - pStart.x;
    const dy = pEnd.y - pStart.y;
    const totalDist = Math.hypot(dx, dy);
    if (totalDist < 0.2) return null;

    const obstacles = getObstaclesList();
    let closestHit = null;
    let minHitDist = Infinity;

    // Compute ray bounding box once before the loop
    const minRayX = Math.min(pStart.x, pEnd.x) - 10.0;
    const maxRayX = Math.max(pStart.x, pEnd.x) + 10.0;
    const minRayY = Math.min(pStart.y, pEnd.y) - 10.0;
    const maxRayY = Math.max(pStart.y, pEnd.y) + 10.0;

    for (const obs of obstacles) {
      if (ignoreObs && obs === ignoreObs) continue;
      if (!isObstacleBulletBlock(obs)) continue;
      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;

      const obsPos = obs.position;
      if (!obsPos) continue;

      // Coarse position pre-filter BEFORE getObstacleHitbox() / toRectangle() transforms!
      const isBld = !!(obs.isBuilding || obs.type === 4);
      const coarsePad = isBld ? 95.0 : 18.0;
      if (obsPos.x < minRayX - coarsePad || obsPos.x > maxRayX + coarsePad || obsPos.y < minRayY - coarsePad || obsPos.y > maxRayY + coarsePad) {
        continue;
      }

      const hitbox = getObstacleHitbox(obs);
      const scale = typeof obs.scale === 'number' ? obs.scale : (typeof obs.definition?.scale === 'number' ? obs.definition.scale : 1);

      if (hitbox) {
        if (hitbox.min && hitbox.max) {
          const bMinX = Math.min(hitbox.min.x, hitbox.max.x);
          const bMaxX = Math.max(hitbox.min.x, hitbox.max.x);
          const bMinY = Math.min(hitbox.min.y, hitbox.max.y);
          const bMaxY = Math.max(hitbox.min.y, hitbox.max.y);
          if (bMaxX < minRayX || bMinX > maxRayX || bMaxY < minRayY || bMinY > maxRayY) {
            continue;
          }
        } else if (typeof hitbox.toRectangle === 'function') {
          try {
            const rect = hitbox.toRectangle();
            if (rect && rect.min && rect.max) {
              const bMinX = Math.min(rect.min.x, rect.max.x);
              const bMaxX = Math.max(rect.min.x, rect.max.x);
              const bMinY = Math.min(rect.min.y, rect.max.y);
              const bMaxY = Math.max(rect.min.y, rect.max.y);
              if (bMaxX < minRayX || bMinX > maxRayX || bMaxY < minRayY || bMinY > maxRayY) {
                continue;
              }
            }
          } catch (_) {}
        }
      }

      const hitRes = checkHitboxLineIntersection(hitbox, pStart, pEnd, obsPos, scale);
      if (!hitRes) continue;

      const hitPoint = hitRes.point;
      let hitNormal = hitRes.normal;

      const hitDist = Math.hypot(hitPoint.x - pStart.x, hitPoint.y - pStart.y);
      if (hitDist > 0.05 && hitDist <= totalDist + 0.01) {
        if (hitDist < minHitDist) {
          minHitDist = hitDist;

          if (hitNormal) {
            const dot = (pEnd.x - pStart.x) * hitNormal.x + (pEnd.y - pStart.y) * hitNormal.y;
            if (dot > 0) {
              hitNormal = { x: -hitNormal.x, y: -hitNormal.y };
            }
          } else {
            const nx = pStart.x - hitPoint.x;
            const ny = pStart.y - hitPoint.y;
            const nl = Math.hypot(nx, ny) || 1;
            hitNormal = { x: nx / nl, y: ny / nl };
          }

          closestHit = {
            obstacle: obs,
            point: hitPoint,
            normal: hitNormal,
            dist: hitDist
          };
        }
      }
    }

    return closestHit;
  }

  // ==========================================================
  // MODULE: src/ballistics/intercept.js
  // ==========================================================
  /**
   * True Ballistic Quadratic Intercept Engine with Correct World Kinematics & Calibrated Latency Compensation
   * 
   * In Suroi (as verified from common/src/utils/baseBullet.ts):
   * - Bullets do NOT inherit the player's movement velocity (this.velocity = Vec.scale(this.direction, speed)).
   * - Player velocity only dictates where the player/muzzle spawns on the server after latency transmission.
   * - Once fired, bullets travel purely in the world frame at constant velocity Vb * direction.
   */

  /**
   * Calculates total time from client perception until the bullet spawns on the server:
   * - Ping (half RTT, ~20-35ms)
   * - Server interpolation lag (Game.serverDt = 25ms in Suroi client)
   * - Server tick quantization (40 TPS = 12.5ms average)
   * - Frame update & dispatch delay (~10-15ms)
   */
  function getCalibratedLatency() {
    const game = typeof window !== 'undefined' ? (window.Game || window.__SUROI_GAME__) : null;
    const pingMs = (game?.netGraph?.ping?.last && typeof game.netGraph.ping.last === 'number')
      ? game.netGraph.ping.last
      : 50;
    const serverDtMs = (game?.serverDt && typeof game.serverDt === 'number')
      ? game.serverDt
      : 25;
    // half RTT + server interpolation delay + frame/tick quantization (~75ms - 85ms)
    const totalSec = (pingMs * 0.5 + serverDtMs + 14) / 1000;
    return Math.min(0.14, Math.max(0.065, totalSec));
  }
  function calculateBallisticIntercept(localWorldPos, localWorldVel, enemyWorldPos, enemyWorldVel, weapon) {
    const LATENCY = getCalibratedLatency();

    const Vb = Math.max(80, weapon.speed || 200);  // Bullet speed in world units/sec
    const L = Math.max(1.0, weapon.length || 3.0);  // Barrel length in world units
    const offset = (weapon && typeof weapon.offset === 'number') ? weapon.offset : 0;

    // Estimated positions when bullet spawns on server after network transmission & tick processing
    const spawnLocalX = localWorldPos.x + (localWorldVel?.vx || 0) * LATENCY;
    const spawnLocalY = localWorldPos.y + (localWorldVel?.vy || 0) * LATENCY;

    const spawnEnemyX = enemyWorldPos.x + (enemyWorldVel?.vx || 0) * LATENCY;
    const spawnEnemyY = enemyWorldPos.y + (enemyWorldVel?.vy || 0) * LATENCY;

    // Relative displacement vector from player spawn to enemy spawn: D = enemy_spawn - player_spawn
    const dx = spawnEnemyX - spawnLocalX;
    const dy = spawnEnemyY - spawnLocalY;
    const distSq = dx * dx + dy * dy;
    const dist = Math.sqrt(distSq);

    // In Suroi, bullet does NOT inherit player velocity!
    // Target velocity in world space is purely enemyWorldVel:
    const vEnemyX = enemyWorldVel?.vx || 0;
    const vEnemyY = enemyWorldVel?.vy || 0;
    const enemySpeedSq = vEnemyX * vEnemyX + vEnemyY * vEnemyY;

    // Direct bearing from player to target spawn, with lateral muzzle offset compensation
    const directBearing = Math.atan2(dy, dx);
    let directAimAngle = directBearing;
    if (offset !== 0 && dist > 0.001) {
      const ratio = Math.max(-0.999, Math.min(0.999, offset / dist));
      directAimAngle -= Math.asin(ratio);
    }

    // If enemy speed is negligible (< 0.8 u/s) - target is stationary
    if (enemySpeedSq < 0.64) {
      const effDist = Math.sqrt(Math.max(0, distSq - offset * offset));
      return {
        aimAngle: directAimAngle,
        directAimAngle,
        impactWorldX: spawnEnemyX,
        impactWorldY: spawnEnemyY,
        flightTime: Math.max(0, (effDist - L) / Vb),
        hasLead: false,
        latency: LATENCY,
        spawnLocalX,
        spawnLocalY,
        spawnEnemyX,
        spawnEnemyY
      };
    }

    // Exact Ballistic Quadratic Solution with Lateral Muzzle Offset:
    // ||D + V_enemy * t||^2 = (Vb * t + L)^2 + offset^2
    // (enemySpeedSq - Vb^2) * t^2 + 2 * (D . V_enemy - Vb * L) * t + (distSq - L^2 - offset^2) = 0
    const dot = dx * vEnemyX + dy * vEnemyY;
    const A = enemySpeedSq - Vb * Vb;
    const B = 2 * (dot - Vb * L);
    const C = distSq - L * L - offset * offset;

    const discriminant = B * B - 4 * A * C;
    let flightTime = 0;

    if (discriminant >= 0 && A !== 0) {
      const sqrtDisc = Math.sqrt(discriminant);
      const t = (-B - sqrtDisc) / (2 * A);
      if (t > 0 && t < 3.0) {
        flightTime = t;
      } else {
        const effDist = Math.sqrt(Math.max(0, distSq - offset * offset));
        flightTime = Math.max(0, (effDist - L) / Vb);
      }
    } else {
      const effDist = Math.sqrt(Math.max(0, distSq - offset * offset));
      flightTime = Math.max(0, (effDist - L) / Vb);
    }

    // Aim Vector in world frame: R_aim = D + V_enemy * flightTime
    const rAimX = dx + vEnemyX * flightTime;
    const rAimY = dy + vEnemyY * flightTime;
    const rAimDist = Math.hypot(rAimX, rAimY);

    let aimAngle = Math.atan2(rAimY, rAimX);

    // Muzzle Lateral Offset Compensation:
    // theta = bearing - asin(offset / rAimDist)
    if (offset !== 0 && rAimDist > 0.001) {
      const ratio = Math.max(-0.999, Math.min(0.999, offset / rAimDist));
      aimAngle -= Math.asin(ratio);
    }

    // Predicted world impact coordinates
    const impactWorldX = spawnEnemyX + vEnemyX * flightTime;
    const impactWorldY = spawnEnemyY + vEnemyY * flightTime;

    return {
      aimAngle,
      directAimAngle,
      impactWorldX,
      impactWorldY,
      flightTime,
      hasLead: true,
      latency: LATENCY,
      spawnLocalX,
      spawnLocalY,
      spawnEnemyX,
      spawnEnemyY
    };
  }

  // ==========================================================
  // MODULE: src/ricochet/segments.js
  // ==========================================================
  /**
   * Planar Reflective Wall Segment Extractor
   */
  function getReflectiveWallSegments(obstacles, playerLayer, pMuzzle, maxDist = 42) {
    const segments = [];
    const maxDistSq = maxDist * maxDist;

    for (const obs of obstacles) {
      if (!obs || obs.dead || obs.destroyed) continue;
      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
      if (!canReflectBullets(obs)) continue;

      const obsPos = obs.position;
      if (!obsPos) continue;

      const dShooterSq = (obsPos.x - pMuzzle.x) * (obsPos.x - pMuzzle.x) + (obsPos.y - pMuzzle.y) * (obsPos.y - pMuzzle.y);
      if (dShooterSq > maxDistSq) continue;

      const hitbox = getObstacleHitbox(obs);

      function addBox(min, max) {
        if (!min || !max) return;
        const x1 = Math.min(min.x, max.x);
        const x2 = Math.max(min.x, max.x);
        const y1 = Math.min(min.y, max.y);
        const y2 = Math.max(min.y, max.y);

        if (Math.abs(x2 - x1) < 0.2 || Math.abs(y2 - y1) < 0.2) return;

        // North face (y = max, outward normal [0, 1])
        segments.push({ p1: { x: x1, y: y2 }, p2: { x: x2, y: y2 }, normal: { x: 0, y: 1 }, obstacle: obs });
        // South face (y = min, outward normal [0, -1])
        segments.push({ p1: { x: x2, y: y1 }, p2: { x: x1, y: y1 }, normal: { x: 0, y: -1 }, obstacle: obs });
        // East face (x = max, outward normal [1, 0])
        segments.push({ p1: { x: x2, y: y2 }, p2: { x: x2, y: y1 }, normal: { x: 1, y: 0 }, obstacle: obs });
        // West face (x = min, outward normal [-1, 0])
        segments.push({ p1: { x: x1, y: y1 }, p2: { x: x1, y: y2 }, normal: { x: -1, y: 0 }, obstacle: obs });
      }

      function processHitbox(hb) {
        if (!hb) return;
        if (Array.isArray(hb.hitboxes)) {
          for (const sub of hb.hitboxes) processHitbox(sub);
          return;
        }
        if (Array.isArray(hb.points) && hb.points.length >= 3) {
          const pts = hb.points;
          for (let i = 0; i < pts.length; i++) {
            const next = (i + 1) % pts.length;
            const p1 = pts[i];
            const p2 = pts[next];
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy);
            if (len < 0.3) continue;
            let nx = dy / len;
            let ny = -dx / len;
            const midX = (p1.x + p2.x) * 0.5;
            const midY = (p1.y + p2.y) * 0.5;
            if ((midX - obsPos.x) * nx + (midY - obsPos.y) * ny < 0) {
              nx = -nx;
              ny = -ny;
            }
            segments.push({ p1, p2, normal: { x: nx, y: ny }, obstacle: obs });
          }
          return;
        }
        if (hb.min && hb.max) {
          addBox(hb.min, hb.max);
          return;
        }
        if (typeof hb.toRectangle === 'function') {
          try {
            const rect = hb.toRectangle();
            if (rect && rect.min && rect.max) {
              addBox(rect.min, rect.max);
              return;
            }
          } catch (_) {}
        }
        if (hb.type === 0 || typeof hb.radius === 'number') {
          const r = typeof hb.radius === 'number' ? hb.radius : 2.5;
          const c = hb.position || obsPos;
          addBox({ x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r });
          return;
        }
        const scale = typeof obs.scale === 'number' ? obs.scale : 1;
        const r = Math.max(1.8, scale * 2.2);
        addBox({ x: obsPos.x - r, y: obsPos.y - r }, { x: obsPos.x + r, y: obsPos.y + r });
      }

      processHitbox(hitbox);
    }

    return segments;
  }

  // ==========================================================
  // MODULE: src/ricochet/analytical.js
  // ==========================================================
  /**
   * Tier 1: Analytical Planar Mirror Reflection (O(1) Direct Math for 1-Bounce)
   */
  function solveAnalytical1Bounce(pMuzzle, targetPos, maxRange, playerLayer, currentAimAngle, wallSegments) {
    const candidates = [];

    for (const seg of wallSegments) {
      const nx = seg.normal.x;
      const ny = seg.normal.y;

      // Distance of muzzle and target to wall plane along normal
      const dP = (pMuzzle.x - seg.p1.x) * nx + (pMuzzle.y - seg.p1.y) * ny;
      const dT = (targetPos.x - seg.p1.x) * nx + (targetPos.y - seg.p1.y) * ny;

      // Both shooter and target must be on the outward front side of the wall
      if (dP <= 0.2 || dT <= 0.2) continue;

      // Mirror reflection of target across wall plane
      const mirX = targetPos.x - 2 * dT * nx;
      const mirY = targetPos.y - 2 * dT * ny;

      // Intersection point H of ray (pMuzzle -> mir) with the wall plane
      const denom = dP + dT;
      if (denom <= 0.001) continue;
      const t = dP / denom;
      const hx = pMuzzle.x + t * (mirX - pMuzzle.x);
      const hy = pMuzzle.y + t * (mirY - pMuzzle.y);

      // Validate H lies on the segment [p1, p2] away from corners (4% margin prevents edge catching)
      const segDx = seg.p2.x - seg.p1.x;
      const segDy = seg.p2.y - seg.p1.y;
      const segLenSq = segDx * segDx + segDy * segDy;
      if (segLenSq < 0.1) continue;

      const u = ((hx - seg.p1.x) * segDx + (hy - seg.p1.y) * segDy) / segLenSq;
      if (u < 0.04 || u > 0.96) continue;

      // Total ballistic path distance check
      const dist1 = Math.hypot(hx - pMuzzle.x, hy - pMuzzle.y);
      const dist2 = Math.hypot(targetPos.x - hx, targetPos.y - hy);
      const totalDist = dist1 + dist2;
      if (totalDist > maxRange || dist1 < 0.6 || dist2 < 0.6) continue;

      // Ray 1 LOS Check: pMuzzle -> H (nudged 0.12m back along normal to catch intermediate blockers cleanly)
      const hit1 = checkBulletObstacleIntersection(
        pMuzzle,
        { x: hx - nx * 0.12, y: hy - ny * 0.12 },
        playerLayer,
        null
      );
      if (hit1) {
        const dHit1 = Math.hypot(hit1.point.x - pMuzzle.x, hit1.point.y - pMuzzle.y);
        if (dHit1 < dist1 - 0.35) continue;
      }

      // Ray 2 LOS Check: H -> targetPos (nudged 0.22m along normal, NEVER ignore whole GroupHitbox!)
      const hStart = { x: hx + nx * 0.22, y: hy + ny * 0.22 };
      const hit2 = checkBulletObstacleIntersection(hStart, targetPos, playerLayer, null);
      if (hit2) {
        const dHit2 = Math.hypot(hit2.point.x - hStart.x, hit2.point.y - hStart.y);
        if (dHit2 < dist2 - 0.85) continue;
      }

      const aimAngle = Math.atan2(hy - pMuzzle.y, hx - pMuzzle.x);
      const angleDiff = Math.abs(normalizeAngle(aimAngle - currentAimAngle));
      const score = angleDiff * 1.6 + (totalDist / maxRange);

      candidates.push({
        angle: aimAngle,
        bounces: 1,
        dist: dist2,
        pointsWorld: [
          { x: pMuzzle.x, y: pMuzzle.y },
          { x: hx, y: hy },
          { x: targetPos.x, y: targetPos.y }
        ],
        hitObstacle: seg.obstacle,
        score
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0];
  }
  function solveAnalytical2Bounce(pMuzzle, targetPos, maxRange, playerLayer, currentAimAngle, wallSegments) {
    if (!Array.isArray(wallSegments) || wallSegments.length < 2) return null;
    const segs = wallSegments.length > 28 ? wallSegments.slice(0, 28) : wallSegments;
    const candidates = [];

    for (let i = 0; i < segs.length; i++) {
      const seg1 = segs[i];
      const n1x = seg1.normal.x;
      const n1y = seg1.normal.y;
      const dP1 = (pMuzzle.x - seg1.p1.x) * n1x + (pMuzzle.y - seg1.p1.y) * n1y;
      if (dP1 <= 0.2) continue;

      // Reflect muzzle across seg1
      const m1x = pMuzzle.x - 2 * dP1 * n1x;
      const m1y = pMuzzle.y - 2 * dP1 * n1y;

      const s1Dx = seg1.p2.x - seg1.p1.x;
      const s1Dy = seg1.p2.y - seg1.p1.y;
      const s1LenSq = s1Dx * s1Dx + s1Dy * s1Dy;
      if (s1LenSq < 0.1) continue;

      for (let j = 0; j < segs.length; j++) {
        if (i === j) continue;
        const seg2 = segs[j];
        const n2x = seg2.normal.x;
        const n2y = seg2.normal.y;
        const dT2 = (targetPos.x - seg2.p1.x) * n2x + (targetPos.y - seg2.p1.y) * n2y;
        if (dT2 <= 0.2) continue;

        const s2Dx = seg2.p2.x - seg2.p1.x;
        const s2Dy = seg2.p2.y - seg2.p1.y;
        const s2LenSq = s2Dx * s2Dx + s2Dy * s2Dy;
        if (s2LenSq < 0.1) continue;

        // Reflect target across seg2
        const t1x = targetPos.x - 2 * dT2 * n2x;
        const t1y = targetPos.y - 2 * dT2 * n2y;

        const vx = t1x - m1x;
        const vy = t1y - m1y;
        const denom1 = vx * n1x + vy * n1y;
        if (denom1 <= 0.001) continue;

        const t1Param = dP1 / denom1;
        if (t1Param <= 0.01 || t1Param >= 0.99) continue;

        const h1x = m1x + t1Param * vx;
        const h1y = m1y + t1Param * vy;

        const u1 = ((h1x - seg1.p1.x) * s1Dx + (h1y - seg1.p1.y) * s1Dy) / s1LenSq;
        if (u1 < 0.04 || u1 > 0.96) continue;

        const dH1_2 = (h1x - seg2.p1.x) * n2x + (h1y - seg2.p1.y) * n2y;
        if (dH1_2 <= 0.2) continue;
        const denom2 = dH1_2 + dT2;
        if (denom2 <= 0.001) continue;

        const s2Param = dH1_2 / denom2;
        if (s2Param <= 0.01 || s2Param >= 0.99) continue;

        const h2x = h1x + s2Param * (t1x - h1x);
        const h2y = h1y + s2Param * (t1y - h1y);

        const u2 = ((h2x - seg2.p1.x) * s2Dx + (h2y - seg2.p1.y) * s2Dy) / s2LenSq;
        if (u2 < 0.04 || u2 > 0.96) continue;

        const d1 = Math.hypot(h1x - pMuzzle.x, h1y - pMuzzle.y);
        const d2 = Math.hypot(h2x - h1x, h2y - h1y);
        const d3 = Math.hypot(targetPos.x - h2x, targetPos.y - h2y);
        const totalDist = d1 + d2 + d3;
        if (totalDist > maxRange || d1 < 0.5 || d2 < 0.6 || d3 < 0.6) continue;

        // Validate all 3 rays clear with ignoreObs = null
        const hit1 = checkBulletObstacleIntersection(
          pMuzzle,
          { x: h1x - n1x * 0.12, y: h1y - n1y * 0.12 },
          playerLayer,
          null
        );
        if (hit1 && hit1.dist < d1 - 0.35) continue;

        const r2Start = { x: h1x + n1x * 0.22, y: h1y + n1y * 0.22 };
        const r2End = { x: h2x - n2x * 0.12, y: h2y - n2y * 0.12 };
        const hit2 = checkBulletObstacleIntersection(r2Start, r2End, playerLayer, null);
        if (hit2 && hit2.dist < d2 - 0.45) continue;

        const r3Start = { x: h2x + n2x * 0.22, y: h2y + n2y * 0.22 };
        const hit3 = checkBulletObstacleIntersection(r3Start, targetPos, playerLayer, null);
        if (hit3 && hit3.dist < d3 - 0.85) continue;

        const aimAngle = Math.atan2(h1y - pMuzzle.y, h1x - pMuzzle.x);
        const angleDiff = Math.abs(normalizeAngle(aimAngle - currentAimAngle));
        const score = 1.2 + angleDiff * 1.6 + (totalDist / maxRange);

        candidates.push({
          angle: aimAngle,
          bounces: 2,
          dist: d3,
          pointsWorld: [
            { x: pMuzzle.x, y: pMuzzle.y },
            { x: h1x, y: h1y },
            { x: h2x, y: h2y },
            { x: targetPos.x, y: targetPos.y }
          ],
          hitObstacle: seg1.obstacle,
          score
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0];
  }

  // ==========================================================
  // MODULE: src/ricochet/sectorSweep.js
  // ==========================================================
  /**
   * Tier 2: Targeted Sector Sweep Fallback (2-Bounce Focused Cone Sweeper)
   */
  function checkSegmentHitsTarget(p1, p2, targetPos, targetRadius = 2.5) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) {
      const d = Math.hypot(p1.x - targetPos.x, p1.y - targetPos.y);
      return d <= targetRadius ? { hit: true, dist: d, point: { x: p1.x, y: p1.y } } : null;
    }
    const t = clamp(((targetPos.x - p1.x) * dx + (targetPos.y - p1.y) * dy) / lenSq, 0, 1);
    const px = p1.x + t * dx;
    const py = p1.y + t * dy;
    const dist = Math.hypot(targetPos.x - px, targetPos.y - py);
    if (dist <= targetRadius) {
      return { hit: true, dist, point: { x: px, y: py } };
    }
    return null;
  }
  function evaluateRicochetAngle2Bounce(angle, pMuzzle, targetPos, maxRange, playerLayer) {
    const dir0 = { x: Math.cos(angle), y: Math.sin(angle) };
    const pEnd0 = { x: pMuzzle.x + dir0.x * maxRange, y: pMuzzle.y + dir0.y * maxRange };
    const hit1 = checkBulletObstacleIntersection(pMuzzle, pEnd0, playerLayer, null);
    if (!hit1 || !canReflectBullets(hit1.obstacle) || !hit1.normal) return null;

    // Bounce 1
    const dot1 = dir0.x * hit1.normal.x + dir0.y * hit1.normal.y;
    let rx1 = dir0.x - 2 * dot1 * hit1.normal.x;
    let ry1 = dir0.y - 2 * dot1 * hit1.normal.y;
    const rl1 = Math.hypot(rx1, ry1) || 1;
    const dir1 = { x: rx1 / rl1, y: ry1 / rl1 };
    const start1 = { x: hit1.point.x + hit1.normal.x * 0.22 + dir1.x * 0.08, y: hit1.point.y + hit1.normal.y * 0.22 + dir1.y * 0.08 };
    const remRange1 = Math.max(0, maxRange - hit1.dist);
    if (remRange1 < 2) return null;
    const end1Max = { x: start1.x + dir1.x * remRange1, y: start1.y + dir1.y * remRange1 };
    const hit2 = checkBulletObstacleIntersection(start1, end1Max, playerLayer, null);
    const end1 = hit2 ? hit2.point : end1Max;

    const hitEnemy1 = checkSegmentHitsTarget(start1, end1, targetPos);
    if (hitEnemy1) {
      return {
        bounces: 1,
        dist: hitEnemy1.dist,
        pointsWorld: [pMuzzle, hit1.point, hitEnemy1.point]
      };
    }

    // Bounce 2
    if (!hit2 || !canReflectBullets(hit2.obstacle) || !hit2.normal) return null;
    const dot2 = dir1.x * hit2.normal.x + dir1.y * hit2.normal.y;
    let rx2 = dir1.x - 2 * dot2 * hit2.normal.x;
    let ry2 = dir1.y - 2 * dot2 * hit2.normal.y;
    const rl2 = Math.hypot(rx2, ry2) || 1;
    const dir2 = { x: rx2 / rl2, y: ry2 / rl2 };
    const start2 = { x: hit2.point.x + hit2.normal.x * 0.22 + dir2.x * 0.08, y: hit2.point.y + hit2.normal.y * 0.22 + dir2.y * 0.08 };
    const remRange2 = Math.max(0, remRange1 - hit2.dist);
    if (remRange2 < 2) return null;
    const end2Max = { x: start2.x + dir2.x * remRange2, y: start2.y + dir2.y * remRange2 };
    const hit3 = checkBulletObstacleIntersection(start2, end2Max, playerLayer, null);
    const end2 = hit3 ? hit3.point : end2Max;

    const hitEnemy2 = checkSegmentHitsTarget(start2, end2, targetPos);
    if (hitEnemy2) {
      return {
        bounces: 2,
        dist: hitEnemy2.dist,
        pointsWorld: [pMuzzle, hit1.point, hit2.point, hitEnemy2.point]
      };
    }

    return null;
  }
  function solveTargetedSectorSweep(pMuzzle, targetPos, maxRange, playerLayer, currentAimAngle, nearbyObstacles) {
    const candidates = [];
    const topObs = nearbyObstacles.slice(0, 6);

    for (const obs of topObs) {
      const obsPos = obs.position;
      if (!obsPos) continue;
      const dx = obsPos.x - pMuzzle.x;
      const dy = obsPos.y - pMuzzle.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1.0) continue;

      const baseAngle = Math.atan2(dy, dx);
      const scale = typeof obs.scale === 'number' ? obs.scale : 1;
      const halfWidth = clamp(Math.asin(Math.min(0.95, (scale * 2.4) / dist)), 0.1, 0.34);

      for (let k = 0; k < 9; k++) {
        const offset = (k - 4) * (halfWidth / 4.0);
        const angle = normalizeAngle(baseAngle + offset);
        const res = evaluateRicochetAngle2Bounce(angle, pMuzzle, targetPos, maxRange, playerLayer);
        if (!res) continue;

        const angleDiff = Math.abs(normalizeAngle(angle - currentAimAngle));
        const score = (res.bounces - 1) * 3.0 + angleDiff * 1.5 + (res.dist / 2.5);
        candidates.push({ angle, score, ...res });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0];
  }

  // ==========================================================
  // MODULE: src/ricochet/predictor.js
  // ==========================================================
  /**
   * Tier 3 & 4: Ricochet Prediction Coordinator (Proximity Culling & Time-Sliced Frame Interpolation)
   */
  /**
   * Reflective obstacles within 42m on the player's layer, sorted by distance.
   */
  function getNearbyReflectiveObstacles(localWorldPos, playerLayer) {
    const out = [];
    const maxRefDistSq = 48 * 48;
    for (const obs of getObstaclesList()) {
      if (!obs || obs.dead || obs.destroyed) continue;
      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
      if (!canReflectBullets(obs)) continue;
      const oPos = obs.position;
      if (!oPos) continue;
      const dSq = (oPos.x - localWorldPos.x) ** 2 + (oPos.y - localWorldPos.y) ** 2;
      if (dSq <= maxRefDistSq) out.push(obs);
    }
    out.sort((a, b) => {
      const da = (a.position.x - localWorldPos.x) ** 2 + (a.position.y - localWorldPos.y) ** 2;
      const db = (b.position.x - localWorldPos.x) ** 2 + (b.position.y - localWorldPos.y) ** 2;
      return da - db;
    });
    return out;
  }

  /**
   * Muzzle world position for a given aim angle (matches Suroi: rotate(Vec(length, offset), angle)).
   */
  function getMuzzleWorld(localWorldPos, angle, weaponData) {
    const L = Math.max(1.8, weaponData.length || 3.0);
    const off = weaponData.offset || 0;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return { x: localWorldPos.x + c * L - s * off, y: localWorldPos.y + s * L + c * off };
  }

  /**
   * Solves a ricochet shot to targetPos. The muzzle position depends on the aim angle itself,
   * so the solution is iterated to a fixed point: the returned angle, when fired from the muzzle
   * AT THAT angle, really passes through the wall hit point (exact aim point, no drift).
   */
  function solveRicochetShot(localWorldPos, targetPos, weaponData, playerLayer, seedAngle, nearbyReflective) {
    if (!nearbyReflective || nearbyReflective.length === 0) return null;
    const maxRange = Math.max(15, weaponData.range || 120);
    let angle = seedAngle;
    let solution = null;
    for (let i = 0; i < 4; i++) {
      const pMuzzle = getMuzzleWorld(localWorldPos, angle, weaponData);
      const walls = getReflectiveWallSegments(nearbyReflective, playerLayer, pMuzzle, 42);
      let sol = solveAnalytical1Bounce(pMuzzle, targetPos, maxRange, playerLayer, angle, walls);
      if (!sol) sol = solveAnalytical2Bounce(pMuzzle, targetPos, maxRange, playerLayer, angle, walls);
      if (!sol) sol = solveTargetedSectorSweep(pMuzzle, targetPos, maxRange, playerLayer, angle, nearbyReflective);
      if (!sol) return null;
      const delta = Math.abs(normalizeAngle(sol.angle - angle));
      solution = sol;
      angle = sol.angle;
      if (delta < 0.0015) break;
    }
    return solution;
  }

  let lastRicochetSolveTime = 0;
  let cachedRicochetRawSolution = null;
  let lastRicochetTargetPos = null;
  let lastRicochetLocalPos = null;
  let lastRicochetTargetKey = null;
  function updateRicochetPrediction() {
    if (!config.ricochetPrediction || !config.enabled || !state.localPlayer) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      cachedRicochetRawSolution = null;
      return;
    }

    const weaponData = getActiveWeaponData(state.localPlayer);
    if (weaponData.isMelee || weaponData.isThrowable) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      cachedRicochetRawSolution = null;
      return;
    }

    const localWorldPos = getPlayerWorldPosition(state.localPlayer);
    if (!localWorldPos) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      return;
    }

    let targetEnemy = state.lockedTarget;
    // Keep ricochet target pinned while mouse hovers the yellow ricochet circle (no target jumping or drift)
    const prevRic = state.ricochetSolution;
    if (!targetEnemy && prevRic?.hitScreen && prevRic?.targetEnemy?.player) {
      const hoverDist = Math.hypot(state.mouseX - prevRic.hitScreen.x, state.mouseY - prevRic.hitScreen.y);
      if (hoverDist <= (prevRic.assistRadiusScreen || 40) * 1.25 || state.isAimingAtRicochet) {
        const prevPlayer = prevRic.targetEnemy.player;
        targetEnemy = state.enemies.find((en) =>
          en && en.player === prevPlayer && !en.player.dead && !en.player.destroyed && en.isSameFloor !== false
        ) || null;
      }
    }
    if (!targetEnemy && state.enemies.length > 0) {
      let minDist = Infinity;
      for (const en of state.enemies) {
        if (!en || en.isSameFloor === false) continue;
        const d = Math.hypot(state.mouseX - en.screenX, state.mouseY - en.screenY);
        if (d < minDist) {
          minDist = d;
          targetEnemy = en;
        }
      }
    }

    if (!targetEnemy || !targetEnemy.player || targetEnemy.player.dead || targetEnemy.player.destroyed || targetEnemy.isSameFloor === false) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      cachedRicochetRawSolution = null;
      return;
    }

    const rawTargetPos = getPlayerWorldPosition(targetEnemy.player) || {
      x: localWorldPos.x + (targetEnemy.screenX - window.innerWidth / 2) / (state.pixelsPerWorldUnit || 16),
      y: localWorldPos.y + (targetEnemy.screenY - window.innerHeight / 2) / (state.pixelsPerWorldUnit || 16)
    };
    const targetPos = (config.leadPrediction && targetEnemy.hasLead &&
      typeof targetEnemy.impactWorldX === 'number' && typeof targetEnemy.impactWorldY === 'number')
      ? { x: targetEnemy.impactWorldX, y: targetEnemy.impactWorldY }
      : rawTargetPos;

    // Tier 3: Target Distance Culling (trickshots beyond 65m are impractical)
    const distTarget = Math.hypot(rawTargetPos.x - localWorldPos.x, rawTargetPos.y - localWorldPos.y);
    if (distTarget > 65.0) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      cachedRicochetRawSolution = null;
      return;
    }

    const playerLayer = state.localPlayer.layer ?? 0;

    // Tier 3: Direct Line of Sight Check
    // If target is locked and has clear direct LOS, direct aim assist takes precedence
    if (state.lockedTarget) {
      const directHit = checkBulletObstacleIntersection(localWorldPos, rawTargetPos, playerLayer, null);
      if (!directHit) {
        state.ricochetSolution = null;
        state.isAimingAtRicochet = false;
        cachedRicochetRawSolution = null;
        return;
      }
    }

    // Tier 3: Proximity Culling on Reflective Obstacles
    const nearbyReflective = getNearbyReflectiveObstacles(localWorldPos, playerLayer);

    if (nearbyReflective.length === 0) {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
      cachedRicochetRawSolution = null;
      return;
    }

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const pixelsPerWorldUnit = state.pixelsPerWorldUnit || (targetEnemy.bodyRadiusScreen ? (targetEnemy.bodyRadiusScreen / 2.25) : 16);
    const targetKey = getEntityKey(targetEnemy.player);
    const now = performance.now();

    // Tier 4: Time-Slicing & Frame Interpolation (re-use cached world solution at 60-144 FPS)
    const dt = now - lastRicochetSolveTime;
    const dTargetMoved = lastRicochetTargetPos ? Math.hypot(targetPos.x - lastRicochetTargetPos.x, targetPos.y - lastRicochetTargetPos.y) : 999;
    const dPlayerMoved = lastRicochetLocalPos ? Math.hypot(localWorldPos.x - lastRicochetLocalPos.x, localWorldPos.y - lastRicochetLocalPos.y) : 999;
    const canUseCache = cachedRicochetRawSolution &&
      targetKey === lastRicochetTargetKey &&
      dt < 80 &&
      dTargetMoved < 0.8 &&
      dPlayerMoved < 0.8;

    let solution = cachedRicochetRawSolution;

    if (!canUseCache) {
      let currentAimAngle;
      if (prevRic && prevRic.targetEnemy?.player === targetEnemy.player && typeof prevRic.aimAngle === 'number') {
        currentAimAngle = prevRic.aimAngle;
      } else if ((config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse) && typeof state.assistedAngle === 'number') {
        currentAimAngle = state.assistedAngle;
      } else {
        const im = getInputManager();
        if (im && typeof im.rotation === 'number' && !isNaN(im.rotation)) {
          currentAimAngle = im.rotation;
        } else if (state.localPlayer?.container && typeof state.localPlayer.container.rotation === 'number' && !isNaN(state.localPlayer.container.rotation)) {
          currentAimAngle = state.localPlayer.container.rotation;
        } else {
          currentAimAngle = Math.atan2(state.mouseY - cy, state.mouseX - cx);
        }
      }

      solution = solveRicochetShot(localWorldPos, targetPos, weaponData, playerLayer, currentAimAngle, nearbyReflective);

      cachedRicochetRawSolution = solution;
      lastRicochetSolveTime = now;
      lastRicochetTargetPos = { x: targetPos.x, y: targetPos.y };
      lastRicochetLocalPos = { x: localWorldPos.x, y: localWorldPos.y };
      lastRicochetTargetKey = targetKey;
    }

    if (solution && solution.pointsWorld && solution.pointsWorld.length > 1) {
      // Exact camera world-to-screen projection (accurate at all scope zoom levels 1x..15x)
      const parent = state.localPlayer?.container && !state.localPlayer.container.destroyed
        ? state.localPlayer.container.parent
        : null;
      const projectPt = (pt) => {
        if (parent && typeof parent.toGlobal === 'function') {
          try {
            const g = parent.toGlobal({ x: pt.x * 20, y: pt.y * 20 });
            if (g && !isNaN(g.x) && !isNaN(g.y)) return { x: g.x, y: g.y };
          } catch (_) {}
        }
        return {
          x: cx + (pt.x - localWorldPos.x) * pixelsPerWorldUnit,
          y: cy + (pt.y - localWorldPos.y) * pixelsPerWorldUnit
        };
      };

      const initialWallHit = solution.pointsWorld[1];
      const hitScreen = projectPt(initialWallHit);
      const pointsScreen = solution.pointsWorld.map(projectPt);

      const assistRadiusScreen = targetEnemy.assistRadiusScreen || (targetEnemy.bodyRadiusScreen * (config.zoneScale || 1.5));

      state.ricochetSolution = {
        aimAngle: solution.angle,
        bounceCount: solution.bounces,
        pointsWorld: solution.pointsWorld,
        pointsScreen,
        hitScreen,
        assistRadiusScreen,
        targetEnemy
      };
    } else {
      state.ricochetSolution = null;
      state.isAimingAtRicochet = false;
    }
  }

  // ==========================================================
  // MODULE: src/aim/smoothing.js
  // ==========================================================
  /**
   * Aim & Return Smoothing Engine (Butter-Smooth Glide at Configured Angular Velocity)
   */
  function updateSmoothAimAngle(destinationAngle, now, isReturning, useSmooth = config.naturalVelocityAim) {
    if (!useSmooth) {
      state.smoothAimAngle = destinationAngle;
      state.isAimLocked = !isReturning;
      state.currentAimVelocity = 0;
      state.lastAimUpdateTime = now;
      return destinationAngle;
    }

    const lastTime = state.lastAimUpdateTime || (now - 16);
    const rawDt = (now - lastTime) / 1000;
    // Guard against same-timestamp calls (e.g. pointermove firing right after rAF)
    if (rawDt <= 0.0001) {
      return state.smoothAimAngle;
    }
    const dt = Math.min(0.05, rawDt);
    state.lastAimUpdateTime = now;

    // Shortest angular difference to destination angle
    const deltaTheta = normalizeAngle(destinationAngle - state.smoothAimAngle);
    const absDelta = Math.abs(deltaTheta);

    // Arrival threshold (less than ~1.4 degrees):
    if (absDelta <= 0.025) {
      state.smoothAimAngle = destinationAngle;
      if (!isReturning) state.isAimLocked = true;
      state.currentAimVelocity = 0;
      return destinationAngle;
    }

    const targetOmega = isReturning
      ? (config.returnAngularVelocity || config.lockAngularVelocity || 30.0)
      : (config.lockAngularVelocity || 30.0);
    const maxStep = targetOmega * dt;

    if (absDelta <= maxStep) {
      state.smoothAimAngle = destinationAngle;
      if (!isReturning) state.isAimLocked = true;
      state.currentAimVelocity = 0;
    } else {
      const stepSign = Math.sign(deltaTheta);
      state.smoothAimAngle = normalizeAngle(state.smoothAimAngle + stepSign * maxStep);
      state.currentAimVelocity = targetOmega;
    }

    return state.smoothAimAngle;
  }

  // ==========================================================
  // MODULE: src/aim/inputSync.js
  // ==========================================================
  /**
   * Suroi InputManager Synthetic Pointer Event Synchronizer
   */
  function syncSuroiInputManagerRotation(angle, dist) {
    const im = getInputManager();
    if (im) {
      im.rotation = angle;
      im.turning = true;
      if (typeof dist === 'number' && dist > 0) {
        im.distanceToMouse = Math.min(128, dist);
      }
    }

    const gameContainer = document.getElementById('game');
    if (!gameContainer) return;

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const r = Math.max(120, dist || 300);

    const event = new PointerEvent('pointermove', {
      clientX: cx + Math.cos(angle) * r,
      clientY: cy + Math.sin(angle) * r,
      bubbles: true,
      cancelable: true
    });
    event.__suroiAssistSynthetic = true;
    gameContainer.dispatchEvent(event);
  }

  // ==========================================================
  // MODULE: src/aim/controller.js
  // ==========================================================
  /**
   * Decisive Hover Auto-Aim Controller (Zero Hesitation Lock & Return)
   */
  function shouldUseSmoothRotation() {
    if (config.fullAssist || config.allAutomatic) {
      return !!config.fullAssistFollowRotationSpeed;
    }
    return !!config.naturalVelocityAim;
  }
  function handleDisengagedAim(rawMouseAngle, now) {
    state.hasTarget = false;
    state.hasPreviousTarget = false;
    state.lockedTarget = null;
    state.isAimLocked = false;

    // ONLY apply returning if we were previously aiming at an enemy (exiting zone or enemy died)!
    // When rotating normally in empty space, do NOT apply returning (100% 1:1 raw mouse)!
    if (shouldUseSmoothRotation() && (state.wasAimAssisting || state.isReturningToMouse)) {
      const deltaToMouse = normalizeAngle(rawMouseAngle - state.smoothAimAngle);
      const absDeltaToMouse = Math.abs(deltaToMouse);

      if (absDeltaToMouse > 0.025) {
        state.isReturningToMouse = true;
        const targetAngle = updateSmoothAimAngle(rawMouseAngle, now, true, true);
        state.assistedAngle = targetAngle;

        if (state.localPlayer?.container) {
          setNativeContainerRotation(state.localPlayer.container, targetAngle);
        }
        syncSuroiInputManagerRotation(targetAngle, 200);
        return;
      }
    }

    // Normal rotation or returning complete: 100% 1:1 instantaneous raw mouse!
    state.wasAimAssisting = false;
    state.isReturningToMouse = false;
    state.assistedAngle = rawMouseAngle;
    state.smoothAimAngle = rawMouseAngle;
    state.currentAimVelocity = 0;
    state.lastAimUpdateTime = now;

    if (state.localPlayer?.container) {
      setNativeContainerRotation(state.localPlayer.container, rawMouseAngle);
    }
  }
  function resolveDecisiveHoverAutoAim() {
    const mouseX = state.mouseX;
    const mouseY = state.mouseY;
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const now = performance.now();

    const rawMouseAngle = Math.atan2(mouseY - cy, mouseX - cx);
    state.rawAimAngle = rawMouseAngle;

    // Decay human angular velocity if mouse has stopped moving for > 50ms
    if (now - state.lastPointerAngleTime > 50) {
      const idleDt = (now - state.lastPointerAngleTime) / 1000;
      state.humanAngularVelocity *= Math.exp(-idleDt * 8.0);
      if (state.humanAngularVelocity < 0.05) state.humanAngularVelocity = 0;
    }

    // If gun aim assist is disabled (e.g. toggled off via key [V]), disengage firearm lock immediately
    if ((!config.gunAimAssist && !config.fullAssist && !config.allAutomatic) || !config.enabled) {
      state.hasTarget = false;
      state.hasPreviousTarget = false;
      state.wasAimAssisting = false;
      state.isReturningToMouse = false;
      state.lockedTarget = null;
      state.isAimLocked = false;
      state.assistedAngle = rawMouseAngle;
      state.smoothAimAngle = rawMouseAngle;
      state.currentAimVelocity = 0;
      state.lastAimUpdateTime = now;
      return;
    }

    const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (window.InputManager && isThrowableItem(window.InputManager.item));
    if (isHoldingThrowable) {
      // Defer to Suroi Frag Assist for throwables (Grenade, Smoke, etc.)
      state.hasTarget = false;
      state.hasPreviousTarget = false;
      state.wasAimAssisting = false;
      state.isReturningToMouse = false;
      state.lockedTarget = null;
      state.isAimLocked = false;
      state.assistedAngle = rawMouseAngle;
      state.smoothAimAngle = rawMouseAngle;
      state.currentAimVelocity = 0;
      state.lastAimUpdateTime = now;
      return;
    }

    // All Automatic owns both gun AND melee rotation (aims at enemies, crates, toilets, travel direction)
    if (config.allAutomatic) {
      if (state.allAutoAimTarget && typeof state.allAutoAimTarget.angle === 'number') {
        const useSmooth = shouldUseSmoothRotation();
        const targetKey = state.allAutoAimTarget.key || 'auto';
        const targetChanged = state.allAutoLastAimKey !== targetKey;
        state.allAutoLastAimKey = targetKey;

        state.isAimingAtRicochet = !!state.allAutoAimTarget.isRicochet;
        state.hasTarget = true;
        state.wasAimAssisting = true;
        state.isReturningToMouse = false;
        state.lockedTarget = state.allAutoAimTarget.enemy || null;

        if (!state.hasPreviousTarget || targetChanged) {
          state.smoothAimAngle = state.hasPreviousTarget ? state.assistedAngle : rawMouseAngle;
          state.isAimLocked = false;
          state.lastAimUpdateTime = now - 16;
          state.hasPreviousTarget = true;
        }

        const targetAngle = updateSmoothAimAngle(state.allAutoAimTarget.angle, now, false, useSmooth);
        state.assistedAngle = targetAngle;

        if (state.localPlayer?.container) {
          setNativeContainerRotation(state.localPlayer.container, targetAngle);
        }
        syncSuroiInputManagerRotation(targetAngle, state.allAutoAimTarget.dist || 180);
      } else {
        state.allAutoLastAimKey = null;
        state.isAimingAtRicochet = false;
        handleDisengagedAim(rawMouseAngle, now);
      }
      return;
    }

    const isMelee = isMeleeWeapon(state.localPlayer);
    if (isMelee) {
      const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
      const isMeleePursuing = meleeApi && meleeApi.isPursuing && typeof meleeApi.optimalMeleeAngle === 'number';

      if (isMeleePursuing) {
        state.hasTarget = true;
        state.wasAimAssisting = true;
        state.isReturningToMouse = false;
        state.lockedTarget = null;
        state.isAimLocked = true;
        state.assistedAngle = meleeApi.optimalMeleeAngle;
        state.smoothAimAngle = meleeApi.optimalMeleeAngle;
        state.currentAimVelocity = 0;
        state.lastAimUpdateTime = now;
        if (state.localPlayer?.container) {
          setNativeContainerRotation(state.localPlayer.container, meleeApi.optimalMeleeAngle);
        }
        return;
      }

      // Defer to Suroi Melee Assist for melee weapons & fists when not pursuing
      state.hasTarget = false;
      state.hasPreviousTarget = false;
      state.wasAimAssisting = false;
      state.isReturningToMouse = false;
      state.lockedTarget = null;
      state.isAimLocked = false;
      state.assistedAngle = rawMouseAngle;
      state.smoothAimAngle = rawMouseAngle;
      state.currentAimVelocity = 0;
      state.lastAimUpdateTime = now;
      return;
    }

    // Firearms: check if mouse is hovered inside the assist circle of any LIVING enemy
    // Full Assist overrides hover: rotate to the chosen enemy's predicted-lead bullet line
    const fullTarget = (config.fullAssist && state.fullAssistLine) ? state.fullAssistTarget : null;
    let hoveredEnemy = fullTarget;
    let minHoverDist = Infinity;
    if (!fullTarget && config.gunAimAssist && Array.isArray(state.enemies)) {
      for (const enemy of state.enemies) {
        if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
        if (enemy.isSameFloor === false) continue;
        const distFromEnemyCenter = Math.hypot(mouseX - enemy.screenX, mouseY - enemy.screenY);
        if (distFromEnemyCenter <= enemy.assistRadiusScreen) {
          if (distFromEnemyCenter < minHoverDist) {
            minHoverDist = distFromEnemyCenter;
            hoveredEnemy = enemy;
          }
        }
      }
    }

    if (hoveredEnemy) {
      const useSmooth = shouldUseSmoothRotation();
      state.isAimingAtRicochet = !!(fullTarget && state.fullAssistLine && state.fullAssistLine.isRicochet);
      state.hasTarget = true;
      state.wasAimAssisting = true; // Mark assist actively engaged
      state.isReturningToMouse = false;
      // Compare by underlying player instance (scanGameEntities creates fresh wrapper objects each frame)
      const targetChanged = !state.lockedTarget || state.lockedTarget.player !== hoveredEnemy.player;
      state.lockedTarget = hoveredEnemy;

      // Firearms precision ballistics lead with lateral muzzle offset compensation
      let idealTargetAngle;
      if (fullTarget) {
        idealTargetAngle = state.fullAssistLine.angle;
      } else if (config.leadPrediction && hoveredEnemy.hasLead && typeof hoveredEnemy.predictedAimAngle === 'number') {
        idealTargetAngle = hoveredEnemy.predictedAimAngle;
      } else if (typeof hoveredEnemy.directAimAngle === 'number') {
        idealTargetAngle = hoveredEnemy.directAimAngle;
      } else if (typeof hoveredEnemy.predictedAimAngle === 'number') {
        idealTargetAngle = hoveredEnemy.predictedAimAngle;
      } else {
        idealTargetAngle = Math.atan2(hoveredEnemy.screenY - cy, hoveredEnemy.screenX - cx);
      }

      // Start transition from current aim angle ONLY when entering circle or actually switching to a different enemy
      if (!state.hasPreviousTarget || targetChanged) {
        state.smoothAimAngle = state.hasPreviousTarget ? state.assistedAngle : rawMouseAngle;
        state.isAimLocked = false;
        state.lastAimUpdateTime = now - 16;
        state.hasPreviousTarget = true;
      }

      // Sweep onto target at configured angular speed (or snap immediately if smoothing disabled)
      const targetAngle = updateSmoothAimAngle(idealTargetAngle, now, false, useSmooth);
      state.assistedAngle = targetAngle;

      // Lock character visual rotation
      if (state.localPlayer?.container) {
        setNativeContainerRotation(state.localPlayer.container, targetAngle);
      }

      // Synchronize with Suroi InputManager
      syncSuroiInputManagerRotation(targetAngle, hoveredEnemy.distFromCenter);
    } else if (config.ricochetPrediction && state.ricochetSolution && state.ricochetSolution.hitScreen) {
      const ricSol = state.ricochetSolution;
      const distFromRicochet = Math.hypot(mouseX - ricSol.hitScreen.x, mouseY - ricSol.hitScreen.y);
      if (distFromRicochet <= ricSol.assistRadiusScreen) {
        const useSmooth = shouldUseSmoothRotation();
        // Hovered inside ricochet wall circle: lock onto ricochet firing angle
        const wasRicochet = state.isAimingAtRicochet;
        state.isAimingAtRicochet = true;
        state.hasTarget = true;
        state.wasAimAssisting = true;
        state.isReturningToMouse = false;
        state.lockedTarget = null;

        if (!state.hasPreviousTarget || !wasRicochet) {
          state.smoothAimAngle = state.hasPreviousTarget ? state.assistedAngle : rawMouseAngle;
          state.isAimLocked = false;
          state.lastAimUpdateTime = now - 16;
          state.hasPreviousTarget = true;
        }

        const targetAngle = updateSmoothAimAngle(ricSol.aimAngle, now, false, useSmooth);
        state.assistedAngle = targetAngle;

        if (state.localPlayer?.container) {
          setNativeContainerRotation(state.localPlayer.container, targetAngle);
        }

        syncSuroiInputManagerRotation(targetAngle, 200);
      } else {
        state.isAimingAtRicochet = false;
        handleDisengagedAim(rawMouseAngle, now);
      }
    } else {
      state.isAimingAtRicochet = false;
      handleDisengagedAim(rawMouseAngle, now);
    }
  }

  // ==========================================================
  // MODULE: src/aim/autoFire.js
  // ==========================================================
  /**
   * Auto Fire / Triggerbot Engine
   * Automatically discharges weapon when crosshair/aim will intercept the enemy hitbox.
   * 
   * Uses exact Ray-Circle Closest Approach ballistic geometry in Suroi world coordinates:
   * - Bullet travels along ray P(s) = P_muzzle + u * s (without inheriting player velocity)
   * - Target moves along P_enemy(t) = P_enemy_spawn + V_enemy * (s / Vb)
   * - Evaluates analytical closest approach distance d_min <= 2.25 (player hitbox radius)
   */
  let lastSingleFireTime = 0;

  /**
   * Lấy số lượng đạn hiện tại trong băng của khẩu súng đang cầm
   */
  function getClipAmmoCount() {
    const clipCountElem = document.getElementById('weapon-clip-ammo-count');
    if (clipCountElem) {
      const text = clipCountElem.textContent?.trim();
      if (text !== undefined && text !== '') {
        const parsed = parseInt(text, 10);
        if (!isNaN(parsed)) return parsed;
      }
    }
    const uim = window.UIManager;
    const activeWeapon = uim?.inventory?.weapons?.[uim.inventory.activeWeaponIndex];
    if (typeof activeWeapon?.count === 'number') {
      return activeWeapon.count;
    }
    return null;
  }

  /**
   * Checks whether the current gun is ready to fire.
   * - Cho phép bắn trong lúc đang nạp đạn NẾU trong băng vẫn còn đạn (> 0 viên).
   * - NẾU HẾT ĐẠN (clipAmmo === 0): Tuyệt đối KHÔNG ngắt nạp đạn dù đối thủ có đi vào tầm bắn!
   * - Chỉ chặn khi đang dùng vật phẩm không thể hủy bắn (UseItem = 2, Revive = 3).
   */
  function isGunReadyToFire(player) {
    if (!player || player.dead || player.destroyed || player.downed) return false;

    // 1. Chỉ chặn nếu đang dùng vật phẩm hồi máu (2) hoặc đang cứu người (3)
    if (player.action && (player.action.type === 2 || player.action.type === 3)) return false;

    // 2. Kiểm tra số đạn trong băng đạn:
    // Nếu hết đạn (clipAmmo === 0): KHÔNG ngắt nạp đạn và KHÔNG bắn dù cho vào tầm bắn
    const clipAmmo = getClipAmmoCount();
    if (clipAmmo === 0) {
      return false;
    }

    return true;
  }

  /**
   * Evaluates whether a bullet fired along currentAimAngle will physically intercept the enemy hitbox.
   * 
   * Mathematical Model:
   * Bullet position at distance s: P_b(s) = P_muzzle + u * s
   * Flight time to distance s: t = s / Vb
   * Enemy position at flight time t: P_e(t) = spawnEnemy + V_enemy * (s / Vb)
   * Difference: Delta(s) = (P_muzzle - spawnEnemy) + (u - V_enemy / Vb) * s = D + W * s
   * Minimum distance: d_min = sqrt(|D|^2 - (D . W)^2 / |W|^2) at s* = -(D . W) / |W|^2
   */
  function checkRayBulletHit(localPos, localVel, enemy, weapon, currentAimAngle) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) return null;

    const enemyPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!enemyPos || !localPos) return null;

    const LATENCY = getCalibratedLatency();
    const Vb = Math.max(80, weapon.speed || 200);
    const L = Math.max(1.0, weapon.length || 3.0);
    const offset = weapon.offset || 0;
    const maxRange = weapon.range || 120;

    // Shooter spawn position on server
    const spawnLocalX = localPos.x + (localVel?.vx || 0) * LATENCY;
    const spawnLocalY = localPos.y + (localVel?.vy || 0) * LATENCY;

    // Muzzle position at spawn
    const cosA = Math.cos(currentAimAngle);
    const sinA = Math.sin(currentAimAngle);
    const muzzleX = spawnLocalX + cosA * L - sinA * offset;
    const muzzleY = spawnLocalY + sinA * L + cosA * offset;

    // Enemy spawn position on server
    const enemyVel = enemy.enemyWorldVel || { vx: 0, vy: 0 };
    const spawnEnemyX = enemyPos.x + (enemyVel.vx || 0) * LATENCY;
    const spawnEnemyY = enemyPos.y + (enemyVel.vy || 0) * LATENCY;

    // Relative vector from enemy spawn to muzzle: D = P_muzzle - spawnEnemy
    const Dx = muzzleX - spawnEnemyX;
    const Dy = muzzleY - spawnEnemyY;

    // Relative velocity vector of bullet ray vs enemy movement: W = u - V_enemy / Vb
    const Wx = cosA - (enemyVel.vx || 0) / Vb;
    const Wy = sinA - (enemyVel.vy || 0) / Vb;
    const WlenSq = Wx * Wx + Wy * Wy;

    if (WlenSq < 1e-6) return null;

    const dotDW = Dx * Wx + Dy * Wy;
    const sStar = -dotDW / WlenSq; // Distance along bullet path of closest approach

    // Must be in front of the muzzle and within weapon effective range
    if (sStar < 0 || sStar > maxRange + 1.0) return null;

    const DlenSq = Dx * Dx + Dy * Dy;
    const dMinSq = Math.max(0, DlenSq - (dotDW * dotDW) / WlenSq);
    const dMin = Math.sqrt(dMinSq);

    // Suroi player hitbox radius is 2.25 world units (GameConstants.player.radius)
    const HIT_RADIUS = 2.25;
    const isHit = dMin <= HIT_RADIUS;

    return {
      isHit,
      dMin,
      sStar
    };
  }

  /**
   * Evaluates target hit zone wedge in screen & angular space for visual corridor
   */
  function computeTargetHitZone(localPos, enemy, weapon, cx, cy) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) return null;
    if (enemy.isSameFloor === false) return null;

    const distScreen = enemy.distFromCenter;
    if (typeof distScreen !== 'number' || isNaN(distScreen)) return null;

    const enemyWorldPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!enemyWorldPos) return null;

    // World positions & distance at predicted impact point
    const impactX = (config.leadPrediction && enemy.hasLead && typeof enemy.impactWorldX === 'number')
      ? enemy.impactWorldX
      : enemyWorldPos.x;
    const impactY = (config.leadPrediction && enemy.hasLead && typeof enemy.impactWorldY === 'number')
      ? enemy.impactWorldY
      : enemyWorldPos.y;

    const dxWorld = impactX - localPos.x;
    const dyWorld = impactY - localPos.y;
    const distWorld = Math.hypot(dxWorld, dyWorld);

    // Range check: world distance must be strictly within weapon range
    const maxRange = weapon.range || 120;
    const enemyDistWorld = Math.hypot(enemyWorldPos.x - localPos.x, enemyWorldPos.y - localPos.y);
    if (distWorld > maxRange || enemyDistWorld > maxRange + 1.5) return null;

    // Obstacle line-of-sight check along the firing corridor to impact point
    const playerLayer = (state.localPlayer && typeof state.localPlayer.layer === 'number') ? state.localPlayer.layer : 0;
    const obsHit = checkBulletObstacleIntersection(localPos, { x: impactX, y: impactY }, playerLayer);
    if (obsHit && obsHit.dist < distWorld - 1.2) {
      return null; // Blocked by obstacle
    }

    // Direct angle to current enemy screen position
    const directBodyAngle = Math.atan2(enemy.screenY - cy, enemy.screenX - cx);

    // Aim angle directly towards predicted lead or direct enemy screen position (with lateral offset compensation)
    let targetAngle = (config.leadPrediction && enemy.hasLead) ? enemy.predictedAimAngle : null;
    if (targetAngle === undefined || targetAngle === null || isNaN(targetAngle)) {
      targetAngle = (typeof enemy.directAimAngle === 'number') ? enemy.directAimAngle : directBodyAngle;
    }

    // Angular tolerance derived from true physical enemy body radius (2.25 world units) at impact distance
    const bodyRadiusWorld = 2.25;
    const deltaAngle = Math.asin(Math.min(0.95, bodyRadiusWorld / Math.max(bodyRadiusWorld + 0.1, distWorld)));
    const minAngle = normalizeAngle(targetAngle - deltaAngle);
    const maxAngle = normalizeAngle(targetAngle + deltaAngle);

    // Boundary rays for visual corridor indicator on UI (100% unified with firing trigger)
    const pxPerUnit = state.pixelsPerWorldUnit || 28;
    const rayDist = Math.min(maxRange * pxPerUnit, distScreen * 1.3);

    const L = Math.max(1.0, weapon.length || 3.0);
    const offset = weapon.offset || 0;
    const cosT = Math.cos(targetAngle);
    const sinT = Math.sin(targetAngle);
    const origin = {
      x: cx + (cosT * L - sinT * offset) * pxPerUnit,
      y: cy + (sinT * L + cosT * offset) * pxPerUnit
    };

    const ray1End = {
      x: origin.x + Math.cos(minAngle) * rayDist,
      y: origin.y + Math.sin(minAngle) * rayDist
    };
    const ray2End = {
      x: origin.x + Math.cos(maxAngle) * rayDist,
      y: origin.y + Math.sin(maxAngle) * rayDist
    };

    return {
      enemy,
      distScreen,
      distWorld,
      targetAngle,
      directBodyAngle,
      deltaAngle,
      minAngle,
      maxAngle,
      origin,
      ray1End,
      ray2End
    };
  }

  /**
   * Main Auto Fire Tick Evaluator:
   * Runs in the 60fps/144fps game loop to track enemies inside the yellow tracking sector,
   * predicts future ballistic intercept coordinates ("cái bóng"), and discharges weapon
   * decisively the exact instant the shadow intercepts the firing corridor or bullet line.
   */
  function updateAutoFire() {
    // Full Assist / All Automatic owns firing; keep this engine idle
    if ((config.fullAssist || config.allAutomatic) && config.enabled) {
      state.autoFireHitZone = null;
      state.autoFireTarget = null;
      state.autoFireTrackingSector = null;
      state.autoFireShadows = [];
      return;
    }
    if (!config.enabled || !config.autoFire) {
      if (state.autoFireActive) disengageAutoFire();
      state.autoFireHitZone = null;
      state.autoFireTarget = null;
      state.autoFireTrackingSector = null;
      state.autoFireShadows = [];
      return;
    }

    const player = state.localPlayer;
    if (!player || player.dead || player.destroyed) {
      if (state.autoFireActive) disengageAutoFire();
      state.autoFireHitZone = null;
      state.autoFireTarget = null;
      state.autoFireTrackingSector = null;
      state.autoFireShadows = [];
      return;
    }

    // Strictly firearms only (ignore melee or throwables)
    if (isMeleeWeapon(player) || isThrowableItem(player.activeItem)) {
      if (state.autoFireActive) disengageAutoFire();
      state.autoFireHitZone = null;
      state.autoFireTarget = null;
      state.autoFireTrackingSector = null;
      state.autoFireShadows = [];
      return;
    }

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const localPos = getPlayerWorldPosition(player);
    const localVel = state.localWorldVel || { vx: 0, vy: 0 };
    const weapon = getActiveWeaponData(player);
    const pxPerUnit = state.pixelsPerWorldUnit || 28;

    const im = getInputManager();
    const mouseX = state.mouseX;
    const mouseY = state.mouseY;

    // Effective aim angle: when Gun Aim Assist is actively tracking/locked, packet transmits state.assistedAngle;
    // otherwise evaluate against player's actual container rotation or input rotation.
    const currentAimAngle = ((config.gunAimAssist || config.fullAssist || config.allAutomatic) && state.hasTarget && typeof state.assistedAngle === 'number')
      ? state.assistedAngle
      : ((im && typeof im.rotation === 'number' && !isNaN(im.rotation))
          ? im.rotation
          : ((player.container && typeof player.container.rotation === 'number' && !isNaN(player.container.rotation))
              ? player.container.rotation
              : Math.atan2(mouseY - cy, mouseX - cx)));
    state.rawAimAngle = currentAimAngle;

    // ==========================================
    // VÙNG THEO DÕI MÀU VÀNG (Yellow Tracking Sector)
    // Gốc ở tâm người chơi (cx, cy), quay theo hướng nhìn người chơi
    // Góc mở hẹp hơn 8 độ: tổng ~55 độ (halfFov = 27.5 độ = 0.48 rad)
    // Tầm quét r = tầm bắn của súng + 5m (kéo dài hơn tầm bắn một tí)
    // ==========================================
    const TRACKING_HALF_FOV = 0.55 - (4.0 * Math.PI / 180); // ~0.4802 rad (~27.5 deg mỗi bên, hẹp hơn đúng 8 độ)
    const maxWeaponRange = weapon.range || 120;
    const trackingWorldRange = maxWeaponRange + 5.0; // r = tầm bắn + 5m
    const trackingRangePx = trackingWorldRange * pxPerUnit;

    const trackingLeftAngle = normalizeAngle(currentAimAngle - TRACKING_HALF_FOV);
    const trackingRightAngle = normalizeAngle(currentAimAngle + TRACKING_HALF_FOV);

    const trackingSector = {
      origin: { x: cx, y: cy },
      aimAngle: currentAimAngle,
      halfFov: TRACKING_HALF_FOV,
      range: trackingRangePx,
      worldRange: trackingWorldRange,
      leftRayEnd: {
        x: cx + Math.cos(trackingLeftAngle) * trackingRangePx,
        y: cy + Math.sin(trackingLeftAngle) * trackingRangePx
      },
      rightRayEnd: {
        x: cx + Math.cos(trackingRightAngle) * trackingRangePx,
        y: cy + Math.sin(trackingRightAngle) * trackingRangePx
      },
      hasTargetInTracking: false
    };

    // Muzzle & Bullet Ray endpoints on screen for ballistic intercept checking
    const L = Math.max(1.0, weapon.length || 3.0);
    const offset = weapon.offset || 0;
    const cosAim = Math.cos(currentAimAngle);
    const sinAim = Math.sin(currentAimAngle);
    const pMuzzleScreen = {
      x: cx + cosAim * L * pxPerUnit - sinAim * offset * pxPerUnit,
      y: cy + sinAim * L * pxPerUnit + cosAim * offset * pxPerUnit
    };
    const pEndScreen = {
      x: cx + cosAim * maxWeaponRange * pxPerUnit,
      y: cy + sinAim * maxWeaponRange * pxPerUnit
    };

    const playerLayer = (state.localPlayer && typeof state.localPlayer.layer === 'number') ? state.localPlayer.layer : 0;

    let bestHitZone = null;
    let targetToFire = null;
    let minMissDist = Infinity;
    let minViewDiff = Math.PI / 2.5;

    const shadows = [];

    for (const enemy of state.enemies) {
      if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
      if (enemy.isSameFloor === false) continue;

      const enemyWorldPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
      if (!enemyWorldPos) continue;

      const enemyScreenX = enemy.screenX;
      const enemyScreenY = enemy.screenY;
      if (typeof enemyScreenX !== 'number' || typeof enemyScreenY !== 'number') continue;

      // Vị trí thân thật của đối thủ
      const enemyDistWorld = Math.hypot(enemyWorldPos.x - localPos.x, enemyWorldPos.y - localPos.y);
      const bodyAngle = Math.atan2(enemyScreenY - cy, enemyScreenX - cx);
      const bodyDistScreen = enemy.distFromCenter || Math.hypot(enemyScreenX - cx, enemyScreenY - cy);
      const enemyRadiusScreen = enemy.bodyRadiusScreen || (2.25 * pxPerUnit);

      // ==========================================
      // ĐIỀU KIỆN TIÊN QUYẾT: ĐỐI THỦ PHẢI NẰM TRONG VÙNG BAO PHỦ CỦA VÙNG VÀNG
      // Quy tắc: Vùng vàng chỉ kéo dài hơn một tí độ dài bắn của súng (r = tầm bắn + 5m).
      // Chỉ khi đối thủ vào vùng vàng mới kích hoạt tính toán vùng đỏ để bắn.
      // ==========================================
      const diffBody = Math.abs(normalizeAngle(currentAimAngle - bodyAngle));
      const hitboxAngularTolerance = bodyDistScreen <= enemyRadiusScreen
        ? Math.PI / 2
        : Math.asin(Math.min(0.95, enemyRadiusScreen / Math.max(enemyRadiusScreen + 5, bodyDistScreen)));
      const isInsideYellowZone = (diffBody <= (TRACKING_HALF_FOV + hitboxAngularTolerance)) &&
                                 (enemyDistWorld <= (trackingWorldRange + 2.25)) &&
                                 (bodyDistScreen <= (trackingRangePx + enemyRadiusScreen));

      // NẾU ĐỐI THỦ NẰM NGOÀI VÙNG VÀNG: BỎ QUA HOÀN TOÀN!
      // Tuyệt đối không chạy dự đoán cái bóng, không tạo vùng đỏ và không bắn đối thủ ngoài vùng vàng!
      if (!isInsideYellowZone) continue;

      trackingSector.hasTargetInTracking = true;

      // 1. TỌA ĐỘ TƯƠNG LAI DỰ ĐOÁN: "CÁI BÓNG" ($P_{shadow}$)
      // Chỉ chạy dự đoán khi đối thủ nằm trong vùng vàng (có thể 1 hoặc nhiều đối thủ)
      const shadowWorldX = (typeof enemy.impactWorldX === 'number' && enemy.hasLead)
        ? enemy.impactWorldX
        : enemyWorldPos.x;
      const shadowWorldY = (typeof enemy.impactWorldY === 'number' && enemy.hasLead)
        ? enemy.impactWorldY
        : enemyWorldPos.y;

      // Chiếu "cái bóng" lên hệ tọa độ màn hình
      const shadowScreenX = cx + (shadowWorldX - localPos.x) * pxPerUnit;
      const shadowScreenY = cy + (shadowWorldY - localPos.y) * pxPerUnit;
      const shadowRadiusScreen = enemyRadiusScreen;

      const shadowDistWorld = Math.hypot(shadowWorldX - localPos.x, shadowWorldY - localPos.y);
      const shadowAngle = Math.atan2(shadowScreenY - cy, shadowScreenX - cx);
      const diffShadow = Math.abs(normalizeAngle(currentAimAngle - shadowAngle));

      // 2. TÍNH TOÁN VÙNG ĐỎ BẮN (Red Hit Zone):
      // Chỉ kích hoạt khi đối thủ bước vào tầm bắn thực tế của súng (<= maxWeaponRange) và không bị vật cản
      const hitZone = computeTargetHitZone(localPos, enemy, weapon, cx, cy);

      // ==========================================
      // KHÓA ĐỒNG NHẤT: VÙNG ĐỎ KHỚP 100% VỚI VÙNG TÍNH TOÁN BẮN
      // Nếu chưa vào tầm bắn thực tế hoặc bị vật cản (hitZone === null):
      // Đối thủ chỉ đang ở vùng vàng theo dõi (tầm bắn + 5m).
      // Lưu bóng vàng theo dõi và BỎ QUA NGAY LẬP TỨC!
      // TUYỆT ĐỐI KHÔNG TÍNH KHỚP VÀ KHÔNG BẮN KHI KHÔNG CÓ VÙNG ĐỎ!
      // ==========================================
      if (!hitZone) {
        shadows.push({
          enemy,
          shadowScreenX,
          shadowScreenY,
          shadowRadiusScreen,
          shadowWorldX,
          shadowWorldY,
          hasLead: !!enemy.hasLead,
          isInsideTracking: true,
          isMatched: false,
          diffShadow
        });
        continue;
      }

      // 3. ĐIỀU KIỆN KHỚP BẮN VÀO VÙNG ĐỎ:
      // Kiểm tra góc ngắm và đường đạn khớp chính xác với vùng đỏ hitZone
      const diffAimToLead = Math.abs(normalizeAngle(currentAimAngle - hitZone.targetAngle));
      const isAimInLeadZone = diffAimToLead <= hitZone.deltaAngle;

      const diffAimToDirect = Math.abs(normalizeAngle(currentAimAngle - hitZone.directBodyAngle));
      const isAimInDirectZone = diffAimToDirect <= hitZone.deltaAngle;

      const isRayIntersectShadow = !!getLineCircleIntersection(
        pMuzzleScreen,
        pEndScreen,
        { x: shadowScreenX, y: shadowScreenY },
        shadowRadiusScreen
      );

      const isRayIntersectBody = !!getLineCircleIntersection(
        pMuzzleScreen,
        pEndScreen,
        { x: enemyScreenX, y: enemyScreenY },
        enemyRadiusScreen
      );

      const rayCheck = checkRayBulletHit(localPos, localVel, enemy, weapon, currentAimAngle);
      const isBallisticHit = !!(rayCheck && rayCheck.isHit);

      const prevShadowPos = enemy._prevShadowScreen;
      const currShadowPos = { x: shadowScreenX, y: shadowScreenY };
      let isSweepIntersect = false;
      if (prevShadowPos) {
        isSweepIntersect = doSegmentsIntersect(prevShadowPos, currShadowPos, pMuzzleScreen, pEndScreen);
      }
      enemy._prevShadowScreen = currShadowPos;

      // KHỚP: Góc nhìn hoặc đường đạn khớp vào vùng đỏ / cái bóng trong tầm bắn
      const isMatched = (
        isAimInLeadZone ||
        isAimInDirectZone ||
        isRayIntersectShadow ||
        isRayIntersectBody ||
        isBallisticHit ||
        isSweepIntersect
      );

      shadows.push({
        enemy,
        shadowScreenX,
        shadowScreenY,
        shadowRadiusScreen,
        shadowWorldX,
        shadowWorldY,
        hasLead: !!enemy.hasLead,
        isInsideTracking: true,
        isMatched,
        diffShadow
      });

      if (isMatched) {
        const missDist = rayCheck ? rayCheck.dMin : Math.min(diffAimToLead, diffAimToDirect);
        if (missDist < minMissDist) {
          minMissDist = missDist;
          bestHitZone = hitZone;
          targetToFire = enemy;
        }
      } else if (!targetToFire && diffShadow < minViewDiff) {
        minViewDiff = diffShadow;
        bestHitZone = hitZone;
      }
    }

    state.autoFireTrackingSector = trackingSector;
    state.autoFireShadows = shadows;
    state.autoFireHitZone = bestHitZone;
    state.autoFireTarget = targetToFire;

    // BẮN DỨT KHOÁT: Bắt buộc phải có cả targetToFire VÀ bestHitZone (vùng đỏ đang hiển thị và khớp)
    const readyToShoot = isGunReadyToFire(player);
    if (targetToFire && bestHitZone && readyToShoot) {
      executeAutoFire(player, weapon);
    } else {
      if (state.autoFireActive) {
        disengageAutoFire();
      }
    }
  }

  /**
   * Discharges the weapon decisively:
   * - Hủy nạp đạn (Cancel reload) ngay lập tức nếu người chơi đang reload
   * - Súng liên thanh (Full-Auto): Giữ chuột xả liên tục đến khi mục tiêu ra khỏi vùng bắn
   * - Các loại súng còn lại (Non-Auto): Click 9 CPS liên tục từ phát đầu tiên (độ trễ 0ms)
   */
  function executeAutoFire(player, weapon) {
    const im = getInputManager();
    if (!im) return;

    // Bắn trong lúc nạp đạn (CHỈ KHI TRONG BĂNG CÒN ĐẠN)
    // Nếu hết đạn (clipAmmo === 0): Tuyệt đối KHÔNG ngắt nạp đạn dù cho vào tầm bắn
    if (player.action && player.action.type === 1) {
      const clipAmmo = getClipAmmoCount();
      if (clipAmmo === 0) return;

      try {
        // 1. Gửi lệnh Cancel tới server (InputActions.Cancel = 11)
        if (typeof im.addAction === 'function') {
          im.addAction(11);
        } else if (Array.isArray(im.actions)) {
          im.actions.push({ type: 11 });
        }
        // 2. Hủy trạng thái hiển thị reload trên UI Client
        if (window.UIManager?.action?.active) {
          window.UIManager.action.cancel();
        }
        player.action = null;
      } catch (_) {}
    }

    const item = player?.activeItem;
    const def = item?.definition || item;
    const id = (def?.idString || item?.idString || '').toLowerCase();
    // FireMode in Suroi: 0 = Single, 1 = Burst, 2 = Auto
    const fireMode = def?.fireMode !== undefined ? def.fireMode : (item?.fireMode !== undefined ? item.fireMode : 0);
    const isContinuous = (fireMode === 2 || fireMode === 'auto' || def?.auto === true ||
      id.includes('uzi') || id.includes('vector') || id.includes('mp5') || id.includes('mpx') ||
      id.includes('pp19') || id.includes('ak47') || id.includes('rpk') || id.includes('negev') ||
      id.includes('mg36') || id.includes('mg5') || id.includes('spear') || id.includes('as_val') ||
      id.includes('cz75a') || id.includes('saf200') || id.includes('yesaul') || id.includes('stoner'));
    const now = performance.now();

    if (isContinuous) {
      // Súng tiểu liên / liên thanh: Giữ chuột xả liên tục đến khi đối thủ ra khỏi vùng bắn
      im.attacking = true;
      state.autoFireActive = true;
    } else {
      // Các loại súng còn lại (Shotguns, Snipers, DMRs, Pistols): Click 9 CPS
      const cycleMs = 1000 / 9; // ~111.1ms

      // BẮN DỨT KHOÁT: Khi đối thủ/cái bóng vừa khớp (phát đầu tiên): click ngay lập tức 0ms, không chờ đợi
      if (!state.autoFireActive || lastSingleFireTime === 0) {
        im.attacking = true;
        lastSingleFireTime = now;
        state.autoFireActive = true;
        if (weapon.isDual) state.dualAltFire = !state.dualAltFire;
        return;
      }

      const elapsed = now - lastSingleFireTime;
      if (elapsed >= cycleMs) {
        im.attacking = true;
        lastSingleFireTime = now;
        if (weapon.isDual) state.dualAltFire = !state.dualAltFire;
      } else if (elapsed >= 35) {
        // Nhả chuột ngắn để server nhận diện từng phát click độc lập
        if (!state.isMouseDown) {
          im.attacking = false;
        }
      }
      state.autoFireActive = true;
    }
  }

  /**
   * Releases attack when crosshair exits the hit zone (preserves manual mouse if player is holding click)
   */
  function disengageAutoFire() {
    state.autoFireActive = false;
    lastSingleFireTime = 0;
    if (!state.isMouseDown) {
      const im = getInputManager();
      if (im) im.attacking = false;
    }
  }


  // ==========================================================
  // MODULE: src/aim/fullAssist.js
  // ==========================================================
  /**
   * Full Assist Engine (aim + fire automation)
   *
   * For EVERY scanned enemy:
   *   1. Compute the predicted (lead) impact point using the existing ballistic intercept data.
   *   2. Build a bullet line from the gun muzzle to that predicted point.
   *   3. Test the line against obstacles (same collision engine as bullet trajectory preview).
   *
   * Among enemies whose bullet line is CLEAR and in weapon range, one is picked as the target.
   * The controller (aim/controller.js) rotates the player toward the line angle using the
   * user-configured rotation speed; once the bullet path actually hits the predicted point,
   * this module fires: hold-attack for full-auto guns, rapid clicks for the rest (snipers etc.).
   */
  const BODY_RADIUS = 2.25;
  const FULL_ASSIST_RESUME_DELAY_MS = 2000; // auto aim/fire resumes after 2s without mouse movement

  const RICOCHET_MAX_TARGET_DIST = 55;   // same culling as the ricochet predictor
  const RICOCHET_CACHE_MS = 100;
  const ricochetCache = new Map();        // enemyKey -> { t, enemyPos, localPos, sol }

  /**
   * Ricochet line for an enemy with no direct shot. The enemy position is led by the TOTAL bullet
   * path length (muzzle -> wall(s) -> enemy), refined over two iterations.
   */
  function buildRicochetLine(enemy, localPos, weapon, playerLayer, nearbyReflective, now) {
    const enemyPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!enemyPos || !nearbyReflective.length) return null;
    const maxRicDist = Math.min(75, Math.max(55, (weapon.range || 120) * 0.85));
    if (Math.hypot(enemyPos.x - localPos.x, enemyPos.y - localPos.y) > maxRicDist) return null;

    const key = getEntityKey(enemy.player);
    const cached = ricochetCache.get(key);
    let sol;
    if (cached && now - cached.t < RICOCHET_CACHE_MS &&
        Math.hypot(enemyPos.x - cached.enemyPos.x, enemyPos.y - cached.enemyPos.y) < 0.8 &&
        Math.hypot(localPos.x - cached.localPos.x, localPos.y - cached.localPos.y) < 0.8) {
      sol = cached.sol;
    } else {
      const vel = enemy.enemyWorldVel || { vx: 0, vy: 0 };
      const Vb = Math.max(80, weapon.speed || 200);
      const seed = typeof state.assistedAngle === 'number' ? state.assistedAngle : 0;
      let targetPos = { x: enemyPos.x, y: enemyPos.y };
      sol = null;
      for (let i = 0; i < 2; i++) {
        const s = solveRicochetShot(localPos, targetPos, weapon, playerLayer, sol ? sol.angle : seed, nearbyReflective);
        if (!s) { sol = i === 0 ? null : sol; break; }
        sol = s;
        if (!config.leadPrediction) break;
        let len = 0;
        for (let k = 1; k < s.pointsWorld.length; k++) {
          len += Math.hypot(s.pointsWorld[k].x - s.pointsWorld[k - 1].x, s.pointsWorld[k].y - s.pointsWorld[k - 1].y);
        }
        const t = len / Vb;
        targetPos = { x: enemyPos.x + (vel.vx || 0) * t, y: enemyPos.y + (vel.vy || 0) * t };
      }
      ricochetCache.set(key, { t: now, enemyPos: { x: enemyPos.x, y: enemyPos.y }, localPos: { x: localPos.x, y: localPos.y }, sol });
      if (sol) sol = Object.assign({}, sol, { leadTarget: targetPos });
      ricochetCache.get(key).sol = sol;
    }
    if (!sol) return null;

    const pts = sol.pointsWorld;
    return {
      enemy,
      player: enemy.player,
      angle: sol.angle,
      start: pts[0],
      target: pts[pts.length - 1],
      end: pts[pts.length - 1],
      pointsWorld: pts,
      leadTarget: sol.leadTarget || enemyPos,
      dist: Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y),
      inRange: true,
      blocked: false,
      isRicochet: true,
      clear: true,
      hasLead: !!config.leadPrediction
    };
  }

  function resetFullAssistState() {
    if (state.fullAssistFiring) {
      state.fullAssistFiring = false;
      disengageAutoFire();
    }
    state.fullAssistLines = [];
    state.fullAssistTarget = null;
    state.fullAssistLine = null;
  }

  /**
   * Builds the bullet line from the muzzle to the predicted point of one enemy.
   */
  function buildEnemyLine(enemy, localPos, weapon, playerLayer) {
    const enemyPos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
    if (!enemyPos) return null;

    if (enemy.isSameFloor === false) {
      const dist = Math.hypot(enemyPos.x - localPos.x, enemyPos.y - localPos.y);
      return {
        enemy,
        player: enemy.player,
        angle: Math.atan2(enemyPos.y - localPos.y, enemyPos.x - localPos.x),
        start: { x: localPos.x, y: localPos.y },
        target: { x: enemyPos.x, y: enemyPos.y },
        end: { x: enemyPos.x, y: enemyPos.y },
        dist,
        inRange: false,
        blocked: true,
        diffLayer: true,
        clear: false,
        hasLead: false
      };
    }

    const useLead = config.leadPrediction && enemy.hasLead &&
      typeof enemy.impactWorldX === 'number' && typeof enemy.impactWorldY === 'number' &&
      typeof enemy.predictedAimAngle === 'number';

    const target = useLead ? { x: enemy.impactWorldX, y: enemy.impactWorldY } : { x: enemyPos.x, y: enemyPos.y };
    let angle = useLead ? enemy.predictedAimAngle : enemy.directAimAngle;
    if (typeof angle !== 'number' || isNaN(angle)) {
      angle = Math.atan2(target.y - localPos.y, target.x - localPos.x);
    }

    const offset = weapon.offset || 0;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const start = {
      x: localPos.x + cosA * 0.8 - sinA * offset,
      y: localPos.y + sinA * 0.8 + cosA * offset
    };
    const dist = Math.hypot(target.x - start.x, target.y - start.y);
    const end = { x: start.x + cosA * dist, y: start.y + sinA * dist };

    const maxRange = weapon.range || 120;
    const inRange = Math.hypot(target.x - localPos.x, target.y - localPos.y) <= maxRange;

    const hit = checkBulletObstacleIntersection(start, end, playerLayer);
    const blocked = !!(hit && hit.dist < dist - 1.2);

    return {
      enemy,
      player: enemy.player,
      angle,
      start,
      target,
      end: blocked ? hit.point : end,
      dist,
      inRange,
      blocked,
      clear: inRange && !blocked,
      hasLead: !!useLead
    };
  }
  function computeAllEnemyBulletLines(localPos, weapon, playerLayer, now = performance.now()) {
    const lines = [];
    let nearbyReflective = null;
    for (const enemy of state.enemies) {
      if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
      let line = buildEnemyLine(enemy, localPos, weapon, playerLayer);
      if (line && line.blocked && !line.diffLayer && config.ricochetPrediction) {
        if (!nearbyReflective) nearbyReflective = getNearbyReflectiveObstacles(localPos, playerLayer);
        const ric = buildRicochetLine(enemy, localPos, weapon, playerLayer, nearbyReflective, now);
        if (ric) line = ric;
      }
      if (line) lines.push(line);
    }
    if (ricochetCache.size > 64) ricochetCache.clear();
    return lines;
  }
  function isBulletLineAlignedAndClear(chosen, curAngle, localPos, weapon, playerLayer) {
    if (!chosen) return false;
    const diff = Math.abs(normalizeAngle(curAngle - chosen.angle));
    const tol = Math.max(0.02, Math.asin(Math.min(0.95, BODY_RADIUS * 0.7 / Math.max(BODY_RADIUS + 0.1, chosen.dist))));

    let aligned = diff <= tol;
    if (chosen.isRicochet) {
      const pm = getMuzzleWorld(localPos, curAngle, weapon);
      const maxRange = Math.max(15, weapon.range || 120);
      aligned = diff <= 0.015 ||
        !!evaluateRicochetAngle2Bounce(curAngle, pm, chosen.leadTarget, maxRange, playerLayer);
      if (aligned && diff > 0.035) aligned = false;
      return aligned;
    }

    if (!aligned) {
      const rc = checkRayBulletHit(localPos, state.localWorldVel, chosen.enemy, weapon, curAngle);
      aligned = !!(rc && rc.isHit);
    }
    if (!aligned) return false;

    const offset = weapon.offset || 0;
    const cosA = Math.cos(curAngle);
    const sinA = Math.sin(curAngle);
    const s = { x: localPos.x + cosA * 0.8 - sinA * offset, y: localPos.y + sinA * 0.8 + cosA * offset };
    const e = { x: s.x + cosA * chosen.dist, y: s.y + sinA * chosen.dist };
    const h = checkBulletObstacleIntersection(s, e, playerLayer);
    return !(h && h.dist < chosen.dist - 1.2);
  }
  function updateFullAssistTargeting() {
    const player = state.localPlayer;
    if (!config.enabled || !config.fullAssist || !player || player.dead || player.destroyed ||
        isMeleeWeapon(player) || isThrowableItem(player.activeItem)) {
      if (state.fullAssistFiring) {
        state.fullAssistFiring = false;
        disengageAutoFire();
      }
      if (!config.allAutomatic) {
        state.fullAssistLines = [];
      }
      state.fullAssistTarget = null;
      state.fullAssistLine = null;
      return;
    }

    const localPos = getPlayerWorldPosition(player);
    if (!localPos) {
      resetFullAssistState();
      return;
    }
    const weapon = getActiveWeaponData(player);
    const playerLayer = typeof player.layer === 'number' ? player.layer : 0;

    // 1. Line to EVERY scanned enemy
    const lines = computeAllEnemyBulletLines(localPos, weapon, playerLayer, performance.now());
    state.fullAssistLines = lines;

    // 1b. User is moving the mouse: hand control back for FULL_ASSIST_RESUME_DELAY_MS
    if (performance.now() - state.lastUserMouseMoveTime < FULL_ASSIST_RESUME_DELAY_MS) {
      state.fullAssistTarget = null;
      state.fullAssistLine = null;
      if (state.fullAssistFiring) {
        state.fullAssistFiring = false;
        disengageAutoFire();
      }
      return;
    }

    // 2. Pick target among clear lines (sticky on previous target to avoid flicker)
    // Direct shots take precedence; ricochet lines are used only when no direct shot exists
    const clearLines = lines.filter((l) => l.clear);
    const directLines = clearLines.filter((l) => !l.isRicochet);
    const candidates = directLines.length ? directLines : clearLines;
    let chosen = null;
    const prev = state.fullAssistLine;
    if (prev) chosen = candidates.find((l) => l.player === prev.player) || null;
    if (!chosen && candidates.length) {
      const cur = typeof state.assistedAngle === 'number' ? state.assistedAngle : 0;
      let best = Infinity;
      for (const l of candidates) {
        const score = Math.abs(normalizeAngle(l.angle - cur)) * 40 + l.dist; // angle first, distance as tiebreak
        if (score < best) { best = score; chosen = l; }
      }
    }
    state.fullAssistLine = chosen;
    state.fullAssistTarget = chosen ? chosen.enemy : null;

    if (!chosen && state.fullAssistFiring) {
      state.fullAssistFiring = false;
      disengageAutoFire();
    }
  }
  function updateFullAssistFiring() {
    const player = state.localPlayer;
    const chosen = state.fullAssistLine;
    if (!config.enabled || !config.fullAssist || !player || player.dead || player.destroyed ||
        !chosen || isMeleeWeapon(player) || isThrowableItem(player.activeItem)) {
      if (state.fullAssistFiring) {
        state.fullAssistFiring = false;
        disengageAutoFire();
      }
      return;
    }

    const localPos = getPlayerWorldPosition(player);
    if (!localPos) return;
    const weapon = getActiveWeaponData(player);
    const playerLayer = typeof player.layer === 'number' ? player.layer : 0;

    // 3. Fire only when the CURRENT bullet path (after rotation) really reaches the predicted point
    const curAngle = typeof state.assistedAngle === 'number' ? state.assistedAngle : chosen.angle;
    const ready = isBulletLineAlignedAndClear(chosen, curAngle, localPos, weapon, playerLayer);

    if (ready && isGunReadyToFire(player)) {
      executeAutoFire(player, weapon);
      state.fullAssistFiring = true;
    } else if (state.fullAssistFiring) {
      state.fullAssistFiring = false;
      disengageAutoFire();
    }
  }
  function updateFullAssist() {
    updateFullAssistTargeting();
    updateFullAssistFiring();
  }

  // ==========================================================
  // MODULE: src/aim/enemySight.js
  // ==========================================================
  /**
   * Enemy Gun Sight Simulator (Direct + Ricochet) & Additive Future-Position Auto Evade
   * Strictly separates Manual Auto Evade (General tab) from Bot Auto Evade (All Auto tab).
   */
  const esLastEvadeSideMap = new Map();
  let esManualEvadeWasActive = false;

  /**
   * Side-effect-free resolver for an enemy player's equipped firearm ballistics.
   * Never reads local InputManager/DOM HUD and never mutates global state.
   */
  function esGetEnemyWeaponData(enemyPlayer) {
    const item = enemyPlayer?.activeItem || enemyPlayer?.activeItemDefinition;
    if (!item) return null;
    if (isThrowableItem(item)) return null;

    const def = item.definition || item;
    if (
      def.defType === 13 || def.defType === 'melee' ||
      def.defType === 10 || def.defType === 'healing' ||
      def.defType === 19 || def.defType === 'throwable'
    ) {
      return null;
    }

    const isGun = (
      def.defType === 9 || def.defType === 'gun' ||
      !!def.ammoType || !!def.ballistics ||
      (typeof def.capacity === 'number' && def.capacity > 0) ||
      typeof def.fireDelay === 'number' || typeof def.reloadTime === 'number'
    );
    if (!isGun) return null;

    const idStr = (def.idString || item.idString || def.name || item.name || '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');
    const db = GUN_BALLISTICS[idStr] || null;

    let speed = 260;
    if (def.ballistics && typeof def.ballistics.speed === 'number') {
      speed = Math.max(50, Math.round(def.ballistics.speed * 1000));
    } else if (item.ballistics && typeof item.ballistics.speed === 'number') {
      speed = Math.max(50, Math.round(item.ballistics.speed * 1000));
    } else if (db && db.speed) {
      speed = db.speed;
    }

    let range = 120;
    if (def.ballistics && typeof def.ballistics.range === 'number') {
      range = def.ballistics.range;
    } else if (item.ballistics && typeof item.ballistics.range === 'number') {
      range = item.ballistics.range;
    } else if (typeof def.range === 'number') {
      range = def.range;
    } else if (typeof item.range === 'number') {
      range = item.range;
    } else if (db && db.range) {
      range = db.range;
    }

    const length = typeof def.length === 'number'
      ? def.length
      : (typeof item.length === 'number' ? item.length : (db ? db.length : 5.0));

    let offset = 0;
    if (typeof def.bulletOffset === 'number') offset = def.bulletOffset;
    else if (typeof item.bulletOffset === 'number') offset = item.bulletOffset;
    else if (db && typeof db.offset === 'number') offset = db.offset;

    return {
      name: def.name || item.name || idStr || 'Gun',
      speed,
      range,
      length,
      offset
    };
  }

  /**
   * Evaluates closest approach between a bullet ray segment and our simulated future position:
   *   P_me(t) = P_me_now + V_me * t, where t = t0 + s / Vb
   */
  function esEvaluateSegmentThreat(segStart, segEnd, t0, speed, localPos, localVel, localLayer, enemyKey, now) {
    const sdx = segEnd.x - segStart.x;
    const sdy = segEnd.y - segStart.y;
    const segLen = Math.hypot(sdx, sdy);
    if (segLen < 0.5) return null;

    const ux = sdx / segLen;
    const uy = sdy / segLen;
    const Vb = Math.max(60, speed || 260);

    const Dx = (localPos.x + localVel.x * t0) - segStart.x;
    const Dy = (localPos.y + localVel.y * t0) - segStart.y;
    const Wx = (localVel.x / Vb) - ux;
    const Wy = (localVel.y / Vb) - uy;
    const wLenSq = Wx * Wx + Wy * Wy;

    const sStar = wLenSq > 1e-9 ? clamp(-(Dx * Wx + Dy * Wy) / wLenSq, 0, segLen) : 0;
    const relX = Dx + Wx * sStar;
    const relY = Dy + Wy * sStar;
    const dMin = Math.hypot(relX, relY);
    const tHit = t0 + sStar / Vb;

    // Player radius is 2.25u -> 3.5u includes safe dodging margin before grazes
    if (sStar <= 0.25 || dMin > 3.5 || tHit > 1.25) return null;

    // Choose perpendicular normal (-uy, ux) pointing away from the incoming bullet ray
    const pLeftX = -uy;
    const pLeftY = ux;
    const sideDot = relX * pLeftX + relY * pLeftY;

    let side = 1;
    if (Math.abs(sideDot) >= 0.35) {
      side = sideDot >= 0 ? 1 : -1;
    } else {
      const prev = esLastEvadeSideMap.get(enemyKey);
      if (prev && now - prev.time < 350) {
        side = prev.side;
      } else {
        const velDot = localVel.x * pLeftX + localVel.y * pLeftY;
        side = velDot >= 0 ? 1 : -1;
      }
    }

    // Flip evade side if blocked by an obstacle/wall and the opposite perpendicular side has more clearance
    const probeDist = 4.2;
    const probeMain = {
      x: localPos.x + pLeftX * side * probeDist,
      y: localPos.y + pLeftY * side * probeDist
    };
    const blkMain = checkBulletObstacleIntersection(localPos, probeMain, localLayer);
    if (blkMain && blkMain.dist < 3.6) {
      const probeOpp = {
        x: localPos.x - pLeftX * side * probeDist,
        y: localPos.y - pLeftY * side * probeDist
      };
      const blkOpp = checkBulletObstacleIntersection(localPos, probeOpp, localLayer);
      const oppDist = blkOpp ? blkOpp.dist : probeDist;
      if (!blkOpp || oppDist > blkMain.dist + 0.6) {
        side = -side;
      }
    }

    esLastEvadeSideMap.set(enemyKey, { side, time: now });

    const evadeX = pLeftX * side;
    const evadeY = pLeftY * side;
    const predictedSelfPos = {
      x: localPos.x + localVel.x * tHit,
      y: localPos.y + localVel.y * tHit
    };
    const hitPointWorld = {
      x: segStart.x + ux * sStar,
      y: segStart.y + uy * sStar
    };
    const urgency = (1 / Math.max(0.08, tHit)) * Math.max(0.2, 1 - dMin / 4.2);

    return {
      dMin,
      tHit,
      urgency,
      evadeX,
      evadeY,
      rayDirX: ux,
      rayDirY: uy,
      predictedSelfPos,
      hitPointWorld,
      segStart,
      segEnd
    };
  }

  /**
   * Simulates all same-floor enemy firearm sights (direct + optional ricochets) and
   * computes future-position interception (P_me(t) = P_me_now + V_me * t using enemy gun bullet speed)
   * for Auto Evade (both Manual and Bot modes).
   */
  function updateEnemyGunSightsAndAutoEvade() {
    state.enemyGunSights = [];
    state.autoEvadeActive = false;
    state.autoEvadeVector = null;
    state.autoEvadeFuturePos = null;
    state.autoEvadeThreat = null;

    if (!config.enabled || !state.localPlayer) return;

    const manualEvadeEnabled = !config.allAutomatic && !!config.enemyGunSight && !!config.autoEvade;
    const botEvadeEnabled = !!config.allAutomatic && !!config.allAutoAutoEvade;
    const wantSights = !!config.enemyGunSight || botEvadeEnabled;
    if (!wantSights) return;

    const localPos = getPlayerWorldPosition(state.localPlayer);
    if (!localPos) return;

    const localLayer = typeof state.localPlayer.layer === 'number' ? state.localPlayer.layer : 0;
    const rawVx = state.localWorldVel?.vx || 0;
    const rawVy = state.localWorldVel?.vy || 0;
    const vMag = Math.hypot(rawVx, rawVy);
    const vScale = vMag > 45 ? (45 / vMag) : 1;
    const localVel = { x: rawVx * vScale, y: rawVy * vScale };

    const traceRicochet = (!!config.enemyGunSight && !!config.enemyGunSightRicochet) || botEvadeEnabled;
    const now = performance.now();

    for (const [k, rec] of esLastEvadeSideMap) {
      if (now - rec.time > 1500) esLastEvadeSideMap.delete(k);
    }

    let sumEvX = 0;
    let sumEvY = 0;
    let bestThreat = null;

    for (const enemy of state.enemies) {
      if (!enemy || !enemy.player || enemy.isDead || enemy.isDowned || enemy.player.dead || enemy.player.destroyed) continue;
      if (enemy.isSameFloor === false) continue;

      const w = esGetEnemyWeaponData(enemy.player);
      if (!w) continue;

      const ePos = enemy.enemyWorldPos || getPlayerWorldPosition(enemy.player);
      if (!ePos) continue;

      const rot = (typeof enemy.player.rotation === 'number' && !isNaN(enemy.player.rotation))
        ? enemy.player.rotation
        : enemy.player.container?.rotation;
      if (typeof rot !== 'number' || isNaN(rot)) continue;

      const cosA = Math.cos(rot);
      const sinA = Math.sin(rot);
      const muzzleLen = Math.max(1.8, w.length || 3.0);
      const offset = w.offset || 0;
      const maxRange = Math.max(15, w.range || 120);

      const pMuzzle = {
        x: ePos.x + cosA * muzzleLen - sinA * offset,
        y: ePos.y + sinA * muzzleLen + cosA * offset
      };
      const pRayStart = {
        x: ePos.x + cosA * 0.8 - sinA * offset,
        y: ePos.y + sinA * 0.8 + cosA * offset
      };
      const pEndMax = {
        x: pMuzzle.x + cosA * maxRange,
        y: pMuzzle.y + sinA * maxRange
      };

      const enemyLayer = typeof enemy.layer === 'number' ? enemy.layer : localLayer;
      const hit = checkBulletObstacleIntersection(pRayStart, pEndMax, enemyLayer);
      const primaryEnd = hit ? hit.point : pEndMax;
      const primaryDist = Math.hypot(primaryEnd.x - pMuzzle.x, primaryEnd.y - pMuzzle.y);
      const isReflectiveHit = !!(hit && canReflectBullets(hit.obstacle) && hit.normal);

      const reflectedRays = [];
      if (traceRicochet && isReflectiveHit) {
        let currDir = { x: cosA, y: sinA };
        let currHit = hit;
        let remainingRange = Math.max(15, maxRange - hit.dist);
        let bounceCount = 0;

        while (currHit && canReflectBullets(currHit.obstacle) && currHit.normal && bounceCount < 3 && remainingRange > 1.0) {
          bounceCount++;
          const dot = currDir.x * currHit.normal.x + currDir.y * currHit.normal.y;
          const rx = currDir.x - 2 * dot * currHit.normal.x;
          const ry = currDir.y - 2 * dot * currHit.normal.y;
          const rl = Math.hypot(rx, ry) || 1;
          const nextDir = { x: rx / rl, y: ry / rl };

          const startNudged = {
            x: currHit.point.x + currHit.normal.x * 0.22 + nextDir.x * 0.08,
            y: currHit.point.y + currHit.normal.y * 0.22 + nextDir.y * 0.08
          };
          const endMax = {
            x: startNudged.x + nextDir.x * remainingRange,
            y: startNudged.y + nextDir.y * remainingRange
          };

          const nextHit = checkBulletObstacleIntersection(startNudged, endMax, enemyLayer, null);
          const endPt = nextHit ? nextHit.point : endMax;
          const segDist = Math.hypot(endPt.x - startNudged.x, endPt.y - startNudged.y);
          remainingRange -= segDist;

          reflectedRays.push({
            bounceIndex: bounceCount,
            startWorld: currHit.point,
            endWorld: endPt,
            dir: nextDir,
            distWorld: segDist,
            hitObstacle: nextHit ? nextHit.obstacle : null,
            isReflectiveEnd: !!(nextHit && canReflectBullets(nextHit.obstacle))
          });

          currDir = nextDir;
          currHit = nextHit;
        }
      }

      const eKey = getEntityKey(enemy.player);
      let sightBestThreat = esEvaluateSegmentThreat(
        pMuzzle, primaryEnd, 0, w.speed, localPos, localVel, localLayer, `${eKey}_0`, now
      );

      let accumTime = primaryDist / Math.max(60, w.speed || 260);
      for (let rIdx = 0; rIdx < reflectedRays.length; rIdx++) {
        const seg = reflectedRays[rIdx];
        const rThreat = esEvaluateSegmentThreat(
          seg.startWorld, seg.endWorld, accumTime, w.speed, localPos, localVel, localLayer, `${eKey}_r${rIdx + 1}`, now
        );
        if (rThreat && (!sightBestThreat || rThreat.urgency > sightBestThreat.urgency)) {
          sightBestThreat = rThreat;
        }
        accumTime += seg.distWorld / Math.max(60, w.speed || 260);
      }

      if (sightBestThreat && (manualEvadeEnabled || botEvadeEnabled || config.enemyGunSight)) {
        sumEvX += sightBestThreat.evadeX * sightBestThreat.urgency;
        sumEvY += sightBestThreat.evadeY * sightBestThreat.urgency;
        if (!bestThreat || sightBestThreat.urgency > bestThreat.urgency) {
          bestThreat = {
            enemy,
            dist: sightBestThreat.dMin,
            time: sightBestThreat.tHit,
            urgency: sightBestThreat.urgency,
            rayDir: { x: sightBestThreat.rayDirX, y: sightBestThreat.rayDirY },
            hitPointWorld: sightBestThreat.hitPointWorld,
            predictedSelfPos: sightBestThreat.predictedSelfPos,
            segStart: sightBestThreat.segStart,
            segEnd: sightBestThreat.segEnd
          };
        }
      }

      state.enemyGunSights.push({
        enemy,
        player: enemy.player,
        weaponName: w.name,
        speed: w.speed,
        range: w.range,
        startWorld: pMuzzle,
        endWorld: primaryEnd,
        dir: { x: cosA, y: sinA },
        blocked: !!hit,
        hitPointWorld: hit ? hit.point : null,
        hitObstacle: hit ? hit.obstacle : null,
        isReflectiveHit,
        reflectedRays,
        threatensPlayer: !!sightBestThreat,
        threatDist: sightBestThreat ? sightBestThreat.dMin : Infinity,
        threatTime: sightBestThreat ? sightBestThreat.tHit : Infinity,
        predictedSelfPos: sightBestThreat ? sightBestThreat.predictedSelfPos : null
      });
    }

    const evMag = Math.hypot(sumEvX, sumEvY);
    if (evMag > 1e-6 && bestThreat) {
      state.autoEvadeActive = true;
      state.autoEvadeVector = { x: sumEvX / evMag, y: sumEvY / evMag };
      state.autoEvadeFuturePos = bestThreat.predictedSelfPos;
      state.autoEvadeThreat = bestThreat;
    }
  }

  function esRestorePhysicalMovement(im) {
    if (!im || !im.movement) return;
    const up = !!movementKeys.up;
    const down = !!movementKeys.down;
    const left = !!movementKeys.left;
    const right = !!movementKeys.right;
    im.movement.up = up;
    im.movement.down = down;
    im.movement.left = left;
    im.movement.right = right;
    im.movement.moving = up || down || left || right;
  }

  /**
   * Applies additive perpendicular auto-evade ONLY during manual/non-bot play.
   * Never overwrites player's own movement direction — adds perpendicular evasion vector to it.
   */
  function applyManualAutoEvade() {
    const allowManualEvade = config.enabled && !config.allAutomatic && !!config.enemyGunSight && !!config.autoEvade;
    const im = getInputManager();

    if (!allowManualEvade || !state.autoEvadeActive || !state.autoEvadeVector) {
      if (esManualEvadeWasActive) {
        esRestorePhysicalMovement(im);
        esManualEvadeWasActive = false;
      }
      return;
    }

    if (!im || !im.movement) return;

    let bx = (movementKeys.right ? 1 : 0) - (movementKeys.left ? 1 : 0);
    let by = (movementKeys.down ? 1 : 0) - (movementKeys.up ? 1 : 0);
    const bLen = Math.hypot(bx, by);
    if (bLen > 0) {
      bx /= bLen;
      by /= bLen;
    }

    const ev = state.autoEvadeVector;
    let cx = bx + ev.x;
    let cy = by + ev.y;

    // Anti-cancellation guard: if user movement opposes ev, prefer perpendicular user key if safe, else evade vector
    if (bLen > 0 && Math.hypot(cx, cy) < 0.35) {
      const threatDir = state.autoEvadeThreat?.rayDir;
      const perpToBullet = threatDir && Math.abs(bx * threatDir.x + by * threatDir.y) < 0.45;
      if (perpToBullet) {
        cx = bx;
        cy = by;
      } else {
        cx = ev.x;
        cy = ev.y;
      }
    }

    const cLen = Math.hypot(cx, cy) || 1;
    const ux = cx / cLen;
    const uy = cy / cLen;
    const thresh = 0.3827;

    const up = uy < -thresh;
    const down = uy > thresh;
    const left = ux < -thresh;
    const right = ux > thresh;

    im.movement.up = up;
    im.movement.down = down;
    im.movement.left = left;
    im.movement.right = right;
    im.movement.moving = up || down || left || right;
    im.movementAngle = Math.atan2(uy, ux);
    esManualEvadeWasActive = true;
  }

  // ==========================================================
  // MODULE: src/ai/sense.js
  // ==========================================================
  /**
   * All Automatic: Self Sensing, Full Gun/Melee Database, Scope/DOM Readers & Throttled Action Dispatchers
   */
  const AI_PACK_CAPACITIES = [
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
  const AI_EPHEMERAL_AMMO = new Set([
    'power_cell', 'seed', 'needle', 'plumpkin_ammo', 'bb', 'icicle'
  ]);

  // Complete Suroi gun database matching common/src/definitions/items/guns.ts
  // tier: S=4, A=3, B=2, C=1, D=0
  const AI_GUN_DB = {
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
  const AI_MELEE_DB = {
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
  function aiNormalizeWeaponId(rawIdOrName, bgImageStyle = '') {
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
  function aiGetUIManager() {
    return window.__SUROI_UI_MANAGER__ || window.UIManager || null;
  }
  function aiGetItemCount(id, uim) {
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
  function aiIsItemSlotFull(id, count, cap) {
    if (typeof document !== 'undefined') {
      const slotEl = document.getElementById(`${id}-slot`);
      if (slotEl && slotEl.classList.contains('full')) return true;
    }
    return count >= cap;
  }
  function aiGetActiveWeaponIndex(uim) {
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
  function aiGetActiveClipAmmo(uim) {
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
  function aiGetWeaponSlotInfo(uim, slotIndex, player) {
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
  function aiClassifyAndScoreGun(def, totalAmmo = Infinity) {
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
  function aiScoreMelee(def) {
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
  function aiReadGasAndMap(localPos) {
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
  function aiReadSelfSense(now = performance.now()) {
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
  function aiEquipSlot(im, slot, currentActiveSlot, now = performance.now()) {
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
  function aiUseConsumable(idString, now = performance.now()) {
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
  function aiSendLoot(im, now = performance.now()) {
    if (!im) return false;
    if (now - aiLastActionTimes.loot < 140) return false;
    aiLastActionTimes.loot = now;
    const sent = aiPushInputAction(im, 15); // InputActions.Loot = 15
    if ((!sent || typeof im.addAction !== 'function') && typeof document !== 'undefined') {
      aiTryClickVisiblePrompt(null, /\b(open|close|revive|door|gate|lever|button|airdrop|launcher|gun|rifle|pistol|shotgun|sniper|smg|lmg|dmr)\b/i);
    }
    return sent;
  }
  function aiSendInteract(im, now = performance.now()) {
    if (!im) return false;
    if (now - aiLastActionTimes.interact < 240) return false;
    aiLastActionTimes.interact = now;
    const sent = aiPushInputAction(im, 9); // InputActions.Interact = 9
    if ((!sent || typeof im.addAction !== 'function') && typeof document !== 'undefined') {
      aiTryClickVisiblePrompt(null, /\b(revive)\b/i);
    }
    return sent;
  }
  function aiSendReload(im, now = performance.now()) {
    if (!im) return false;
    if (now - aiLastActionTimes.reload < 350) return false;
    aiLastActionTimes.reload = now;
    return aiPushInputAction(im, 10); // InputActions.Reload = 10
  }
  function aiSendCancel(im, now = performance.now()) {
    if (!im) return false;
    if (now - aiLastActionTimes.cancel < 200) return false;
    aiLastActionTimes.cancel = now;
    return aiPushInputAction(im, 11); // InputActions.Cancel = 11
  }
  function aiGetReloadRemainingSec(uim, player, reloadStartedAt, now = performance.now()) {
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
  function aiGetKillCount(uim) {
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
  function aiSendRandomEquippedEmote(im) {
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

  // ==========================================================
  // MODULE: src/ai/worldMemory.js
  // ==========================================================
  /**
   * All Automatic: Smart Ground Loot Engine (Exact Lootability + Upgrades + Blacklist),
   * Container/Toilet Selector (Hardness/Piercing Aware), Building Exploration & Tactical Cover Finder
   */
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
  function wmResetIfNewPlayer(playerId) {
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
  function wmGetObjectKey(obj) {
    if (!obj) return '';
    if (obj.id !== undefined) return String(obj.id);
    const p = wmGetObjectPos(obj);
    const idStr = obj.definition?.idString || obj.idString || 'obj';
    return p ? `${idStr}_${Math.round(p.x)}_${Math.round(p.y)}` : idStr;
  }
  function wmMarkVisited(key) {
    if (key) wmVisitedBuildings.add(key);
  }
  function wmMarkUnreachable(key, now, durationMs = 15000) {
    if (!key) return;
    wmUnreachableMap.set(key, now + durationMs);
    if (wmUnreachableMap.size > 160) {
      for (const [k, exp] of wmUnreachableMap.entries()) {
        if (now >= exp) wmUnreachableMap.delete(k);
      }
    }
  }
  function wmIsUnreachable(key, now) {
    if (!key) return false;
    const exp = wmUnreachableMap.get(key);
    if (!exp) return false;
    if (now >= exp) {
      wmUnreachableMap.delete(key);
      return false;
    }
    return true;
  }
  function wmRecordPickupAttempt(key, now, maxTries = 4) {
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
  function wmClearPickupAttempts(key) {
    if (key) wmPickupAttempts.delete(key);
  }

  const WM_LOOT_CACHE_MS = 25;
  const WM_BLD_CACHE_MS = 180;
  let wmCachedLootList = null;
  let wmCachedLootAt = 0;
  let wmCachedBldList = null;
  let wmCachedBldAt = 0;
  function wmCollectAllLoot(pool) {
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
  function wmCollectAllBuildings(pool) {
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
  function wmCheckInventoryRejectionBanner(localPos, allLoots, now) {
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
  function wmIsPointSafeFromGas(pt, gasInfo, margin = 10) {
    if (!pt || !gasInfo || gasInfo.gasState === 0 || !gasInfo.hasLiveRedGas) return true;
    // Strictly guard against the LIVE RED DAMAGING GAS circle only (never restrict by future preview circle!)
    const safeMargin = Math.max(10, margin);
    const dCurrent = Math.hypot(pt.x - gasInfo.gasCenter.x, pt.y - gasInfo.gasCenter.y);
    if (dCurrent >= Math.max(6, gasInfo.gasRadius - safeMargin)) return false;
    return true;
  }
  function wmGetObjectPos(obj) {
    if (!obj) return null;
    if (obj.position && typeof obj.position.x === 'number' && typeof obj.position.y === 'number') {
      return obj.position;
    }
    if (obj.container?.position && typeof obj.container.position.x === 'number') {
      return { x: obj.container.position.x / 20, y: obj.container.position.y / 20 };
    }
    return null;
  }
  function wmGetObstacleRadius(obs) {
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
  function wmEvaluateLootItemUtility(loot, sense, localPos, nearestEnemyDist, allLoots) {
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
  function wmEvaluateBestGroundLoot(pool, sense, localPos, playerLayer, nearestEnemyDist, now, allLootsInput = null) {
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
  function wmEvaluateOpportunisticLoot(pool, sense, localPos, playerLayer, now, allLootsInput = null) {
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
  function wmEvaluateBestContainer(obstacles, sense, localPos, playerLayer, now) {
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
  function wmFindExplorationTarget(pool, sense, localPos, playerLayer, now, hasLocalGoalNearby) {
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
  function wmFindTacticalCover(localPos, threatPos, obstacles, sense, playerLayer, buildings = null, enemies = null) {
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
  function wmIsBuildingEscapeActive(now = performance.now()) {
    return !!(wmEscapeTargetPos && now < wmEscapeActiveUntil);
  }
  function wmUpdateAndGetBuildingEscape(ctx) {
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

  // ==========================================================
  // MODULE: src/ai/utilityScale.js
  // ==========================================================
  /**
   * All Automatic — Phase 1: Unified [0 - 100] Orthogonal Utility Scale
   * Single source of truth for item values, container expected values, and combat/survival states
   * across 15 zero-overlap categories.
   */
  const US_GUN_SCORES = {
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
  const US_MELEE_SCORES = {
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
  const US_VEST_SCORES = [0, 100, 200, 300, 400];
  const US_HELMET_SCORES = [0, 100, 200, 300, 400];
  const US_BACKPACK_SCORES = [0, 100, 200, 300, 400];
  const US_SCOPE_SCORES = {
    '1x_scope': 0,
    '2x_scope': 38,
    '4x_scope': 70,
    '8x_scope': 90,
    '15x_scope': 100,
    '16x_scope': 100
  };
  const US_CATEGORY_WEIGHTS = {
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
  const US_CATEGORY_D0 = {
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
  function usGetGunScore(defOrId, isDualOverride = false) {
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
  function usGetMeleeScore(defOrId) {
    if (!defOrId) return 10;
    const raw = typeof defOrId === 'string' ? defOrId : (defOrId.idString || defOrId.name || '');
    const norm = aiNormalizeWeaponId(raw, '');
    if (!norm) return 10;
    if (typeof US_MELEE_SCORES[norm] === 'number') return US_MELEE_SCORES[norm];
    return 34;
  }
  function usGetAmmoScore(totalBullets, magCapacity, packCap = Infinity) {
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
  function usGetCapacityScore(count, maxCap) {
    if (!Number.isFinite(maxCap) || maxCap <= 0) return 100;
    if (count <= 0) return 0;
    return clamp(Math.pow(clamp(count / maxCap, 0, 1), 0.52) * 100, 0, 100);
  }
  function usGetThrowableScore(count, maxCap) {
    if (count <= 0) return 0;
    const cap = Math.max(1, Number.isFinite(maxCap) ? maxCap : 3);
    const n = Math.min(cap, count);
    const denom = 1 - Math.pow(0.55, cap);
    if (denom <= 1e-6) return 100;
    return clamp(100 * ((1 - Math.pow(0.55, n)) / denom), 0, 100);
  }
  function usGetKillScore(enemy, hasUsableGun) {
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
  function usGetRetreatScore(hpPercent) {
    if (hpPercent <= 20) return 80;
    if (hpPercent <= 35) return 20;
    if (hpPercent <= 55) return 10;
    return 0;
  }
  function usGetGasScore(gas) {
    if (!gas || gas.gasState === 0 || !gas.hasLiveRedGas) return 0;
    if (gas.inGas) return 95;
    if (gas.needGasRotate) return 76;
    return 0;
  }
  function usGetHazardScore(hazard) {
    if (!hazard) return 0;
    const r = Math.max(4, hazard.radius || 10);
    return hazard.dist < r * 0.7 ? 100 : 96;
  }
  function usClassifyContainer(obs) {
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
  function usGetContainerBaseScore(obs) {
    return usClassifyContainer(obs).baseScore;
  }

  // ==========================================================
  // MODULE: src/ai/priorityMatrix.js
  // ==========================================================
  /**
   * All Automatic — Phase 2: Goal Priority Matrix Engine
   * Computes marginal utility gain (ΔV), applies Category Weights (W_cat),
   * spatial distance decay (EffectiveDist / D_0), sticky hysteresis (+8), and exposure risk (R_danger).
   */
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
  function pmEvaluateGroundLootDelta(loot, sense, localPos, nearestEnemyDist, allLoots) {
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
  function pmBuildGoalPriorityMatrix(ctx, stickyKey = null) {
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

  // ==========================================================
  // MODULE: src/ai/tourPlanner.js
  // ==========================================================
  /**
   * All Automatic — Phase 3 (Layer A): Short-Horizon Multi-Goal Tour Planner
   * Solves exact Tiny-K permutations (k <= 3) to visit high-value nearby stops (e.g. Vest -> Gun -> Enemy)
   * with minimal detour distance, and emits a clean MovementOrder contract to movementController.js.
   */
  const TP_REPLAN_MS = 550;
  const TP_MIN_COMMIT_MS = 3000;
  const TP_EMERGENCY_PREEMPT_PRIORITY = 85;

  let tpActiveTour = [];
  let tpLastPlanAt = 0;
  let tpProgressPos = null;
  let tpProgressAt = 0;
  let tpObsTrack = { key: null, scale: 1, hp: 100, at: 0 };
  let tpCommittedKey = null;
  let tpCommittedAt = 0;
  function tpResetState() {
    tpActiveTour = [];
    tpLastPlanAt = 0;
    tpProgressPos = null;
    tpProgressAt = 0;
    tpObsTrack = { key: null, scale: 1, hp: 100, at: 0 };
    tpCommittedKey = null;
    tpCommittedAt = 0;
    state.allAutoTourStops = [];
  }
  function tpGetStickyKey() {
    return tpActiveTour.length > 0 && tpActiveTour[0] ? tpActiveTour[0].key : null;
  }

  function tpSyncGoalLiveRef(stop, ctx) {
    if (!stop) return null;
    if (wmIsUnreachable(stop.key, ctx.now)) return null;

    if (stop.kind === 'loot') {
      let lootObj = stop.lootRef;
      if (!lootObj || lootObj.destroyed || lootObj.dead) {
        lootObj = ctx.allLoots.find((l) => l && !l.destroyed && !l.dead && String(l.id ?? '') === stop.key) || null;
      }
      if (!lootObj || lootObj.destroyed || lootObj.dead) return null;
      const evalRes = pmEvaluateGroundLootDelta(lootObj, ctx.sense, ctx.localPos, ctx.nearestEnemyDist, ctx.allLoots);
      if (!evalRes) return null;
      const pos = wmGetObjectPos(lootObj);
      if (!pos) return null;
      stop.lootRef = lootObj;
      stop.pos = pos;
      stop.equipSlotBeforeLoot = evalRes.equipSlotBeforeLoot;
      stop.label = evalRes.label;
      return stop;
    }

    if (stop.kind === 'container') {
      const obs = stop.obsRef;
      if (!obs || obs.destroyed || obs.dead) return null;
      const def = obs.definition || {};
      const isUnlockable = !!(def.airdrop || def.isActivatable);
      const isUnlocking = !!(stop.isAirdrop && def.isActivatable && obs.activated);
      if (isUnlockable && obs.activated && !isUnlocking) return null;
      if (!isUnlockable && !isUnlocking && !canMeleeBreakObstacle(obs, ctx.sense.melee)) return null;
      const pos = wmGetObjectPos(obs);
      if (!pos) return null;
      stop.pos = pos;
      stop.isUnlockingAirdrop = isUnlocking;
      stop.requiresInteract = isUnlockable && !obs.activated;
      return stop;
    }

    if (stop.kind === 'enemy') {
      const p = stop.enemy?.player;
      if (!p || p.dead || p.destroyed) return null;
      const ep = stop.enemy.enemyWorldPos || getPlayerWorldPosition(p);
      if (!ep) return null;
      stop.pos = ep;
      stop.isSameFloor = stop.enemy.isSameFloor !== false;
      stop.layer = typeof p.layer === 'number' ? p.layer : ctx.sense.playerLayer;
      return stop;
    }

    if (stop.kind === 'hazard' || stop.cat === 'CAT_14') {
      const hzList = Array.isArray(ctx.hazards) ? ctx.hazards : [];
      const aliveHz = hzList.find((h) => {
        if (!h || (h.isC4 && !h.activated) || h.dist >= h.radius) return false;
        if (stop.hazardId !== undefined && h.id !== undefined && h.id === stop.hazardId) return true;
        return stop.hazard ? Math.hypot(h.x - stop.hazard.x, h.y - stop.hazard.y) <= 4.0 : false;
      });
      if (!aliveHz) return null;
      stop.hazard = aliveHz;
      return stop;
    }

    if (stop.kind === 'escape_building') {
      if (!wmIsBuildingEscapeActive(ctx.now)) return null;
      return stop;
    }

    if (stop.kind === 'explore') {
      const d = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
      if (d < 11.0) {
        wmMarkVisited(stop.key);
        return null;
      }
      return stop;
    }

    return stop;
  }

  function tpCheckStagnation(activeStop, ctx) {
    if (!activeStop) return false;
    if (activeStop.kind !== 'loot' && activeStop.kind !== 'container' && activeStop.kind !== 'explore') {
      tpProgressPos = null;
      return true;
    }

    if (activeStop.kind === 'container' && activeStop.obsRef) {
      const obs = activeStop.obsRef;
      const surf = getClosestPointOnObstacle(obs, ctx.localPos);
      const meleeReach = ctx.sense.melee.offsetDist + ctx.sense.melee.radius + 0.65;
      if (surf && surf.dist <= meleeReach) {
        const curScale = typeof obs.scale === 'number' ? obs.scale : 1;
        const curHp = typeof obs.health === 'number' ? obs.health : 100;
        if (tpObsTrack.key !== activeStop.key || curScale < tpObsTrack.scale - 0.005 || curHp < tpObsTrack.hp - 0.5) {
          tpObsTrack = { key: activeStop.key, scale: curScale, hp: curHp, at: ctx.now };
        } else if (ctx.now - tpObsTrack.at > (activeStop.isUnlockingAirdrop ? 2600 : 3200)) {
          wmMarkUnreachable(activeStop.key, ctx.now, 22000);
          return false;
        }
        return true;
      }
    }

    if (!tpProgressPos || Math.hypot(ctx.localPos.x - tpProgressPos.x, ctx.localPos.y - tpProgressPos.y) >= 1.2) {
      tpProgressPos = { x: ctx.localPos.x, y: ctx.localPos.y };
      tpProgressAt = ctx.now;
    } else if (ctx.now - tpProgressAt > 3400) {
      if (activeStop.kind === 'explore') wmMarkVisited(activeStop.key);
      wmMarkUnreachable(activeStop.key, ctx.now, 22000);
      return false;
    }
    return true;
  }

  function tpSegCostWithWalls(aPos, bPos, playerLayer, meleeInfo, ignoreObs) {
    const rawD = Math.hypot(bPos.x - aPos.x, bPos.y - aPos.y);
    if (rawD < 3.5) return rawD;
    const hit = checkBulletObstacleIntersection(aPos, bPos, playerLayer, ignoreObs || null);
    if (!hit) return rawD;
    const obs = hit.obstacle;
    const def = obs?.definition;
    const isRedWall = !obs || obs.isBuilding || obs.type === 4 || !!def?.isWall || !!def?.isWindow || !canMeleeBreakObstacle(obs, meleeInfo);
    return rawD + (isRedWall ? 28 : 8);
  }

  /**
   * Pure Score-First General Tour Builder (ZERO category special cases):
   *  1. Highest-priority goal `primary = rankedGoals[0]` goes FIRST.
   *  2. Only inserts another goal `g` before `primary` if `g` lies straight on the way
   *     (detour <= 3.0u with Red-wall penalty) and `primary.priority < 95`.
   *  3. Appends remaining top goals after `primary` as the short-horizon preview chain.
   */
  function tpBuildScoreFirstTour(localPos, rankedGoals, enemyHasDirectLOS, playerLayer, meleeInfo) {
    if (!Array.isArray(rankedGoals) || rankedGoals.length === 0) return [];
    const primary = rankedGoals[0];
    if (!primary || !primary.pos) return [];

    // High-urgency survival emergencies: go straight to primary with zero detours
    if (primary.isSurvivalEmergency || primary.priority >= 95 && !primary.isMandatoryGearUpgrade) {
      return [primary];
    }

    const baseCost = tpSegCostWithWalls(localPos, primary.pos, playerLayer, meleeInfo, primary.obsRef);
    const onWay = [];
    const afterPrimary = [];

    const maxCheck = Math.min(rankedGoals.length, 6);
    for (let i = 1; i < maxCheck; i++) {
      const g = rankedGoals[i];
      if (!g || !g.pos || g.key === primary.key) continue;
      if (g.priority < 4.5) continue;

      // Never prepend a non-gear item ahead of a mandatory higher-level Vest/Helmet/Backpack upgrade
      const canPrepend =
        g.isSameFloor !== false &&
        (!primary.isMandatoryGearUpgrade || !!g.isMandatoryGearUpgrade) &&
        !(enemyHasDirectLOS && g.cat === 'CAT_10' && !g.isAirdrop);

      if (canPrepend && onWay.length < 2) {
        const c1 = tpSegCostWithWalls(localPos, g.pos, playerLayer, meleeInfo, g.obsRef);
        const c2 = tpSegCostWithWalls(g.pos, primary.pos, playerLayer, meleeInfo, primary.obsRef);
        const detour = (c1 + c2) - baseCost;
        if (detour <= 3.0 && c1 < baseCost) {
          onWay.push({ goal: g, dFromBot: Math.hypot(g.pos.x - localPos.x, g.pos.y - localPos.y) });
          continue;
        }
      }

      if (afterPrimary.length < 2) {
        afterPrimary.push(g);
      }
    }

    onWay.sort((a, b) => a.dFromBot - b.dFromBot);

    const out = [];
    const seen = new Set();
    for (const item of onWay) {
      if (!seen.has(item.goal.key)) {
        seen.add(item.goal.key);
        // Tag on-way stops so their own primary anchor NEVER preempts them on the next frame!
        out.push(Object.assign({}, item.goal, { _isOnWayFor: primary.key }));
      }
    }
    if (!seen.has(primary.key)) {
      seen.add(primary.key);
      out.push(primary);
    }
    for (const g of afterPrimary) {
      if (!seen.has(g.key) && out.length < 4) {
        seen.add(g.key);
        out.push(g);
      }
    }
    return out;
  }

  /**
   * Computes / refreshes the active short-horizon tour with strict Stop_1 lock (+20 preempt threshold)
   * and returns a clean MovementOrder for movementController.js.
   */
  function tpBuildMovementOrder(matrix, ctx) {
    let forceReplan = false;
    if (tpActiveTour.length > 0) {
      const syncedFirst = tpSyncGoalLiveRef(tpActiveTour[0], ctx);
      if (!syncedFirst || !tpCheckStagnation(syncedFirst, ctx)) {
        tpActiveTour.shift();
        tpProgressPos = null;
        forceReplan = true;
      } else {
        tpActiveTour[0] = syncedFirst;
      }
    }

    const topGoal = matrix.topGoal;
    const curFirst = tpActiveTour[0] || null;
    const curLive = curFirst ? matrix.rankedGoals.find((g) => g.key === curFirst.key) : null;
    const curEffective = curLive || curFirst;

    // Keep transient computed goals (gas / hazard / dodge / retreat) synced with matrix existence;
    // concrete physical goals (loot / container / enemy / escape_building) stay locked as long as tpSyncGoalLiveRef says they are alive!
    const isTransientGoal = !!(
      curFirst &&
      (curFirst.kind === 'gas' || curFirst.kind === 'hazard' || curFirst.kind === 'dodge' || curFirst.kind === 'retreat' || curFirst.cat === 'CAT_14' || curFirst.cat === 'CAT_16')
    );
    const curDroppedFromMatrix = !!(isTransientGoal && !curLive);

    // Track commitment timestamp whenever Stop_1 changes
    if (curFirst && curFirst.key !== tpCommittedKey) {
      tpCommittedKey = curFirst.key;
      tpCommittedAt = ctx.now;
    } else if (!curFirst) {
      tpCommittedKey = null;
      tpCommittedAt = 0;
    }

    const isConcreteGoal = !!(curFirst && curFirst.kind !== 'explore');
    const inMinCommitWindow = isConcreteGoal && (ctx.now - tpCommittedAt < TP_MIN_COMMIT_MS);
    const isSelfPrimaryPreempt = !!(topGoal && curFirst && curFirst._isOnWayFor && topGoal.key === curFirst._isOnWayFor);

    const curPriority = curEffective ? (curEffective.priority || 0) : 0;
    const emergencyPreempt = !!(
      topGoal &&
      curEffective &&
      topGoal.key !== curEffective.key &&
      !isSelfPrimaryPreempt &&
      (
        (topGoal.isSurvivalEmergency && !curEffective.isSurvivalEmergency) ||
        (topGoal.isSurvivalEmergency && curEffective.isSurvivalEmergency && topGoal.priority > curPriority + 10) ||
        (!curEffective.isSurvivalEmergency && !curEffective.isMandatoryGearUpgrade && topGoal.isMandatoryGearUpgrade) ||
        (!curEffective.isSurvivalEmergency && topGoal.priority >= TP_EMERGENCY_PREEMPT_PRIORITY && topGoal.priority > curPriority + 10)
      )
    );
    const preemptByPlus20 = !!(
      !inMinCommitWindow &&
      topGoal &&
      curEffective &&
      topGoal.key !== curEffective.key &&
      !isSelfPrimaryPreempt &&
      !curEffective.isSurvivalEmergency &&
      topGoal.priority > curPriority + 20
    );

    if (forceReplan || tpActiveTour.length === 0 || emergencyPreempt || preemptByPlus20 || curDroppedFromMatrix) {
      tpActiveTour = tpBuildScoreFirstTour(
        ctx.localPos,
        matrix.rankedGoals,
        matrix.enemyHasDirectLOS,
        ctx.sense.playerLayer,
        ctx.sense.melee
      );
      tpLastPlanAt = ctx.now;
      if (tpActiveTour.length > 0 && tpActiveTour[0].key !== tpCommittedKey) {
        tpCommittedKey = tpActiveTour[0].key;
        tpCommittedAt = ctx.now;
      }
    } else {
      // Keep Stop_1 strictly locked (preserve _isOnWayFor tag); softly refresh preview stops every TP_REPLAN_MS
      const lockedStop = curLive
        ? (curFirst._isOnWayFor ? Object.assign({}, curLive, { _isOnWayFor: curFirst._isOnWayFor }) : curLive)
        : curFirst;
      tpActiveTour[0] = lockedStop;
      if (ctx.now - tpLastPlanAt >= TP_REPLAN_MS) {
        const rest = [];
        for (const g of matrix.rankedGoals) {
          if (g.key === lockedStop.key || g.priority < 4.5) continue;
          rest.push(g);
          if (rest.length >= 2) break;
        }
        tpActiveTour = [lockedStop, ...rest];
        tpLastPlanAt = ctx.now;
      }
    }

    const activeStop = tpActiveTour[0] || null;
    const previewStops = tpActiveTour.slice(1);
    const anchor = tpActiveTour.length > 0 ? tpActiveTour[tpActiveTour.length - 1] : null;

    state.allAutoTourStops = tpActiveTour.map((s, idx) => ({
      pos: s.pos,
      label: s.label,
      priority: Math.round(s.priority || 0),
      cat: s.cat,
      isAnchor: idx === tpActiveTour.length - 1,
      index: idx + 1
    }));

    let modeLabel = activeStop?.modeLabel || 'IDLE';
    if (activeStop && typeof activeStop.layer === 'number' && activeStop.layer !== ctx.sense.playerLayer && modeLabel !== 'DODGE' && modeLabel !== 'GAS') {
      modeLabel = 'STAIRS';
    }

    return {
      activeStop,
      previewStops,
      anchor,
      urgent: !!(activeStop && activeStop.priority >= 95),
      enemyHasDirectLOS: !!matrix.enemyHasDirectLOS,
      modeLabel,
      goalLabel: activeStop?.label || ''
    };
  }

  // ==========================================================
  // MODULE: src/ai/navigator.js
  // ==========================================================
  /**
   * All Automatic: Multi-Layer 2D Grid A* Pathfinder, Stair Transition Router,
   * Destructible Breach Planner, Auto-Door & Anti-Stuck
   */
  const NAV_GRID_SIZE = 65;
  const NAV_HALF = 32;
  const NAV_CELL_SIZE = 1.5;
  const NAV_PLAYER_PAD = 1.05;
  const NAV_TOTAL_CELLS = NAV_GRID_SIZE * NAV_GRID_SIZE;
  const NAV_REPLAN_MS = 1400;
  const NAV_REPLAN_MOVING_MS = 320;
  const NAV_STUCK_BREACH_MS = 2000;
  const NAV_STUCK_SAMPLE_MS = 150;

  // Preallocated typed buffers for zero-GC A* execution
  const navCostGrid = new Float32Array(NAV_TOTAL_CELLS);
  const navObsIdxGrid = new Int16Array(NAV_TOTAL_CELLS);
  const navGScore = new Float32Array(NAV_TOTAL_CELLS);
  const navCameFrom = new Int16Array(NAV_TOTAL_CELLS);
  const navClosed = new Uint8Array(NAV_TOTAL_CELLS);
  const navHeapIdx = new Int16Array(NAV_TOTAL_CELLS);
  const navHeapF = new Float32Array(NAV_TOTAL_CELLS);
  let navHeapSize = 0;

  let navStuckHistory = [];
  let navLastStuckSampleAt = 0;
  let navStuckCount = 0;
  let navSlideUntil = 0;
  let navSlideAngle = 0;
  let navSlideSign = 1;
  let navActiveBreachObs = null;
  let navActiveBreachUntil = 0;
  let navUnreachableAngle = 0;
  let navUnreachableUntil = 0;

  let navCachedPlan = null;
  function navResetState() {
    navStuckHistory = [];
    navLastStuckSampleAt = 0;
    navStuckCount = 0;
    navSlideUntil = 0;
    navSlideAngle = 0;
    navSlideSign = 1;
    navActiveBreachObs = null;
    navActiveBreachUntil = 0;
    navUnreachableAngle = 0;
    navUnreachableUntil = 0;
    navCachedPlan = null;
    state.allAutoPathPoints = [];
  }

  function navHeapPush(idx, f) {
    let pos = navHeapSize++;
    navHeapIdx[pos] = idx;
    navHeapF[pos] = f;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (navHeapF[parent] <= f) break;
      navHeapIdx[pos] = navHeapIdx[parent];
      navHeapF[pos] = navHeapF[parent];
      pos = parent;
    }
    navHeapIdx[pos] = idx;
    navHeapF[pos] = f;
  }

  function navHeapPop() {
    const top = navHeapIdx[0];
    navHeapSize--;
    if (navHeapSize > 0) {
      const lastIdx = navHeapIdx[navHeapSize];
      const lastF = navHeapF[navHeapSize];
      let pos = 0;
      const half = navHeapSize >> 1;
      while (pos < half) {
        let child = (pos << 1) + 1;
        const right = child + 1;
        if (right < navHeapSize && navHeapF[right] < navHeapF[child]) {
          child = right;
        }
        if (lastF <= navHeapF[child]) break;
        navHeapIdx[pos] = navHeapIdx[child];
        navHeapF[pos] = navHeapF[child];
        pos = child;
      }
      navHeapIdx[pos] = lastIdx;
      navHeapF[pos] = lastF;
    }
    return top;
  }

  function navMarkCircleCells(cx, cy, radius, originX, originY, costVal, obsIdx) {
    const minGx = Math.max(0, Math.floor((cx - radius - originX) / NAV_CELL_SIZE));
    const maxGx = Math.min(NAV_GRID_SIZE - 1, Math.floor((cx + radius - originX) / NAV_CELL_SIZE));
    const minGy = Math.max(0, Math.floor((cy - radius - originY) / NAV_CELL_SIZE));
    const maxGy = Math.min(NAV_GRID_SIZE - 1, Math.floor((cy + radius - originY) / NAV_CELL_SIZE));
    const rSq = radius * radius;

    for (let gy = minGy; gy <= maxGy; gy++) {
      const wy = originY + (gy + 0.5) * NAV_CELL_SIZE;
      const dy = wy - cy;
      const dySq = dy * dy;
      const rowOff = gy * NAV_GRID_SIZE;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = originX + (gx + 0.5) * NAV_CELL_SIZE;
        const dx = wx - cx;
        if (dx * dx + dySq <= rSq) {
          const idx = rowOff + gx;
          if (costVal === Infinity) {
            navCostGrid[idx] = Infinity;
            navObsIdxGrid[idx] = obsIdx;
          } else if (costVal > navCostGrid[idx] && navCostGrid[idx] !== Infinity) {
            navCostGrid[idx] = costVal;
            if (obsIdx >= 0) navObsIdxGrid[idx] = obsIdx;
          }
        }
      }
    }
  }

  function navMarkRectCells(minX, minY, maxX, maxY, pad, originX, originY, costVal, obsIdx, forceOverwrite = false) {
    const x1 = Math.min(minX, maxX) - pad;
    const x2 = Math.max(minX, maxX) + pad;
    const y1 = Math.min(minY, maxY) - pad;
    const y2 = Math.max(minY, maxY) + pad;

    const minGx = Math.max(0, Math.floor((x1 - originX) / NAV_CELL_SIZE));
    const maxGx = Math.min(NAV_GRID_SIZE - 1, Math.floor((x2 - originX) / NAV_CELL_SIZE));
    const minGy = Math.max(0, Math.floor((y1 - originY) / NAV_CELL_SIZE));
    const maxGy = Math.min(NAV_GRID_SIZE - 1, Math.floor((y2 - originY) / NAV_CELL_SIZE));

    for (let gy = minGy; gy <= maxGy; gy++) {
      const rowOff = gy * NAV_GRID_SIZE;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const idx = rowOff + gx;
        if (forceOverwrite) {
          navCostGrid[idx] = costVal;
          navObsIdxGrid[idx] = obsIdx;
        } else if (costVal === Infinity) {
          navCostGrid[idx] = Infinity;
          navObsIdxGrid[idx] = obsIdx;
        } else if (costVal > navCostGrid[idx] && navCostGrid[idx] !== Infinity) {
          navCostGrid[idx] = costVal;
          if (obsIdx >= 0) navObsIdxGrid[idx] = obsIdx;
        }
      }
    }
  }

  function navRasterizeHitbox(hb, pos, scale, pad, originX, originY, costVal, obsIdx, forceOverwrite = false) {
    // Never invent phantom circular walls for objects that have no real hitbox!
    if (!hb) return;

    if (Array.isArray(hb.hitboxes)) {
      for (const sub of hb.hitboxes) {
        navRasterizeHitbox(sub, pos, scale, pad, originX, originY, costVal, obsIdx, forceOverwrite);
      }
      return;
    }

    if (hb.type === 0 || (typeof hb.radius === 'number' && !hb.min)) {
      const c = hb.position || pos;
      const r = (typeof hb.radius === 'number' ? hb.radius : (scale || 1) * 1.9) + pad;
      if (c) navMarkCircleCells(c.x, c.y, r, originX, originY, costVal, obsIdx);
      return;
    }

    if (hb.min && hb.max) {
      navMarkRectCells(hb.min.x, hb.min.y, hb.max.x, hb.max.y, pad, originX, originY, costVal, obsIdx, forceOverwrite);
      return;
    }

    if (typeof hb.toRectangle === 'function') {
      try {
        const rect = hb.toRectangle();
        if (rect && rect.min && rect.max) {
          navMarkRectCells(rect.min.x, rect.min.y, rect.max.x, rect.max.y, pad, originX, originY, costVal, obsIdx, forceOverwrite);
          return;
        }
      } catch (_) {}
    }

    if (Array.isArray(hb.points) && hb.points.length >= 2) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const pt of hb.points) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      navMarkRectCells(minX, minY, maxX, maxY, pad, originX, originY, costVal, obsIdx, forceOverwrite);
    }
  }

  function navCellHasLOS(gx0, gy0, gx1, gy1) {
    let x = gx0;
    let y = gy0;
    const dx = Math.abs(gx1 - gx0);
    const dy = Math.abs(gy1 - gy0);
    const sx = gx0 < gx1 ? 1 : -1;
    const sy = gy0 < gy1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      const idx = y * NAV_GRID_SIZE + x;
      if (navCostGrid[idx] > 2.5) return false;
      if (x === gx1 && y === gy1) break;
      const e2 = err * 2;
      const stepX = e2 > -dy;
      const stepY = e2 < dx;
      if (stepX) { err -= dy; x += sx; }
      if (stepY) { err += dx; y += sy; }
      // Check orthogonal corner clearance on diagonal Bresenham steps
      if (stepX && stepY) {
        if (navCostGrid[y * NAV_GRID_SIZE + (x - sx)] > 2.5) return false;
        if (navCostGrid[(y - sy) * NAV_GRID_SIZE + x] > 2.5) return false;
      }
    }
    return true;
  }

  function navGetStairEdgePoint(min, max, edgeIdx, offsetOutside) {
    const cx = (min.x + max.x) * 0.5;
    const cy = (min.y + max.y) * 0.5;
    // Suroi RectangleHitbox edges (obstacle.ts:541):
    // 0: (min.x..max.x, min.y) -> North (normal: 0, -1)
    // 1: (max.x, min.y..max.y) -> East  (normal: 1, 0)
    // 2: (min.x..max.x, max.y) -> South (normal: 0, 1)
    // 3: (min.x, min.y..max.y) -> West  (normal: -1, 0)
    switch (edgeIdx) {
      case 0: return { x: cx, y: min.y - offsetOutside };
      case 1: return { x: max.x + offsetOutside, y: cy };
      case 2: return { x: cx, y: max.y + offsetOutside };
      case 3: return { x: min.x - offsetOutside, y: cy };
      default: return { x: cx, y: cy };
    }
  }
  function navResolveStairWaypoint(localPos, goalPos, goalLayer, obstacles, playerLayer) {
    if (typeof goalLayer !== 'number' || typeof playerLayer !== 'number') return null;
    if (goalLayer === playerLayer) return null;
    if (!Array.isArray(obstacles)) return null;

    const goingDown = goalLayer < playerLayer;
    let bestStair = null;
    let bestScore = Infinity;

    for (const obs of obstacles) {
      if (!obs || obs.dead || obs.destroyed) continue;
      if (!obs.definition?.isStair) continue;

      const stairLayer = typeof obs.layer === 'number' ? obs.layer : 0;
      if (goingDown) {
        if (stairLayer > playerLayer || stairLayer < goalLayer) continue;
      } else {
        if (stairLayer < playerLayer || stairLayer > goalLayer) continue;
      }

      const hb = getObstacleHitbox(obs);
      if (!hb) continue;
      let rect = null;
      if (hb.min && hb.max) rect = hb;
      else if (typeof hb.toRectangle === 'function') {
        try { rect = hb.toRectangle(); } catch (_) {}
      }
      if (!rect || !rect.min || !rect.max) continue;

      const activeEdges = obs.definition.activeEdges;
      if (!activeEdges) continue;
      const ori = obs.orientation || 0;
      const highEdge = (((activeEdges.high ?? 0) - ori) % 4 + 4) % 4;
      const lowEdge = (((activeEdges.low ?? 2) - ori) % 4 + 4) % 4;

      const entryEdge = goingDown ? highEdge : lowEdge;
      const exitEdge = goingDown ? lowEdge : highEdge;
      const entryPt = navGetStairEdgePoint(rect.min, rect.max, entryEdge, 2.0);
      const exitPt = navGetStairEdgePoint(rect.min, rect.max, exitEdge, 3.6);
      const center = { x: (rect.min.x + rect.max.x) * 0.5, y: (rect.min.y + rect.max.y) * 0.5 };

      const dPlayer = Math.hypot(entryPt.x - localPos.x, entryPt.y - localPos.y);
      const dGoal = Math.hypot(goalPos.x - exitPt.x, goalPos.y - exitPt.y);
      const sc = dPlayer + dGoal * 0.65;
      if (sc < bestScore) {
        bestScore = sc;
        bestStair = { rect, entryPt, exitPt, center, entryEdge, exitEdge };
      }
    }

    if (!bestStair) return null;

    const r = bestStair.rect;
    const insideStair = (
      localPos.x >= r.min.x - 1.1 && localPos.x <= r.max.x + 1.1 &&
      localPos.y >= r.min.y - 1.1 && localPos.y <= r.max.y + 1.1
    );
    const dEntry = Math.hypot(bestStair.entryPt.x - localPos.x, bestStair.entryPt.y - localPos.y);
    const onStairLayer = Math.abs(playerLayer % 2) === 1;

    // Phase B: Already on transition layer (-1/+1), inside stair rect, or aligned at stair mouth ->
    // traverse DIRECTLY through center -> exitPt (NEVER let 2D A* detour around the bunker's outer U-walls!)
    if (onStairLayer || insideStair || dEntry < 2.6) {
      const dCenter = Math.hypot(bestStair.center.x - localPos.x, bestStair.center.y - localPos.y);
      const dCenterToExit = Math.hypot(bestStair.exitPt.x - bestStair.center.x, bestStair.exitPt.y - bestStair.center.y);
      const dPlayerToExit = Math.hypot(bestStair.exitPt.x - localPos.x, bestStair.exitPt.y - localPos.y);
      const needCenterFirst = dCenter > 1.8 && dPlayerToExit > dCenterToExit + 0.5;
      return {
        point: needCenterFirst ? bestStair.center : bestStair.exitPt,
        directTraverse: true,
        waypoints: needCenterFirst ? [bestStair.center, bestStair.exitPt] : [bestStair.exitPt]
      };
    }

    // Phase A: Approach the open mouth of the stairs using A*
    return {
      point: bestStair.entryPt,
      directTraverse: false,
      waypoints: [bestStair.entryPt]
    };
  }
  function navComputeGridAStar(localPos, goalPos, ignoreGoalObs, buildings, obstacles, hazards, sense, playerLayer) {
    const originX = Math.round(localPos.x / NAV_CELL_SIZE) * NAV_CELL_SIZE - (NAV_HALF + 0.5) * NAV_CELL_SIZE;
    const originY = Math.round(localPos.y / NAV_CELL_SIZE) * NAV_CELL_SIZE - (NAV_HALF + 0.5) * NAV_CELL_SIZE;

    navCostGrid.fill(1.0);
    navObsIdxGrid.fill(-1);

    const mapW = sense?.map?.mapWidth || 1924;
    const mapH = sense?.map?.mapHeight || 1924;

    // Map boundary guard, gas storm penalty & water soft penalty
    const terrain = sense?.map?.terrain;
    const gas = sense?.gas;
    const penalizeGasCells = !!(gas && gas.gasState > 0 && gas.hasLiveRedGas && !gas.inGas);
    const gasSafeR = penalizeGasCells ? Math.max(6, gas.gasRadius - 7.5) : 99999;
    const gasSafeRSq = gasSafeR * gasSafeR;
    for (let gy = 0; gy < NAV_GRID_SIZE; gy++) {
      const wy = originY + (gy + 0.5) * NAV_CELL_SIZE;
      const rowOff = gy * NAV_GRID_SIZE;
      if (wy < 9 || wy > mapH - 9) {
        for (let gx = 0; gx < NAV_GRID_SIZE; gx++) navCostGrid[rowOff + gx] = Infinity;
        continue;
      }
      const gDy = penalizeGasCells ? (wy - gas.gasCenter.y) : 0;
      const gDySq = gDy * gDy;
      for (let gx = 0; gx < NAV_GRID_SIZE; gx++) {
        const wx = originX + (gx + 0.5) * NAV_CELL_SIZE;
        if (wx < 9 || wx > mapW - 9) {
          navCostGrid[rowOff + gx] = Infinity;
        } else {
          if (penalizeGasCells) {
            const gDx = wx - gas.gasCenter.x;
            if (gDx * gDx + gDySq > gasSafeRSq) {
              navCostGrid[rowOff + gx] = 8.5; // Soft penalty: path CAN cut through gas if needed, while strongly preferring safe zone
            }
          }
          if (terrain && typeof terrain.getFloor === 'function') {
            try {
              if (terrain.getFloor({ x: wx, y: wy }) === 'water' && navCostGrid[rowOff + gx] < 2.0) {
                navCostGrid[rowOff + gx] = 1.6;
              }
            } catch (_) {}
          }
        }
      }
    }

    // Live grenade / C4 hazard avoidance
    if (Array.isArray(hazards)) {
      for (const hz of hazards) {
        if (hz.isC4 && !hz.activated) continue;
        navMarkCircleCells(hz.x, hz.y, hz.radius || 10, originX, originY, Infinity, -2);
      }
    }

    // Rasterize building walls (buildings expose GroupHitbox of wall segments, leaving doorways open)
    if (Array.isArray(buildings)) {
      for (const b of buildings) {
        if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
        if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
        if (b.position && Math.hypot(b.position.x - localPos.x, b.position.y - localPos.y) > 200) continue;
        navRasterizeHitbox(b.hitbox, b.position, 1, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
      }
    }

    // Rasterize obstacles (distinguishing doors, windows, unbreakable/hard objects, and smashable crates/walls)
    const hasAdvAthletics = !!(sense?.player && typeof sense.player.hasPerk === 'function' && sense.player.hasPerk('advanced_athletics'));
    const unlockedDoors = [];
    if (Array.isArray(obstacles)) {
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        if (!obs || obs.destroyed) continue;
        // Buildings are already rasterized via the dedicated buildings loop above (avoids phantom center circles!)
        if (obs.isBuilding || obs.type === 4) continue;
        const def = obs.definition;
        const isWindow = !!def?.isWindow;
        // Broken windows STILL block player walking unless player has AdvancedAthletics perk
        if (obs.dead && (!isWindow || hasAdvAthletics)) continue;
        if (ignoreGoalObs && obs === ignoreGoalObs) continue;
        if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
        if (def && (def.noCollisions || def.isStair)) continue;

        const pos = wmGetObjectPos(obs);
        if (pos && Math.hypot(pos.x - localPos.x, pos.y - localPos.y) > 110) continue;

        if (obs.isDoor) {
          if (obs.door?.offset !== 0) {
            // Open door leaf still has a solid hitbox -> give soft cost so A* steers cleanly around its edge
            const openHb = getObstacleHitbox(obs);
            navRasterizeHitbox(openHb, pos, 1, NAV_PLAYER_PAD * 0.75, originX, originY, 4.5, -1, false);
            continue;
          }
          if (!obs.door?.locked) {
            unlockedDoors.push(obs); // Carve after obstacles so building wall padding cannot seal doorways
            continue;
          }
        }

        const hb = getObstacleHitbox(obs);
        if (!hb) continue;
        const scale = typeof obs.scale === 'number' ? obs.scale : (typeof def?.scale === 'number' ? def.scale : 1);
        const isBuildingWall = !!(def?.isWall || (typeof def?.idString === 'string' && def.idString.includes('_wall')));

        if (isWindow) {
          // Windows cannot be walked through even when broken (unless AdvancedAthletics) -> strictly Infinity
          navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
        } else if (isBuildingWall) {
          if (canMeleeBreakObstacle(obs, sense?.melee)) {
            // Breakable yellow building wall: very high cost (240) so A* ALWAYS uses doors/open paths first,
            // yet CAN route directly through the yellow wall if boxed in (and immediately breach on arrival!)
            navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD * 0.85, originX, originY, 240.0, i, false);
          } else {
            // Solid unbreakable red wall -> strictly Infinity (never routed through)
            navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
          }
        } else if (canMeleeBreakObstacle(obs, sense?.melee)) {
          // High consistent cost (120) for breakable crates/tables/trees so A* prefers open detours,
          // while routing through and immediately breaching on arrival if no clear detour exists.
          navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD * 0.85, originX, originY, 120.0, i, false);
        } else {
          navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
        }
      }
    }

    // Re-open unlocked doorways cleanly
    for (const door of unlockedDoors) {
      const hb = getObstacleHitbox(door);
      const pos = wmGetObjectPos(door);
      navRasterizeHitbox(hb, pos, 1, 0.3, originX, originY, 1.35, -1, true);
    }

    const startGx = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((localPos.x - originX) / NAV_CELL_SIZE)));
    const startGy = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((localPos.y - originY) / NAV_CELL_SIZE)));
    const startIdx = startGy * NAV_GRID_SIZE + startGx;

    // Ensure start cell never traps player inside padding or fake breach
    navCostGrid[startIdx] = 1.0;
    navObsIdxGrid[startIdx] = -1;

    // If the bot is wedged against indoor walls/furniture so no open neighbor (< 10) exists around startIdx
    // (note: a neighboring yellow crate has cost 120, which MUST NOT prevent unsealing truly open space!),
    // selectively unseal cardinal neighbors whose center is physically clear so A* routes cleanly indoors.
    let hasPassableStartNeighbor = false;
    for (let dy = -1; dy <= 1 && !hasPassableStartNeighbor; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = startGx + dx;
        const ny = startGy + dy;
        if (nx < 0 || nx >= NAV_GRID_SIZE || ny < 0 || ny >= NAV_GRID_SIZE) continue;
        if (navCostGrid[ny * NAV_GRID_SIZE + nx] < 10.0) {
          hasPassableStartNeighbor = true;
          break;
        }
      }
    }
    if (!hasPassableStartNeighbor) {
      const cardinals = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let c = 0; c < cardinals.length; c++) {
        const nx = startGx + cardinals[c][0];
        const ny = startGy + cardinals[c][1];
        if (nx < 0 || nx >= NAV_GRID_SIZE || ny < 0 || ny >= NAV_GRID_SIZE) continue;
        const nIdx = ny * NAV_GRID_SIZE + nx;
        const nWorld = {
          x: originX + (nx + 0.5) * NAV_CELL_SIZE,
          y: originY + (ny + 0.5) * NAV_CELL_SIZE
        };
        if (nWorld.x < 9 || nWorld.x > mapW - 9 || nWorld.y < 9 || nWorld.y > mapH - 9) continue;
        if (checkBulletObstacleIntersection(localPos, nWorld, playerLayer, ignoreGoalObs)) continue;

        let insideBody = false;
        if (Array.isArray(buildings)) {
          for (const b of buildings) {
            if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
            if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
            if (b.position && Math.hypot(b.position.x - nWorld.x, b.position.y - nWorld.y) > 80) continue;
            const surf = getClosestPointOnObstacle(b, nWorld);
            if (surf && surf.dist <= 0.25) {
              insideBody = true;
              break;
            }
          }
        }
        if (!insideBody && Array.isArray(obstacles)) {
          for (const obs of obstacles) {
            if (!obs || obs.destroyed || obs.isBuilding || obs.type === 4) continue;
            const def = obs.definition;
            if (obs.dead && !def?.isWindow) continue;
            if (ignoreGoalObs && obs === ignoreGoalObs) continue;
            if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
            if (def && (def.noCollisions || def.isStair)) continue;
            if (obs.isDoor && !obs.door?.locked && obs.door?.offset === 0) continue;
            const oPos = wmGetObjectPos(obs);
            if (oPos && Math.hypot(oPos.x - nWorld.x, oPos.y - nWorld.y) > 25) continue;
            const surf = getClosestPointOnObstacle(obs, nWorld);
            if (surf && surf.dist <= 0.25) {
              insideBody = true;
              break;
            }
          }
        }
        if (!insideBody) {
          navCostGrid[nIdx] = 2.0;
          navObsIdxGrid[nIdx] = -1;
        }
      }
    }

    let rawGoalGx = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((goalPos.x - originX) / NAV_CELL_SIZE)));
    let rawGoalGy = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((goalPos.y - originY) / NAV_CELL_SIZE)));
    let goalIdx = rawGoalGy * NAV_GRID_SIZE + rawGoalGx;
    let goalWasSnapped = false;

    // If rawGoalCell is solid (e.g. target near wall or inside container), snap to nearest passable neighbor
    // STRICTLY on the SAME side of any wall as goalPos (never snap across a building wall!)
    if (navCostGrid[goalIdx] === Infinity) {
      let bestSnapIdx = -1;
      let bestSnapD = Infinity;
      for (let rad = 1; rad <= 6 && bestSnapIdx === -1; rad++) {
        for (let dy = -rad; dy <= rad; dy++) {
          for (let dx = -rad; dx <= rad; dx++) {
            const nx = rawGoalGx + dx;
            const ny = rawGoalGy + dy;
            if (nx < 0 || nx >= NAV_GRID_SIZE || ny < 0 || ny >= NAV_GRID_SIZE) continue;
            const ni = ny * NAV_GRID_SIZE + nx;
            if (navCostGrid[ni] < Infinity) {
              const cWorld = {
                x: originX + (nx + 0.5) * NAV_CELL_SIZE,
                y: originY + (ny + 0.5) * NAV_CELL_SIZE
              };
              // Reject candidate cells separated from goalPos by a solid wall/building
              if (checkBulletObstacleIntersection(cWorld, goalPos, playerLayer, ignoreGoalObs)) {
                continue;
              }
              const d = dx * dx + dy * dy;
              if (d < bestSnapD) {
                bestSnapD = d;
                bestSnapIdx = ni;
              }
            }
          }
        }
      }
      if (bestSnapIdx !== -1) {
        goalIdx = bestSnapIdx;
        rawGoalGx = goalIdx % NAV_GRID_SIZE;
        rawGoalGy = (goalIdx / NAV_GRID_SIZE) | 0;
        goalWasSnapped = true;
      }
    }

    // Early exit if already at goal cell
    if (startIdx === goalIdx) {
      return { waypoints: [{ x: goalPos.x, y: goalPos.y }], breachObstacle: null, unreachable: false };
    }

    navGScore.fill(Infinity);
    navCameFrom.fill(-1);
    navClosed.fill(0);
    navHeapSize = 0;

    navGScore[startIdx] = 0;
    navHeapPush(startIdx, Math.hypot(rawGoalGx - startGx, rawGoalGy - startGy));

    const dirs = [
      [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
      [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]
    ];

    let foundGoal = false;
    let closestIdx = startIdx;
    let closestH = Math.hypot(rawGoalGx - startGx, rawGoalGy - startGy);

    while (navHeapSize > 0) {
      const curr = navHeapPop();
      if (navClosed[curr]) continue;
      navClosed[curr] = 1;

      if (curr === goalIdx) {
        foundGoal = true;
        break;
      }

      const cgx = curr % NAV_GRID_SIZE;
      const cgy = (curr / NAV_GRID_SIZE) | 0;
      const currG = navGScore[curr];

      for (let k = 0; k < 8; k++) {
        const dx = dirs[k][0];
        const dy = dirs[k][1];
        const stepScale = dirs[k][2];
        const ngx = cgx + dx;
        const ngy = cgy + dy;
        if (ngx < 0 || ngx >= NAV_GRID_SIZE || ngy < 0 || ngy >= NAV_GRID_SIZE) continue;

        const nIdx = ngy * NAV_GRID_SIZE + ngx;
        if (navClosed[nIdx]) continue;
        const cellCost = navCostGrid[nIdx];
        if (cellCost === Infinity) continue;

        // Corner-cutting prevention on diagonal moves
        if (dx !== 0 && dy !== 0) {
          if (navCostGrid[cgy * NAV_GRID_SIZE + ngx] === Infinity || navCostGrid[ngy * NAV_GRID_SIZE + cgx] === Infinity) {
            continue;
          }
        }

        const tentativeG = currG + stepScale * cellCost;
        if (tentativeG < navGScore[nIdx]) {
          navGScore[nIdx] = tentativeG;
          navCameFrom[nIdx] = curr;
          const h = Math.hypot(rawGoalGx - ngx, rawGoalGy - ngy);
          if (h < closestH) {
            closestH = h;
            closestIdx = nIdx;
          }
          navHeapPush(nIdx, tentativeG + h * 1.05);
        }
      }
    }

    const targetEndIdx = foundGoal ? goalIdx : closestIdx;
    let unreachable = !foundGoal && closestH > 4;
    if (!foundGoal && !unreachable) {
      const endGx = targetEndIdx % NAV_GRID_SIZE;
      const endGy = (targetEndIdx / NAV_GRID_SIZE) | 0;
      const endWorld = {
        x: originX + (endGx + 0.5) * NAV_CELL_SIZE,
        y: originY + (endGy + 0.5) * NAV_CELL_SIZE
      };
      if (checkBulletObstacleIntersection(endWorld, goalPos, playerLayer, ignoreGoalObs)) {
        unreachable = true;
      }
    }

    // Reconstruct raw grid cell path (start -> targetEndIdx)
    const rawCells = [];
    let trace = targetEndIdx;
    while (trace !== -1 && trace !== startIdx) {
      rawCells.push(trace);
      trace = navCameFrom[trace];
    }
    rawCells.reverse();

    // Check if path goes through any destructible breach obstacle (do NOT truncate path — bot walks normally unless stuck >= 2s!)
    let breachObstacle = null;
    if (Array.isArray(obstacles)) {
      for (let i = 0; i < rawCells.length; i++) {
        const obsIdx = navObsIdxGrid[rawCells[i]];
        if (obsIdx >= 0 && obstacles[obsIdx] && !obstacles[obsIdx].dead && !obstacles[obsIdx].destroyed) {
          breachObstacle = obstacles[obsIdx];
          break;
        }
      }
    }

    const trimmedCells = rawCells;

    // Greedy string-pulling LOS smoothing over open grid cells
    const waypoints = [];
    let anchorGx = startGx;
    let anchorGy = startGy;
    let i = 0;
    while (i < trimmedCells.length) {
      let farthest = i;
      for (let j = trimmedCells.length - 1; j > i; j--) {
        const jx = trimmedCells[j] % NAV_GRID_SIZE;
        const jy = (trimmedCells[j] / NAV_GRID_SIZE) | 0;
        if (navCellHasLOS(anchorGx, anchorGy, jx, jy)) {
          farthest = j;
          break;
        }
      }
      const chosenIdx = trimmedCells[farthest];
      const cx = chosenIdx % NAV_GRID_SIZE;
      const cy = (chosenIdx / NAV_GRID_SIZE) | 0;
      waypoints.push({
        x: originX + (cx + 0.5) * NAV_CELL_SIZE,
        y: originY + (cy + 0.5) * NAV_CELL_SIZE
      });
      anchorGx = cx;
      anchorGy = cy;
      i = farthest + 1;
    }

    // Append exact goal point ONLY if A* reached an unsnapped open goal cell (never cut through a wall!)
    if (foundGoal && !breachObstacle && !goalWasSnapped) {
      if (waypoints.length === 0) {
        waypoints.push({ x: goalPos.x, y: goalPos.y });
      } else {
        waypoints[waypoints.length - 1] = { x: goalPos.x, y: goalPos.y };
      }
    } else if (breachObstacle) {
      const surf = getClosestPointOnObstacle(breachObstacle, localPos);
      if (surf && waypoints.length > 0) {
        waypoints[waypoints.length - 1] = { x: surf.x, y: surf.y };
      }
    }

    return { waypoints, breachObstacle, unreachable };
  }

  let navLastOpenDoorCloseAt = 0;
  function navTryAutoOpenNearbyDoor(localPos, moveAngle, obstacles, playerLayer, im, now) {
    if (!localPos || !Array.isArray(obstacles)) return false;
    for (const obs of obstacles) {
      if (!obs || obs.dead || obs.destroyed || !obs.isDoor) continue;
      if (obs.door?.locked) continue;
      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
      const isOpen = obs.door?.offset !== 0;
      const surf = getClosestPointOnObstacle(obs, localPos);
      const dp = surf || wmGetObjectPos(obs);
      if (!dp) continue;
      const dist = surf ? surf.dist : Math.hypot(dp.x - localPos.x, dp.y - localPos.y);

      if (!isOpen) {
        if (dist > 4.2) continue;
        if (typeof moveAngle === 'number') {
          const doorAng = Math.atan2(dp.y - localPos.y, dp.x - localPos.x);
          if (Math.abs(normalizeAngle(doorAng - moveAngle)) > 1.45) continue;
        }
        return aiSendInteract(im, now);
      } else if (now - navLastOpenDoorCloseAt >= 850) {
        // If an OPEN door leaf is blocking our forward path or wedging our body when stuck, close it!
        if (dist > 3.1) continue;
        const touchingWhileStuck = navStuckCount > 0 && dist <= 2.8;
        if (!touchingWhileStuck) {
          if (typeof moveAngle !== 'number') continue;
          const doorAng = Math.atan2(dp.y - localPos.y, dp.x - localPos.x);
          if (Math.abs(normalizeAngle(doorAng - moveAngle)) > 1.55) continue;
        }
        navLastOpenDoorCloseAt = now;
        return aiSendInteract(im, now);
      }
    }
    return false;
  }

  function navClampGoalInsideGas(goalPos, gas) {
    if (!goalPos || !gas || gas.gasState === 0 || !gas.hasLiveRedGas) return goalPos;
    // Strictly clamp inside the LIVE RED DAMAGING GAS circle (never clamp to the future preview circle!)
    const maxR = Math.max(4, (gas.gasRadius || 2048) - 8.5);
    const dx = goalPos.x - gas.gasCenter.x;
    const dy = goalPos.y - gas.gasCenter.y;
    const d = Math.hypot(dx, dy);
    if (d <= maxR) return goalPos;
    return {
      x: gas.gasCenter.x + (dx / (d || 1)) * maxR,
      y: gas.gasCenter.y + (dy / (d || 1)) * maxR
    };
  }

  function navDoesObstacleBlockPath(obs, localPos, waypoints, fallbackGoal, maxLookahead = 7.0, clearance = 1.85) {
    if (!obs || !localPos) return false;
    const pts = [localPos];
    if (Array.isArray(waypoints) && waypoints.length > 0) {
      for (let i = 0; i < waypoints.length && i < 4; i++) pts.push(waypoints[i]);
    } else if (fallbackGoal) {
      pts.push(fallbackGoal);
    }
    if (pts.length < 2) return false;

    let remaining = maxLookahead;
    for (let i = 0; i < pts.length - 1 && remaining > 0.05; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 0.05) continue;
      const useLen = Math.min(segLen, remaining);
      const steps = Math.max(1, Math.ceil(useLen / 0.85));
      for (let s = 1; s <= steps; s++) {
        const t = (useLen * (s / steps)) / segLen;
        const sample = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const surf = getClosestPointOnObstacle(obs, sample);
        if (surf && surf.dist <= clearance) {
          return true;
        }
      }
      remaining -= useLen;
    }
    return false;
  }
  function navPlanMovement(localPos, targetPos, goalKey, goalLayer, ignoreGoalObs, buildings, obstacles, hazards, sense, playerLayer, wantsMove, now) {
    if (!localPos || !targetPos) {
      state.allAutoPathPoints = [];
      return { angle: 0, breachObstacle: null, unreachable: false, stuckTargetAbort: false, isStairTransition: false, waypoints: [] };
    }

    // Final movement destination must NEVER lie in the red zone (path itself may briefly cross gas)
    const safeTargetPos = navClampGoalInsideGas(targetPos, sense?.gas);

    // Cross-layer stair transition routing (e.g. Basement <-> Ground <-> Upstairs)
    const stairPlan = navResolveStairWaypoint(localPos, safeTargetPos, goalLayer, obstacles, playerLayer);
    const effectiveGoal = stairPlan ? stairPlan.point : safeTargetPos;
    const isStairTransition = !!stairPlan;

    // Phase B of stair traversal: already at stair mouth / on transition layer -> walk DIRECTLY down/up the stairs
    // bypassing 2D A* so it never detours around the bunker's outer concrete walls!
    if (stairPlan && stairPlan.directTraverse) {
      const angle = Math.atan2(effectiveGoal.y - localPos.y, effectiveGoal.x - localPos.x);
      state.allAutoPathPoints = [
        { x: localPos.x, y: localPos.y },
        ...stairPlan.waypoints,
        { x: targetPos.x, y: targetPos.y }
      ];
      return {
        angle,
        breachObstacle: null,
        unreachable: false,
        stuckTargetAbort: false,
        isStairTransition: true,
        waypoints: state.allAutoPathPoints
      };
    }

    // If already locked onto a stuck-triggered breach obstacle, keep smashing it cleanly until it breaks!
    if (navActiveBreachObs) {
      const expired = now >= navActiveBreachUntil || navActiveBreachObs.dead || navActiveBreachObs.destroyed ||
        !isObstacleOnSameLayer(navActiveBreachObs, playerLayer) || !canMeleeBreakObstacle(navActiveBreachObs, sense?.melee);
      if (expired) {
        navActiveBreachObs = null;
        navActiveBreachUntil = 0;
        navCachedPlan = null;
      } else {
        const surf = getClosestPointOnObstacle(navActiveBreachObs, localPos);
        const meleeReach = (sense?.melee?.offsetDist || 2.5) + (sense?.melee?.radius || 1.2) + 2.4;
        if (!surf || surf.dist > meleeReach) {
          navActiveBreachObs = null;
          navActiveBreachUntil = 0;
        }
      }
    }

    // Sliding 2.0s stuck detector (catches both dead-stop wedges AND ping-pong oscillation!)
    let stuckTargetAbort = false;
    let isStuck2s = false;
    if (wantsMove && now < navSlideUntil && !navActiveBreachObs) {
      return {
        angle: navSlideAngle,
        breachObstacle: null,
        unreachable: false,
        stuckTargetAbort: false,
        isStairTransition,
        waypoints: state.allAutoPathPoints || []
      };
    }

    const dGoal = Math.hypot(effectiveGoal.x - localPos.x, effectiveGoal.y - localPos.y);
    const isDeliberateCombatStrafe = !!(goalKey && goalKey.startsWith('enemy_') && state.fullAssistLines?.some((l) => l.clear));

    if (wantsMove && !navHasManualMovement() && !navActiveBreachObs) {
      if (now - navLastStuckSampleAt >= NAV_STUCK_SAMPLE_MS) {
        navLastStuckSampleAt = now;
        navStuckHistory.push({ x: localPos.x, y: localPos.y, dGoal, time: now });
        while (navStuckHistory.length > 24 || (navStuckHistory.length > 1 && now - navStuckHistory[0].time > 2600)) {
          navStuckHistory.shift();
        }
      }
      if (navStuckHistory.length >= 2) {
        const oldest = navStuckHistory[0];
        const elapsed = now - oldest.time;
        if (elapsed >= NAV_STUCK_BREACH_MS) {
          const netDisp = Math.hypot(localPos.x - oldest.x, localPos.y - oldest.y);
          const goalProgress = oldest.dGoal - dGoal;
          if (isDeliberateCombatStrafe) {
            // During active gun strafing, oscillating around the same spot is intentional —
            // ONLY trigger stuck if physically dead-stopped against an obstacle!
            if (netDisp < 0.85) {
              isStuck2s = true;
            }
          } else {
            // Case 1: Dead-stop / wedged (netDisp < 1.8u over 2s)
            // Case 2: Ping-pong / oscillating around a corner (netDisp < 3.8u AND < 1.5u progress toward goal over 2s)
            if (netDisp < 1.8 || (netDisp < 3.8 && goalProgress < 1.5)) {
              isStuck2s = true;
            }
          }
        }
      }
    } else if (!wantsMove || navHasManualMovement()) {
      navStuckHistory = [];
      navStuckCount = 0;
    }

    // Clamp long-range target to inside the 55x55 local grid (~48u) for A* boundary alignment
    let gridGoal = effectiveGoal;
    if (dGoal > 48) {
      const k = 48 / dGoal;
      gridGoal = {
        x: localPos.x + (effectiveGoal.x - localPos.x) * k,
        y: localPos.y + (effectiveGoal.y - localPos.y) * k
      };
    }

    // Sticky plan hysteresis: keep following cached waypoints cleanly without flipping left/right around walls;
    // only replan on interval expiry, empty remaining waypoints, layer change, or major goal shift.
    const effectiveKey = `${goalKey || ''}_${isStairTransition ? 'st' : (ignoreGoalObs?.id ?? '')}`;
    const isDynamicGoal = !!(goalKey && (goalKey.startsWith('melee_') || goalKey.startsWith('enemy_') || goalKey === 'cover' || goalKey === 'dodge'));
    const replanInterval = isDynamicGoal ? NAV_REPLAN_MOVING_MS : NAV_REPLAN_MS;
    const needReplan = !navCachedPlan ||
      !navCachedPlan.waypoints || navCachedPlan.waypoints.length === 0 ||
      now - navCachedPlan.time >= replanInterval ||
      navCachedPlan.key !== effectiveKey ||
      navCachedPlan.layer !== playerLayer ||
      Math.hypot(gridGoal.x - navCachedPlan.goalPos.x, gridGoal.y - navCachedPlan.goalPos.y) > 4.5 ||
      (navCachedPlan.breachObstacle && (navCachedPlan.breachObstacle.dead || navCachedPlan.breachObstacle.destroyed));

    let plan = navCachedPlan;
    if (needReplan) {
      const astar = navComputeGridAStar(localPos, gridGoal, ignoreGoalObs, buildings, obstacles, hazards, sense, playerLayer);
      plan = {
        time: now,
        key: effectiveKey,
        layer: playerLayer,
        goalPos: { x: gridGoal.x, y: gridGoal.y },
        waypoints: astar.waypoints,
        breachObstacle: astar.breachObstacle,
        unreachable: astar.unreachable
      };
      navCachedPlan = plan;
    }

    // Permanently consume reached or already-passed leading waypoints on `plan.waypoints`
    // (CRITICAL: mutating `plan.waypoints` instead of `.slice()` prevents the bot from snapping 180° back to old waypoints!)
    if (!Array.isArray(plan.waypoints)) plan.waypoints = [];
    while (plan.waypoints.length > 1) {
      const wp0 = plan.waypoints[0];
      const d0 = Math.hypot(wp0.x - localPos.x, wp0.y - localPos.y);
      if (d0 < 2.2) {
        plan.waypoints.shift();
        continue;
      }
      // Also drop a close leading waypoint if it lies BEHIND the bot relative to the next waypoint (eliminates 180° kickback near crate padding!)
      const wp1 = plan.waypoints[1];
      const d01 = Math.hypot(wp1.x - wp0.x, wp1.y - wp0.y);
      const d1 = Math.hypot(wp1.x - localPos.x, wp1.y - localPos.y);
      const dotForward = (wp0.x - localPos.x) * (wp1.x - localPos.x) + (wp0.y - localPos.y) * (wp1.y - localPos.y);
      if (d0 < 3.6 && dotForward < 0 && d1 < d01 + 0.8) {
        plan.waypoints.shift();
        continue;
      }
      break;
    }
    const wps = plan.waypoints;
    const nextWp = wps.length > 0 ? wps[0] : effectiveGoal;
    const angle = Math.atan2(nextWp.y - localPos.y, nextWp.x - localPos.x);

    // 0. Drop an existing locked breach if our movement path has turned away from that obstacle
    let activeBreach = navActiveBreachObs;
    if (activeBreach && !navDoesObstacleBlockPath(activeBreach, localPos, wps, effectiveGoal, 6.5, 2.1)) {
      navActiveBreachObs = null;
      navActiveBreachUntil = 0;
      activeBreach = null;
    }

    // 1. Immediate Proactive Breach: ONLY if A*'s planned path physically intersects a yellow breakable obstacle/wall
    //    (never when A* merely grazes the outer padding of a side crate we can walk past!)
    if (!activeBreach && plan.breachObstacle && !plan.breachObstacle.dead && !plan.breachObstacle.destroyed &&
        isObstacleOnSameLayer(plan.breachObstacle, playerLayer) && canMeleeBreakObstacle(plan.breachObstacle, sense?.melee)) {
      const pSurf = getClosestPointOnObstacle(plan.breachObstacle, localPos);
      const immediateReach = (sense?.melee?.offsetDist || 2.5) + (sense?.melee?.radius || 1.2) + 0.85;
      if (pSurf && pSurf.dist <= immediateReach &&
          navDoesObstacleBlockPath(plan.breachObstacle, localPos, wps, effectiveGoal, 6.5, 1.85)) {
        navActiveBreachObs = plan.breachObstacle;
        navActiveBreachUntil = now + 4500;
        navStuckCount = 0;
        activeBreach = plan.breachObstacle;
      }
    }

    // 2. Backup Stuck Breach (2.0s): ONLY breaches a yellow obstacle that physically blocks the bot's forward path
    if (!activeBreach && isStuck2s) {
      navStuckHistory = [];
      const meleeReach = (sense?.melee?.offsetDist || 2.5) + (sense?.melee?.radius || 1.2) + 2.2;
      let candidate = null;

      // Priority 1: A*'s planned breach obstacle if within reach AND actually blocking the path
      if (plan.breachObstacle && !plan.breachObstacle.dead && !plan.breachObstacle.destroyed && canMeleeBreakObstacle(plan.breachObstacle, sense?.melee)) {
        const pSurf = getClosestPointOnObstacle(plan.breachObstacle, localPos);
        if (pSurf && pSurf.dist <= meleeReach &&
            navDoesObstacleBlockPath(plan.breachObstacle, localPos, wps, effectiveGoal, 6.5, 1.95)) {
          candidate = plan.breachObstacle;
        }
      }

      // Priority 2: Yellow breakable obstacle strictly in the narrow forward corridor AND blocking the movement path
      if (!candidate && Array.isArray(obstacles)) {
        let bestScore = Infinity;
        for (const obs of obstacles) {
          if (!obs || obs.dead || obs.destroyed || obs.isBuilding || obs.type === 4) continue;
          if (ignoreGoalObs && obs === ignoreGoalObs) continue;
          if (obs.isDoor && !obs.door?.locked) continue;
          if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
          if (!canMeleeBreakObstacle(obs, sense?.melee)) continue;
          const surf = getClosestPointOnObstacle(obs, localPos);
          if (!surf || surf.dist > meleeReach) continue;
          const obsAng = Math.atan2(surf.y - localPos.y, surf.x - localPos.x);
          const angDiff = Math.abs(normalizeAngle(obsAng - angle));
          if (angDiff > 0.55) continue;
          if (!navDoesObstacleBlockPath(obs, localPos, wps, effectiveGoal, 6.0, 2.0)) continue;
          const sc = surf.dist + angDiff * 1.4;
          if (sc < bestScore) {
            bestScore = sc;
            candidate = obs;
          }
        }
      }

      if (candidate) {
        // Lock onto this yellow obstacle and smash until broken (max 4.5s)
        navActiveBreachObs = candidate;
        navActiveBreachUntil = now + 4500;
        navStuckCount = 0;
        activeBreach = candidate;
      } else {
        // No breakable yellow obstacle around (stuck on solid red wall / unbreakable corner) -> slide or abort!
        navStuckCount++;
        navSlideSign = -navSlideSign;
        if (navStuckCount >= 2) {
          stuckTargetAbort = true;
          navStuckCount = 0;
        } else {
          const recoveryTarget = (sense?.gas?.inGas && sense.gas.safeCenter) ? sense.gas.safeCenter : effectiveGoal;
          const directAng = Math.atan2(recoveryTarget.y - localPos.y, recoveryTarget.x - localPos.x);
          navSlideAngle = normalizeAngle(directAng + navSlideSign * (sense?.gas?.inGas ? Math.PI * 0.35 : Math.PI * 0.55));
          navSlideUntil = now + 480;
          navCachedPlan = null;
          return {
            angle: navSlideAngle,
            breachObstacle: null,
            unreachable: false,
            stuckTargetAbort: false,
            isStairTransition,
            waypoints: state.allAutoPathPoints || []
          };
        }
      }
    }

    if (plan.unreachable && wps.length === 0 && !activeBreach) {
      let escapeAngle = navUnreachableAngle;
      if (now >= navUnreachableUntil) {
        escapeAngle = angle;
        let bestAngleDiff = Infinity;
        for (let k = 0; k < 16; k++) {
          const testAng = (k / 16) * Math.PI * 2;
          const probePt = {
            x: localPos.x + Math.cos(testAng) * 6.0,
            y: localPos.y + Math.sin(testAng) * 6.0
          };
          const hit = checkBulletObstacleIntersection(localPos, probePt, playerLayer, ignoreGoalObs);
          if (hit && hit.dist < 5.5) continue;
          const diff = Math.abs(normalizeAngle(testAng - angle));
          if (diff < bestAngleDiff) {
            bestAngleDiff = diff;
            escapeAngle = testAng;
          }
        }
        navUnreachableAngle = escapeAngle;
        navUnreachableUntil = now + 350;
      }
      state.allAutoPathPoints = [];
      return {
        angle: escapeAngle,
        breachObstacle: null,
        unreachable: true,
        stuckTargetAbort,
        isStairTransition,
        waypoints: []
      };
    }

    const lastPathPt = wps.length > 0 ? wps[wps.length - 1] : localPos;
    const canAppendLongTail = dGoal > 42 && !checkBulletObstacleIntersection(lastPathPt, effectiveGoal, playerLayer, ignoreGoalObs);
    state.allAutoPathPoints = [
      { x: localPos.x, y: localPos.y },
      ...wps,
      ...(canAppendLongTail ? [{ x: effectiveGoal.x, y: effectiveGoal.y }] : []),
      ...(isStairTransition ? [{ x: targetPos.x, y: targetPos.y }] : [])
    ];

    return {
      angle,
      breachObstacle: activeBreach,
      unreachable: !!plan.unreachable,
      stuckTargetAbort,
      isStairTransition,
      waypoints: state.allAutoPathPoints
    };
  }
  function navHasManualMovement() {
    return !!(movementKeys.up || movementKeys.down || movementKeys.left || movementKeys.right);
  }
  function navApplyBotMovement(im, angle, shouldMove, now = performance.now()) {
    if (!im || !im.movement) return;

    if (navHasManualMovement()) {
      state.lastUserKeyMoveTime = now;
      return;
    }
    if (now - state.lastUserKeyMoveTime < 900) {
      return;
    }

    let hasBaseMove = !!(shouldMove && typeof angle === 'number' && !isNaN(angle));
    let bx = hasBaseMove ? Math.cos(angle) : 0;
    let by = hasBaseMove ? Math.sin(angle) : 0;

    // Additive bot Auto Evade: NEVER overwrites bot direction — blends perpendicular dodge vector onto planned movement
    if (config.allAutomatic && config.allAutoAutoEvade && state.autoEvadeActive && state.autoEvadeVector) {
      const ev = state.autoEvadeVector;
      let cx = bx + ev.x;
      let cy = by + ev.y;
      if (Math.hypot(cx, cy) < 0.35) {
        cx = ev.x;
        cy = ev.y;
      }
      angle = Math.atan2(cy, cx);
      hasBaseMove = true;
    }

    if (!hasBaseMove) {
      im.movement.up = false;
      im.movement.down = false;
      im.movement.left = false;
      im.movement.right = false;
      im.movement.moving = false;
      return;
    }

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const thresh = 0.3827;

    const up = sinA < -thresh;
    const down = sinA > thresh;
    const left = cosA < -thresh;
    const right = cosA > thresh;

    im.movement.up = up;
    im.movement.down = down;
    im.movement.left = left;
    im.movement.right = right;
    im.movement.moving = up || down || left || right;
    im.movementAngle = angle;
  }
  function navReleaseBotMovement(im) {
    if (!im || !im.movement) return;
    if (navHasManualMovement()) {
      im.movement.up = !!movementKeys.up;
      im.movement.down = !!movementKeys.down;
      im.movement.left = !!movementKeys.left;
      im.movement.right = !!movementKeys.right;
      im.movement.moving = true;
      return;
    }
    im.movement.up = false;
    im.movement.down = false;
    im.movement.left = false;
    im.movement.right = false;
    im.movement.moving = false;
  }

  // ==========================================================
  // MODULE: src/ai/movementController.js
  // ==========================================================
  /**
   * All Automatic — Phase 3 (Layers B & C): Independent Movement Controller
   * Exclusively owns bot leg steering: consumes a single MovementOrder from tourPlanner.js,
   * executes A* / stair transitions / tactical strafe / retreat / Melee Assist pursuit,
   * and delegates final WASD + additive Auto Evade output to navigator.js.
   *
   * Strictly NEVER fires guns, reloads, loots items, or triggers consumables.
   */
  let mcStrafeDir = 1;
  let mcNextStrafeFlip = 0;
  let mcJukeDir = 1;
  let mcNextJukeFlip = 0;
  let mcUsingMeleeAssistThisTick = false;
  function mcStopMeleeAssistPursuit() {
    try {
      const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
      if (meleeApi && meleeApi.isPursuing && typeof meleeApi.stopPursuit === 'function') {
        meleeApi.stopPursuit();
      }
    } catch (_) {}
  }
  function mcResetState() {
    mcStrafeDir = 1;
    mcNextStrafeFlip = 0;
    mcJukeDir = 1;
    mcNextJukeFlip = 0;
    mcUsingMeleeAssistThisTick = false;
    mcStopMeleeAssistPursuit();
  }
  function mcDisengage(im) {
    mcResetState();
    navReleaseBotMovement(im);
    navResetState();
  }
  function mcHasWalkObstacleBetween(pStart, pEnd, playerLayer, obstacles, buildings) {
    if (!pStart || !pEnd) return false;
    if (checkBulletObstacleIntersection(pStart, pEnd, playerLayer)) return true;

    const minX = Math.min(pStart.x, pEnd.x) - 6;
    const maxX = Math.max(pStart.x, pEnd.x) + 6;
    const minY = Math.min(pStart.y, pEnd.y) - 6;
    const maxY = Math.max(pStart.y, pEnd.y) + 6;

    if (Array.isArray(obstacles)) {
      for (const obs of obstacles) {
        if (!obs || obs.destroyed || obs.isBuilding || obs.type === 4) continue;
        const def = obs.definition;
        if (obs.dead && !def?.isWindow) continue;
        if (def?.noCollisions || def?.isStair) continue;
        if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
        const pos = obs.position;
        if (!pos || pos.x < minX || pos.x > maxX || pos.y < minY || pos.y > maxY) continue;
        const hb = getObstacleHitbox(obs);
        if (!hb) continue;
        if (checkHitboxLineIntersection(hb, pStart, pEnd, pos, obs.scale || 1)) return true;
      }
    }

    if (Array.isArray(buildings)) {
      for (const b of buildings) {
        if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
        if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
        if (checkHitboxLineIntersection(b.hitbox, pStart, pEnd, b.position, 1)) return true;
      }
    }
    return false;
  }

  function mcRunAStarMove(ctx, goalPos, goalKey, goalLayer, ignoreGoalObs, wantsMove) {
    navTryAutoOpenNearbyDoor(ctx.localPos, null, ctx.obstacles, ctx.sense.playerLayer, ctx.im, ctx.now);
    if (!wantsMove || !goalPos) {
      state.allAutoPathPoints = [];
      navApplyBotMovement(ctx.im, 0, false, ctx.now);
      return { angle: null, breachObstacle: null, unreachable: false, stuckTargetAbort: false, isStairTransition: false };
    }

    const nav = navPlanMovement(
      ctx.localPos,
      goalPos,
      goalKey,
      goalLayer,
      ignoreGoalObs,
      ctx.buildings,
      ctx.obstacles,
      ctx.hazards,
      ctx.sense,
      ctx.sense.playerLayer,
      true,
      ctx.now
    );

    if (nav.stuckTargetAbort && goalKey) {
      wmMarkUnreachable(goalKey, ctx.now, 18000);
    }
    navTryAutoOpenNearbyDoor(ctx.localPos, nav.angle, ctx.obstacles, ctx.sense.playerLayer, ctx.im, ctx.now);
    let shouldMoveNow = true;
    if (nav.breachObstacle && !ctx.sense.isReloading && !ctx.sense.isHealing) {
      const bSurf = getClosestPointOnObstacle(nav.breachObstacle, ctx.localPos);
      const stopBreachDist = Math.max(0.8, (ctx.sense.melee?.offsetDist || 2.5) + (ctx.sense.melee?.radius || 1.2) - 0.55);
      if (bSurf && bSurf.dist <= stopBreachDist) {
        shouldMoveNow = false;
      }
    }
    navApplyBotMovement(ctx.im, nav.angle, shouldMoveNow, ctx.now);
    return nav;
  }

  function mcExecuteMeleePursuit(ctx, stop) {
    const targetEnemy = stop.enemy;
    const targetPos = stop.pos;
    const targetLayer = typeof stop.layer === 'number' ? stop.layer : ctx.sense.playerLayer;
    const sameFloor = stop.isSameFloor !== false;
    const curDist = Math.hypot(targetPos.x - ctx.localPos.x, targetPos.y - ctx.localPos.y);

    const item = ctx.player?.activeItem;
    const hitDelay = typeof item?.hitDelay === 'number'
      ? item.hitDelay
      : (typeof item?.definition?.hitDelay === 'number' ? item.definition.hitDelay : 50);
    const leadDt = (hitDelay + 35) / 1000;
    const localVel = state.localWorldVel || { vx: 0, vy: 0 };
    const enemyVel = targetEnemy?.enemyWorldVel || { vx: 0, vy: 0 };
    const predDx = (targetPos.x + (enemyVel.vx || 0) * leadDt) - (ctx.localPos.x + (localVel.vx || 0) * leadDt);
    const predDy = (targetPos.y + (enemyVel.vy || 0) * leadDt) - (ctx.localPos.y + (localVel.vy || 0) * leadDt);
    let meleeAngle = normalizeAngle(Math.atan2(predDy, predDx) - ctx.sense.melee.offsetAngle);
    const meleeReach = ctx.sense.melee.offsetDist + ctx.sense.melee.radius + 2.65;

    const walkBlocked = sameFloor
      ? mcHasWalkObstacleBetween(ctx.localPos, targetPos, ctx.sense.playerLayer, ctx.obstacles, ctx.buildings)
      : true;

    if (sameFloor && !walkBlocked && curDist <= 22 && targetEnemy?.player) {
      const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
      if (meleeApi && typeof meleeApi.startPursuit === 'function') {
        if (meleeApi.config && !meleeApi.config.enabled) meleeApi.config.enabled = true;
        if (!meleeApi.isPursuing || meleeApi.targetPlayer !== targetEnemy.player) {
          meleeApi.startPursuit(targetEnemy.player);
        }
        // ONLY hand over steering if Melee Assist ACTUALLY latched (startPursuit rejects while server is still switching from gun -> slot 2!)
        if (meleeApi.isPursuing && meleeApi.targetPlayer === targetEnemy.player) {
          mcUsingMeleeAssistThisTick = true;
          if (typeof meleeApi.optimalMeleeAngle === 'number') {
            meleeAngle = meleeApi.optimalMeleeAngle;
          }
          state.allAutoPathPoints = [{ x: ctx.localPos.x, y: ctx.localPos.y }, { x: targetPos.x, y: targetPos.y }];
          return {
            navAngle: Math.atan2(predDy, predDx),
            breachObstacle: null,
            unreachable: false,
            usingMeleeAssist: true,
            meleeAngle,
            meleeDist: curDist,
            meleeReach,
            containerSurfDist: 999,
            containerSurfAngle: 0,
            containerWallBetween: true
          };
        }
      }

      // Immediate zero-stall pursuit fallback (used during gun->melee switch ping & in headless mode)
      const chaseAngle = Math.atan2(predDy, predDx);
      navApplyBotMovement(ctx.im, chaseAngle, curDist > 0.1, ctx.now);
      state.allAutoPathPoints = [{ x: ctx.localPos.x, y: ctx.localPos.y }, { x: targetPos.x, y: targetPos.y }];
      return {
        navAngle: chaseAngle,
        breachObstacle: null,
        unreachable: false,
        usingMeleeAssist: false,
        meleeAngle,
        meleeDist: curDist,
        meleeReach,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    }

    mcStopMeleeAssistPursuit();
    const nav = mcRunAStarMove(ctx, targetPos, stop.key, targetLayer, null, true);
    return {
      navAngle: !sameFloor && nav.angle !== null ? nav.angle : meleeAngle,
      breachObstacle: nav.breachObstacle,
      unreachable: !!nav.unreachable,
      usingMeleeAssist: false,
      meleeAngle,
      meleeDist: sameFloor ? curDist : 999,
      meleeReach,
      containerSurfDist: 999,
      containerSurfAngle: 0,
      containerWallBetween: true
    };
  }

  /**
   * Executes a single MovementOrder emitted by tourPlanner.js.
   */
  function mcExecuteMovementOrder(order, ctx, combatInfo) {
    mcUsingMeleeAssistThisTick = false;

    // Highest executive override: Melee Override (< 0.5m .. > 0.8m) takes direct leg control (unless Gun Only)
    if (!config.allAutoGunOnly && combatInfo?.meleeOverrideActive && combatInfo.meleeTargetEnemy) {
      const mEnemy = combatInfo.meleeTargetEnemy;
      const ep = mEnemy.enemyWorldPos || getPlayerWorldPosition(mEnemy.player);
      if (ep) {
        const sameFloor = mEnemy.isSameFloor !== false;
        const eLayer = typeof mEnemy.player?.layer === 'number' ? mEnemy.player.layer : (mEnemy.layer ?? ctx.sense.playerLayer);
        state.allAutoModeLabel = sameFloor ? 'MELEE' : 'STAIRS';
        state.allAutoGoalPos = ep;
        state.allAutoGoalLabel = sameFloor ? 'MELEE < 0.5m' : 'STAIRS MELEE';
        const syntheticStop = {
          enemy: mEnemy,
          pos: ep,
          layer: eLayer,
          isSameFloor: sameFloor,
          key: `melee_${getEntityKey(mEnemy.player)}`
        };
        const meleeRes = mcExecuteMeleePursuit(ctx, syntheticStop);
        if (!mcUsingMeleeAssistThisTick) mcStopMeleeAssistPursuit();
        return meleeRes;
      }
    }

    const stop = order?.activeStop;
    if (!stop || !stop.pos) {
      mcStopMeleeAssistPursuit();
      state.allAutoModeLabel = 'IDLE';
      state.allAutoGoalPos = null;
      state.allAutoGoalLabel = '';
      state.allAutoPathPoints = [];
      navApplyBotMovement(ctx.im, 0, false, ctx.now);
      return {
        navAngle: null,
        breachObstacle: null,
        unreachable: false,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    }

    state.allAutoModeLabel = order.modeLabel || 'IDLE';
    state.allAutoGoalLabel = order.goalLabel || '';
    state.allAutoGoalPos = stop.pos;

    let result = null;

    if (stop.cat === 'CAT_14') {
      const nav = mcRunAStarMove(ctx, stop.pos, 'dodge', ctx.sense.playerLayer, null, true);
      result = {
        navAngle: nav.angle,
        breachObstacle: nav.breachObstacle,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    } else if (stop.cat === 'CAT_13') {
      const nav = mcRunAStarMove(ctx, stop.pos, 'gas', 0, null, true);
      result = {
        navAngle: nav.angle,
        breachObstacle: nav.breachObstacle,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    } else if (stop.cat === 'CAT_12' || stop.cat === 'CAT_16') {
      // Pure retreat / out-of-ammo retreat movement (NEVER triggers healing consumables)
      state.allAutoCoverPos = stop.coverPos || null;
      const tPos = stop.threatPos;
      const exposed = tPos ? !checkBulletObstacleIntersection(tPos, ctx.localPos, ctx.sense.playerLayer) : false;
      const distGoal = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
      const wantsMove = distGoal > 2.2;

      let moveGoal = stop.pos;
      if (wantsMove && exposed && stop.coverPos) {
        if (ctx.now >= mcNextJukeFlip) {
          mcJukeDir = -mcJukeDir;
          mcNextJukeFlip = ctx.now + 350 + Math.random() * 250;
        }
        const ang = Math.atan2(stop.pos.y - ctx.localPos.y, stop.pos.x - ctx.localPos.x) + mcJukeDir * 0.42;
        moveGoal = {
          x: clamp(ctx.localPos.x + Math.cos(ang) * 12, 18, ctx.sense.map.mapWidth - 18),
          y: clamp(ctx.localPos.y + Math.sin(ang) * 12, 18, ctx.sense.map.mapHeight - 18)
        };
      }
      state.allAutoGoalPos = moveGoal;
      const nav = mcRunAStarMove(ctx, moveGoal, stop.cat === 'CAT_16' ? 'out_of_ammo_retreat' : 'retreat', ctx.sense.playerLayer, null, wantsMove);
      result = {
        navAngle: nav.angle,
        breachObstacle: nav.breachObstacle,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    } else if (stop.cat === 'CAT_11') {
      let moveTarget = stop.pos;
      let moveLayer = stop.layer;
      const dist = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
      const bestGun = combatInfo?.bestGun;
      const hasClearLine = !!(combatInfo?.chosenLine && combatInfo.chosenLine.player === stop.enemy?.player);

      if (!stop.isCriticalKill && hasClearLine && stop.isSameFloor !== false && bestGun && dist <= bestGun.range * 0.92) {
        if (ctx.now >= mcNextStrafeFlip) {
          mcStrafeDir = -mcStrafeDir;
          mcNextStrafeFlip = ctx.now + 700 + Math.random() * 450;
        }
        const toTargetAng = Math.atan2(stop.pos.y - ctx.localPos.y, stop.pos.x - ctx.localPos.x);
        const tangentAng = toTargetAng + mcStrafeDir * (Math.PI * 0.5);
        let radialBias = 0;
        if (dist < bestGun.minIdealDist) radialBias = -0.65;
        else if (dist > bestGun.maxIdealDist) radialBias = 0.65;
        const strafeAng = Math.atan2(
          Math.sin(tangentAng) + Math.sin(toTargetAng) * radialBias,
          Math.cos(tangentAng) + Math.cos(toTargetAng) * radialBias
        );
        moveTarget = {
          x: clamp(ctx.localPos.x + Math.cos(strafeAng) * 14, 18, ctx.sense.map.mapWidth - 18),
          y: clamp(ctx.localPos.y + Math.sin(strafeAng) * 14, 18, ctx.sense.map.mapHeight - 18)
        };
        moveLayer = ctx.sense.playerLayer;
      }

      const nav = mcRunAStarMove(ctx, moveTarget, stop.key, moveLayer, null, true);
      result = {
        navAngle: nav.angle,
        breachObstacle: nav.breachObstacle,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    } else if (stop.kind === 'loot') {
      const diffFloor = typeof stop.layer === 'number' && stop.layer !== ctx.sense.playerLayer;
      const dist = Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y);
      const nav = mcRunAStarMove(ctx, stop.pos, stop.key, stop.layer, null, diffFloor || dist > 1.7);
      if (nav.unreachable) wmMarkUnreachable(stop.key, ctx.now, 18000);
      result = {
        navAngle: nav.angle,
        breachObstacle: nav.breachObstacle,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    } else if (stop.kind === 'container') {
      const obs = stop.obsRef;
      const diffFloor = typeof stop.layer === 'number' && stop.layer !== ctx.sense.playerLayer;
      const surf = obs ? getClosestPointOnObstacle(obs, ctx.localPos) : null;
      const surfPt = surf || { x: stop.pos.x, y: stop.pos.y, dist: Math.hypot(stop.pos.x - ctx.localPos.x, stop.pos.y - ctx.localPos.y) };
      const wallBetween = diffFloor ? true : !!checkBulletObstacleIntersection(ctx.localPos, stop.pos, ctx.sense.playerLayer, obs);
      const navTarget = (diffFloor || wallBetween) ? stop.pos : { x: surfPt.x, y: surfPt.y };
      const stopDist = stop.isUnlockingAirdrop
        ? 2.6
        : (stop.requiresInteract ? 2.2 : Math.max(0.8, ctx.sense.melee.offsetDist + ctx.sense.melee.radius - 1.15));
      const wantsMove = diffFloor || wallBetween || surfPt.dist > stopDist;

      state.allAutoGoalPos = diffFloor ? stop.pos : { x: surfPt.x, y: surfPt.y };
      const nav = mcRunAStarMove(ctx, navTarget, stop.key, stop.layer, diffFloor ? null : obs, wantsMove);
      if (nav.unreachable) wmMarkUnreachable(stop.key, ctx.now, 18000);

      const surfAng = normalizeAngle(Math.atan2(surfPt.y - ctx.localPos.y, surfPt.x - ctx.localPos.x) - ctx.sense.melee.offsetAngle);
      result = {
        navAngle: nav.angle,
        breachObstacle: (nav.breachObstacle && nav.breachObstacle !== obs) ? nav.breachObstacle : null,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: wallBetween ? 999 : surfPt.dist,
        containerSurfAngle: surfAng,
        containerWallBetween: wallBetween
      };
    } else {
      // CAT_15 Exploration / Safe Zone Patrol
      const nav = mcRunAStarMove(ctx, stop.pos, stop.key, stop.layer, null, true);
      if (nav.unreachable) wmMarkUnreachable(stop.key, ctx.now, 20000);
      result = {
        navAngle: nav.angle,
        breachObstacle: nav.breachObstacle,
        unreachable: !!nav.unreachable,
        usingMeleeAssist: false,
        meleeAngle: 0,
        meleeDist: 999,
        meleeReach: 6.6,
        containerSurfDist: 999,
        containerSurfAngle: 0,
        containerWallBetween: true
      };
    }

    if (!mcUsingMeleeAssistThisTick) {
      mcStopMeleeAssistPursuit();
    }
    return result;
  }

  // ==========================================================
  // MODULE: src/ai/actionController.js
  // ==========================================================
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
  function acResetState() {
    acPrevPlayerId = null;
    acPrevHealth = null;
    acLastEnemyDamageAt = 0;
    acCancelHealUntil = 0;
    acMeleeOverrideActive = false;
    acMeleeTargetEnemy = null;
    acLastShotFiredAt = 0;
    acWasInCombatRange = false;
  }
  function acNotifyShotFired(now = performance.now()) {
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
  function acPreEvaluate(ctx) {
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
  function acExecuteActionLayer(ctx, pre, order, moveRes) {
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

  // ==========================================================
  // MODULE: src/ai/brain.js
  // ==========================================================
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
  function disengageAllAutomatic() {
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
  function updateAllAutomaticTargeting() {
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
  function updateAllAutomaticActions() {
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

  // ==========================================================
  // MODULE: src/ai/emote.js
  // ==========================================================
  /**
   * Standalone Social, Reply & Kill Celebration Emote Module
   *
   * Completely independent from Combat, Navigation, and Action layers (zero side effects on other modules):
   *   1. Kill Celebration Emotes: fires 3 random equipped emotes per kill gained.
   *   2. Emote Reply: detects incoming emotes from teammates or enemies (via UpdatePacket.emotes + sprite fallback)
   *      and replies promptly with 1-2 random equipped emotes.
   *   3. Frequent Teammate & Enemy Interaction: drops 1-2 random emotes frequently when greeting,
   *      traveling with teammates, spotting, fighting, or knocking enemies.
   */
  const EMOTE_KILL_BURST_COUNT = 3;
  const EMOTE_BURST_GAP_MIN_MS = 550;
  const EMOTE_BURST_GAP_MAX_MS = 780;
  const EMOTE_SOCIAL_MIN_BURST_GAP_MS = 1800;
  const EMOTE_REPLY_MIN_GAP_MS = 1400;
  const EMOTE_REPLY_PER_SENDER_COOLDOWN_MS = 2500;
  const EMOTE_REPLY_RADIUS = 68;
  const EMOTE_TEAMMATE_RADIUS = 48;
  const EMOTE_ENEMY_RADIUS = 62;
  const EMOTE_KNOCK_RADIUS = 50;
  const EMOTE_ENTITY_GREET_COOLDOWN_MS = 7000;

  let emoteTrackPlayerId = null;
  let emoteLastKillCount = -1;
  let emotePendingCount = 0;
  let emoteNextEmitAt = 0;
  let emoteLastSocialBurstAt = 0;
  let emoteLastReplyAt = 0;
  let emoteNextTeammateAt = 0;
  let emoteNextEnemyAt = 0;
  let emoteLastProcessedPacketTime = 0;

  const emoteSeenTeammates = new Map();  // key -> lastGreetAt
  const emoteSeenEnemies = new Map();    // key -> lastTauntAt
  const emoteSeenKnocks = new Set();     // key of already-celebrated downed enemy
  const emoteLastReplyBySender = new Map(); // senderKey -> lastReplyAt
  const emotePrevSpriteVisible = new Map(); // senderKey -> boolean (fallback sprite detector)

  function emoteRandRange(minMs, maxMs) {
    return minMs + Math.random() * (maxMs - minMs);
  }

  function emoteRandBurst12() {
    return Math.random() < 0.42 ? 1 : 2;
  }

  function emoteQueueBurst(count, now, initialDelayMs = 120) {
    if (count <= 0) return;
    emotePendingCount = Math.min(9, emotePendingCount + count);
    if (!emoteNextEmitAt || now >= emoteNextEmitAt) {
      emoteNextEmitAt = now + initialDelayMs;
    }
  }
  function emoteResetState() {
    emoteTrackPlayerId = null;
    emoteLastKillCount = -1;
    emotePendingCount = 0;
    emoteNextEmitAt = 0;
    emoteLastSocialBurstAt = 0;
    emoteLastReplyAt = 0;
    emoteNextTeammateAt = 0;
    emoteNextEnemyAt = 0;
    emoteLastProcessedPacketTime = 0;
    emoteSeenTeammates.clear();
    emoteSeenEnemies.clear();
    emoteSeenKnocks.clear();
    emoteLastReplyBySender.clear();
    emotePrevSpriteVisible.clear();
  }

  function emoteGetUIManager() {
    const game = (typeof window !== 'undefined') ? (window.Game || window.__SUROI_GAME__) : null;
    return (typeof window !== 'undefined' && window.__SUROI_UI_MANAGER__) || game?.uiManager || null;
  }

  function emotePruneTrackingMaps(now) {
    for (const [k, t] of emoteSeenTeammates.entries()) {
      if (now - t > 25000) emoteSeenTeammates.delete(k);
    }
    for (const [k, t] of emoteSeenEnemies.entries()) {
      if (now - t > 25000) emoteSeenEnemies.delete(k);
    }
    for (const [k, t] of emoteLastReplyBySender.entries()) {
      if (now - t > 20000) emoteLastReplyBySender.delete(k);
    }
    if (emoteSeenKnocks.size > 40) {
      emoteSeenKnocks.clear();
    }
    if (emotePrevSpriteVisible.size > 80) {
      emotePrevSpriteVisible.clear();
    }
  }

  function emoteFindPlayerById(senderId) {
    if (senderId === undefined || senderId === null) return null;
    if (typeof playerRegistry !== 'undefined' && playerRegistry) {
      for (const p of playerRegistry) {
        if (p && !p.dead && !p.destroyed && p.id === senderId) return p;
      }
    }
    if (Array.isArray(state.enemies)) {
      for (const e of state.enemies) {
        if (e?.player && !e.player.dead && !e.player.destroyed && e.player.id === senderId) return e.player;
      }
    }
    return null;
  }

  function emoteCheckIncomingReplies(localPlayer, localPos, localID, now) {
    if (!localPos) return false;
    if (now - emoteLastReplyAt < EMOTE_REPLY_MIN_GAP_MS) return false;

    let shouldReply = false;
    let replySenderKey = null;

    // Path A: Exact incoming emote packets captured from Game.processUpdate(updateData.emotes)
    const buf = (typeof window !== 'undefined') ? window.__SUROI_INCOMING_EMOTES__ : null;
    if (Array.isArray(buf) && buf.length > 0) {
      let newestTime = emoteLastProcessedPacketTime;
      for (let i = 0; i < buf.length; i++) {
        const ev = buf[i];
        if (!ev || ev.time <= emoteLastProcessedPacketTime) continue;
        if (ev.time > newestTime) newestTime = ev.time;
        if (now - ev.time > 2200) continue;

        const sid = ev.playerID;
        if (sid === localPlayer.id || (localID >= 0 && sid === localID)) continue;

        const sender = emoteFindPlayerById(sid);
        if (sender) {
          const sp = getPlayerWorldPosition(sender);
          if (sp && Math.hypot(sp.x - localPos.x, sp.y - localPos.y) > EMOTE_REPLY_RADIUS) continue;
        }

        const skey = `p_${sid}`;
        const lastRep = emoteLastReplyBySender.get(skey) || 0;
        if (now - lastRep >= EMOTE_REPLY_PER_SENDER_COOLDOWN_MS) {
          shouldReply = true;
          replySenderKey = skey;
        }
      }
      emoteLastProcessedPacketTime = newestTime;
    }

    // Path B: Fallback sprite visibility detector (player.emoteImage.visible rising edge)
    if (!shouldReply && typeof playerRegistry !== 'undefined' && playerRegistry) {
      for (const p of playerRegistry) {
        if (!p || p === localPlayer || p.dead || p.destroyed) continue;
        if (localID >= 0 && p.id === localID) continue;
        const skey = `s_${getEntityKey(p)}`;
        const vis = !!(p.emoteImage?.visible || p.emoteContainer?.visible);
        const prevVis = !!emotePrevSpriteVisible.get(skey);
        emotePrevSpriteVisible.set(skey, vis);

        if (vis && !prevVis) {
          const sp = getPlayerWorldPosition(p);
          if (sp && Math.hypot(sp.x - localPos.x, sp.y - localPos.y) <= EMOTE_REPLY_RADIUS) {
            const lastRep = emoteLastReplyBySender.get(skey) || 0;
            if (now - lastRep >= EMOTE_REPLY_PER_SENDER_COOLDOWN_MS) {
              shouldReply = true;
              replySenderKey = skey;
              break;
            }
          }
        }
      }
    }

    if (shouldReply && replySenderKey) {
      emoteLastReplyBySender.set(replySenderKey, now);
      emoteLastReplyAt = now;
      emoteLastSocialBurstAt = now;
      // Natural human-like 240-520ms reaction delay, then reply with 1-2 random emotes
      emoteQueueBurst(emoteRandBurst12(), now, emoteRandRange(240, 520));
      return true;
    }
    return false;
  }
  function updateEmoteModule() {
    if (!config.enabled || !config.allAutomatic) return;

    const player = state.localPlayer;
    if (!player || player.dead || player.destroyed || player.downed) return;

    const im = getInputManager();
    if (!im) return;

    const now = performance.now();
    const pid = player.id ?? null;
    const localID = typeof getLocalPlayerID === 'function' ? getLocalPlayerID() : -1;
    const uim = emoteGetUIManager();
    const curKills = aiGetKillCount(uim);

    // Reset tracking cleanly on new match / respawn
    if (pid !== emoteTrackPlayerId || (emoteLastKillCount >= 0 && curKills < emoteLastKillCount)) {
      emoteResetState();
      emoteTrackPlayerId = pid;
      emoteLastKillCount = curKills;
      emoteLastProcessedPacketTime = now;
      emoteNextTeammateAt = now + emoteRandRange(1500, 2800);
      emoteNextEnemyAt = now + emoteRandRange(1500, 2800);
      return;
    }

    // 1. Kill Celebration Emotes (always prioritized, bypasses social cooldown)
    if (emoteLastKillCount >= 0 && curKills > emoteLastKillCount) {
      const gained = curKills - emoteLastKillCount;
      emoteLastKillCount = curKills;
      emoteQueueBurst(gained * EMOTE_KILL_BURST_COUNT, now, 120);
    } else if (emoteLastKillCount < 0) {
      emoteLastKillCount = curKills;
    }

    const localPos = getPlayerWorldPosition(player);

    // 2. Reply promptly whenever a teammate or enemy emotes nearby
    const replied = emoteCheckIncomingReplies(player, localPos, localID, now);

    // 3. Frequent Social Interaction Emotes with Teammates & Enemies (1-2 emote bursts)
    const canStartSocialBurst =
      !replied &&
      localPos &&
      emotePendingCount === 0 &&
      (now - emoteLastSocialBurstAt >= EMOTE_SOCIAL_MIN_BURST_GAP_MS);

    if (canStartSocialBurst) {
      let triggeredSocial = false;

      // 3A. Teammates nearby (from playerRegistry, identified by teammateName)
      let hasNearbyTeammate = false;
      let newTeammateGreet = false;
      if (typeof playerRegistry !== 'undefined' && playerRegistry) {
        for (const p of playerRegistry) {
          if (!p || p === player || p.dead || p.destroyed || !p.teammateName) continue;
          const tp = getPlayerWorldPosition(p);
          if (!tp) continue;
          const d = Math.hypot(tp.x - localPos.x, tp.y - localPos.y);
          if (d <= EMOTE_TEAMMATE_RADIUS) {
            hasNearbyTeammate = true;
            const key = getEntityKey(p);
            const lastAt = emoteSeenTeammates.get(key) || 0;
            if (now - lastAt >= EMOTE_ENTITY_GREET_COOLDOWN_MS) {
              emoteSeenTeammates.set(key, now);
              newTeammateGreet = true;
            }
          }
        }
      }

      if (hasNearbyTeammate && (newTeammateGreet || now >= emoteNextTeammateAt)) {
        emoteQueueBurst(emoteRandBurst12(), now, 140);
        emoteLastSocialBurstAt = now;
        emoteNextTeammateAt = now + emoteRandRange(2600, 4800);
        triggeredSocial = true;
      }

      // 3B. Enemies nearby (newly spotted, knocked/downed, or frequent combat banter)
      if (!triggeredSocial && Array.isArray(state.enemies) && state.enemies.length > 0) {
        let hasNearbyEnemy = false;
        let newEnemySpotted = false;
        let newEnemyKnocked = false;

        for (const e of state.enemies) {
          if (!e || !e.player || e.player.dead || e.player.destroyed) continue;
          const ep = e.enemyWorldPos || getPlayerWorldPosition(e.player);
          if (!ep) continue;
          const d = Math.hypot(ep.x - localPos.x, ep.y - localPos.y);
          const key = getEntityKey(e.player);

          if (e.isDowned && d <= EMOTE_KNOCK_RADIUS && !emoteSeenKnocks.has(key)) {
            emoteSeenKnocks.add(key);
            newEnemyKnocked = true;
          }
          if (d <= EMOTE_ENEMY_RADIUS) {
            hasNearbyEnemy = true;
            const lastAt = emoteSeenEnemies.get(key) || 0;
            if (now - lastAt >= EMOTE_ENTITY_GREET_COOLDOWN_MS) {
              emoteSeenEnemies.set(key, now);
              newEnemySpotted = true;
            }
          }
        }

        if (newEnemyKnocked || (hasNearbyEnemy && (newEnemySpotted || now >= emoteNextEnemyAt))) {
          emoteQueueBurst(emoteRandBurst12(), now, 130);
          emoteLastSocialBurstAt = now;
          emoteNextEnemyAt = now + emoteRandRange(2400, 4400);
        }
      }

      emotePruneTrackingMaps(now);
    }

    // 4. Drain Emote Queue smoothly
    if (emotePendingCount > 0 && now >= emoteNextEmitAt) {
      aiSendRandomEquippedEmote(im);
      emotePendingCount--;
      emoteNextEmitAt = now + (emotePendingCount > 0 ? emoteRandRange(EMOTE_BURST_GAP_MIN_MS, EMOTE_BURST_GAP_MAX_MS) : 0);
    }
  }

  // ==========================================================
  // MODULE: src/render/canvas.js
  // ==========================================================
  /**
   * Fullscreen Overlay Canvas & World-to-Screen Projection Engine
   */
  let overlayCanvas = null;
  let overlayCtx = null;
  function initOverlayCanvas() {
    overlayCanvas = document.createElement('canvas');
    overlayCanvas.id = 'suroi-aim-assist-overlay';
    overlayCanvas.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none;
      z-index: 9999;
    `;
    document.body.appendChild(overlayCanvas);
    overlayCtx = overlayCanvas.getContext('2d');

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      overlayCanvas.width = Math.round(window.innerWidth * dpr);
      overlayCanvas.height = Math.round(window.innerHeight * dpr);
    }
    resize();
    window.addEventListener('resize', resize);
  }
  function worldToScreen(worldPt) {
    if (!worldPt) return null;
    const player = state.localPlayer;
    const container = player?.container;

    if (container && !container.destroyed) {
      const parent = container.parent;
      if (parent && typeof parent.toGlobal === 'function') {
        try {
          const g = parent.toGlobal({ x: worldPt.x * 20, y: worldPt.y * 20 });
          if (g && !isNaN(g.x) && !isNaN(g.y)) {
            return { x: g.x, y: g.y };
          }
        } catch (_) {}
      }

      try {
        const p0 = container.toGlobal({ x: 0, y: 0 });
        const p1 = container.toGlobal({ x: 20, y: 0 });
        if (p0 && p1 && !isNaN(p0.x) && !isNaN(p1.x)) {
          const pxPerUnit = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 28;
          state.pixelsPerWorldUnit = pxPerUnit;
          const localWorldPos = getPlayerWorldPosition(player) || { x: 0, y: 0 };
          return {
            x: p0.x + (worldPt.x - localWorldPos.x) * pxPerUnit,
            y: p0.y + (worldPt.y - localWorldPos.y) * pxPerUnit
          };
        }
      } catch (_) {}
    }

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const localWorldPos = getPlayerWorldPosition(player) || { x: 0, y: 0 };
    const pxPerUnit = state.pixelsPerWorldUnit || 28;
    return {
      x: cx + (worldPt.x - localWorldPos.x) * pxPerUnit,
      y: cy + (worldPt.y - localWorldPos.y) * pxPerUnit
    };
  }

  // ==========================================================
  // MODULE: src/render/trajectory.js
  // ==========================================================
  /**
   * Ballistic Trajectory Raycast Preview & Obstacle Collision Renderer
   */
  function updateBulletTrajectoryAndObstruction() {
    state.bulletTrajectory.hasObstacle = false;
    state.bulletTrajectory.hitPointWorld = null;
    state.bulletTrajectory.hitPointScreen = null;
    state.bulletTrajectory.hitDistWorld = 0;
    state.bulletTrajectory.obstacle = null;
    state.bulletTrajectory.targetBlocked = false;
    state.bulletTrajectory.reflectedRays = [];
    state.bulletTrajectory.isReflectiveHit = false;
    state.isCeaseFireActive = false;

    if (!config.enabled || !state.localPlayer) return;

    const weaponData = getActiveWeaponData(state.localPlayer);
    if (weaponData.isMelee || weaponData.isThrowable) return;

    const localWorldPos = getPlayerWorldPosition(state.localPlayer);
    if (!localWorldPos) return;

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    let currentAimAngle;
    if ((config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse) && typeof state.assistedAngle === 'number') {
      currentAimAngle = state.assistedAngle;
    } else {
      const im = getInputManager();
      if (im && typeof im.rotation === 'number' && !isNaN(im.rotation)) {
        currentAimAngle = im.rotation;
      } else if (state.localPlayer?.container && typeof state.localPlayer.container.rotation === 'number' && !isNaN(state.localPlayer.container.rotation)) {
        currentAimAngle = state.localPlayer.container.rotation;
      } else {
        const pScreen = worldToScreen(localWorldPos) || { x: cx, y: cy };
        currentAimAngle = Math.atan2(state.mouseY - pScreen.y, state.mouseX - pScreen.x);
      }
    }

    const muzzleLength = Math.max(1.8, weaponData.length || 3.0);
    const offset = weaponData.offset || 0;
    const cosA = Math.cos(currentAimAngle);
    const sinA = Math.sin(currentAimAngle);

    // Muzzle world position (lateral offset from player bore axis)
    // In Suroi: Vec.rotate(Vec(length, offset), rotation)
    // rx = length * cosA - offset * sinA
    // ry = length * sinA + offset * cosA
    const pMuzzleWorld = {
      x: localWorldPos.x + cosA * muzzleLength - sinA * offset,
      y: localWorldPos.y + sinA * muzzleLength + cosA * offset
    };

    // Cast ray from near player / gun mount base to catch point-blank cover & obstacles
    const pRayStartWorld = {
      x: localWorldPos.x + cosA * 0.8 - sinA * offset,
      y: localWorldPos.y + sinA * 0.8 + cosA * offset
    };

    // Exact firearm ballistic range (e.g. Badlander/Shotgun 48, Pistols 70-120, Rifles 160-180, Snipers 250-300)
    const maxRange = Math.max(15, weaponData.range || 120);

    // Bullets in Suroi fly in direction (cosA, sinA) starting from muzzle
    const pEndWorld = {
      x: pMuzzleWorld.x + cosA * maxRange,
      y: pMuzzleWorld.y + sinA * maxRange
    };

    const playerLayer = state.localPlayer.layer ?? 0;
    const hit = checkBulletObstacleIntersection(pRayStartWorld, pEndWorld, playerLayer);

    state.bulletTrajectory.rayStartScreen = worldToScreen(pMuzzleWorld) || worldToScreen(pRayStartWorld);
    state.bulletTrajectory.rayEndScreen = worldToScreen(pEndWorld);

    if (hit) {
      state.bulletTrajectory.hasObstacle = true;
      state.bulletTrajectory.hitPointWorld = hit.point;
      state.bulletTrajectory.hitPointScreen = worldToScreen(hit.point);
      state.bulletTrajectory.hitDistWorld = Math.hypot(hit.point.x - pMuzzleWorld.x, hit.point.y - pMuzzleWorld.y);
      state.bulletTrajectory.obstacle = hit.obstacle;

      // Handle reflective obstacles (ricochet reflection) vs non-reflective (stops clean)
      if (canReflectBullets(hit.obstacle) && hit.normal) {
        state.bulletTrajectory.isReflectiveHit = true;
        let currRayDir = { x: cosA, y: sinA };
        let currHit = hit;
        let remainingRange = Math.max(15, maxRange - hit.dist);
        let bounceCount = 0;

        while (currHit && canReflectBullets(currHit.obstacle) && currHit.normal && bounceCount < 3 && remainingRange > 1.0) {
          bounceCount++;
          const dot = currRayDir.x * currHit.normal.x + currRayDir.y * currHit.normal.y;
          let rx = currRayDir.x - 2 * dot * currHit.normal.x;
          let ry = currRayDir.y - 2 * dot * currHit.normal.y;
          const rl = Math.hypot(rx, ry) || 1;
          const nextDir = { x: rx / rl, y: ry / rl };

          const startPtWorld = {
            x: currHit.point.x + currHit.normal.x * 0.22 + nextDir.x * 0.08,
            y: currHit.point.y + currHit.normal.y * 0.22 + nextDir.y * 0.08
          };
          const endPtWorldMax = {
            x: startPtWorld.x + nextDir.x * remainingRange,
            y: startPtWorld.y + nextDir.y * remainingRange
          };

          const nextHit = checkBulletObstacleIntersection(startPtWorld, endPtWorldMax, playerLayer, null);
          const endPtWorld = nextHit ? nextHit.point : endPtWorldMax;
          const segDist = Math.hypot(endPtWorld.x - startPtWorld.x, endPtWorld.y - startPtWorld.y);
          remainingRange -= segDist;

          const startPtScreen = worldToScreen(currHit.point);
          const endPtScreen = worldToScreen(endPtWorld);

          state.bulletTrajectory.reflectedRays.push({
            bounceIndex: bounceCount,
            startWorld: currHit.point,
            endWorld: endPtWorld,
            startScreen: startPtScreen,
            endScreen: endPtScreen,
            hitObstacle: nextHit ? nextHit.obstacle : null,
            isReflectiveEnd: nextHit ? canReflectBullets(nextHit.obstacle) : false,
            distWorld: segDist
          });

          currRayDir = nextDir;
          currHit = nextHit;
        }
      } else {
        // Non-reflective obstacle: bullet STOPS cleanly at the impact surface
        state.bulletTrajectory.isReflectiveHit = false;
        state.bulletTrajectory.reflectedRays = [];
      }
    }

    if (state.lockedTarget) {
      const targetPos = getPlayerWorldPosition(state.lockedTarget.player);
      if (targetPos) {
        const directHit = checkBulletObstacleIntersection(pMuzzleWorld, targetPos, playerLayer);
        if (directHit) {
          state.bulletTrajectory.targetBlocked = true;
        }
      }
    }

    if (config.autoCeaseFire && !state.isAimingAtRicochet && !state.bulletTrajectory.isReflectiveHit) {
      if (state.lockedTarget && state.bulletTrajectory.targetBlocked) {
        state.isCeaseFireActive = true;
      }
    }
  }
  function renderBulletTrajectoryPreview(cx, cy) {
    if (!config.bulletTrajectoryPreview || !config.enabled || !state.localPlayer) return;
    const weaponData = getActiveWeaponData(state.localPlayer);
    if (weaponData.isMelee || weaponData.isThrowable) return;

    const traj = state.bulletTrajectory;
    if (!traj || !traj.rayStartScreen) return;

    const start = traj.rayStartScreen;
    const hasObstacle = traj.hasObstacle && traj.hitPointScreen;
    const end = hasObstacle ? traj.hitPointScreen : traj.rayEndScreen;
    if (!end) return;

    const isBlocked = traj.targetBlocked || state.isCeaseFireActive;
    const isReflectiveHit = traj.isReflectiveHit;

    overlayCtx.save();

    // 1. Ballistic dashed trajectory line matching grenade assist style
    const dashPattern = [7, 4];

    let strokeColor;
    if (isBlocked) {
      strokeColor = 'rgba(239, 68, 68, 0.95)';
    } else if (isReflectiveHit) {
      strokeColor = 'rgba(6, 182, 212, 0.95)';
    } else if (hasObstacle) {
      strokeColor = 'rgba(245, 158, 11, 0.95)';
    } else {
      strokeColor = 'rgba(56, 189, 248, 0.95)';
    }

    // Trajectory dashed core line
    overlayCtx.beginPath();
    overlayCtx.setLineDash(dashPattern);
    overlayCtx.moveTo(start.x, start.y);
    overlayCtx.lineTo(end.x, end.y);
    overlayCtx.strokeStyle = strokeColor;
    overlayCtx.lineWidth = 2.4;
    overlayCtx.stroke();

    // Subtle ambient glow line underlay for crisp legibility
    overlayCtx.beginPath();
    overlayCtx.setLineDash(dashPattern);
    overlayCtx.moveTo(start.x, start.y);
    overlayCtx.lineTo(end.x, end.y);
    overlayCtx.strokeStyle = isBlocked
      ? 'rgba(239, 68, 68, 0.25)'
      : (isReflectiveHit ? 'rgba(6, 182, 212, 0.25)' : (hasObstacle ? 'rgba(245, 158, 11, 0.25)' : 'rgba(56, 189, 248, 0.25)'));
    overlayCtx.lineWidth = 5.0;
    overlayCtx.stroke();

    overlayCtx.setLineDash([]); // Reset line dash for markers and crosshairs

    // 2. Reflected bounce dashed segments (when hitting reflective obstacles)
    if (isReflectiveHit && Array.isArray(traj.reflectedRays) && traj.reflectedRays.length > 0) {
      for (const refRay of traj.reflectedRays) {
        if (!refRay.startScreen || !refRay.endScreen) continue;

        overlayCtx.beginPath();
        overlayCtx.setLineDash(dashPattern);
        overlayCtx.moveTo(refRay.startScreen.x, refRay.startScreen.y);
        overlayCtx.lineTo(refRay.endScreen.x, refRay.endScreen.y);
        overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.95)';
        overlayCtx.lineWidth = 2.2;
        overlayCtx.stroke();

        // Bounce glow underlay
        overlayCtx.beginPath();
        overlayCtx.setLineDash(dashPattern);
        overlayCtx.moveTo(refRay.startScreen.x, refRay.startScreen.y);
        overlayCtx.lineTo(refRay.endScreen.x, refRay.endScreen.y);
        overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
        overlayCtx.lineWidth = 4.5;
        overlayCtx.stroke();

        overlayCtx.setLineDash([]);

        // Vertex reflection pip
        overlayCtx.beginPath();
        overlayCtx.arc(refRay.startScreen.x, refRay.startScreen.y, 4, 0, TWO_PI);
        overlayCtx.fillStyle = '#f59e0b';
        overlayCtx.fill();
        overlayCtx.strokeStyle = '#ffffff';
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();

        // If bounce stopped on a non-reflective obstacle, render stop marker
        if (!refRay.isReflectiveEnd && refRay.hitObstacle) {
          overlayCtx.beginPath();
          overlayCtx.arc(refRay.endScreen.x, refRay.endScreen.y, 5, 0, TWO_PI);
          overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.95)';
          overlayCtx.fill();
          overlayCtx.strokeStyle = '#ffffff';
          overlayCtx.lineWidth = 1.5;
          overlayCtx.stroke();
        } else if (!refRay.hitObstacle) {
          overlayCtx.beginPath();
          overlayCtx.arc(refRay.endScreen.x, refRay.endScreen.y, 3.5, 0, TWO_PI);
          overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.9)';
          overlayCtx.fill();
        }
      }
    }

    // 3. Dashed warning ray showing blocked target behind obstacle
    if (hasObstacle && state.lockedTarget && !isReflectiveHit) {
      overlayCtx.beginPath();
      overlayCtx.setLineDash([4, 4]);
      overlayCtx.moveTo(end.x, end.y);
      overlayCtx.lineTo(state.lockedTarget.screenX, state.lockedTarget.screenY);
      overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
      overlayCtx.lineWidth = 1.5;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);
    }

    // 4. Collision Impact Reticle / Ricochet Vertex Indicator
    if (hasObstacle) {
      if (isReflectiveHit) {
        const pulse = 1 + 0.1 * Math.sin(Date.now() / 150);
        overlayCtx.beginPath();
        overlayCtx.arc(end.x, end.y, 7 * pulse, 0, TWO_PI);
        overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.25)';
        overlayCtx.fill();
        overlayCtx.strokeStyle = '#f59e0b';
        overlayCtx.lineWidth = 1.8;
        overlayCtx.stroke();

        overlayCtx.beginPath();
        overlayCtx.arc(end.x, end.y, 3, 0, TWO_PI);
        overlayCtx.fillStyle = '#ffffff';
        overlayCtx.fill();

        overlayCtx.font = '600 10px Inter, system-ui, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'bottom';
        overlayCtx.fillStyle = '#f59e0b';
        overlayCtx.fillText(`RICOCHET (${traj.hitDistWorld.toFixed(1)}m)`, end.x, end.y - 10);
      } else {
        const markerColor = isBlocked ? 'rgba(239, 68, 68, 0.95)' : 'rgba(245, 158, 11, 0.95)';
        const labelColor = isBlocked ? '#f87171' : '#fbbf24';

        overlayCtx.beginPath();
        overlayCtx.arc(end.x, end.y, 6, 0, TWO_PI);
        overlayCtx.fillStyle = markerColor;
        overlayCtx.fill();
        overlayCtx.strokeStyle = '#ffffff';
        overlayCtx.lineWidth = 1.8;
        overlayCtx.stroke();

        const mr = 3.5;
        overlayCtx.beginPath();
        overlayCtx.moveTo(end.x - mr, end.y - mr);
        overlayCtx.lineTo(end.x + mr, end.y + mr);
        overlayCtx.moveTo(end.x + mr, end.y - mr);
        overlayCtx.lineTo(end.x - mr, end.y + mr);
        overlayCtx.strokeStyle = '#ffffff';
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();

        overlayCtx.font = '600 10px Inter, system-ui, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'bottom';
        overlayCtx.fillStyle = labelColor;
        const tagText = isBlocked
          ? `BLOCKED (${traj.hitDistWorld.toFixed(1)}m)`
          : `STOP (${traj.hitDistWorld.toFixed(1)}m)`;
        overlayCtx.fillText(tagText, end.x, end.y - 10);
      }
    } else {
      const reticleColor = '#38bdf8';
      const r = 6;
      overlayCtx.beginPath();
      overlayCtx.arc(end.x, end.y, 3, 0, TWO_PI);
      overlayCtx.fillStyle = reticleColor;
      overlayCtx.fill();

      overlayCtx.beginPath();
      overlayCtx.moveTo(end.x - r, end.y);
      overlayCtx.lineTo(end.x + r, end.y);
      overlayCtx.moveTo(end.x, end.y - r);
      overlayCtx.lineTo(end.x, end.y + r);
      overlayCtx.strokeStyle = reticleColor;
      overlayCtx.lineWidth = 1.5;
      overlayCtx.stroke();
    }

    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/ricochetVisuals.js
  // ==========================================================
  /**
   * Ricochet Visuals (Suggestion Assist Zone, Beams & HUD Badge)
   */
  function renderRicochetPrediction(cx, cy) {
    if (!config.ricochetPrediction || !config.enabled || !state.localPlayer) return;
    const weaponData = getActiveWeaponData(state.localPlayer);
    if (weaponData.isMelee || weaponData.isThrowable) return;

    const sol = state.ricochetSolution;
    if (!sol || !sol.hitScreen) return;

    const isHovered = state.isAimingAtRicochet;
    const hitScreen = sol.hitScreen;
    const radius = sol.assistRadiusScreen;

    overlayCtx.save();

    // 1. Dashed Ricochet Trajectory Beams connecting Player -> Wall 1 (-> Wall 2) -> Enemy
    if (Array.isArray(sol.pointsScreen) && sol.pointsScreen.length > 1) {
      overlayCtx.beginPath();
      overlayCtx.setLineDash([6, 5]);
      overlayCtx.moveTo(sol.pointsScreen[0].x, sol.pointsScreen[0].y);
      for (let i = 1; i < sol.pointsScreen.length; i++) {
        overlayCtx.lineTo(sol.pointsScreen[i].x, sol.pointsScreen[i].y);
      }
      overlayCtx.strokeStyle = isHovered ? 'rgba(245, 158, 11, 0.95)' : 'rgba(245, 158, 11, 0.6)';
      overlayCtx.lineWidth = isHovered ? 2.2 : 1.5;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);
    }

    // 2. The Suggestion Zone: Circular Assist Zone on the First Reflective Wall
    overlayCtx.beginPath();
    overlayCtx.arc(hitScreen.x, hitScreen.y, radius, 0, TWO_PI);

    if (isHovered) {
      overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.35)'; // gold glowing fill
      overlayCtx.fill();
      overlayCtx.strokeStyle = 'rgba(245, 158, 11, 1.0)';
      overlayCtx.lineWidth = 2.6;
      overlayCtx.stroke();
    } else {
      overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.18)'; // translucent amber fill
      overlayCtx.fill();
      overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
      overlayCtx.lineWidth = 1.8;
      overlayCtx.stroke();
    }

    // 3. Center Pip Crosshair at impact point
    overlayCtx.beginPath();
    overlayCtx.arc(hitScreen.x, hitScreen.y, 3.5, 0, TWO_PI);
    overlayCtx.fillStyle = '#f59e0b';
    overlayCtx.fill();

    // 4. Subtle Ricochet Badge (No Emojis)
    const badgeText = `RICOCHET ${sol.bounceCount}X`;
    overlayCtx.font = '700 10px Inter, sans-serif';
    overlayCtx.textAlign = 'center';
    const badgeY = hitScreen.y - radius - 8;
    const textWidth = overlayCtx.measureText(badgeText).width;

    overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    overlayCtx.beginPath();
    overlayCtx.roundRect(hitScreen.x - textWidth / 2 - 6, badgeY - 10, textWidth + 12, 16, 4);
    overlayCtx.fill();
    overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
    overlayCtx.lineWidth = 1;
    overlayCtx.stroke();

    overlayCtx.fillStyle = '#f59e0b';
    overlayCtx.fillText(badgeText, hitScreen.x, badgeY + 2);

    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/grenadeVisuals.js
  // ==========================================================
  /**
   * Grenade & C4 Visuals: Tactical Highlight, Blast Radius (Danger Zone),
   * Real-Time Detonation Countdown Timer & Off-Screen Threat Chevrons.
   */
  function renderGrenadeVisuals(cx, cy) {
    if (!overlayCtx || projectileRegistry.size === 0) return;

    const now = performance.now();
    const localPlayer = state.localPlayer;
    const localWorldPos = getPlayerWorldPosition(localPlayer) || { x: 0, y: 0 };
    const activeEnemy = state.enemies[0];
    const pixelsPerUnit = state.pixelsPerWorldUnit || (activeEnemy ? (activeEnemy.bodyRadiusScreen / 2.25) : 20);

    const screenW = window.innerWidth;
    const screenH = window.innerHeight;
    const margin = 42;
    const halfW = cx - margin;
    const halfH = cy - margin;

    for (const [id, rec] of projectileRegistry.entries()) {
      const p = rec.projectile;
      if (!p || p.destroyed || p.dead) {
        projectileRegistry.delete(id);
        continue;
      }

      // Purge expired non-C4 throwables after fuseTime + 1.2s if destroy() wasn't triggered
      if (!rec.isC4) {
        if (now - rec.spawnTime > rec.fuseTime + 1200) {
          projectileRegistry.delete(id);
          continue;
        }
      } else if (rec.c4Activated) {
        if (now - rec.c4ActivatedTime > rec.fuseTime + 1200) {
          projectileRegistry.delete(id);
          continue;
        }
      }

      // Sync C4 activation state
      if (rec.isC4 && p.activated && !rec.c4Activated) {
        rec.c4Activated = true;
        rec.c4ActivatedTime = now;
        rec.fuseTime = rec.baseFuseTime || 750;
      }

      // Calculate screen coordinate
      let screenX, screenY;
      if (p.container && typeof p.container.toGlobal === 'function') {
        try {
          const pt = p.container.toGlobal({ x: 0, y: 0 });
          if (pt && !isNaN(pt.x) && !isNaN(pt.y)) {
            screenX = pt.x;
            screenY = pt.y;
          }
        } catch (_) {}
      }

      const worldPos = p.position || { x: localWorldPos.x, y: localWorldPos.y };
      if (screenX === undefined) {
        screenX = cx + (worldPos.x - localWorldPos.x) * pixelsPerUnit;
        screenY = cy + (worldPos.y - localWorldPos.y) * pixelsPerUnit;
      }

      const distWorld = Math.hypot(worldPos.x - localWorldPos.x, worldPos.y - localWorldPos.y);
      const distMeters = Math.max(1, Math.round(distWorld));

      // Calculate time remaining
      let remainingMs = 0;
      let timeFraction = 1.0;
      let badgeText = '';
      let isImminent = false;
      let themeColor = '#ef4444';

      if (rec.isC4) {
        if (!rec.c4Activated) {
          badgeText = 'C4 ARMED';
          themeColor = '#f97316';
          timeFraction = 1.0;
        } else {
          remainingMs = Math.max(0, rec.fuseTime - (now - rec.c4ActivatedTime));
          timeFraction = Math.max(0, Math.min(1, remainingMs / rec.fuseTime));
          badgeText = `C4 ${(remainingMs / 1000).toFixed(1)}s`;
          themeColor = '#ef4444';
          isImminent = true;
        }
      } else {
        remainingMs = Math.max(0, rec.fuseTime - (now - rec.spawnTime));
        timeFraction = Math.max(0, Math.min(1, remainingMs / rec.fuseTime));
        const secs = (remainingMs / 1000).toFixed(1);
        const idLow = (rec.idString || '').toLowerCase();

        let shortLabel = rec.shortLabel || 'FRAG';
        let isNonLethal = false;
        if (idLow.includes('smoke')) {
          shortLabel = 'SMOKE';
          themeColor = '#38bdf8';
          isNonLethal = true;
        } else if (idLow.includes('flare')) {
          shortLabel = 'FLARE';
          themeColor = '#3b82f6';
          isNonLethal = true;
        } else if (idLow === 'proj_seed_infected_m202') {
          shortLabel = 'M202 SEED';
        } else if (idLow === 'proj_seed_infected') {
          shortLabel = 'INFECTED SEED';
        } else if (idLow.startsWith('proj_seed')) {
          shortLabel = 'SEED';
        } else if (idLow.includes('sm56')) {
          shortLabel = 'S.E.E.D.';
        } else if (idLow.includes('confetti')) {
          shortLabel = 'CONFETTI';
          themeColor = '#a855f7';
        }

        if (rec.isOurThrowable) {
          badgeText = `[YOU] ${shortLabel} ${secs}s`;
        } else {
          badgeText = `${shortLabel} ${secs}s`;
        }

        if (!isNonLethal && rec.damage !== 0) {
          const warnMs = Math.min(2000, rec.fuseTime * 0.65);
          const dangerMs = Math.min(800, rec.fuseTime * 0.35);
          if (remainingMs > warnMs) {
            if (themeColor !== '#a855f7') themeColor = '#eab308';
          } else if (remainingMs > dangerMs) {
            themeColor = '#f97316';
          } else {
            themeColor = '#ef4444';
            isImminent = true;
          }
        }
      }

      const isOnScreen = screenX >= -30 && screenX <= screenW + 30 && screenY >= -30 && screenY <= screenH + 30;

      // ========================================================
      // OFF-SCREEN THREAT WARNING CHEVRON
      // ========================================================
      if (!isOnScreen && distWorld <= 35) {
        const dx = screenX - cx;
        const dy = screenY - cy;
        const angle = Math.atan2(dy, dx);

        const absCos = Math.abs(Math.cos(angle)) || 0.0001;
        const absSin = Math.abs(Math.sin(angle)) || 0.0001;
        const edgeDist = Math.min(halfW / absCos, halfH / absSin);

        const edgeX = cx + Math.cos(angle) * edgeDist;
        const edgeY = cy + Math.sin(angle) * edgeDist;

        overlayCtx.save();
        overlayCtx.translate(edgeX, edgeY);
        overlayCtx.rotate(angle);

        // Warning Chevron
        overlayCtx.beginPath();
        overlayCtx.moveTo(14, 0);
        overlayCtx.lineTo(-9, -8);
        overlayCtx.lineTo(-4, 0);
        overlayCtx.lineTo(-9, 8);
        overlayCtx.closePath();

        overlayCtx.fillStyle = themeColor;
        overlayCtx.fill();
        overlayCtx.strokeStyle = '#0f172a';
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();
        overlayCtx.restore();

        // Label below / beside chevron
        overlayCtx.save();
        overlayCtx.font = '700 10px Inter, -apple-system, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'middle';

        const tagText = `${badgeText} [${distMeters}m]`;
        const textWidth = overlayCtx.measureText(tagText).width;
        const pillW = textWidth + 12;
        const pillH = 18;
        const tagOffX = edgeX - Math.cos(angle) * 22;
        const tagOffY = edgeY - Math.sin(angle) * 22;

        overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        overlayCtx.beginPath();
        overlayCtx.roundRect(tagOffX - pillW / 2, tagOffY - pillH / 2, pillW, pillH, 4);
        overlayCtx.fill();
        overlayCtx.strokeStyle = themeColor;
        overlayCtx.lineWidth = 1;
        overlayCtx.stroke();

        overlayCtx.fillStyle = '#f8fafc';
        overlayCtx.fillText(tagText, tagOffX, tagOffY);
        overlayCtx.restore();
        continue;
      }

      if (!isOnScreen) continue;

      // ========================================================
      // 1. BLAST RADIUS DANGER ZONE
      // ========================================================
      if (config.showGrenadeBlastRadius && rec.blastRadiusMax > 0) {
        const blastRadiusPx = rec.blastRadiusMax * pixelsPerUnit;
        const isPlayerInside = distWorld <= rec.blastRadiusMax;
        const isPlayerInsideLethal = distWorld <= rec.blastRadiusMin;

        overlayCtx.save();

        // Outer Blast Radius (Max Damage Falloff Edge)
        overlayCtx.beginPath();
        overlayCtx.arc(screenX, screenY, blastRadiusPx, 0, TWO_PI);

        if (isPlayerInside) {
          const pulse = 0.12 + 0.08 * Math.sin(now / 90);
          overlayCtx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
          overlayCtx.fill();

          overlayCtx.setLineDash([6, 4]);
          overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.95)';
          overlayCtx.lineWidth = 2.0;
          overlayCtx.stroke();
        } else {
          overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.04)';
          overlayCtx.fill();

          overlayCtx.setLineDash([4, 4]);
          overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
          overlayCtx.lineWidth = 1.2;
          overlayCtx.stroke();
        }

        // Inner Lethal Zone (100% Damage Core)
        if (rec.blastRadiusMin > 0) {
          const lethalRadiusPx = rec.blastRadiusMin * pixelsPerUnit;
          overlayCtx.beginPath();
          overlayCtx.arc(screenX, screenY, lethalRadiusPx, 0, TWO_PI);
          overlayCtx.setLineDash([]);
          overlayCtx.strokeStyle = isPlayerInsideLethal ? 'rgba(220, 38, 38, 1.0)' : 'rgba(239, 68, 68, 0.35)';
          overlayCtx.lineWidth = isPlayerInsideLethal ? 2.5 : 1.0;
          overlayCtx.stroke();
        }

        overlayCtx.restore();
      }

      // ========================================================
      // 2. TACTICAL HIGHLIGHT AURA & BEACON RINGS
      // ========================================================
      if (config.highlightGrenades) {
        overlayCtx.save();

        // Concentric expanding radar ping
        const pingCycle = isImminent ? ((now % 400) / 400) : ((now % 1000) / 1000);
        const pingRadius = 10 + pingCycle * 26;
        const pingAlpha = Math.max(0, 1 - pingCycle);

        overlayCtx.beginPath();
        overlayCtx.arc(screenX, screenY, pingRadius, 0, TWO_PI);
        overlayCtx.strokeStyle = themeColor;
        overlayCtx.globalAlpha = pingAlpha * 0.8;
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();
        overlayCtx.globalAlpha = 1.0;

        // Inner solid glow ring
        overlayCtx.beginPath();
        overlayCtx.arc(screenX, screenY, 11, 0, TWO_PI);
        overlayCtx.strokeStyle = themeColor;
        overlayCtx.lineWidth = 2.2;
        overlayCtx.stroke();

        // Center tactical focal dot
        overlayCtx.beginPath();
        overlayCtx.arc(screenX, screenY, 4, 0, TWO_PI);
        overlayCtx.fillStyle = isImminent ? (Math.sin(now / 50) > 0 ? '#ffffff' : themeColor) : themeColor;
        overlayCtx.fill();

        // Mini crosshair ticks for high visibility
        const tickLen = 6;
        const tickDist = 13;
        overlayCtx.strokeStyle = themeColor;
        overlayCtx.lineWidth = 1.5;

        overlayCtx.beginPath();
        // Top
        overlayCtx.moveTo(screenX, screenY - tickDist);
        overlayCtx.lineTo(screenX, screenY - tickDist - tickLen);
        // Bottom
        overlayCtx.moveTo(screenX, screenY + tickDist);
        overlayCtx.lineTo(screenX, screenY + tickDist + tickLen);
        // Left
        overlayCtx.moveTo(screenX - tickDist, screenY);
        overlayCtx.lineTo(screenX - tickDist - tickLen, screenY);
        // Right
        overlayCtx.moveTo(screenX + tickDist, screenY);
        overlayCtx.lineTo(screenX + tickDist + tickLen, screenY);
        overlayCtx.stroke();

        overlayCtx.restore();
      }

      // ========================================================
      // 3. COUNTDOWN TIMER BADGE ON UI
      // ========================================================
      if (config.showGrenadeTimer) {
        overlayCtx.save();
        overlayCtx.font = '700 11px Inter, -apple-system, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'middle';

        const textWidth = overlayCtx.measureText(badgeText).width;
        const badgeW = textWidth + 14;
        const badgeH = 19;
        const badgeX = screenX - badgeW / 2;
        const badgeY = screenY - 28;

        // Dark translucent pill container
        overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        overlayCtx.beginPath();
        overlayCtx.roundRect(badgeX, badgeY, badgeW, badgeH, 4);
        overlayCtx.fill();

        // Border outline
        overlayCtx.strokeStyle = themeColor;
        overlayCtx.lineWidth = isImminent ? 1.8 : 1.0;
        overlayCtx.stroke();

        // Remaining fuse progress bar inside bottom of pill
        if (!rec.isC4 || rec.c4Activated) {
          const barW = Math.max(0, (badgeW - 4) * timeFraction);
          overlayCtx.fillStyle = themeColor;
          overlayCtx.beginPath();
          overlayCtx.roundRect(badgeX + 2, badgeY + badgeH - 3, barW, 2, 1);
          overlayCtx.fill();
        }

        // Badge text label
        overlayCtx.fillStyle = isImminent && Math.sin(now / 60) > 0 ? '#fca5a5' : '#f8fafc';
        overlayCtx.fillText(badgeText, screenX, badgeY + badgeH / 2 - 1);

        overlayCtx.restore();
      }
    }
  }

  // ==========================================================
  // MODULE: src/render/autoFireVisuals.js
  // ==========================================================
  /**
   * Auto Fire Tactical Visual Corridor & Ballistic Tracking Renderer
   * 
   * Features:
   * 1. Yellow Tracking Sector:
   *    - Origin at player center (cx, cy), rotating with player aim angle.
   *    - Amber boundaries with tactical subtle fill.
   * 2. Ballistic Intercept "Shadow" Markers:
   *    - Renders predicted future coordinates ("cái bóng") of enemies inside tracking sector.
   *    - Transitions from amber dashed circle (tracking) to vibrant red solid circle (intercept match).
   *    - Dashed vector connecting true enemy position to predicted shadow.
   * 3. Red Firing Corridor:
   *    - Two boundary lines extending to the hit/intercept zone with real-time discharge state.
   */
  function renderAutoFireVisuals(cx, cy) {
    if (!overlayCtx) return;
    if (!config.enabled || !config.autoFire || !config.autoFireShowWedge) return;

    const player = state.localPlayer;
    if (!player || player.dead || player.destroyed) return;
    if (isMeleeWeapon(player) || isThrowableItem(player.activeItem)) return;

    overlayCtx.save();

    // ==========================================
    // 1. VÙNG THEO DÕI MÀU VÀNG (Yellow Tracking Sector)
    // Gốc ở tâm người chơi (cx, cy), quay theo hướng nhìn người chơi
    // ==========================================
    const sector = state.autoFireTrackingSector;
    if (sector && sector.leftRayEnd && sector.rightRayEnd) {
      const leftAngle = sector.aimAngle - sector.halfFov;
      const rightAngle = sector.aimAngle + sector.halfFov;

      // Interior subtle amber wash
      overlayCtx.beginPath();
      overlayCtx.moveTo(cx, cy);
      overlayCtx.arc(cx, cy, sector.range, leftAngle, rightAngle);
      overlayCtx.closePath();
      overlayCtx.fillStyle = sector.hasTargetInTracking
        ? 'rgba(245, 158, 11, 0.06)'
        : 'rgba(245, 158, 11, 0.025)';
      overlayCtx.fill();

      // Boundary rays (Yellow/Amber dashed)
      overlayCtx.setLineDash([6, 4]);
      overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      overlayCtx.lineWidth = 1.4;

      // Left ray
      overlayCtx.beginPath();
      overlayCtx.moveTo(cx, cy);
      overlayCtx.lineTo(sector.leftRayEnd.x, sector.leftRayEnd.y);
      overlayCtx.stroke();

      // Right ray
      overlayCtx.beginPath();
      overlayCtx.moveTo(cx, cy);
      overlayCtx.lineTo(sector.rightRayEnd.x, sector.rightRayEnd.y);
      overlayCtx.stroke();

      // Outer perimeter arc
      overlayCtx.beginPath();
      overlayCtx.arc(cx, cy, sector.range, leftAngle, rightAngle);
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      // Small boundary markers
      overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.9)';
      overlayCtx.beginPath();
      overlayCtx.arc(sector.leftRayEnd.x, sector.leftRayEnd.y, 2.5, 0, Math.PI * 2);
      overlayCtx.arc(sector.rightRayEnd.x, sector.rightRayEnd.y, 2.5, 0, Math.PI * 2);
      overlayCtx.fill();
    }

    // ==========================================
    // 2. DỰ ĐOÁN "CÁI BÓNG" (Ballistic Intercept Shadows)
    // Khi đối thủ vào vùng theo dõi -> Hiển thị vòng tròn cái bóng đón đầu
    // ==========================================
    const shadows = state.autoFireShadows || [];
    for (const shadow of shadows) {
      const enemy = shadow.enemy;
      if (!enemy || (!shadow.isInsideTracking && !shadow.isMatched)) continue;

      const sx = shadow.shadowScreenX;
      const sy = shadow.shadowScreenY;
      const radius = Math.max(12, shadow.shadowRadiusScreen || 24);
      const isMatched = shadow.isMatched;

      // Đường nối nét đứt từ đối thủ thật đến cái bóng tương lai
      if (typeof enemy.screenX === 'number' && typeof enemy.screenY === 'number') {
        overlayCtx.beginPath();
        overlayCtx.setLineDash([4, 4]);
        overlayCtx.moveTo(enemy.screenX, enemy.screenY);
        overlayCtx.lineTo(sx, sy);
        overlayCtx.strokeStyle = isMatched ? 'rgba(239, 68, 68, 0.8)' : 'rgba(245, 158, 11, 0.5)';
        overlayCtx.lineWidth = isMatched ? 1.6 : 1.2;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);
      }

      // Vòng tròn "Cái bóng"
      overlayCtx.beginPath();
      overlayCtx.arc(sx, sy, radius, 0, Math.PI * 2);
      if (isMatched) {
        // Đón đầu khớp: Đỏ rực, nét liền dày
        overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        overlayCtx.fill();
        overlayCtx.strokeStyle = '#ef4444';
        overlayCtx.lineWidth = 2.4;
        overlayCtx.stroke();

        // Chấm tâm đỏ
        overlayCtx.fillStyle = '#ef4444';
        overlayCtx.beginPath();
        overlayCtx.arc(sx, sy, 3.5, 0, Math.PI * 2);
        overlayCtx.fill();

        // Nhãn INTERCEPT
        overlayCtx.font = '700 9px Inter, sans-serif';
        overlayCtx.fillStyle = '#ef4444';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('INTERCEPT', sx, sy - radius - 5);
      } else {
        // Đang theo dõi: Vàng hổ phách, nét đứt
        overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.08)';
        overlayCtx.fill();
        overlayCtx.setLineDash([4, 3]);
        overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        overlayCtx.lineWidth = 1.6;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        // Chấm tâm vàng
        overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.9)';
        overlayCtx.beginPath();
        overlayCtx.arc(sx, sy, 2.5, 0, Math.PI * 2);
        overlayCtx.fill();

        // Nhãn SHADOW
        overlayCtx.font = '600 8px Inter, sans-serif';
        overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.85)';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('SHADOW', sx, sy - radius - 4);
      }
    }

    // ==========================================
    // 3. VÙNG BẮN ĐỎ (Red Firing Corridor)
    // Hiển thị hành lang bắn từ tâm tới mục tiêu
    // ==========================================
    const hitZone = state.autoFireHitZone;
    if (hitZone && hitZone.ray1End && hitZone.ray2End) {
      const isFiring = state.autoFireActive;
      const origin = hitZone.origin || { x: cx, y: cy };

      // Hành lang bắn
      overlayCtx.beginPath();
      overlayCtx.moveTo(origin.x, origin.y);
      overlayCtx.lineTo(hitZone.ray1End.x, hitZone.ray1End.y);
      overlayCtx.lineTo(hitZone.ray2End.x, hitZone.ray2End.y);
      overlayCtx.closePath();
      overlayCtx.fillStyle = isFiring ? 'rgba(239, 68, 68, 0.18)' : 'rgba(239, 68, 68, 0.05)';
      overlayCtx.fill();

      // 2 tia biên đỏ
      overlayCtx.strokeStyle = isFiring ? '#f87171' : '#ef4444';
      overlayCtx.lineWidth = isFiring ? 3.0 : 2.2;
      overlayCtx.lineCap = 'round';

      overlayCtx.beginPath();
      overlayCtx.moveTo(origin.x, origin.y);
      overlayCtx.lineTo(hitZone.ray1End.x, hitZone.ray1End.y);
      overlayCtx.stroke();

      overlayCtx.beginPath();
      overlayCtx.moveTo(origin.x, origin.y);
      overlayCtx.lineTo(hitZone.ray2End.x, hitZone.ray2End.y);
      overlayCtx.stroke();

      // Đầu tia trắng
      overlayCtx.fillStyle = '#ffffff';
      overlayCtx.beginPath();
      overlayCtx.arc(hitZone.ray1End.x, hitZone.ray1End.y, 2.5, 0, Math.PI * 2);
      overlayCtx.arc(hitZone.ray2End.x, hitZone.ray2End.y, 2.5, 0, Math.PI * 2);
      overlayCtx.fill();

      // Badge FIRING khi đang nổ súng
      if (isFiring) {
        overlayCtx.font = '700 9px Inter, sans-serif';
        overlayCtx.fillStyle = '#ef4444';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('FIRING', cx, cy + 32);
      }
    }

    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/fullAssistVisuals.js
  // ==========================================================
  /**
   * Full Assist visuals: bullet line from the muzzle to the predicted position of every scanned enemy.
   * Green = clear & in range (fireable), red = blocked by obstacle (drawn up to the obstacle),
   * grey = out of weapon range. The current target is drawn thicker.
   */
  function renderFullAssistVisuals() {
    if (!config.enabled || (!config.fullAssist && !config.allAutomatic) || !overlayCtx) return;
    const lines = state.fullAssistLines;
    if (!Array.isArray(lines) || lines.length === 0) return;

    overlayCtx.save();
    for (const l of lines) {
      const a = worldToScreen(l.start);
      const b = worldToScreen(l.end);
      if (!a || !b) continue;
      const isTarget = (state.fullAssistLine && state.fullAssistLine.player === l.player) ||
        (config.allAutomatic && state.allAutoAimTarget && state.allAutoAimTarget.player === l.player);

      if (l.isRicochet && Array.isArray(l.pointsWorld)) {
        // Ricochet path: muzzle -> wall(s) -> enemy (amber), with a pip on every bounce
        overlayCtx.beginPath();
        l.pointsWorld.forEach((pt, i) => {
          const sp = worldToScreen(pt);
          if (!sp) return;
          if (i === 0) overlayCtx.moveTo(sp.x, sp.y); else overlayCtx.lineTo(sp.x, sp.y);
        });
        overlayCtx.setLineDash([6, 4]);
        overlayCtx.strokeStyle = isTarget ? 'rgba(245, 158, 11, 1)' : 'rgba(245, 158, 11, 0.7)';
        overlayCtx.lineWidth = isTarget ? 3 : 1.8;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);
        for (let i = 1; i < l.pointsWorld.length - 1; i++) {
          const sp = worldToScreen(l.pointsWorld[i]);
          if (!sp) continue;
          overlayCtx.beginPath();
          overlayCtx.arc(sp.x, sp.y, 4, 0, TWO_PI);
          overlayCtx.fillStyle = '#f59e0b';
          overlayCtx.fill();
        }
        overlayCtx.beginPath();
        overlayCtx.arc(b.x, b.y, 5, 0, TWO_PI);
        overlayCtx.strokeStyle = 'rgba(245, 158, 11, 1)';
        overlayCtx.lineWidth = 1.6;
        overlayCtx.stroke();
        continue;
      }

      let color;
      if (l.clear) color = isTarget ? 'rgba(34, 197, 94, 1)' : 'rgba(34, 197, 94, 0.7)';
      else if (l.blocked) color = 'rgba(239, 68, 68, 0.85)';
      else color = 'rgba(148, 163, 184, 0.6)';

      overlayCtx.beginPath();
      overlayCtx.setLineDash(l.clear ? [] : [6, 4]);
      overlayCtx.moveTo(a.x, a.y);
      overlayCtx.lineTo(b.x, b.y);
      overlayCtx.strokeStyle = color;
      overlayCtx.lineWidth = isTarget ? 3 : 1.8;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      // Marker: predicted point (clear) or obstacle stop (blocked)
      overlayCtx.beginPath();
      overlayCtx.arc(b.x, b.y, l.blocked ? 4 : 5, 0, TWO_PI);
      if (l.blocked) {
        overlayCtx.fillStyle = color;
        overlayCtx.fill();
      } else {
        overlayCtx.strokeStyle = color;
        overlayCtx.lineWidth = 1.6;
        overlayCtx.stroke();
      }
    }
    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/allAutoVisuals.js
  // ==========================================================
  /**
   * All Automatic Visual Overlay: Obstacle/Wall/Stair Hitbox Highlighter,
   * Multi-Point A* Path, Breach Ring, Cover Marker & Tactical Goal
   */
  function getAllAutoStateColor(label) {
    if (!label) return '#38bdf8';
    if (label === 'ENGAGE' || label === 'KILL' || label === 'RICOCHET' || label === 'APPROACH' || label === 'MELEE' || label === 'BREACH') return '#ef4444';
    if (label === 'RETREAT' || label === 'HEALING') return '#22c55e';
    if (label === 'DODGE' || label === 'GAS' || label === 'EXPLORE' || label === 'STAIRS') return '#f59e0b';
    return '#38bdf8';
  }

  function aaVisDrawHitbox(hb, fallbackPos, scale, fillStyle, strokeStyle, dashed = false) {
    // Never invent phantom circles for objects without a real hitbox!
    if (!hb) return;

    if (Array.isArray(hb.hitboxes)) {
      for (const sub of hb.hitboxes) {
        aaVisDrawHitbox(sub, fallbackPos, scale, fillStyle, strokeStyle, dashed);
      }
      return;
    }

    if (hb.type === 0 || (typeof hb.radius === 'number' && !hb.min)) {
      const c = hb.position || fallbackPos;
      const r = typeof hb.radius === 'number' ? hb.radius : (scale || 1) * 1.8;
      if (!c) return;
      const sp = worldToScreen(c);
      const spEdge = worldToScreen({ x: c.x + r, y: c.y });
      if (!sp || !spEdge) return;
      const rPx = Math.max(3, Math.hypot(spEdge.x - sp.x, spEdge.y - sp.y));
      overlayCtx.beginPath();
      if (dashed) overlayCtx.setLineDash([4, 3]);
      overlayCtx.arc(sp.x, sp.y, rPx, 0, TWO_PI);
      if (fillStyle) { overlayCtx.fillStyle = fillStyle; overlayCtx.fill(); }
      if (strokeStyle) { overlayCtx.strokeStyle = strokeStyle; overlayCtx.lineWidth = 1.4; overlayCtx.stroke(); }
      if (dashed) overlayCtx.setLineDash([]);
      return;
    }

    if (hb.min && hb.max) {
      const p1 = worldToScreen({ x: hb.min.x, y: hb.min.y });
      const p2 = worldToScreen({ x: hb.max.x, y: hb.max.y });
      if (!p1 || !p2) return;
      const rx = Math.min(p1.x, p2.x);
      const ry = Math.min(p1.y, p2.y);
      const rw = Math.abs(p2.x - p1.x);
      const rh = Math.abs(p2.y - p1.y);
      if (rw < 1 || rh < 1) return;
      overlayCtx.beginPath();
      if (dashed) overlayCtx.setLineDash([5, 3]);
      overlayCtx.rect(rx, ry, rw, rh);
      if (fillStyle) { overlayCtx.fillStyle = fillStyle; overlayCtx.fill(); }
      if (strokeStyle) { overlayCtx.strokeStyle = strokeStyle; overlayCtx.lineWidth = 1.4; overlayCtx.stroke(); }
      if (dashed) overlayCtx.setLineDash([]);
      return;
    }

    if (Array.isArray(hb.points) && hb.points.length >= 2) {
      const spts = [];
      for (const pt of hb.points) {
        const sp = worldToScreen(pt);
        if (sp) spts.push(sp);
      }
      if (spts.length < 2) return;
      overlayCtx.beginPath();
      if (dashed) overlayCtx.setLineDash([4, 3]);
      overlayCtx.moveTo(spts[0].x, spts[0].y);
      for (let i = 1; i < spts.length; i++) overlayCtx.lineTo(spts[i].x, spts[i].y);
      overlayCtx.closePath();
      if (fillStyle) { overlayCtx.fillStyle = fillStyle; overlayCtx.fill(); }
      if (strokeStyle) { overlayCtx.strokeStyle = strokeStyle; overlayCtx.lineWidth = 1.4; overlayCtx.stroke(); }
      if (dashed) overlayCtx.setLineDash([]);
      return;
    }

    if (typeof hb.toRectangle === 'function') {
      try {
        const rect = hb.toRectangle();
        if (rect && rect.min && rect.max) {
          aaVisDrawHitbox(rect, fallbackPos, scale, fillStyle, strokeStyle, dashed);
        }
      } catch (_) {}
    }
  }

  function aaVisGetEdgeMid(min, max, edgeIdx) {
    const cx = (min.x + max.x) * 0.5;
    const cy = (min.y + max.y) * 0.5;
    switch (edgeIdx) {
      case 0: return { x: cx, y: min.y };
      case 1: return { x: max.x, y: cy };
      case 2: return { x: cx, y: max.y };
      case 3: return { x: min.x, y: cy };
      default: return { x: cx, y: cy };
    }
  }

  function aaVisRenderDetectedObstacles(localPos, playerLayer) {
    const pxPerUnit = Math.max(6, state.pixelsPerWorldUnit || 20);
    const viewHalfW = ((typeof window !== 'undefined' ? window.innerWidth : 1280) * 0.5) / pxPerUnit + 20;
    const viewHalfH = ((typeof window !== 'undefined' ? window.innerHeight : 720) * 0.5) / pxPerUnit + 20;

    const pool = window.__SUROI_OBJECT_POOL__ || (window.__SUROI_GAME__ && window.__SUROI_GAME__.objects) || (window.Game && window.Game.objects);
    const buildings = wmCollectAllBuildings(pool);
    const obstacles = getObstaclesList();
    const curMelee = state.lastSense?.melee || null;

    // 1. Building wall hitboxes (solid red) — viewport culled with +85u building margin
    const bHalfW = viewHalfW + 85;
    const bHalfH = viewHalfH + 85;
    for (const b of buildings) {
      if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
      if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
      if (b.position && (Math.abs(b.position.x - localPos.x) > bHalfW || Math.abs(b.position.y - localPos.y) > bHalfH)) continue;
      aaVisDrawHitbox(b.hitbox, b.position, 1, 'rgba(239, 68, 68, 0.14)', 'rgba(239, 68, 68, 0.72)', false);
    }

    // 2. Obstacles: Strictly synced with A* — YELLOW = breakable right now, RED = solid, AMBER = activatable Lv4 table!
    for (const obs of obstacles) {
      if (!obs || obs.destroyed) continue;
      // Buildings are already drawn in loop 1 (prevents phantom center markers)
      if (obs.isBuilding || obs.type === 4) continue;
      const def = obs.definition;
      const isStair = !!def?.isStair;
      const isWindow = !!def?.isWindow;
      if (obs.dead && !isWindow) continue;

      const idLow = String(def?.idString || obs.idString || '').toLowerCase();
      const isActivatableLoot = !!(
        def?.isActivatable &&
        !obs.activated &&
        !obs.isDoor &&
        !isStair &&
        !/(bunker|button|lever|generator|recorder|speaker|terminal|control_panel)/i.test(idLow)
      );
      if (def?.noCollisions && !isStair && !isActivatableLoot) continue;

      const pos = wmGetObjectPos(obs);
      if (!pos || Math.abs(pos.x - localPos.x) > viewHalfW || Math.abs(pos.y - localPos.y) > viewHalfH) continue;

      const hb = getObstacleHitbox(obs);
      const scale = typeof obs.scale === 'number' ? obs.scale : (typeof def?.scale === 'number' ? def.scale : 1);

      if (isActivatableLoot) {
        if (isObstacleOnSameLayer(obs, playerLayer)) {
          aaVisDrawHitbox(hb, pos, scale, 'rgba(245, 158, 11, 0.20)', '#f59e0b', true);
        }
        continue;
      }

      if (isStair) {
        const stairLayer = typeof obs.layer === 'number' ? obs.layer : 0;
        if (Math.abs(stairLayer - playerLayer) > 2) continue;
        aaVisDrawHitbox(hb, pos, scale, 'rgba(56, 189, 248, 0.16)', 'rgba(56, 189, 248, 0.92)', true);
        if (hb && hb.min && hb.max && def.activeEdges) {
          const ori = obs.orientation || 0;
          const highEdge = (((def.activeEdges.high ?? 0) - ori) % 4 + 4) % 4;
          const lowEdge = (((def.activeEdges.low ?? 2) - ori) % 4 + 4) % 4;
          const pHigh = worldToScreen(aaVisGetEdgeMid(hb.min, hb.max, highEdge));
          const pLow = worldToScreen(aaVisGetEdgeMid(hb.min, hb.max, lowEdge));
          if (pHigh && pLow) {
            overlayCtx.beginPath();
            overlayCtx.moveTo(pHigh.x, pHigh.y);
            overlayCtx.lineTo(pLow.x, pLow.y);
            overlayCtx.strokeStyle = '#38bdf8';
            overlayCtx.lineWidth = 2;
            overlayCtx.stroke();
            overlayCtx.font = '700 9px Inter, system-ui, sans-serif';
            overlayCtx.fillStyle = '#38bdf8';
            overlayCtx.textAlign = 'center';
            overlayCtx.fillText('STAIR', (pHigh.x + pLow.x) * 0.5, (pHigh.y + pLow.y) * 0.5 - 4);
          }
        }
        continue;
      }

      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;

      if (obs.isDoor) {
        if (!obs.door?.locked) {
          const isOpen = obs.door?.offset !== 0;
          aaVisDrawHitbox(
            hb,
            pos,
            scale,
            isOpen ? 'rgba(34, 197, 94, 0.16)' : 'rgba(34, 197, 94, 0.24)',
            'rgba(34, 197, 94, 0.88)',
            isOpen
          );
          continue;
        }
      }

      if (isWindow || !canMeleeBreakObstacle(obs, curMelee)) {
        aaVisDrawHitbox(hb, pos, scale, 'rgba(239, 68, 68, 0.18)', 'rgba(239, 68, 68, 0.78)', false);
      } else {
        aaVisDrawHitbox(hb, pos, scale, 'rgba(250, 204, 21, 0.14)', 'rgba(250, 204, 21, 0.68)', false);
      }
    }
  }
  function renderAllAutoVisuals() {
    if (!config.enabled || !config.allAutomatic || !overlayCtx) return;
    if (!config.allAutoShowVisuals && !config.allAutoShowObstacles) return;

    const player = state.localPlayer;
    if (!player || player.dead || player.destroyed) return;

    const localPos = getPlayerWorldPosition(player);
    const startScreen = localPos ? worldToScreen(localPos) : null;
    if (!startScreen) return;

    const playerLayer = typeof player.layer === 'number' ? player.layer : 0;
    const color = getAllAutoStateColor(state.allAutoModeLabel);

    overlayCtx.save();

    // 0. Highlight detected walls, obstacles, doors & stairs
    if (config.allAutoShowObstacles) {
      aaVisRenderDetectedObstacles(localPos, playerLayer);
    }

    if (!config.allAutoShowVisuals) {
      overlayCtx.restore();
      return;
    }

    // 1. Tactical Cover Marker (if retreating behind cover)
    if (state.allAutoCoverPos) {
      const covScreen = worldToScreen(state.allAutoCoverPos);
      if (covScreen) {
        overlayCtx.beginPath();
        overlayCtx.arc(covScreen.x, covScreen.y, 10, 0, TWO_PI);
        overlayCtx.strokeStyle = '#22c55e';
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();
        overlayCtx.font = '700 10px Inter, system-ui, sans-serif';
        overlayCtx.fillStyle = '#22c55e';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('COVER', covScreen.x, covScreen.y - 14);
      }
    }

    // 2. Highlight target / breaching obstacle
    if (state.allAutoTargetObs && !state.allAutoTargetObs.dead && !state.allAutoTargetObs.destroyed) {
      const obsPos = state.allAutoTargetObs.position;
      const obsScreen = obsPos ? worldToScreen(obsPos) : null;
      if (obsScreen) {
        overlayCtx.beginPath();
        overlayCtx.arc(obsScreen.x, obsScreen.y, 14, 0, TWO_PI);
        overlayCtx.strokeStyle = '#f59e0b';
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();
      }
    }

    // 3. Multi-point A* planned path (falls back to direct line if < 2 points)
    const pathPts = Array.isArray(state.allAutoPathPoints) ? state.allAutoPathPoints : [];
    let drewPath = false;
    if (pathPts.length >= 2) {
      const screenPts = [];
      for (const pt of pathPts) {
        const sp = worldToScreen(pt);
        if (sp) screenPts.push(sp);
      }
      if (screenPts.length >= 2) {
        drewPath = true;
        overlayCtx.beginPath();
        overlayCtx.setLineDash([6, 4]);
        overlayCtx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) {
          overlayCtx.lineTo(screenPts[i].x, screenPts[i].y);
        }
        overlayCtx.strokeStyle = color;
        overlayCtx.lineWidth = 2.0;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        for (let i = 1; i < screenPts.length - 1; i++) {
          overlayCtx.beginPath();
          overlayCtx.arc(screenPts[i].x, screenPts[i].y, 3, 0, TWO_PI);
          overlayCtx.fillStyle = color;
          overlayCtx.fill();
        }
      }
    }

    // 3b. Short-Horizon Multi-Goal Tour Preview (Stop_1 -> Stop_2 -> Anchor ★)
    const tourStops = Array.isArray(state.allAutoTourStops) ? state.allAutoTourStops : [];
    if (tourStops.length >= 2) {
      const tScreens = [];
      for (const ts of tourStops) {
        const sp = ts?.pos ? worldToScreen(ts.pos) : null;
        if (sp) tScreens.push({ sp, ts });
      }
      if (tScreens.length >= 2) {
        overlayCtx.beginPath();
        overlayCtx.setLineDash([4, 6]);
        overlayCtx.moveTo(tScreens[0].sp.x, tScreens[0].sp.y);
        for (let i = 1; i < tScreens.length; i++) {
          overlayCtx.lineTo(tScreens[i].sp.x, tScreens[i].sp.y);
        }
        const lastAnchorCat = tourStops[tourStops.length - 1]?.cat;
        overlayCtx.strokeStyle = lastAnchorCat === 'CAT_11' ? 'rgba(239, 68, 68, 0.55)' : 'rgba(56, 189, 248, 0.55)';
        overlayCtx.lineWidth = 1.6;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        for (let i = 0; i < tScreens.length; i++) {
          const { sp, ts } = tScreens[i];
          const badgeCol = ts.cat === 'CAT_11' ? '#ef4444' : (ts.isAnchor ? '#f59e0b' : '#38bdf8');
          overlayCtx.beginPath();
          overlayCtx.arc(sp.x, sp.y, 7, 0, TWO_PI);
          overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.90)';
          overlayCtx.fill();
          overlayCtx.strokeStyle = badgeCol;
          overlayCtx.lineWidth = 1.5;
          overlayCtx.stroke();

          overlayCtx.font = '700 9px Inter, system-ui, sans-serif';
          overlayCtx.fillStyle = badgeCol;
          overlayCtx.textAlign = 'center';
          overlayCtx.textBaseline = 'middle';
          overlayCtx.fillText(ts.isAnchor ? '★' : String(ts.index), sp.x, sp.y + 0.5);

          if (i > 0 && ts.label) {
            overlayCtx.textBaseline = 'bottom';
            overlayCtx.fillStyle = badgeCol;
            overlayCtx.fillText(`${ts.label} [${ts.priority}]`, sp.x, sp.y - 9);
          }
        }
      }
    }

    // 4. Goal Ring & Label
    if (state.allAutoGoalPos) {
      const goalScreen = worldToScreen(state.allAutoGoalPos);
      if (goalScreen) {
        if (!drewPath) {
          const directBlocked = !!checkBulletObstacleIntersection(localPos, state.allAutoGoalPos, playerLayer);
          if (!directBlocked) {
            overlayCtx.beginPath();
            overlayCtx.setLineDash([6, 5]);
            overlayCtx.moveTo(startScreen.x, startScreen.y);
            overlayCtx.lineTo(goalScreen.x, goalScreen.y);
            overlayCtx.strokeStyle = color;
            overlayCtx.lineWidth = 2.0;
            overlayCtx.stroke();
            overlayCtx.setLineDash([]);
          }
        }

        overlayCtx.beginPath();
        overlayCtx.arc(goalScreen.x, goalScreen.y, 8, 0, TWO_PI);
        overlayCtx.strokeStyle = color;
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();

        overlayCtx.beginPath();
        overlayCtx.arc(goalScreen.x, goalScreen.y, 3, 0, TWO_PI);
        overlayCtx.fillStyle = color;
        overlayCtx.fill();

        if (state.allAutoGoalLabel) {
          overlayCtx.font = '700 10px Inter, system-ui, sans-serif';
          overlayCtx.textAlign = 'center';
          overlayCtx.textBaseline = 'bottom';
          const tw = overlayCtx.measureText(state.allAutoGoalLabel).width;
          overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.82)';
          overlayCtx.fillRect(goalScreen.x - tw / 2 - 5, goalScreen.y - 26, tw + 10, 14);
          overlayCtx.fillStyle = color;
          overlayCtx.fillText(state.allAutoGoalLabel, goalScreen.x, goalScreen.y - 13);
        }
      }
    }

    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/enemySightVisuals.js
  // ==========================================================
  /**
   * Enemy Gun Sight Overlay (Direct Ray, Obstacle Block Markers, Child Ricochet Rays)
   * and Auto Evade Future Intercept / Evasion Vector Indicator.
   */
  function esVisDrawBlockMarker(sp, isReflective, isThreat) {
    if (!sp) return;
    if (isReflective) {
      // Cyan bounce diamond
      overlayCtx.beginPath();
      overlayCtx.moveTo(sp.x, sp.y - 5);
      overlayCtx.lineTo(sp.x + 5, sp.y);
      overlayCtx.lineTo(sp.x, sp.y + 5);
      overlayCtx.lineTo(sp.x - 5, sp.y);
      overlayCtx.closePath();
      overlayCtx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      overlayCtx.fill();
      overlayCtx.strokeStyle = '#ffffff';
      overlayCtx.lineWidth = 1;
      overlayCtx.stroke();
    } else {
      // Non-reflective obstacle stop X + dot
      const col = isThreat ? 'rgba(239, 68, 68, 0.95)' : 'rgba(251, 146, 60, 0.9)';
      overlayCtx.beginPath();
      overlayCtx.arc(sp.x, sp.y, 3.5, 0, TWO_PI);
      overlayCtx.fillStyle = col;
      overlayCtx.fill();

      overlayCtx.beginPath();
      overlayCtx.moveTo(sp.x - 4, sp.y - 4);
      overlayCtx.lineTo(sp.x + 4, sp.y + 4);
      overlayCtx.moveTo(sp.x + 4, sp.y - 4);
      overlayCtx.lineTo(sp.x - 4, sp.y + 4);
      overlayCtx.strokeStyle = '#ffffff';
      overlayCtx.lineWidth = 1.3;
      overlayCtx.stroke();
    }
  }
  function renderEnemyGunSights() {
    if (!config.enabled || !overlayCtx) return;

    const evadeVisAllowed = (!config.allAutomatic && !!config.enemyGunSight && !!config.autoEvade) || (!!config.allAutomatic && !!config.allAutoAutoEvade);
    const drawSights = !!config.enemyGunSight;
    const drawEvade = evadeVisAllowed && state.autoEvadeActive && state.autoEvadeVector && state.localPlayer;
    if (!drawSights && !drawEvade) return;

    const sights = drawSights ? state.enemyGunSights : null;

    overlayCtx.save();

    if (Array.isArray(sights) && sights.length > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(performance.now() * 0.014);

      for (const sight of sights) {
        const a = worldToScreen(sight.startWorld);
        const b = worldToScreen(sight.endWorld);
        if (!a || !b) continue;

        const isThreat = !!sight.threatensPlayer;
        overlayCtx.beginPath();
        overlayCtx.setLineDash([7, 4]);
        overlayCtx.moveTo(a.x, a.y);
        overlayCtx.lineTo(b.x, b.y);
        overlayCtx.strokeStyle = isThreat
          ? `rgba(239, 68, 68, ${pulse.toFixed(2)})`
          : 'rgba(251, 146, 60, 0.55)';
        overlayCtx.lineWidth = isThreat ? 2.2 : 1.5;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        if (sight.blocked && sight.hitPointWorld) {
          esVisDrawBlockMarker(worldToScreen(sight.hitPointWorld), sight.isReflectiveHit, isThreat);
        }

        // Child feature: Enemy Ricochet Sight (ONLY shown when enemyGunSightRicochet is ON)
        if (config.enemyGunSightRicochet && Array.isArray(sight.reflectedRays)) {
          for (const r of sight.reflectedRays) {
            const rs = worldToScreen(r.startWorld);
            const re = worldToScreen(r.endWorld);
            if (!rs || !re) continue;

            overlayCtx.beginPath();
            overlayCtx.setLineDash([5, 4]);
            overlayCtx.moveTo(rs.x, rs.y);
            overlayCtx.lineTo(re.x, re.y);
            overlayCtx.strokeStyle = isThreat
              ? 'rgba(239, 68, 68, 0.85)'
              : 'rgba(250, 204, 21, 0.75)';
            overlayCtx.lineWidth = isThreat ? 1.9 : 1.4;
            overlayCtx.stroke();
            overlayCtx.setLineDash([]);

            // Bounce point pip
            overlayCtx.beginPath();
            overlayCtx.arc(rs.x, rs.y, 3, 0, TWO_PI);
            overlayCtx.fillStyle = '#38bdf8';
            overlayCtx.fill();

            if (r.hitObstacle && !r.isReflectiveEnd) {
              esVisDrawBlockMarker(re, false, isThreat);
            }
          }
        }
      }
    }

    // Render future self collision ghost + perpendicular Auto Evade arrow when actively evading
    if (evadeVisAllowed && state.autoEvadeActive && state.autoEvadeVector && state.localPlayer) {
      if (state.autoEvadeFuturePos) {
        const fScreen = worldToScreen(state.autoEvadeFuturePos);
        if (fScreen) {
          overlayCtx.beginPath();
          overlayCtx.setLineDash([4, 3]);
          overlayCtx.arc(fScreen.x, fScreen.y, 13, 0, TWO_PI);
          overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.88)';
          overlayCtx.lineWidth = 2.0;
          overlayCtx.stroke();
          overlayCtx.setLineDash([]);
        }
      }

      const localPos = getPlayerWorldPosition(state.localPlayer);
      const lScreen = localPos ? worldToScreen(localPos) : null;
      if (lScreen) {
        const ev = state.autoEvadeVector;
        const tipX = lScreen.x + ev.x * 46;
        const tipY = lScreen.y + ev.y * 46;
        const evAng = Math.atan2(ev.y, ev.x);

        overlayCtx.beginPath();
        overlayCtx.moveTo(lScreen.x, lScreen.y);
        overlayCtx.lineTo(tipX, tipY);
        overlayCtx.strokeStyle = '#22c55e';
        overlayCtx.lineWidth = 2.8;
        overlayCtx.stroke();

        // Arrowhead
        const headLen = 9;
        overlayCtx.beginPath();
        overlayCtx.moveTo(tipX, tipY);
        overlayCtx.lineTo(tipX - Math.cos(evAng - 0.5) * headLen, tipY - Math.sin(evAng - 0.5) * headLen);
        overlayCtx.lineTo(tipX - Math.cos(evAng + 0.5) * headLen, tipY - Math.sin(evAng + 0.5) * headLen);
        overlayCtx.closePath();
        overlayCtx.fillStyle = '#22c55e';
        overlayCtx.fill();

        overlayCtx.font = '700 10px Inter, system-ui, sans-serif';
        overlayCtx.fillStyle = '#22c55e';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('EVADE', tipX, tipY - 10);
      }
    }

    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/targetVisuals.js
  // ==========================================================
  /**
   * Target Visuals (Assist Zones, Lead Indicators, Edge Chevrons, Bunker Glitch Overlay)
   */
  function findBunkerStairs() {
    const list = [];
    const seen = new Set();

    function check(item) {
      if (!item || item.dead || item.destroyed || seen.has(item)) return;
      seen.add(item);
      const def = item.definition;
      const id = def?.idString || item.idString || '';
      const isStair = !!(def?.isStair || id.includes('stair') || id.includes('bunker'));
      if (isStair) {
        list.push(item);
      }
    }

    for (const obs of obstacleRegistry) {
      check(obs);
    }

    const game = window.Game || window.__SUROI_GAME__;
    if (game && game.objects && typeof game.objects.getCategory === 'function') {
      try {
        const obsCat = game.objects.getCategory(1);
        if (obsCat) {
          for (const o of obsCat) check(o);
        }
        const bldCat = game.objects.getCategory(4);
        if (bldCat) {
          for (const b of bldCat) check(b);
        }
      } catch (_) {}
    }

    return list;
  }
  function getStairWorldData(stair) {
    let wx = stair.position?.x;
    let wy = stair.position?.y;
    if ((wx === undefined || isNaN(wx)) && stair.container && stair.container.position) {
      wx = stair.container.position.x / 20;
      wy = stair.container.position.y / 20;
    }
    if (wx === undefined || isNaN(wx)) return null;

    let width = 10;
    let height = 11.5;
    const hb = stair.definition?.hitbox || stair.hitbox;
    if (hb && hb.min && hb.max) {
      width = Math.max(1, Math.abs(hb.max.x - hb.min.x));
      height = Math.max(1, Math.abs(hb.max.y - hb.min.y));
    }

    const rot = stair.rotation ?? (stair.container?.rotation ?? 0);
    return {
      x: wx,
      y: wy,
      width,
      height,
      rotation: rot,
      stair
    };
  }
  function renderBunkerGlitchVisuals(cx, cy) {
    if (!overlayCtx) return;

    const localPlayer = state.localPlayer;
    const localPos = getPlayerWorldPosition(localPlayer) || { x: 0, y: 0 };
    const localLayer = (localPlayer && typeof localPlayer.layer === 'number') ? localPlayer.layer : 0;
    const now = performance.now();

    const stairs = findBunkerStairs();
    let nearestStair = null;
    let minStairDist = Infinity;
    let isCurrentlyInGlitchZone = false;

    for (const stair of stairs) {
      const data = getStairWorldData(stair);
      if (!data) continue;

      const dist = Math.hypot(data.x - localPos.x, data.y - localPos.y);
      if (dist < minStairDist) {
        minStairDist = dist;
        nearestStair = data;
      }

      const pdx = localPos.x - data.x;
      const pdy = localPos.y - data.y;
      const cosR = Math.cos(-data.rotation);
      const sinR = Math.sin(-data.rotation);
      const plx = pdx * cosR - pdy * sinR;
      const ply = pdx * sinR + pdy * cosR;

      const halfW = data.width / 2;
      const halfH = data.height / 2;
      const inLeft = (plx >= -halfW - 2.25 && plx <= -halfW + 0.4) && (Math.abs(ply) <= halfH + 0.5);
      const inRight = (plx >= halfW - 0.4 && plx <= halfW + 2.25) && (Math.abs(ply) <= halfH + 0.5);
      if (inLeft || inRight) {
        isCurrentlyInGlitchZone = true;
      }

      if (dist <= 40) {
        const hw = (data.width / 2) * 20;
        const hh = (data.height / 2) * 20;
        const playerRadiusPx = 45;

        function toScreen(lx, ly) {
          if (stair.container && typeof stair.container.toGlobal === 'function') {
            try {
              const pt = stair.container.toGlobal({ x: lx, y: ly });
              if (pt && !isNaN(pt.x) && !isNaN(pt.y)) return pt;
            } catch (_) {}
          }
          const cos = Math.cos(data.rotation);
          const sin = Math.sin(data.rotation);
          const scX = cx + (data.x - localPos.x) * 20;
          const scY = cy + (data.y - localPos.y) * 20;
          return {
            x: scX + (lx * cos - ly * sin),
            y: scY + (lx * sin + ly * cos)
          };
        }

        function drawQuad(x1, y1, x2, y2, fillStyle, strokeStyle, dashed) {
          const p1 = toScreen(x1, y1);
          const p2 = toScreen(x2, y1);
          const p3 = toScreen(x2, y2);
          const p4 = toScreen(x1, y2);

          overlayCtx.beginPath();
          overlayCtx.moveTo(p1.x, p1.y);
          overlayCtx.lineTo(p2.x, p2.y);
          overlayCtx.lineTo(p3.x, p3.y);
          overlayCtx.lineTo(p4.x, p4.y);
          overlayCtx.closePath();

          if (fillStyle) {
            overlayCtx.fillStyle = fillStyle;
            overlayCtx.fill();
          }
          if (strokeStyle) {
            if (dashed) overlayCtx.setLineDash([6, 4]);
            else overlayCtx.setLineDash([]);
            overlayCtx.strokeStyle = strokeStyle;
            overlayCtx.lineWidth = 2;
            overlayCtx.stroke();
            overlayCtx.setLineDash([]);
          }
          return { center: { x: (p1.x + p2.x + p3.x + p4.x) / 4, y: (p1.y + p2.y + p3.y + p4.y) / 4 } };
        }

        const pulse = isCurrentlyInGlitchZone
          ? (0.35 + 0.25 * Math.sin(now / 80))
          : (0.20 + 0.12 * Math.sin(now / 200));

        drawQuad(-hw + 8, -hh, hw - 8, hh, 'rgba(59, 130, 246, 0.08)', 'rgba(59, 130, 246, 0.45)', true);

        const leftZone = drawQuad(
          -hw - playerRadiusPx, -hh,
          -hw + 8, hh,
          `rgba(239, 68, 68, ${pulse})`,
          'rgba(239, 68, 68, 0.95)',
          true
        );

        const rightZone = drawQuad(
          hw - 8, -hh,
          hw + playerRadiusPx, hh,
          `rgba(239, 68, 68, ${pulse})`,
          'rgba(239, 68, 68, 0.95)',
          true
        );

        overlayCtx.font = 'bold 10px Inter, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.95)';
        overlayCtx.fillText('VÙNG LỖI HẦM', leftZone.center.x, leftZone.center.y);
        overlayCtx.fillText('VÙNG LỖI HẦM', rightZone.center.x, rightZone.center.y);
      }
    }

    // HUD Glitch Monitor Card (Top Left)
    const cardX = 20;
    const cardY = 70;
    const cardW = 280;
    const cardH = 58;

    overlayCtx.save();
    overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    overlayCtx.strokeStyle = isCurrentlyInGlitchZone ? '#ef4444' : 'rgba(255, 255, 255, 0.12)';
    overlayCtx.lineWidth = isCurrentlyInGlitchZone ? 2 : 1;
    overlayCtx.beginPath();
    overlayCtx.roundRect(cardX, cardY, cardW, cardH, 8);
    overlayCtx.fill();
    overlayCtx.stroke();

    overlayCtx.font = 'bold 11px Inter, sans-serif';
    overlayCtx.textAlign = 'left';
    overlayCtx.fillStyle = '#94a3b8';
    overlayCtx.fillText('BUNKER GLITCH MONITOR [B]', cardX + 12, cardY + 18);

    overlayCtx.font = 'bold 12px Inter, sans-serif';
    let layerText = `Layer: ${localLayer} (Mặt đất - Ground)`;
    let layerColor = '#22c55e';
    if (localLayer === -1) {
      layerText = 'Layer: -1 (ToBasement - Bị ép vào hầm)';
      layerColor = '#ef4444';
    } else if (localLayer === -2) {
      layerText = 'Layer: -2 (Basement - Đáy hầm)';
      layerColor = '#f59e0b';
    } else if (localLayer > 0) {
      layerText = `Layer: +${localLayer} (Tầng trên)`;
      layerColor = '#06b6d4';
    }
    overlayCtx.fillStyle = layerColor;
    overlayCtx.fillText(layerText, cardX + 12, cardY + 34);

    overlayCtx.font = '11px Inter, sans-serif';
    overlayCtx.fillStyle = '#cbd5e1';
    let statusText = 'Đang quét miệng hầm...';
    if (isCurrentlyInGlitchZone) {
      statusText = 'CẢNH BÁO: ĐANG Ở MÉP LỖI SƯỜN CẦU THANG!';
      overlayCtx.fillStyle = '#ef4444';
    } else if (nearestStair) {
      statusText = `Miệng hầm gần nhất: ${(minStairDist * 1).toFixed(1)}m`;
    }
    overlayCtx.fillText(statusText, cardX + 12, cardY + 49);
    overlayCtx.restore();

    if (nearestStair && minStairDist > 35) {
      const dx = nearestStair.x - localPos.x;
      const dy = nearestStair.y - localPos.y;
      const angle = Math.atan2(dy, dx);
      const margin = 50;
      const halfW = cx - margin;
      const halfH = cy - margin;

      const absCos = Math.abs(Math.cos(angle)) || 0.0001;
      const absSin = Math.abs(Math.sin(angle)) || 0.0001;
      const edgeDist = Math.min(halfW / absCos, halfH / absSin);

      const edgeX = cx + Math.cos(angle) * edgeDist;
      const edgeY = cy + Math.sin(angle) * edgeDist;

      overlayCtx.save();
      overlayCtx.translate(edgeX, edgeY);
      overlayCtx.rotate(angle);

      overlayCtx.beginPath();
      overlayCtx.moveTo(12, 0);
      overlayCtx.lineTo(-8, -7);
      overlayCtx.lineTo(-4, 0);
      overlayCtx.lineTo(-8, 7);
      overlayCtx.closePath();
      overlayCtx.fillStyle = '#ef4444';
      overlayCtx.fill();
      overlayCtx.restore();

      overlayCtx.save();
      overlayCtx.font = 'bold 11px Inter, sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillStyle = '#ef4444';
      const textOffX = edgeX - Math.cos(angle) * 20;
      const textOffY = edgeY - Math.sin(angle) * 20;
      overlayCtx.fillText(`Hầm: ${Math.round(minStairDist)}m`, textOffX, textOffY);
      overlayCtx.restore();
    }

    if (isCurrentlyInGlitchZone) {
      const bannerW = 460;
      const bannerH = 34;
      const bannerX = cx - bannerW / 2;
      const bannerY = 24;

      overlayCtx.save();
      overlayCtx.fillStyle = 'rgba(220, 38, 38, 0.92)';
      overlayCtx.beginPath();
      overlayCtx.roundRect(bannerX, bannerY, bannerW, bannerH, 6);
      overlayCtx.fill();

      overlayCtx.font = 'bold 12px Inter, sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillStyle = '#ffffff';
      overlayCtx.fillText('CẢNH BÁO: ĐANG TRONG VÙNG LỖI SƯỜN HẦM (10-STEP COLLISION LOOP & DROP)', cx, bannerY + 21);
      overlayCtx.restore();
    }
  }
  function drawEdgeChevron(ctx, x, y, angle, isLocked, distMeters, suffix = '') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const size = isLocked ? 13 : 10;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size, -size * 0.7);
    ctx.lineTo(-size * 0.35, 0);
    ctx.lineTo(-size, size * 0.7);
    ctx.closePath();

    ctx.fillStyle = isLocked ? '#ef4444' : 'rgba(239, 68, 68, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const labelOffsetX = x - Math.cos(angle) * 16;
    const labelOffsetY = y - Math.sin(angle) * 16;
    const text = `${distMeters}m${suffix}`;
    const textWidth = ctx.measureText(text).width;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    const rx = labelOffsetX - textWidth / 2 - 4;
    const ry = labelOffsetY - 7;
    const rw = textWidth + 8;
    const rh = 14;
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(rx, ry, rw, rh, 3);
    } else {
      ctx.rect(rx, ry, rw, rh);
    }
    ctx.fill();
    ctx.strokeStyle = isLocked ? '#ef4444' : 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = isLocked ? '#fca5a5' : '#f1f5f9';
    ctx.fillText(text, labelOffsetX, labelOffsetY);
    ctx.restore();
  }
  function renderEdgeDirectionIndicators(cx, cy) {
    if (!overlayCtx) return;

    const width = window.innerWidth || (cx * 2);
    const height = window.innerHeight || (cy * 2);
    const margin = 36;
    const halfW = cx - margin;
    const halfH = cy - margin;

    const localPos = getPlayerWorldPosition(state.localPlayer);
    for (const enemy of state.enemies) {
      if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;

      // Only display edge indicator if the enemy player is outside the visible screen (off-screen)
      const radius = enemy.bodyRadiusScreen || 20;
      const isVisibleOnScreen = (
        enemy.screenX + radius >= 0 &&
        enemy.screenX - radius <= width &&
        enemy.screenY + radius >= 0 &&
        enemy.screenY - radius <= height
      );

      if (isVisibleOnScreen) continue;

      const dx = enemy.screenX - cx;
      const dy = enemy.screenY - cy;
      const angle = Math.atan2(dy, dx);

      const absCos = Math.abs(Math.cos(angle)) || 0.0001;
      const absSin = Math.abs(Math.sin(angle)) || 0.0001;
      const edgeDist = Math.min(halfW / absCos, halfH / absSin);

      const edgeX = cx + Math.cos(angle) * edgeDist;
      const edgeY = cy + Math.sin(angle) * edgeDist;
      const isLocked = state.lockedTarget === enemy;
      const worldDist = (localPos && enemy.enemyWorldPos)
        ? Math.hypot(enemy.enemyWorldPos.x - localPos.x, enemy.enemyWorldPos.y - localPos.y)
        : (enemy.distFromCenter / (state.pixelsPerWorldUnit || 20));
      const distMeters = Math.max(1, Math.round(worldDist));
      const suffix = enemy.isSameFloor === false ? (enemy.layerDiff < 0 ? ' [B]' : ' [F]') : '';

      drawEdgeChevron(overlayCtx, edgeX, edgeY, angle, isLocked, distMeters, suffix);
    }
  }
  function renderVisuals() {
    if (!overlayCtx || !overlayCanvas) return;

    const dpr = window.devicePixelRatio || 1;
    overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    if (!config.enabled) return;

    overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    // 1. Draw Assist Circle around each enemy
    if (config.showAssistCircle) {
      const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (window.InputManager && isThrowableItem(window.InputManager.item));
      for (const enemy of state.enemies) {
        const isLocked = state.lockedTarget === enemy;
        const isGrenadeMode = isHoldingThrowable || enemy.isThrowableZone;

        overlayCtx.beginPath();
        overlayCtx.arc(enemy.screenX, enemy.screenY, enemy.assistRadiusScreen, 0, TWO_PI);

        const fragAssist = window.__SUROI_FRAG_ASSIST_API__;
        const isPathObstructed = isGrenadeMode && fragAssist && fragAssist.fragState && fragAssist.fragState.hasObstacleOnPath;

        if (enemy.isSameFloor === false) {
          const isUnderground = (enemy.layerDiff || 0) < 0;
          const floorColor = isUnderground ? 'rgba(245, 158, 11, 0.9)' : 'rgba(56, 189, 248, 0.9)';
          const floorFill = isUnderground ? 'rgba(245, 158, 11, 0.14)' : 'rgba(56, 189, 248, 0.14)';
          overlayCtx.save();
          overlayCtx.setLineDash([6, 4]);
          overlayCtx.fillStyle = floorFill;
          overlayCtx.fill();
          overlayCtx.strokeStyle = floorColor;
          overlayCtx.lineWidth = 2.0;
          overlayCtx.stroke();
          overlayCtx.setLineDash([]);

          overlayCtx.font = '700 9px Inter, system-ui, sans-serif';
          overlayCtx.textAlign = 'center';
          overlayCtx.textBaseline = 'top';
          const badgeText = isUnderground ? 'UNDERGROUND (BUNK)' : 'DIFF FLOOR';
          const bw = overlayCtx.measureText(badgeText).width;
          const by = enemy.screenY + enemy.bodyRadiusScreen + 6;
          overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          overlayCtx.fillRect(enemy.screenX - bw / 2 - 4, by - 2, bw + 8, 13);
          overlayCtx.fillStyle = floorColor;
          overlayCtx.fillText(badgeText, enemy.screenX, by);
          overlayCtx.restore();
          continue;
        }

        if (isGrenadeMode) {
          if (isPathObstructed) {
            if (isLocked) {
              overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.35)';
              overlayCtx.fill();
              overlayCtx.strokeStyle = 'rgba(239, 68, 68, 1.0)';
              overlayCtx.lineWidth = 2.8;
              overlayCtx.stroke();
            } else {
              overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.18)';
              overlayCtx.fill();
              overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
              overlayCtx.lineWidth = 1.8;
              overlayCtx.stroke();
            }
          } else {
            if (isLocked) {
              overlayCtx.fillStyle = 'rgba(251, 191, 36, 0.35)';
              overlayCtx.fill();
              overlayCtx.strokeStyle = 'rgba(245, 158, 11, 1.0)';
              overlayCtx.lineWidth = 2.8;
              overlayCtx.stroke();
            } else {
              overlayCtx.fillStyle = 'rgba(251, 191, 36, 0.18)';
              overlayCtx.fill();
              overlayCtx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
              overlayCtx.lineWidth = 1.8;
              overlayCtx.stroke();
            }
          }
        } else {
          if (isLocked) {
            overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.32)';
            overlayCtx.fill();
            overlayCtx.strokeStyle = 'rgba(239, 68, 68, 1.0)';
            overlayCtx.lineWidth = 2.5;
            overlayCtx.stroke();
          } else {
            overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.16)';
            overlayCtx.fill();
            overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
            overlayCtx.lineWidth = 1.5;
            overlayCtx.stroke();
          }
        }

        if (config.showLeadIndicator && config.leadPrediction && enemy.hasLead) {
          overlayCtx.beginPath();
          overlayCtx.setLineDash([4, 4]);
          overlayCtx.moveTo(enemy.screenX, enemy.screenY);
          overlayCtx.lineTo(enemy.leadScreenX, enemy.leadScreenY);
          overlayCtx.strokeStyle = (isGrenadeMode && !isPathObstructed) ? 'rgba(251, 191, 36, 0.9)' : 'rgba(239, 68, 68, 0.85)';
          overlayCtx.lineWidth = 1.5;
          overlayCtx.stroke();
          overlayCtx.setLineDash([]);

          overlayCtx.beginPath();
          overlayCtx.arc(enemy.leadScreenX, enemy.leadScreenY, 4, 0, TWO_PI);
          overlayCtx.fillStyle = (isGrenadeMode && !isPathObstructed) ? 'rgba(251, 191, 36, 0.9)' : 'rgba(239, 68, 68, 0.9)';
          overlayCtx.fill();
        }
      }
    }

    // 2. Free Fire Style Reticle & Aim Ray on Target Lock
    if (config.showRedCrosshair && (state.hasTarget || state.isReturningToMouse)) {
      const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (window.InputManager && isThrowableItem(window.InputManager.item));
      const fragAssist = window.__SUROI_FRAG_ASSIST_API__;
      const isPathObstructed = isHoldingThrowable && fragAssist && fragAssist.fragState && fragAssist.fragState.hasObstacleOnPath;

      overlayCtx.beginPath();
      overlayCtx.arc(cx, cy, 6, 0, TWO_PI);
      overlayCtx.fillStyle = (isHoldingThrowable && !isPathObstructed)
        ? 'rgba(251, 191, 36, 0.95)'
        : 'rgba(239, 68, 68, 0.95)';
      overlayCtx.fill();

      const rayLen = 45;
      const rayX = cx + Math.cos(state.assistedAngle) * rayLen;
      const rayY = cy + Math.sin(state.assistedAngle) * rayLen;

      overlayCtx.beginPath();
      overlayCtx.moveTo(cx, cy);
      overlayCtx.lineTo(rayX, rayY);
      overlayCtx.strokeStyle = state.isCeaseFireActive ? 'rgba(239, 68, 68, 0.95)' : 'rgba(239, 68, 68, 0.85)';
      overlayCtx.lineWidth = 2.5;
      overlayCtx.stroke();

      if (state.isCeaseFireActive) {
        overlayCtx.font = '700 9px Inter, sans-serif';
        overlayCtx.fillStyle = '#ef4444';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText('CEASE-FIRE', cx, cy + 20);
      }
    }

    if (config.bulletTrajectoryPreview) {
      renderBulletTrajectoryPreview(cx, cy);
    }

    renderEnemyGunSights();

    renderAutoFireVisuals(cx, cy);
    renderFullAssistVisuals();
    renderAllAutoVisuals();

    if (config.ricochetPrediction) {
      renderRicochetPrediction(cx, cy);
    }

    if (config.showDirectionIndicators && state.enemies.length > 0) {
      renderEdgeDirectionIndicators(cx, cy);
    }

    if (config.showEnemyHealth && state.enemies.length > 0) {
      renderEnemyHealthBars();
    }

    if (config.showFloatingDamage !== false) {
      renderFloatingDamageTexts(cx, cy);
    }

    if (config.showBunkerGlitchZone) {
      renderBunkerGlitchVisuals(cx, cy);
    }

    if (config.highlightGrenades || config.showGrenadeTimer || config.showGrenadeBlastRadius) {
      renderGrenadeVisuals(cx, cy);
    }
  }
  function renderEnemyHealthBars() {
    if (!overlayCtx) return;

    for (const enemy of state.enemies) {
      if (!enemy || !enemy.player || enemy.isDead) continue;

      const damageDealt = typeof enemy.damageDealt === 'number' ? enemy.damageDealt : 0;
      const isDowned = !!enemy.isDowned;

      // Only display when damage has been dealt to this target, or when target is downed
      if (damageDealt <= 0 && !isDowned) continue;

      const roundedDmg = Math.round(damageDealt);
      const inCombat = !!enemy.inCombat;
      const combatTimeLeft = typeof enemy.combatTimeLeft === 'number' ? enemy.combatTimeLeft : 0;

      // Position above player body
      const barWidth = 48;
      const barHeight = 5;
      const barX = enemy.screenX - barWidth / 2;
      const barY = enemy.screenY - enemy.bodyRadiusScreen - 15;

      overlayCtx.save();

      // Background Container
      overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      overlayCtx.beginPath();
      overlayCtx.roundRect(barX - 2, barY - 2, barWidth + 4, barHeight + 4, 3);
      overlayCtx.fill();
      overlayCtx.strokeStyle = inCombat ? 'rgba(239, 68, 68, 0.45)' : 'rgba(255, 255, 255, 0.16)';
      overlayCtx.lineWidth = 1;
      overlayCtx.stroke();

      // Damage Dealt Fill Bar
      if (damageDealt > 0 && !isDowned) {
        const shieldDmg = Math.max(0, enemy.shieldDamageDealt || 0);
        const bodyDmg = Math.max(0, enemy.bodyDamageDealt || 0);
        const totalFraction = Math.min(1.0, damageDealt / 100);
        const totalFillWidth = barWidth * totalFraction;

        if (shieldDmg > 0 && bodyDmg > 0) {
          // Two-tone split: Shield damage (Cyan) + Body damage (Red/Amber)
          const shieldFrac = Math.min(totalFraction, shieldDmg / 100);
          const shieldWidth = barWidth * shieldFrac;
          const bodyWidth = Math.max(0, totalFillWidth - shieldWidth);

          // Body damage part
          let bodyColor = damageDealt >= 100 ? '#dc2626' : (damageDealt >= 50 ? '#ef4444' : '#f59e0b');
          overlayCtx.fillStyle = bodyColor;
          overlayCtx.beginPath();
          overlayCtx.roundRect(barX, barY, totalFillWidth, barHeight, 2);
          overlayCtx.fill();

          // Shield damage part (Cyan)
          overlayCtx.fillStyle = '#38bdf8';
          overlayCtx.beginPath();
          overlayCtx.roundRect(barX, barY, shieldWidth, barHeight, 2);
          overlayCtx.fill();
        } else {
          let fillColor;
          if (damageDealt >= 100) {
            fillColor = '#dc2626'; // Deep crimson (>100 dmg dealt)
          } else if (damageDealt >= 50) {
            fillColor = '#ef4444'; // Bright coral red (heavy dmg)
          } else {
            fillColor = '#f59e0b'; // Amber (light/moderate dmg)
          }

          overlayCtx.fillStyle = fillColor;
          overlayCtx.beginPath();
          overlayCtx.roundRect(barX, barY, totalFillWidth, barHeight, 2);
          overlayCtx.fill();
        }
      }

      // Damage Dealt Text label (Strictly NO emojis, clean typography)
      overlayCtx.font = '700 9px Inter, -apple-system, sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.textBaseline = 'bottom';

      if (isDowned) {
        overlayCtx.fillStyle = '#ef4444';
        overlayCtx.fillText(damageDealt > 0 ? `DOWNED (${roundedDmg} DMG)` : 'DOWNED', enemy.screenX, barY - 3);
      } else {
        let textColor = '#f1f5f9';
        if (damageDealt >= 100) textColor = '#f87171';
        else if (damageDealt >= 50) textColor = '#fed7aa';

        overlayCtx.fillStyle = textColor;
        const hasShield = (enemy.shieldDamageDealt > 0) || enemy.player?.hasBubble;
        overlayCtx.fillText(hasShield ? `${roundedDmg} DMG [SHIELD]` : `${roundedDmg} DMG`, enemy.screenX, barY - 3);

        // Subtle out-of-combat 10s timer indicator bar at the bottom edge
        if (inCombat && combatTimeLeft > 0 && combatTimeLeft < 10) {
          const timerFraction = Math.max(0, Math.min(1, combatTimeLeft / 10.0));
          const timerW = (barWidth + 2) * timerFraction;
          overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.70)';
          overlayCtx.fillRect(barX - 1, barY + barHeight + 1, timerW, 1.5);
        }
      }

      overlayCtx.restore();
    }
  }
  function renderFloatingDamageTexts(cx, cy) {
    if (!overlayCtx || floatingCombatTexts.length === 0) return;
    const now = performance.now();
    const localPlayer = state.localPlayer;
    const localPos = getPlayerWorldPosition(localPlayer) || { x: 0, y: 0 };
    const activeEnemy = state.enemies[0];
    const pixelsPerUnit = activeEnemy ? (activeEnemy.bodyRadiusScreen / 2.25) : 18;

    overlayCtx.save();
    overlayCtx.font = '800 13px Inter, -apple-system, sans-serif';
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'middle';

    for (let i = floatingCombatTexts.length - 1; i >= 0; i--) {
      const item = floatingCombatTexts[i];
      const age = now - item.startTime;
      if (age >= item.duration) {
        floatingCombatTexts.splice(i, 1);
        continue;
      }

      const progress = age / item.duration;
      const screenX = cx + (item.worldX - localPos.x) * pixelsPerUnit;
      const screenY = cy + (item.worldY - localPos.y) * pixelsPerUnit - (progress * 35);
      const alpha = Math.max(0, 1 - Math.pow(progress, 1.8));

      overlayCtx.globalAlpha = alpha;
      overlayCtx.lineWidth = 3;
      overlayCtx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
      overlayCtx.strokeText(item.text, screenX, screenY);

      overlayCtx.fillStyle = item.color;
      overlayCtx.fillText(item.text, screenX, screenY);
    }

    overlayCtx.restore();
  }

  // ==========================================================
  // MODULE: src/render/radar.js
  // ==========================================================
  /**
   * Mini-Map & Big Map Radar Circle Renderer (Pixi Scene Graph Hook)
   */
  function searchStageForMapObjects(node, depth) {
    if (!node || depth > 5) return null;
    if (Array.isArray(node.children)) {
      let hasIndicator = false;
      let hasSafeZone = false;
      for (const child of node.children) {
        if (child) {
          if (child.zIndex === 1000) hasIndicator = true;
          if (child.zIndex === 997 || child.zIndex === 998 || child.zIndex === 999) hasSafeZone = true;
        }
      }
      if (hasIndicator && hasSafeZone) {
        return node;
      }
      for (const child of node.children) {
        const found = searchStageForMapObjects(child, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }
  function findMapObjectsContainer() {
    if (state.mapObjectsContainer && !state.mapObjectsContainer.destroyed) {
      return state.mapObjectsContainer;
    }

    for (const player of playerRegistry) {
      if (!player || !player.container) continue;
      let curr = player.container;
      while (curr && curr.parent) {
        curr = curr.parent;
      }
      if (curr && Array.isArray(curr.children) && curr.children.length > 0) {
        const found = searchStageForMapObjects(curr, 0);
        if (found) {
          state.mapObjectsContainer = found;
          return found;
        }
      }
    }

    return null;
  }
  function getOrInitMapRadar() {
    if (state.mapRadarGraphics && !state.mapRadarGraphics.destroyed && state.mapObjectsContainer && !state.mapObjectsContainer.destroyed) {
      if (typeof state.mapRadarGraphics.clear === 'function') {
        return state.mapRadarGraphics;
      }
    }

    const container = findMapObjectsContainer();
    if (!container) return null;

    let GraphicsClass = null;
    if (Array.isArray(container.children)) {
      for (const child of container.children) {
        if (child && child.zIndex === 996) {
          // Suroi MapManager's GasRender (scale=1): child.position = live gasCenter, child.scale.x = live gasRadius!
          window.__SUROI_MAP_GAS_GFX__ = child;
        }
        if (child && child.zIndex === 997 && !child._suroiSafeZoneHooked) {
          child._suroiSafeZoneHooked = true;
          if (typeof child.arc === 'function') {
            const origArc = child.arc.bind(child);
            child.arc = function (x, y, r, startAngle, endAngle, anticlockwise) {
              if (typeof x === 'number' && typeof y === 'number' && typeof r === 'number' && r > 1 && r < 2040) {
                window.__SUROI_MAP_SAFE_ZONE__ = { x, y, radius: r, time: performance.now() };
              }
              return origArc(x, y, r, startAngle, endAngle, anticlockwise);
            };
          }
          if (typeof child.circle === 'function') {
            const origCircle = child.circle.bind(child);
            child.circle = function (x, y, r) {
              if (typeof x === 'number' && typeof y === 'number' && typeof r === 'number' && r > 1 && r < 2040) {
                window.__SUROI_MAP_SAFE_ZONE__ = { x, y, radius: r, time: performance.now() };
              }
              return origCircle(x, y, r);
            };
          }
        }
        if (child && typeof child.clear === 'function' && !GraphicsClass) {
          GraphicsClass = child.constructor;
        }
      }
    }

    if (!GraphicsClass) return null;

    try {
      const gfx = new GraphicsClass();
      if (typeof gfx.clear !== 'function') return null;
      gfx.zIndex = 999.6;
      container.addChild(gfx);
      if (typeof container.sortChildren === 'function') {
        container.sortChildren();
      }
      state.mapRadarGraphics = gfx;
      state.mapObjectsContainer = container;
      return gfx;
    } catch (_) {
      return null;
    }
  }
  function drawRadarCircle(radar, x, y, radius) {
    try {
      if (typeof radar.circle === 'function') {
        radar.circle(x, y, radius);
        if (typeof radar.fill === 'function') {
          radar.fill({ color: 0xffffff, alpha: 1.0 });
        }
        if (typeof radar.setStrokeStyle === 'function') {
          radar.setStrokeStyle({ color: 0x0f172a, width: 1.2, cap: 'round' });
        }
        if (typeof radar.stroke === 'function') {
          radar.stroke();
        }
      } else if (typeof radar.beginPath === 'function') {
        radar.beginPath();
        radar.arc(x, y, radius, 0, TWO_PI);
        if (typeof radar.fill === 'function') {
          try {
            radar.fill({ color: 0xffffff, alpha: 1.0 });
          } catch (_) {
            radar.fill(0xffffff);
          }
        }
        if (typeof radar.setStrokeStyle === 'function') {
          radar.setStrokeStyle({ color: 0x0f172a, width: 1.2, cap: 'round' });
        }
        if (typeof radar.stroke === 'function') {
          radar.stroke();
        }
      } else if (typeof radar.drawCircle === 'function') {
        radar.lineStyle(1.2, 0x0f172a, 1.0);
        radar.beginFill(0xffffff, 1.0);
        radar.drawCircle(x, y, radius);
        radar.endFill();
      }
    } catch (_) {}
  }
  function updateMapRadar() {
    if (!config.showMapRadar) {
      if (state.mapRadarGraphics && !state.mapRadarGraphics.destroyed && typeof state.mapRadarGraphics.clear === 'function') {
        try {
          state.mapRadarGraphics.clear();
        } catch (_) {}
      }
      return;
    }

    const radar = getOrInitMapRadar();
    if (!radar || radar.destroyed || typeof radar.clear !== 'function') return;

    try {
      radar.clear();
    } catch (_) {
      return;
    }

    for (const player of playerRegistry) {
      if (!player || player.destroyed || player.dead) continue;
      if (player.container && player.container.destroyed) continue;

      const worldPos = getPlayerWorldPosition(player);
      if (!worldPos || isNaN(worldPos.x) || isNaN(worldPos.y)) continue;

      drawRadarCircle(radar, worldPos.x, worldPos.y, 4.2);
    }
  }

  // ==========================================================
  // MODULE: src/loot/autoLoot.js
  // ==========================================================
  /**
   * Auto Loot (PUBG-style auto pickup driven by Suroi's live #interact-message prompt)
   *
   * Watches Suroi's own loot prompt (#interact-message / #interact-text) in real time:
   *   - Picks up: Ammo, Healing/Supplies, Grenades/Throwables, and strictly HIGHER-LEVEL Armor (Helmet, Vest) & Backpacks.
   *   - NEVER picks up: Guns, Melee weapons, Skins, Perks, or non-loot interactions (Doors, Crates, Revive, etc.).
   *   - Automatically detects the user's actual interact bind — including Right Click (Mouse2) from
   *     the #interact-key icon (<img src="...mouse2...">), InputManager.binds, or localStorage['suroi_config'].
   */
  const TRIGGER_COOLDOWN_MS = 140;
  const SAME_PROMPT_MAX_TRIES = 4;
  const SAME_PROMPT_PAUSE_MS = 1800;

  // Non-loot prompts (doors, vaults, revives, switches, etc.) — NEVER trigger on these
  const NON_LOOT_RE = /\b(open|close|revive|unlock|activate|deactivate|switch|press|enter|exit|use|heal|reload|cancel|drop|swap|door|gate|vault|bunker|lever|button|generator|toilet|airdrop|crate|locker)\b/i;

  // Allowed categories matched against #interact-text
  const AMMO_TEXT_RE = /(\b\d+(\.\d+)?\s*(mm|g|ga|cal|acp|lap|sub|ae)\b|\b(9mm|12g|556mm|762mm|50cal|308sub|45acp|338lap|127mm|50ae|bb|flare|firework\s*rocket|power\s*cell|curadell)\b)/i;
  const HEAL_TEXT_RE = /\b(gauze|medikit|medkit|cola|tablets|bandage|pills|soda|adrenaline|vaccine|syringe)\b/i;
  const THROW_TEXT_RE = /\b(frag|smoke|mirv|confetti|snowball|grenade|c4|molotov|flashbang|mine)\b/i;
  const HELMET_TEXT_RE = /\b(helmet|ntk-11|ntk|halycon)\b/i;
  const VEST_TEXT_RE = /\b(vest|armor|erv-3|erv|werewolf\s*fur)\b/i;
  const PACK_TEXT_RE = /\b(pack|backpack|amp-4|amp|mule|power)\b/i;
  const SCOPE_TEXT_RE = /\b(2x|4x|8x|15x|16x)\s*scope\b/i;

  let lastTriggerTime = 0;
  let releaseTimer = null;
  let lastPromptKey = '';
  let samePromptTries = 0;
  let samePromptPausedUntil = 0;
  let observerInitialized = false;

  function parseGearLevel(text) {
    const t = String(text || '').toLowerCase();
    const numMatch = /\b(?:lv\.?|lvl\.?|level|tier)\s*(\d)\b/.exec(t);
    if (numMatch) return parseInt(numMatch[1], 10);
    if (t.includes('developer') || t.includes('juggernaut') || t.includes('lv4')) return 4;
    if (t.includes('tactical') || t.includes('heavy') || t.includes('large')) return 3;
    if (t.includes('regular') || t.includes('medium')) return 2;
    if (t.includes('basic') || t.includes('small') || t.includes('light')) return 1;
    return 1;
  }

  /**
   * Reads the player's currently equipped Helmet / Vest / Backpack level from Suroi's player object,
   * UIManager, or HUD DOM slots.
   */
  function getEquippedGearLevel(slotType) {
    const player = state.localPlayer;
    // 1. Direct player equipment fields
    const eq = player?.equipment?.[slotType] || player?.[slotType];
    if (eq) {
      if (typeof eq.level === 'number') return eq.level;
      if (typeof eq.definition?.level === 'number') return eq.definition.level;
      const name = eq.definition?.name || eq.definition?.idString || eq.idString || '';
      if (name) return parseGearLevel(name);
    }

    // 2. UIManager inventory
    const uim = window.UIManager;
    const invItem = uim?.inventory?.[slotType] || uim?.inventory?.equipment?.[slotType];
    if (invItem) {
      if (typeof invItem.level === 'number') return invItem.level;
      if (typeof invItem.definition?.level === 'number') return invItem.definition.level;
    }

    // 3. HUD DOM slot (e.g. #helmet-slot, #vest-slot, #backpack-slot)
    const slotIds = slotType === 'helmet'
      ? ['helmet-slot', 'item-slot-helmet']
      : (slotType === 'vest' ? ['vest-slot', 'item-slot-vest'] : ['backpack-slot', 'item-slot-backpack']);
    for (const id of slotIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      const disp = el.style.display || window.getComputedStyle(el).display;
      if (disp === 'none') return 0;
      const txt = (el.textContent || '').trim();
      const m = /(\d)/.exec(txt);
      if (m) return parseInt(m[1], 10);
      const img = el.querySelector('img');
      if (img?.src) {
        const lvl = parseGearLevel(img.src);
        if (lvl > 0) return lvl;
      }
    }

    return 0;
  }

  /**
   * Classifies the visible #interact-text prompt.
   * Only explicitly whitelisted non-weapon loot returns true; guns, melee, skins, perks, doors return false.
   */
  function shouldAutoLootPrompt(promptText) {
    if (!promptText) return false;
    if (NON_LOOT_RE.test(promptText)) return false;

    // Reject guns that might share a word (e.g. "Vaccinator", "Firework Launcher", "Flare Gun")
    if (/\b(launcher|gun|rifle|pistol|shotgun|sniper|smg|lmg|dmr|bow|vaccinator|sword|knife|axe|hatchet|crowbar|katana|maul|machete|sickle|bat|pan|fists|gloves)\b/i.test(promptText)) {
      return false;
    }

    const botAssist = !!config.allAutomatic;

    // 1. Ammo (e.g. "7.62mm (30)", "9mm (45)", "12g (10)")
    if ((botAssist || config.autoLootAmmo) && AMMO_TEXT_RE.test(promptText)) {
      return true;
    }

    // 2. Healing / Supplies (e.g. "Gauze (5)", "Medikit", "Cola", "Tablets", "Vaccine Syringe")
    if ((botAssist || config.autoLootHealing) && (HEAL_TEXT_RE.test(promptText) || /\bvaccine\b/i.test(promptText))) {
      return true;
    }

    // 3. Grenades / Throwables (e.g. "Frag Grenade", "Smoke Grenade", "C4")
    if ((botAssist || config.autoLootThrowables) && THROW_TEXT_RE.test(promptText)) {
      return true;
    }

    // 4. Scopes (for bot pass-by pickup — only if not already owned)
    if (botAssist && SCOPE_TEXT_RE.test(promptText)) {
      const m = SCOPE_TEXT_RE.exec(promptText);
      const scopeId = m ? `${m[1].toLowerCase()}_scope` : '';
      const slotEl = scopeId ? document.getElementById(`${scopeId}-slot`) : null;
      const alreadyOwned = !!(slotEl && (slotEl.classList.contains('has-item') || slotEl.classList.contains('active')));
      if (!alreadyOwned) return true;
    }

    // 5. Armor (Helmet / Vest) & Backpacks — Suroi's #interact-message ONLY appears when strictly higher level than equipped!
    if (botAssist || config.autoLootArmor) {
      if (HELMET_TEXT_RE.test(promptText) || VEST_TEXT_RE.test(promptText) || PACK_TEXT_RE.test(promptText)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Detects the user's exact interact/loot input from:
   *   1. The live #interact-key element (supports BOTH keyboard letters and <img src="...mouse2...">!)
   *   2. InputManager.binds
   *   3. localStorage['suroi_config']
   */
  function detectBoundInput(im) {
    // 1. Live #interact-key icon or text (always reflects the exact active keybind shown on screen!)
    const keyElem = document.getElementById('interact-key');
    if (keyElem) {
      const img = keyElem.querySelector('img');
      const imgHint = `${img?.src || ''} ${img?.alt || ''} ${keyElem.innerHTML || ''}`.toLowerCase();
      if (/mouse\s*2|rmb|right[_-]?click|button[_-]?2/.test(imgHint)) return 'Mouse2';
      if (/mouse\s*1|mmb|middle[_-]?click|button[_-]?1/.test(imgHint)) return 'Mouse1';
      if (/mouse\s*3|button[_-]?3/.test(imgHint)) return 'Mouse3';
      if (/mouse\s*4|button[_-]?4/.test(imgHint)) return 'Mouse4';
      const txt = (keyElem.textContent || '').trim();
      if (txt) {
        if (/^rmb$/i.test(txt)) return 'Mouse2';
        if (/^mmb$/i.test(txt)) return 'Mouse1';
        return txt;
      }
    }

    // 2. InputManager.binds
    if (im && im.binds) {
      try {
        for (const actionName of ['loot', 'interact']) {
          let inputs = null;
          if (typeof im.binds.getInputsBoundToAction === 'function') {
            inputs = im.binds.getInputsBoundToAction(actionName);
          } else if (typeof im.binds.get === 'function') {
            inputs = im.binds.get(actionName);
          } else if (Array.isArray(im.binds[actionName])) {
            inputs = im.binds[actionName];
          }
          if (Array.isArray(inputs) && inputs.length > 0 && inputs[0]) {
            return String(inputs[0]);
          }
        }
      } catch (_) {}
    }

    // 3. localStorage['suroi_config']
    try {
      const raw = localStorage.getItem('suroi_config');
      if (raw) {
        const parsed = JSON.parse(raw);
        const binds = parsed?.binds || parsed?.keybinds;
        if (binds) {
          const list = binds.loot || binds.interact;
          if (Array.isArray(list) && list.length > 0 && list[0]) return String(list[0]);
          if (typeof list === 'string' && list) return list;
        }
      }
    } catch (_) {}

    return config.autoLootKeyCode || 'KeyF';
  }

  function dispatchBoundInput(bindStr) {
    const b = String(bindStr || 'KeyF').trim();
    const canvas = document.querySelector('#game canvas') || document.getElementById('game') || document.body;

    // Mouse button bind (e.g. Mouse2 = Right Click)
    const mouseMatch = /^mouse\s*(\d+)$/i.exec(b);
    if (mouseMatch) {
      const button = parseInt(mouseMatch[1], 10);
      if (button === 0 || isNaN(button)) return false;

      const buttonsMask = button === 2 ? 2 : (button === 1 ? 4 : (1 << button));
      const x = state.mouseX || window.innerWidth / 2;
      const y = state.mouseY || window.innerHeight / 2;
      const downInit = { button, buttons: buttonsMask, clientX: x, clientY: y, bubbles: true, cancelable: true, view: window };
      const upInit = { button, buttons: 0, clientX: x, clientY: y, bubbles: true, cancelable: true, view: window };

      // Dispatch on canvas with bubbles: true so listeners on canvas, #game, document, and window ALL receive it
      const pDown = new PointerEvent('pointerdown', downInit);
      pDown.__suroiAssistSynthetic = true;
      const mDown = new MouseEvent('mousedown', downInit);
      mDown.__suroiAssistSynthetic = true;
      canvas.dispatchEvent(pDown);
      canvas.dispatchEvent(mDown);

      if (releaseTimer) clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => {
        const pUp = new PointerEvent('pointerup', upInit);
        pUp.__suroiAssistSynthetic = true;
        const mUp = new MouseEvent('mouseup', upInit);
        mUp.__suroiAssistSynthetic = true;
        canvas.dispatchEvent(pUp);
        canvas.dispatchEvent(mUp);
      }, 35);
      return true;
    }

    // Keyboard bind (e.g. 'F', 'KeyF', 'E', 'Space')
    let code = b;
    let key = b;
    if (b.length === 1 && /[a-z]/i.test(b)) {
      code = `Key${b.toUpperCase()}`;
      key = b.toLowerCase();
    } else if (b.startsWith('Key') && b.length === 4) {
      key = b.slice(3).toLowerCase();
    } else if (b.toLowerCase() === 'space' || b === ' ') {
      code = 'Space';
      key = ' ';
    }
    const keyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : 70;
    const init = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };

    const downEvt = new KeyboardEvent('keydown', init);
    downEvt.__suroiAssistSynthetic = true;
    window.dispatchEvent(downEvt);

    if (releaseTimer) clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
      const upEvt = new KeyboardEvent('keyup', init);
      upEvt.__suroiAssistSynthetic = true;
      window.dispatchEvent(upEvt);
    }, 35);
    return true;
  }

  function alIsInventoryRejectionVisible() {
    const el = document.getElementById('inventory-message');
    if (!el || el.offsetParent === null || el.style.display === 'none' || el.hidden) return false;
    const txt = (el.textContent || '').trim();
    return !!(txt && /already|equipped|space|better|cannot|full|locked/i.test(txt));
  }

  function executePickup(tryClickPrompt = false) {
    const game = window.Game || window.__SUROI_GAME__;
    const im = getInputManager();
    let triggered = false;

    // 0. Direct InputManager action (InputActions.Loot = 15) — picks up closest loot without touching doors or resetting attack
    if (im) {
      try {
        const queueArr = Array.isArray(im.actions) ? im.actions : (Array.isArray(im._actions) ? im._actions : null);
        const before = queueArr ? queueArr.length : 0;
        if (typeof im.addAction === 'function') {
          im.addAction(15);
          if (!queueArr || queueArr.length > before) triggered = true;
        }
        if (!triggered && queueArr && queueArr.length <= 7) {
          queueArr.push({ type: 15 });
          triggered = true;
        }
      } catch (_) {}
    }

    // Fallback click on #interact-message when prompt stayed visible across retries (e.g. minified addAction or gear stands)
    if (!triggered || tryClickPrompt) {
      const msg = document.getElementById('interact-message');
      if (msg && msg.offsetParent !== null && msg.style.display !== 'none' && !msg.hidden) {
        try { msg.click(); triggered = true; } catch (_) {}
      }
    }
    if (triggered) return true;

    // 1. Authoritative Suroi GameConsole command (completely independent of keybinds!)
    const gc = game?.console || im?.game?.console || window.__SUROI_GAMECONSOLE__ || window.GameConsole;
    if (gc && typeof gc.handleQuery === 'function') {
      try {
        const cmds = gc.commands;
        const hasLootCmd = !!(cmds && (typeof cmds.has === 'function' ? cmds.has('loot') : ('loot' in cmds)));
        gc.handleQuery(hasLootCmd ? 'loot' : 'interact', 'always');
        return true;
      } catch (_) {}
    }

    // 2. Only fall back to DOM input dispatch when InputManager was not captured
    const bindInput = detectBoundInput(im);
    if (dispatchBoundInput(bindInput)) {
      return true;
    }

    return false;
  }

  function getVisibleInteractPrompt() {
    const msg = document.getElementById('interact-message');
    if (!msg || msg.offsetParent === null || msg.style.display === 'none' || msg.hidden) {
      return null;
    }
    const textElem = document.getElementById('interact-text') || msg;
    const text = (textElem.textContent || '').trim();
    return text || null;
  }

  function ensurePromptObserver() {
    if (observerInitialized || typeof MutationObserver === 'undefined') return;
    const msg = document.getElementById('interact-message');
    if (!msg) return;
    observerInitialized = true;
    const obs = new MutationObserver(() => {
      if (config.enabled && (config.autoLoot || config.allAutomatic)) {
        updateAutoLoot();
      }
    });
    obs.observe(msg, { attributes: true, childList: true, subtree: true, characterData: true });
  }
  function updateAutoLoot() {
    if (!config.enabled || (!config.autoLoot && !config.allAutomatic)) return;

    ensurePromptObserver();

    const player = state.localPlayer;
    if (!player || player.dead || player.destroyed || player.downed) return;
    // Don't interrupt healing (2) or reviving (3)
    if (player.action && (player.action.type === 2 || player.action.type === 3)) return;

    const promptText = getVisibleInteractPrompt();
    if (!promptText) {
      // Prompt disappeared (item picked up or walked away): reset retry counter
      lastPromptKey = '';
      samePromptTries = 0;
      return;
    }

    if (!shouldAutoLootPrompt(promptText)) return;

    const now = performance.now();
    if (now - lastTriggerTime < TRIGGER_COOLDOWN_MS) return;

    if (alIsInventoryRejectionVisible()) {
      lastPromptKey = promptText;
      samePromptTries = 0;
      samePromptPausedUntil = now + SAME_PROMPT_PAUSE_MS;
      return;
    }

    // Guard against spamming when inventory is full (prompt stays on same item)
    if (promptText === lastPromptKey) {
      if (now < samePromptPausedUntil) return;
      samePromptTries++;
      if (samePromptTries > SAME_PROMPT_MAX_TRIES) {
        samePromptTries = 0;
        samePromptPausedUntil = now + SAME_PROMPT_PAUSE_MS;
        return;
      }
    } else {
      lastPromptKey = promptText;
      samePromptTries = 1;
      samePromptPausedUntil = 0;
    }

    lastTriggerTime = now;
    executePickup(samePromptTries >= 2);
  }

  // ==========================================================
  // MODULE: src/ui/telemetry.js
  // ==========================================================
  /**
   * Real-Time Angular Velocity Telemetry Engine & UI Meter
   */
  let lastMeasuredAimAngle = null;
  let lastMeasuredAimTime = 0;
  let smoothedAngularVelocityDeg = 0;
  let smoothedAngularVelocityRad = 0;
  let velocityMeterElem = null;
  let velocityValElem = null;
  let velocityRadElem = null;
  let velocityBarElem = null;
  function updateAngularVelocityMeasurement(now) {
    if (lastMeasuredAimAngle === null || lastMeasuredAimTime === 0) {
      lastMeasuredAimAngle = state.assistedAngle;
      lastMeasuredAimTime = now;
      return;
    }

    const dt = (now - lastMeasuredAimTime) / 1000;
    if (dt > 0.002 && dt < 0.2) {
      const angleDiff = Math.abs(normalizeAngle(state.assistedAngle - lastMeasuredAimAngle));
      const currentRadPerSec = angleDiff / dt;
      const currentDegPerSec = currentRadPerSec * (180 / Math.PI);

      const alpha = Math.min(1.0, dt * 14.0);
      smoothedAngularVelocityRad = smoothedAngularVelocityRad * (1.0 - alpha) + currentRadPerSec * alpha;
      smoothedAngularVelocityDeg = smoothedAngularVelocityDeg * (1.0 - alpha) + currentDegPerSec * alpha;
    } else if (dt >= 0.2) {
      smoothedAngularVelocityRad *= 0.5;
      smoothedAngularVelocityDeg *= 0.5;
    }

    if (smoothedAngularVelocityDeg < 0.8) {
      smoothedAngularVelocityDeg = 0;
      smoothedAngularVelocityRad = 0;
    }

    lastMeasuredAimAngle = state.assistedAngle;
    lastMeasuredAimTime = now;
  }
  function initAngularVelocityMeter() {
    const meter = document.createElement('div');
    meter.id = 'suroi-angular-velocity-meter';
    meter.style.cssText = `
      display: ${config.showAngularVelocityMeter ? 'flex' : 'none'};
      flex-direction: column;
      gap: 5px;
      margin-bottom: 8px;
      background: rgba(15, 23, 42, 0.88);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 8px;
      padding: 8px 12px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
      min-width: 175px;
    `;

    const header = document.createElement('div');
    header.style.cssText = 'display: flex; justify-content: space-between; align-items: baseline;';

    const title = document.createElement('span');
    title.style.cssText = 'font-size: 10px; font-weight: 700; color: #94a3b8; letter-spacing: 0.5px; text-transform: uppercase;';
    title.textContent = 'Angular Velocity';

    const valDeg = document.createElement('span');
    valDeg.style.cssText = 'font-size: 13px; font-weight: 700; color: #38bdf8; font-variant-numeric: tabular-nums;';
    valDeg.textContent = '0 deg/s';

    header.appendChild(title);
    header.appendChild(valDeg);

    const subRow = document.createElement('div');
    subRow.style.cssText = 'display: flex; justify-content: space-between; align-items: center; gap: 8px;';

    const barBg = document.createElement('div');
    barBg.style.cssText = 'flex: 1; height: 4px; background: rgba(51, 65, 85, 0.6); border-radius: 2px; overflow: hidden;';

    const barFill = document.createElement('div');
    barFill.style.cssText = 'height: 100%; width: 0%; background: #38bdf8; border-radius: 2px; transition: width 0.06s ease-out;';
    barBg.appendChild(barFill);

    const valRad = document.createElement('span');
    valRad.style.cssText = 'font-size: 10px; font-weight: 600; color: #64748b; font-variant-numeric: tabular-nums; min-width: 50px; text-align: right;';
    valRad.textContent = '0.0 rad/s';

    subRow.appendChild(barBg);
    subRow.appendChild(valRad);

    meter.appendChild(header);
    meter.appendChild(subRow);

    velocityMeterElem = meter;
    velocityValElem = valDeg;
    velocityRadElem = valRad;
    velocityBarElem = barFill;

    return meter;
  }
  function updateVelocityMeterUI() {
    if (!velocityMeterElem) return;
    if (!config.showAngularVelocityMeter) {
      velocityMeterElem.style.display = 'none';
      return;
    }
    velocityMeterElem.style.display = 'flex';

    const deg = Math.round(smoothedAngularVelocityDeg);
    const rad = smoothedAngularVelocityRad.toFixed(1);

    velocityValElem.textContent = `${deg} deg/s`;
    velocityRadElem.textContent = `${rad} rad/s`;

    const pct = Math.min(100, Math.round((smoothedAngularVelocityDeg / 2000) * 100));
    velocityBarElem.style.width = `${pct}%`;

    if (smoothedAngularVelocityDeg > 1400) {
      velocityValElem.style.color = '#ef4444';
      velocityBarElem.style.background = '#ef4444';
    } else if (smoothedAngularVelocityDeg > 700) {
      velocityValElem.style.color = '#f59e0b';
      velocityBarElem.style.background = '#f59e0b';
    } else {
      velocityValElem.style.color = '#38bdf8';
      velocityBarElem.style.background = '#38bdf8';
    }
  }

  // ==========================================================
  // MODULE: src/ui/autoReload.js
  // ==========================================================
  /**
   * Auto-Reload Engine (Intelligent Ammo & Action Check)
   */
  let lastAutoReloadTime = 0;
  function triggerReloadAction() {
    if (window.GameConsole && typeof window.GameConsole.handleQuery === 'function') {
      try {
        window.GameConsole.handleQuery('reload');
        return true;
      } catch (_) {}
    }

    const activeAmmoBtn = document.getElementById('weapon-clip-ammo');
    if (activeAmmoBtn) {
      try {
        activeAmmoBtn.click();
        return true;
      } catch (_) {}
    }

    return false;
  }
  function checkAutoReload() {
    if (!config.enabled || (!config.autoReload && !config.allAutomatic)) return;

    const player = state.localPlayer;
    if (!player || player.destroyed || player.dead) return;

    const activeItem = player.activeItem;
    if (!activeItem || typeof activeItem.capacity !== 'number' || activeItem.capacity <= 0) {
      return;
    }

    const ammoContainer = document.getElementById('weapon-ammo-container');
    if (ammoContainer && (ammoContainer.offsetParent === null || ammoContainer.style.display === 'none' || ammoContainer.hidden)) {
      return;
    }

    const actionContainer = document.getElementById('action-container');
    if (actionContainer && actionContainer.offsetParent !== null && actionContainer.style.display !== 'none' && !actionContainer.hidden) {
      return;
    }

    const clipCountElem = document.getElementById('weapon-clip-ammo-count');
    if (!clipCountElem) return;

    const clipText = clipCountElem.textContent?.trim();
    if (clipText === undefined || clipText === '') return;
    const clipCount = parseInt(clipText, 10);
    if (isNaN(clipCount)) return;

    const hasExtMags = typeof player.hasPerk === 'function' && player.hasPerk('extended_mags');
    const targetCapacity = hasExtMags ? (activeItem.extendedCapacity || activeItem.capacity) : activeItem.capacity;
    if (clipCount >= targetCapacity) {
      return; // Clip is full
    }

    const reserveElem = document.getElementById('weapon-inventory-ammo');
    if (reserveElem) {
      const reserveText = reserveElem.textContent?.trim() || '';
      const isInfinite = reserveText === '∞';
      const reserveCount = parseInt(reserveText, 10);
      if (!isInfinite && (isNaN(reserveCount) || reserveCount <= 0)) {
        return; // Out of reserve ammo
      }
    }

    if ((state.isMouseDown || state.autoFireActive) && clipCount > 0) {
      return;
    }

    const now = performance.now();
    if (now - lastAutoReloadTime < 800) {
      return;
    }
    lastAutoReloadTime = now;

    triggerReloadAction();
  }

  // ==========================================================
  // MODULE: src/ui/hud.js
  // ==========================================================
  /**
   * Minimalist HUD Control Panel & Drawer (Zero Emojis, Functional Minimalism)
   */
  let pillStatusElem = null;
  let statusDotElem = null;
  let pillDirectionElem = null;
  let pillArrowElem = null;
  let pillDistElem = null;
  let refreshDrawerToggles = null;

  let toastTimer = null;
  function showToast(message) {
    let toast = document.getElementById('suroi-toast-msg');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'suroi-toast-msg';
      toast.style.cssText = `
        position: fixed;
        top: 24px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(15, 23, 42, 0.94);
        backdrop-filter: blur(10px);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        font-weight: 600;
        padding: 8px 18px;
        border-radius: 9999px;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
        z-index: 100002;
        pointer-events: none;
        transition: opacity 0.2s ease, transform 0.2s ease;
        opacity: 0;
      `;
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-6px)';
    }, 1800);
  }
  function updateHudTargetStatus() {
    if (!pillStatusElem) return;
    const count = state.enemies.length;
    const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
    if (meleeApi && meleeApi.isPursuing) {
      pillStatusElem.textContent = 'PURSUING';
    } else if (config.allAutomatic) {
      const modeLbl = state.allAutoModeLabel || 'IDLE';
      pillStatusElem.textContent = `AUTO: ${modeLbl}`;
    } else if (config.fullAssist) {
      if (state.fullAssistFiring) {
        pillStatusElem.textContent = 'FULL: FIRING';
      } else if (state.fullAssistTarget) {
        pillStatusElem.textContent = 'FULL: AIMING';
      } else {
        pillStatusElem.textContent = count > 0 ? `FULL ASSIST (${count})` : 'FULL ASSIST';
      }
    } else if (config.autoFire) {
      if (state.autoFireActive) {
        pillStatusElem.textContent = 'FIRING';
      } else {
        pillStatusElem.textContent = count > 0 ? `AUTO FIRE (${count})` : 'AUTO FIRE';
      }
    } else if (state.hasTarget) {
      pillStatusElem.textContent = state.isAimLocked ? 'LOCKED' : 'SWEEPING';
    } else if (state.isReturningToMouse) {
      pillStatusElem.textContent = 'RETURNING';
    } else if (!config.gunAimAssist) {
      pillStatusElem.textContent = count > 0 ? `GUN OFF (${count})` : 'GUN OFF';
    } else {
      pillStatusElem.textContent = count > 0 ? `ACTIVE (${count})` : 'ACTIVE (0)';
    }

    if (statusDotElem) {
      statusDotElem.style.background = (config.gunAimAssist || config.autoFire || config.fullAssist || config.allAutomatic) ? '#ef4444' : '#64748b';
    }

    // Corner direction indicator pointing to nearest enemy
    if (pillDirectionElem && pillArrowElem && pillDistElem) {
      if (count > 0 && config.showDirectionIndicators) {
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;

        let nearest = state.enemies[0];
        for (let i = 1; i < count; i++) {
          if (state.enemies[i].distFromCenter < nearest.distFromCenter) {
            nearest = state.enemies[i];
          }
        }

        const dx = nearest.screenX - cx;
        const dy = nearest.screenY - cy;
        const angle = Math.atan2(dy, dx);
        const rotDeg = Math.round((angle * 180 / Math.PI) + 90);
        const distMeters = Math.max(1, Math.round(nearest.distFromCenter / 20));

        pillArrowElem.style.transform = `rotate(${rotDeg}deg)`;
        pillDistElem.textContent = `${distMeters}m`;
        pillDirectionElem.style.display = 'inline-flex';
      } else {
        pillDirectionElem.style.display = 'none';
      }
    }
  }
  function initMinimalistHUD() {
    const hudContainer = document.createElement('div');
    hudContainer.id = 'suroi-aim-assist-hud';
    hudContainer.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 10000;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 13px;
      color: #f1f5f9;
      user-select: none;
    `;

    // Pill status trigger button
    const pill = document.createElement('div');
    pill.id = 'suroi-aim-pill';
    pill.style.cssText = `
      display: flex;
      align-items: center;
      gap: 10px;
      background: rgba(15, 23, 42, 0.88);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.12);
      padding: 8px 16px;
      border-radius: 9999px;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
      transition: background 0.2s, border-color 0.2s;
    `;

    const statusDot = document.createElement('div');
    statusDot.style.cssText = `
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: ${config.enabled ? '#ef4444' : '#64748b'};
      transition: background 0.2s;
    `;
    statusDotElem = statusDot;

    const pillLabel = document.createElement('span');
    pillLabel.style.fontWeight = '600';
    pillLabel.textContent = 'FREE FIRE AIM';

    const pillStatus = document.createElement('span');
    pillStatus.style.color = '#94a3b8';
    pillStatus.style.fontSize = '12px';
    pillStatus.textContent = config.enabled ? 'ACTIVE (0)' : 'OFF';
    pillStatusElem = pillStatus;

    // Corner direction indicator badge
    const pillDirection = document.createElement('div');
    pillDirection.id = 'suroi-pill-direction';
    pillDirection.style.cssText = `
      display: none;
      align-items: center;
      gap: 5px;
      padding-left: 8px;
      margin-left: 2px;
      border-left: 1px solid rgba(255, 255, 255, 0.15);
      color: #ef4444;
      font-weight: 600;
      font-size: 11px;
    `;
    pillDirectionElem = pillDirection;

    const arrowIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrowIcon.setAttribute('width', '13');
    arrowIcon.setAttribute('height', '13');
    arrowIcon.setAttribute('viewBox', '0 0 24 24');
    arrowIcon.setAttribute('fill', 'currentColor');
    arrowIcon.style.cssText = `
      transition: transform 0.08s ease-out;
      transform-origin: center center;
      flex-shrink: 0;
    `;
    const arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    arrowPath.setAttribute('d', 'M12 2L4 20l8-4 8 4z');
    arrowIcon.appendChild(arrowPath);
    pillArrowElem = arrowIcon;

    const distLabel = document.createElement('span');
    distLabel.style.fontSize = '11px';
    distLabel.style.color = '#f87171';
    distLabel.textContent = '';
    pillDistElem = distLabel;

    pillDirection.appendChild(arrowIcon);
    pillDirection.appendChild(distLabel);

    pill.appendChild(statusDot);
    pill.appendChild(pillLabel);
    pill.appendChild(pillStatus);
    pill.appendChild(pillDirection);

    // Settings drawer with categorized sections
    const drawer = document.createElement('div');
    drawer.id = 'suroi-aim-drawer';
    drawer.style.cssText = `
      display: none;
      position: absolute;
      bottom: 48px;
      right: 0;
      width: 340px;
      max-height: 480px;
      background: rgba(15, 23, 42, 0.96);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 12px;
      padding: 16px;
      box-shadow: 0 16px 36px rgba(0, 0, 0, 0.5);
      flex-direction: column;
      gap: 12px;
      box-sizing: border-box;
      overflow-y: auto;
    `;

    const drawerHeader = document.createElement('div');
    drawerHeader.style.cssText = `
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    `;

    const drawerTitle = document.createElement('div');
    drawerTitle.style.fontWeight = '700';
    drawerTitle.style.fontSize = '12px';
    drawerTitle.style.letterSpacing = '0.5px';
    drawerTitle.textContent = 'STOLYT SUROI';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Close';
    closeBtn.style.cssText = `
      background: transparent;
      border: none;
      color: #94a3b8;
      cursor: pointer;
      font-size: 11px;
      padding: 3px 6px;
      border-radius: 4px;
    `;
    closeBtn.onclick = () => { drawer.style.display = 'none'; };

    drawerHeader.appendChild(drawerTitle);
    drawerHeader.appendChild(closeBtn);
    drawer.appendChild(drawerHeader);

    // Segmented tab navigation (Guns, Melee, Grenades, General)
    const tabContainer = document.createElement('div');
    tabContainer.style.cssText = `
      display: flex;
      flex-wrap: wrap;
      background: rgba(30, 41, 59, 0.7);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 8px;
      padding: 3px;
      gap: 2px;
    `;

    const tabs = [
      { id: 'guns', label: 'GUNS' },
      { id: 'autofire', label: 'AUTO FIRE' },
      { id: 'fullassist', label: 'FULL ASSIST' },
      { id: 'allauto', label: 'ALL AUTO' },
      { id: 'melee', label: 'MELEE' },
      { id: 'frag', label: 'GRENADES' },
      { id: 'general', label: 'GENERAL' }
    ];

    const tabButtons = {};
    const panels = {};

    const toggleUpdaters = [];

    function createToggle(label, key, moduleType, badgeText, onChange) {
      const row = document.createElement('div');
      row.style.cssText = `
        display: flex;
        justify-content: space-between;
        align-items: center;
      `;

      const lblContainer = document.createElement('div');
      lblContainer.style.cssText = 'display: flex; align-items: center; gap: 6px;';

      const lbl = document.createElement('span');
      lbl.style.fontSize = '12px';
      lbl.style.color = '#cbd5e1';
      lbl.textContent = label;
      lblContainer.appendChild(lbl);

      if (badgeText) {
        const badge = document.createElement('span');
        badge.style.cssText = `
          font-size: 10px;
          font-weight: 700;
          color: #38bdf8;
          background: rgba(56, 189, 248, 0.15);
          border: 1px solid rgba(56, 189, 248, 0.3);
          padding: 1px 5px;
          border-radius: 4px;
        `;
        badge.textContent = badgeText;
        lblContainer.appendChild(badge);
      }

      function getTargetConfig() {
        if (moduleType === 'melee') {
          return window.__SUROI_MELEE_ASSIST_API__?.config;
        }
        if (moduleType === 'frag') {
          return window.__SUROI_FRAG_ASSIST_API__?.config;
        }
        return config;
      }

      function saveTargetConfig() {
        if (moduleType === 'melee') {
          window.__SUROI_MELEE_ASSIST_API__?.saveConfig?.();
        } else if (moduleType === 'frag') {
          window.__SUROI_FRAG_ASSIST_API__?.saveConfig?.();
        } else {
          saveConfig();
        }
      }

      const btn = document.createElement('button');
      btn.style.cssText = `
        color: #ffffff;
        border: none;
        border-radius: 6px;
        padding: 4px 12px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.15s;
      `;

      function updateBtnState() {
        const cfg = getTargetConfig();
        const isVal = cfg ? !!cfg[key] : false;
        btn.textContent = isVal ? 'ENABLED' : 'DISABLED';
        btn.style.background = isVal ? '#ef4444' : '#334155';
      }
      updateBtnState();
      toggleUpdaters.push(updateBtnState);

      btn.onclick = () => {
        const cfg = getTargetConfig();
        if (cfg) {
          if (key === 'gunAimAssist' || key === 'autoFire' || key === 'fullAssist' || key === 'allAutomatic') {
            const turningOffAllAuto = config.allAutomatic && (key !== 'allAutomatic' || cfg[key]);
            // Mutually exclusive modes: turning one on turns the others off
            setCombatMode(cfg[key] ? 'none' : key);
            if (turningOffAllAuto && !config.allAutomatic) {
              disengageAllAutomatic();
            }
          } else {
            cfg[key] = !cfg[key];
          }
          config.enabled = true;
          saveTargetConfig();
          updateBtnState();
          refreshDrawerToggles();
          if (onChange) onChange(cfg[key]);
        }
      };

      row.appendChild(lblContainer);
      row.appendChild(btn);
      return row;
    }

    refreshDrawerToggles = function () {
      for (const updater of toggleUpdaters) {
        try { updater(); } catch (_) {}
      }
    };

    // 1. GUNS PANEL
    const gunsPanel = document.createElement('div');
    gunsPanel.style.cssText = 'display: flex; flex-direction: column; gap: 10px;';
    panels.guns = gunsPanel;

    const weaponInfoRow = document.createElement('div');
    weaponInfoRow.style.cssText = `
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: rgba(30, 41, 59, 0.6);
      padding: 7px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.05);
      font-size: 11px;
    `;
    const weaponLabel = document.createElement('span');
    weaponLabel.style.color = '#94a3b8';
    weaponLabel.textContent = 'Active Weapon';
    const weaponVal = document.createElement('span');
    weaponVal.style.fontWeight = '600';
    weaponVal.style.color = '#38bdf8';
    weaponVal.textContent = `${state.activeWeaponName} (${state.activeWeaponSpeed} u/s)`;

    setInterval(() => {
      weaponVal.textContent = `${state.activeWeaponName} (${state.activeWeaponSpeed} u/s)`;
    }, 500);

    weaponInfoRow.appendChild(weaponLabel);
    weaponInfoRow.appendChild(weaponVal);
    gunsPanel.appendChild(weaponInfoRow);

    gunsPanel.appendChild(createToggle('Master Gun Aim', 'gunAimAssist', 'guns', '[V]', (val) => {
      saveConfig();
      updateHudTargetStatus();
      refreshDrawerToggles();
    }));

    const speedSliderContainer = document.createElement('div');
    speedSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
    speedSliderContainer.style.display = config.naturalVelocityAim ? 'flex' : 'none';

    const speedSliderHeader = document.createElement('div');
    speedSliderHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
    const speedSliderTitle = document.createElement('span');
    speedSliderTitle.textContent = 'Entry Rotation Speed';
    const speedSliderValueDisplay = document.createElement('span');
    speedSliderValueDisplay.style.fontWeight = '600';
    speedSliderValueDisplay.style.color = '#ef4444';
    speedSliderValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;

    speedSliderHeader.appendChild(speedSliderTitle);
    speedSliderHeader.appendChild(speedSliderValueDisplay);

    const speedRangeInput = document.createElement('input');
    speedRangeInput.type = 'range';
    speedRangeInput.min = '5';
    speedRangeInput.max = '80';
    speedRangeInput.step = '1';
    speedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
    speedRangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';

    speedRangeInput.oninput = (e) => {
      const val = parseFloat(e.target.value);
      config.lockAngularVelocity = val;
      config.returnAngularVelocity = val;
      speedSliderValueDisplay.textContent = `${val.toFixed(0)} rad/s`;
      saveConfig();
      refreshDrawerToggles();
    };

    speedSliderContainer.appendChild(speedSliderHeader);
    speedSliderContainer.appendChild(speedRangeInput);

    gunsPanel.appendChild(createToggle('Natural Velocity Aim', 'naturalVelocityAim', 'guns', 'FAST', (val) => {
      speedSliderContainer.style.display = val ? 'flex' : 'none';
    }));
    gunsPanel.appendChild(speedSliderContainer);

    toggleUpdaters.push(() => {
      speedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
      speedSliderValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
      speedSliderContainer.style.display = config.naturalVelocityAim ? 'flex' : 'none';
    });
    gunsPanel.appendChild(createToggle('Angular Velocity Meter', 'showAngularVelocityMeter', 'guns', '', () => {
      updateVelocityMeterUI();
    }));
    gunsPanel.appendChild(createToggle('Weapon Lead Prediction', 'leadPrediction', 'guns'));
    gunsPanel.appendChild(createToggle('Distance-Adaptive Scaling', 'adaptiveRadius', 'guns'));

    // Red zone size slider
    const sliderContainer = document.createElement('div');
    sliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';

    const sliderHeader = document.createElement('div');
    sliderHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
    const sliderTitle = document.createElement('span');
    sliderTitle.textContent = 'Red Zone Size';
    const sliderValueDisplay = document.createElement('span');
    sliderValueDisplay.style.fontWeight = '600';
    sliderValueDisplay.style.color = '#ef4444';
    sliderValueDisplay.textContent = `${(config.zoneScale || 1.5).toFixed(1)}x`;

    sliderHeader.appendChild(sliderTitle);
    sliderHeader.appendChild(sliderValueDisplay);

    const rangeInput = document.createElement('input');
    rangeInput.type = 'range';
    rangeInput.min = '1.0';
    rangeInput.max = '3.0';
    rangeInput.step = '0.1';
    rangeInput.value = (config.zoneScale || 1.5).toString();
    rangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';

    rangeInput.oninput = (e) => {
      const val = parseFloat(e.target.value);
      config.zoneScale = clamp(val, 1.0, 3.0);
      sliderValueDisplay.textContent = `${config.zoneScale.toFixed(1)}x`;
      saveConfig();
    };

    sliderContainer.appendChild(sliderHeader);
    sliderContainer.appendChild(rangeInput);
    gunsPanel.appendChild(sliderContainer);

    gunsPanel.appendChild(createToggle('Red Assist Circle', 'showAssistCircle', 'guns'));
    gunsPanel.appendChild(createToggle('Red Crosshair Indicator', 'showRedCrosshair', 'guns'));
    gunsPanel.appendChild(createToggle('Bullet Trajectory Preview', 'bulletTrajectoryPreview', 'guns'));
    gunsPanel.appendChild(createToggle('Auto Cease-Fire on Obstacle', 'autoCeaseFire', 'guns'));
    gunsPanel.appendChild(createToggle('Ricochet Trickshot Predictor', 'ricochetPrediction', 'guns'));
    gunsPanel.appendChild(createToggle('Auto Reload Weapon', 'autoReload', 'guns'));
    gunsPanel.appendChild(createToggle('Shoot While Reloading', 'shootWhileReloading', 'guns'));

    // 2. AUTO FIRE PANEL
    const autoFirePanel = document.createElement('div');
    autoFirePanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
    panels.autofire = autoFirePanel;

    autoFirePanel.appendChild(createToggle('Master Auto Fire', 'autoFire', 'guns', '[Y]', (val) => {
      showToast(`Auto Fire: ${val ? 'ENABLED (other modes OFF)' : 'DISABLED'} [Y]`);
      saveConfig();
      updateHudTargetStatus();
      refreshDrawerToggles();
    }));

    autoFirePanel.appendChild(createToggle('Shoot While Reloading', 'shootWhileReloading', 'guns'));
    autoFirePanel.appendChild(createToggle('Visual Hit Zone Corridor', 'autoFireShowWedge', 'guns'));

    const autoFireNote = document.createElement('div');
    autoFireNote.style.cssText = `
      background: rgba(30, 41, 59, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 11px;
      color: #94a3b8;
      line-height: 1.4;
    `;
    autoFireNote.textContent = 'Auto-fire triggers when aiming into enemy kinematic hit zone with line-of-sight clearance. Supports shooting during reload to cancel reload animation immediately. Full-auto weapons hold attack; semi-auto, single, shotguns, and snipers rapid-click at 9 CPS. Hotkey: [Y]';
    autoFirePanel.appendChild(autoFireNote);

    // 2b. FULL ASSIST PANEL
    const fullAssistPanel = document.createElement('div');
    fullAssistPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
    panels.fullassist = fullAssistPanel;

    fullAssistPanel.appendChild(createToggle('Master Full Assist', 'fullAssist', 'guns', '[H]', (val) => {
      showToast(`Full Assist: ${val ? 'ENABLED (other modes OFF)' : 'DISABLED'} [H]`);
      saveConfig();
      updateHudTargetStatus();
      refreshDrawerToggles();
    }));

    const faSpeedSliderContainer = document.createElement('div');
    faSpeedSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
    faSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';

    const faSpeedHeader = document.createElement('div');
    faSpeedHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
    const faSpeedTitle = document.createElement('span');
    faSpeedTitle.textContent = 'Rotation Speed';
    const faSpeedValueDisplay = document.createElement('span');
    faSpeedValueDisplay.style.fontWeight = '600';
    faSpeedValueDisplay.style.color = '#ef4444';
    faSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
    faSpeedHeader.appendChild(faSpeedTitle);
    faSpeedHeader.appendChild(faSpeedValueDisplay);

    const faSpeedRangeInput = document.createElement('input');
    faSpeedRangeInput.type = 'range';
    faSpeedRangeInput.min = '5';
    faSpeedRangeInput.max = '80';
    faSpeedRangeInput.step = '1';
    faSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
    faSpeedRangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';
    faSpeedRangeInput.oninput = (e) => {
      const val = parseFloat(e.target.value);
      config.lockAngularVelocity = val;
      config.returnAngularVelocity = val;
      faSpeedValueDisplay.textContent = `${val.toFixed(0)} rad/s`;
      saveConfig();
      refreshDrawerToggles();
    };
    faSpeedSliderContainer.appendChild(faSpeedHeader);
    faSpeedSliderContainer.appendChild(faSpeedRangeInput);

    fullAssistPanel.appendChild(createToggle('Follow Rotation Speed', 'fullAssistFollowRotationSpeed', 'guns', '', (val) => {
      faSpeedSliderContainer.style.display = val ? 'flex' : 'none';
    }));
    fullAssistPanel.appendChild(faSpeedSliderContainer);

    toggleUpdaters.push(() => {
      faSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
      faSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
      faSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';
    });

    fullAssistPanel.appendChild(createToggle('Shoot While Reloading', 'shootWhileReloading', 'guns'));
    fullAssistPanel.appendChild(createToggle('Weapon Lead Prediction', 'leadPrediction', 'guns'));
    fullAssistPanel.appendChild(createToggle('Ricochet Trickshot Predictor', 'ricochetPrediction', 'guns'));

    const fullAssistNote = document.createElement('div');
    fullAssistNote.style.cssText = autoFireNote.style.cssText;
    fullAssistNote.textContent = 'Draws a bullet line from the muzzle to the predicted position of every scanned enemy (green = clear, red = blocked, grey = out of range). Automatically rotates toward a clear target at your Entry Rotation Speed and fires: hold attack for full-auto guns, rapid clicks for snipers/semi-auto. Only one of Aim Assist / Auto Fire / Full Assist can be active at a time. Hotkey: [H]';
    fullAssistPanel.appendChild(fullAssistNote);

    // 2c. ALL AUTOMATIC PANEL
    const allAutoPanel = document.createElement('div');
    allAutoPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
    panels.allauto = allAutoPanel;

    const aaTelemetryRow = document.createElement('div');
    aaTelemetryRow.style.cssText = `
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: rgba(30, 41, 59, 0.6);
      padding: 7px 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.05);
      font-size: 11px;
    `;
    const aaTelemetryLabel = document.createElement('span');
    aaTelemetryLabel.style.color = '#94a3b8';
    aaTelemetryLabel.textContent = 'AI Status';
    const aaTelemetryVal = document.createElement('span');
    aaTelemetryVal.style.fontWeight = '600';
    aaTelemetryVal.style.color = '#38bdf8';
    aaTelemetryVal.textContent = `${state.allAutoModeLabel || 'IDLE'}`;
    setInterval(() => {
      const lbl = state.allAutoModeLabel || 'IDLE';
      const goal = state.allAutoGoalLabel ? ` - ${state.allAutoGoalLabel}` : '';
      aaTelemetryVal.textContent = `${lbl}${goal}`;
    }, 250);
    aaTelemetryRow.appendChild(aaTelemetryLabel);
    aaTelemetryRow.appendChild(aaTelemetryVal);
    allAutoPanel.appendChild(aaTelemetryRow);

    allAutoPanel.appendChild(createToggle('Master All Automatic', 'allAutomatic', 'guns', '[J]', (val) => {
      if (!val) disengageAllAutomatic();
      showToast(`All Automatic: ${val ? 'ENABLED (other modes OFF)' : 'DISABLED'} [J]`);
      saveConfig();
      updateHudTargetStatus();
      refreshDrawerToggles();
    }));

    const aaSpeedSliderContainer = document.createElement('div');
    aaSpeedSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
    aaSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';

    const aaSpeedHeader = document.createElement('div');
    aaSpeedHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
    const aaSpeedTitle = document.createElement('span');
    aaSpeedTitle.textContent = 'Rotation Speed';
    const aaSpeedValueDisplay = document.createElement('span');
    aaSpeedValueDisplay.style.fontWeight = '600';
    aaSpeedValueDisplay.style.color = '#ef4444';
    aaSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
    aaSpeedHeader.appendChild(aaSpeedTitle);
    aaSpeedHeader.appendChild(aaSpeedValueDisplay);

    const aaSpeedRangeInput = document.createElement('input');
    aaSpeedRangeInput.type = 'range';
    aaSpeedRangeInput.min = '5';
    aaSpeedRangeInput.max = '80';
    aaSpeedRangeInput.step = '1';
    aaSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
    aaSpeedRangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';
    aaSpeedRangeInput.oninput = (e) => {
      const val = parseFloat(e.target.value);
      config.lockAngularVelocity = val;
      config.returnAngularVelocity = val;
      aaSpeedValueDisplay.textContent = `${val.toFixed(0)} rad/s`;
      saveConfig();
      refreshDrawerToggles();
    };
    aaSpeedSliderContainer.appendChild(aaSpeedHeader);
    aaSpeedSliderContainer.appendChild(aaSpeedRangeInput);

    allAutoPanel.appendChild(createToggle('Follow Rotation Speed', 'fullAssistFollowRotationSpeed', 'guns', '', (val) => {
      aaSpeedSliderContainer.style.display = val ? 'flex' : 'none';
    }));
    allAutoPanel.appendChild(aaSpeedSliderContainer);

    allAutoPanel.appendChild(createToggle('Retreat & Auto-Heal', 'allAutoHealRetreat', 'guns'));

    const aaRetreatSliderContainer = document.createElement('div');
    aaRetreatSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
    aaRetreatSliderContainer.style.display = config.allAutoHealRetreat ? 'flex' : 'none';

    const aaRetreatHeader = document.createElement('div');
    aaRetreatHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
    const aaRetreatTitle = document.createElement('span');
    aaRetreatTitle.textContent = 'Retreat HP Threshold';
    const aaRetreatValueDisplay = document.createElement('span');
    aaRetreatValueDisplay.style.fontWeight = '600';
    aaRetreatValueDisplay.style.color = '#22c55e';
    aaRetreatValueDisplay.textContent = `${Math.round(config.allAutoRetreatHp || 55)}%`;
    aaRetreatHeader.appendChild(aaRetreatTitle);
    aaRetreatHeader.appendChild(aaRetreatValueDisplay);

    const aaRetreatRangeInput = document.createElement('input');
    aaRetreatRangeInput.type = 'range';
    aaRetreatRangeInput.min = '25';
    aaRetreatRangeInput.max = '80';
    aaRetreatRangeInput.step = '5';
    aaRetreatRangeInput.value = (config.allAutoRetreatHp || 55).toString();
    aaRetreatRangeInput.style.cssText = 'width: 100%; accent-color: #22c55e; cursor: pointer;';
    aaRetreatRangeInput.oninput = (e) => {
      const val = parseFloat(e.target.value);
      config.allAutoRetreatHp = clamp(val, 25, 80);
      aaRetreatValueDisplay.textContent = `${Math.round(config.allAutoRetreatHp)}%`;
      saveConfig();
    };
    aaRetreatSliderContainer.appendChild(aaRetreatHeader);
    aaRetreatSliderContainer.appendChild(aaRetreatRangeInput);
    allAutoPanel.appendChild(aaRetreatSliderContainer);

    toggleUpdaters.push(() => {
      aaSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
      aaSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
      aaSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';
      aaRetreatRangeInput.value = (config.allAutoRetreatHp || 55).toString();
      aaRetreatValueDisplay.textContent = `${Math.round(config.allAutoRetreatHp || 55)}%`;
      aaRetreatSliderContainer.style.display = config.allAutoHealRetreat ? 'flex' : 'none';
    });

    allAutoPanel.appendChild(createToggle('Break Crates & Toilets (Cola)', 'allAutoBreakContainers', 'guns'));
    allAutoPanel.appendChild(createToggle('Hunt & Engage Enemies', 'allAutoHuntEnemies', 'guns'));
    allAutoPanel.appendChild(createToggle('Auto Evade (Bot)', 'allAutoAutoEvade', 'guns', 'EVADE'));
    allAutoPanel.appendChild(createToggle('Gun Only Combat', 'allAutoGunOnly', 'guns', 'GUN', (val) => {
      showToast(val ? 'All Auto: GUN ONLY (Melee <0.5m OFF)' : 'All Auto: Hybrid Combat');
    }));
    allAutoPanel.appendChild(createToggle('AI Path & Target Visuals', 'allAutoShowVisuals', 'guns'));
    allAutoPanel.appendChild(createToggle('Highlight Obstacles & Stairs', 'allAutoShowObstacles', 'guns'));
    allAutoPanel.appendChild(createToggle('Auto Rejoin After Match', 'allAutoAutoRejoin', 'guns'));

    const allAutoNote = document.createElement('div');
    allAutoNote.style.cssText = autoFireNote.style.cssText;
    allAutoNote.textContent = 'Autonomous AI: Decoupled Navigation (0-100 Utility Matrix, Multi-Goal Tour, 2D Grid A*, Stair Router, Auto Evade) + 4-Tier Action Layer (Combat > Heal > Reload > Adrenaline) with <0.5m Melee Override. Hotkey: [J]';
    allAutoPanel.appendChild(allAutoNote);

    // 3. MELEE PANEL
    const meleePanel = document.createElement('div');
    meleePanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
    panels.melee = meleePanel;

    meleePanel.appendChild(createToggle('Target Pursuit Run', 'enabled', 'melee'));
    meleePanel.appendChild(createToggle('Pursuit Target Indicator', 'showIndicator', 'melee'));

    // 3. GRENADES PANEL
    const fragPanel = document.createElement('div');
    fragPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
    panels.frag = fragPanel;

    fragPanel.appendChild(createToggle('Master Grenade Assist', 'enabled', 'frag'));
    fragPanel.appendChild(createToggle('Obstacle Bypass & Penetration', 'penetrateObstacles', 'frag', '[P]'));
    fragPanel.appendChild(createToggle('Airburst Auto-Throw', 'autoThrow', 'frag'));
    fragPanel.appendChild(createToggle('Suicide Prevention', 'suicidePrevention', 'frag'));
    fragPanel.appendChild(createToggle('Trajectory & Blast Circle', 'showTrajectory', 'frag'));
    fragPanel.appendChild(createToggle('Countdown HUD Timer', 'showCountdownHUD', 'frag'));
    fragPanel.appendChild(createToggle('Highlight Enemy Grenades & C4', 'highlightGrenades', 'general'));
    fragPanel.appendChild(createToggle('Grenade Detonation Countdown', 'showGrenadeTimer', 'general'));
    fragPanel.appendChild(createToggle('Explosion Blast Danger Zone', 'showGrenadeBlastRadius', 'general'));

    const fragNote = document.createElement('div');
    fragNote.style.cssText = `
      background: rgba(30, 41, 59, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 11px;
      color: #94a3b8;
      line-height: 1.4;
    `;
    fragNote.textContent = 'Preset >2x throw force, container bypass airburst solver, and real-time obstacle clearance active. Hotkey: [P]';
    fragPanel.appendChild(fragNote);

    // 4. GENERAL PANEL
    const generalPanel = document.createElement('div');
    generalPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
    panels.general = generalPanel;

    const enemySightSubContainer = document.createElement('div');
    enemySightSubContainer.style.cssText = `
      display: ${config.enemyGunSight ? 'flex' : 'none'};
      flex-direction: column;
      gap: 8px;
      padding-left: 12px;
      border-left: 2px solid rgba(251, 146, 60, 0.4);
    `;
    enemySightSubContainer.appendChild(createToggle('Enemy Ricochet Sight', 'enemyGunSightRicochet', 'general'));
    enemySightSubContainer.appendChild(createToggle('Auto Evade (Manual)', 'autoEvade', 'general', 'NON-BOT'));

    generalPanel.appendChild(createToggle('Enemy Gun Sight', 'enemyGunSight', 'general', 'CORE', (val) => {
      enemySightSubContainer.style.display = val ? 'flex' : 'none';
    }));
    generalPanel.appendChild(enemySightSubContainer);

    toggleUpdaters.push(() => {
      enemySightSubContainer.style.display = config.enemyGunSight ? 'flex' : 'none';
    });

    generalPanel.appendChild(createToggle('Enemy Direction Indicator', 'showDirectionIndicators', 'general'));
    generalPanel.appendChild(createToggle('Damage Dealt Bar (10s Reset)', 'showEnemyHealth', 'general'));
    generalPanel.appendChild(createToggle('Floating Damage Text', 'showFloatingDamage', 'general'));
    generalPanel.appendChild(createToggle('Highlight Grenades & C4', 'highlightGrenades', 'general'));
    generalPanel.appendChild(createToggle('Grenade Countdown Timer', 'showGrenadeTimer', 'general'));
    generalPanel.appendChild(createToggle('Grenade Blast Radius Zone', 'showGrenadeBlastRadius', 'general'));
    generalPanel.appendChild(createToggle('Bunker Glitch Alert [B]', 'showBunkerGlitchZone', 'general'));
    generalPanel.appendChild(createToggle('Show Players on Map (Radar)', 'showMapRadar', 'general'));
    generalPanel.appendChild(createToggle('Angular Velocity Meter', 'showAngularVelocityMeter', 'general', '', () => {
      updateVelocityMeterUI();
    }));
    generalPanel.appendChild(createToggle('Auto Loot (no weapons)', 'autoLoot', 'general'));
    generalPanel.appendChild(createToggle('  Loot Ammo', 'autoLootAmmo', 'general'));
    generalPanel.appendChild(createToggle('  Loot Healing / Supplies', 'autoLootHealing', 'general'));
    generalPanel.appendChild(createToggle('  Loot Grenades', 'autoLootThrowables', 'general'));
    generalPanel.appendChild(createToggle('  Loot Armor / Pack (Higher Lv)', 'autoLootArmor', 'general'));
    generalPanel.appendChild(createToggle('Target Dummies / Bots', 'targetDummies', 'general'));
    generalPanel.appendChild(createToggle('Target Teammates (Demo)', 'targetTeammates', 'general'));

    function switchTab(targetId) {
      tabs.forEach(t => {
        const btn = tabButtons[t.id];
        const panel = panels[t.id];
        const isActive = t.id === targetId;
        btn.style.background = isActive ? '#ef4444' : 'transparent';
        btn.style.color = isActive ? '#ffffff' : '#94a3b8';
        btn.style.fontWeight = isActive ? '700' : '500';
        panel.style.display = isActive ? 'flex' : 'none';
      });
      refreshDrawerToggles();
    }

    tabs.forEach(t => {
      const btn = document.createElement('button');
      btn.textContent = t.label;
      btn.style.cssText = `
        flex: 1 0 auto;
        min-width: 62px;
        text-align: center;
        font-size: 10px;
        font-weight: ${t.id === 'guns' ? '700' : '500'};
        padding: 5px 4px;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        background: ${t.id === 'guns' ? '#ef4444' : 'transparent'};
        color: ${t.id === 'guns' ? '#ffffff' : '#94a3b8'};
        transition: background 0.15s, color 0.15s;
      `;
      btn.onclick = () => switchTab(t.id);
      tabButtons[t.id] = btn;
      tabContainer.appendChild(btn);
    });

    drawer.appendChild(tabContainer);
    drawer.appendChild(gunsPanel);
    drawer.appendChild(autoFirePanel);
    drawer.appendChild(fullAssistPanel);
    drawer.appendChild(allAutoPanel);
    drawer.appendChild(meleePanel);
    drawer.appendChild(fragPanel);
    drawer.appendChild(generalPanel);

    pill.onclick = () => {
      const isHidden = drawer.style.display === 'none';
      drawer.style.display = isHidden ? 'flex' : 'none';
      if (isHidden) {
        refreshDrawerToggles();
      }
    };

    hudContainer.appendChild(drawer);
    hudContainer.appendChild(initAngularVelocityMeter());
    hudContainer.appendChild(pill);
    document.body.appendChild(hudContainer);
  }

  // ==========================================================
  // MODULE: src/ui/hotkeys.js
  // ==========================================================
  /**
   * @file hotkeys.js
   * @description Input event listeners for mouse, keyboard movement, toggles, and mobile joysticks.
   */
  function initInputListeners() {
    // Continuously track mouse cursor position and measure human angular velocity
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.__suroiAssistSynthetic) return;
        const now = performance.now();
        // Real user movement (>= 2px) pauses Full Assist so the user regains control
        if (Math.hypot(e.clientX - state.mouseX, e.clientY - state.mouseY) >= 2) {
          state.lastUserMouseMoveTime = now;
        }
        state.mouseX = e.clientX;
        state.mouseY = e.clientY;
        state.isAiming = true;

        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        const rawAngle = Math.atan2(e.clientY - cy, e.clientX - cx);

        if (state.lastPointerAngleTime > 0) {
          const dt = (now - state.lastPointerAngleTime) / 1000;
          if (dt > 0.001 && dt < 0.15) {
            const diff = normalizeAngle(rawAngle - state.lastPointerAngle);
            let instOmega = Math.abs(diff) / dt;
            instOmega = Math.min(instOmega, 48.0);
            const alpha = Math.min(1.0, dt * 18.0);
            state.humanAngularVelocity = state.humanAngularVelocity * (1.0 - alpha) + instOmega * alpha;
          }
        }
        state.lastPointerAngle = rawAngle;
        state.lastPointerAngleTime = now;

        resolveDecisiveHoverAutoAim();
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.__suroiAssistSynthetic) return;
        if (e.button === 0) {
          state.isMouseDown = true;
        }
        state.mouseX = e.clientX;
        state.mouseY = e.clientY;
        state.isAiming = true;
        resolveDecisiveHoverAutoAim();
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.__suroiAssistSynthetic) return;
        if (e.button === 0) {
          state.isMouseDown = false;
        }
        checkAutoReload();
        resolveDecisiveHoverAutoAim();
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'pointercancel',
      () => {
        state.isMouseDown = false;
        resolveDecisiveHoverAutoAim();
      },
      { passive: true }
    );

    // WASD and Arrow key tracking + 'V' key for Gun Aim Assist toggle
    window.addEventListener(
      'keydown',
      (e) => {
        const dir = isMovementKey(e);
        if (dir) {
          movementKeys[dir] = true;
          state.lastUserKeyMoveTime = performance.now();
        }

        // Toggle Gun Aim Assist with key 'V'
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) {
          return;
        }
        // Swap between Gun Aim Assist and Auto Fire with key 'Y' (Mutual Exclusion)
        if (e.key === 'y' || e.key === 'Y' || e.code === 'KeyY') {
          if (config.allAutomatic) disengageAllAutomatic();
          if (config.autoFire) {
            setCombatMode('gunAimAssist');
            showToast('Mode: AIM ASSIST (Auto Fire OFF) [Y]');
          } else {
            setCombatMode('autoFire');
            showToast('Mode: AUTO FIRE (Aim Assist OFF) [Y]');
          }
          config.enabled = true;
          saveConfig();
          updateHudTargetStatus();
          if (typeof refreshDrawerToggles === 'function') {
            refreshDrawerToggles();
          }
        }

        // Toggle Gun Aim Assist with key 'V'
        if (e.key === 'v' || e.key === 'V' || e.code === 'KeyV') {
          if (config.allAutomatic) disengageAllAutomatic();
          setCombatMode(config.gunAimAssist ? 'none' : 'gunAimAssist');
          saveConfig();
          updateHudTargetStatus();
          showToast(`Gun Aim Assist: ${config.gunAimAssist ? 'ENABLED' : 'DISABLED'} [V]`);
          if (typeof refreshDrawerToggles === 'function') {
            refreshDrawerToggles();
          }
        }

        // Toggle Full Assist (auto aim + rotate + fire) with key 'H'
        if (e.key === 'h' || e.key === 'H' || e.code === 'KeyH') {
          if (config.allAutomatic) disengageAllAutomatic();
          setCombatMode(config.fullAssist ? 'none' : 'fullAssist');
          saveConfig();
          updateHudTargetStatus();
          showToast(`Full Assist: ${config.fullAssist ? 'ENABLED' : 'DISABLED'} [H]`);
          if (typeof refreshDrawerToggles === 'function') {
            refreshDrawerToggles();
          }
        }

        // Toggle All Automatic (autonomous gameplay AI) with key 'J'
        if (e.key === 'j' || e.key === 'J' || e.code === 'KeyJ') {
          const nextOn = !config.allAutomatic;
          setCombatMode(nextOn ? 'allAutomatic' : 'none');
          if (!nextOn) disengageAllAutomatic();
          saveConfig();
          updateHudTargetStatus();
          showToast(`All Automatic: ${config.allAutomatic ? 'ENABLED' : 'DISABLED'} [J]`);
          if (typeof refreshDrawerToggles === 'function') {
            refreshDrawerToggles();
          }
        }

        // Toggle Bunker Glitch Warning Zone with key 'B'
        if (e.key === 'b' || e.key === 'B' || e.code === 'KeyB') {
          config.showBunkerGlitchZone = !config.showBunkerGlitchZone;
          saveConfig();
          showToast(`Bunker Glitch Alert: ${config.showBunkerGlitchZone ? 'ENABLED' : 'DISABLED'} [B]`);
          if (typeof refreshDrawerToggles === 'function') {
            refreshDrawerToggles();
          }
        }
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'keyup',
      (e) => {
        const dir = isMovementKey(e);
        if (dir) movementKeys[dir] = false;
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'blur',
      () => {
        state.isMouseDown = false;
        movementKeys.up = false;
        movementKeys.down = false;
        movementKeys.left = false;
        movementKeys.right = false;
      },
      { passive: true }
    );

    // Mobile joystick support
    const joyInterval = setInterval(() => {
      const rightJoy = document.getElementById('right-joystick-container');
      if (rightJoy) {
        clearInterval(joyInterval);
        rightJoy.addEventListener('touchmove', () => { state.isAiming = true; }, { passive: true });
        rightJoy.addEventListener('touchend', () => { state.isAiming = false; }, { passive: true });
      }
    }, 500);
  }

  // ==========================================================
  // MODULE: src/scanner.js
  // ==========================================================
  /**
   * @file scanner.js
   * @description Scene scanner and entity detection: identifies local player, enemy players,
   * computes lead positions via ballistic intercept solver, and populates state.enemies.
   */
  function scanGameEntities() {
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

  // ==========================================================
  // MODULE: src/index.js
  // ==========================================================
  /**
   * @file index.js
   * @description Application entry point: initializes HUD, canvas, input listeners,
   * runs the 60fps/144fps animation loop, and exposes window.__SUROI_AIM_ASSIST_API__.
   */

  function animationLoop() {
    const now = performance.now();
    try {
      scanGameEntities();
      updateEnemyGunSightsAndAutoEvade();
      updateRicochetPrediction();
      updateFullAssistTargeting();
      updateAllAutomaticTargeting();
      resolveDecisiveHoverAutoAim();
      updateFullAssistFiring();
      updateAllAutomaticActions();
      updateEmoteModule();
      applyManualAutoEvade();
      updateBulletTrajectoryAndObstruction();
      updateAutoFire();
      updateAutoLoot();
      renderVisuals();
      updateMapRadar();
      checkAutoReload();
      updateHudTargetStatus();
      updateAngularVelocityMeasurement(now);
      updateVelocityMeterUI();
    } catch (err) {
      console.error('[SUROI EXTENSION] Error in animationLoop:', err);
    }
    requestAnimationFrame(animationLoop);
  }
  function init() {
    initInputListeners();
    initOverlayCanvas();
    initMinimalistHUD();
    requestAnimationFrame(animationLoop);

    // Expose API for modular extensions (e.g. suroi_frag_assist.js, suroi_melee_assist.js)
    window.__SUROI_AIM_ASSIST_API__ = {
      state,
      config,
      saveConfig,
      playerRegistry,
      obstacleRegistry,
      getObstacles: () => Array.from(obstacleRegistry),
      getEntityKey,
      isMeleeWeapon,
      isThrowableItem,
      getPlayerWorldPosition,
      getLocalPlayerVelocity,
      updateEntityVelocity,
      setNativeContainerRotation,
      syncSuroiInputManagerRotation
    };
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})();
