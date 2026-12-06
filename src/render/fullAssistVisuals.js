/**
 * Full Assist visuals: bullet line from the muzzle to the predicted position of every scanned enemy.
 * Green = clear & in range (fireable), red = blocked by obstacle (drawn up to the obstacle),
 * grey = out of weapon range. The current target is drawn thicker.
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { overlayCtx, worldToScreen } from './canvas.js';

export function renderFullAssistVisuals() {
  if (!config.enabled || (!config.fullAssist && !config.allAutomatic) || !overlayCtx) return;
  const lines = state.fullAssistLines;
  if (!Array.isArray(lines) || lines.length === 0) return;

  overlayCtx.save();
  for (const l of lines) {
    const a = worldToScreen(l.start);
    const b = worldToScreen(l.end);
    if (!a || !b) continue;
    const isTarget = (state.fullAssistLine && state.fullAssistLine.player === l.player) ||
      (config.allAutomatic && state.allAutoAimTarget && state.allAutoAimTarget.player === l.player);

    if (l.isRicochet && Array.isArray(l.pointsWorld)) {
      // Ricochet path: muzzle -> wall(s) -> enemy (amber), with a pip on every bounce
      overlayCtx.beginPath();
      l.pointsWorld.forEach((pt, i) => {
        const sp = worldToScreen(pt);
        if (!sp) return;
        if (i === 0) overlayCtx.moveTo(sp.x, sp.y); else overlayCtx.lineTo(sp.x, sp.y);
      });
      overlayCtx.setLineDash([6, 4]);
      overlayCtx.strokeStyle = isTarget ? 'rgba(245, 158, 11, 1)' : 'rgba(245, 158, 11, 0.7)';
      overlayCtx.lineWidth = isTarget ? 3 : 1.8;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);
      for (let i = 1; i < l.pointsWorld.length - 1; i++) {
        const sp = worldToScreen(l.pointsWorld[i]);
        if (!sp) continue;
        overlayCtx.beginPath();
        overlayCtx.arc(sp.x, sp.y, 4, 0, TWO_PI);
        overlayCtx.fillStyle = '#f59e0b';
        overlayCtx.fill();
      }
      overlayCtx.beginPath();
      overlayCtx.arc(b.x, b.y, 5, 0, TWO_PI);
      overlayCtx.strokeStyle = 'rgba(245, 158, 11, 1)';
      overlayCtx.lineWidth = 1.6;
      overlayCtx.stroke();
      continue;
    }

    let color;
    if (l.clear) color = isTarget ? 'rgba(34, 197, 94, 1)' : 'rgba(34, 197, 94, 0.7)';
    else if (l.blocked) color = 'rgba(239, 68, 68, 0.85)';
    else color = 'rgba(148, 163, 184, 0.6)';

    overlayCtx.beginPath();
    overlayCtx.setLineDash(l.clear ? [] : [6, 4]);
    overlayCtx.moveTo(a.x, a.y);
    overlayCtx.lineTo(b.x, b.y);
    overlayCtx.strokeStyle = color;
    overlayCtx.lineWidth = isTarget ? 3 : 1.8;
    overlayCtx.stroke();
    overlayCtx.setLineDash([]);

    // Marker: predicted point (clear) or obstacle stop (blocked)
    overlayCtx.beginPath();
    overlayCtx.arc(b.x, b.y, l.blocked ? 4 : 5, 0, TWO_PI);
    if (l.blocked) {
      overlayCtx.fillStyle = color;
      overlayCtx.fill();
    } else {
      overlayCtx.strokeStyle = color;
      overlayCtx.lineWidth = 1.6;
      overlayCtx.stroke();
    }
  }
  overlayCtx.restore();
}
