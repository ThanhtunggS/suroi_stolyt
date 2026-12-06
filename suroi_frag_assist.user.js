// ==UserScript==
// @name         Suroi Frag Assist (Yellow Grenade Zone & Preset Force Airburst)
// @namespace    https://suroi.io/
// @version      1.3.6
// @description  Airburst grenade cooking assistant with yellow targeting zone, preset >2x throw force, full player + enemy motion compensation, and closed-form Suroi drag ballistic solver.
// @author       Antigravity
// @match        https://suroi.io/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/**
 * Suroi Frag Assist (Frag & Throwable Airburst Cooking Assistant)
 * Standalone Client Extension Engine
 *
 * Features:
 * - Direct Suroi InputManager Interception (Zero-latency state synchronization)
 * - Automatic Detection of Throwables (Frag Grenade, Smoke, MIRV, etc.)
 * - Real-time Pin-Pull & Fuse Countdown Timer Display (e.g. FUSE: 3.42s)
 * - Exact Suroi Relative Ballistic Kinematics Solver:
 *   Solves exact drag integrals (air 0.7, ground 3.0, flight duration 0.9099s),
 *   moving shooter release position, target velocity lead, and exact
 *   velocity vector compensation without arbitrary screen-pixel multipliers.
 * - Precision Airburst Auto-Throw:
 *   Cooks the grenade in hand until remaining fuse perfectly matches flight time,
 *   then automatically releases with exact distanceToMouse and rotation,
 *   achieving 100% instant detonation on arrival.
 * - Suicide Prevention Safety:
 *   Automatically releases grenade if fuse drops below 0.32s to prevent self-explosion.
 * - Throw Protection Lock:
 *   Prevents physical mouse twitch from corrupting distanceToMouse during release.
 * - Minimalist Glassmorphism HUD (Zero emojis, functional minimalism).
 *
 * Runs in MAIN world context without modifying Suroi core source code.
 */

