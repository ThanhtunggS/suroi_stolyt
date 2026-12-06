/**
 * Target Visuals (Assist Zones, Lead Indicators, Edge Chevrons, Bunker Glitch Overlay)
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { obstacleRegistry, floatingCombatTexts } from '../core/hooks.js';
import { overlayCanvas, overlayCtx } from './canvas.js';
import { renderBulletTrajectoryPreview } from './trajectory.js';
import { renderEnemyGunSights } from './enemySightVisuals.js';
import { renderRicochetPrediction } from './ricochetVisuals.js';
import { renderGrenadeVisuals } from './grenadeVisuals.js';
import { renderAutoFireVisuals } from './autoFireVisuals.js';
import { renderFullAssistVisuals } from './fullAssistVisuals.js';
import { renderAllAutoVisuals } from './allAutoVisuals.js';

export function findBunkerStairs() {
  const list = [];
  const seen = new Set();

  function check(item) {
    if (!item || item.dead || item.destroyed || seen.has(item)) return;
    seen.add(item);
    const def = item.definition;
    const id = def?.idString || item.idString || '';
    const isStair = !!(def?.isStair || id.includes('stair') || id.includes('bunker'));
    if (isStair) {
      list.push(item);
    }
  }

  for (const obs of obstacleRegistry) {
    check(obs);
  }

  const game = window.Game || window.__SUROI_GAME__;
  if (game && game.objects && typeof game.objects.getCategory === 'function') {
    try {
      const obsCat = game.objects.getCategory(1);
      if (obsCat) {
        for (const o of obsCat) check(o);
      }
      const bldCat = game.objects.getCategory(4);
      if (bldCat) {
        for (const b of bldCat) check(b);
      }
    } catch (_) {}
  }

  return list;
}

export function getStairWorldData(stair) {
  let wx = stair.position?.x;
  let wy = stair.position?.y;
  if ((wx === undefined || isNaN(wx)) && stair.container && stair.container.position) {
    wx = stair.container.position.x / 20;
    wy = stair.container.position.y / 20;
  }
  if (wx === undefined || isNaN(wx)) return null;

  let width = 10;
  let height = 11.5;
  const hb = stair.definition?.hitbox || stair.hitbox;
  if (hb && hb.min && hb.max) {
    width = Math.max(1, Math.abs(hb.max.x - hb.min.x));
    height = Math.max(1, Math.abs(hb.max.y - hb.min.y));
  }

  const rot = stair.rotation ?? (stair.container?.rotation ?? 0);
  return {
    x: wx,
    y: wy,
    width,
    height,
    rotation: rot,
    stair
  };
}

export function renderBunkerGlitchVisuals(cx, cy) {
  if (!overlayCtx) return;

  const localPlayer = state.localPlayer;
  const localPos = getPlayerWorldPosition(localPlayer) || { x: 0, y: 0 };
  const localLayer = (localPlayer && typeof localPlayer.layer === 'number') ? localPlayer.layer : 0;
  const now = performance.now();

  const stairs = findBunkerStairs();
  let nearestStair = null;
  let minStairDist = Infinity;
  let isCurrentlyInGlitchZone = false;

  for (const stair of stairs) {
    const data = getStairWorldData(stair);
    if (!data) continue;

    const dist = Math.hypot(data.x - localPos.x, data.y - localPos.y);
    if (dist < minStairDist) {
      minStairDist = dist;
      nearestStair = data;
    }

    const pdx = localPos.x - data.x;
    const pdy = localPos.y - data.y;
    const cosR = Math.cos(-data.rotation);
    const sinR = Math.sin(-data.rotation);
    const plx = pdx * cosR - pdy * sinR;
    const ply = pdx * sinR + pdy * cosR;

    const halfW = data.width / 2;
    const halfH = data.height / 2;
    const inLeft = (plx >= -halfW - 2.25 && plx <= -halfW + 0.4) && (Math.abs(ply) <= halfH + 0.5);
    const inRight = (plx >= halfW - 0.4 && plx <= halfW + 2.25) && (Math.abs(ply) <= halfH + 0.5);
    if (inLeft || inRight) {
      isCurrentlyInGlitchZone = true;
    }

    if (dist <= 40) {
      const hw = (data.width / 2) * 20;
      const hh = (data.height / 2) * 20;
      const playerRadiusPx = 45;

      function toScreen(lx, ly) {
        if (stair.container && typeof stair.container.toGlobal === 'function') {
          try {
            const pt = stair.container.toGlobal({ x: lx, y: ly });
            if (pt && !isNaN(pt.x) && !isNaN(pt.y)) return pt;
          } catch (_) {}
        }
        const cos = Math.cos(data.rotation);
        const sin = Math.sin(data.rotation);
        const scX = cx + (data.x - localPos.x) * 20;
        const scY = cy + (data.y - localPos.y) * 20;
        return {
          x: scX + (lx * cos - ly * sin),
          y: scY + (lx * sin + ly * cos)
        };
      }

      function drawQuad(x1, y1, x2, y2, fillStyle, strokeStyle, dashed) {
        const p1 = toScreen(x1, y1);
        const p2 = toScreen(x2, y1);
        const p3 = toScreen(x2, y2);
        const p4 = toScreen(x1, y2);

        overlayCtx.beginPath();
        overlayCtx.moveTo(p1.x, p1.y);
        overlayCtx.lineTo(p2.x, p2.y);
        overlayCtx.lineTo(p3.x, p3.y);
        overlayCtx.lineTo(p4.x, p4.y);
        overlayCtx.closePath();

        if (fillStyle) {
          overlayCtx.fillStyle = fillStyle;
          overlayCtx.fill();
        }
        if (strokeStyle) {
          if (dashed) overlayCtx.setLineDash([6, 4]);
          else overlayCtx.setLineDash([]);
          overlayCtx.strokeStyle = strokeStyle;
          overlayCtx.lineWidth = 2;
          overlayCtx.stroke();
          overlayCtx.setLineDash([]);
        }
        return { center: { x: (p1.x + p2.x + p3.x + p4.x) / 4, y: (p1.y + p2.y + p3.y + p4.y) / 4 } };
      }

      const pulse = isCurrentlyInGlitchZone
        ? (0.35 + 0.25 * Math.sin(now / 80))
        : (0.20 + 0.12 * Math.sin(now / 200));

      drawQuad(-hw + 8, -hh, hw - 8, hh, 'rgba(59, 130, 246, 0.08)', 'rgba(59, 130, 246, 0.45)', true);

      const leftZone = drawQuad(
        -hw - playerRadiusPx, -hh,
        -hw + 8, hh,
        `rgba(239, 68, 68, ${pulse})`,
        'rgba(239, 68, 68, 0.95)',
        true
      );

      const rightZone = drawQuad(
        hw - 8, -hh,
        hw + playerRadiusPx, hh,
        `rgba(239, 68, 68, ${pulse})`,
        'rgba(239, 68, 68, 0.95)',
        true
      );

      overlayCtx.font = 'bold 10px Inter, sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.95)';
      overlayCtx.fillText('VÙNG LỖI HẦM', leftZone.center.x, leftZone.center.y);
      overlayCtx.fillText('VÙNG LỖI HẦM', rightZone.center.x, rightZone.center.y);
    }
  }

  // HUD Glitch Monitor Card (Top Left)
  const cardX = 20;
  const cardY = 70;
  const cardW = 280;
  const cardH = 58;

  overlayCtx.save();
  overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  overlayCtx.strokeStyle = isCurrentlyInGlitchZone ? '#ef4444' : 'rgba(255, 255, 255, 0.12)';
  overlayCtx.lineWidth = isCurrentlyInGlitchZone ? 2 : 1;
  overlayCtx.beginPath();
  overlayCtx.roundRect(cardX, cardY, cardW, cardH, 8);
  overlayCtx.fill();
  overlayCtx.stroke();

  overlayCtx.font = 'bold 11px Inter, sans-serif';
  overlayCtx.textAlign = 'left';
  overlayCtx.fillStyle = '#94a3b8';
  overlayCtx.fillText('BUNKER GLITCH MONITOR [B]', cardX + 12, cardY + 18);

  overlayCtx.font = 'bold 12px Inter, sans-serif';
  let layerText = `Layer: ${localLayer} (Mặt đất - Ground)`;
  let layerColor = '#22c55e';
  if (localLayer === -1) {
    layerText = 'Layer: -1 (ToBasement - Bị ép vào hầm)';
    layerColor = '#ef4444';
  } else if (localLayer === -2) {
    layerText = 'Layer: -2 (Basement - Đáy hầm)';
    layerColor = '#f59e0b';
  } else if (localLayer > 0) {
    layerText = `Layer: +${localLayer} (Tầng trên)`;
    layerColor = '#06b6d4';
  }
  overlayCtx.fillStyle = layerColor;
  overlayCtx.fillText(layerText, cardX + 12, cardY + 34);

  overlayCtx.font = '11px Inter, sans-serif';
  overlayCtx.fillStyle = '#cbd5e1';
  let statusText = 'Đang quét miệng hầm...';
  if (isCurrentlyInGlitchZone) {
    statusText = 'CẢNH BÁO: ĐANG Ở MÉP LỖI SƯỜN CẦU THANG!';
    overlayCtx.fillStyle = '#ef4444';
  } else if (nearestStair) {
    statusText = `Miệng hầm gần nhất: ${(minStairDist * 1).toFixed(1)}m`;
  }
  overlayCtx.fillText(statusText, cardX + 12, cardY + 49);
  overlayCtx.restore();

  if (nearestStair && minStairDist > 35) {
    const dx = nearestStair.x - localPos.x;
    const dy = nearestStair.y - localPos.y;
    const angle = Math.atan2(dy, dx);
    const margin = 50;
    const halfW = cx - margin;
    const halfH = cy - margin;

    const absCos = Math.abs(Math.cos(angle)) || 0.0001;
    const absSin = Math.abs(Math.sin(angle)) || 0.0001;
    const edgeDist = Math.min(halfW / absCos, halfH / absSin);

    const edgeX = cx + Math.cos(angle) * edgeDist;
    const edgeY = cy + Math.sin(angle) * edgeDist;

    overlayCtx.save();
    overlayCtx.translate(edgeX, edgeY);
    overlayCtx.rotate(angle);

    overlayCtx.beginPath();
    overlayCtx.moveTo(12, 0);
    overlayCtx.lineTo(-8, -7);
    overlayCtx.lineTo(-4, 0);
    overlayCtx.lineTo(-8, 7);
    overlayCtx.closePath();
    overlayCtx.fillStyle = '#ef4444';
    overlayCtx.fill();
    overlayCtx.restore();

    overlayCtx.save();
    overlayCtx.font = 'bold 11px Inter, sans-serif';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillStyle = '#ef4444';
    const textOffX = edgeX - Math.cos(angle) * 20;
    const textOffY = edgeY - Math.sin(angle) * 20;
    overlayCtx.fillText(`Hầm: ${Math.round(minStairDist)}m`, textOffX, textOffY);
    overlayCtx.restore();
  }

  if (isCurrentlyInGlitchZone) {
    const bannerW = 460;
    const bannerH = 34;
    const bannerX = cx - bannerW / 2;
    const bannerY = 24;

    overlayCtx.save();
    overlayCtx.fillStyle = 'rgba(220, 38, 38, 0.92)';
    overlayCtx.beginPath();
    overlayCtx.roundRect(bannerX, bannerY, bannerW, bannerH, 6);
    overlayCtx.fill();

    overlayCtx.font = 'bold 12px Inter, sans-serif';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillStyle = '#ffffff';
    overlayCtx.fillText('CẢNH BÁO: ĐANG TRONG VÙNG LỖI SƯỜN HẦM (10-STEP COLLISION LOOP & DROP)', cx, bannerY + 21);
    overlayCtx.restore();
  }
}

export function drawEdgeChevron(ctx, x, y, angle, isLocked, distMeters, suffix = '') {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const size = isLocked ? 13 : 10;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size, -size * 0.7);
  ctx.lineTo(-size * 0.35, 0);
  ctx.lineTo(-size, size * 0.7);
  ctx.closePath();

  ctx.fillStyle = isLocked ? '#ef4444' : 'rgba(239, 68, 68, 0.85)';
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const labelOffsetX = x - Math.cos(angle) * 16;
  const labelOffsetY = y - Math.sin(angle) * 16;
  const text = `${distMeters}m${suffix}`;
  const textWidth = ctx.measureText(text).width;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  const rx = labelOffsetX - textWidth / 2 - 4;
  const ry = labelOffsetY - 7;
  const rw = textWidth + 8;
  const rh = 14;
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rx, ry, rw, rh, 3);
  } else {
    ctx.rect(rx, ry, rw, rh);
  }
  ctx.fill();
  ctx.strokeStyle = isLocked ? '#ef4444' : 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = isLocked ? '#fca5a5' : '#f1f5f9';
  ctx.fillText(text, labelOffsetX, labelOffsetY);
  ctx.restore();
}

export function renderEdgeDirectionIndicators(cx, cy) {
  if (!overlayCtx) return;

  const width = window.innerWidth || (cx * 2);
  const height = window.innerHeight || (cy * 2);
  const margin = 36;
  const halfW = cx - margin;
  const halfH = cy - margin;

  const localPos = getPlayerWorldPosition(state.localPlayer);
  for (const enemy of state.enemies) {
    if (!enemy || !enemy.player || enemy.player.dead || enemy.player.destroyed) continue;

    // Only display edge indicator if the enemy player is outside the visible screen (off-screen)
    const radius = enemy.bodyRadiusScreen || 20;
    const isVisibleOnScreen = (
      enemy.screenX + radius >= 0 &&
      enemy.screenX - radius <= width &&
      enemy.screenY + radius >= 0 &&
      enemy.screenY - radius <= height
    );

    if (isVisibleOnScreen) continue;

    const dx = enemy.screenX - cx;
    const dy = enemy.screenY - cy;
    const angle = Math.atan2(dy, dx);

    const absCos = Math.abs(Math.cos(angle)) || 0.0001;
    const absSin = Math.abs(Math.sin(angle)) || 0.0001;
    const edgeDist = Math.min(halfW / absCos, halfH / absSin);

    const edgeX = cx + Math.cos(angle) * edgeDist;
    const edgeY = cy + Math.sin(angle) * edgeDist;
    const isLocked = state.lockedTarget === enemy;
    const worldDist = (localPos && enemy.enemyWorldPos)
      ? Math.hypot(enemy.enemyWorldPos.x - localPos.x, enemy.enemyWorldPos.y - localPos.y)
      : (enemy.distFromCenter / (state.pixelsPerWorldUnit || 20));
    const distMeters = Math.max(1, Math.round(worldDist));
    const suffix = enemy.isSameFloor === false ? (enemy.layerDiff < 0 ? ' [B]' : ' [F]') : '';

    drawEdgeChevron(overlayCtx, edgeX, edgeY, angle, isLocked, distMeters, suffix);
  }
}

export function renderVisuals() {
  if (!overlayCtx || !overlayCanvas) return;

  const dpr = window.devicePixelRatio || 1;
  overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  if (!config.enabled) return;

  overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;

  // 1. Draw Assist Circle around each enemy
  if (config.showAssistCircle) {
    const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (window.InputManager && isThrowableItem(window.InputManager.item));
    for (const enemy of state.enemies) {
      const isLocked = state.lockedTarget === enemy;
      const isGrenadeMode = isHoldingThrowable || enemy.isThrowableZone;

      overlayCtx.beginPath();
      overlayCtx.arc(enemy.screenX, enemy.screenY, enemy.assistRadiusScreen, 0, TWO_PI);

      const fragAssist = window.__SUROI_FRAG_ASSIST_API__;
      const isPathObstructed = isGrenadeMode && fragAssist && fragAssist.fragState && fragAssist.fragState.hasObstacleOnPath;

      if (enemy.isSameFloor === false) {
        const isUnderground = (enemy.layerDiff || 0) < 0;
        const floorColor = isUnderground ? 'rgba(245, 158, 11, 0.9)' : 'rgba(56, 189, 248, 0.9)';
        const floorFill = isUnderground ? 'rgba(245, 158, 11, 0.14)' : 'rgba(56, 189, 248, 0.14)';
        overlayCtx.save();
        overlayCtx.setLineDash([6, 4]);
        overlayCtx.fillStyle = floorFill;
        overlayCtx.fill();
        overlayCtx.strokeStyle = floorColor;
        overlayCtx.lineWidth = 2.0;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        overlayCtx.font = '700 9px Inter, system-ui, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'top';
        const badgeText = isUnderground ? 'UNDERGROUND (BUNK)' : 'DIFF FLOOR';
        const bw = overlayCtx.measureText(badgeText).width;
        const by = enemy.screenY + enemy.bodyRadiusScreen + 6;
        overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        overlayCtx.fillRect(enemy.screenX - bw / 2 - 4, by - 2, bw + 8, 13);
        overlayCtx.fillStyle = floorColor;
        overlayCtx.fillText(badgeText, enemy.screenX, by);
        overlayCtx.restore();
        continue;
      }

      if (isGrenadeMode) {
        if (isPathObstructed) {
          if (isLocked) {
            overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.35)';
            overlayCtx.fill();
            overlayCtx.strokeStyle = 'rgba(239, 68, 68, 1.0)';
            overlayCtx.lineWidth = 2.8;
            overlayCtx.stroke();
          } else {
            overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.18)';
            overlayCtx.fill();
            overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
            overlayCtx.lineWidth = 1.8;
            overlayCtx.stroke();
          }
        } else {
          if (isLocked) {
            overlayCtx.fillStyle = 'rgba(251, 191, 36, 0.35)';
            overlayCtx.fill();
            overlayCtx.strokeStyle = 'rgba(245, 158, 11, 1.0)';
            overlayCtx.lineWidth = 2.8;
            overlayCtx.stroke();
          } else {
            overlayCtx.fillStyle = 'rgba(251, 191, 36, 0.18)';
            overlayCtx.fill();
            overlayCtx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
            overlayCtx.lineWidth = 1.8;
            overlayCtx.stroke();
          }
        }
      } else {
        if (isLocked) {
          overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.32)';
          overlayCtx.fill();
          overlayCtx.strokeStyle = 'rgba(239, 68, 68, 1.0)';
          overlayCtx.lineWidth = 2.5;
          overlayCtx.stroke();
        } else {
          overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.16)';
          overlayCtx.fill();
          overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
          overlayCtx.lineWidth = 1.5;
          overlayCtx.stroke();
        }
      }

      if (config.showLeadIndicator && config.leadPrediction && enemy.hasLead) {
        overlayCtx.beginPath();
        overlayCtx.setLineDash([4, 4]);
        overlayCtx.moveTo(enemy.screenX, enemy.screenY);
        overlayCtx.lineTo(enemy.leadScreenX, enemy.leadScreenY);
        overlayCtx.strokeStyle = (isGrenadeMode && !isPathObstructed) ? 'rgba(251, 191, 36, 0.9)' : 'rgba(239, 68, 68, 0.85)';
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        overlayCtx.beginPath();
        overlayCtx.arc(enemy.leadScreenX, enemy.leadScreenY, 4, 0, TWO_PI);
        overlayCtx.fillStyle = (isGrenadeMode && !isPathObstructed) ? 'rgba(251, 191, 36, 0.9)' : 'rgba(239, 68, 68, 0.9)';
        overlayCtx.fill();
      }
    }
  }

  // 2. Free Fire Style Reticle & Aim Ray on Target Lock
  if (config.showRedCrosshair && (state.hasTarget || state.isReturningToMouse)) {
    const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (window.InputManager && isThrowableItem(window.InputManager.item));
    const fragAssist = window.__SUROI_FRAG_ASSIST_API__;
    const isPathObstructed = isHoldingThrowable && fragAssist && fragAssist.fragState && fragAssist.fragState.hasObstacleOnPath;

    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, 6, 0, TWO_PI);
    overlayCtx.fillStyle = (isHoldingThrowable && !isPathObstructed)
      ? 'rgba(251, 191, 36, 0.95)'
      : 'rgba(239, 68, 68, 0.95)';
    overlayCtx.fill();

    const rayLen = 45;
    const rayX = cx + Math.cos(state.assistedAngle) * rayLen;
    const rayY = cy + Math.sin(state.assistedAngle) * rayLen;

    overlayCtx.beginPath();
    overlayCtx.moveTo(cx, cy);
    overlayCtx.lineTo(rayX, rayY);
    overlayCtx.strokeStyle = state.isCeaseFireActive ? 'rgba(239, 68, 68, 0.95)' : 'rgba(239, 68, 68, 0.85)';
    overlayCtx.lineWidth = 2.5;
    overlayCtx.stroke();

    if (state.isCeaseFireActive) {
      overlayCtx.font = '700 9px Inter, sans-serif';
      overlayCtx.fillStyle = '#ef4444';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('CEASE-FIRE', cx, cy + 20);
    }
  }

  if (config.bulletTrajectoryPreview) {
    renderBulletTrajectoryPreview(cx, cy);
  }

  renderEnemyGunSights();

  renderAutoFireVisuals(cx, cy);
  renderFullAssistVisuals();
  renderAllAutoVisuals();

  if (config.ricochetPrediction) {
    renderRicochetPrediction(cx, cy);
  }

  if (config.showDirectionIndicators && state.enemies.length > 0) {
    renderEdgeDirectionIndicators(cx, cy);
  }

  if (config.showEnemyHealth && state.enemies.length > 0) {
    renderEnemyHealthBars();
  }

  if (config.showFloatingDamage !== false) {
    renderFloatingDamageTexts(cx, cy);
  }

  if (config.showBunkerGlitchZone) {
    renderBunkerGlitchVisuals(cx, cy);
  }

  if (config.highlightGrenades || config.showGrenadeTimer || config.showGrenadeBlastRadius) {
    renderGrenadeVisuals(cx, cy);
  }
}

export function renderEnemyHealthBars() {
  if (!overlayCtx) return;

  for (const enemy of state.enemies) {
    if (!enemy || !enemy.player || enemy.isDead) continue;

    const damageDealt = typeof enemy.damageDealt === 'number' ? enemy.damageDealt : 0;
    const isDowned = !!enemy.isDowned;

    // Only display when damage has been dealt to this target, or when target is downed
    if (damageDealt <= 0 && !isDowned) continue;

    const roundedDmg = Math.round(damageDealt);
    const inCombat = !!enemy.inCombat;
    const combatTimeLeft = typeof enemy.combatTimeLeft === 'number' ? enemy.combatTimeLeft : 0;

    // Position above player body
    const barWidth = 48;
    const barHeight = 5;
    const barX = enemy.screenX - barWidth / 2;
    const barY = enemy.screenY - enemy.bodyRadiusScreen - 15;

    overlayCtx.save();

    // Background Container
    overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.90)';
    overlayCtx.beginPath();
    overlayCtx.roundRect(barX - 2, barY - 2, barWidth + 4, barHeight + 4, 3);
    overlayCtx.fill();
    overlayCtx.strokeStyle = inCombat ? 'rgba(239, 68, 68, 0.45)' : 'rgba(255, 255, 255, 0.16)';
    overlayCtx.lineWidth = 1;
    overlayCtx.stroke();

    // Damage Dealt Fill Bar
    if (damageDealt > 0 && !isDowned) {
      const shieldDmg = Math.max(0, enemy.shieldDamageDealt || 0);
      const bodyDmg = Math.max(0, enemy.bodyDamageDealt || 0);
      const totalFraction = Math.min(1.0, damageDealt / 100);
      const totalFillWidth = barWidth * totalFraction;

      if (shieldDmg > 0 && bodyDmg > 0) {
        // Two-tone split: Shield damage (Cyan) + Body damage (Red/Amber)
        const shieldFrac = Math.min(totalFraction, shieldDmg / 100);
        const shieldWidth = barWidth * shieldFrac;
        const bodyWidth = Math.max(0, totalFillWidth - shieldWidth);

        // Body damage part
        let bodyColor = damageDealt >= 100 ? '#dc2626' : (damageDealt >= 50 ? '#ef4444' : '#f59e0b');
        overlayCtx.fillStyle = bodyColor;
        overlayCtx.beginPath();
        overlayCtx.roundRect(barX, barY, totalFillWidth, barHeight, 2);
        overlayCtx.fill();

        // Shield damage part (Cyan)
        overlayCtx.fillStyle = '#38bdf8';
        overlayCtx.beginPath();
        overlayCtx.roundRect(barX, barY, shieldWidth, barHeight, 2);
        overlayCtx.fill();
      } else {
        let fillColor;
        if (damageDealt >= 100) {
          fillColor = '#dc2626'; // Deep crimson (>100 dmg dealt)
        } else if (damageDealt >= 50) {
          fillColor = '#ef4444'; // Bright coral red (heavy dmg)
        } else {
          fillColor = '#f59e0b'; // Amber (light/moderate dmg)
        }

        overlayCtx.fillStyle = fillColor;
        overlayCtx.beginPath();
        overlayCtx.roundRect(barX, barY, totalFillWidth, barHeight, 2);
        overlayCtx.fill();
      }
    }

    // Damage Dealt Text label (Strictly NO emojis, clean typography)
    overlayCtx.font = '700 9px Inter, -apple-system, sans-serif';
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'bottom';

    if (isDowned) {
      overlayCtx.fillStyle = '#ef4444';
      overlayCtx.fillText(damageDealt > 0 ? `DOWNED (${roundedDmg} DMG)` : 'DOWNED', enemy.screenX, barY - 3);
    } else {
      let textColor = '#f1f5f9';
      if (damageDealt >= 100) textColor = '#f87171';
      else if (damageDealt >= 50) textColor = '#fed7aa';

      overlayCtx.fillStyle = textColor;
      const hasShield = (enemy.shieldDamageDealt > 0) || enemy.player?.hasBubble;
      overlayCtx.fillText(hasShield ? `${roundedDmg} DMG [SHIELD]` : `${roundedDmg} DMG`, enemy.screenX, barY - 3);

      // Subtle out-of-combat 10s timer indicator bar at the bottom edge
      if (inCombat && combatTimeLeft > 0 && combatTimeLeft < 10) {
        const timerFraction = Math.max(0, Math.min(1, combatTimeLeft / 10.0));
        const timerW = (barWidth + 2) * timerFraction;
        overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.70)';
        overlayCtx.fillRect(barX - 1, barY + barHeight + 1, timerW, 1.5);
      }
    }

    overlayCtx.restore();
  }
}

export function renderFloatingDamageTexts(cx, cy) {
  if (!overlayCtx || floatingCombatTexts.length === 0) return;
  const now = performance.now();
  const localPlayer = state.localPlayer;
  const localPos = getPlayerWorldPosition(localPlayer) || { x: 0, y: 0 };
  const activeEnemy = state.enemies[0];
  const pixelsPerUnit = activeEnemy ? (activeEnemy.bodyRadiusScreen / 2.25) : 18;

  overlayCtx.save();
  overlayCtx.font = '800 13px Inter, -apple-system, sans-serif';
  overlayCtx.textAlign = 'center';
  overlayCtx.textBaseline = 'middle';

  for (let i = floatingCombatTexts.length - 1; i >= 0; i--) {
    const item = floatingCombatTexts[i];
    const age = now - item.startTime;
    if (age >= item.duration) {
      floatingCombatTexts.splice(i, 1);
      continue;
    }

    const progress = age / item.duration;
    const screenX = cx + (item.worldX - localPos.x) * pixelsPerUnit;
    const screenY = cy + (item.worldY - localPos.y) * pixelsPerUnit - (progress * 35);
    const alpha = Math.max(0, 1 - Math.pow(progress, 1.8));

    overlayCtx.globalAlpha = alpha;
    overlayCtx.lineWidth = 3;
    overlayCtx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
    overlayCtx.strokeText(item.text, screenX, screenY);

    overlayCtx.fillStyle = item.color;
    overlayCtx.fillText(item.text, screenX, screenY);
  }

  overlayCtx.restore();
}
