/**
 * Fullscreen Overlay Canvas & World-to-Screen Projection Engine
 */
import { state } from '../core/state.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';

export let overlayCanvas = null;
export let overlayCtx = null;

export function initOverlayCanvas() {
  overlayCanvas = document.createElement('canvas');
  overlayCanvas.id = 'suroi-aim-assist-overlay';
  overlayCanvas.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    pointer-events: none;
    z-index: 9999;
  `;
  document.body.appendChild(overlayCanvas);
  overlayCtx = overlayCanvas.getContext('2d');

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    overlayCanvas.width = Math.round(window.innerWidth * dpr);
    overlayCanvas.height = Math.round(window.innerHeight * dpr);
  }
  resize();
  window.addEventListener('resize', resize);
}

export function worldToScreen(worldPt) {
  if (!worldPt) return null;
  const player = state.localPlayer;
  const container = player?.container;

  if (container && !container.destroyed) {
    const parent = container.parent;
    if (parent && typeof parent.toGlobal === 'function') {
      try {
        const g = parent.toGlobal({ x: worldPt.x * 20, y: worldPt.y * 20 });
        if (g && !isNaN(g.x) && !isNaN(g.y)) {
          return { x: g.x, y: g.y };
        }
      } catch (_) {}
    }

    try {
      const p0 = container.toGlobal({ x: 0, y: 0 });
      const p1 = container.toGlobal({ x: 20, y: 0 });
      if (p0 && p1 && !isNaN(p0.x) && !isNaN(p1.x)) {
        const pxPerUnit = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 28;
        state.pixelsPerWorldUnit = pxPerUnit;
        const localWorldPos = getPlayerWorldPosition(player) || { x: 0, y: 0 };
        return {
          x: p0.x + (worldPt.x - localWorldPos.x) * pxPerUnit,
          y: p0.y + (worldPt.y - localWorldPos.y) * pxPerUnit
        };
      }
    } catch (_) {}
  }

  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const localWorldPos = getPlayerWorldPosition(player) || { x: 0, y: 0 };
  const pxPerUnit = state.pixelsPerWorldUnit || 28;
  return {
    x: cx + (worldPt.x - localWorldPos.x) * pxPerUnit,
    y: cy + (worldPt.y - localWorldPos.y) * pxPerUnit
  };
}
