/**
 * Minimalist HUD Control Panel & Drawer (Zero Emojis, Functional Minimalism)
 */
import { state } from '../core/state.js';
import { config, saveConfig, setCombatMode } from '../config/config.js';
import { clamp } from '../math/geometry.js';
import { initAngularVelocityMeter, updateVelocityMeterUI } from './telemetry.js';
import { disengageAllAutomatic } from '../ai/brain.js';

export let pillStatusElem = null;
export let statusDotElem = null;
export let pillDirectionElem = null;
export let pillArrowElem = null;
export let pillDistElem = null;
export let refreshDrawerToggles = null;

let toastTimer = null;
export function showToast(message) {
  let toast = document.getElementById('suroi-toast-msg');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'suroi-toast-msg';
    toast.style.cssText = `
      position: fixed;
      top: 24px;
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
      z-index: 100002;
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

export function updateHudTargetStatus() {
  if (!pillStatusElem) return;
  const count = state.enemies.length;
  const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
  if (meleeApi && meleeApi.isPursuing) {
    pillStatusElem.textContent = 'PURSUING';
  } else if (config.allAutomatic) {
    const modeLbl = state.allAutoModeLabel || 'IDLE';
    pillStatusElem.textContent = `AUTO: ${modeLbl}`;
  } else if (config.fullAssist) {
    if (state.fullAssistFiring) {
      pillStatusElem.textContent = 'FULL: FIRING';
    } else if (state.fullAssistTarget) {
      pillStatusElem.textContent = 'FULL: AIMING';
    } else {
      pillStatusElem.textContent = count > 0 ? `FULL ASSIST (${count})` : 'FULL ASSIST';
    }
  } else if (config.autoFire) {
    if (state.autoFireActive) {
      pillStatusElem.textContent = 'FIRING';
    } else {
      pillStatusElem.textContent = count > 0 ? `AUTO FIRE (${count})` : 'AUTO FIRE';
    }
  } else if (state.hasTarget) {
    pillStatusElem.textContent = state.isAimLocked ? 'LOCKED' : 'SWEEPING';
  } else if (state.isReturningToMouse) {
    pillStatusElem.textContent = 'RETURNING';
  } else if (!config.gunAimAssist) {
    pillStatusElem.textContent = count > 0 ? `GUN OFF (${count})` : 'GUN OFF';
  } else {
    pillStatusElem.textContent = count > 0 ? `ACTIVE (${count})` : 'ACTIVE (0)';
  }

  if (statusDotElem) {
    statusDotElem.style.background = (config.gunAimAssist || config.autoFire || config.fullAssist || config.allAutomatic) ? '#ef4444' : '#64748b';
  }

  // Corner direction indicator pointing to nearest enemy
  if (pillDirectionElem && pillArrowElem && pillDistElem) {
    if (count > 0 && config.showDirectionIndicators) {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;

      let nearest = state.enemies[0];
      for (let i = 1; i < count; i++) {
        if (state.enemies[i].distFromCenter < nearest.distFromCenter) {
          nearest = state.enemies[i];
        }
      }

      const dx = nearest.screenX - cx;
      const dy = nearest.screenY - cy;
      const angle = Math.atan2(dy, dx);
      const rotDeg = Math.round((angle * 180 / Math.PI) + 90);
      const distMeters = Math.max(1, Math.round(nearest.distFromCenter / 20));

      pillArrowElem.style.transform = `rotate(${rotDeg}deg)`;
      pillDistElem.textContent = `${distMeters}m`;
      pillDirectionElem.style.display = 'inline-flex';
    } else {
      pillDirectionElem.style.display = 'none';
    }
  }
}

export function initMinimalistHUD() {
  const hudContainer = document.createElement('div');
  hudContainer.id = 'suroi-aim-assist-hud';
  hudContainer.style.cssText = `
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 10000;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
    color: #f1f5f9;
    user-select: none;
  `;

  // Pill status trigger button
  const pill = document.createElement('div');
  pill.id = 'suroi-aim-pill';
  pill.style.cssText = `
    display: flex;
    align-items: center;
    gap: 10px;
    background: rgba(15, 23, 42, 0.88);
    backdrop-filter: blur(8px);
    border: 1px solid rgba(255, 255, 255, 0.12);
    padding: 8px 16px;
    border-radius: 9999px;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    transition: background 0.2s, border-color 0.2s;
  `;

  const statusDot = document.createElement('div');
  statusDot.style.cssText = `
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${config.enabled ? '#ef4444' : '#64748b'};
    transition: background 0.2s;
  `;
  statusDotElem = statusDot;

  const pillLabel = document.createElement('span');
  pillLabel.style.fontWeight = '600';
  pillLabel.textContent = 'FREE FIRE AIM';

  const pillStatus = document.createElement('span');
  pillStatus.style.color = '#94a3b8';
  pillStatus.style.fontSize = '12px';
  pillStatus.textContent = config.enabled ? 'ACTIVE (0)' : 'OFF';
  pillStatusElem = pillStatus;

  // Corner direction indicator badge
  const pillDirection = document.createElement('div');
  pillDirection.id = 'suroi-pill-direction';
  pillDirection.style.cssText = `
    display: none;
    align-items: center;
    gap: 5px;
    padding-left: 8px;
    margin-left: 2px;
    border-left: 1px solid rgba(255, 255, 255, 0.15);
    color: #ef4444;
    font-weight: 600;
    font-size: 11px;
  `;
  pillDirectionElem = pillDirection;

  const arrowIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arrowIcon.setAttribute('width', '13');
  arrowIcon.setAttribute('height', '13');
  arrowIcon.setAttribute('viewBox', '0 0 24 24');
  arrowIcon.setAttribute('fill', 'currentColor');
  arrowIcon.style.cssText = `
    transition: transform 0.08s ease-out;
    transform-origin: center center;
    flex-shrink: 0;
  `;
  const arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrowPath.setAttribute('d', 'M12 2L4 20l8-4 8 4z');
  arrowIcon.appendChild(arrowPath);
  pillArrowElem = arrowIcon;

  const distLabel = document.createElement('span');
  distLabel.style.fontSize = '11px';
  distLabel.style.color = '#f87171';
  distLabel.textContent = '';
  pillDistElem = distLabel;

  pillDirection.appendChild(arrowIcon);
  pillDirection.appendChild(distLabel);

  pill.appendChild(statusDot);
  pill.appendChild(pillLabel);
  pill.appendChild(pillStatus);
  pill.appendChild(pillDirection);

  // Settings drawer with categorized sections
  const drawer = document.createElement('div');
  drawer.id = 'suroi-aim-drawer';
  drawer.style.cssText = `
    display: none;
    position: absolute;
    bottom: 48px;
    right: 0;
    width: 340px;
    max-height: 480px;
    background: rgba(15, 23, 42, 0.96);
    backdrop-filter: blur(16px);
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 12px;
    padding: 16px;
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.5);
    flex-direction: column;
    gap: 12px;
    box-sizing: border-box;
    overflow-y: auto;
  `;

  const drawerHeader = document.createElement('div');
  drawerHeader.style.cssText = `
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 8px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  `;

  const drawerTitle = document.createElement('div');
  drawerTitle.style.fontWeight = '700';
  drawerTitle.style.fontSize = '12px';
  drawerTitle.style.letterSpacing = '0.5px';
  drawerTitle.textContent = 'STOLYT SUROI';

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Close';
  closeBtn.style.cssText = `
    background: transparent;
    border: none;
    color: #94a3b8;
    cursor: pointer;
    font-size: 11px;
    padding: 3px 6px;
    border-radius: 4px;
  `;
  closeBtn.onclick = () => { drawer.style.display = 'none'; };

  drawerHeader.appendChild(drawerTitle);
  drawerHeader.appendChild(closeBtn);
  drawer.appendChild(drawerHeader);

  // Segmented tab navigation (Guns, Melee, Grenades, General)
  const tabContainer = document.createElement('div');
  tabContainer.style.cssText = `
    display: flex;
    flex-wrap: wrap;
    background: rgba(30, 41, 59, 0.7);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 8px;
    padding: 3px;
    gap: 2px;
  `;

  const tabs = [
    { id: 'guns', label: 'GUNS' },
    { id: 'autofire', label: 'AUTO FIRE' },
    { id: 'fullassist', label: 'FULL ASSIST' },
    { id: 'allauto', label: 'ALL AUTO' },
    { id: 'melee', label: 'MELEE' },
    { id: 'frag', label: 'GRENADES' },
    { id: 'general', label: 'GENERAL' }
  ];

  const tabButtons = {};
  const panels = {};

  const toggleUpdaters = [];

  function createToggle(label, key, moduleType, badgeText, onChange) {
    const row = document.createElement('div');
    row.style.cssText = `
      display: flex;
      justify-content: space-between;
      align-items: center;
    `;

    const lblContainer = document.createElement('div');
    lblContainer.style.cssText = 'display: flex; align-items: center; gap: 6px;';

    const lbl = document.createElement('span');
    lbl.style.fontSize = '12px';
    lbl.style.color = '#cbd5e1';
    lbl.textContent = label;
    lblContainer.appendChild(lbl);

    if (badgeText) {
      const badge = document.createElement('span');
      badge.style.cssText = `
        font-size: 10px;
        font-weight: 700;
        color: #38bdf8;
        background: rgba(56, 189, 248, 0.15);
        border: 1px solid rgba(56, 189, 248, 0.3);
        padding: 1px 5px;
        border-radius: 4px;
      `;
      badge.textContent = badgeText;
      lblContainer.appendChild(badge);
    }

    function getTargetConfig() {
      if (moduleType === 'melee') {
        return window.__SUROI_MELEE_ASSIST_API__?.config;
      }
      if (moduleType === 'frag') {
        return window.__SUROI_FRAG_ASSIST_API__?.config;
      }
      return config;
    }

    function saveTargetConfig() {
      if (moduleType === 'melee') {
        window.__SUROI_MELEE_ASSIST_API__?.saveConfig?.();
      } else if (moduleType === 'frag') {
        window.__SUROI_FRAG_ASSIST_API__?.saveConfig?.();
      } else {
        saveConfig();
      }
    }

    const btn = document.createElement('button');
    btn.style.cssText = `
      color: #ffffff;
      border: none;
      border-radius: 6px;
      padding: 4px 12px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s;
    `;

    function updateBtnState() {
      const cfg = getTargetConfig();
      const isVal = cfg ? !!cfg[key] : false;
      btn.textContent = isVal ? 'ENABLED' : 'DISABLED';
      btn.style.background = isVal ? '#ef4444' : '#334155';
    }
    updateBtnState();
    toggleUpdaters.push(updateBtnState);

    btn.onclick = () => {
      const cfg = getTargetConfig();
      if (cfg) {
        if (key === 'gunAimAssist' || key === 'autoFire' || key === 'fullAssist' || key === 'allAutomatic') {
          const turningOffAllAuto = config.allAutomatic && (key !== 'allAutomatic' || cfg[key]);
          // Mutually exclusive modes: turning one on turns the others off
          setCombatMode(cfg[key] ? 'none' : key);
          if (turningOffAllAuto && !config.allAutomatic) {
            disengageAllAutomatic();
          }
        } else {
          cfg[key] = !cfg[key];
        }
        config.enabled = true;
        saveTargetConfig();
        updateBtnState();
        refreshDrawerToggles();
        if (onChange) onChange(cfg[key]);
      }
    };

    row.appendChild(lblContainer);
    row.appendChild(btn);
    return row;
  }

  refreshDrawerToggles = function () {
    for (const updater of toggleUpdaters) {
      try { updater(); } catch (_) {}
    }
  };

  // 1. GUNS PANEL
  const gunsPanel = document.createElement('div');
  gunsPanel.style.cssText = 'display: flex; flex-direction: column; gap: 10px;';
  panels.guns = gunsPanel;

  const weaponInfoRow = document.createElement('div');
  weaponInfoRow.style.cssText = `
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: rgba(30, 41, 59, 0.6);
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.05);
    font-size: 11px;
  `;
  const weaponLabel = document.createElement('span');
  weaponLabel.style.color = '#94a3b8';
  weaponLabel.textContent = 'Active Weapon';
  const weaponVal = document.createElement('span');
  weaponVal.style.fontWeight = '600';
  weaponVal.style.color = '#38bdf8';
  weaponVal.textContent = `${state.activeWeaponName} (${state.activeWeaponSpeed} u/s)`;

  setInterval(() => {
    weaponVal.textContent = `${state.activeWeaponName} (${state.activeWeaponSpeed} u/s)`;
  }, 500);

  weaponInfoRow.appendChild(weaponLabel);
  weaponInfoRow.appendChild(weaponVal);
  gunsPanel.appendChild(weaponInfoRow);

  gunsPanel.appendChild(createToggle('Master Gun Aim', 'gunAimAssist', 'guns', '[V]', (val) => {
    saveConfig();
    updateHudTargetStatus();
    refreshDrawerToggles();
  }));

  const speedSliderContainer = document.createElement('div');
  speedSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
  speedSliderContainer.style.display = config.naturalVelocityAim ? 'flex' : 'none';

  const speedSliderHeader = document.createElement('div');
  speedSliderHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
  const speedSliderTitle = document.createElement('span');
  speedSliderTitle.textContent = 'Entry Rotation Speed';
  const speedSliderValueDisplay = document.createElement('span');
  speedSliderValueDisplay.style.fontWeight = '600';
  speedSliderValueDisplay.style.color = '#ef4444';
  speedSliderValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;

  speedSliderHeader.appendChild(speedSliderTitle);
  speedSliderHeader.appendChild(speedSliderValueDisplay);

  const speedRangeInput = document.createElement('input');
  speedRangeInput.type = 'range';
  speedRangeInput.min = '5';
  speedRangeInput.max = '80';
  speedRangeInput.step = '1';
  speedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
  speedRangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';

  speedRangeInput.oninput = (e) => {
    const val = parseFloat(e.target.value);
    config.lockAngularVelocity = val;
    config.returnAngularVelocity = val;
    speedSliderValueDisplay.textContent = `${val.toFixed(0)} rad/s`;
    saveConfig();
    refreshDrawerToggles();
  };

  speedSliderContainer.appendChild(speedSliderHeader);
  speedSliderContainer.appendChild(speedRangeInput);

  gunsPanel.appendChild(createToggle('Natural Velocity Aim', 'naturalVelocityAim', 'guns', 'FAST', (val) => {
    speedSliderContainer.style.display = val ? 'flex' : 'none';
  }));
  gunsPanel.appendChild(speedSliderContainer);

  toggleUpdaters.push(() => {
    speedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
    speedSliderValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
    speedSliderContainer.style.display = config.naturalVelocityAim ? 'flex' : 'none';
  });
  gunsPanel.appendChild(createToggle('Angular Velocity Meter', 'showAngularVelocityMeter', 'guns', '', () => {
    updateVelocityMeterUI();
  }));
  gunsPanel.appendChild(createToggle('Weapon Lead Prediction', 'leadPrediction', 'guns'));
  gunsPanel.appendChild(createToggle('Distance-Adaptive Scaling', 'adaptiveRadius', 'guns'));

  // Red zone size slider
  const sliderContainer = document.createElement('div');
  sliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';

  const sliderHeader = document.createElement('div');
  sliderHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
  const sliderTitle = document.createElement('span');
  sliderTitle.textContent = 'Red Zone Size';
  const sliderValueDisplay = document.createElement('span');
  sliderValueDisplay.style.fontWeight = '600';
  sliderValueDisplay.style.color = '#ef4444';
  sliderValueDisplay.textContent = `${(config.zoneScale || 1.5).toFixed(1)}x`;

  sliderHeader.appendChild(sliderTitle);
  sliderHeader.appendChild(sliderValueDisplay);

  const rangeInput = document.createElement('input');
  rangeInput.type = 'range';
  rangeInput.min = '1.0';
  rangeInput.max = '3.0';
  rangeInput.step = '0.1';
  rangeInput.value = (config.zoneScale || 1.5).toString();
  rangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';

  rangeInput.oninput = (e) => {
    const val = parseFloat(e.target.value);
    config.zoneScale = clamp(val, 1.0, 3.0);
    sliderValueDisplay.textContent = `${config.zoneScale.toFixed(1)}x`;
    saveConfig();
  };

  sliderContainer.appendChild(sliderHeader);
  sliderContainer.appendChild(rangeInput);
  gunsPanel.appendChild(sliderContainer);

  gunsPanel.appendChild(createToggle('Red Assist Circle', 'showAssistCircle', 'guns'));
  gunsPanel.appendChild(createToggle('Red Crosshair Indicator', 'showRedCrosshair', 'guns'));
  gunsPanel.appendChild(createToggle('Bullet Trajectory Preview', 'bulletTrajectoryPreview', 'guns'));
  gunsPanel.appendChild(createToggle('Auto Cease-Fire on Obstacle', 'autoCeaseFire', 'guns'));
  gunsPanel.appendChild(createToggle('Ricochet Trickshot Predictor', 'ricochetPrediction', 'guns'));
  gunsPanel.appendChild(createToggle('Auto Reload Weapon', 'autoReload', 'guns'));
  gunsPanel.appendChild(createToggle('Shoot While Reloading', 'shootWhileReloading', 'guns'));

  // 2. AUTO FIRE PANEL
  const autoFirePanel = document.createElement('div');
  autoFirePanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
  panels.autofire = autoFirePanel;

  autoFirePanel.appendChild(createToggle('Master Auto Fire', 'autoFire', 'guns', '[Y]', (val) => {
    showToast(`Auto Fire: ${val ? 'ENABLED (other modes OFF)' : 'DISABLED'} [Y]`);
    saveConfig();
    updateHudTargetStatus();
    refreshDrawerToggles();
  }));

  autoFirePanel.appendChild(createToggle('Shoot While Reloading', 'shootWhileReloading', 'guns'));
  autoFirePanel.appendChild(createToggle('Visual Hit Zone Corridor', 'autoFireShowWedge', 'guns'));

  const autoFireNote = document.createElement('div');
  autoFireNote.style.cssText = `
    background: rgba(30, 41, 59, 0.45);
    border: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 11px;
    color: #94a3b8;
    line-height: 1.4;
  `;
  autoFireNote.textContent = 'Auto-fire triggers when aiming into enemy kinematic hit zone with line-of-sight clearance. Supports shooting during reload to cancel reload animation immediately. Full-auto weapons hold attack; semi-auto, single, shotguns, and snipers rapid-click at 9 CPS. Hotkey: [Y]';
  autoFirePanel.appendChild(autoFireNote);

  // 2b. FULL ASSIST PANEL
  const fullAssistPanel = document.createElement('div');
  fullAssistPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
  panels.fullassist = fullAssistPanel;

  fullAssistPanel.appendChild(createToggle('Master Full Assist', 'fullAssist', 'guns', '[H]', (val) => {
    showToast(`Full Assist: ${val ? 'ENABLED (other modes OFF)' : 'DISABLED'} [H]`);
    saveConfig();
    updateHudTargetStatus();
    refreshDrawerToggles();
  }));

  const faSpeedSliderContainer = document.createElement('div');
  faSpeedSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
  faSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';

  const faSpeedHeader = document.createElement('div');
  faSpeedHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
  const faSpeedTitle = document.createElement('span');
  faSpeedTitle.textContent = 'Rotation Speed';
  const faSpeedValueDisplay = document.createElement('span');
  faSpeedValueDisplay.style.fontWeight = '600';
  faSpeedValueDisplay.style.color = '#ef4444';
  faSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
  faSpeedHeader.appendChild(faSpeedTitle);
  faSpeedHeader.appendChild(faSpeedValueDisplay);

  const faSpeedRangeInput = document.createElement('input');
  faSpeedRangeInput.type = 'range';
  faSpeedRangeInput.min = '5';
  faSpeedRangeInput.max = '80';
  faSpeedRangeInput.step = '1';
  faSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
  faSpeedRangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';
  faSpeedRangeInput.oninput = (e) => {
    const val = parseFloat(e.target.value);
    config.lockAngularVelocity = val;
    config.returnAngularVelocity = val;
    faSpeedValueDisplay.textContent = `${val.toFixed(0)} rad/s`;
    saveConfig();
    refreshDrawerToggles();
  };
  faSpeedSliderContainer.appendChild(faSpeedHeader);
  faSpeedSliderContainer.appendChild(faSpeedRangeInput);

  fullAssistPanel.appendChild(createToggle('Follow Rotation Speed', 'fullAssistFollowRotationSpeed', 'guns', '', (val) => {
    faSpeedSliderContainer.style.display = val ? 'flex' : 'none';
  }));
  fullAssistPanel.appendChild(faSpeedSliderContainer);

  toggleUpdaters.push(() => {
    faSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
    faSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
    faSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';
  });

  fullAssistPanel.appendChild(createToggle('Shoot While Reloading', 'shootWhileReloading', 'guns'));
  fullAssistPanel.appendChild(createToggle('Weapon Lead Prediction', 'leadPrediction', 'guns'));
  fullAssistPanel.appendChild(createToggle('Ricochet Trickshot Predictor', 'ricochetPrediction', 'guns'));

  const fullAssistNote = document.createElement('div');
  fullAssistNote.style.cssText = autoFireNote.style.cssText;
  fullAssistNote.textContent = 'Draws a bullet line from the muzzle to the predicted position of every scanned enemy (green = clear, red = blocked, grey = out of range). Automatically rotates toward a clear target at your Entry Rotation Speed and fires: hold attack for full-auto guns, rapid clicks for snipers/semi-auto. Only one of Aim Assist / Auto Fire / Full Assist can be active at a time. Hotkey: [H]';
  fullAssistPanel.appendChild(fullAssistNote);

  // 2c. ALL AUTOMATIC PANEL
  const allAutoPanel = document.createElement('div');
  allAutoPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
  panels.allauto = allAutoPanel;

  const aaTelemetryRow = document.createElement('div');
  aaTelemetryRow.style.cssText = `
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: rgba(30, 41, 59, 0.6);
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.05);
    font-size: 11px;
  `;
  const aaTelemetryLabel = document.createElement('span');
  aaTelemetryLabel.style.color = '#94a3b8';
  aaTelemetryLabel.textContent = 'AI Status';
  const aaTelemetryVal = document.createElement('span');
  aaTelemetryVal.style.fontWeight = '600';
  aaTelemetryVal.style.color = '#38bdf8';
  aaTelemetryVal.textContent = `${state.allAutoModeLabel || 'IDLE'}`;
  setInterval(() => {
    const lbl = state.allAutoModeLabel || 'IDLE';
    const goal = state.allAutoGoalLabel ? ` - ${state.allAutoGoalLabel}` : '';
    aaTelemetryVal.textContent = `${lbl}${goal}`;
  }, 250);
  aaTelemetryRow.appendChild(aaTelemetryLabel);
  aaTelemetryRow.appendChild(aaTelemetryVal);
  allAutoPanel.appendChild(aaTelemetryRow);

  allAutoPanel.appendChild(createToggle('Master All Automatic', 'allAutomatic', 'guns', '[J]', (val) => {
    if (!val) disengageAllAutomatic();
    showToast(`All Automatic: ${val ? 'ENABLED (other modes OFF)' : 'DISABLED'} [J]`);
    saveConfig();
    updateHudTargetStatus();
    refreshDrawerToggles();
  }));

  const aaSpeedSliderContainer = document.createElement('div');
  aaSpeedSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
  aaSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';

  const aaSpeedHeader = document.createElement('div');
  aaSpeedHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
  const aaSpeedTitle = document.createElement('span');
  aaSpeedTitle.textContent = 'Rotation Speed';
  const aaSpeedValueDisplay = document.createElement('span');
  aaSpeedValueDisplay.style.fontWeight = '600';
  aaSpeedValueDisplay.style.color = '#ef4444';
  aaSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
  aaSpeedHeader.appendChild(aaSpeedTitle);
  aaSpeedHeader.appendChild(aaSpeedValueDisplay);

  const aaSpeedRangeInput = document.createElement('input');
  aaSpeedRangeInput.type = 'range';
  aaSpeedRangeInput.min = '5';
  aaSpeedRangeInput.max = '80';
  aaSpeedRangeInput.step = '1';
  aaSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
  aaSpeedRangeInput.style.cssText = 'width: 100%; accent-color: #ef4444; cursor: pointer;';
  aaSpeedRangeInput.oninput = (e) => {
    const val = parseFloat(e.target.value);
    config.lockAngularVelocity = val;
    config.returnAngularVelocity = val;
    aaSpeedValueDisplay.textContent = `${val.toFixed(0)} rad/s`;
    saveConfig();
    refreshDrawerToggles();
  };
  aaSpeedSliderContainer.appendChild(aaSpeedHeader);
  aaSpeedSliderContainer.appendChild(aaSpeedRangeInput);

  allAutoPanel.appendChild(createToggle('Follow Rotation Speed', 'fullAssistFollowRotationSpeed', 'guns', '', (val) => {
    aaSpeedSliderContainer.style.display = val ? 'flex' : 'none';
  }));
  allAutoPanel.appendChild(aaSpeedSliderContainer);

  allAutoPanel.appendChild(createToggle('Retreat & Auto-Heal', 'allAutoHealRetreat', 'guns'));

  const aaRetreatSliderContainer = document.createElement('div');
  aaRetreatSliderContainer.style.cssText = 'display: flex; flex-direction: column; gap: 4px; padding-top: 2px;';
  aaRetreatSliderContainer.style.display = config.allAutoHealRetreat ? 'flex' : 'none';

  const aaRetreatHeader = document.createElement('div');
  aaRetreatHeader.style.cssText = 'display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #cbd5e1;';
  const aaRetreatTitle = document.createElement('span');
  aaRetreatTitle.textContent = 'Retreat HP Threshold';
  const aaRetreatValueDisplay = document.createElement('span');
  aaRetreatValueDisplay.style.fontWeight = '600';
  aaRetreatValueDisplay.style.color = '#22c55e';
  aaRetreatValueDisplay.textContent = `${Math.round(config.allAutoRetreatHp || 55)}%`;
  aaRetreatHeader.appendChild(aaRetreatTitle);
  aaRetreatHeader.appendChild(aaRetreatValueDisplay);

  const aaRetreatRangeInput = document.createElement('input');
  aaRetreatRangeInput.type = 'range';
  aaRetreatRangeInput.min = '25';
  aaRetreatRangeInput.max = '80';
  aaRetreatRangeInput.step = '5';
  aaRetreatRangeInput.value = (config.allAutoRetreatHp || 55).toString();
  aaRetreatRangeInput.style.cssText = 'width: 100%; accent-color: #22c55e; cursor: pointer;';
  aaRetreatRangeInput.oninput = (e) => {
    const val = parseFloat(e.target.value);
    config.allAutoRetreatHp = clamp(val, 25, 80);
    aaRetreatValueDisplay.textContent = `${Math.round(config.allAutoRetreatHp)}%`;
    saveConfig();
  };
  aaRetreatSliderContainer.appendChild(aaRetreatHeader);
  aaRetreatSliderContainer.appendChild(aaRetreatRangeInput);
  allAutoPanel.appendChild(aaRetreatSliderContainer);

  toggleUpdaters.push(() => {
    aaSpeedRangeInput.value = (config.lockAngularVelocity || 30.0).toString();
    aaSpeedValueDisplay.textContent = `${(config.lockAngularVelocity || 30.0).toFixed(0)} rad/s`;
    aaSpeedSliderContainer.style.display = config.fullAssistFollowRotationSpeed ? 'flex' : 'none';
    aaRetreatRangeInput.value = (config.allAutoRetreatHp || 55).toString();
    aaRetreatValueDisplay.textContent = `${Math.round(config.allAutoRetreatHp || 55)}%`;
    aaRetreatSliderContainer.style.display = config.allAutoHealRetreat ? 'flex' : 'none';
  });

  allAutoPanel.appendChild(createToggle('Break Crates & Toilets (Cola)', 'allAutoBreakContainers', 'guns'));
  allAutoPanel.appendChild(createToggle('Hunt & Engage Enemies', 'allAutoHuntEnemies', 'guns'));
  allAutoPanel.appendChild(createToggle('Auto Evade (Bot)', 'allAutoAutoEvade', 'guns', 'EVADE'));
  allAutoPanel.appendChild(createToggle('Gun Only Combat', 'allAutoGunOnly', 'guns', 'GUN', (val) => {
    showToast(val ? 'All Auto: GUN ONLY (Melee <0.5m OFF)' : 'All Auto: Hybrid Combat');
  }));
  allAutoPanel.appendChild(createToggle('AI Path & Target Visuals', 'allAutoShowVisuals', 'guns'));
  allAutoPanel.appendChild(createToggle('Highlight Obstacles & Stairs', 'allAutoShowObstacles', 'guns'));
  allAutoPanel.appendChild(createToggle('Auto Rejoin After Match', 'allAutoAutoRejoin', 'guns'));

  const allAutoNote = document.createElement('div');
  allAutoNote.style.cssText = autoFireNote.style.cssText;
  allAutoNote.textContent = 'Autonomous AI: Decoupled Navigation (0-100 Utility Matrix, Multi-Goal Tour, 2D Grid A*, Stair Router, Auto Evade) + 4-Tier Action Layer (Combat > Heal > Reload > Adrenaline) with <0.5m Melee Override. Hotkey: [J]';
  allAutoPanel.appendChild(allAutoNote);

  // 3. MELEE PANEL
  const meleePanel = document.createElement('div');
  meleePanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
  panels.melee = meleePanel;

  meleePanel.appendChild(createToggle('Target Pursuit Run', 'enabled', 'melee'));
  meleePanel.appendChild(createToggle('Pursuit Target Indicator', 'showIndicator', 'melee'));

  // 3. GRENADES PANEL
  const fragPanel = document.createElement('div');
  fragPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
  panels.frag = fragPanel;

  fragPanel.appendChild(createToggle('Master Grenade Assist', 'enabled', 'frag'));
  fragPanel.appendChild(createToggle('Obstacle Bypass & Penetration', 'penetrateObstacles', 'frag', '[P]'));
  fragPanel.appendChild(createToggle('Airburst Auto-Throw', 'autoThrow', 'frag'));
  fragPanel.appendChild(createToggle('Suicide Prevention', 'suicidePrevention', 'frag'));
  fragPanel.appendChild(createToggle('Trajectory & Blast Circle', 'showTrajectory', 'frag'));
  fragPanel.appendChild(createToggle('Countdown HUD Timer', 'showCountdownHUD', 'frag'));
  fragPanel.appendChild(createToggle('Highlight Enemy Grenades & C4', 'highlightGrenades', 'general'));
  fragPanel.appendChild(createToggle('Grenade Detonation Countdown', 'showGrenadeTimer', 'general'));
  fragPanel.appendChild(createToggle('Explosion Blast Danger Zone', 'showGrenadeBlastRadius', 'general'));

  const fragNote = document.createElement('div');
  fragNote.style.cssText = `
    background: rgba(30, 41, 59, 0.45);
    border: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 11px;
    color: #94a3b8;
    line-height: 1.4;
  `;
  fragNote.textContent = 'Preset >2x throw force, container bypass airburst solver, and real-time obstacle clearance active. Hotkey: [P]';
  fragPanel.appendChild(fragNote);

  // 4. GENERAL PANEL
  const generalPanel = document.createElement('div');
  generalPanel.style.cssText = 'display: none; flex-direction: column; gap: 10px;';
  panels.general = generalPanel;

  const enemySightSubContainer = document.createElement('div');
  enemySightSubContainer.style.cssText = `
    display: ${config.enemyGunSight ? 'flex' : 'none'};
    flex-direction: column;
    gap: 8px;
    padding-left: 12px;
    border-left: 2px solid rgba(251, 146, 60, 0.4);
  `;
  enemySightSubContainer.appendChild(createToggle('Enemy Ricochet Sight', 'enemyGunSightRicochet', 'general'));
  enemySightSubContainer.appendChild(createToggle('Auto Evade (Manual)', 'autoEvade', 'general', 'NON-BOT'));

  generalPanel.appendChild(createToggle('Enemy Gun Sight', 'enemyGunSight', 'general', 'CORE', (val) => {
    enemySightSubContainer.style.display = val ? 'flex' : 'none';
  }));
  generalPanel.appendChild(enemySightSubContainer);

  toggleUpdaters.push(() => {
    enemySightSubContainer.style.display = config.enemyGunSight ? 'flex' : 'none';
  });

  generalPanel.appendChild(createToggle('Enemy Direction Indicator', 'showDirectionIndicators', 'general'));
  generalPanel.appendChild(createToggle('Damage Dealt Bar (10s Reset)', 'showEnemyHealth', 'general'));
  generalPanel.appendChild(createToggle('Floating Damage Text', 'showFloatingDamage', 'general'));
  generalPanel.appendChild(createToggle('Highlight Grenades & C4', 'highlightGrenades', 'general'));
  generalPanel.appendChild(createToggle('Grenade Countdown Timer', 'showGrenadeTimer', 'general'));
  generalPanel.appendChild(createToggle('Grenade Blast Radius Zone', 'showGrenadeBlastRadius', 'general'));
  generalPanel.appendChild(createToggle('Bunker Glitch Alert [B]', 'showBunkerGlitchZone', 'general'));
  generalPanel.appendChild(createToggle('Show Players on Map (Radar)', 'showMapRadar', 'general'));
  generalPanel.appendChild(createToggle('Angular Velocity Meter', 'showAngularVelocityMeter', 'general', '', () => {
    updateVelocityMeterUI();
  }));
  generalPanel.appendChild(createToggle('Auto Loot (no weapons)', 'autoLoot', 'general'));
  generalPanel.appendChild(createToggle('  Loot Ammo', 'autoLootAmmo', 'general'));
  generalPanel.appendChild(createToggle('  Loot Healing / Supplies', 'autoLootHealing', 'general'));
  generalPanel.appendChild(createToggle('  Loot Grenades', 'autoLootThrowables', 'general'));
  generalPanel.appendChild(createToggle('  Loot Armor / Pack (Higher Lv)', 'autoLootArmor', 'general'));
  generalPanel.appendChild(createToggle('Target Dummies / Bots', 'targetDummies', 'general'));
  generalPanel.appendChild(createToggle('Target Teammates (Demo)', 'targetTeammates', 'general'));

  function switchTab(targetId) {
    tabs.forEach(t => {
      const btn = tabButtons[t.id];
      const panel = panels[t.id];
      const isActive = t.id === targetId;
      btn.style.background = isActive ? '#ef4444' : 'transparent';
      btn.style.color = isActive ? '#ffffff' : '#94a3b8';
      btn.style.fontWeight = isActive ? '700' : '500';
      panel.style.display = isActive ? 'flex' : 'none';
    });
    refreshDrawerToggles();
  }

  tabs.forEach(t => {
    const btn = document.createElement('button');
    btn.textContent = t.label;
    btn.style.cssText = `
      flex: 1 0 auto;
      min-width: 62px;
      text-align: center;
      font-size: 10px;
      font-weight: ${t.id === 'guns' ? '700' : '500'};
      padding: 5px 4px;
      border: none;
      border-radius: 6px;
      cursor: pointer;
      background: ${t.id === 'guns' ? '#ef4444' : 'transparent'};
      color: ${t.id === 'guns' ? '#ffffff' : '#94a3b8'};
      transition: background 0.15s, color 0.15s;
    `;
    btn.onclick = () => switchTab(t.id);
    tabButtons[t.id] = btn;
    tabContainer.appendChild(btn);
  });

  drawer.appendChild(tabContainer);
  drawer.appendChild(gunsPanel);
  drawer.appendChild(autoFirePanel);
  drawer.appendChild(fullAssistPanel);
  drawer.appendChild(allAutoPanel);
  drawer.appendChild(meleePanel);
  drawer.appendChild(fragPanel);
  drawer.appendChild(generalPanel);

  pill.onclick = () => {
    const isHidden = drawer.style.display === 'none';
    drawer.style.display = isHidden ? 'flex' : 'none';
    if (isHidden) {
      refreshDrawerToggles();
    }
  };

  hudContainer.appendChild(drawer);
  hudContainer.appendChild(initAngularVelocityMeter());
  hudContainer.appendChild(pill);
  document.body.appendChild(hudContainer);
}
