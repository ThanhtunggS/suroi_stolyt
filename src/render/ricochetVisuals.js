/**
 * Ricochet Visuals (Suggestion Assist Zone, Beams & HUD Badge)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { getActiveWeaponData } from '../data/weapons.js';
import { overlayCtx } from './canvas.js';

export function renderRicochetPrediction(cx, cy) {
  if (!config.ricochetPrediction || !config.enabled || !state.localPlayer) return;
  const weaponData = getActiveWeaponData(state.localPlayer);
  if (weaponData.isMelee || weaponData.isThrowable) return;

  const sol = state.ricochetSolution;
  if (!sol || !sol.hitScreen) return;

  const isHovered = state.isAimingAtRicochet;
  const hitScreen = sol.hitScreen;
  const radius = sol.assistRadiusScreen;

  overlayCtx.save();

  // 1. Dashed Ricochet Trajectory Beams connecting Player -> Wall 1 (-> Wall 2) -> Enemy
  if (Array.isArray(sol.pointsScreen) && sol.pointsScreen.length > 1) {
    overlayCtx.beginPath();
    overlayCtx.setLineDash([6, 5]);
    overlayCtx.moveTo(sol.pointsScreen[0].x, sol.pointsScreen[0].y);
    for (let i = 1; i < sol.pointsScreen.length; i++) {
      overlayCtx.lineTo(sol.pointsScreen[i].x, sol.pointsScreen[i].y);
    }
    overlayCtx.strokeStyle = isHovered ? 'rgba(245, 158, 11, 0.95)' : 'rgba(245, 158, 11, 0.6)';
    overlayCtx.lineWidth = isHovered ? 2.2 : 1.5;
    overlayCtx.stroke();
    overlayCtx.setLineDash([]);
  }

  // 2. The Suggestion Zone: Circular Assist Zone on the First Reflective Wall
  overlayCtx.beginPath();
  overlayCtx.arc(hitScreen.x, hitScreen.y, radius, 0, TWO_PI);

  if (isHovered) {
    overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.35)'; // gold glowing fill
    overlayCtx.fill();
    overlayCtx.strokeStyle = 'rgba(245, 158, 11, 1.0)';
    overlayCtx.lineWidth = 2.6;
    overlayCtx.stroke();
  } else {
    overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.18)'; // translucent amber fill
    overlayCtx.fill();
    overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    overlayCtx.lineWidth = 1.8;
    overlayCtx.stroke();
  }

  // 3. Center Pip Crosshair at impact point
  overlayCtx.beginPath();
  overlayCtx.arc(hitScreen.x, hitScreen.y, 3.5, 0, TWO_PI);
  overlayCtx.fillStyle = '#f59e0b';
  overlayCtx.fill();

  // 4. Subtle Ricochet Badge (No Emojis)
  const badgeText = `RICOCHET ${sol.bounceCount}X`;
  overlayCtx.font = '700 10px Inter, sans-serif';
  overlayCtx.textAlign = 'center';
  const badgeY = hitScreen.y - radius - 8;
  const textWidth = overlayCtx.measureText(badgeText).width;

  overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  overlayCtx.beginPath();
  overlayCtx.roundRect(hitScreen.x - textWidth / 2 - 6, badgeY - 10, textWidth + 12, 16, 4);
  overlayCtx.fill();
  overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
  overlayCtx.lineWidth = 1;
  overlayCtx.stroke();

  overlayCtx.fillStyle = '#f59e0b';
  overlayCtx.fillText(badgeText, hitScreen.x, badgeY + 2);

  overlayCtx.restore();
}
