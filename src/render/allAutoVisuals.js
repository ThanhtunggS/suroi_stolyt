/**
 * All Automatic Visual Overlay: Obstacle/Wall/Stair Hitbox Highlighter,
 * Multi-Point A* Path, Breach Ring, Cover Marker & Tactical Goal
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { TWO_PI } from '../math/geometry.js';
import { getObstacleHitbox } from '../math/hitboxes.js';
import { getPlayerWorldPosition } from '../core/kinematics.js';
import { getObstaclesList, isObstacleOnSameLayer, canMeleeBreakObstacle, checkBulletObstacleIntersection } from '../core/obstacles.js';
import { wmCollectAllBuildings, wmGetObjectPos } from '../ai/worldMemory.js';
import { overlayCtx, worldToScreen } from './canvas.js';

function getAllAutoStateColor(label) {
  if (!label) return '#38bdf8';
  if (label === 'ENGAGE' || label === 'KILL' || label === 'RICOCHET' || label === 'APPROACH' || label === 'MELEE' || label === 'BREACH') return '#ef4444';
  if (label === 'RETREAT' || label === 'HEALING') return '#22c55e';
  if (label === 'DODGE' || label === 'GAS' || label === 'EXPLORE' || label === 'STAIRS') return '#f59e0b';
  return '#38bdf8';
}

function aaVisDrawHitbox(hb, fallbackPos, scale, fillStyle, strokeStyle, dashed = false) {
  // Never invent phantom circles for objects without a real hitbox!
  if (!hb) return;

  if (Array.isArray(hb.hitboxes)) {
    for (const sub of hb.hitboxes) {
      aaVisDrawHitbox(sub, fallbackPos, scale, fillStyle, strokeStyle, dashed);
    }
    return;
  }

  if (hb.type === 0 || (typeof hb.radius === 'number' && !hb.min)) {
    const c = hb.position || fallbackPos;
    const r = typeof hb.radius === 'number' ? hb.radius : (scale || 1) * 1.8;
    if (!c) return;
    const sp = worldToScreen(c);
    const spEdge = worldToScreen({ x: c.x + r, y: c.y });
    if (!sp || !spEdge) return;
    const rPx = Math.max(3, Math.hypot(spEdge.x - sp.x, spEdge.y - sp.y));
    overlayCtx.beginPath();
    if (dashed) overlayCtx.setLineDash([4, 3]);
    overlayCtx.arc(sp.x, sp.y, rPx, 0, TWO_PI);
    if (fillStyle) { overlayCtx.fillStyle = fillStyle; overlayCtx.fill(); }
    if (strokeStyle) { overlayCtx.strokeStyle = strokeStyle; overlayCtx.lineWidth = 1.4; overlayCtx.stroke(); }
    if (dashed) overlayCtx.setLineDash([]);
    return;
  }

  if (hb.min && hb.max) {
    const p1 = worldToScreen({ x: hb.min.x, y: hb.min.y });
    const p2 = worldToScreen({ x: hb.max.x, y: hb.max.y });
    if (!p1 || !p2) return;
    const rx = Math.min(p1.x, p2.x);
    const ry = Math.min(p1.y, p2.y);
    const rw = Math.abs(p2.x - p1.x);
    const rh = Math.abs(p2.y - p1.y);
    if (rw < 1 || rh < 1) return;
    overlayCtx.beginPath();
    if (dashed) overlayCtx.setLineDash([5, 3]);
    overlayCtx.rect(rx, ry, rw, rh);
    if (fillStyle) { overlayCtx.fillStyle = fillStyle; overlayCtx.fill(); }
    if (strokeStyle) { overlayCtx.strokeStyle = strokeStyle; overlayCtx.lineWidth = 1.4; overlayCtx.stroke(); }
    if (dashed) overlayCtx.setLineDash([]);
    return;
  }

  if (Array.isArray(hb.points) && hb.points.length >= 2) {
    const spts = [];
    for (const pt of hb.points) {
      const sp = worldToScreen(pt);
      if (sp) spts.push(sp);
    }
    if (spts.length < 2) return;
    overlayCtx.beginPath();
    if (dashed) overlayCtx.setLineDash([4, 3]);
    overlayCtx.moveTo(spts[0].x, spts[0].y);
    for (let i = 1; i < spts.length; i++) overlayCtx.lineTo(spts[i].x, spts[i].y);
    overlayCtx.closePath();
    if (fillStyle) { overlayCtx.fillStyle = fillStyle; overlayCtx.fill(); }
    if (strokeStyle) { overlayCtx.strokeStyle = strokeStyle; overlayCtx.lineWidth = 1.4; overlayCtx.stroke(); }
    if (dashed) overlayCtx.setLineDash([]);
    return;
  }

  if (typeof hb.toRectangle === 'function') {
    try {
      const rect = hb.toRectangle();
      if (rect && rect.min && rect.max) {
        aaVisDrawHitbox(rect, fallbackPos, scale, fillStyle, strokeStyle, dashed);
      }
    } catch (_) {}
  }
}

function aaVisGetEdgeMid(min, max, edgeIdx) {
  const cx = (min.x + max.x) * 0.5;
  const cy = (min.y + max.y) * 0.5;
  switch (edgeIdx) {
    case 0: return { x: cx, y: min.y };
    case 1: return { x: max.x, y: cy };
    case 2: return { x: cx, y: max.y };
    case 3: return { x: min.x, y: cy };
    default: return { x: cx, y: cy };
  }
}

function aaVisRenderDetectedObstacles(localPos, playerLayer) {
  const pxPerUnit = Math.max(6, state.pixelsPerWorldUnit || 20);
  const viewHalfW = ((typeof window !== 'undefined' ? window.innerWidth : 1280) * 0.5) / pxPerUnit + 20;
  const viewHalfH = ((typeof window !== 'undefined' ? window.innerHeight : 720) * 0.5) / pxPerUnit + 20;

  const pool = window.__SUROI_OBJECT_POOL__ || (window.__SUROI_GAME__ && window.__SUROI_GAME__.objects) || (window.Game && window.Game.objects);
  const buildings = wmCollectAllBuildings(pool);
  const obstacles = getObstaclesList();
  const curMelee = state.lastSense?.melee || null;

  // 1. Building wall hitboxes (solid red) — viewport culled with +85u building margin
  const bHalfW = viewHalfW + 85;
  const bHalfH = viewHalfH + 85;
  for (const b of buildings) {
    if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
    if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
    if (b.position && (Math.abs(b.position.x - localPos.x) > bHalfW || Math.abs(b.position.y - localPos.y) > bHalfH)) continue;
    aaVisDrawHitbox(b.hitbox, b.position, 1, 'rgba(239, 68, 68, 0.14)', 'rgba(239, 68, 68, 0.72)', false);
  }

  // 2. Obstacles: Strictly synced with A* — YELLOW = breakable right now, RED = solid, AMBER = activatable Lv4 table!
  for (const obs of obstacles) {
    if (!obs || obs.destroyed) continue;
    // Buildings are already drawn in loop 1 (prevents phantom center markers)
    if (obs.isBuilding || obs.type === 4) continue;
    const def = obs.definition;
    const isStair = !!def?.isStair;
    const isWindow = !!def?.isWindow;
    if (obs.dead && !isWindow) continue;

    const idLow = String(def?.idString || obs.idString || '').toLowerCase();
    const isActivatableLoot = !!(
      def?.isActivatable &&
      !obs.activated &&
      !obs.isDoor &&
      !isStair &&
      !/(bunker|button|lever|generator|recorder|speaker|terminal|control_panel)/i.test(idLow)
    );
    if (def?.noCollisions && !isStair && !isActivatableLoot) continue;

    const pos = wmGetObjectPos(obs);
    if (!pos || Math.abs(pos.x - localPos.x) > viewHalfW || Math.abs(pos.y - localPos.y) > viewHalfH) continue;

    const hb = getObstacleHitbox(obs);
    const scale = typeof obs.scale === 'number' ? obs.scale : (typeof def?.scale === 'number' ? def.scale : 1);

    if (isActivatableLoot) {
      if (isObstacleOnSameLayer(obs, playerLayer)) {
        aaVisDrawHitbox(hb, pos, scale, 'rgba(245, 158, 11, 0.20)', '#f59e0b', true);
      }
      continue;
    }

    if (isStair) {
      const stairLayer = typeof obs.layer === 'number' ? obs.layer : 0;
      if (Math.abs(stairLayer - playerLayer) > 2) continue;
      aaVisDrawHitbox(hb, pos, scale, 'rgba(56, 189, 248, 0.16)', 'rgba(56, 189, 248, 0.92)', true);
      if (hb && hb.min && hb.max && def.activeEdges) {
        const ori = obs.orientation || 0;
        const highEdge = (((def.activeEdges.high ?? 0) - ori) % 4 + 4) % 4;
        const lowEdge = (((def.activeEdges.low ?? 2) - ori) % 4 + 4) % 4;
        const pHigh = worldToScreen(aaVisGetEdgeMid(hb.min, hb.max, highEdge));
        const pLow = worldToScreen(aaVisGetEdgeMid(hb.min, hb.max, lowEdge));
        if (pHigh && pLow) {
          overlayCtx.beginPath();
          overlayCtx.moveTo(pHigh.x, pHigh.y);
          overlayCtx.lineTo(pLow.x, pLow.y);
          overlayCtx.strokeStyle = '#38bdf8';
          overlayCtx.lineWidth = 2;
          overlayCtx.stroke();
          overlayCtx.font = '700 9px Inter, system-ui, sans-serif';
          overlayCtx.fillStyle = '#38bdf8';
          overlayCtx.textAlign = 'center';
          overlayCtx.fillText('STAIR', (pHigh.x + pLow.x) * 0.5, (pHigh.y + pLow.y) * 0.5 - 4);
        }
      }
      continue;
    }

    if (!isObstacleOnSameLayer(obs, playerLayer)) continue;

    if (obs.isDoor) {
      if (!obs.door?.locked) {
        const isOpen = obs.door?.offset !== 0;
        aaVisDrawHitbox(
          hb,
          pos,
          scale,
          isOpen ? 'rgba(34, 197, 94, 0.16)' : 'rgba(34, 197, 94, 0.24)',
          'rgba(34, 197, 94, 0.88)',
          isOpen
        );
        continue;
      }
    }

    if (isWindow || !canMeleeBreakObstacle(obs, curMelee)) {
      aaVisDrawHitbox(hb, pos, scale, 'rgba(239, 68, 68, 0.18)', 'rgba(239, 68, 68, 0.78)', false);
    } else {
      aaVisDrawHitbox(hb, pos, scale, 'rgba(250, 204, 21, 0.14)', 'rgba(250, 204, 21, 0.68)', false);
    }
  }
}

export function renderAllAutoVisuals() {
  if (!config.enabled || !config.allAutomatic || !overlayCtx) return;
  if (!config.allAutoShowVisuals && !config.allAutoShowObstacles) return;

  const player = state.localPlayer;
  if (!player || player.dead || player.destroyed) return;

  const localPos = getPlayerWorldPosition(player);
  const startScreen = localPos ? worldToScreen(localPos) : null;
  if (!startScreen) return;

  const playerLayer = typeof player.layer === 'number' ? player.layer : 0;
  const color = getAllAutoStateColor(state.allAutoModeLabel);

  overlayCtx.save();

  // 0. Highlight detected walls, obstacles, doors & stairs
  if (config.allAutoShowObstacles) {
    aaVisRenderDetectedObstacles(localPos, playerLayer);
  }

  if (!config.allAutoShowVisuals) {
    overlayCtx.restore();
    return;
  }

  // 1. Tactical Cover Marker (if retreating behind cover)
  if (state.allAutoCoverPos) {
    const covScreen = worldToScreen(state.allAutoCoverPos);
    if (covScreen) {
      overlayCtx.beginPath();
      overlayCtx.arc(covScreen.x, covScreen.y, 10, 0, TWO_PI);
      overlayCtx.strokeStyle = '#22c55e';
      overlayCtx.lineWidth = 2;
      overlayCtx.stroke();
      overlayCtx.font = '700 10px Inter, system-ui, sans-serif';
      overlayCtx.fillStyle = '#22c55e';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('COVER', covScreen.x, covScreen.y - 14);
    }
  }

  // 2. Highlight target / breaching obstacle
  if (state.allAutoTargetObs && !state.allAutoTargetObs.dead && !state.allAutoTargetObs.destroyed) {
    const obsPos = state.allAutoTargetObs.position;
    const obsScreen = obsPos ? worldToScreen(obsPos) : null;
    if (obsScreen) {
      overlayCtx.beginPath();
      overlayCtx.arc(obsScreen.x, obsScreen.y, 14, 0, TWO_PI);
      overlayCtx.strokeStyle = '#f59e0b';
      overlayCtx.lineWidth = 2;
      overlayCtx.stroke();
    }
  }

  // 3. Multi-point A* planned path (falls back to direct line if < 2 points)
  const pathPts = Array.isArray(state.allAutoPathPoints) ? state.allAutoPathPoints : [];
  let drewPath = false;
  if (pathPts.length >= 2) {
    const screenPts = [];
    for (const pt of pathPts) {
      const sp = worldToScreen(pt);
      if (sp) screenPts.push(sp);
    }
    if (screenPts.length >= 2) {
      drewPath = true;
      overlayCtx.beginPath();
      overlayCtx.setLineDash([6, 4]);
      overlayCtx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) {
        overlayCtx.lineTo(screenPts[i].x, screenPts[i].y);
      }
      overlayCtx.strokeStyle = color;
      overlayCtx.lineWidth = 2.0;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      for (let i = 1; i < screenPts.length - 1; i++) {
        overlayCtx.beginPath();
        overlayCtx.arc(screenPts[i].x, screenPts[i].y, 3, 0, TWO_PI);
        overlayCtx.fillStyle = color;
        overlayCtx.fill();
      }
    }
  }

  // 3b. Short-Horizon Multi-Goal Tour Preview (Stop_1 -> Stop_2 -> Anchor ★)
  const tourStops = Array.isArray(state.allAutoTourStops) ? state.allAutoTourStops : [];
  if (tourStops.length >= 2) {
    const tScreens = [];
    for (const ts of tourStops) {
      const sp = ts?.pos ? worldToScreen(ts.pos) : null;
      if (sp) tScreens.push({ sp, ts });
    }
    if (tScreens.length >= 2) {
      overlayCtx.beginPath();
      overlayCtx.setLineDash([4, 6]);
      overlayCtx.moveTo(tScreens[0].sp.x, tScreens[0].sp.y);
      for (let i = 1; i < tScreens.length; i++) {
        overlayCtx.lineTo(tScreens[i].sp.x, tScreens[i].sp.y);
      }
      const lastAnchorCat = tourStops[tourStops.length - 1]?.cat;
      overlayCtx.strokeStyle = lastAnchorCat === 'CAT_11' ? 'rgba(239, 68, 68, 0.55)' : 'rgba(56, 189, 248, 0.55)';
      overlayCtx.lineWidth = 1.6;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);

      for (let i = 0; i < tScreens.length; i++) {
        const { sp, ts } = tScreens[i];
        const badgeCol = ts.cat === 'CAT_11' ? '#ef4444' : (ts.isAnchor ? '#f59e0b' : '#38bdf8');
        overlayCtx.beginPath();
        overlayCtx.arc(sp.x, sp.y, 7, 0, TWO_PI);
        overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.90)';
        overlayCtx.fill();
        overlayCtx.strokeStyle = badgeCol;
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();

        overlayCtx.font = '700 9px Inter, system-ui, sans-serif';
        overlayCtx.fillStyle = badgeCol;
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'middle';
        overlayCtx.fillText(ts.isAnchor ? '★' : String(ts.index), sp.x, sp.y + 0.5);

        if (i > 0 && ts.label) {
          overlayCtx.textBaseline = 'bottom';
          overlayCtx.fillStyle = badgeCol;
          overlayCtx.fillText(`${ts.label} [${ts.priority}]`, sp.x, sp.y - 9);
        }
      }
    }
  }

  // 4. Goal Ring & Label
  if (state.allAutoGoalPos) {
    const goalScreen = worldToScreen(state.allAutoGoalPos);
    if (goalScreen) {
      if (!drewPath) {
        const directBlocked = !!checkBulletObstacleIntersection(localPos, state.allAutoGoalPos, playerLayer);
        if (!directBlocked) {
          overlayCtx.beginPath();
          overlayCtx.setLineDash([6, 5]);
          overlayCtx.moveTo(startScreen.x, startScreen.y);
          overlayCtx.lineTo(goalScreen.x, goalScreen.y);
          overlayCtx.strokeStyle = color;
          overlayCtx.lineWidth = 2.0;
          overlayCtx.stroke();
          overlayCtx.setLineDash([]);
        }
      }

      overlayCtx.beginPath();
      overlayCtx.arc(goalScreen.x, goalScreen.y, 8, 0, TWO_PI);
      overlayCtx.strokeStyle = color;
      overlayCtx.lineWidth = 2;
      overlayCtx.stroke();

      overlayCtx.beginPath();
      overlayCtx.arc(goalScreen.x, goalScreen.y, 3, 0, TWO_PI);
      overlayCtx.fillStyle = color;
      overlayCtx.fill();

      if (state.allAutoGoalLabel) {
        overlayCtx.font = '700 10px Inter, system-ui, sans-serif';
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'bottom';
        const tw = overlayCtx.measureText(state.allAutoGoalLabel).width;
        overlayCtx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        overlayCtx.fillRect(goalScreen.x - tw / 2 - 5, goalScreen.y - 26, tw + 10, 14);
        overlayCtx.fillStyle = color;
        overlayCtx.fillText(state.allAutoGoalLabel, goalScreen.x, goalScreen.y - 13);
      }
    }
  }

  overlayCtx.restore();
}
