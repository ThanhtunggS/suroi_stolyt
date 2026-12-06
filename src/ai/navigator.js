/**
 * All Automatic: Multi-Layer 2D Grid A* Pathfinder, Stair Transition Router,
 * Destructible Breach Planner, Auto-Door & Anti-Stuck
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { normalizeAngle } from '../math/geometry.js';
import { movementKeys } from '../core/kinematics.js';
import { isObstacleOnSameLayer, canMeleeBreakObstacle, getClosestPointOnObstacle, checkBulletObstacleIntersection } from '../core/obstacles.js';
import { getObstacleHitbox } from '../math/hitboxes.js';
import { aiSendInteract } from './sense.js';
import { wmGetObjectPos } from './worldMemory.js';

const NAV_GRID_SIZE = 65;
const NAV_HALF = 32;
const NAV_CELL_SIZE = 1.5;
const NAV_PLAYER_PAD = 1.05;
const NAV_TOTAL_CELLS = NAV_GRID_SIZE * NAV_GRID_SIZE;
const NAV_REPLAN_MS = 1400;
const NAV_REPLAN_MOVING_MS = 320;
const NAV_STUCK_BREACH_MS = 2000;
const NAV_STUCK_SAMPLE_MS = 150;

// Preallocated typed buffers for zero-GC A* execution
const navCostGrid = new Float32Array(NAV_TOTAL_CELLS);
const navObsIdxGrid = new Int16Array(NAV_TOTAL_CELLS);
const navGScore = new Float32Array(NAV_TOTAL_CELLS);
const navCameFrom = new Int16Array(NAV_TOTAL_CELLS);
const navClosed = new Uint8Array(NAV_TOTAL_CELLS);
const navHeapIdx = new Int16Array(NAV_TOTAL_CELLS);
const navHeapF = new Float32Array(NAV_TOTAL_CELLS);
let navHeapSize = 0;

let navStuckHistory = [];
let navLastStuckSampleAt = 0;
let navStuckCount = 0;
let navSlideUntil = 0;
let navSlideAngle = 0;
let navSlideSign = 1;
let navActiveBreachObs = null;
let navActiveBreachUntil = 0;
let navUnreachableAngle = 0;
let navUnreachableUntil = 0;

let navCachedPlan = null;

export function navResetState() {
  navStuckHistory = [];
  navLastStuckSampleAt = 0;
  navStuckCount = 0;
  navSlideUntil = 0;
  navSlideAngle = 0;
  navSlideSign = 1;
  navActiveBreachObs = null;
  navActiveBreachUntil = 0;
  navUnreachableAngle = 0;
  navUnreachableUntil = 0;
  navCachedPlan = null;
  state.allAutoPathPoints = [];
}

function navHeapPush(idx, f) {
  let pos = navHeapSize++;
  navHeapIdx[pos] = idx;
  navHeapF[pos] = f;
  while (pos > 0) {
    const parent = (pos - 1) >> 1;
    if (navHeapF[parent] <= f) break;
    navHeapIdx[pos] = navHeapIdx[parent];
    navHeapF[pos] = navHeapF[parent];
    pos = parent;
  }
  navHeapIdx[pos] = idx;
  navHeapF[pos] = f;
}

function navHeapPop() {
  const top = navHeapIdx[0];
  navHeapSize--;
  if (navHeapSize > 0) {
    const lastIdx = navHeapIdx[navHeapSize];
    const lastF = navHeapF[navHeapSize];
    let pos = 0;
    const half = navHeapSize >> 1;
    while (pos < half) {
      let child = (pos << 1) + 1;
      const right = child + 1;
      if (right < navHeapSize && navHeapF[right] < navHeapF[child]) {
        child = right;
      }
      if (lastF <= navHeapF[child]) break;
      navHeapIdx[pos] = navHeapIdx[child];
      navHeapF[pos] = navHeapF[child];
      pos = child;
    }
    navHeapIdx[pos] = lastIdx;
    navHeapF[pos] = lastF;
  }
  return top;
}

function navMarkCircleCells(cx, cy, radius, originX, originY, costVal, obsIdx) {
  const minGx = Math.max(0, Math.floor((cx - radius - originX) / NAV_CELL_SIZE));
  const maxGx = Math.min(NAV_GRID_SIZE - 1, Math.floor((cx + radius - originX) / NAV_CELL_SIZE));
  const minGy = Math.max(0, Math.floor((cy - radius - originY) / NAV_CELL_SIZE));
  const maxGy = Math.min(NAV_GRID_SIZE - 1, Math.floor((cy + radius - originY) / NAV_CELL_SIZE));
  const rSq = radius * radius;

  for (let gy = minGy; gy <= maxGy; gy++) {
    const wy = originY + (gy + 0.5) * NAV_CELL_SIZE;
    const dy = wy - cy;
    const dySq = dy * dy;
    const rowOff = gy * NAV_GRID_SIZE;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const wx = originX + (gx + 0.5) * NAV_CELL_SIZE;
      const dx = wx - cx;
      if (dx * dx + dySq <= rSq) {
        const idx = rowOff + gx;
        if (costVal === Infinity) {
          navCostGrid[idx] = Infinity;
          navObsIdxGrid[idx] = obsIdx;
        } else if (costVal > navCostGrid[idx] && navCostGrid[idx] !== Infinity) {
          navCostGrid[idx] = costVal;
          if (obsIdx >= 0) navObsIdxGrid[idx] = obsIdx;
        }
      }
    }
  }
}

function navMarkRectCells(minX, minY, maxX, maxY, pad, originX, originY, costVal, obsIdx, forceOverwrite = false) {
  const x1 = Math.min(minX, maxX) - pad;
  const x2 = Math.max(minX, maxX) + pad;
  const y1 = Math.min(minY, maxY) - pad;
  const y2 = Math.max(minY, maxY) + pad;

  const minGx = Math.max(0, Math.floor((x1 - originX) / NAV_CELL_SIZE));
  const maxGx = Math.min(NAV_GRID_SIZE - 1, Math.floor((x2 - originX) / NAV_CELL_SIZE));
  const minGy = Math.max(0, Math.floor((y1 - originY) / NAV_CELL_SIZE));
  const maxGy = Math.min(NAV_GRID_SIZE - 1, Math.floor((y2 - originY) / NAV_CELL_SIZE));

  for (let gy = minGy; gy <= maxGy; gy++) {
    const rowOff = gy * NAV_GRID_SIZE;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const idx = rowOff + gx;
      if (forceOverwrite) {
        navCostGrid[idx] = costVal;
        navObsIdxGrid[idx] = obsIdx;
      } else if (costVal === Infinity) {
        navCostGrid[idx] = Infinity;
        navObsIdxGrid[idx] = obsIdx;
      } else if (costVal > navCostGrid[idx] && navCostGrid[idx] !== Infinity) {
        navCostGrid[idx] = costVal;
        if (obsIdx >= 0) navObsIdxGrid[idx] = obsIdx;
      }
    }
  }
}

function navRasterizeHitbox(hb, pos, scale, pad, originX, originY, costVal, obsIdx, forceOverwrite = false) {
  // Never invent phantom circular walls for objects that have no real hitbox!
  if (!hb) return;

  if (Array.isArray(hb.hitboxes)) {
    for (const sub of hb.hitboxes) {
      navRasterizeHitbox(sub, pos, scale, pad, originX, originY, costVal, obsIdx, forceOverwrite);
    }
    return;
  }

  if (hb.type === 0 || (typeof hb.radius === 'number' && !hb.min)) {
    const c = hb.position || pos;
    const r = (typeof hb.radius === 'number' ? hb.radius : (scale || 1) * 1.9) + pad;
    if (c) navMarkCircleCells(c.x, c.y, r, originX, originY, costVal, obsIdx);
    return;
  }

  if (hb.min && hb.max) {
    navMarkRectCells(hb.min.x, hb.min.y, hb.max.x, hb.max.y, pad, originX, originY, costVal, obsIdx, forceOverwrite);
    return;
  }

  if (typeof hb.toRectangle === 'function') {
    try {
      const rect = hb.toRectangle();
      if (rect && rect.min && rect.max) {
        navMarkRectCells(rect.min.x, rect.min.y, rect.max.x, rect.max.y, pad, originX, originY, costVal, obsIdx, forceOverwrite);
        return;
      }
    } catch (_) {}
  }

  if (Array.isArray(hb.points) && hb.points.length >= 2) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of hb.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    navMarkRectCells(minX, minY, maxX, maxY, pad, originX, originY, costVal, obsIdx, forceOverwrite);
  }
}

function navCellHasLOS(gx0, gy0, gx1, gy1) {
  let x = gx0;
  let y = gy0;
  const dx = Math.abs(gx1 - gx0);
  const dy = Math.abs(gy1 - gy0);
  const sx = gx0 < gx1 ? 1 : -1;
  const sy = gy0 < gy1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    const idx = y * NAV_GRID_SIZE + x;
    if (navCostGrid[idx] > 2.5) return false;
    if (x === gx1 && y === gy1) break;
    const e2 = err * 2;
    const stepX = e2 > -dy;
    const stepY = e2 < dx;
    if (stepX) { err -= dy; x += sx; }
    if (stepY) { err += dx; y += sy; }
    // Check orthogonal corner clearance on diagonal Bresenham steps
    if (stepX && stepY) {
      if (navCostGrid[y * NAV_GRID_SIZE + (x - sx)] > 2.5) return false;
      if (navCostGrid[(y - sy) * NAV_GRID_SIZE + x] > 2.5) return false;
    }
  }
  return true;
}

function navGetStairEdgePoint(min, max, edgeIdx, offsetOutside) {
  const cx = (min.x + max.x) * 0.5;
  const cy = (min.y + max.y) * 0.5;
  // Suroi RectangleHitbox edges (obstacle.ts:541):
  // 0: (min.x..max.x, min.y) -> North (normal: 0, -1)
  // 1: (max.x, min.y..max.y) -> East  (normal: 1, 0)
  // 2: (min.x..max.x, max.y) -> South (normal: 0, 1)
  // 3: (min.x, min.y..max.y) -> West  (normal: -1, 0)
  switch (edgeIdx) {
    case 0: return { x: cx, y: min.y - offsetOutside };
    case 1: return { x: max.x + offsetOutside, y: cy };
    case 2: return { x: cx, y: max.y + offsetOutside };
    case 3: return { x: min.x - offsetOutside, y: cy };
    default: return { x: cx, y: cy };
  }
}

export function navResolveStairWaypoint(localPos, goalPos, goalLayer, obstacles, playerLayer) {
  if (typeof goalLayer !== 'number' || typeof playerLayer !== 'number') return null;
  if (goalLayer === playerLayer) return null;
  if (!Array.isArray(obstacles)) return null;

  const goingDown = goalLayer < playerLayer;
  let bestStair = null;
  let bestScore = Infinity;

  for (const obs of obstacles) {
    if (!obs || obs.dead || obs.destroyed) continue;
    if (!obs.definition?.isStair) continue;

    const stairLayer = typeof obs.layer === 'number' ? obs.layer : 0;
    if (goingDown) {
      if (stairLayer > playerLayer || stairLayer < goalLayer) continue;
    } else {
      if (stairLayer < playerLayer || stairLayer > goalLayer) continue;
    }

    const hb = getObstacleHitbox(obs);
    if (!hb) continue;
    let rect = null;
    if (hb.min && hb.max) rect = hb;
    else if (typeof hb.toRectangle === 'function') {
      try { rect = hb.toRectangle(); } catch (_) {}
    }
    if (!rect || !rect.min || !rect.max) continue;

    const activeEdges = obs.definition.activeEdges;
    if (!activeEdges) continue;
    const ori = obs.orientation || 0;
    const highEdge = (((activeEdges.high ?? 0) - ori) % 4 + 4) % 4;
    const lowEdge = (((activeEdges.low ?? 2) - ori) % 4 + 4) % 4;

    const entryEdge = goingDown ? highEdge : lowEdge;
    const exitEdge = goingDown ? lowEdge : highEdge;
    const entryPt = navGetStairEdgePoint(rect.min, rect.max, entryEdge, 2.0);
    const exitPt = navGetStairEdgePoint(rect.min, rect.max, exitEdge, 3.6);
    const center = { x: (rect.min.x + rect.max.x) * 0.5, y: (rect.min.y + rect.max.y) * 0.5 };

    const dPlayer = Math.hypot(entryPt.x - localPos.x, entryPt.y - localPos.y);
    const dGoal = Math.hypot(goalPos.x - exitPt.x, goalPos.y - exitPt.y);
    const sc = dPlayer + dGoal * 0.65;
    if (sc < bestScore) {
      bestScore = sc;
      bestStair = { rect, entryPt, exitPt, center, entryEdge, exitEdge };
    }
  }

  if (!bestStair) return null;

  const r = bestStair.rect;
  const insideStair = (
    localPos.x >= r.min.x - 1.1 && localPos.x <= r.max.x + 1.1 &&
    localPos.y >= r.min.y - 1.1 && localPos.y <= r.max.y + 1.1
  );
  const dEntry = Math.hypot(bestStair.entryPt.x - localPos.x, bestStair.entryPt.y - localPos.y);
  const onStairLayer = Math.abs(playerLayer % 2) === 1;

  // Phase B: Already on transition layer (-1/+1), inside stair rect, or aligned at stair mouth ->
  // traverse DIRECTLY through center -> exitPt (NEVER let 2D A* detour around the bunker's outer U-walls!)
  if (onStairLayer || insideStair || dEntry < 2.6) {
    const dCenter = Math.hypot(bestStair.center.x - localPos.x, bestStair.center.y - localPos.y);
    const dCenterToExit = Math.hypot(bestStair.exitPt.x - bestStair.center.x, bestStair.exitPt.y - bestStair.center.y);
    const dPlayerToExit = Math.hypot(bestStair.exitPt.x - localPos.x, bestStair.exitPt.y - localPos.y);
    const needCenterFirst = dCenter > 1.8 && dPlayerToExit > dCenterToExit + 0.5;
    return {
      point: needCenterFirst ? bestStair.center : bestStair.exitPt,
      directTraverse: true,
      waypoints: needCenterFirst ? [bestStair.center, bestStair.exitPt] : [bestStair.exitPt]
    };
  }

  // Phase A: Approach the open mouth of the stairs using A*
  return {
    point: bestStair.entryPt,
    directTraverse: false,
    waypoints: [bestStair.entryPt]
  };
}

export function navComputeGridAStar(localPos, goalPos, ignoreGoalObs, buildings, obstacles, hazards, sense, playerLayer) {
  const originX = Math.round(localPos.x / NAV_CELL_SIZE) * NAV_CELL_SIZE - (NAV_HALF + 0.5) * NAV_CELL_SIZE;
  const originY = Math.round(localPos.y / NAV_CELL_SIZE) * NAV_CELL_SIZE - (NAV_HALF + 0.5) * NAV_CELL_SIZE;

  navCostGrid.fill(1.0);
  navObsIdxGrid.fill(-1);

  const mapW = sense?.map?.mapWidth || 1924;
  const mapH = sense?.map?.mapHeight || 1924;

  // Map boundary guard, gas storm penalty & water soft penalty
  const terrain = sense?.map?.terrain;
  const gas = sense?.gas;
  const penalizeGasCells = !!(gas && gas.gasState > 0 && gas.hasLiveRedGas && !gas.inGas);
  const gasSafeR = penalizeGasCells ? Math.max(6, gas.gasRadius - 7.5) : 99999;
  const gasSafeRSq = gasSafeR * gasSafeR;
  for (let gy = 0; gy < NAV_GRID_SIZE; gy++) {
    const wy = originY + (gy + 0.5) * NAV_CELL_SIZE;
    const rowOff = gy * NAV_GRID_SIZE;
    if (wy < 9 || wy > mapH - 9) {
      for (let gx = 0; gx < NAV_GRID_SIZE; gx++) navCostGrid[rowOff + gx] = Infinity;
      continue;
    }
    const gDy = penalizeGasCells ? (wy - gas.gasCenter.y) : 0;
    const gDySq = gDy * gDy;
    for (let gx = 0; gx < NAV_GRID_SIZE; gx++) {
      const wx = originX + (gx + 0.5) * NAV_CELL_SIZE;
      if (wx < 9 || wx > mapW - 9) {
        navCostGrid[rowOff + gx] = Infinity;
      } else {
        if (penalizeGasCells) {
          const gDx = wx - gas.gasCenter.x;
          if (gDx * gDx + gDySq > gasSafeRSq) {
            navCostGrid[rowOff + gx] = 8.5; // Soft penalty: path CAN cut through gas if needed, while strongly preferring safe zone
          }
        }
        if (terrain && typeof terrain.getFloor === 'function') {
          try {
            if (terrain.getFloor({ x: wx, y: wy }) === 'water' && navCostGrid[rowOff + gx] < 2.0) {
              navCostGrid[rowOff + gx] = 1.6;
            }
          } catch (_) {}
        }
      }
    }
  }

  // Live grenade / C4 hazard avoidance
  if (Array.isArray(hazards)) {
    for (const hz of hazards) {
      if (hz.isC4 && !hz.activated) continue;
      navMarkCircleCells(hz.x, hz.y, hz.radius || 10, originX, originY, Infinity, -2);
    }
  }

  // Rasterize building walls (buildings expose GroupHitbox of wall segments, leaving doorways open)
  if (Array.isArray(buildings)) {
    for (const b of buildings) {
      if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
      if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
      if (b.position && Math.hypot(b.position.x - localPos.x, b.position.y - localPos.y) > 200) continue;
      navRasterizeHitbox(b.hitbox, b.position, 1, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
    }
  }

  // Rasterize obstacles (distinguishing doors, windows, unbreakable/hard objects, and smashable crates/walls)
  const hasAdvAthletics = !!(sense?.player && typeof sense.player.hasPerk === 'function' && sense.player.hasPerk('advanced_athletics'));
  const unlockedDoors = [];
  if (Array.isArray(obstacles)) {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs || obs.destroyed) continue;
      // Buildings are already rasterized via the dedicated buildings loop above (avoids phantom center circles!)
      if (obs.isBuilding || obs.type === 4) continue;
      const def = obs.definition;
      const isWindow = !!def?.isWindow;
      // Broken windows STILL block player walking unless player has AdvancedAthletics perk
      if (obs.dead && (!isWindow || hasAdvAthletics)) continue;
      if (ignoreGoalObs && obs === ignoreGoalObs) continue;
      if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
      if (def && (def.noCollisions || def.isStair)) continue;

      const pos = wmGetObjectPos(obs);
      if (pos && Math.hypot(pos.x - localPos.x, pos.y - localPos.y) > 110) continue;

      if (obs.isDoor) {
        if (obs.door?.offset !== 0) {
          // Open door leaf still has a solid hitbox -> give soft cost so A* steers cleanly around its edge
          const openHb = getObstacleHitbox(obs);
          navRasterizeHitbox(openHb, pos, 1, NAV_PLAYER_PAD * 0.75, originX, originY, 4.5, -1, false);
          continue;
        }
        if (!obs.door?.locked) {
          unlockedDoors.push(obs); // Carve after obstacles so building wall padding cannot seal doorways
          continue;
        }
      }

      const hb = getObstacleHitbox(obs);
      if (!hb) continue;
      const scale = typeof obs.scale === 'number' ? obs.scale : (typeof def?.scale === 'number' ? def.scale : 1);
      const isBuildingWall = !!(def?.isWall || (typeof def?.idString === 'string' && def.idString.includes('_wall')));

      if (isWindow) {
        // Windows cannot be walked through even when broken (unless AdvancedAthletics) -> strictly Infinity
        navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
      } else if (isBuildingWall) {
        if (canMeleeBreakObstacle(obs, sense?.melee)) {
          // Breakable yellow building wall: very high cost (240) so A* ALWAYS uses doors/open paths first,
          // yet CAN route directly through the yellow wall if boxed in (and immediately breach on arrival!)
          navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD * 0.85, originX, originY, 240.0, i, false);
        } else {
          // Solid unbreakable red wall -> strictly Infinity (never routed through)
          navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
        }
      } else if (canMeleeBreakObstacle(obs, sense?.melee)) {
        // High consistent cost (120) for breakable crates/tables/trees so A* prefers open detours,
        // while routing through and immediately breaching on arrival if no clear detour exists.
        navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD * 0.85, originX, originY, 120.0, i, false);
      } else {
        navRasterizeHitbox(hb, pos, scale, NAV_PLAYER_PAD, originX, originY, Infinity, -2, false);
      }
    }
  }

  // Re-open unlocked doorways cleanly
  for (const door of unlockedDoors) {
    const hb = getObstacleHitbox(door);
    const pos = wmGetObjectPos(door);
    navRasterizeHitbox(hb, pos, 1, 0.3, originX, originY, 1.35, -1, true);
  }

  const startGx = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((localPos.x - originX) / NAV_CELL_SIZE)));
  const startGy = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((localPos.y - originY) / NAV_CELL_SIZE)));
  const startIdx = startGy * NAV_GRID_SIZE + startGx;

  // Ensure start cell never traps player inside padding or fake breach
  navCostGrid[startIdx] = 1.0;
  navObsIdxGrid[startIdx] = -1;

  // If the bot is wedged against indoor walls/furniture so no open neighbor (< 10) exists around startIdx
  // (note: a neighboring yellow crate has cost 120, which MUST NOT prevent unsealing truly open space!),
  // selectively unseal cardinal neighbors whose center is physically clear so A* routes cleanly indoors.
  let hasPassableStartNeighbor = false;
  for (let dy = -1; dy <= 1 && !hasPassableStartNeighbor; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = startGx + dx;
      const ny = startGy + dy;
      if (nx < 0 || nx >= NAV_GRID_SIZE || ny < 0 || ny >= NAV_GRID_SIZE) continue;
      if (navCostGrid[ny * NAV_GRID_SIZE + nx] < 10.0) {
        hasPassableStartNeighbor = true;
        break;
      }
    }
  }
  if (!hasPassableStartNeighbor) {
    const cardinals = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let c = 0; c < cardinals.length; c++) {
      const nx = startGx + cardinals[c][0];
      const ny = startGy + cardinals[c][1];
      if (nx < 0 || nx >= NAV_GRID_SIZE || ny < 0 || ny >= NAV_GRID_SIZE) continue;
      const nIdx = ny * NAV_GRID_SIZE + nx;
      const nWorld = {
        x: originX + (nx + 0.5) * NAV_CELL_SIZE,
        y: originY + (ny + 0.5) * NAV_CELL_SIZE
      };
      if (nWorld.x < 9 || nWorld.x > mapW - 9 || nWorld.y < 9 || nWorld.y > mapH - 9) continue;
      if (checkBulletObstacleIntersection(localPos, nWorld, playerLayer, ignoreGoalObs)) continue;

      let insideBody = false;
      if (Array.isArray(buildings)) {
        for (const b of buildings) {
          if (!b || b.destroyed || !b.hitbox || b.definition?.noCollisions) continue;
          if (typeof b.layer === 'number' && Math.abs(b.layer - playerLayer) > 1) continue;
          if (b.position && Math.hypot(b.position.x - nWorld.x, b.position.y - nWorld.y) > 80) continue;
          const surf = getClosestPointOnObstacle(b, nWorld);
          if (surf && surf.dist <= 0.25) {
            insideBody = true;
            break;
          }
        }
      }
      if (!insideBody && Array.isArray(obstacles)) {
        for (const obs of obstacles) {
          if (!obs || obs.destroyed || obs.isBuilding || obs.type === 4) continue;
          const def = obs.definition;
          if (obs.dead && !def?.isWindow) continue;
          if (ignoreGoalObs && obs === ignoreGoalObs) continue;
          if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
          if (def && (def.noCollisions || def.isStair)) continue;
          if (obs.isDoor && !obs.door?.locked && obs.door?.offset === 0) continue;
          const oPos = wmGetObjectPos(obs);
          if (oPos && Math.hypot(oPos.x - nWorld.x, oPos.y - nWorld.y) > 25) continue;
          const surf = getClosestPointOnObstacle(obs, nWorld);
          if (surf && surf.dist <= 0.25) {
            insideBody = true;
            break;
          }
        }
      }
      if (!insideBody) {
        navCostGrid[nIdx] = 2.0;
        navObsIdxGrid[nIdx] = -1;
      }
    }
  }

  let rawGoalGx = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((goalPos.x - originX) / NAV_CELL_SIZE)));
  let rawGoalGy = Math.max(0, Math.min(NAV_GRID_SIZE - 1, Math.floor((goalPos.y - originY) / NAV_CELL_SIZE)));
  let goalIdx = rawGoalGy * NAV_GRID_SIZE + rawGoalGx;
  let goalWasSnapped = false;

  // If rawGoalCell is solid (e.g. target near wall or inside container), snap to nearest passable neighbor
  // STRICTLY on the SAME side of any wall as goalPos (never snap across a building wall!)
  if (navCostGrid[goalIdx] === Infinity) {
    let bestSnapIdx = -1;
    let bestSnapD = Infinity;
    for (let rad = 1; rad <= 6 && bestSnapIdx === -1; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = rawGoalGx + dx;
          const ny = rawGoalGy + dy;
          if (nx < 0 || nx >= NAV_GRID_SIZE || ny < 0 || ny >= NAV_GRID_SIZE) continue;
          const ni = ny * NAV_GRID_SIZE + nx;
          if (navCostGrid[ni] < Infinity) {
            const cWorld = {
              x: originX + (nx + 0.5) * NAV_CELL_SIZE,
              y: originY + (ny + 0.5) * NAV_CELL_SIZE
            };
            // Reject candidate cells separated from goalPos by a solid wall/building
            if (checkBulletObstacleIntersection(cWorld, goalPos, playerLayer, ignoreGoalObs)) {
              continue;
            }
            const d = dx * dx + dy * dy;
            if (d < bestSnapD) {
              bestSnapD = d;
              bestSnapIdx = ni;
            }
          }
        }
      }
    }
    if (bestSnapIdx !== -1) {
      goalIdx = bestSnapIdx;
      rawGoalGx = goalIdx % NAV_GRID_SIZE;
      rawGoalGy = (goalIdx / NAV_GRID_SIZE) | 0;
      goalWasSnapped = true;
    }
  }

  // Early exit if already at goal cell
  if (startIdx === goalIdx) {
    return { waypoints: [{ x: goalPos.x, y: goalPos.y }], breachObstacle: null, unreachable: false };
  }

  navGScore.fill(Infinity);
  navCameFrom.fill(-1);
  navClosed.fill(0);
  navHeapSize = 0;

  navGScore[startIdx] = 0;
  navHeapPush(startIdx, Math.hypot(rawGoalGx - startGx, rawGoalGy - startGy));

  const dirs = [
    [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
    [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]
  ];

  let foundGoal = false;
  let closestIdx = startIdx;
  let closestH = Math.hypot(rawGoalGx - startGx, rawGoalGy - startGy);

  while (navHeapSize > 0) {
    const curr = navHeapPop();
    if (navClosed[curr]) continue;
    navClosed[curr] = 1;

    if (curr === goalIdx) {
      foundGoal = true;
      break;
    }

    const cgx = curr % NAV_GRID_SIZE;
    const cgy = (curr / NAV_GRID_SIZE) | 0;
    const currG = navGScore[curr];

    for (let k = 0; k < 8; k++) {
      const dx = dirs[k][0];
      const dy = dirs[k][1];
      const stepScale = dirs[k][2];
      const ngx = cgx + dx;
      const ngy = cgy + dy;
      if (ngx < 0 || ngx >= NAV_GRID_SIZE || ngy < 0 || ngy >= NAV_GRID_SIZE) continue;

      const nIdx = ngy * NAV_GRID_SIZE + ngx;
      if (navClosed[nIdx]) continue;
      const cellCost = navCostGrid[nIdx];
      if (cellCost === Infinity) continue;

      // Corner-cutting prevention on diagonal moves
      if (dx !== 0 && dy !== 0) {
        if (navCostGrid[cgy * NAV_GRID_SIZE + ngx] === Infinity || navCostGrid[ngy * NAV_GRID_SIZE + cgx] === Infinity) {
          continue;
        }
      }

      const tentativeG = currG + stepScale * cellCost;
      if (tentativeG < navGScore[nIdx]) {
        navGScore[nIdx] = tentativeG;
        navCameFrom[nIdx] = curr;
        const h = Math.hypot(rawGoalGx - ngx, rawGoalGy - ngy);
        if (h < closestH) {
          closestH = h;
          closestIdx = nIdx;
        }
        navHeapPush(nIdx, tentativeG + h * 1.05);
      }
    }
  }

  const targetEndIdx = foundGoal ? goalIdx : closestIdx;
  let unreachable = !foundGoal && closestH > 4;
  if (!foundGoal && !unreachable) {
    const endGx = targetEndIdx % NAV_GRID_SIZE;
    const endGy = (targetEndIdx / NAV_GRID_SIZE) | 0;
    const endWorld = {
      x: originX + (endGx + 0.5) * NAV_CELL_SIZE,
      y: originY + (endGy + 0.5) * NAV_CELL_SIZE
    };
    if (checkBulletObstacleIntersection(endWorld, goalPos, playerLayer, ignoreGoalObs)) {
      unreachable = true;
    }
  }

  // Reconstruct raw grid cell path (start -> targetEndIdx)
  const rawCells = [];
  let trace = targetEndIdx;
  while (trace !== -1 && trace !== startIdx) {
    rawCells.push(trace);
    trace = navCameFrom[trace];
  }
  rawCells.reverse();

  // Check if path goes through any destructible breach obstacle (do NOT truncate path — bot walks normally unless stuck >= 2s!)
  let breachObstacle = null;
  if (Array.isArray(obstacles)) {
    for (let i = 0; i < rawCells.length; i++) {
      const obsIdx = navObsIdxGrid[rawCells[i]];
      if (obsIdx >= 0 && obstacles[obsIdx] && !obstacles[obsIdx].dead && !obstacles[obsIdx].destroyed) {
        breachObstacle = obstacles[obsIdx];
        break;
      }
    }
  }

  const trimmedCells = rawCells;

  // Greedy string-pulling LOS smoothing over open grid cells
  const waypoints = [];
  let anchorGx = startGx;
  let anchorGy = startGy;
  let i = 0;
  while (i < trimmedCells.length) {
    let farthest = i;
    for (let j = trimmedCells.length - 1; j > i; j--) {
      const jx = trimmedCells[j] % NAV_GRID_SIZE;
      const jy = (trimmedCells[j] / NAV_GRID_SIZE) | 0;
      if (navCellHasLOS(anchorGx, anchorGy, jx, jy)) {
        farthest = j;
        break;
      }
    }
    const chosenIdx = trimmedCells[farthest];
    const cx = chosenIdx % NAV_GRID_SIZE;
    const cy = (chosenIdx / NAV_GRID_SIZE) | 0;
    waypoints.push({
      x: originX + (cx + 0.5) * NAV_CELL_SIZE,
      y: originY + (cy + 0.5) * NAV_CELL_SIZE
    });
    anchorGx = cx;
    anchorGy = cy;
    i = farthest + 1;
  }

  // Append exact goal point ONLY if A* reached an unsnapped open goal cell (never cut through a wall!)
  if (foundGoal && !breachObstacle && !goalWasSnapped) {
    if (waypoints.length === 0) {
      waypoints.push({ x: goalPos.x, y: goalPos.y });
    } else {
      waypoints[waypoints.length - 1] = { x: goalPos.x, y: goalPos.y };
    }
  } else if (breachObstacle) {
    const surf = getClosestPointOnObstacle(breachObstacle, localPos);
    if (surf && waypoints.length > 0) {
      waypoints[waypoints.length - 1] = { x: surf.x, y: surf.y };
    }
  }

  return { waypoints, breachObstacle, unreachable };
}

let navLastOpenDoorCloseAt = 0;

export function navTryAutoOpenNearbyDoor(localPos, moveAngle, obstacles, playerLayer, im, now) {
  if (!localPos || !Array.isArray(obstacles)) return false;
  for (const obs of obstacles) {
    if (!obs || obs.dead || obs.destroyed || !obs.isDoor) continue;
    if (obs.door?.locked) continue;
    if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
    const isOpen = obs.door?.offset !== 0;
    const surf = getClosestPointOnObstacle(obs, localPos);
    const dp = surf || wmGetObjectPos(obs);
    if (!dp) continue;
    const dist = surf ? surf.dist : Math.hypot(dp.x - localPos.x, dp.y - localPos.y);

    if (!isOpen) {
      if (dist > 4.2) continue;
      if (typeof moveAngle === 'number') {
        const doorAng = Math.atan2(dp.y - localPos.y, dp.x - localPos.x);
        if (Math.abs(normalizeAngle(doorAng - moveAngle)) > 1.45) continue;
      }
      return aiSendInteract(im, now);
    } else if (now - navLastOpenDoorCloseAt >= 850) {
      // If an OPEN door leaf is blocking our forward path or wedging our body when stuck, close it!
      if (dist > 3.1) continue;
      const touchingWhileStuck = navStuckCount > 0 && dist <= 2.8;
      if (!touchingWhileStuck) {
        if (typeof moveAngle !== 'number') continue;
        const doorAng = Math.atan2(dp.y - localPos.y, dp.x - localPos.x);
        if (Math.abs(normalizeAngle(doorAng - moveAngle)) > 1.55) continue;
      }
      navLastOpenDoorCloseAt = now;
      return aiSendInteract(im, now);
    }
  }
  return false;
}

function navClampGoalInsideGas(goalPos, gas) {
  if (!goalPos || !gas || gas.gasState === 0 || !gas.hasLiveRedGas) return goalPos;
  // Strictly clamp inside the LIVE RED DAMAGING GAS circle (never clamp to the future preview circle!)
  const maxR = Math.max(4, (gas.gasRadius || 2048) - 8.5);
  const dx = goalPos.x - gas.gasCenter.x;
  const dy = goalPos.y - gas.gasCenter.y;
  const d = Math.hypot(dx, dy);
  if (d <= maxR) return goalPos;
  return {
    x: gas.gasCenter.x + (dx / (d || 1)) * maxR,
    y: gas.gasCenter.y + (dy / (d || 1)) * maxR
  };
}

function navDoesObstacleBlockPath(obs, localPos, waypoints, fallbackGoal, maxLookahead = 7.0, clearance = 1.85) {
  if (!obs || !localPos) return false;
  const pts = [localPos];
  if (Array.isArray(waypoints) && waypoints.length > 0) {
    for (let i = 0; i < waypoints.length && i < 4; i++) pts.push(waypoints[i]);
  } else if (fallbackGoal) {
    pts.push(fallbackGoal);
  }
  if (pts.length < 2) return false;

  let remaining = maxLookahead;
  for (let i = 0; i < pts.length - 1 && remaining > 0.05; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 0.05) continue;
    const useLen = Math.min(segLen, remaining);
    const steps = Math.max(1, Math.ceil(useLen / 0.85));
    for (let s = 1; s <= steps; s++) {
      const t = (useLen * (s / steps)) / segLen;
      const sample = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const surf = getClosestPointOnObstacle(obs, sample);
      if (surf && surf.dist <= clearance) {
        return true;
      }
    }
    remaining -= useLen;
  }
  return false;
}

export function navPlanMovement(localPos, targetPos, goalKey, goalLayer, ignoreGoalObs, buildings, obstacles, hazards, sense, playerLayer, wantsMove, now) {
  if (!localPos || !targetPos) {
    state.allAutoPathPoints = [];
    return { angle: 0, breachObstacle: null, unreachable: false, stuckTargetAbort: false, isStairTransition: false, waypoints: [] };
  }

  // Final movement destination must NEVER lie in the red zone (path itself may briefly cross gas)
  const safeTargetPos = navClampGoalInsideGas(targetPos, sense?.gas);

  // Cross-layer stair transition routing (e.g. Basement <-> Ground <-> Upstairs)
  const stairPlan = navResolveStairWaypoint(localPos, safeTargetPos, goalLayer, obstacles, playerLayer);
  const effectiveGoal = stairPlan ? stairPlan.point : safeTargetPos;
  const isStairTransition = !!stairPlan;

  // Phase B of stair traversal: already at stair mouth / on transition layer -> walk DIRECTLY down/up the stairs
  // bypassing 2D A* so it never detours around the bunker's outer concrete walls!
  if (stairPlan && stairPlan.directTraverse) {
    const angle = Math.atan2(effectiveGoal.y - localPos.y, effectiveGoal.x - localPos.x);
    state.allAutoPathPoints = [
      { x: localPos.x, y: localPos.y },
      ...stairPlan.waypoints,
      { x: targetPos.x, y: targetPos.y }
    ];
    return {
      angle,
      breachObstacle: null,
      unreachable: false,
      stuckTargetAbort: false,
      isStairTransition: true,
      waypoints: state.allAutoPathPoints
    };
  }

  // If already locked onto a stuck-triggered breach obstacle, keep smashing it cleanly until it breaks!
  if (navActiveBreachObs) {
    const expired = now >= navActiveBreachUntil || navActiveBreachObs.dead || navActiveBreachObs.destroyed ||
      !isObstacleOnSameLayer(navActiveBreachObs, playerLayer) || !canMeleeBreakObstacle(navActiveBreachObs, sense?.melee);
    if (expired) {
      navActiveBreachObs = null;
      navActiveBreachUntil = 0;
      navCachedPlan = null;
    } else {
      const surf = getClosestPointOnObstacle(navActiveBreachObs, localPos);
      const meleeReach = (sense?.melee?.offsetDist || 2.5) + (sense?.melee?.radius || 1.2) + 2.4;
      if (!surf || surf.dist > meleeReach) {
        navActiveBreachObs = null;
        navActiveBreachUntil = 0;
      }
    }
  }

  // Sliding 2.0s stuck detector (catches both dead-stop wedges AND ping-pong oscillation!)
  let stuckTargetAbort = false;
  let isStuck2s = false;
  if (wantsMove && now < navSlideUntil && !navActiveBreachObs) {
    return {
      angle: navSlideAngle,
      breachObstacle: null,
      unreachable: false,
      stuckTargetAbort: false,
      isStairTransition,
      waypoints: state.allAutoPathPoints || []
    };
  }

  const dGoal = Math.hypot(effectiveGoal.x - localPos.x, effectiveGoal.y - localPos.y);
  const isDeliberateCombatStrafe = !!(goalKey && goalKey.startsWith('enemy_') && state.fullAssistLines?.some((l) => l.clear));

  if (wantsMove && !navHasManualMovement() && !navActiveBreachObs) {
    if (now - navLastStuckSampleAt >= NAV_STUCK_SAMPLE_MS) {
      navLastStuckSampleAt = now;
      navStuckHistory.push({ x: localPos.x, y: localPos.y, dGoal, time: now });
      while (navStuckHistory.length > 24 || (navStuckHistory.length > 1 && now - navStuckHistory[0].time > 2600)) {
        navStuckHistory.shift();
      }
    }
    if (navStuckHistory.length >= 2) {
      const oldest = navStuckHistory[0];
      const elapsed = now - oldest.time;
      if (elapsed >= NAV_STUCK_BREACH_MS) {
        const netDisp = Math.hypot(localPos.x - oldest.x, localPos.y - oldest.y);
        const goalProgress = oldest.dGoal - dGoal;
        if (isDeliberateCombatStrafe) {
          // During active gun strafing, oscillating around the same spot is intentional —
          // ONLY trigger stuck if physically dead-stopped against an obstacle!
          if (netDisp < 0.85) {
            isStuck2s = true;
          }
        } else {
          // Case 1: Dead-stop / wedged (netDisp < 1.8u over 2s)
          // Case 2: Ping-pong / oscillating around a corner (netDisp < 3.8u AND < 1.5u progress toward goal over 2s)
          if (netDisp < 1.8 || (netDisp < 3.8 && goalProgress < 1.5)) {
            isStuck2s = true;
          }
        }
      }
    }
  } else if (!wantsMove || navHasManualMovement()) {
    navStuckHistory = [];
    navStuckCount = 0;
  }

  // Clamp long-range target to inside the 55x55 local grid (~48u) for A* boundary alignment
  let gridGoal = effectiveGoal;
  if (dGoal > 48) {
    const k = 48 / dGoal;
    gridGoal = {
      x: localPos.x + (effectiveGoal.x - localPos.x) * k,
      y: localPos.y + (effectiveGoal.y - localPos.y) * k
    };
  }

  // Sticky plan hysteresis: keep following cached waypoints cleanly without flipping left/right around walls;
  // only replan on interval expiry, empty remaining waypoints, layer change, or major goal shift.
  const effectiveKey = `${goalKey || ''}_${isStairTransition ? 'st' : (ignoreGoalObs?.id ?? '')}`;
  const isDynamicGoal = !!(goalKey && (goalKey.startsWith('melee_') || goalKey.startsWith('enemy_') || goalKey === 'cover' || goalKey === 'dodge'));
  const replanInterval = isDynamicGoal ? NAV_REPLAN_MOVING_MS : NAV_REPLAN_MS;
  const needReplan = !navCachedPlan ||
    !navCachedPlan.waypoints || navCachedPlan.waypoints.length === 0 ||
    now - navCachedPlan.time >= replanInterval ||
    navCachedPlan.key !== effectiveKey ||
    navCachedPlan.layer !== playerLayer ||
    Math.hypot(gridGoal.x - navCachedPlan.goalPos.x, gridGoal.y - navCachedPlan.goalPos.y) > 4.5 ||
    (navCachedPlan.breachObstacle && (navCachedPlan.breachObstacle.dead || navCachedPlan.breachObstacle.destroyed));

  let plan = navCachedPlan;
  if (needReplan) {
    const astar = navComputeGridAStar(localPos, gridGoal, ignoreGoalObs, buildings, obstacles, hazards, sense, playerLayer);
    plan = {
      time: now,
      key: effectiveKey,
      layer: playerLayer,
      goalPos: { x: gridGoal.x, y: gridGoal.y },
      waypoints: astar.waypoints,
      breachObstacle: astar.breachObstacle,
      unreachable: astar.unreachable
    };
    navCachedPlan = plan;
  }

  // Permanently consume reached or already-passed leading waypoints on `plan.waypoints`
  // (CRITICAL: mutating `plan.waypoints` instead of `.slice()` prevents the bot from snapping 180° back to old waypoints!)
  if (!Array.isArray(plan.waypoints)) plan.waypoints = [];
  while (plan.waypoints.length > 1) {
    const wp0 = plan.waypoints[0];
    const d0 = Math.hypot(wp0.x - localPos.x, wp0.y - localPos.y);
    if (d0 < 2.2) {
      plan.waypoints.shift();
      continue;
    }
    // Also drop a close leading waypoint if it lies BEHIND the bot relative to the next waypoint (eliminates 180° kickback near crate padding!)
    const wp1 = plan.waypoints[1];
    const d01 = Math.hypot(wp1.x - wp0.x, wp1.y - wp0.y);
    const d1 = Math.hypot(wp1.x - localPos.x, wp1.y - localPos.y);
    const dotForward = (wp0.x - localPos.x) * (wp1.x - localPos.x) + (wp0.y - localPos.y) * (wp1.y - localPos.y);
    if (d0 < 3.6 && dotForward < 0 && d1 < d01 + 0.8) {
      plan.waypoints.shift();
      continue;
    }
    break;
  }
  const wps = plan.waypoints;
  const nextWp = wps.length > 0 ? wps[0] : effectiveGoal;
  const angle = Math.atan2(nextWp.y - localPos.y, nextWp.x - localPos.x);

  // 0. Drop an existing locked breach if our movement path has turned away from that obstacle
  let activeBreach = navActiveBreachObs;
  if (activeBreach && !navDoesObstacleBlockPath(activeBreach, localPos, wps, effectiveGoal, 6.5, 2.1)) {
    navActiveBreachObs = null;
    navActiveBreachUntil = 0;
    activeBreach = null;
  }

  // 1. Immediate Proactive Breach: ONLY if A*'s planned path physically intersects a yellow breakable obstacle/wall
  //    (never when A* merely grazes the outer padding of a side crate we can walk past!)
  if (!activeBreach && plan.breachObstacle && !plan.breachObstacle.dead && !plan.breachObstacle.destroyed &&
      isObstacleOnSameLayer(plan.breachObstacle, playerLayer) && canMeleeBreakObstacle(plan.breachObstacle, sense?.melee)) {
    const pSurf = getClosestPointOnObstacle(plan.breachObstacle, localPos);
    const immediateReach = (sense?.melee?.offsetDist || 2.5) + (sense?.melee?.radius || 1.2) + 0.85;
    if (pSurf && pSurf.dist <= immediateReach &&
        navDoesObstacleBlockPath(plan.breachObstacle, localPos, wps, effectiveGoal, 6.5, 1.85)) {
      navActiveBreachObs = plan.breachObstacle;
      navActiveBreachUntil = now + 4500;
      navStuckCount = 0;
      activeBreach = plan.breachObstacle;
    }
  }

  // 2. Backup Stuck Breach (2.0s): ONLY breaches a yellow obstacle that physically blocks the bot's forward path
  if (!activeBreach && isStuck2s) {
    navStuckHistory = [];
    const meleeReach = (sense?.melee?.offsetDist || 2.5) + (sense?.melee?.radius || 1.2) + 2.2;
    let candidate = null;

    // Priority 1: A*'s planned breach obstacle if within reach AND actually blocking the path
    if (plan.breachObstacle && !plan.breachObstacle.dead && !plan.breachObstacle.destroyed && canMeleeBreakObstacle(plan.breachObstacle, sense?.melee)) {
      const pSurf = getClosestPointOnObstacle(plan.breachObstacle, localPos);
      if (pSurf && pSurf.dist <= meleeReach &&
          navDoesObstacleBlockPath(plan.breachObstacle, localPos, wps, effectiveGoal, 6.5, 1.95)) {
        candidate = plan.breachObstacle;
      }
    }

    // Priority 2: Yellow breakable obstacle strictly in the narrow forward corridor AND blocking the movement path
    if (!candidate && Array.isArray(obstacles)) {
      let bestScore = Infinity;
      for (const obs of obstacles) {
        if (!obs || obs.dead || obs.destroyed || obs.isBuilding || obs.type === 4) continue;
        if (ignoreGoalObs && obs === ignoreGoalObs) continue;
        if (obs.isDoor && !obs.door?.locked) continue;
        if (!isObstacleOnSameLayer(obs, playerLayer)) continue;
        if (!canMeleeBreakObstacle(obs, sense?.melee)) continue;
        const surf = getClosestPointOnObstacle(obs, localPos);
        if (!surf || surf.dist > meleeReach) continue;
        const obsAng = Math.atan2(surf.y - localPos.y, surf.x - localPos.x);
        const angDiff = Math.abs(normalizeAngle(obsAng - angle));
        if (angDiff > 0.55) continue;
        if (!navDoesObstacleBlockPath(obs, localPos, wps, effectiveGoal, 6.0, 2.0)) continue;
        const sc = surf.dist + angDiff * 1.4;
        if (sc < bestScore) {
          bestScore = sc;
          candidate = obs;
        }
      }
    }

    if (candidate) {
      // Lock onto this yellow obstacle and smash until broken (max 4.5s)
      navActiveBreachObs = candidate;
      navActiveBreachUntil = now + 4500;
      navStuckCount = 0;
      activeBreach = candidate;
    } else {
      // No breakable yellow obstacle around (stuck on solid red wall / unbreakable corner) -> slide or abort!
      navStuckCount++;
      navSlideSign = -navSlideSign;
      if (navStuckCount >= 2) {
        stuckTargetAbort = true;
        navStuckCount = 0;
      } else {
        const recoveryTarget = (sense?.gas?.inGas && sense.gas.safeCenter) ? sense.gas.safeCenter : effectiveGoal;
        const directAng = Math.atan2(recoveryTarget.y - localPos.y, recoveryTarget.x - localPos.x);
        navSlideAngle = normalizeAngle(directAng + navSlideSign * (sense?.gas?.inGas ? Math.PI * 0.35 : Math.PI * 0.55));
        navSlideUntil = now + 480;
        navCachedPlan = null;
        return {
          angle: navSlideAngle,
          breachObstacle: null,
          unreachable: false,
          stuckTargetAbort: false,
          isStairTransition,
          waypoints: state.allAutoPathPoints || []
        };
      }
    }
  }

  if (plan.unreachable && wps.length === 0 && !activeBreach) {
    let escapeAngle = navUnreachableAngle;
    if (now >= navUnreachableUntil) {
      escapeAngle = angle;
      let bestAngleDiff = Infinity;
      for (let k = 0; k < 16; k++) {
        const testAng = (k / 16) * Math.PI * 2;
        const probePt = {
          x: localPos.x + Math.cos(testAng) * 6.0,
          y: localPos.y + Math.sin(testAng) * 6.0
        };
        const hit = checkBulletObstacleIntersection(localPos, probePt, playerLayer, ignoreGoalObs);
        if (hit && hit.dist < 5.5) continue;
        const diff = Math.abs(normalizeAngle(testAng - angle));
        if (diff < bestAngleDiff) {
          bestAngleDiff = diff;
          escapeAngle = testAng;
        }
      }
      navUnreachableAngle = escapeAngle;
      navUnreachableUntil = now + 350;
    }
    state.allAutoPathPoints = [];
    return {
      angle: escapeAngle,
      breachObstacle: null,
      unreachable: true,
      stuckTargetAbort,
      isStairTransition,
      waypoints: []
    };
  }

  const lastPathPt = wps.length > 0 ? wps[wps.length - 1] : localPos;
  const canAppendLongTail = dGoal > 42 && !checkBulletObstacleIntersection(lastPathPt, effectiveGoal, playerLayer, ignoreGoalObs);
  state.allAutoPathPoints = [
    { x: localPos.x, y: localPos.y },
    ...wps,
    ...(canAppendLongTail ? [{ x: effectiveGoal.x, y: effectiveGoal.y }] : []),
    ...(isStairTransition ? [{ x: targetPos.x, y: targetPos.y }] : [])
  ];

  return {
    angle,
    breachObstacle: activeBreach,
    unreachable: !!plan.unreachable,
    stuckTargetAbort,
    isStairTransition,
    waypoints: state.allAutoPathPoints
  };
}

export function navHasManualMovement() {
  return !!(movementKeys.up || movementKeys.down || movementKeys.left || movementKeys.right);
}

export function navApplyBotMovement(im, angle, shouldMove, now = performance.now()) {
  if (!im || !im.movement) return;

  if (navHasManualMovement()) {
    state.lastUserKeyMoveTime = now;
    return;
  }
  if (now - state.lastUserKeyMoveTime < 900) {
    return;
  }

  let hasBaseMove = !!(shouldMove && typeof angle === 'number' && !isNaN(angle));
  let bx = hasBaseMove ? Math.cos(angle) : 0;
  let by = hasBaseMove ? Math.sin(angle) : 0;

  // Additive bot Auto Evade: NEVER overwrites bot direction — blends perpendicular dodge vector onto planned movement
  if (config.allAutomatic && config.allAutoAutoEvade && state.autoEvadeActive && state.autoEvadeVector) {
    const ev = state.autoEvadeVector;
    let cx = bx + ev.x;
    let cy = by + ev.y;
    if (Math.hypot(cx, cy) < 0.35) {
      cx = ev.x;
      cy = ev.y;
    }
    angle = Math.atan2(cy, cx);
    hasBaseMove = true;
  }

  if (!hasBaseMove) {
    im.movement.up = false;
    im.movement.down = false;
    im.movement.left = false;
    im.movement.right = false;
    im.movement.moving = false;
    return;
  }

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const thresh = 0.3827;

  const up = sinA < -thresh;
  const down = sinA > thresh;
  const left = cosA < -thresh;
  const right = cosA > thresh;

  im.movement.up = up;
  im.movement.down = down;
  im.movement.left = left;
  im.movement.right = right;
  im.movement.moving = up || down || left || right;
  im.movementAngle = angle;
}

export function navReleaseBotMovement(im) {
  if (!im || !im.movement) return;
  if (navHasManualMovement()) {
    im.movement.up = !!movementKeys.up;
    im.movement.down = !!movementKeys.down;
    im.movement.left = !!movementKeys.left;
    im.movement.right = !!movementKeys.right;
    im.movement.moving = true;
    return;
  }
  im.movement.up = false;
  im.movement.down = false;
  im.movement.left = false;
  im.movement.right = false;
  im.movement.moving = false;
}
