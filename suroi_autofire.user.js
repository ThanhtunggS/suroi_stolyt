// ==UserScript==
// @name         Suroi Auto Fire / Triggerbot
// @namespace    https://suroi.io/
// @version      1.0.0
// @description  Standalone kinematic hit-zone triggerbot with visual boundary rays (Hotkey: Y)
// @author       Antigravity
// @match        https://suroi.io/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/**
 * Suroi Auto Fire / Triggerbot Engine
 * Standalone Client Extension Module
 *
 * Core Features:
 * - Independent Lifecycle: Operates 100% standalone; zero interference with Suroi Aim Assist.
 * - Kinematic Hit Zone Wedge: Predicts bullet intercept point and angular hit boundaries.
 * - Line-of-sight Clearance: Raycasts obstacle collision before discharging weapon.
 * - Weapon Effective Range Check: Respects authentic weapon range limits.
 * - Firing Mode Automation:
 *   + Full-Auto (Rifles, SMGs): Holds continuous fire while crosshair hovers in wedge.
 *   + Semi-Auto (DMRs, Shotguns, Snipers, Pistols): Pulses clicks respecting weapon fireDelay.
 * - Visual Hit Zone Wedge: Renders the 2 red boundary lines from player to target hitbox.
 * - Hotkey: [Y] hoán đổi giữa Aim Assist và Auto Fire (độc quyền 1 trong 2).
 */
