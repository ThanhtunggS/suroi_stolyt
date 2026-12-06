/**
 * @file hotkeys.js
 * @description Input event listeners for mouse, keyboard movement, toggles, and mobile joysticks.
 */

import { state } from '../core/state.js';
import { config, saveConfig, setCombatMode } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';
import { isMovementKey, movementKeys } from '../core/kinematics.js';
import { resolveDecisiveHoverAutoAim } from '../aim/controller.js';
import { disengageAllAutomatic } from '../ai/brain.js';
import { checkAutoReload } from './autoReload.js';
import { statusDotElem, pillStatusElem, showToast, refreshDrawerToggles, updateHudTargetStatus } from './hud.js';

export function initInputListeners() {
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
