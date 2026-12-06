/**
 * Auto-Reload Engine (Intelligent Ammo & Action Check)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';

let lastAutoReloadTime = 0;

export function triggerReloadAction() {
  if (window.GameConsole && typeof window.GameConsole.handleQuery === 'function') {
    try {
      window.GameConsole.handleQuery('reload');
      return true;
    } catch (_) {}
  }

  const activeAmmoBtn = document.getElementById('weapon-clip-ammo');
  if (activeAmmoBtn) {
    try {
      activeAmmoBtn.click();
      return true;
    } catch (_) {}
  }

  return false;
}

export function checkAutoReload() {
  if (!config.enabled || (!config.autoReload && !config.allAutomatic)) return;

  const player = state.localPlayer;
  if (!player || player.destroyed || player.dead) return;

  const activeItem = player.activeItem;
  if (!activeItem || typeof activeItem.capacity !== 'number' || activeItem.capacity <= 0) {
    return;
  }

  const ammoContainer = document.getElementById('weapon-ammo-container');
  if (ammoContainer && (ammoContainer.offsetParent === null || ammoContainer.style.display === 'none' || ammoContainer.hidden)) {
    return;
  }

  const actionContainer = document.getElementById('action-container');
  if (actionContainer && actionContainer.offsetParent !== null && actionContainer.style.display !== 'none' && !actionContainer.hidden) {
    return;
  }

  const clipCountElem = document.getElementById('weapon-clip-ammo-count');
  if (!clipCountElem) return;

  const clipText = clipCountElem.textContent?.trim();
  if (clipText === undefined || clipText === '') return;
  const clipCount = parseInt(clipText, 10);
  if (isNaN(clipCount)) return;

  const hasExtMags = typeof player.hasPerk === 'function' && player.hasPerk('extended_mags');
  const targetCapacity = hasExtMags ? (activeItem.extendedCapacity || activeItem.capacity) : activeItem.capacity;
  if (clipCount >= targetCapacity) {
    return; // Clip is full
  }

  const reserveElem = document.getElementById('weapon-inventory-ammo');
  if (reserveElem) {
    const reserveText = reserveElem.textContent?.trim() || '';
    const isInfinite = reserveText === '∞';
    const reserveCount = parseInt(reserveText, 10);
    if (!isInfinite && (isNaN(reserveCount) || reserveCount <= 0)) {
      return; // Out of reserve ammo
    }
  }

  if ((state.isMouseDown || state.autoFireActive) && clipCount > 0) {
    return;
  }

  const now = performance.now();
  if (now - lastAutoReloadTime < 800) {
    return;
  }
  lastAutoReloadTime = now;

  triggerReloadAction();
}
