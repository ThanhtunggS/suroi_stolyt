/**
 * Real-Time Angular Velocity Telemetry Engine & UI Meter
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';

let lastMeasuredAimAngle = null;
let lastMeasuredAimTime = 0;
let smoothedAngularVelocityDeg = 0;
let smoothedAngularVelocityRad = 0;
let velocityMeterElem = null;
let velocityValElem = null;
let velocityRadElem = null;
let velocityBarElem = null;

export function updateAngularVelocityMeasurement(now) {
  if (lastMeasuredAimAngle === null || lastMeasuredAimTime === 0) {
    lastMeasuredAimAngle = state.assistedAngle;
    lastMeasuredAimTime = now;
    return;
  }

  const dt = (now - lastMeasuredAimTime) / 1000;
  if (dt > 0.002 && dt < 0.2) {
    const angleDiff = Math.abs(normalizeAngle(state.assistedAngle - lastMeasuredAimAngle));
    const currentRadPerSec = angleDiff / dt;
    const currentDegPerSec = currentRadPerSec * (180 / Math.PI);

    const alpha = Math.min(1.0, dt * 14.0);
    smoothedAngularVelocityRad = smoothedAngularVelocityRad * (1.0 - alpha) + currentRadPerSec * alpha;
    smoothedAngularVelocityDeg = smoothedAngularVelocityDeg * (1.0 - alpha) + currentDegPerSec * alpha;
  } else if (dt >= 0.2) {
    smoothedAngularVelocityRad *= 0.5;
    smoothedAngularVelocityDeg *= 0.5;
  }

  if (smoothedAngularVelocityDeg < 0.8) {
    smoothedAngularVelocityDeg = 0;
    smoothedAngularVelocityRad = 0;
  }

  lastMeasuredAimAngle = state.assistedAngle;
  lastMeasuredAimTime = now;
}

export function initAngularVelocityMeter() {
  const meter = document.createElement('div');
  meter.id = 'suroi-angular-velocity-meter';
  meter.style.cssText = `
    display: ${config.showAngularVelocityMeter ? 'flex' : 'none'};
    flex-direction: column;
    gap: 5px;
    margin-bottom: 8px;
    background: rgba(15, 23, 42, 0.88);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 8px;
    padding: 8px 12px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    min-width: 175px;
  `;

  const header = document.createElement('div');
  header.style.cssText = 'display: flex; justify-content: space-between; align-items: baseline;';

  const title = document.createElement('span');
  title.style.cssText = 'font-size: 10px; font-weight: 700; color: #94a3b8; letter-spacing: 0.5px; text-transform: uppercase;';
  title.textContent = 'Angular Velocity';

  const valDeg = document.createElement('span');
  valDeg.style.cssText = 'font-size: 13px; font-weight: 700; color: #38bdf8; font-variant-numeric: tabular-nums;';
  valDeg.textContent = '0 deg/s';

  header.appendChild(title);
  header.appendChild(valDeg);

  const subRow = document.createElement('div');
  subRow.style.cssText = 'display: flex; justify-content: space-between; align-items: center; gap: 8px;';

  const barBg = document.createElement('div');
  barBg.style.cssText = 'flex: 1; height: 4px; background: rgba(51, 65, 85, 0.6); border-radius: 2px; overflow: hidden;';

  const barFill = document.createElement('div');
  barFill.style.cssText = 'height: 100%; width: 0%; background: #38bdf8; border-radius: 2px; transition: width 0.06s ease-out;';
  barBg.appendChild(barFill);

  const valRad = document.createElement('span');
  valRad.style.cssText = 'font-size: 10px; font-weight: 600; color: #64748b; font-variant-numeric: tabular-nums; min-width: 50px; text-align: right;';
  valRad.textContent = '0.0 rad/s';

  subRow.appendChild(barBg);
  subRow.appendChild(valRad);

  meter.appendChild(header);
  meter.appendChild(subRow);

  velocityMeterElem = meter;
  velocityValElem = valDeg;
  velocityRadElem = valRad;
  velocityBarElem = barFill;

  return meter;
}

export function updateVelocityMeterUI() {
  if (!velocityMeterElem) return;
  if (!config.showAngularVelocityMeter) {
    velocityMeterElem.style.display = 'none';
    return;
  }
  velocityMeterElem.style.display = 'flex';

  const deg = Math.round(smoothedAngularVelocityDeg);
  const rad = smoothedAngularVelocityRad.toFixed(1);

  velocityValElem.textContent = `${deg} deg/s`;
  velocityRadElem.textContent = `${rad} rad/s`;

  const pct = Math.min(100, Math.round((smoothedAngularVelocityDeg / 2000) * 100));
  velocityBarElem.style.width = `${pct}%`;

  if (smoothedAngularVelocityDeg > 1400) {
    velocityValElem.style.color = '#ef4444';
    velocityBarElem.style.background = '#ef4444';
  } else if (smoothedAngularVelocityDeg > 700) {
    velocityValElem.style.color = '#f59e0b';
    velocityBarElem.style.background = '#f59e0b';
  } else {
    velocityValElem.style.color = '#38bdf8';
    velocityBarElem.style.background = '#38bdf8';
  }
}
