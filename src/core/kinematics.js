/**
 * Pure World Kinematics & Velocity Measurement (WASD + EMA Filter)
 */

export function getPlayerWorldPosition(player) {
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

export const movementKeys = {
  up: false,
  down: false,
  left: false,
  right: false
};

export function isMovementKey(e) {
  const k = e.key ? e.key.toLowerCase() : '';
  const code = e.code || '';
  if (k === 'w' || code === 'KeyW' || k === 'arrowup') return 'up';
  if (k === 's' || code === 'KeyS' || k === 'arrowdown') return 'down';
  if (k === 'a' || code === 'KeyA' || k === 'arrowleft') return 'left';
  if (k === 'd' || code === 'KeyD' || k === 'arrowright') return 'right';
  return null;
}

export const trackedWorldVelocities = new Map(); // id -> { vx, vy, lastX, lastY, lastTime }

export function getEntityKey(player) {
  if (!player) return null;
  return player.id !== undefined ? player.id : (player.definition?.idString || player);
}

export function updateEntityVelocity(id, worldPos, now) {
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

export function getLocalPlayerVelocity(localPlayer, localWorldPos, now) {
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
