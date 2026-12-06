/**
 * Grenade & C4 Visuals: Tactical Highlight, Blast Radius (Danger Zone),
 * Real-Time Detonation Countdown Timer & Off-Screen Threat Chevrons.
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { projectileRegistry } from '../core/hooks.js';
import { overlayCtx } from './canvas.js';

export function renderGrenadeVisuals(cx, cy) {
  if (!overlayCtx || projectileRegistry.size === 0) return;

  const now = performance.now();
  const localPlayer = state.localPlayer;
  const localWorldPos = getPlayerWorldPosition(localPlayer) || { x: 0, y: 0 };
  const activeEnemy = state.enemies[0];
  const pixelsPerUnit = state.pixelsPerWorldUnit || (activeEnemy ? (activeEnemy.bodyRadiusScreen / 2.25) : 20);

  const screenW = window.innerWidth;
  const screenH = window.innerHeight;
  const margin = 42;
  const halfW = cx - margin;
  const halfH = cy - margin;

  for (const [id, rec] of projectileRegistry.entries()) {
    const p = rec.projectile;
    if (!p || p.destroyed || p.dead) {
      projectileRegistry.delete(id);
      continue;
    }

    // Purge expired non-C4 throwables after fuseTime + 1.2s if destroy() wasn't triggered
    if (!rec.isC4) {
      if (now - rec.spawnTime > rec.fuseTime + 1200) {
        projectileRegistry.delete(id);
        continue;
      }
    } else if (rec.c4Activated) {
      if (now - rec.c4ActivatedTime > rec.fuseTime + 1200) {
        projectileRegistry.delete(id);
        continue;
      }
    }

    // Sync C4 activation state
    if (rec.isC4 && p.activated && !rec.c4Activated) {
      rec.c4Activated = true;
      rec.c4ActivatedTime = now;
      rec.fuseTime = rec.baseFuseTime || 750;
    }

    // Calculate screen coordinate
    let screenX, screenY;
    if (p.container && typeof p.container.toGlobal === 'function') {
      try {
        const pt = p.container.toGlobal({ x: 0, y: 0 });
        if (pt && !isNaN(pt.x) && !isNaN(pt.y)) {
          screenX = pt.x;
          screenY = pt.y;
        }
      } catch (_) {}
    }

    const worldPos = p.position || { x: localWorldPos.x, y: localWorldPos.y };
    if (screenX === undefined) {
      screenX = cx + (worldPos.x - localWorldPos.x) * pixelsPerUnit;
      screenY = cy + (worldPos.y - localWorldPos.y) * pixelsPerUnit;
    }

    const distWorld = Math.hypot(worldPos.x - localWorldPos.x, worldPos.y - localWorldPos.y);
    const distMeters = Math.max(1, Math.round(distWorld));

    // Calculate time remaining
    let remainingMs = 0;
    let timeFraction = 1.0;
    let badgeText = '';
    let isImminent = false;
    let themeColor = '#ef4444';

    if (rec.isC4) {
      if (!rec.c4Activated) {
        badgeText = 'C4 ARMED';
        themeColor = '#f97316';
        timeFraction = 1.0;
      } else {
        remainingMs = Math.max(0, rec.fuseTime - (now - rec.c4ActivatedTime));
        timeFraction = Math.max(0, Math.min(1, remainingMs / rec.fuseTime));
        badgeText = `C4 ${(remainingMs / 1000).toFixed(1)}s`;
        themeColor = '#ef4444';
        isImminent = true;
      }
    } else {
      remainingMs = Math.max(0, rec.fuseTime - (now - rec.spawnTime));
      timeFraction = Math.max(0, Math.min(1, remainingMs / rec.fuseTime));
      const secs = (remainingMs / 1000).toFixed(1);
      const idLow = (rec.idString || '').toLowerCase();

      let shortLabel = rec.shortLabel || 'FRAG';
      let isNonLethal = false;
      if (idLow.includes('smoke')) {
        shortLabel = 'SMOKE';
        themeColor = '#38bdf8';
        isNonLethal = true;
      } else if (idLow.includes('flare')) {
        shortLabel = 'FLARE';
        themeColor = '#3b82f6';
        isNonLethal = true;
      } else if (idLow === 'proj_seed_infected_m202') {
        shortLabel = 'M202 SEED';
      } else if (idLow === 'proj_seed_infected') {
        shortLabel = 'INFECTED SEED';
      } else if (idLow.startsWith('proj_seed')) {
        shortLabel = 'SEED';
      } else if (idLow.includes('sm56')) {
        shortLabel = 'S.E.E.D.';
      } else if (idLow.includes('confetti')) {
        shortLabel = 'CONFETTI';
        themeColor = '#a855f7';
      }

      if (rec.isOurThrowable) {
        badgeText = `[YOU] ${shortLabel} ${secs}s`;
      } else {
        badgeText = `${shortLabel} ${secs}s`;
      }

      if (!isNonLethal && rec.damage !== 0) {
        const warnMs = Math.min(2000, rec.fuseTime * 0.65);
        const dangerMs = Math.min(800, rec.fuseTime * 0.35);
        if (remainingMs > warnMs) {
          if (themeColor !== '#a855f7') themeColor = '#eab308';
        } else if (remainingMs > dangerMs) {
          themeColor = '#f97316';
        } else {
          themeColor = '#ef4444';
          isImminent = true;
        }
      }
    }

    const isOnScreen = screenX >= -30 && screenX <= screenW + 30 && screenY >= -30 && screenY <= screenH + 30;

    // ========================================================
    // OFF-SCREEN THREAT WARNING CHEVRON
    // ========================================================
    if (!isOnScreen && distWorld <= 35) {
      const dx = screenX - cx;
      const dy = screenY - cy;
      const angle = Math.atan2(dy, dx);

      const absCos = Math.abs(Math.cos(angle)) || 0.0001;
      const absSin = Math.abs(Math.sin(angle)) || 0.0001;
      const edgeDist = Math.min(halfW / absCos, halfH / absSin);

      const edgeX = cx + Math.cos(angle) * edgeDist;
      const edgeY = cy + Math.sin(angle) * edgeDist;

      overlayCtx.save();
      overlayCtx.translate(edgeX, edgeY);
      overlayCtx.rotate(angle);

      // Warning Chevron
      overlayCtx.beginPath();
      overlayCtx.moveTo(14, 0);
      overlayCtx.lineTo(-9, -8);
      overlayCtx.lineTo(-4, 0);
      overlayCtx.lineTo(-9, 8);
      overlayCtx.closePath();

      overlayCtx.fillStyle = themeColor;
      overlayCtx.fill();
      overlayCtx.strokeStyle = '#0f172a';
      overlayCtx.lineWidth = 1.5;
      overlayCtx.stroke();
      overlayCtx.restore();

      // Label below / beside chevron
      overlayCtx.save();
      overlayCtx.font = '700 10px Inter, -apple-system, sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.textBaseline = 'middle';

      const tagText = `${badgeText} [${distMeters}m]`;
      const textWidth = overlayCtx.measureText(tagText).width;
      const pillW = textWidth + 12;
      const pillH = 18;
      const tagOffX = edgeX - Math.cos(angle) * 22;
      const tagOffY = edgeY - Math.sin(angle) * 22;

      overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      overlayCtx.beginPath();
      overlayCtx.roundRect(tagOffX - pillW / 2, tagOffY - pillH / 2, pillW, pillH, 4);
      overlayCtx.fill();
      overlayCtx.strokeStyle = themeColor;
      overlayCtx.lineWidth = 1;
      overlayCtx.stroke();

      overlayCtx.fillStyle = '#f8fafc';
      overlayCtx.fillText(tagText, tagOffX, tagOffY);
      overlayCtx.restore();
      continue;
    }

    if (!isOnScreen) continue;

    // ========================================================
    // 1. BLAST RADIUS DANGER ZONE
    // ========================================================
    if (config.showGrenadeBlastRadius && rec.blastRadiusMax > 0) {
      const blastRadiusPx = rec.blastRadiusMax * pixelsPerUnit;
      const isPlayerInside = distWorld <= rec.blastRadiusMax;
      const isPlayerInsideLethal = distWorld <= rec.blastRadiusMin;

      overlayCtx.save();

      // Outer Blast Radius (Max Damage Falloff Edge)
      overlayCtx.beginPath();
      overlayCtx.arc(screenX, screenY, blastRadiusPx, 0, TWO_PI);

      if (isPlayerInside) {
        const pulse = 0.12 + 0.08 * Math.sin(now / 90);
        overlayCtx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
        overlayCtx.fill();

        overlayCtx.setLineDash([6, 4]);
        overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.95)';
        overlayCtx.lineWidth = 2.0;
        overlayCtx.stroke();
      } else {
        overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.04)';
        overlayCtx.fill();

        overlayCtx.setLineDash([4, 4]);
        overlayCtx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
        overlayCtx.lineWidth = 1.2;
        overlayCtx.stroke();
      }

      // Inner Lethal Zone (100% Damage Core)
      if (rec.blastRadiusMin > 0) {
        const lethalRadiusPx = rec.blastRadiusMin * pixelsPerUnit;
        overlayCtx.beginPath();
        overlayCtx.arc(screenX, screenY, lethalRadiusPx, 0, TWO_PI);
        overlayCtx.setLineDash([]);
        overlayCtx.strokeStyle = isPlayerInsideLethal ? 'rgba(220, 38, 38, 1.0)' : 'rgba(239, 68, 68, 0.35)';
        overlayCtx.lineWidth = isPlayerInsideLethal ? 2.5 : 1.0;
        overlayCtx.stroke();
      }

      overlayCtx.restore();
    }

    // ========================================================
    // 2. TACTICAL HIGHLIGHT AURA & BEACON RINGS
    // ========================================================
    if (config.highlightGrenades) {
      overlayCtx.save();

      // Concentric expanding radar ping
      const pingCycle = isImminent ? ((now % 400) / 400) : ((now % 1000) / 1000);
      const pingRadius = 10 + pingCycle * 26;
      const pingAlpha = Math.max(0, 1 - pingCycle);

      overlayCtx.beginPath();
      overlayCtx.arc(screenX, screenY, pingRadius, 0, TWO_PI);
      overlayCtx.strokeStyle = themeColor;
      overlayCtx.globalAlpha = pingAlpha * 0.8;
      overlayCtx.lineWidth = 1.5;
      overlayCtx.stroke();
      overlayCtx.globalAlpha = 1.0;

      // Inner solid glow ring
      overlayCtx.beginPath();
      overlayCtx.arc(screenX, screenY, 11, 0, TWO_PI);
      overlayCtx.strokeStyle = themeColor;
      overlayCtx.lineWidth = 2.2;
      overlayCtx.stroke();

      // Center tactical focal dot
      overlayCtx.beginPath();
      overlayCtx.arc(screenX, screenY, 4, 0, TWO_PI);
      overlayCtx.fillStyle = isImminent ? (Math.sin(now / 50) > 0 ? '#ffffff' : themeColor) : themeColor;
      overlayCtx.fill();

      // Mini crosshair ticks for high visibility
      const tickLen = 6;
      const tickDist = 13;
      overlayCtx.strokeStyle = themeColor;
      overlayCtx.lineWidth = 1.5;

      overlayCtx.beginPath();
      // Top
      overlayCtx.moveTo(screenX, screenY - tickDist);
      overlayCtx.lineTo(screenX, screenY - tickDist - tickLen);
      // Bottom
      overlayCtx.moveTo(screenX, screenY + tickDist);
      overlayCtx.lineTo(screenX, screenY + tickDist + tickLen);
      // Left
      overlayCtx.moveTo(screenX - tickDist, screenY);
      overlayCtx.lineTo(screenX - tickDist - tickLen, screenY);
      // Right
      overlayCtx.moveTo(screenX + tickDist, screenY);
      overlayCtx.lineTo(screenX + tickDist + tickLen, screenY);
      overlayCtx.stroke();

      overlayCtx.restore();
    }

    // ========================================================
    // 3. COUNTDOWN TIMER BADGE ON UI
    // ========================================================
    if (config.showGrenadeTimer) {
      overlayCtx.save();
      overlayCtx.font = '700 11px Inter, -apple-system, sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.textBaseline = 'middle';

      const textWidth = overlayCtx.measureText(badgeText).width;
      const badgeW = textWidth + 14;
      const badgeH = 19;
      const badgeX = screenX - badgeW / 2;
      const badgeY = screenY - 28;

      // Dark translucent pill container
      overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      overlayCtx.beginPath();
      overlayCtx.roundRect(badgeX, badgeY, badgeW, badgeH, 4);
      overlayCtx.fill();

      // Border outline
      overlayCtx.strokeStyle = themeColor;
      overlayCtx.lineWidth = isImminent ? 1.8 : 1.0;
      overlayCtx.stroke();

      // Remaining fuse progress bar inside bottom of pill
      if (!rec.isC4 || rec.c4Activated) {
        const barW = Math.max(0, (badgeW - 4) * timeFraction);
        overlayCtx.fillStyle = themeColor;
        overlayCtx.beginPath();
        overlayCtx.roundRect(badgeX + 2, badgeY + badgeH - 3, barW, 2, 1);
        overlayCtx.fill();
      }

      // Badge text label
      overlayCtx.fillStyle = isImminent && Math.sin(now / 60) > 0 ? '#fca5a5' : '#f8fafc';
      overlayCtx.fillText(badgeText, screenX, badgeY + badgeH / 2 - 1);

      overlayCtx.restore();
    }
  }
}
