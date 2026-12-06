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
export function getCalibratedLatency() {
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

export function calculateBallisticIntercept(localWorldPos, localWorldVel, enemyWorldPos, enemyWorldVel, weapon) {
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
