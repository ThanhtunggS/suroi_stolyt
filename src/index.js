/**
 * @file index.js
 * @description Application entry point: initializes HUD, canvas, input listeners,
 * runs the 60fps/144fps animation loop, and exposes window.__SUROI_AIM_ASSIST_API__.
 */

import './guards.js';
import { state } from './core/state.js';
import { config, saveConfig } from './config/config.js';
import { playerRegistry, obstacleRegistry, setNativeContainerRotation } from './core/hooks.js';
import {
  getEntityKey,
  getPlayerWorldPosition,
  getLocalPlayerVelocity,
  updateEntityVelocity
} from './core/kinematics.js';
import { isMeleeWeapon, isThrowableItem } from './data/weapons.js';
import { syncSuroiInputManagerRotation } from './aim/inputSync.js';
import { resolveDecisiveHoverAutoAim } from './aim/controller.js';
import { scanGameEntities } from './scanner.js';
import { updateBulletTrajectoryAndObstruction } from './render/trajectory.js';
import { updateRicochetPrediction } from './ricochet/predictor.js';
import { updateAutoLoot } from './loot/autoLoot.js';
import { updateAutoFire } from './aim/autoFire.js';
import { updateFullAssistTargeting, updateFullAssistFiring } from './aim/fullAssist.js';
import { updateEnemyGunSightsAndAutoEvade, applyManualAutoEvade } from './aim/enemySight.js';
import { updateAllAutomaticTargeting, updateAllAutomaticActions } from './ai/brain.js';
import { updateEmoteModule } from './ai/emote.js';
import { renderVisuals } from './render/targetVisuals.js';
import { updateMapRadar } from './render/radar.js';
import { checkAutoReload } from './ui/autoReload.js';
import { initMinimalistHUD, updateHudTargetStatus } from './ui/hud.js';
import { updateAngularVelocityMeasurement, updateVelocityMeterUI } from './ui/telemetry.js';
import { initInputListeners } from './ui/hotkeys.js';
import { initOverlayCanvas } from './render/canvas.js';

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

export function init() {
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
