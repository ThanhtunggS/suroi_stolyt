/**
 * Decisive Hover Auto-Aim Controller (Zero Hesitation Lock & Return)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';
import { isMeleeWeapon, isThrowableItem } from '../data/weapons.js';
import { setNativeContainerRotation } from '../core/hooks.js';
import { updateSmoothAimAngle } from './smoothing.js';
import { syncSuroiInputManagerRotation } from './inputSync.js';

function shouldUseSmoothRotation() {
  if (config.fullAssist || config.allAutomatic) {
    return !!config.fullAssistFollowRotationSpeed;
  }
  return !!config.naturalVelocityAim;
}

export function handleDisengagedAim(rawMouseAngle, now) {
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

export function resolveDecisiveHoverAutoAim() {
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
