/**
 * Suroi InputManager Synthetic Pointer Event Synchronizer
 */
import { getInputManager } from '../guards.js';

export function syncSuroiInputManagerRotation(angle, dist) {
  const im = getInputManager();
  if (im) {
    im.rotation = angle;
    im.turning = true;
    if (typeof dist === 'number' && dist > 0) {
      im.distanceToMouse = Math.min(128, dist);
    }
  }

  const gameContainer = document.getElementById('game');
  if (!gameContainer) return;

  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const r = Math.max(120, dist || 300);

  const event = new PointerEvent('pointermove', {
    clientX: cx + Math.cos(angle) * r,
    clientY: cy + Math.sin(angle) * r,
    bubbles: true,
    cancelable: true
  });
  event.__suroiAssistSynthetic = true;
  gameContainer.dispatchEvent(event);
}