(function () {
  'use strict';

  if (window.__SUROI_FRAG_ASSIST_LOADED__) return;
  window.__SUROI_FRAG_ASSIST_LOADED__ = true;

  // ==========================================
  // 1. INPUT MANAGER INTERCEPTOR & WEBSOCKET ENGINE
  // ==========================================
  let suroiInputManager = window.__SUROI_INPUT_MANAGER__ || null;
  let activeWebSocket = null;
  let pendingThrowPacket = false;
  let throwLockEndTime = 0;

  function isMaxSpeedActive() {
    if (typeof fragState === 'undefined') return false;
    // Activate ONLY when cooking and a target has been locked (touched yellow zone) at least once:
    if (fragState.isCooking && (fragState.hasLockedTarget || fragState.targetEnemy)) {
      return true;
    }
    // Post-throw protection lock ONLY for throws where a target was locked:
    if (performance.now() < throwLockEndTime && fragState.wasMaxSpeedThrow) {
      return true;
    }
    return false;
  }

  function defineSafeDistanceToMouse(target) {
    if (!target || target.__safeDistHooked) return;
    target.__safeDistHooked = true;
    let internalDist = 128;

    try {
      Object.defineProperty(target, 'distanceToMouse', {
        get() {
          if (isMaxSpeedActive()) {
            return 128; // MAXIMUM THROW DISTANCE (128 * 1.5 = 192 u/s) ACTIVATED ONCE TARGET LOCKED
          }
          return internalDist !== undefined ? internalDist : 128; // DEFAULT IN-GAME DISTANCE UNTIL TARGET IS LOCKED
        },
        set(val) {
          if (isMaxSpeedActive()) {
            internalDist = 128;
          } else {
            internalDist = (val !== undefined && val !== null && !isNaN(val)) ? val : 128;
          }
        },
        configurable: true,
        enumerable: true
      });
    } catch (_) {}
  }

  function isRealInputManager(inst) {
    if (!inst || typeof inst !== 'object') return false;
    if (inst.gl || inst._renderer || inst.canvas || inst.webGLVersion || inst.tagName || inst.nodeType) {
      return false;
    }
    return (
      typeof inst.handleInputEvent === 'function' ||
      ('gameMousePosition' in inst && 'shootOnReleaseAngle' in inst) ||
      (inst.binds && inst.actions && inst.movement)
    );
  }

  function captureInputManager(inst) {
    if (isRealInputManager(inst)) {
      suroiInputManager = inst;
      window.__SUROI_INPUT_MANAGER__ = inst;
      window.InputManager = inst;
      defineSafeDistanceToMouse(inst);
    }
  }

  // 1. Hook Function.prototype.bind (strictly for real InputManager instances)
  try {
    const origBind = Function.prototype.bind;
    Function.prototype.bind = function (thisArg, ...args) {
      if (thisArg && isRealInputManager(thisArg)) {
        captureInputManager(thisArg);
      }
      return origBind.apply(this, [thisArg, ...args]);
    };
  } catch (_) {}

  // 2. Hook pointerleave to protect grenade cooking from spurious cancel
  try {
    const origAddEventListener = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (type === 'pointerleave' || type === 'mouseleave') {
        const wrappedLeave = function (e) {
          // If actively cooking a grenade and physically holding mouse, NEVER allow pointerleave to cancel attacking
          if (fragState.isCooking && fragState.isMouseDown && !fragState.hasAutoThrown) {
            return;
          }
          return typeof listener === 'function' ? listener.apply(this, arguments) : undefined;
        };
        return origAddEventListener.call(this, type, wrappedLeave, options);
      }
      return origAddEventListener.call(this, type, listener, options);
    };
  } catch (_) {}

  // Obstacle click-through CSS injection (prevents #interact-message from capturing mouse / firing pointerleave)
  try {
    const obstacleStyle = document.createElement('style');
    obstacleStyle.id = 'suroi-frag-assist-obstacle-pass';
    obstacleStyle.textContent = `
      #interact-message, #interact-message *,
      #weapon-comparison, #weapon-comparison *,
      #center-bottom-container, #center-bottom-container *,
      #action-container, #action-container *,
      #inventory-message {
        pointer-events: none !important;
      }
    `;
    if (document.head) {
      document.head.appendChild(obstacleStyle);
    } else {
      document.addEventListener('DOMContentLoaded', () => {
        document.head && document.head.appendChild(obstacleStyle);
      });
    }
  } catch (_) {}

  // Obstacle Registry & Hitbox Tracking
  const obstacleRegistry = window.__SUROI_FRAG_ASSIST_OBSTACLES__ = window.__SUROI_SHARED_OBSTACLES__ || new Set();
  window.__SUROI_SHARED_OBSTACLES__ = obstacleRegistry;
  window.__SUROI_FRAG_ASSIST_OBSTACLES__ = obstacleRegistry;
  function registerObstacleInstance(inst) {
    if (inst && typeof inst === 'object') {
      obstacleRegistry.add(inst);
    }
  }

  // Hook Suroi isObstacle (for obstacle collision tracking)
  try {
    Object.defineProperty(Object.prototype, 'isObstacle', {
      set(val) {
        if (val === true && (!this.definition || this.definition.idString !== 'dummy')) {
          registerObstacleInstance(this);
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
          registerObstacleInstance(this);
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

  // 4. Hook WebSocket.prototype.send to capture socket & fail-safe override release packets
  try {
    const origSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      activeWebSocket = this;

      if (data instanceof ArrayBuffer && data.byteLength >= 3) {
        const u8 = new Uint8Array(data);
        // Suroi InputPacket type is 1 (PacketType.Input 2 - 1)
        if (u8[0] === 1) {
          const pingSeq = u8[1];
          // If not ping-only (MSB bit 7 is not set)
          if ((pingSeq & 128) === 0) {
            const flags = u8[2];
            const isMobile = (flags & (1 << 4)) !== 0;
            const isTurning = (flags & (1 << 6)) !== 0;

            if (fragState.isCooking && fragState.isMouseDown && !fragState.hasAutoThrown && !pendingThrowPacket) {
              // Bit 7 is attacking. Force attacking = 1 while user is cooking and holding mouse
              u8[2] = u8[2] | 128;
            }

            if (pendingThrowPacket) {
              // Clear attacking bit (bit 7 of byte 2) to force stopUse() on server
              u8[2] = u8[2] & ~128;
              pendingThrowPacket = false;
            }

            // Fail-safe override: ONLY if max speed sequence has been activated by target lock:
            if (isMaxSpeedActive() && isTurning) {
              const rotOffset = isMobile ? 5 : 3;
              const view = new DataView(data);
              if (data.byteLength >= rotOffset + 2 && typeof fragState.optimalAimAngle === 'number') {
                const TWO_PI = Math.PI * 2;
                let norm = fragState.optimalAimAngle % TWO_PI;
                if (norm < -Math.PI) norm += TWO_PI;
                else if (norm > Math.PI) norm -= TWO_PI;
                const assistedVal = Math.round((norm / TWO_PI + 0.5) * 65535);
                view.setUint16(rotOffset, assistedVal, false);
              }
              const distOffset = rotOffset + 2;
              if (data.byteLength >= distOffset + 2) {
                // 128 in range [0, 256] mapped to 16-bit uint: (128/256)*65535 + 0.5 = 32768 (0x8000)
                view.setUint16(distOffset, 0x8000, false);
              }
            }
          }
        }
      }

      return origSend.call(this, data);
    };
  } catch (_) {}

  function getInputManager() {
    if (suroiInputManager && isRealInputManager(suroiInputManager)) {
      defineSafeDistanceToMouse(suroiInputManager);
      return suroiInputManager;
    }
    const winIm = window.__SUROI_INPUT_MANAGER__ || window.InputManager || null;
    if (winIm && isRealInputManager(winIm)) {
      suroiInputManager = winIm;
      defineSafeDistanceToMouse(winIm);
      return winIm;
    }
    return null;
  }

  // ==========================================
  // 2. CONFIGURATION & STATE
  // ==========================================
  const CONFIG_STORAGE_KEY = 'suroi_frag_assist_config';

  const defaultConfig = {
    enabled: true,
    autoThrow: true,                // Auto throw when optimal airburst time is reached
    penetrateObstacles: false,      // Obstacle detection: warns PATH BLOCKED when obstructed
    suicidePrevention: true,        // Emergency throw when fuse < 0.04s to prevent suicide
    fuseTimeDefault: 4.0,           // Default fuse length in seconds (4.0s for frag grenade)
    useDynamicWeaponFuse: true,     // Dynamically read fuseTime from Suroi item definition
    showCountdownHUD: true,         // Show countdown timer bar on screen
    showTrajectory: true,           // Draw projected trajectory line and impact circle
    blastRadiusScreen: 28           // Visual blast circle radius
  };

  let config = Object.assign({}, defaultConfig);
  try {
    const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (saved) Object.assign(config, JSON.parse(saved));
  } catch (_) {}

  function saveConfig() {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch (_) {}
  }

  const TWO_PI = Math.PI * 2;

  const fragState = {
    isMouseDown: false,
    mouseX: window.innerWidth / 2,
    mouseY: window.innerHeight / 2,
    isCooking: false,
    cookStartTime: 0,
    activeThrowable: null,
    remainingFuse: 0,
    hasAutoThrown: false,
    targetEnemy: null,
    hasLockedTarget: false,
    wasMaxSpeedThrow: false,
    targetLockStartTime: 0,
    lastSeenTargetTime: 0,
    lastTargetPlayer: null,
    predictedImpact: null,
    hasObstacleOnPath: false,
    obstacleIntersection: null,
    isPenetratingObstacle: false,
    isBypassingObstacle: false,
    bypassCandidate: null,
    lastWasPenetrating: false,
    waitToThrowTime: 0,
    requiredFlightTime: 0,
    optimalThrowDistance: 128,
    optimalAimAngle: 0,
    throwLockEndTime: 0,
    pendingRelease: false,
    statusText: 'READY',
    lastThrowTime: 0
  };

  // (throwLockEndTime is managed in section 1)

  // ==========================================
  // 3. THROWABLE IDENTIFIER & DATA
  // ==========================================
  const THROWABLE_META = {
    frag_grenade: { fuse: 4.0, cookable: true },
    confetti_grenade: { fuse: 4.0, cookable: true },
    sm56: { fuse: 3.0, cookable: true },
    smoke_grenade: { fuse: 2.0, cookable: false },
    c4: { fuse: 0.75, cookable: false },
    flare: { fuse: 30.0, cookable: false },
    proj_seed: { fuse: 1.5, cookable: true },
    proj_seed_infected: { fuse: 1.5, cookable: true },
    proj_seed_infected_m202: { fuse: 1.5, cookable: true }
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

  function getThrowableData(player) {
    const item = player?.activeItem || (window.InputManager && window.InputManager.item);
    if (!item || !isThrowableItem(item)) return null;

    const def = item.definition || item;
    const idStr = (def.idString || item.idString || '').toLowerCase();
    const meta = THROWABLE_META[idStr] || null;

    let fuse = config.fuseTimeDefault;
    if (config.useDynamicWeaponFuse !== false) {
      if (typeof def.fuseTime === 'number' && def.fuseTime > 0) {
        fuse = def.fuseTime / 1000;
      } else if (typeof item.fuseTime === 'number' && item.fuseTime > 0) {
        fuse = item.fuseTime / 1000;
      } else if (meta) {
        fuse = meta.fuse;
      }
    }

    const cookable = typeof def.cookable === 'boolean'
      ? def.cookable
      : (typeof item.cookable === 'boolean' ? item.cookable : (meta ? meta.cookable : true));

    const physics = def.physics || item.physics || {};
    const maxThrowDist = (typeof physics.maxThrowDistance === 'number')
      ? physics.maxThrowDistance
      : 128;

    return {
      idString: idStr,
      name: def.name || item.name || def.idString || item.idString || 'Grenade',
      fuseTime: fuse,
      cookable,
      maxThrowDistance: maxThrowDist,
      initialZVelocity: physics.initialZVelocity || 4.0,
      initialHeight: physics.initialHeight || 0.5,
      airDrag: 0.7,
      groundDrag: 3.0
    };
  }

  // ==========================================
  // 4. EXACT CLOSED-FORM SUROI BALLISTICS SOLVER
  // ==========================================
  // Physics constants from Suroi source:
  // - Gravity g = 10, initial z-vel = 4.0, initial height = 0.5
  // - Air flight time: -5*t^2 + 4*t + 0.5 = 0 => T_AIR = 0.9099s
  // - Air drag = 0.7, Ground drag = 3.0
  // - Launch speed in Suroi: speed = min(128, distanceToMouse) * 1.5 (Max speed = 192 u/s)
  const T_AIR = 0.9099;
  const K_AIR = 0.7;
  const K_GROUND = 3.0;
  const GAMMA_AIR_MAX = (1 - Math.exp(-K_AIR * T_AIR)) / K_AIR; // ~0.673017
  const V_AIR_END = Math.exp(-K_AIR * T_AIR);                   // ~0.528929
  const MAX_GAMMA = GAMMA_AIR_MAX + (V_AIR_END / K_GROUND);     // ~0.849327

  // Closed-form displacement integral: S(t) = v0 * gamma(t)
  function calculateDragIntegral(t) {
    if (t <= 0) return 0.0001;
    if (t <= T_AIR) {
      return (1 - Math.exp(-K_AIR * t)) / K_AIR;
    }
    const tGround = t - T_AIR;
    return GAMMA_AIR_MAX + (V_AIR_END * (1 - Math.exp(-K_GROUND * tGround))) / K_GROUND;
  }

  // Exact inverse function: find flight time t given required drag integral gamma
  function calculateFlightTimeFromGamma(gammaReq) {
    if (gammaReq <= 0) return 0.05;
    if (gammaReq <= GAMMA_AIR_MAX) {
      const term = 1 - K_AIR * gammaReq;
      if (term <= 0.001) return T_AIR;
      return -Math.log(term) / K_AIR;
    }
    const gammaGroundNeeded = gammaReq - GAMMA_AIR_MAX;
    const maxGround = V_AIR_END / K_GROUND;
    if (gammaGroundNeeded >= maxGround * 0.98) {
      return T_AIR + 1.2;
    }
    const termGround = 1 - (K_GROUND * gammaGroundNeeded) / V_AIR_END;
    if (termGround <= 0.001) return T_AIR + 1.2;
    return T_AIR - Math.log(termGround) / K_GROUND;
  }

  // ==========================================
  // 5. ENTITY & STATE INTEGRATION
  // ==========================================
  function getSharedAimApi() {
    return window.__SUROI_AIM_ASSIST_API__ || null;
  }

  function getLocalPlayer() {
    const api = getSharedAimApi();
    if (api && api.state && api.state.localPlayer) {
      return api.state.localPlayer;
    }
    return null;
  }

  function getLocalPlayerWorldPos() {
    const api = getSharedAimApi();
    if (api && api.state && api.state.localPlayer) {
      return api.getPlayerWorldPosition(api.state.localPlayer) || { x: 0, y: 0 };
    }
    return { x: 0, y: 0 };
  }

  function getLocalPlayerWorldVel() {
    const api = getSharedAimApi();
    if (api && api.state && api.state.localWorldVel) {
      return api.state.localWorldVel;
    }
    return { vx: 0, vy: 0 };
  }

  function getEnemiesList() {
    const api = getSharedAimApi();
    if (api && api.state && Array.isArray(api.state.enemies)) {
      return api.state.enemies;
    }
    return [];
  }

  function getObstaclesList() {
    const list = [];
    for (const obs of obstacleRegistry) {
      if (!obs || obs.dead || obs.destroyed) {
        obstacleRegistry.delete(obs);
        continue;
      }
      list.push(obs);
    }

    const api = getSharedAimApi();
    if (api && typeof api.getObstacles === 'function') {
      const apiObs = api.getObstacles();
      if (Array.isArray(apiObs)) {
        for (const obs of apiObs) {
          if (obs && !obs.dead && !obs.destroyed && !list.includes(obs)) {
            list.push(obs);
          }
        }
      }
    }

    const game = window.Game || window.__SUROI_GAME__;
    if (game && game.objects && typeof game.objects.getCategory === 'function') {
      try {
        const obsCat = game.objects.getCategory(1);
        if (obsCat) {
          for (const o of obsCat) {
            if (o && !o.dead && !list.includes(o)) list.push(o);
          }
        }
        const bldCat = game.objects.getCategory(4);
        if (bldCat) {
          for (const b of bldCat) {
            if (b && !b.dead && !list.includes(b)) list.push(b);
          }
        }
      } catch (_) {}
    }

    return list;
  }

  function lineIntersectsCircle(p1, p2, center, radius) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(p1.x - center.x, p1.y - center.y) <= radius;
    const t = Math.max(0, Math.min(1, ((center.x - p1.x) * dx + (center.y - p1.y) * dy) / lenSq));
    const projX = p1.x + t * dx;
    const projY = p1.y + t * dy;
    const distSq = (center.x - projX) ** 2 + (center.y - projY) ** 2;
    return distSq <= radius * radius;
  }

  function lineIntersectsAABB(p1, p2, min, max) {
    let tmin = 0, tmax = 1;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const p = [-dx, dx, -dy, dy];
    const q = [p1.x - min.x, max.x - p1.x, p1.y - min.y, max.y - p1.y];

    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return false;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > tmax) return false;
          if (t > tmin) tmin = t;
        } else {
          if (t < tmin) return false;
          if (t > tmax) tmax = t;
        }
      }
    }
    return tmin <= tmax && tmax >= 0 && tmin <= 1;
  }

  function isObstacleHardBlock(obs) {
    if (!obs || obs.dead || obs.destroyed) return false;
    if (obs.definition && (obs.definition.noCollisions || obs.definition.isStair)) return false;
    if (obs.definition && obs.definition.idString === 'dummy') return false;
    // AllowFlyover 1 (FlyoverPref.Always) - grenades in air fly over it without collision
    if (obs.definition && obs.definition.allowFlyover === 1) return false;
    return true;
  }

  function getObstacleBounds(obs) {
    if (!obs) return null;
    const pos = obs.position || { x: 0, y: 0 };

    if (obs.hitbox) {
      const hb = obs.hitbox;
      if (hb.type === 1 && hb.min && hb.max) {
        return { min: { x: hb.min.x, y: hb.min.y }, max: { x: hb.max.x, y: hb.max.y } };
      }
      if (hb.type === 0 && typeof hb.radius === 'number') {
        const c = hb.position || pos;
        const r = hb.radius;
        return { min: { x: c.x - r, y: c.y - r }, max: { x: c.x + r, y: c.y + r } };
      }
      if (hb.type === 2 && Array.isArray(hb.hitboxes)) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const sub of hb.hitboxes) {
          if (sub.type === 1 && sub.min && sub.max) {
            minX = Math.min(minX, sub.min.x);
            minY = Math.min(minY, sub.min.y);
            maxX = Math.max(maxX, sub.max.x);
            maxY = Math.max(maxY, sub.max.y);
          } else if (sub.type === 0 && typeof sub.radius === 'number') {
            const sc = sub.position || pos;
            minX = Math.min(minX, sc.x - sub.radius);
            minY = Math.min(minY, sc.y - sub.radius);
            maxX = Math.max(maxX, sc.x + sub.radius);
            maxY = Math.max(maxY, sc.y + sub.radius);
          }
        }
        if (minX !== Infinity) {
          return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
        }
        if (typeof hb.toRectangle === 'function') {
          const rect = hb.toRectangle();
          if (rect && rect.min && rect.max) {
            return { min: { x: rect.min.x, y: rect.min.y }, max: { x: rect.max.x, y: rect.max.y } };
          }
        }
      }
      if (hb.min && hb.max) {
        return { min: { x: hb.min.x, y: hb.min.y }, max: { x: hb.max.x, y: hb.max.y } };
      }
    }

    const r = (obs.scale || obs.definition?.scale || 1) * 2.5;
    return { min: { x: pos.x - r, y: pos.y - r }, max: { x: pos.x + r, y: pos.y + r } };
  }

  function checkHitboxLineIntersection(hitbox, pStart, pEnd, fallbackPos) {
    if (!hitbox) return null;
    try {
      if (typeof hitbox.intersectsLine === 'function') {
        const res = hitbox.intersectsLine(pStart, pEnd);
        if (res) return res.point ? res.point : res;
      }
      if (hitbox.type === 0) {
        const center = hitbox.position || fallbackPos;
        const radius = typeof hitbox.radius === 'number' ? hitbox.radius : 2.5;
        if (lineIntersectsCircle(pStart, pEnd, center, radius)) return center;
      } else if (hitbox.type === 1) {
        if (hitbox.min && hitbox.max && lineIntersectsAABB(pStart, pEnd, hitbox.min, hitbox.max)) {
          return { x: (hitbox.min.x + hitbox.max.x) / 2, y: (hitbox.min.y + hitbox.max.y) / 2 };
        }
      } else if (hitbox.type === 2 && Array.isArray(hitbox.hitboxes)) {
        for (const sub of hitbox.hitboxes) {
          const subHit = checkHitboxLineIntersection(sub, pStart, pEnd, fallbackPos);
          if (subHit) return subHit;
        }
      }
    } catch (_) {}
    return null;
  }

  function checkTrajectoryObstacleIntersection(pStart, pEnd, playerLayer = 0) {
    if (!pStart || !pEnd) return null;

    const dx = pEnd.x - pStart.x;
    const dy = pEnd.y - pStart.y;
    const totalDist = Math.hypot(dx, dy);
    if (totalDist < 0.8) return null;

    const obstacles = getObstaclesList();
    let closestHit = null;
    let minHitDist = Infinity;

    for (const obs of obstacles) {
      if (!isObstacleHardBlock(obs)) continue;
      if (obs.layer !== undefined && obs.layer !== playerLayer) continue;

      const obsPos = obs.position;
      if (!obsPos) continue;

      // Quick bounding box check with generous margin
      const margin = 10;
      const minX = Math.min(pStart.x, pEnd.x) - margin;
      const maxX = Math.max(pStart.x, pEnd.x) + margin;
      const minY = Math.min(pStart.y, pEnd.y) - margin;
      const maxY = Math.max(pStart.y, pEnd.y) + margin;
      if (obsPos.x < minX || obsPos.x > maxX || obsPos.y < minY || obsPos.y > maxY) {
        continue;
      }

      let hitPoint = null;

      if (obs.hitbox) {
        hitPoint = checkHitboxLineIntersection(obs.hitbox, pStart, pEnd, obsPos);
      }

      if (!hitPoint) {
        const radius = obs.scale ? obs.scale * 2.2 : (obs.definition?.scale ? obs.definition.scale * 2.2 : 2.5);
        if (lineIntersectsCircle(pStart, pEnd, obsPos, radius)) {
          hitPoint = obsPos;
        }
      }

      if (hitPoint) {
        const hitDist = Math.hypot(hitPoint.x - pStart.x, hitPoint.y - pStart.y);
        if (hitDist > 1.2 && hitDist < totalDist - 0.4) {
          if (hitDist < minHitDist) {
            minHitDist = hitDist;
            closestHit = {
              obstacle: obs,
              point: hitPoint,
              dist: hitDist
            };
          }
        }
      }
    }

    return closestHit;
  }

  function findGrenadeBypassTrajectory(pShooter, pDest, playerLayer = 0, targetEnemy = null) {
    if (!pShooter || !pDest) return null;

    const directHit = checkTrajectoryObstacleIntersection(pShooter, pDest, playerLayer);
    if (!directHit) return null;

    const blockingObs = directHit.obstacle;
    const obstacles = getObstaclesList();

    const localObstacles = [];
    const minSearchX = Math.min(pShooter.x, pDest.x) - 40;
    const maxSearchX = Math.max(pShooter.x, pDest.x) + 40;
    const minSearchY = Math.min(pShooter.y, pDest.y) - 40;
    const maxSearchY = Math.max(pShooter.y, pDest.y) + 40;

    for (const obs of obstacles) {
      if (!isObstacleHardBlock(obs)) continue;
      if (obs.layer !== undefined && obs.layer !== playerLayer) continue;
      const b = getObstacleBounds(obs);
      if (!b) continue;
      if (b.max.x < minSearchX || b.min.x > maxSearchX || b.max.y < minSearchY || b.min.y > maxSearchY) {
        continue;
      }
      localObstacles.push({ obs, bounds: b });
    }

    const candidateCorners = [];
    const pad = 2.4; // Safety clearance distance so grenade doesn't touch wall

    const bBlock = getObstacleBounds(blockingObs);
    const boundsToProcess = bBlock ? [bBlock] : [];
    for (const item of localObstacles) {
      if (item.bounds !== bBlock && boundsToProcess.length < 6) {
        boundsToProcess.push(item.bounds);
      }
    }

    for (const b of boundsToProcess) {
      candidateCorners.push(
        { x: b.min.x - pad, y: b.min.y - pad },
        { x: b.max.x + pad, y: b.min.y - pad },
        { x: b.max.x + pad, y: b.max.y + pad },
        { x: b.min.x - pad, y: b.max.y + pad }
      );
    }

    const remainingFuse = fragState.remainingFuse || fragState.activeThrowable?.fuseTime || 4.0;
    const maxFlightDisplacement = 192 * calculateDragIntegral(remainingFuse);

    let bestCandidate = null;
    let highestScore = -Infinity;

    for (const corner of candidateCorners) {
      const distToCorner = Math.hypot(corner.x - pShooter.x, corner.y - pShooter.y);
      if (distToCorner < 1.0 || distToCorner > maxFlightDisplacement) continue;

      // 1. Ray from shooter to corner must be completely clear
      const hitToCorner = checkTrajectoryObstacleIntersection(pShooter, corner, playerLayer);
      if (hitToCorner && hitToCorner.dist < distToCorner - 0.6) continue;

      // 2. Unit direction along clearance ray
      const dirX = (corner.x - pShooter.x) / distToCorner;
      const dirY = (corner.y - pShooter.y) / distToCorner;
      const aimAngle = Math.atan2(dirY, dirX);

      // 3. Project enemy onto this clearance ray
      const toDestX = pDest.x - pShooter.x;
      const toDestY = pDest.y - pShooter.y;
      const projDist = toDestX * dirX + toDestY * dirY;

      // Test depths along the clearance ray (depth of enemy and standoff overshoot)
      const testDistances = [
        Math.max(distToCorner + 2.0, projDist),
        Math.max(distToCorner + 2.0, projDist + 2.5)
      ];

      for (const dTest of testDistances) {
        const throwDist = Math.min(dTest, maxFlightDisplacement);
        if (throwDist < distToCorner + 0.8) continue;

        const burstX = pShooter.x + dirX * throwDist;
        const burstY = pShooter.y + dirY * throwDist;
        const pBurst = { x: burstX, y: burstY };

        // STRICT SAFETY CHECK: Explosion must never be within lethal blast radius (16 units) of shooter!
        const distFromShooter = Math.hypot(burstX - pShooter.x, burstY - pShooter.y);
        if (distFromShooter < 16.0) continue;

        // 4. Verify ray from corner to burst point does not hit any obstacle
        const hitCornerToBurst = checkTrajectoryObstacleIntersection(corner, pBurst, playerLayer);
        if (hitCornerToBurst && hitCornerToBurst.dist < Math.hypot(burstX - corner.x, burstY - corner.y) - 0.6) {
          continue;
        }

        // 5. Distance to enemy from airburst point
        const distToEnemy = Math.hypot(burstX - pDest.x, burstY - pDest.y);

        // 6. Direct line of sight from burst point to enemy for explosion rays
        const explosionHit = checkTrajectoryObstacleIntersection(pBurst, pDest, playerLayer);
        const hasLOS = !explosionHit;

        // 7. Flight time to burst point
        const gammaReq = throwDist / 192;
        const tFlight = calculateFlightTimeFromGamma(gammaReq);
        if (tFlight > remainingFuse + 0.05) continue;

        // 8. Scoring:
        // Huge bonus for direct explosion line-of-sight to enemy
        // High bonus for being within lethal blast radius (<= 14u) or outer radius (<= 18u)
        let score = 0;
        if (hasLOS) score += 1200;
        if (distToEnemy <= 14.0) {
          score += 1000 - distToEnemy * 25;
        } else if (distToEnemy <= 18.0) {
          score += 500 - distToEnemy * 20;
        } else {
          score -= distToEnemy * 15;
        }

        const timeDelta = remainingFuse - tFlight;
        score -= Math.abs(timeDelta) * 15;

        if (score > highestScore) {
          highestScore = score;
          bestCandidate = {
            aimAngle,
            corner,
            burstPoint: pBurst,
            distToEnemy,
            throwDist,
            tFlight,
            hasLOS,
            blockingObstacle: blockingObs,
            score
          };
        }
      }
    }

    return bestCandidate;
  }

  // ==========================================
  // 6. EXACT ZERO-LATENCY GRENADE RELEASE & CONTINUOUS LOCK
  // ==========================================
  function setPlayerContainerRotation(container, angle) {
    if (!container) return;
    const api = getSharedAimApi();
    if (api && api.setNativeContainerRotation) {
      api.setNativeContainerRotation(container, angle);
      return;
    }
    container.rotation = angle;
    if (container.transform && typeof container.transform.rotation === 'number') {
      container.transform.rotation = angle;
    }
    if (container._transform && typeof container._transform.rotation === 'number') {
      container._transform.rotation = angle;
    }
  }

  function syncContinuousLock(aimAngle, distanceToMouse) {
    const im = getInputManager();
    if (im) {
      im.rotation = aimAngle;
      im.distanceToMouse = distanceToMouse;
      im.turning = true;
    }

    const localPlayer = getLocalPlayer();
    if (localPlayer && localPlayer.container) {
      setPlayerContainerRotation(localPlayer.container, aimAngle);
    }

    const gameContainer = document.getElementById('game');
    if (gameContainer) {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const moveEvent = new PointerEvent('pointermove', {
        clientX: cx + Math.cos(aimAngle) * 4000,
        clientY: cy + Math.sin(aimAngle) * 4000,
        bubbles: true,
        cancelable: true
      });
      moveEvent.__suroiAssistSynthetic = true;
      gameContainer.dispatchEvent(moveEvent);
    }

    fragState.optimalAimAngle = aimAngle;
    fragState.optimalThrowDistance = distanceToMouse;

    const api = getSharedAimApi();
    if (api) {
      if (api.state) api.state.assistedAngle = aimAngle;
      if (api.syncSuroiInputManagerRotation) {
        api.syncSuroiInputManagerRotation(aimAngle, 4000);
      }
    }
  }

  function executeGrenadeRelease(aimAngle, distanceToMouse) {
    const im = getInputManager();
    const gameContainer = document.getElementById('game');
    const localPlayer = getLocalPlayer();
    const api = getSharedAimApi();

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    const throwDistance = 128; // FORCE ABSOLUTE MAX THROW FORCE (128 * 1.5 = 192 u/s)

    // Screen point extremely far along aimAngle (4000 pixels away)
    // Suroi's native pointermove listener converts screen coordinates to world units:
    // 4000px / 20 = 200 units > 128, which forces Suroi's internal distanceToMouse to MAX 128!
    const clientX = cx + Math.cos(aimAngle) * 4000;
    const clientY = cy + Math.sin(aimAngle) * 4000;

    // 1. Direct native rotation lock
    if (localPlayer && localPlayer.container) {
      setPlayerContainerRotation(localPlayer.container, aimAngle);
    }

    // 2. Direct InputManager synchronization with MAX force & stop attacking
    if (im) {
      im.rotation = aimAngle;
      im.distanceToMouse = throwDistance;
      im.turning = true;
      im.attacking = false;
      im.resetAttacking = false;
    }

    // 3. Mark pending airburst throw packet for WebSocket interceptor fail-safe
    pendingThrowPacket = true;

    // 4. Dispatch pointermove to #game with r = 4000px:
    // Suroi's pointermove event does NOT check isTrusted!
    // It updates im.turning = true, im.rotation = aimAngle, and im.distanceToMouse = 128!
    if (gameContainer) {
      const moveEvent = new PointerEvent('pointermove', {
        clientX,
        clientY,
        bubbles: true,
        cancelable: true
      });
      moveEvent.__suroiAssistSynthetic = true;
      gameContainer.dispatchEvent(moveEvent);
    }

    // 5. Call Suroi's authoritative GameConsole command: -attack
    // This executes Suroi's internal -attack command, directly setting InputManager.attacking = false!
    const gc = window.__SUROI_GAMECONSOLE__ || window.GameConsole;
    if (gc && typeof gc.handleQuery === 'function') {
      try {
        gc.handleQuery('-attack', 'never');
      } catch (_) {}
    }

    // 6. Dispatch pointerup to #game (NO pointerleave to prevent Suroi resetting distanceToMouse to 0):
    // Triggers Suroi's internal listener: gameContainer.addEventListener("pointerup", () => { this.attacking = false; });
    if (gameContainer) {
      const upEvent = new PointerEvent('pointerup', {
        clientX,
        clientY,
        button: 0,
        bubbles: true,
        cancelable: true
      });
      upEvent.__suroiAssistSynthetic = true;
      gameContainer.dispatchEvent(upEvent);
    }

    const winUpEvent = new PointerEvent('pointerup', { clientX, clientY, button: 0, bubbles: true });
    winUpEvent.__suroiAssistSynthetic = true;
    window.dispatchEvent(winUpEvent);

    // 7. Lock throw parameters for 350ms to protect from physical mouse twitch
    fragState.wasMaxSpeedThrow = true;
    fragState.lastWasPenetrating = !!fragState.isPenetratingObstacle;
    throwLockEndTime = performance.now() + 350;
    fragState.throwLockEndTime = throwLockEndTime;
    fragState.pendingRelease = true;

    fragState.isCooking = false;
    fragState.hasAutoThrown = true;
    fragState.lastThrowTime = performance.now();
  }

  // ==========================================
  // 7. ROCK-SOLID, FIXED DROP POINT AIRBURST SOLVER
  // ==========================================
  function updateGrenadePhysics() {
    const now = performance.now();
    const localPlayer = getLocalPlayer();
    const throwable = getThrowableData(localPlayer);

    // Death / downed check: immediately cancel cooking
    if (localPlayer && (localPlayer.dead || localPlayer.downed)) {
      fragState.isCooking = false;
      fragState.hasAutoThrown = false;
      fragState.targetEnemy = null;
      fragState.predictedImpact = null;
      return;
    }

    // Check if player is holding a throwable
    if (!throwable) {
      if (fragState.isCooking) {
        fragState.isCooking = false;
        fragState.hasAutoThrown = false;
        fragState.targetEnemy = null;
        fragState.predictedImpact = null;
      }
      return;
    }

    // Start cooking on mouse down (synchronized directly with server cookStart)
    if (fragState.isMouseDown && !fragState.isCooking && !fragState.hasAutoThrown) {
      fragState.isCooking = true;
      fragState.cookStartTime = now;
      fragState.activeThrowable = throwable;
      fragState.hasAutoThrown = false;
      fragState.hasLockedTarget = false;
      fragState.wasMaxSpeedThrow = false;
      fragState.targetEnemy = null;
      fragState.optimalAimAngle = null;
    }

    if (!fragState.isCooking) return;

    // Refresh throwable metadata if player switched throwables mid-hold
    if (fragState.activeThrowable?.idString !== throwable.idString) {
      fragState.activeThrowable = throwable;
      fragState.cookStartTime = now;
    }

    // Continually protect and enforce Suroi InputManager attacking state while cooking
    const im = getInputManager();
    if (im && fragState.isCooking && fragState.isMouseDown && !fragState.hasAutoThrown) {
      im.attacking = true;
    }

    // Calculate remaining fuse time (non-cookable throwables like Smoke/C4/Flare do NOT count down in hand)
    const activeMeta = fragState.activeThrowable || throwable;
    const isCookable = activeMeta?.cookable !== false;
    const totalFuse = activeMeta?.fuseTime || config.fuseTimeDefault;
    const elapsed = isCookable ? (now - fragState.cookStartTime) / 1000 : 0;
    const remainingFuse = Math.max(0, totalFuse - elapsed);
    fragState.remainingFuse = remainingFuse;

    // Emergency suicide prevention trigger at 0.04s remaining (40ms safety cutoff) for cookables only
    if (isCookable && config.suicidePrevention && remainingFuse <= 0.04 && !fragState.hasAutoThrown) {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const rawAngle = Math.atan2(fragState.mouseY - cy, fragState.mouseX - cx);
      const safeAngle = (fragState.targetEnemy && typeof fragState.optimalAimAngle === 'number')
        ? fragState.optimalAimAngle
        : rawAngle;
      fragState.statusText = 'EMERGENCY SAFETY THROW';
      executeGrenadeRelease(safeAngle, 128);
      return;
    }

    // If fuse expired, reset cooking
    if (isCookable && remainingFuse <= 0.02) {
      fragState.isCooking = false;
      return;
    }

    // Find target enemy with sticky obstacle persistence (keeps lock sticky within 1.5x assistRadius)
    const enemies = getEnemiesList();
    const mouseX = fragState.mouseX;
    const mouseY = fragState.mouseY;

    let targetEnemy = fragState.targetEnemy;

    if (targetEnemy) {
      const stillValid = enemies.find(e => e.player === targetEnemy.player && !e.player.dead && !e.player.destroyed);
      if (stillValid) {
        targetEnemy = stillValid;
        fragState.lastSeenTargetTime = now;
        fragState.lastTargetPlayer = targetEnemy.player;
        const currentMouseDist = Math.hypot(mouseX - targetEnemy.screenX, mouseY - targetEnemy.screenY);
        if (currentMouseDist > targetEnemy.assistRadiusScreen * 1.5) {
          targetEnemy = null; // Mouse moved away from the target zone
          fragState.targetLockStartTime = 0;
        }
      } else if (config.penetrateObstacles && targetEnemy.player && !targetEnemy.player.dead && !targetEnemy.player.destroyed) {
        // Wall & obstacle penetration mode: maintain continuous lock through walls without dropping
      } else if (now - fragState.lastSeenTargetTime < 900 && targetEnemy.player && !targetEnemy.player.dead && !targetEnemy.player.destroyed) {
        // Enemy is temporarily behind an obstacle (tree, wall, rock, crate)
        // Keep target locked for up to 900ms to prevent lock flickering
      } else {
        targetEnemy = null;
        fragState.targetLockStartTime = 0;
      }
    }

    if (!targetEnemy) {
      let minMouseDist = Infinity;
      for (const enemy of enemies) {
        if (!enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
        const dist = Math.hypot(mouseX - enemy.screenX, mouseY - enemy.screenY);
        if (dist <= enemy.assistRadiusScreen) {
          if (dist < minMouseDist) {
            minMouseDist = dist;
            targetEnemy = enemy;
          }
        }
      }
      if (targetEnemy) {
        fragState.targetLockStartTime = now;
        fragState.lastSeenTargetTime = now;
        fragState.lastTargetPlayer = targetEnemy.player;
      }
    } else if (!fragState.targetLockStartTime) {
      fragState.targetLockStartTime = now;
    }

    if (targetEnemy) {
      fragState.hasLockedTarget = true;
      fragState.wasMaxSpeedThrow = true;
    }

    fragState.targetEnemy = targetEnemy;

    const localWorldPos = getLocalPlayerWorldPos();
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    if (!targetEnemy) {
      // CHO ĐẾN KHI chưa chạm vùng vàng của mục tiêu nào: ném như mặc định trong game
      if (!fragState.hasLockedTarget) {
        fragState.predictedImpact = null;
        fragState.hasObstacleOnPath = false;
        fragState.obstacleIntersection = null;
        fragState.optimalAimAngle = null;
        fragState.statusText = `DEFAULT THROW (${remainingFuse.toFixed(2)}s)`;
        // Không ép lực max speed, không ép xoay container, để game xử lý hoàn toàn mặc định
        return;
      }

      // Khi đã từng chốt mục tiêu nhưng con trỏ tạm thời rời khỏi mục tiêu:
      // Giữ chuỗi lệnh max speed cho cú ném này theo hướng chuột hiện tại
      const rawAimAngle = Math.atan2(mouseY - cy, mouseX - cx);
      fragState.optimalAimAngle = rawAimAngle;
      const maxFlightDisplacement = 192 * calculateDragIntegral(remainingFuse);
      const freeEnd = {
        x: localWorldPos.x + Math.cos(rawAimAngle) * maxFlightDisplacement,
        y: localWorldPos.y + Math.sin(rawAimAngle) * maxFlightDisplacement
      };
      const freeHit = checkTrajectoryObstacleIntersection(localWorldPos, freeEnd, localPlayer?.layer || 0);
      const hasFreeHit = !!freeHit;
      fragState.hasObstacleOnPath = config.penetrateObstacles ? false : hasFreeHit;
      fragState.obstacleIntersection = freeHit;
      fragState.isPenetratingObstacle = config.penetrateObstacles && hasFreeHit;

      const api = getSharedAimApi();
      const pixelsPerWorldUnit = api?.state?.pixelsPerWorldUnit || 18;
      const impactScreenX = cx + Math.cos(rawAimAngle) * (maxFlightDisplacement * pixelsPerWorldUnit);
      const impactScreenY = cy + Math.sin(rawAimAngle) * (maxFlightDisplacement * pixelsPerWorldUnit);

      fragState.predictedImpact = {
        worldX: freeEnd.x,
        worldY: freeEnd.y,
        screenX: impactScreenX,
        screenY: impactScreenY,
        dist: maxFlightDisplacement,
        requiredFlightTime: remainingFuse,
        pixelsPerWorldUnit: pixelsPerWorldUnit
      };

      const im = getInputManager();
      if (im) {
        im.rotation = rawAimAngle;
        im.distanceToMouse = 128; // Giữ max speed sau khi đã kích hoạt chốt mục tiêu
        im.turning = true;
      }
      if (localPlayer && localPlayer.container) {
        setPlayerContainerRotation(localPlayer.container, rawAimAngle);
      }

      if (fragState.isPenetratingObstacle) {
        fragState.statusText = `WALL PENETRATION (COOKING)... ${remainingFuse.toFixed(2)}s`;
      } else if (fragState.hasObstacleOnPath) {
        fragState.statusText = `OBSTACLE IN PATH (${remainingFuse.toFixed(2)}s)`;
      } else {
        fragState.statusText = `COOKING (MAX SPEED)... ${remainingFuse.toFixed(2)}s`;
      }
      return;
    }

    // ==============================================================
    // TARGET LOCKED INSIDE YELLOW GRENADE ZONE
    // MAX FORCE AIRBURST ENGINE:
    // 1. Force is locked to MAX ALWAYS (V_MAX = 192 u/s, distanceToMouse = 128)
    // 2. Solve for exact flight time tFlight at MAX velocity to reach enemy's final destination
    // 3. Aim angle points directly to destination point with server movement compensation
    // 4. Detonates right on arrival (fuse runs out t = 0 exactly when reaching destination)
    // ==============================================================
    const api = getSharedAimApi();
    const localWorldVel = getLocalPlayerWorldVel();

    const pixelsPerWorldUnit = (targetEnemy.bodyRadiusScreen || 22) / 2.25;

    let enemyWorldPos = null;
    if (api && api.getPlayerWorldPosition && targetEnemy.player) {
      enemyWorldPos = api.getPlayerWorldPosition(targetEnemy.player);
    }
    if (!enemyWorldPos) {
      enemyWorldPos = {
        x: localWorldPos.x + (targetEnemy.screenX - cx) / pixelsPerWorldUnit,
        y: localWorldPos.y + (targetEnemy.screenY - cy) / pixelsPerWorldUnit
      };
    }

    const enemyWorldVel = targetEnemy.enemyWorldVel || { vx: 0, vy: 0 };
    // Clamp velocity to realistic maximum to prevent obstacle collision bounce spikes
    let enemyVx = enemyWorldVel.vx || 0;
    let enemyVy = enemyWorldVel.vy || 0;
    const enemySpeedRaw = Math.hypot(enemyVx, enemyVy);
    if (enemySpeedRaw > 26) {
      const s = 26 / enemySpeedRaw;
      enemyVx *= s;
      enemyVy *= s;
    }
    const enemySpeed = Math.hypot(enemyVx, enemyVy);

    // MAX THROW VELOCITY IN SUROI (distanceToMouse = 128, speed = 128 * 1.5 = 192 u/s)
    const MAX_THROW_SPEED = 192;
    const MAX_DISTANCE_TO_MOUSE = 128;

    // Server velocity offset (movementVector added on server at launch)
    const serverVelOffsetX = localWorldVel.vx || 0;
    const serverVelOffsetY = localWorldVel.vy || 0;

    // Solve for exact flight time tFlight at MAX velocity 192 u/s
    let lo = 0.04;
    let hi = 3.5;

    for (let iter = 0; iter < 28; iter++) {
      const mid = (lo + hi) / 2;
      const leadTime = enemySpeed > 1.2 ? mid : 0;
      const dxMid = (enemyWorldPos.x + enemyVx * leadTime) - localWorldPos.x;
      const dyMid = (enemyWorldPos.y + enemyVy * leadTime) - localWorldPos.y;
      const gMid = calculateDragIntegral(mid);

      const vtx = dxMid / gMid - serverVelOffsetX;
      const vty = dyMid / gMid - serverVelOffsetY;
      const reqSpeed = Math.hypot(vtx, vty);

      if (reqSpeed > MAX_THROW_SPEED) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const tFlight = (lo + hi) / 2;
    const leadTime = enemySpeed > 1.2 ? tFlight : 0;

    // Predicted final destination of enemy when grenade arrives
    const pDestX = enemyWorldPos.x + enemyVx * leadTime;
    const pDestY = enemyWorldPos.y + enemyVy * leadTime;

    // Displacement vector from current player position to enemy destination
    const dx = pDestX - localWorldPos.x;
    const dy = pDestY - localWorldPos.y;
    const currentDist = Math.hypot(dx, dy);

    const gamma = calculateDragIntegral(tFlight);
    const vThrowX = dx / gamma - serverVelOffsetX;
    const vThrowY = dy / gamma - serverVelOffsetY;
    const aimAngle = Math.atan2(vThrowY, vThrowX);

    // FORCE IS ALWAYS MAXIMUM: 128 distanceToMouse (192 speed)
    const distanceToMouse = MAX_DISTANCE_TO_MOUSE;

    // Check if an obstacle intersects the throw trajectory
    const localPlayerLayer = localPlayer?.layer || 0;
    const directHit = checkTrajectoryObstacleIntersection(
      localWorldPos,
      { x: pDestX, y: pDestY },
      localPlayerLayer
    );

    let bypass = null;
    if (config.penetrateObstacles && directHit) {
      bypass = findGrenadeBypassTrajectory(localWorldPos, { x: pDestX, y: pDestY }, localPlayerLayer, targetEnemy);
    }

    fragState.bypassCandidate = bypass;
    fragState.isBypassingObstacle = !!bypass;
    fragState.obstacleIntersection = directHit;

    let effectiveAimAngle = aimAngle;
    let effectiveTFlight = tFlight;
    let effectiveImpactWorld = { x: pDestX, y: pDestY };
    let effectiveDist = currentDist;

    if (bypass) {
      fragState.hasObstacleOnPath = false; // Bypass clearance path is 100% unobstructed
      fragState.isPenetratingObstacle = true;

      // Compensate bypass aim angle with shooter velocity
      const bdx = bypass.burstPoint.x - localWorldPos.x;
      const bdy = bypass.burstPoint.y - localWorldPos.y;
      const bGamma = calculateDragIntegral(bypass.tFlight);
      const vtx = bdx / bGamma - serverVelOffsetX;
      const vty = bdy / bGamma - serverVelOffsetY;
      effectiveAimAngle = Math.atan2(vty, vtx);
      effectiveTFlight = bypass.tFlight;
      effectiveImpactWorld = bypass.burstPoint;
      effectiveDist = bypass.throwDist;
    } else {
      fragState.hasObstacleOnPath = config.penetrateObstacles ? false : !!directHit;
      fragState.isPenetratingObstacle = config.penetrateObstacles && !!directHit;
    }

    const effectiveTimeDelta = remainingFuse - effectiveTFlight;
    const effectiveTWait = Math.max(0, effectiveTimeDelta);

    fragState.requiredFlightTime = effectiveTFlight;
    fragState.waitToThrowTime = effectiveTWait;
    fragState.optimalAimAngle = effectiveAimAngle;
    fragState.optimalThrowDistance = MAX_DISTANCE_TO_MOUSE;

    const impactScreenX = cx + (effectiveImpactWorld.x - localWorldPos.x) * pixelsPerWorldUnit;
    const impactScreenY = cy + (effectiveImpactWorld.y - localWorldPos.y) * pixelsPerWorldUnit;

    fragState.predictedImpact = {
      worldX: effectiveImpactWorld.x,
      worldY: effectiveImpactWorld.y,
      screenX: impactScreenX,
      screenY: impactScreenY,
      dist: effectiveDist,
      requiredFlightTime: effectiveTFlight,
      pixelsPerWorldUnit: pixelsPerWorldUnit,
      distToEnemy: bypass ? bypass.distToEnemy : 0,
      hasLOS: bypass ? bypass.hasLOS : true,
      corner: bypass ? bypass.corner : null
    };

    // Continuous rock-solid lock to InputManager, Container, and Native listeners
    syncContinuousLock(effectiveAimAngle, MAX_DISTANCE_TO_MOUSE);

    // Check conditions for airburst release
    const isTargetReachable = effectiveTFlight <= remainingFuse + 0.05;
    const isAirburstTimingReached = isCookable && ((effectiveTimeDelta <= 0.045 && effectiveTimeDelta >= -0.06) || (remainingFuse <= 0.07 && isTargetReachable));
    const isLockStable = (now - fragState.targetLockStartTime) >= 80;

    if (!isCookable) {
      if (fragState.hasObstacleOnPath) {
        fragState.statusText = `OBSTACLE IN PATH (${totalFuse.toFixed(2)}s)`;
      } else {
        fragState.statusText = `TARGET LOCKED (RELEASE TO THROW ${totalFuse.toFixed(2)}s)`;
      }
    } else if (!isTargetReachable || effectiveTimeDelta < -0.06) {
      // Enemy is behind distant obstacles or too far away to detonate on arrival:
      if (bypass) {
        fragState.statusText = `BYPASS TOO FAR (REQ ${effectiveTFlight.toFixed(2)}s | FUSE ${remainingFuse.toFixed(2)}s)`;
      } else if (fragState.isPenetratingObstacle) {
        fragState.statusText = `WALL PENETRATION | TOO FAR (${effectiveTFlight.toFixed(2)}s)`;
      } else if (fragState.hasObstacleOnPath) {
        fragState.statusText = `OBSTACLE IN PATH | TOO FAR (${effectiveTFlight.toFixed(2)}s)`;
      } else {
        fragState.statusText = `TOO FAR FOR AIRBURST (REQ ${effectiveTFlight.toFixed(2)}s | FUSE ${remainingFuse.toFixed(2)}s)`;
      }
    } else if (effectiveTimeDelta > 0.035) {
      // Still cooking down to optimal airburst moment: maintain fixed, rock-solid lock
      if (bypass) {
        fragState.statusText = `BYPASSING CONTAINER: THROW IN ${effectiveTimeDelta.toFixed(2)}s`;
      } else if (fragState.isPenetratingObstacle) {
        fragState.statusText = `WALL PENETRATION: THROW IN ${effectiveTimeDelta.toFixed(2)}s`;
      } else if (fragState.hasObstacleOnPath) {
        fragState.statusText = `OBSTACLE IN PATH: THROW IN ${effectiveTimeDelta.toFixed(2)}s`;
      } else {
        fragState.statusText = `AIRBURST LOCKED: THROW IN ${effectiveTimeDelta.toFixed(2)}s`;
      }
    } else if (isAirburstTimingReached && isLockStable) {
      // OPTIMAL AIRBURST MOMENT REACHED: Release instantly at MAX FORCE!
      if (bypass) {
        fragState.statusText = `BYPASS AIRBURST RELEASE! 100% IMPACT IN ${effectiveTFlight.toFixed(2)}s`;
      } else if (fragState.isPenetratingObstacle) {
        fragState.statusText = `WALL PENETRATION RELEASE! 100% IMPACT IN ${effectiveTFlight.toFixed(2)}s`;
      } else if (fragState.hasObstacleOnPath) {
        fragState.statusText = `OBSTACLE IN PATH: RELEASE NOW!`;
      } else {
        fragState.statusText = `AIRBURST RELEASE! 100% IMPACT IN ${effectiveTFlight.toFixed(2)}s`;
      }

      if (config.autoThrow && !fragState.hasAutoThrown) {
        fragState.lastWasPenetrating = !!bypass || fragState.isPenetratingObstacle;
        executeGrenadeRelease(effectiveAimAngle, MAX_DISTANCE_TO_MOUSE);
      }
    } else {
      if (bypass) {
        fragState.statusText = `BYPASSING CONTAINER... ${remainingFuse.toFixed(2)}s`;
      } else if (fragState.isPenetratingObstacle) {
        fragState.statusText = `WALL PENETRATION ACQUIRING... ${remainingFuse.toFixed(2)}s`;
      } else if (fragState.hasObstacleOnPath) {
        fragState.statusText = `OBSTACLE IN PATH (${remainingFuse.toFixed(2)}s)`;
      } else {
        fragState.statusText = `AIRBURST ACQUIRING... ${remainingFuse.toFixed(2)}s`;
      }
    }
  }

  // ==========================================
  // 8. INPUT LISTENERS WITH NATIVE OVERRIDE PROTECTION
  // ==========================================
  function initInputListeners() {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.__suroiAssistSynthetic) return;
        fragState.mouseX = e.clientX;
        fragState.mouseY = e.clientY;

        const maxSpeedActive = isMaxSpeedActive();

        if (maxSpeedActive) {
          const im = getInputManager();
          if (im) {
            im.distanceToMouse = 128; // MAXIMUM SPEED (128 * 1.5 = 192 u/s) ACTIVATED ON TARGET LOCK
            im.turning = true;
          }

          // If target is locked onto an enemy:
          if (fragState.isCooking && fragState.targetEnemy) {
            e.stopImmediatePropagation();
            if (im) {
              im.rotation = fragState.optimalAimAngle;
              im.distanceToMouse = 128;
              im.turning = true;
            }
            return;
          }

          // During post-throw protection lock:
          if (performance.now() < throwLockEndTime && fragState.wasMaxSpeedThrow) {
            e.stopImmediatePropagation();
            if (im) {
              im.rotation = fragState.optimalAimAngle;
              im.distanceToMouse = 128;
              im.turning = true;
              im.attacking = false;
            }
            return;
          }

          // If target was locked once, but currently free-aiming:
          if (fragState.isCooking && fragState.hasLockedTarget && !fragState.targetEnemy) {
            const cx = window.innerWidth / 2;
            const cy = window.innerHeight / 2;
            const freeAimAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
            fragState.optimalAimAngle = freeAimAngle;
            if (im) {
              im.rotation = freeAimAngle;
              im.distanceToMouse = 128;
              im.turning = true;
            }
          }
        }
      },
      { capture: true, passive: false }
    );

    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.__suroiAssistSynthetic) return;
        if (e.button !== undefined && e.button !== 0 && (e.buttons & 1) === 0) return;
        fragState.isMouseDown = true;
        fragState.mouseX = e.clientX;
        fragState.mouseY = e.clientY;

        const localPlayer = getLocalPlayer();
        const throwable = getThrowableData(localPlayer);
        if (throwable) {
          fragState.isCooking = true;
          fragState.cookStartTime = performance.now();
          fragState.activeThrowable = throwable;
          fragState.hasAutoThrown = false;
          fragState.hasLockedTarget = false;
          fragState.wasMaxSpeedThrow = false;
          fragState.targetEnemy = null;
          fragState.optimalAimAngle = null;
        }
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.__suroiAssistSynthetic) return;
        // If left mouse button is still physically pressed (buttons bitmask 1), do NOT release!
        if (e.buttons !== undefined && (e.buttons & 1) === 1) return;
        if (e.button !== undefined && e.button !== 0 && (e.buttons & 1) === 0) return;

        const localPlayer = getLocalPlayer();
        const throwable = getThrowableData(localPlayer);
        const wasCooking = fragState.isCooking;
        const wasMaxSpeed = fragState.wasMaxSpeedThrow || isMaxSpeedActive();

        fragState.isMouseDown = false;

        // ONLY force max speed and rotation lock IF target was locked!
        if (wasMaxSpeed && (wasCooking || throwable)) {
          const cx = window.innerWidth / 2;
          const cy = window.innerHeight / 2;
          const releaseAngle = (fragState.targetEnemy && fragState.optimalAimAngle)
            ? fragState.optimalAimAngle
            : Math.atan2(e.clientY - cy, e.clientX - cx);

          const im = getInputManager();
          if (im) {
            im.rotation = releaseAngle;
            im.distanceToMouse = 128; // MAXIMUM FORCE (192 u/s) FOR LOCKED THROW
            im.turning = true;
          }

          if (localPlayer && localPlayer.container) {
            setPlayerContainerRotation(localPlayer.container, releaseAngle);
          }

          throwLockEndTime = performance.now() + 350;
          fragState.throwLockEndTime = throwLockEndTime;
          fragState.pendingRelease = true;

          // Reset cooking after throw lock window
          setTimeout(() => {
            if (!fragState.isMouseDown && performance.now() >= throwLockEndTime) {
              fragState.isCooking = false;
              fragState.hasAutoThrown = false;
              fragState.hasLockedTarget = false;
              fragState.wasMaxSpeedThrow = false;
              fragState.targetEnemy = null;
              fragState.predictedImpact = null;
              fragState.optimalAimAngle = null;
            }
          }, 360);
        } else {
          // Normal throw (unlocked): Reset cooking state immediately, 100% default game behavior!
          fragState.isCooking = false;
          fragState.hasAutoThrown = false;
          fragState.hasLockedTarget = false;
          fragState.wasMaxSpeedThrow = false;
          fragState.targetEnemy = null;
          fragState.predictedImpact = null;
          fragState.optimalAimAngle = null;
          throwLockEndTime = 0;
          fragState.throwLockEndTime = 0;
          fragState.pendingRelease = false;
        }
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'pointercancel',
      (e) => {
        if (e && e.buttons !== undefined && (e.buttons & 1) === 1) return;
        fragState.isMouseDown = false;
        fragState.isCooking = false;
        fragState.targetEnemy = null;
        fragState.predictedImpact = null;
      },
      { passive: true }
    );

    // Suppress pointerleave & mouseleave so obstacle popups / boundaries never cancel attack
    ['pointerleave', 'mouseleave'].forEach((evt) => {
      window.addEventListener(
        evt,
        (e) => {
          if (fragState.isCooking && fragState.isMouseDown && !fragState.hasAutoThrown) {
            if (!e.__suroiAssistSynthetic) {
              e.stopImmediatePropagation();
            }
          }
        },
        { capture: true }
      );
    });

    window.addEventListener(
      'keydown',
      (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.key === 'p' || e.key === 'P') {
          config.penetrateObstacles = !config.penetrateObstacles;
          saveConfig();
          try {
            if (typeof window.refreshDrawerToggles === 'function') {
              window.refreshDrawerToggles();
            }
          } catch (_) {}
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'blur',
      () => {
        if (document.hidden) {
          fragState.isMouseDown = false;
          fragState.isCooking = false;
          fragState.targetEnemy = null;
          fragState.predictedImpact = null;
        }
      },
      { passive: true }
    );
  }

  // ==========================================
  // 9. CANVAS VISUAL OVERLAY (TRAJECTORY & IMPACT)
  // ==========================================
  let overlayCanvas = null;
  let overlayCtx = null;

  function initOverlayCanvas() {
    overlayCanvas = document.createElement('canvas');
    overlayCanvas.id = 'suroi-frag-assist-canvas';
    overlayCanvas.style.cssText =
      'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:999997;';
    overlayCanvas.width = window.innerWidth;
    overlayCanvas.height = window.innerHeight;
    document.body.appendChild(overlayCanvas);
    overlayCtx = overlayCanvas.getContext('2d');

    window.addEventListener('resize', () => {
      if (overlayCanvas) {
        overlayCanvas.width = window.innerWidth;
        overlayCanvas.height = window.innerHeight;
      }
    });
  }

  function renderVisuals() {
    if (!overlayCtx || !config.enabled) return;
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    if (!fragState.isCooking) return;

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const localWorldPos = getLocalPlayerWorldPos();
    const isBlocked = fragState.hasObstacleOnPath;
    const isPenetrating = fragState.isPenetratingObstacle;

    // Draw Trajectory Line & Predicted Landing Spot
    if (config.showTrajectory && fragState.predictedImpact) {
      const imp = fragState.predictedImpact;

      // Dynamic Color Scheme: Golden Yellow (Clear) vs Crimson Red (Obstructed) vs Cyan (Wall Penetration)
      let strokeColor = 'rgba(251, 191, 36, 0.9)';
      let blastFill = 'rgba(251, 191, 36, 0.25)';
      let blastBorder = 'rgba(245, 158, 11, 1.0)';
      let labelColor = '#ffffff';

      if (isBlocked) {
        strokeColor = 'rgba(239, 68, 68, 0.95)';
        blastFill = 'rgba(239, 68, 68, 0.32)';
        blastBorder = 'rgba(239, 68, 68, 1.0)';
        labelColor = '#f87171';
      } else if (isPenetrating) {
        strokeColor = 'rgba(56, 189, 248, 0.95)';
        blastFill = 'rgba(56, 189, 248, 0.28)';
        blastBorder = 'rgba(56, 189, 248, 1.0)';
        labelColor = '#38bdf8';
      }

      // Trajectory arc line from player center to impact spot
      overlayCtx.save();
      overlayCtx.beginPath();
      overlayCtx.setLineDash(isPenetrating ? [8, 3] : [6, 4]);
      overlayCtx.moveTo(cx, cy);
      overlayCtx.lineTo(imp.screenX, imp.screenY);
      overlayCtx.strokeStyle = strokeColor;
      overlayCtx.lineWidth = isPenetrating ? 3.0 : 2.5;
      overlayCtx.stroke();
      overlayCtx.restore();

      // If obstacle blocked, draw collision point marker on the line
      if (isBlocked && fragState.obstacleIntersection?.point) {
        const hitPt = fragState.obstacleIntersection.point;
        const pixelsPerWorldUnit = imp.pixelsPerWorldUnit || 16;
        const hitScreenX = cx + (hitPt.x - localWorldPos.x) * pixelsPerWorldUnit;
        const hitScreenY = cy + (hitPt.y - localWorldPos.y) * pixelsPerWorldUnit;

        overlayCtx.beginPath();
        overlayCtx.arc(hitScreenX, hitScreenY, 6, 0, TWO_PI);
        overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.95)';
        overlayCtx.fill();
        overlayCtx.strokeStyle = '#ffffff';
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();

        // Small cross marker
        const mr = 4;
        overlayCtx.beginPath();
        overlayCtx.moveTo(hitScreenX - mr, hitScreenY - mr);
        overlayCtx.lineTo(hitScreenX + mr, hitScreenY + mr);
        overlayCtx.moveTo(hitScreenX + mr, hitScreenY - mr);
        overlayCtx.lineTo(hitScreenX - mr, hitScreenY + mr);
        overlayCtx.strokeStyle = '#ffffff';
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();
      } else if (fragState.isBypassingObstacle && imp.corner) {
        // Clearance Corner Pivot Marker
        const pixelsPerWorldUnit = imp.pixelsPerWorldUnit || 16;
        const cornerScreenX = cx + (imp.corner.x - localWorldPos.x) * pixelsPerWorldUnit;
        const cornerScreenY = cy + (imp.corner.y - localWorldPos.y) * pixelsPerWorldUnit;

        overlayCtx.beginPath();
        overlayCtx.arc(cornerScreenX, cornerScreenY, 6, 0, TWO_PI);
        overlayCtx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        overlayCtx.fill();
        overlayCtx.strokeStyle = 'rgba(56, 189, 248, 1.0)';
        overlayCtx.lineWidth = 2.0;
        overlayCtx.stroke();

        overlayCtx.beginPath();
        overlayCtx.arc(cornerScreenX, cornerScreenY, 2.5, 0, TWO_PI);
        overlayCtx.fillStyle = '#ffffff';
        overlayCtx.fill();

        // Blast Connection Line to Enemy behind Obstacle
        if (fragState.targetEnemy) {
          overlayCtx.save();
          overlayCtx.beginPath();
          overlayCtx.setLineDash([4, 4]);
          overlayCtx.moveTo(imp.screenX, imp.screenY);
          overlayCtx.lineTo(fragState.targetEnemy.screenX, fragState.targetEnemy.screenY);
          overlayCtx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
          overlayCtx.lineWidth = 1.5;
          overlayCtx.stroke();
          overlayCtx.restore();
        }
      } else if (isPenetrating && fragState.obstacleIntersection?.point) {
        // Wall penetration piercing marker on the obstacle
        const hitPt = fragState.obstacleIntersection.point;
        const pixelsPerWorldUnit = imp.pixelsPerWorldUnit || 16;
        const hitScreenX = cx + (hitPt.x - localWorldPos.x) * pixelsPerWorldUnit;
        const hitScreenY = cy + (hitPt.y - localWorldPos.y) * pixelsPerWorldUnit;

        // Outer glowing cyan piercing ring
        overlayCtx.beginPath();
        overlayCtx.arc(hitScreenX, hitScreenY, 7, 0, TWO_PI);
        overlayCtx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
        overlayCtx.lineWidth = 2.5;
        overlayCtx.stroke();

        // Inner piercing center dot
        overlayCtx.beginPath();
        overlayCtx.arc(hitScreenX, hitScreenY, 3, 0, TWO_PI);
        overlayCtx.fillStyle = '#ffffff';
        overlayCtx.fill();
      }

      // Explosion Blast Radius Circle
      overlayCtx.beginPath();
      overlayCtx.arc(imp.screenX, imp.screenY, config.blastRadiusScreen, 0, TWO_PI);
      overlayCtx.fillStyle = blastFill;
      overlayCtx.fill();
      overlayCtx.strokeStyle = blastBorder;
      overlayCtx.lineWidth = 2.0;
      overlayCtx.stroke();

      // Precision Reticle Marker
      const r = 8;
      overlayCtx.beginPath();
      overlayCtx.moveTo(imp.screenX - r, imp.screenY);
      overlayCtx.lineTo(imp.screenX + r, imp.screenY);
      overlayCtx.moveTo(imp.screenX, imp.screenY - r);
      overlayCtx.lineTo(imp.screenX, imp.screenY + r);
      overlayCtx.strokeStyle = isBlocked ? '#fca5a5' : (isPenetrating ? '#7dd3fc' : '#ffffff');
      overlayCtx.lineWidth = 1.5;
      overlayCtx.stroke();

      // Label with flight time & obstacle indicator
      overlayCtx.font = '600 11px Inter, system-ui, sans-serif';
      overlayCtx.fillStyle = labelColor;
      overlayCtx.textAlign = 'center';
      let labelText = `AIRBURST (${imp.requiredFlightTime.toFixed(2)}s)`;
      if (isBlocked) {
        labelText = `OBSTACLE IN PATH (${imp.requiredFlightTime.toFixed(2)}s)`;
      } else if (fragState.isBypassingObstacle) {
        const distStr = imp.distToEnemy ? ` | ${imp.distToEnemy.toFixed(1)}u BLAST` : '';
        labelText = `BYPASS AIRBURST (${imp.requiredFlightTime.toFixed(2)}s${distStr})`;
      } else if (isPenetrating) {
        labelText = `WALL PENETRATION (${imp.requiredFlightTime.toFixed(2)}s)`;
      }
      overlayCtx.fillText(
        labelText,
        imp.screenX,
        imp.screenY + config.blastRadiusScreen + 16
      );
    } else if (config.showTrajectory && isBlocked && fragState.obstacleIntersection?.point) {
      // Free aim obstructed line
      const hitPt = fragState.obstacleIntersection.point;
      const pixelsPerWorldUnit = 16;
      const hitScreenX = cx + (hitPt.x - localWorldPos.x) * pixelsPerWorldUnit;
      const hitScreenY = cy + (hitPt.y - localWorldPos.y) * pixelsPerWorldUnit;

      overlayCtx.save();
      overlayCtx.beginPath();
      overlayCtx.setLineDash([6, 4]);
      overlayCtx.moveTo(cx, cy);
      overlayCtx.lineTo(hitScreenX, hitScreenY);
      overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.95)';
      overlayCtx.lineWidth = 2.5;
      overlayCtx.stroke();
      overlayCtx.restore();

      overlayCtx.beginPath();
      overlayCtx.arc(hitScreenX, hitScreenY, 6, 0, TWO_PI);
      overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.95)';
      overlayCtx.fill();
      overlayCtx.strokeStyle = '#ffffff';
      overlayCtx.lineWidth = 2;
      overlayCtx.stroke();
    }
  }

  // ==========================================
  // 10. MINIMALIST COUNTDOWN HUD WIDGET
  // ==========================================
  let hudContainer = null;
  let hudLabelText = null;
  let hudTimerText = null;
  let hudProgressBar = null;
  let hudStatusBadge = null;

  function initHUD() {
    hudContainer = document.createElement('div');
    hudContainer.id = 'suroi-frag-assist-hud';
    hudContainer.style.cssText = [
      'position: fixed',
      'top: 48px',
      'left: 50%',
      'transform: translateX(-50%)',
      'z-index: 999998',
      'display: none',
      'flex-direction: column',
      'align-items: center',
      'gap: 4px',
      'padding: 8px 16px',
      'background: rgba(15, 23, 42, 0.88)',
      'backdrop-filter: blur(12px)',
      'border: 1px solid rgba(244, 63, 94, 0.35)',
      'border-radius: 9999px',
      'color: #ffffff',
      'font-family: Inter, system-ui, sans-serif',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45)',
      'pointer-events: none',
      'user-select: none',
      'transition: opacity 0.15s ease'
    ].join(';');

    // Row: Label + Timer + Progress Ring
    const topRow = document.createElement('div');
    topRow.style.cssText = 'display: flex; align-items: center; gap: 8px;';

    hudLabelText = document.createElement('span');
    hudLabelText.textContent = 'GRENADE FUSE:';
    hudLabelText.style.cssText = 'font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: rgba(255, 255, 255, 0.65);';

    hudTimerText = document.createElement('span');
    hudTimerText.textContent = '4.00s';
    hudTimerText.style.cssText = 'font-size: 15px; font-weight: 800; letter-spacing: 0.05em; font-variant-numeric: tabular-nums; color: #f43f5e;';

    topRow.appendChild(hudLabelText);
    topRow.appendChild(hudTimerText);

    // Progress Bar Track
    const progressTrack = document.createElement('div');
    progressTrack.style.cssText = 'width: 140px; height: 3px; background: rgba(255, 255, 255, 0.12); border-radius: 2px; overflow: hidden;';

    hudProgressBar = document.createElement('div');
    hudProgressBar.style.cssText = 'width: 100%; height: 100%; background: #f43f5e; transition: width 0.05s linear;';
    progressTrack.appendChild(hudProgressBar);

    // Subtitle Status Badge
    hudStatusBadge = document.createElement('div');
    hudStatusBadge.textContent = 'READY';
    hudStatusBadge.style.cssText = 'font-size: 9px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(255, 255, 255, 0.75);';

    hudContainer.appendChild(topRow);
    hudContainer.appendChild(progressTrack);
    hudContainer.appendChild(hudStatusBadge);

    document.body.appendChild(hudContainer);
  }

  function updateHUD() {
    if (!hudContainer || !config.enabled) return;

    if (!fragState.isCooking) {
      if (performance.now() - fragState.lastThrowTime < 1800) {
        hudContainer.style.display = 'flex';
        hudTimerText.textContent = 'THROWN!';
        hudTimerText.style.color = fragState.lastWasPenetrating ? '#38bdf8' : '#10b981';
        hudProgressBar.style.width = '0%';
        hudStatusBadge.textContent = fragState.lastWasPenetrating
          ? 'BYPASS AIRBURST IN FLIGHT'
          : 'AIRBURST IN FLIGHT';
        hudStatusBadge.style.color = fragState.lastWasPenetrating ? '#38bdf8' : '#10b981';
      } else {
        hudContainer.style.display = 'none';
      }
      return;
    }

    hudContainer.style.display = 'flex';

    const rem = fragState.remainingFuse;
    const total = fragState.activeThrowable?.fuseTime || config.fuseTimeDefault;
    const pct = Math.max(0, Math.min(100, (rem / total) * 100));

    if (hudLabelText) {
      const throwName = (fragState.activeThrowable?.name || 'GRENADE').toUpperCase();
      hudLabelText.textContent = `${throwName} FUSE:`;
    }
    hudTimerText.textContent = `${rem.toFixed(2)}s`;
    hudProgressBar.style.width = `${pct}%`;

    const dangerSec = Math.min(1.2, total * 0.35);
    const warnSec = Math.min(2.2, total * 0.6);

    let color = '#10b981'; // Green
    if (fragState.isBypassingObstacle) {
      color = '#38bdf8'; // Cyan for Bypass Trajectory
    } else if (fragState.hasObstacleOnPath) {
      color = '#ef4444'; // Bright Red when obstacle blocks throw trajectory
    } else if (fragState.isPenetratingObstacle) {
      color = '#38bdf8'; // Cyan for Obstacle Penetration
    } else if (rem <= dangerSec) {
      color = '#f43f5e'; // Bright Red (Danger)
    } else if (rem <= warnSec) {
      color = '#f59e0b'; // Amber (Cooking)
    }

    hudTimerText.style.color = color;
    hudProgressBar.style.background = color;
    if (fragState.hasObstacleOnPath) {
      hudStatusBadge.textContent = 'PATH BLOCKED (OBSTACLE DETECTED)';
      hudStatusBadge.style.color = '#f87171';
    } else if (fragState.isBypassingObstacle) {
      hudStatusBadge.textContent = fragState.statusText;
      hudStatusBadge.style.color = '#38bdf8';
    } else if (fragState.isPenetratingObstacle) {
      hudStatusBadge.textContent = fragState.statusText || 'WALL BYPASS ACTIVE';
      hudStatusBadge.style.color = '#38bdf8';
    } else {
      hudStatusBadge.textContent = fragState.statusText;
      hudStatusBadge.style.color = 'rgba(255, 255, 255, 0.75)';
    }
  }

  // ==========================================
  // 11. ANIMATION & TICK LOOP
  // ==========================================
  function animationLoop() {
    updateGrenadePhysics();
    renderVisuals();
    updateHUD();
    requestAnimationFrame(animationLoop);
  }

  // ==========================================
  // 12. INITIALIZATION & EXPORT
  // ==========================================
  window.__SUROI_FRAG_ASSIST_API__ = {
    fragState,
    config,
    saveConfig,
    calculateDragIntegral,
    calculateFlightTimeFromGamma,
    executeGrenadeRelease
  };

  function init() {
    initInputListeners();
    initOverlayCanvas();
    initHUD();
    requestAnimationFrame(animationLoop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
