/**
 * Auto Fire / Triggerbot Engine
 * Automatically discharges weapon when crosshair/aim will intercept the enemy hitbox.
 * 
 * Uses exact Ray-Circle Closest Approach ballistic geometry in Suroi world coordinates:
 * - Bullet travels along ray P(s) = P_muzzle + u * s (without inheriting player velocity)
 * - Target moves along P_enemy(t) = P_enemy_spawn + V_enemy * (s / Vb)
 * - Evaluates analytical closest approach distance d_min <= 2.25 (player hitbox radius)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle, getLineCircleIntersection, doSegmentsIntersect } from '../math/geometry.js';
import { getActiveWeaponData, isMeleeWeapon, isThrowableItem } from '../data/weapons.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { checkBulletObstacleIntersection } from '../core/obstacles.js';
import { getInputManager } from '../guards.js';
import { getCalibratedLatency } from '../ballistics/intercept.js';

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
export function isGunReadyToFire(player) {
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
export function checkRayBulletHit(localPos, localVel, enemy, weapon, currentAimAngle) {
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
export function computeTargetHitZone(localPos, enemy, weapon, cx, cy) {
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
export function updateAutoFire() {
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
export function executeAutoFire(player, weapon) {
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
export function disengageAutoFire() {
  state.autoFireActive = false;
  lastSingleFireTime = 0;
  if (!state.isMouseDown) {
    const im = getInputManager();
    if (im) im.attacking = false;
  }
}

