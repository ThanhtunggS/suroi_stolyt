/**
 * Central State Store (Single Source of Truth)
 */

export const state = {
  activeSocket: null,
  isAiming: false,
  isMouseDown: false,
  mouseX: typeof window !== 'undefined' ? window.innerWidth / 2 : 0,
  mouseY: typeof window !== 'undefined' ? window.innerHeight / 2 : 0,
  rawAimAngle: 0,
  assistedAngle: 0,
  hasTarget: false,
  hasPreviousTarget: false,
  wasAimAssisting: false,        // True only while actively aiming at an enemy inside assist zone
  isReturningToMouse: false,     // True during smooth progressive return to mouse
  lockedTarget: null,
  localPlayer: null,
  localWorldVel: { vx: 0, vy: 0 },
  lastPointerAngle: 0,
  lastPointerAngleTime: 0,
  humanAngularVelocity: 0,       // Current human mouse angular sweep velocity in rad/s
  smoothAimAngle: 0,            // Interpolated aim angle transitioning towards target
  currentAimVelocity: 0,        // Active rotational velocity rotating towards target in rad/s
  isAimLocked: false,           // True once crosshair firmly pins target ("ghim tâm")
  lastAimUpdateTime: 0,         // Timestamp of last aim smoothing update
  activeWeaponName: 'None',
  activeWeaponSpeed: 260,
  hookedContainerRotation: null,
  mapObjectsContainer: null,
  mapRadarGraphics: null,
  pillDirectionElem: null,
  pillArrowElem: null,
  pillDistElem: null,
  bulletTrajectory: {
    hasObstacle: false,
    hitPointWorld: null,
    hitPointScreen: null,
    hitDistWorld: 0,
    obstacle: null,
    rayStartScreen: null,
    rayEndScreen: null,
    targetBlocked: false,
    reflectedRays: [],
    isReflectiveHit: false
  },
  isCeaseFireActive: false,
  ricochetSolution: null,
  isAimingAtRicochet: false,
  enemies: [], // Array of target enemy objects
  autoFireActive: false,
  autoFireTarget: null,
  autoFireHitZone: null,
  autoFireTrackingSector: null,  // Yellow tactical tracking sector { origin, aimAngle, halfFov, range, leftRayEnd, rightRayEnd, hasTargetInTracking }
  autoFireShadows: [],          // Predicted future shadow positions { enemy, shadowScreenX, shadowScreenY, shadowRadiusScreen, shadowWorldX, shadowWorldY, hasLead, isInsideTracking, isMatched }
  fullAssistLines: [],          // Full Assist: bullet line to every scanned enemy { enemy, player, angle, start, target, end, dist, inRange, blocked, clear }
  fullAssistTarget: null,       // Full Assist: enemy currently being rotated to / fired at
  fullAssistLine: null,
  fullAssistFiring: false,
  lastUserMouseMoveTime: 0,     // Timestamp of last real (non-synthetic) mouse movement by the user
  lastUserKeyMoveTime: 0,       // Timestamp of last manual WASD/Arrow key press by the user
  allAutoModeLabel: 'IDLE',
  allAutoGoalPos: null,
  allAutoGoalLabel: '',
  allAutoAimTarget: null,       // { angle, isRicochet, dist, key, enemy, player } | null
  allAutoLastAimKey: null,
  allAutoTargetObs: null,
  allAutoCoverPos: null,
  allAutoPathPoints: [],        // Planned A* path waypoints in world coords
  allAutoTourStops: [],         // Ordered multi-goal short-horizon stops [{ pos, label, priority, cat, isAnchor, index }]
  allAutoBypassObstacles: false,
  lastSense: null,              // Cached snapshot from aiReadSelfSense for visual overlays (avoids redundant reads)
  enemyGunSights: [],           // Simulated enemy firearm sight rays, obstacle hits & ricochets
  autoEvadeActive: false,       // True when enemy bullet path threatens simulated future self position
  autoEvadeVector: null,        // Normalized { x, y } perpendicular evasion direction vector
  autoEvadeFuturePos: null,     // Simulated future self position { x, y } at closest bullet approach
  autoEvadeThreat: null,        // Primary threatening ray metadata for visuals & anti-cancellation
  dualAltFire: false,
  lastActiveWeaponId: null
};
