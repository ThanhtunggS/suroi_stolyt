/**
 * Auto Fire Tactical Visual Corridor & Ballistic Tracking Renderer
 * 
 * Features:
 * 1. Yellow Tracking Sector:
 *    - Origin at player center (cx, cy), rotating with player aim angle.
 *    - Amber boundaries with tactical subtle fill.
 * 2. Ballistic Intercept "Shadow" Markers:
 *    - Renders predicted future coordinates ("cái bóng") of enemies inside tracking sector.
 *    - Transitions from amber dashed circle (tracking) to vibrant red solid circle (intercept match).
 *    - Dashed vector connecting true enemy position to predicted shadow.
 * 3. Red Firing Corridor:
 *    - Two boundary lines extending to the hit/intercept zone with real-time discharge state.
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { overlayCtx } from './canvas.js';
import { isMeleeWeapon, isThrowableItem } from '../data/weapons.js';

export function renderAutoFireVisuals(cx, cy) {
  if (!overlayCtx) return;
  if (!config.enabled || !config.autoFire || !config.autoFireShowWedge) return;

  const player = state.localPlayer;
  if (!player || player.dead || player.destroyed) return;
  if (isMeleeWeapon(player) || isThrowableItem(player.activeItem)) return;

  overlayCtx.save();

  // ==========================================
  // 1. VÙNG THEO DÕI MÀU VÀNG (Yellow Tracking Sector)
  // Gốc ở tâm người chơi (cx, cy), quay theo hướng nhìn người chơi
  // ==========================================
  const sector = state.autoFireTrackingSector;
  if (sector && sector.leftRayEnd && sector.rightRayEnd) {
    const leftAngle = sector.aimAngle - sector.halfFov;
    const rightAngle = sector.aimAngle + sector.halfFov;

    // Interior subtle amber wash
    overlayCtx.beginPath();
    overlayCtx.moveTo(cx, cy);
    overlayCtx.arc(cx, cy, sector.range, leftAngle, rightAngle);
    overlayCtx.closePath();
    overlayCtx.fillStyle = sector.hasTargetInTracking
      ? 'rgba(245, 158, 11, 0.06)'
      : 'rgba(245, 158, 11, 0.025)';
    overlayCtx.fill();

    // Boundary rays (Yellow/Amber dashed)
    overlayCtx.setLineDash([6, 4]);
    overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
    overlayCtx.lineWidth = 1.4;

    // Left ray
    overlayCtx.beginPath();
    overlayCtx.moveTo(cx, cy);
    overlayCtx.lineTo(sector.leftRayEnd.x, sector.leftRayEnd.y);
    overlayCtx.stroke();

    // Right ray
    overlayCtx.beginPath();
    overlayCtx.moveTo(cx, cy);
    overlayCtx.lineTo(sector.rightRayEnd.x, sector.rightRayEnd.y);
    overlayCtx.stroke();

    // Outer perimeter arc
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, sector.range, leftAngle, rightAngle);
    overlayCtx.stroke();
    overlayCtx.setLineDash([]);

    // Small boundary markers
    overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.9)';
    overlayCtx.beginPath();
    overlayCtx.arc(sector.leftRayEnd.x, sector.leftRayEnd.y, 2.5, 0, Math.PI * 2);
    overlayCtx.arc(sector.rightRayEnd.x, sector.rightRayEnd.y, 2.5, 0, Math.PI * 2);
    overlayCtx.fill();
  }

  // ==========================================
  // 2. DỰ ĐOÁN "CÁI BÓNG" (Ballistic Intercept Shadows)
  // Khi đối thủ vào vùng theo dõi -> Hiển thị vòng tròn cái bóng đón đầu
  // ==========================================
  const shadows = state.autoFireShadows || [];
  for (const shadow of shadows) {
    const enemy = shadow.enemy;
    if (!enemy || (!shadow.isInsideTracking && !shadow.isMatched)) continue;

    const sx = shadow.shadowScreenX;
    const sy = shadow.shadowScreenY;
    const radius = Math.max(12, shadow.shadowRadiusScreen || 24);
    const isMatched = shadow.isMatched;

    // Đường nối nét đứt từ đối thủ thật đến cái bóng tương lai
    if (typeof enemy.screenX === 'number' && typeof enemy.screenY === 'number') {
      overlayCtx.beginPath();
      overlayCtx.setLineDash([4, 4]);
      overlayCtx.moveTo(enemy.screenX, enemy.screenY);
      overlayCtx.lineTo(sx, sy);
      overlayCtx.strokeStyle = isMatched ? 'rgba(239, 68, 68, 0.8)' : 'rgba(245, 158, 11, 0.5)';
      overlayCtx.lineWidth = isMatched ? 1.6 : 1.2;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);
    }

    // Vòng tròn "Cái bóng"
    overlayCtx.beginPath();
    overlayCtx.arc(sx, sy, radius, 0, Math.PI * 2);
    if (isMatched) {
      // Đón đầu khớp: Đỏ rực, nét liền dày
      overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.22)';
      overlayCtx.fill();
      overlayCtx.strokeStyle = '#ef4444';
      overlayCtx.lineWidth = 2.4;
      overlayCtx.stroke();

      // Chấm tâm đỏ
      overlayCtx.fillStyle = '#ef4444';
      overlayCtx.beginPath();
      overlayCtx.arc(sx, sy, 3.5, 0, Math.PI * 2);
      overlayCtx.fill();

      // Nhãn INTERCEPT
      overlayCtx.font = '700 9px Inter, sans-serif';
      overlayCtx.fillStyle = '#ef4444';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('INTERCEPT', sx, sy - radius - 5);
    } else {
      // Đang theo dõi: Vàng hổ phách, nét đứt
      overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.08)';
      overlayCtx.fill();
      overlayCtx.setLineDash([4, 3]);
      overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
      overlayCtx.lineWidth = 1.6;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      // Chấm tâm vàng
      overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.9)';
      overlayCtx.beginPath();
      overlayCtx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      overlayCtx.fill();

      // Nhãn SHADOW
      overlayCtx.font = '600 8px Inter, sans-serif';
      overlayCtx.fillStyle = 'rgba(245, 158, 11, 0.85)';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('SHADOW', sx, sy - radius - 4);
    }
  }

  // ==========================================
  // 3. VÙNG BẮN ĐỎ (Red Firing Corridor)
  // Hiển thị hành lang bắn từ tâm tới mục tiêu
  // ==========================================
  const hitZone = state.autoFireHitZone;
  if (hitZone && hitZone.ray1End && hitZone.ray2End) {
    const isFiring = state.autoFireActive;
    const origin = hitZone.origin || { x: cx, y: cy };

    // Hành lang bắn
    overlayCtx.beginPath();
    overlayCtx.moveTo(origin.x, origin.y);
    overlayCtx.lineTo(hitZone.ray1End.x, hitZone.ray1End.y);
    overlayCtx.lineTo(hitZone.ray2End.x, hitZone.ray2End.y);
    overlayCtx.closePath();
    overlayCtx.fillStyle = isFiring ? 'rgba(239, 68, 68, 0.18)' : 'rgba(239, 68, 68, 0.05)';
    overlayCtx.fill();

    // 2 tia biên đỏ
    overlayCtx.strokeStyle = isFiring ? '#f87171' : '#ef4444';
    overlayCtx.lineWidth = isFiring ? 3.0 : 2.2;
    overlayCtx.lineCap = 'round';

    overlayCtx.beginPath();
    overlayCtx.moveTo(origin.x, origin.y);
    overlayCtx.lineTo(hitZone.ray1End.x, hitZone.ray1End.y);
    overlayCtx.stroke();

    overlayCtx.beginPath();
    overlayCtx.moveTo(origin.x, origin.y);
    overlayCtx.lineTo(hitZone.ray2End.x, hitZone.ray2End.y);
    overlayCtx.stroke();

    // Đầu tia trắng
    overlayCtx.fillStyle = '#ffffff';
    overlayCtx.beginPath();
    overlayCtx.arc(hitZone.ray1End.x, hitZone.ray1End.y, 2.5, 0, Math.PI * 2);
    overlayCtx.arc(hitZone.ray2End.x, hitZone.ray2End.y, 2.5, 0, Math.PI * 2);
    overlayCtx.fill();

    // Badge FIRING khi đang nổ súng
    if (isFiring) {
      overlayCtx.font = '700 9px Inter, sans-serif';
      overlayCtx.fillStyle = '#ef4444';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('FIRING', cx, cy + 32);
    }
  }

  overlayCtx.restore();
}
