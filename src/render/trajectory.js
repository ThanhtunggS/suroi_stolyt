/**
 * Ballistic Trajectory Raycast Preview & Obstacle Collision Renderer
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { getActiveWeaponData } from '../data/weapons.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { canReflectBullets, checkBulletObstacleIntersection } from '../core/obstacles.js';
import { overlayCtx, worldToScreen } from './canvas.js';
import { getInputManager } from '../guards.js';

export function updateBulletTrajectoryAndObstruction() {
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

export function renderBulletTrajectoryPreview(cx, cy) {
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
