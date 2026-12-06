/**
 * Aim & Return Smoothing Engine (Butter-Smooth Glide at Configured Angular Velocity)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';

export function updateSmoothAimAngle(destinationAngle, now, isReturning, useSmooth = config.naturalVelocityAim) {
  if (!useSmooth) {
    state.smoothAimAngle = destinationAngle;
    state.isAimLocked = !isReturning;
    state.currentAimVelocity = 0;
    state.lastAimUpdateTime = now;
    return destinationAngle;
  }

  const lastTime = state.lastAimUpdateTime || (now - 16);
  const rawDt = (now - lastTime) / 1000;
  // Guard against same-timestamp calls (e.g. pointermove firing right after rAF)
  if (rawDt <= 0.0001) {
    return state.smoothAimAngle;
  }
  const dt = Math.min(0.05, rawDt);
  state.lastAimUpdateTime = now;

  // Shortest angular difference to destination angle
  const deltaTheta = normalizeAngle(destinationAngle - state.smoothAimAngle);
  const absDelta = Math.abs(deltaTheta);

  // Arrival threshold (less than ~1.4 degrees):
  if (absDelta <= 0.025) {
    state.smoothAimAngle = destinationAngle;
    if (!isReturning) state.isAimLocked = true;
    state.currentAimVelocity = 0;
    return destinationAngle;
  }

  const targetOmega = isReturning
    ? (config.returnAngularVelocity || config.lockAngularVelocity || 30.0)
    : (config.lockAngularVelocity || 30.0);
  const maxStep = targetOmega * dt;

  if (absDelta <= maxStep) {
    state.smoothAimAngle = destinationAngle;
    if (!isReturning) state.isAimLocked = true;
    state.currentAimVelocity = 0;
  } else {
    const stepSign = Math.sign(deltaTheta);
    state.smoothAimAngle = normalizeAngle(state.smoothAimAngle + stepSign * maxStep);
    state.currentAimVelocity = targetOmega;
  }

  return state.smoothAimAngle;
}