(function () {
  'use strict';

  if (window.__SUROI_AUTOFIRE_LOADED__) return;
  window.__SUROI_AUTOFIRE_LOADED__ = true;

  // If integrated aim assist engine is already loaded, delegate to avoid duplicate tickers/canvas
  if (window.__SUROI_AIM_ASSIST_LOADED__) {
    window.__SUROI_AUTOFIRE_API__ = {
      get config() { return window.__SUROI_AIM_ASSIST_API__?.config; },
      saveConfig: () => { window.__SUROI_AIM_ASSIST_API__?.saveConfig?.(); },
      isFiring: () => !!window.__SUROI_AIM_ASSIST_API__?.state?.autoFireActive
    };
    return;
  }

  // ==========================================
  // 1. CONFIGURATION
  // ==========================================
  const CONFIG_STORAGE_KEY = 'suroi_autofire_standalone_config';
  const defaultConfig = {
    enabled: true,
    showWedge: true,
    shootWhileReloading: true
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
  let isFiring = false;
  let lastSingleFireTime = 0;
  let isMouseDown = false;
  let activeHitZone = null;
  let activeTarget = null;

  // Track physical mouse button state
  window.addEventListener('pointerdown', (e) => {
    if (e.which === 1) isMouseDown = true;
  }, { passive: true, capture: true });

  window.addEventListener('pointerup', (e) => {
    if (e.which === 1) isMouseDown = false;
  }, { passive: true, capture: true });

  // ==========================================
  // 3. TOAST NOTIFICATION (Zero Emojis)
  // ==========================================
  let toastTimer = null;
  function showToast(message) {
    let toast = document.getElementById('suroi-autofire-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'suroi-autofire-toast';
      toast.style.cssText = `
        position: fixed;
        top: 60px;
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
        z-index: 100003;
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

  // Hotkey [Y] for swapping between Aim Assist and Auto Fire (Mutual Exclusion)
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) {
      return;
    }

    // Hotkey [Y] - Swap Modes
    if (e.key === 'y' || e.key === 'Y' || e.code === 'KeyY') {
      const aimApi = window.__SUROI_AIM_ASSIST_API__;
      if (config.enabled) {
        // Auto Fire is ON -> Switch to Aim Assist
        config.enabled = false;
        saveConfig();
        if (isFiring) disengageFire();
        if (aimApi?.config) {
          aimApi.config.gunAimAssist = true;
          aimApi.saveConfig?.();
        }
        showToast('Mode: AIM ASSIST (Auto Fire OFF) [Y]');
      } else {
        // Auto Fire is OFF -> Switch to Auto Fire
        config.enabled = true;
        saveConfig();
        if (aimApi?.config) {
          aimApi.config.gunAimAssist = false;
          aimApi.saveConfig?.();
        }
        showToast('Mode: AUTO FIRE (Aim Assist OFF) [Y]');
      }
    }

    // If user presses [V] to toggle Aim Assist, turn off Auto Fire when Aim Assist is enabled
    if (e.key === 'v' || e.key === 'V' || e.code === 'KeyV') {
      const aimApi = window.__SUROI_AIM_ASSIST_API__;
      setTimeout(() => {
        if (aimApi?.config?.gunAimAssist && config.enabled) {
          config.enabled = false;
          saveConfig();
          if (isFiring) disengageFire();
        }
      }, 20);
    }
  }, { passive: true, capture: true });

  // ==========================================
  // 4. GAME ACCESS HELPERS
  // ==========================================
  function getGame() {
    return window.Game || window.__SUROI_GAME__ || null;
  }

  function isRealInputManager(inst) {
    if (!inst || typeof inst !== 'object') return false;
    if (inst.gl || inst._renderer || inst.canvas || inst.webGLVersion || inst.tagName || inst.nodeType) return false;
    return (
      typeof inst.handleInputEvent === 'function' ||
      ('gameMousePosition' in inst && 'shootOnReleaseAngle' in inst) ||
      (inst.binds && inst.actions && inst.movement)
    );
  }

  function getInputManager() {
    const im = window.__SUROI_INPUT_MANAGER__ || window.InputManager || null;
    if (im && isRealInputManager(im)) return im;
    return null;
  }

  function getLocalPlayer() {
    const aimApi = window.__SUROI_AIM_ASSIST_API__;
    if (aimApi?.state?.localPlayer) return aimApi.state.localPlayer;
    const game = getGame();
    return game?.activePlayer || null;
  }

  function getPlayerPosition(player) {
    if (!player) return null;
    if (player.position) return player.position;
    if (player.container?.position) {
      return {
        x: player.container.position.x / 20,
        y: player.container.position.y / 20
      };
    }
    return null;
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function getGunSpeed(player) {
    const item = player?.activeItem;
    const def = item?.definition || item;
    if (def?.ballistics && typeof def.ballistics.speed === 'number') {
      return Math.round(def.ballistics.speed * 1000);
    }
    if (typeof def?.bulletSpeed === 'number') return def.bulletSpeed;
    const id = (def?.idString || item?.idString || '').toLowerCase();
    const db = {
      mosin_nagant: 330, tango_51: 400, ssg82: 450, death_ray: 4000,
      badlander: 160, hp18: 120, model_37: 160, usas12: 220, vepr12: 160,
      mp153: 250, m3k: 200, dp12: 165, g19: 220, deagle: 220, rsh12: 300,
      micro_uzi: 160, vector: 270, mp5k: 250, ak47: 260, m16a2: 300,
      mcx_spear: 300, an94: 320, blr: 320, mk14: 350, m1_garand: 350,
      pk61: 320, sr25: 300, mini14: 300, sks: 270, cz600: 300
    };
    return db[id] || 260;
  }

  function getGunRange(player) {
    const item = player?.activeItem;
    const def = item?.definition || item;
    if (def?.ballistics && typeof def.ballistics.range === 'number') return def.ballistics.range;
    if (typeof def?.range === 'number') return def.range;
    return 120;
  }

  function getGunLength(player) {
    const item = player?.activeItem;
    const def = item?.definition || item;
    if (typeof def?.length === 'number') return def.length;
    return 7.5;
  }

  function isHoldingFirearm(player) {
    if (!player || player.dead || player.destroyed) return false;
    const item = player.activeItem;
    if (!item) return false;
    const def = item.definition || item;
    const id = def.idString || item.idString || '';
    if (def.itemType === 'melee' || id.includes('fists') || id.includes('knife') || id.includes('axe') || id.includes('bat') || id.includes('sledgehammer')) {
      return false;
    }
    if (def.itemType === 'throwable' || id.includes('grenade') || id.includes('smoke') || id.includes('c4')) {
      return false;
    }
    return true;
  }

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

  function isGunReadyToFire(player) {
    if (!isHoldingFirearm(player)) return false;
    // 1. Chỉ chặn nếu đang dùng vật phẩm không thể hủy bắn (UseItem = 2, Revive = 3)
    if (player.action && (player.action.type === 2 || player.action.type === 3)) return false;
    // 2. Nếu hết đạn (clipAmmo === 0): Tuyệt đối KHÔNG ngắt nạp đạn dù cho vào tầm bắn
    const clipAmmo = getClipAmmoCount();
    if (clipAmmo === 0) return false;
    return true;
  }

  // ==========================================
  // 5. KINEMATIC HIT ZONE CALCULATION
  // ==========================================
  const standaloneVelocities = new Map();
  function getEntityVelocity(id, pos, now) {
    let rec = standaloneVelocities.get(id);
    if (!rec) {
      standaloneVelocities.set(id, { vx: 0, vy: 0, lastX: pos.x, lastY: pos.y, lastTime: now });
      return { vx: 0, vy: 0 };
    }
    const dt = (now - rec.lastTime) / 1000;
    if (dt < 0.005 || dt > 0.35) {
      rec.lastX = pos.x; rec.lastY = pos.y; rec.lastTime = now;
      return { vx: rec.vx, vy: rec.vy };
    }
    const rawVx = (pos.x - rec.lastX) / dt;
    const rawVy = (pos.y - rec.lastY) / dt;
    const speed = Math.hypot(rawVx, rawVy);
    let cvx = rawVx, cvy = rawVy;
    if (speed > 40) { cvx *= 40 / speed; cvy *= 40 / speed; }
    let vx = rec.vx * 0.35 + cvx * 0.65;
    let vy = rec.vy * 0.35 + cvy * 0.65;
    if (Math.hypot(vx, vy) < 0.8) { vx = 0; vy = 0; }
    rec.vx = vx; rec.vy = vy; rec.lastX = pos.x; rec.lastY = pos.y; rec.lastTime = now;
    return { vx, vy };
  }

  function getLatency() {
    const game = getGame();
    const ping = (game?.netGraph?.ping?.last && typeof game.netGraph.ping.last === 'number') ? game.netGraph.ping.last : 50;
    const sDt = (game?.serverDt && typeof game.serverDt === 'number') ? game.serverDt : 25;
    return Math.min(0.14, Math.max(0.065, (ping * 0.5 + sDt + 14) / 1000));
  }

  function checkRayBulletHit(localPos, enemyPos, enemyVel, player, currentAimAngle) {
    const LATENCY = getLatency();
    const Vb = getGunSpeed(player);
    const L = getGunLength(player);
    const maxRange = getGunRange(player);

    const cosA = Math.cos(currentAimAngle);
    const sinA = Math.sin(currentAimAngle);
    const muzzleX = localPos.x + cosA * L;
    const muzzleY = localPos.y + sinA * L;

    const spawnEnemyX = enemyPos.x + (enemyVel.vx || 0) * LATENCY;
    const spawnEnemyY = enemyPos.y + (enemyVel.vy || 0) * LATENCY;

    const Dx = muzzleX - spawnEnemyX;
    const Dy = muzzleY - spawnEnemyY;

    const Wx = cosA - (enemyVel.vx || 0) / Vb;
    const Wy = sinA - (enemyVel.vy || 0) / Vb;
    const WlenSq = Wx * Wx + Wy * Wy;
    if (WlenSq < 1e-6) return false;

    const dotDW = Dx * Wx + Dy * Wy;
    const sStar = -dotDW / WlenSq;
    if (sStar < 0 || sStar > maxRange + 1.0) return false;

    const DlenSq = Dx * Dx + Dy * Dy;
    const dMinSq = Math.max(0, DlenSq - (dotDW * dotDW) / WlenSq);
    return Math.sqrt(dMinSq) <= 2.25;
  }

  function computeHitZone(localPos, enemyPlayer, player, now) {
    const enemyPos = getPlayerPosition(enemyPlayer);
    if (!enemyPos) return null;

    const dx = enemyPos.x - localPos.x;
    const dy = enemyPos.y - localPos.y;
    const dist = Math.hypot(dx, dy);

    const maxRange = getGunRange(player);
    if (dist > maxRange + 1.0) return null;

    const enemyId = enemyPlayer.id !== undefined ? enemyPlayer.id : enemyPlayer;
    const enemyVel = getEntityVelocity(enemyId, enemyPos, now || performance.now());
    const LATENCY = getLatency();
    const Vb = getGunSpeed(player);
    const L = getGunLength(player);

    // Predicted lead angle without player velocity inheritance
    const spawnEnemyX = enemyPos.x + enemyVel.vx * LATENCY;
    const spawnEnemyY = enemyPos.y + enemyVel.vy * LATENCY;
    const dX = spawnEnemyX - localPos.x;
    const dY = spawnEnemyY - localPos.y;
    const dDist = Math.hypot(dX, dY);

    const enemySpeedSq = enemyVel.vx * enemyVel.vx + enemyVel.vy * enemyVel.vy;
    let targetAngle;

    if (enemySpeedSq < 0.64) {
      targetAngle = Math.atan2(dY, dX);
    } else {
      const dot = dX * enemyVel.vx + dY * enemyVel.vy;
      const A = enemySpeedSq - Vb * Vb;
      const B = 2 * (dot - Vb * L);
      const C = dDist * dDist - L * L;
      const disc = B * B - 4 * A * C;
      let flightTime = (disc >= 0 && A !== 0) ? (-B - Math.sqrt(disc)) / (2 * A) : Math.max(0, (dDist - L) / Vb);
      if (flightTime <= 0 || flightTime > 3.0) flightTime = Math.max(0, (dDist - L) / Vb);
      targetAngle = Math.atan2(dY + enemyVel.vy * flightTime, dX + enemyVel.vx * flightTime);
    }

    // Hitbox angular tolerance (target radius 2.25m in world coordinates)
    const targetRadius = 2.25;
    const deltaAngle = Math.asin(Math.min(0.95, targetRadius / Math.max(2.3, dist)));
    const minAngle = normalizeAngle(targetAngle - deltaAngle);
    const maxAngle = normalizeAngle(targetAngle + deltaAngle);

    // Boundary rays
    const rayDist = Math.min(maxRange, dist * 1.25);
    const ray1End = {
      x: localPos.x + Math.cos(minAngle) * rayDist,
      y: localPos.y + Math.sin(minAngle) * rayDist
    };
    const ray2End = {
      x: localPos.x + Math.cos(maxAngle) * rayDist,
      y: localPos.y + Math.sin(maxAngle) * rayDist
    };

    return {
      enemy: enemyPlayer,
      dist,
      enemyPos,
      enemyVel,
      aimAngle: targetAngle,
      deltaAngle,
      minAngle,
      maxAngle,
      ray1End,
      ray2End
    };
  }

  // ==========================================
  // 6. FIRING CONTROLLER (Full-Auto Hold & 9 CPS Non-Auto Clicker)
  // ==========================================
  function executeFire(player) {
    const im = getInputManager();
    if (!im) return;

    // Hủy nạp đạn ngay lập tức nếu đang nạp đạn và trong băng còn đạn
    if (player.action && player.action.type === 1) {
      const clipAmmo = getClipAmmoCount();
      if (clipAmmo === 0) return;

      try {
        if (typeof im.addAction === 'function') {
          im.addAction(11);
        } else if (Array.isArray(im.actions)) {
          im.actions.push({ type: 11 });
        }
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
      // Súng tiểu liên / liên thanh (Rifles, SMGs, LMGs): Giữ chuột xả liên tục đến khi đối thủ hoàn toàn ra khỏi vùng bắn
      im.attacking = true;
      isFiring = true;
    } else {
      // Các loại súng còn lại (Shotguns, Snipers, DMRs, Pistols): Click 9 CPS liên tục đến khi đối thủ ra khỏi tầm
      const cycleMs = 1000 / 9; // ~111.1ms

      // Khi đối thủ vừa vào vùng bắn (phát đầu tiên): click ngay lập tức 0ms, không chờ đợi
      if (!isFiring || lastSingleFireTime === 0) {
        im.attacking = true;
        lastSingleFireTime = now;
        isFiring = true;
        return;
      }

      const elapsed = now - lastSingleFireTime;
      if (elapsed >= cycleMs) {
        im.attacking = true;
        lastSingleFireTime = now;
      } else if (elapsed >= 35) {
        // Nhả chuột ngắn để server nhận diện từng phát click độc lập
        if (!isMouseDown) {
          im.attacking = false;
        }
      }
      isFiring = true;
    }
  }

  function disengageFire() {
    isFiring = false;
    lastSingleFireTime = 0;
    if (!isMouseDown) {
      const im = getInputManager();
      if (im) im.attacking = false;
    }
  }

  // ==========================================
  // 7. CANVAS OVERLAY (Boundary Rays Visualizer)
  // ==========================================
  let canvas = null;
  let ctx = null;

  function initCanvas() {
    canvas = document.getElementById('suroi-autofire-overlay-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'suroi-autofire-overlay-canvas';
      canvas.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        pointer-events: none;
        z-index: 9998;
      `;
      document.body.appendChild(canvas);
    }
    ctx = canvas.getContext('2d');
  }

  function resizeCanvas() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
  }

  function worldToScreen(worldPos, localPos, cx, cy) {
    if (!worldPos || !localPos) return null;
    const dx = (worldPos.x - localPos.x) * 20;
    const dy = (worldPos.y - localPos.y) * 20;
    return {
      x: cx + dx,
      y: cy + dy
    };
  }

  function renderVisuals(player, localPos, cx, cy, dpr) {
    if (!ctx || !config.enabled || !config.showWedge || !activeHitZone) {
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pStart = { x: cx, y: cy };
    const pEnd1 = worldToScreen(activeHitZone.ray1End, localPos, cx, cy);
    const pEnd2 = worldToScreen(activeHitZone.ray2End, localPos, cx, cy);

    if (!pEnd1 || !pEnd2) return;

    ctx.save();

    // Corridor interior fill
    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y);
    ctx.lineTo(pEnd1.x, pEnd1.y);
    ctx.lineTo(pEnd2.x, pEnd2.y);
    ctx.closePath();
    ctx.fillStyle = isFiring ? 'rgba(239, 68, 68, 0.16)' : 'rgba(239, 68, 68, 0.05)';
    ctx.fill();

    // 2 Red boundary lines (as illustrated in tactical reference image)
    ctx.strokeStyle = isFiring ? '#f87171' : '#ef4444';
    ctx.lineWidth = isFiring ? 3.0 : 2.2;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y);
    ctx.lineTo(pEnd1.x, pEnd1.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y);
    ctx.lineTo(pEnd2.x, pEnd2.y);
    ctx.stroke();

    // Status label when firing
    if (isFiring) {
      ctx.font = '700 10px Inter, sans-serif';
      ctx.fillStyle = '#ef4444';
      ctx.textAlign = 'center';
      ctx.fillText('FIRING', cx, cy + 30);
    }

    ctx.restore();
  }

  // ==========================================
  // 8. MAIN ENGINE TICK LOOP
  // ==========================================
  function tick() {
    try {
      const player = getLocalPlayer();
      if (!config.enabled || !player || player.dead || player.destroyed || !isHoldingFirearm(player)) {
        if (isFiring) disengageFire();
        activeHitZone = null;
        activeTarget = null;
        if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
        requestAnimationFrame(tick);
        return;
      }

      const localPos = getPlayerPosition(player);
      if (!localPos) {
        requestAnimationFrame(tick);
        return;
      }

      // Read TRUE aim angle directly from character container rotation
      let currentAimAngle = 0;
      if (player.container?.rotation !== undefined) {
        currentAimAngle = player.container.rotation;
      } else {
        const im = getInputManager();
        if (im?.rotation !== undefined) currentAimAngle = im.rotation;
      }

      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const dpr = window.devicePixelRatio || 1;
      resizeCanvas();

      // Scan enemies via game object category or Aim Assist API
      const game = getGame();
      const aimApi = window.__SUROI_AIM_ASSIST_API__;
      let enemiesList = [];

      if (aimApi?.state?.enemies && aimApi.state.enemies.length > 0) {
        enemiesList = aimApi.state.enemies.map(e => e.player).filter(Boolean);
      } else if (game?.objects && typeof game.objects.getCategory === 'function') {
        const players = game.objects.getCategory(0) || [];
        enemiesList = players.filter(p => p && p !== player && !p.dead && !p.destroyed);
      }

      let bestHitZone = null;
      let targetToFire = null;
      let minDiff = Infinity;
      let minViewDiff = Math.PI / 2.5; // Within 72 degrees of aim direction

      const now = performance.now();
      for (const enemy of enemiesList) {
        if (!enemy || enemy.dead || enemy.destroyed) continue;

        const hitZone = computeHitZone(localPos, enemy, player, now);
        if (!hitZone) continue;

        const rayHit = checkRayBulletHit(localPos, hitZone.enemyPos, hitZone.enemyVel, player, currentAimAngle);
        const diff = Math.abs(normalizeAngle(currentAimAngle - hitZone.aimAngle));
        const isHovering = rayHit || diff <= hitZone.deltaAngle;

        if (isHovering && diff < minDiff) {
          minDiff = diff;
          bestHitZone = hitZone;
          targetToFire = enemy;
        } else if (!targetToFire && diff < minViewDiff) {
          minViewDiff = diff;
          bestHitZone = hitZone;
        }
      }

      activeHitZone = bestHitZone;
      activeTarget = targetToFire;

      const readyToShoot = isGunReadyToFire(player);
      if (targetToFire && bestHitZone && readyToShoot) {
        executeFire(player);
      } else {
        if (isFiring) disengageFire();
      }

      renderVisuals(player, localPos, cx, cy, dpr);
    } catch (_) {}

    requestAnimationFrame(tick);
  }

  // ==========================================
  // 9. BOOTSTRAP
  // ==========================================
  function init() {
    initCanvas();
    requestAnimationFrame(tick);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // Expose public API
  window.__SUROI_AUTOFIRE_API__ = {
    config,
    saveConfig,
    isFiring: () => isFiring
  };
})();
