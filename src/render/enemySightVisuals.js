/**
 * Enemy Gun Sight Overlay (Direct Ray, Obstacle Block Markers, Child Ricochet Rays)
 * and Auto Evade Future Intercept / Evasion Vector Indicator.
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { overlayCtx, worldToScreen } from './canvas.js';

function esVisDrawBlockMarker(sp, isReflective, isThreat) {
  if (!sp) return;
  if (isReflective) {
    // Cyan bounce diamond
    overlayCtx.beginPath();
    overlayCtx.moveTo(sp.x, sp.y - 5);
    overlayCtx.lineTo(sp.x + 5, sp.y);
    overlayCtx.lineTo(sp.x, sp.y + 5);
    overlayCtx.lineTo(sp.x - 5, sp.y);
    overlayCtx.closePath();
    overlayCtx.fillStyle = 'rgba(56, 189, 248, 0.9)';
    overlayCtx.fill();
    overlayCtx.strokeStyle = '#ffffff';
    overlayCtx.lineWidth = 1;
    overlayCtx.stroke();
  } else {
    // Non-reflective obstacle stop X + dot
    const col = isThreat ? 'rgba(239, 68, 68, 0.95)' : 'rgba(251, 146, 60, 0.9)';
    overlayCtx.beginPath();
    overlayCtx.arc(sp.x, sp.y, 3.5, 0, TWO_PI);
    overlayCtx.fillStyle = col;
    overlayCtx.fill();

    overlayCtx.beginPath();
    overlayCtx.moveTo(sp.x - 4, sp.y - 4);
    overlayCtx.lineTo(sp.x + 4, sp.y + 4);
    overlayCtx.moveTo(sp.x + 4, sp.y - 4);
    overlayCtx.lineTo(sp.x - 4, sp.y + 4);
    overlayCtx.strokeStyle = '#ffffff';
    overlayCtx.lineWidth = 1.3;
    overlayCtx.stroke();
  }
}

export function renderEnemyGunSights() {
  if (!config.enabled || !overlayCtx) return;

  const evadeVisAllowed = (!config.allAutomatic && !!config.enemyGunSight && !!config.autoEvade) || (!!config.allAutomatic && !!config.allAutoAutoEvade);
  const drawSights = !!config.enemyGunSight;
  const drawEvade = evadeVisAllowed && state.autoEvadeActive && state.autoEvadeVector && state.localPlayer;
  if (!drawSights && !drawEvade) return;

  const sights = drawSights ? state.enemyGunSights : null;

  overlayCtx.save();

  if (Array.isArray(sights) && sights.length > 0) {
    const pulse = 0.72 + 0.28 * Math.sin(performance.now() * 0.014);

    for (const sight of sights) {
      const a = worldToScreen(sight.startWorld);
      const b = worldToScreen(sight.endWorld);
      if (!a || !b) continue;

      const isThreat = !!sight.threatensPlayer;
      overlayCtx.beginPath();
      overlayCtx.setLineDash([7, 4]);
      overlayCtx.moveTo(a.x, a.y);
      overlayCtx.lineTo(b.x, b.y);
      overlayCtx.strokeStyle = isThreat
        ? `rgba(239, 68, 68, ${pulse.toFixed(2)})`
        : 'rgba(251, 146, 60, 0.55)';
      overlayCtx.lineWidth = isThreat ? 2.2 : 1.5;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      if (sight.blocked && sight.hitPointWorld) {
        esVisDrawBlockMarker(worldToScreen(sight.hitPointWorld), sight.isReflectiveHit, isThreat);
      }

      // Child feature: Enemy Ricochet Sight (ONLY shown when enemyGunSightRicochet is ON)
      if (config.enemyGunSightRicochet && Array.isArray(sight.reflectedRays)) {
        for (const r of sight.reflectedRays) {
          const rs = worldToScreen(r.startWorld);
          const re = worldToScreen(r.endWorld);
          if (!rs || !re) continue;

          overlayCtx.beginPath();
          overlayCtx.setLineDash([5, 4]);
          overlayCtx.moveTo(rs.x, rs.y);
          overlayCtx.lineTo(re.x, re.y);
          overlayCtx.strokeStyle = isThreat
            ? 'rgba(239, 68, 68, 0.85)'
            : 'rgba(250, 204, 21, 0.75)';
          overlayCtx.lineWidth = isThreat ? 1.9 : 1.4;
          overlayCtx.stroke();
          overlayCtx.setLineDash([]);

          // Bounce point pip
          overlayCtx.beginPath();
          overlayCtx.arc(rs.x, rs.y, 3, 0, TWO_PI);
          overlayCtx.fillStyle = '#38bdf8';
          overlayCtx.fill();

          if (r.hitObstacle && !r.isReflectiveEnd) {
            esVisDrawBlockMarker(re, false, isThreat);
          }
        }
      }
    }
  }

  // Render future self collision ghost + perpendicular Auto Evade arrow when actively evading
  if (evadeVisAllowed && state.autoEvadeActive && state.autoEvadeVector && state.localPlayer) {
    if (state.autoEvadeFuturePos) {
      const fScreen = worldToScreen(state.autoEvadeFuturePos);
      if (fScreen) {
        overlayCtx.beginPath();
        overlayCtx.setLineDash([4, 3]);
        overlayCtx.arc(fScreen.x, fScreen.y, 13, 0, TWO_PI);
        overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.88)';
        overlayCtx.lineWidth = 2.0;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);
      }
    }

    const localPos = getPlayerWorldPosition(state.localPlayer);
    const lScreen = localPos ? worldToScreen(localPos) : null;
    if (lScreen) {
      const ev = state.autoEvadeVector;
      const tipX = lScreen.x + ev.x * 46;
      const tipY = lScreen.y + ev.y * 46;
      const evAng = Math.atan2(ev.y, ev.x);

      overlayCtx.beginPath();
      overlayCtx.moveTo(lScreen.x, lScreen.y);
      overlayCtx.lineTo(tipX, tipY);
      overlayCtx.strokeStyle = '#22c55e';
      overlayCtx.lineWidth = 2.8;
      overlayCtx.stroke();

      // Arrowhead
      const headLen = 9;
      overlayCtx.beginPath();
      overlayCtx.moveTo(tipX, tipY);
      overlayCtx.lineTo(tipX - Math.cos(evAng - 0.5) * headLen, tipY - Math.sin(evAng - 0.5) * headLen);
      overlayCtx.lineTo(tipX - Math.cos(evAng + 0.5) * headLen, tipY - Math.sin(evAng + 0.5) * headLen);
      overlayCtx.closePath();
      overlayCtx.fillStyle = '#22c55e';
      overlayCtx.fill();

      overlayCtx.font = '700 10px Inter, system-ui, sans-serif';
      overlayCtx.fillStyle = '#22c55e';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('EVADE', tipX, tipY - 10);
    }
  }

  overlayCtx.restore();
}
