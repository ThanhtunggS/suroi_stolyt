/**
 * Mini-Map & Big Map Radar Circle Renderer (Pixi Scene Graph Hook)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { playerRegistry } from '../core/hooks.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';

export function searchStageForMapObjects(node, depth) {
  if (!node || depth > 5) return null;
  if (Array.isArray(node.children)) {
    let hasIndicator = false;
    let hasSafeZone = false;
    for (const child of node.children) {
      if (child) {
        if (child.zIndex === 1000) hasIndicator = true;
        if (child.zIndex === 997 || child.zIndex === 998 || child.zIndex === 999) hasSafeZone = true;
      }
    }
    if (hasIndicator && hasSafeZone) {
      return node;
    }
    for (const child of node.children) {
      const found = searchStageForMapObjects(child, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export function findMapObjectsContainer() {
  if (state.mapObjectsContainer && !state.mapObjectsContainer.destroyed) {
    return state.mapObjectsContainer;
  }

  for (const player of playerRegistry) {
    if (!player || !player.container) continue;
    let curr = player.container;
    while (curr && curr.parent) {
      curr = curr.parent;
    }
    if (curr && Array.isArray(curr.children) && curr.children.length > 0) {
      const found = searchStageForMapObjects(curr, 0);
      if (found) {
        state.mapObjectsContainer = found;
        return found;
      }
    }
  }

  return null;
}

export function getOrInitMapRadar() {
  if (state.mapRadarGraphics && !state.mapRadarGraphics.destroyed && state.mapObjectsContainer && !state.mapObjectsContainer.destroyed) {
    if (typeof state.mapRadarGraphics.clear === 'function') {
      return state.mapRadarGraphics;
    }
  }

  const container = findMapObjectsContainer();
  if (!container) return null;

  let GraphicsClass = null;
  if (Array.isArray(container.children)) {
    for (const child of container.children) {
      if (child && child.zIndex === 996) {
        // Suroi MapManager's GasRender (scale=1): child.position = live gasCenter, child.scale.x = live gasRadius!
        window.__SUROI_MAP_GAS_GFX__ = child;
      }
      if (child && child.zIndex === 997 && !child._suroiSafeZoneHooked) {
        child._suroiSafeZoneHooked = true;
        if (typeof child.arc === 'function') {
          const origArc = child.arc.bind(child);
          child.arc = function (x, y, r, startAngle, endAngle, anticlockwise) {
            if (typeof x === 'number' && typeof y === 'number' && typeof r === 'number' && r > 1 && r < 2040) {
              window.__SUROI_MAP_SAFE_ZONE__ = { x, y, radius: r, time: performance.now() };
            }
            return origArc(x, y, r, startAngle, endAngle, anticlockwise);
          };
        }
        if (typeof child.circle === 'function') {
          const origCircle = child.circle.bind(child);
          child.circle = function (x, y, r) {
            if (typeof x === 'number' && typeof y === 'number' && typeof r === 'number' && r > 1 && r < 2040) {
              window.__SUROI_MAP_SAFE_ZONE__ = { x, y, radius: r, time: performance.now() };
            }
            return origCircle(x, y, r);
          };
        }
      }
      if (child && typeof child.clear === 'function' && !GraphicsClass) {
        GraphicsClass = child.constructor;
      }
    }
  }

  if (!GraphicsClass) return null;

  try {
    const gfx = new GraphicsClass();
    if (typeof gfx.clear !== 'function') return null;
    gfx.zIndex = 999.6;
    container.addChild(gfx);
    if (typeof container.sortChildren === 'function') {
      container.sortChildren();
    }
    state.mapRadarGraphics = gfx;
    state.mapObjectsContainer = container;
    return gfx;
  } catch (_) {
    return null;
  }
}

export function drawRadarCircle(radar, x, y, radius) {
  try {
    if (typeof radar.circle === 'function') {
      radar.circle(x, y, radius);
      if (typeof radar.fill === 'function') {
        radar.fill({ color: 0xffffff, alpha: 1.0 });
      }
      if (typeof radar.setStrokeStyle === 'function') {
        radar.setStrokeStyle({ color: 0x0f172a, width: 1.2, cap: 'round' });
      }
      if (typeof radar.stroke === 'function') {
        radar.stroke();
      }
    } else if (typeof radar.beginPath === 'function') {
      radar.beginPath();
      radar.arc(x, y, radius, 0, TWO_PI);
      if (typeof radar.fill === 'function') {
        try {
          radar.fill({ color: 0xffffff, alpha: 1.0 });
        } catch (_) {
          radar.fill(0xffffff);
        }
      }
      if (typeof radar.setStrokeStyle === 'function') {
        radar.setStrokeStyle({ color: 0x0f172a, width: 1.2, cap: 'round' });
      }
      if (typeof radar.stroke === 'function') {
        radar.stroke();
      }
    } else if (typeof radar.drawCircle === 'function') {
      radar.lineStyle(1.2, 0x0f172a, 1.0);
      radar.beginFill(0xffffff, 1.0);
      radar.drawCircle(x, y, radius);
      radar.endFill();
    }
  } catch (_) {}
}

export function updateMapRadar() {
  if (!config.showMapRadar) {
    if (state.mapRadarGraphics && !state.mapRadarGraphics.destroyed && typeof state.mapRadarGraphics.clear === 'function') {
      try {
        state.mapRadarGraphics.clear();
      } catch (_) {}
    }
    return;
  }

  const radar = getOrInitMapRadar();
  if (!radar || radar.destroyed || typeof radar.clear !== 'function') return;

  try {
    radar.clear();
  } catch (_) {
    return;
  }

  for (const player of playerRegistry) {
    if (!player || player.destroyed || player.dead) continue;
    if (player.container && player.container.destroyed) continue;

    const worldPos = getPlayerWorldPosition(player);
    if (!worldPos || isNaN(worldPos.x) || isNaN(worldPos.y)) continue;

    drawRadarCircle(radar, worldPos.x, worldPos.y, 4.2);
  }
}
