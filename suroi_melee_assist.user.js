// ==UserScript==
// @name         Suroi Melee Combat Assist (Close Combat & Fists Assistant)
// @namespace    https://suroi.io/
// @version      1.3.8
// @description  Target circle pursuit runner strictly for fists and melee weapons with guaranteed hitbox rotation alignment in Suroi.io.
// @author       Antigravity
// @match        https://suroi.io/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==


/**
 * Suroi Target Pursuit Assist (Melee & Sprint Runner)
 * Standalone Client Extension Module
 *
 * Core Features:
 * - Body-Glued Pursuit ("Bám sát nút mục tiêu"): Continuously charges and stays permanently glued to opponent.
 * - Guaranteed Hitbox Alignment ("Quay người đánh trúng 100%"): Computes exact weapon offset, radius,
 *   and hitDelay kinematic lead to rotate character directly so the melee hitbox circle intersects the enemy every strike.
 * - Strict Weapon Isolation: ONLY engages when holding melee or bare hands (fists / tay không).
 * - Manual WASD Priority: Player movement strictly overrides auto-pursuit movement without interrupting aim alignment.
 * - Effortless Disengage: Right-click (chuột phải), Escape, or switching to guns immediately releases pursuit.
 */
(function () {
  'use strict';

  if (window.__SUROI_MELEE_ASSIST_LOADED__) return;
  window.__SUROI_MELEE_ASSIST_LOADED__ = true;

  // ==========================================
  // 1. CONFIGURATION
  // ==========================================
  const CONFIG_STORAGE_KEY = 'suroi_melee_assist_config_v2';
  const defaultConfig = {
    enabled: true,         // Target Pursuit Run toggle
    showIndicator: true    // Visual pursuit marker on target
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

  // ==========================================
  // 2. STATE
  // ==========================================
  let isPursuing = false;
  let targetPlayer = null;
  let optimalMeleeAngle = null;
  let inHitRange = false;
  let suroiInputManager = window.__SUROI_INPUT_MANAGER__ || null;

  // Physical keyboard tracking to preserve manual WASD state
  const physicalKeys = {
    up: false,
    down: false,
    left: false,
    right: false
  };

  let lastAppliedKeys = {
    up: false,
    down: false,
    left: false,
    right: false
  };

  function hasPlayerMovement() {
    return physicalKeys.up || physicalKeys.down || physicalKeys.left || physicalKeys.right;
  }

  // ==========================================
  // 3. INPUT MANAGER INTERCEPTION
  // ==========================================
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
    }
  }

  try {
    const origBind = Function.prototype.bind;
    Function.prototype.bind = function (thisArg, ...args) {
      if (thisArg && isRealInputManager(thisArg)) {
        captureInputManager(thisArg);
      }
      return origBind.apply(this, [thisArg, ...args]);
    };
  } catch (_) {}

  function getInputManager() {
    if (suroiInputManager && isRealInputManager(suroiInputManager)) {
      return suroiInputManager;
    }
    const winIm = window.__SUROI_INPUT_MANAGER__ || window.InputManager || null;
    if (winIm && isRealInputManager(winIm)) {
      suroiInputManager = winIm;
      return winIm;
    }
    return null;
  }

  // Helper to retrieve aim assist API data
  function getSharedAimApi() {
    return window.__SUROI_AIM_ASSIST_API__ || null;
  }

  function getLocalPlayer() {
    const api = getSharedAimApi();
    if (api?.state?.localPlayer) return api.state.localPlayer;
    if (window.Game && window.Game.activePlayer) return window.Game.activePlayer;
    return null;
  }

  // Strict check: ONLY activate pursuit when holding melee weapon or fists (tay không)!
  // When holding guns, grenades, or healing items, pursuit is strictly prohibited.
  function isHoldingMeleeOrFists(player) {
    if (!player) {
      player = getLocalPlayer();
    }
    if (!player) return false;

    const item = player.activeItem || (window.InputManager && window.InputManager.item);
    // In Suroi, if activeItem is null/undefined, the player is bare hands (fists / tay không)
    if (!item) return true;

    // Strict gun checks: defType 9 is Gun in Suroi
    if (item.defType === 9 || item.defType === 'gun') return false;
    if (item.ammoType || item.ballistics || (typeof item.capacity === 'number' && item.capacity > 0)) return false;
    if (typeof item.fireDelay === 'number' || typeof item.reloadTime === 'number') return false;

    // Strict throwable checks: defType 19 is Throwable in Suroi
    if (item.defType === 19 || item.defType === 'throwable') return false;
    if (item.cookable !== undefined || (item.physics && typeof item.physics.maxThrowDistance === 'number')) return false;
    const id = (item.idString || item.name || '').toLowerCase();
    if (id.includes('grenade') || id.includes('frag') || id.includes('smoke') || id.includes('c4') || id.includes('bomb') || id.includes('mine')) return false;

    // Strict healing checks: defType 10 is HealingItem in Suroi
    if (item.defType === 10 || item.defType === 'healing') return false;

    // Melee weapon checks: defType 13 is Melee in Suroi
    if (item.defType === 13 || item.defType === 'melee') return true;
    if (id === 'fists' || id.includes('fist')) return true;
    if (item.swingSound !== undefined || item.obstacleMultiplier !== undefined) return true;

    return false;
  }

  function getPlayerWorldPos(player) {
    if (!player) return null;
    const api = getSharedAimApi();
    if (api && typeof api.getPlayerWorldPosition === 'function') {
      const pos = api.getPlayerWorldPosition(player);
      if (pos) return pos;
    }
    if (player.container?.position) {
      return { x: player.container.position.x / 20, y: player.container.position.y / 20 };
    }
    if (player.position) {
      return { x: player.position.x, y: player.position.y };
    }
    return null;
  }

  // ==========================================
  // 4. MELEE HITBOX KINEMATICS & LEAD SOLVER
  // ==========================================
  function findNativeRotationDescriptor(obj) {
    if (!obj) return null;
    let curr = Object.getPrototypeOf(obj);
    while (curr && curr !== Object.prototype) {
      const desc = Object.getOwnPropertyDescriptor(curr, 'rotation');
      if (desc && (desc.set || desc.get)) return desc;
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

  function getMeleeWeaponHitboxParams(player) {
    const item = player?.activeItem || (window.InputManager && window.InputManager.item);
    let offsetX = 2.5;
    let offsetY = 0;
    let radius = 1.5;
    let hitDelay = 50;

    if (item) {
      if (item.offset && typeof item.offset.x === 'number') {
        offsetX = item.offset.x;
        offsetY = item.offset.y || 0;
      }
      if (typeof item.radius === 'number' && item.radius > 0) {
        radius = item.radius;
      }
      if (typeof item.hitDelay === 'number') {
        hitDelay = item.hitDelay;
      }
    }

    const offsetDist = Math.hypot(offsetX, offsetY);
    const offsetAngle = Math.atan2(offsetY, offsetX);

    return {
      offsetX,
      offsetY,
      offsetDist,
      offsetAngle,
      radius,
      hitDelay
    };
  }

  function getTargetVelocity(player) {
    const api = getSharedAimApi();
    if (!api || !player) return { vx: 0, vy: 0 };
    if (api.state?.enemies) {
      const match = api.state.enemies.find(e => e.player === player);
      if (match && match.enemyWorldVel) return match.enemyWorldVel;
    }
    return { vx: 0, vy: 0 };
  }

  function getLocalPlayerVelocity() {
    const api = getSharedAimApi();
    return api?.state?.localWorldVel || { vx: 0, vy: 0 };
  }

  function normalizeAngle(a) {
    return (a + Math.PI * 3) % (Math.PI * 2) - Math.PI;
  }

  function calculateOptimalMeleeAngle(localPos, targetPos, localVel, targetVel, weaponParams) {
    // Latency + weapon hit delay compensation (~35ms server tick delay)
    const dt = ((weaponParams.hitDelay || 50) + 35) / 1000;

    // Predicted relative positions at moment of hit
    const predTargetX = targetPos.x + (targetVel.vx || 0) * dt;
    const predTargetY = targetPos.y + (targetVel.vy || 0) * dt;
    const predLocalX = localPos.x + (localVel.vx || 0) * dt;
    const predLocalY = localPos.y + (localVel.vy || 0) * dt;

    const dx = predTargetX - predLocalX;
    const dy = predTargetY - predLocalY;
    const angleToTarget = Math.atan2(dy, dx);

    // Exact hitbox offset compensation:
    // Suroi melee hitbox center is placed at: player.position + Vec.rotate(definition.offset, player.rotation)
    // Subtracting offsetAngle rotates the player so that the weapon hitbox circle is centered directly on target!
    const optimalAngle = normalizeAngle(angleToTarget - weaponParams.offsetAngle);

    const currentDist = Math.hypot(targetPos.x - localPos.x, targetPos.y - localPos.y);
    const targetRadius = 2.25; // Suroi standard player body radius
    const maxHitRange = weaponParams.offsetDist + weaponParams.radius + targetRadius;
    const inRange = currentDist <= maxHitRange + 0.35; // generous grace margin for hit registration

    return {
      optimalAngle,
      angleToTarget,
      currentDist,
      maxHitRange,
      inRange,
      interceptDx: dx,
      interceptDy: dy
    };
  }

  function applyPursuitRotation(angle) {
    const im = getInputManager();
    if (im) {
      im.rotation = angle;
      im.turning = true;
    }
    const localPlayer = getLocalPlayer();
    if (localPlayer?.container) {
      setNativeContainerRotation(localPlayer.container, angle);
    }
    const api = getSharedAimApi();
    if (api && api.state) {
      api.state.hasTarget = true;
      api.state.assistedAngle = angle;
    }
  }

  // ==========================================
  // 5. PURSUIT MOVEMENT CONTROLLER
  // ==========================================
  function applyMovementKeys(keys, angle) {
    const kUp = !!keys.up;
    const kDown = !!keys.down;
    const kLeft = !!keys.left;
    const kRight = !!keys.right;

    const im = getInputManager();
    const gc = window.__SUROI_GAMECONSOLE__ || window.GameConsole;

    if (im && im.movement) {
      im.movement.up = kUp;
      im.movement.down = kDown;
      im.movement.left = kLeft;
      im.movement.right = kRight;
      im.movement.moving = kUp || kDown || kLeft || kRight;
      if (typeof angle === 'number') {
        im.movementAngle = angle;
      }
    }

    if (gc && typeof gc.handleQuery === 'function') {
      if (kUp !== lastAppliedKeys.up) gc.handleQuery(kUp ? '+up' : '-up', 'always');
      if (kDown !== lastAppliedKeys.down) gc.handleQuery(kDown ? '+down' : '-down', 'always');
      if (kLeft !== lastAppliedKeys.left) gc.handleQuery(kLeft ? '+left' : '-left', 'always');
      if (kRight !== lastAppliedKeys.right) gc.handleQuery(kRight ? '+right' : '-right', 'always');
    }

    lastAppliedKeys = {
      up: kUp,
      down: kDown,
      left: kLeft,
      right: kRight
    };
  }

  function applyPursuitMovement(angle) {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const thresh = 0.38; // Clean diagonal thresholds

    const pursuitKeys = {
      right: cosA > thresh,
      left: cosA < -thresh,
      down: sinA > thresh,
      up: sinA < -thresh
    };

    applyMovementKeys(pursuitKeys, angle);
  }

  function clearPursuitMovement() {
    applyMovementKeys({ up: false, down: false, left: false, right: false });
  }

  function stopPursuit() {
    if (!isPursuing) return;
    isPursuing = false;
    targetPlayer = null;
    optimalMeleeAngle = null;
    inHitRange = false;

    // Restore physical keyboard input states (or stop if no keys pressed)
    applyMovementKeys(physicalKeys);

    // Reset shared aim state so mouse aim returns to normal
    const api = getSharedAimApi();
    if (api && api.state) {
      api.state.hasTarget = false;
      api.state.isAimLocked = false;
    }
  }

  function startPursuit(player) {
    if (!config.enabled || !player) return;
    const localPlayer = getLocalPlayer();
    if (!isHoldingMeleeOrFists(localPlayer)) return;
    targetPlayer = player;
    isPursuing = true;
  }

  // ==========================================
  // 6. INPUT LISTENERS
  // ==========================================
  function updatePhysicalKey(e, isDown) {
    const k = e.key ? e.key.toLowerCase() : '';
    const code = e.code || '';

    let isUp = k === 'w' || code === 'KeyW' || k === 'arrowup';
    let isDownKey = k === 's' || code === 'KeyS' || k === 'arrowdown';
    let isLeft = k === 'a' || code === 'KeyA' || k === 'arrowleft';
    let isRight = k === 'd' || code === 'KeyD' || k === 'arrowright';

    // Check Suroi InputManager binds for custom movement keybinds
    const im = getInputManager();
    if (im?.binds?.getActionsBoundToInput) {
      const keysToCheck = [e.key, e.key?.toUpperCase(), e.key?.toLowerCase(), e.code];
      for (const keyId of keysToCheck) {
        if (!keyId) continue;
        const actions = im.binds.getActionsBoundToInput(keyId);
        if (actions && actions.length) {
          for (const act of actions) {
            const actStr = typeof act === 'string' ? act : (Array.isArray(act) ? act[0] : '');
            if (typeof actStr === 'string') {
              if (actStr === '+up' || actStr === 'up') isUp = true;
              else if (actStr === '+down' || actStr === 'down') isDownKey = true;
              else if (actStr === '+left' || actStr === 'left') isLeft = true;
              else if (actStr === '+right' || actStr === 'right') isRight = true;
            }
          }
        }
      }
    }

    let isMovementKey = false;
    if (isUp) {
      physicalKeys.up = isDown;
      isMovementKey = true;
    }
    if (isDownKey) {
      physicalKeys.down = isDown;
      isMovementKey = true;
    }
    if (isLeft) {
      physicalKeys.left = isDown;
      isMovementKey = true;
    }
    if (isRight) {
      physicalKeys.right = isDown;
      isMovementKey = true;
    }

    return isMovementKey;
  }

  function initInputListeners() {
    // Physical keyboard tracking: player movement strictly takes priority!
    window.addEventListener('keydown', (e) => {
      const isMoveKey = updatePhysicalKey(e, true);

      // If in pursuit and player presses a movement key (WASD),
      // immediately override pursuit movement without delay!
      if (isPursuing && isMoveKey) {
        applyMovementKeys(physicalKeys);
      }

      const k = e.key ? e.key.toLowerCase() : '';
      const code = e.code || '';

      // Escape disengages pursuit
      if (isPursuing && (k === 'escape' || code === 'Escape')) {
        stopPursuit();
      }

      // Disengage pursuit immediately if user switches to weapon slots 1, 2 (guns), 4 (throwables), 5 (healing)
      if (isPursuing && (k === '1' || k === '2' || k === '4' || k === '5' || code === 'Digit1' || code === 'Digit2' || code === 'Digit4' || code === 'Digit5')) {
        stopPursuit();
      }
    }, { capture: true, passive: true });

    window.addEventListener('keyup', (e) => {
      const isMoveKey = updatePhysicalKey(e, false);

      // If in pursuit and player releases a movement key:
      if (isPursuing && isMoveKey) {
        if (hasPlayerMovement()) {
          // Still holding other movement keys (e.g. released D while holding W)
          applyMovementKeys(physicalKeys);
        }
        // If all movement keys released, tick() will resume auto-pursuit on next frame!
      }
    }, { capture: true, passive: true });

    // Disengage if switching weapons via scroll wheel
    window.addEventListener('wheel', () => {
      if (isPursuing) {
        setTimeout(() => {
          const lp = getLocalPlayer();
          if (!isHoldingMeleeOrFists(lp)) stopPursuit();
        }, 0);
      }
    }, { capture: true, passive: true });

    window.addEventListener('blur', () => {
      physicalKeys.up = false;
      physicalKeys.down = false;
      physicalKeys.left = false;
      physicalKeys.right = false;
      if (isPursuing) stopPursuit();
    }, { passive: true });

    // Pointer clicks:
    // IMPORTANT: NEVER call preventDefault or stopPropagation so normal attacks happen naturally!
    window.addEventListener('pointerdown', (e) => {
      // Right click: Cancel pursuit immediately
      if (e.button === 2) {
        if (isPursuing) stopPursuit();
        return;
      }

      // Left click:
      if (e.button !== 0 && (e.buttons & 1) === 0) return;
      if (!config.enabled) return;

      // STRICT WEAPON CHECK: Only engage pursuit if holding melee or bare hands (tay không)!
      const localPlayer = getLocalPlayer();
      if (!isHoldingMeleeOrFists(localPlayer)) {
        if (isPursuing) stopPursuit();
        return;
      }

      const api = getSharedAimApi();
      const enemies = (api && api.state && Array.isArray(api.state.enemies)) ? api.state.enemies : [];

      let clickedEnemy = null;
      let minDist = Infinity;

      for (const enemy of enemies) {
        if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;
        const dist = Math.hypot(e.clientX - enemy.screenX, e.clientY - enemy.screenY);
        const radius = enemy.assistRadiusScreen || 80;
        if (dist <= radius && dist < minDist) {
          minDist = dist;
          clickedEnemy = enemy;
        }
      }

      if (clickedEnemy) {
        startPursuit(clickedEnemy.player);
      }
    }, { capture: true, passive: true });
  }

  // ==========================================
  // 7. MAIN TICK LOOP (PURSUIT & ROTATION SOLVER)
  // ==========================================
  function tick() {
    requestAnimationFrame(tick);

    if (!isPursuing || !targetPlayer) {
      optimalMeleeAngle = null;
      inHitRange = false;
      return;
    }

    // Check target validity
    if (targetPlayer.dead || targetPlayer.destroyed || !targetPlayer.container) {
      stopPursuit();
      return;
    }

    const localPlayer = getLocalPlayer();
    if (!localPlayer || localPlayer.dead || localPlayer.destroyed) {
      stopPursuit();
      return;
    }

    // STRICT CHECK: If player switched away from melee/fists (e.g. to a gun or grenade), stop pursuit immediately!
    if (!isHoldingMeleeOrFists(localPlayer)) {
      stopPursuit();
      return;
    }

    const localPos = getPlayerWorldPos(localPlayer);
    const targetPos = getPlayerWorldPos(targetPlayer);

    if (!localPos || !targetPos) {
      stopPursuit();
      return;
    }

    const localVel = getLocalPlayerVelocity();
    const targetVel = getTargetVelocity(targetPlayer);
    const weaponParams = getMeleeWeaponHitboxParams(localPlayer);

    const calc = calculateOptimalMeleeAngle(localPos, targetPos, localVel, targetVel, weaponParams);
    optimalMeleeAngle = calc.optimalAngle;
    inHitRange = calc.inRange;

    // 1. ROTATE CHARACTER TO GUARANTEE HITBOX IMPACT (Đảm bảo đánh phát nào cũng trúng)
    applyPursuitRotation(calc.optimalAngle);

    // 2. MOVEMENT RESOLUTION:
    // If the player presses ANY movement key (W, A, S, D), the player's manual input
    // strictly takes priority and overrides pursuit movement!
    if (hasPlayerMovement()) {
      const dx = (physicalKeys.right ? 1 : 0) - (physicalKeys.left ? 1 : 0);
      const dy = (physicalKeys.down ? 1 : 0) - (physicalKeys.up ? 1 : 0);
      const playerAngle = (dx !== 0 || dy !== 0) ? Math.atan2(dy, dx) : undefined;
      applyMovementKeys(physicalKeys, playerAngle);
    } else {
      // Player is NOT commanding movement: auto-pursuit charges and glues to target
      if (calc.currentDist > 0.1) {
        const moveAngle = Math.atan2(calc.interceptDy, calc.interceptDx);
        applyPursuitMovement(moveAngle);
      } else {
        clearPursuitMovement();
      }
    }
  }

  // ==========================================
  // 8. VISUAL OVERLAY (PURSUIT TARGET BRACKET)
  // ==========================================
  function renderPursuitIndicator() {
    if (!config.enabled || !config.showIndicator || !isPursuing || !targetPlayer) return;
    const localPlayer = getLocalPlayer();
    if (!isHoldingMeleeOrFists(localPlayer)) return;

    const canvas = document.getElementById('suroi-aim-assist-overlay');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const container = targetPlayer.container;
    if (!container || typeof container.toGlobal !== 'function') return;

    let pos;
    try {
      pos = container.toGlobal({ x: 0, y: 0 });
    } catch (_) {
      return;
    }
    if (!pos || isNaN(pos.x) || isNaN(pos.y)) return;

    const size = 32;
    const arm = 10;
    const x = pos.x;
    const y = pos.y;

    const color = inHitRange ? '#10b981' : '#38bdf8'; // Emerald when in hit range, Sky blue when charging
    const statusText = inHitRange ? 'HITBOX LOCKED' : 'PURSUIT';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = inHitRange ? 2.8 : 2.2;
    ctx.beginPath();

    // Top-left
    ctx.moveTo(x - size, y - size + arm);
    ctx.lineTo(x - size, y - size);
    ctx.lineTo(x - size + arm, y - size);

    // Top-right
    ctx.moveTo(x + size - arm, y - size);
    ctx.lineTo(x + size, y - size);
    ctx.lineTo(x + size, y - size + arm);

    // Bottom-left
    ctx.moveTo(x - size, y + size - arm);
    ctx.lineTo(x - size, y + size);
    ctx.lineTo(x - size + arm, y + size);

    // Bottom-right
    ctx.moveTo(x + size - arm, y + size);
    ctx.lineTo(x + size, y + size);
    ctx.lineTo(x + size, y + size - arm);

    ctx.stroke();

    // Label
    ctx.font = 'bold 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(statusText, x, y + size + 14);

    ctx.restore();
  }

  function visualLoop() {
    requestAnimationFrame(visualLoop);
    renderPursuitIndicator();
  }

  // ==========================================
  // 9. INITIALIZATION & EXPORTS
  // ==========================================
  initInputListeners();
  requestAnimationFrame(tick);
  requestAnimationFrame(visualLoop);

  window.__SUROI_MELEE_ASSIST_API__ = {
    get isPursuing() { return isPursuing; },
    get targetPlayer() { return targetPlayer; },
    get optimalMeleeAngle() { return optimalMeleeAngle; },
    get inHitRange() { return inHitRange; },
    config,
    saveConfig,
    stopPursuit,
    startPursuit,
    isHoldingMeleeOrFists
  };
})();
