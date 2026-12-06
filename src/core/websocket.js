/**
 * WebSocket Outgoing Packet Interceptor (InputPacket Angle & Cease-Fire)
 */
import { state } from './state.js';
import { config } from '../config/config.js';
import { TWO_PI, normalizeAngle } from '../math/geometry.js';
import { isMeleeWeapon, isThrowableItem } from '../data/weapons.js';
import { getInputManager } from '../guards.js';

export const OriginalWebSocket = window.WebSocket;

export function modifyOutgoingInputPacket(buffer) {
  const view = new DataView(buffer);
  const packetType = view.getUint8(0);
  if (packetType !== 1) return; // 1 = InputPacket

  const pingSeq = view.getUint8(1);
  if ((pingSeq & 128) !== 0) return; // ping seq only

  let flags = view.getUint8(2);
  const isMobile = (flags & (1 << 4)) !== 0;
  const isTurning = (flags & (1 << 6)) !== 0;

  const im = getInputManager();

  const fragApi = window.__SUROI_FRAG_ASSIST_API__;
  const isHoldingThrowable = isThrowableItem(state.localPlayer?.activeItem) || (im && isThrowableItem(im.item));

  // STRICT GRENADE LAW: ONLY override angle/force if mouse has locked on a target (hovered yellow zone at least once)
  const isFragTargetLocked = !!(fragApi && fragApi.fragState && (
    fragApi.fragState.hasLockedTarget ||
    fragApi.fragState.targetEnemy ||
    (performance.now() < fragApi.fragState.throwLockEndTime && fragApi.fragState.wasMaxSpeedThrow)
  ));

  const isFragActive = isHoldingThrowable && fragApi && fragApi.fragState && (
    fragApi.fragState.isCooking ||
    (fragApi.fragState.throwLockEndTime && performance.now() < fragApi.fragState.throwLockEndTime) ||
    fragApi.fragState.pendingRelease
  );

  // Auto Cease-Fire on Obstacle: Suppress attacking if target is obstructed (bypass if intentionally doing ricochet trickshot)
  const isGun = state.localPlayer && !isMeleeWeapon(state.localPlayer) && !isHoldingThrowable;
  const isTargetBlocked = (state.hasTarget || state.lockedTarget) && state.bulletTrajectory && state.bulletTrajectory.targetBlocked;
  const shouldCeaseFire = config.autoCeaseFire && isGun && !state.isAimingAtRicochet && !state.allAutoBypassObstacles && isTargetBlocked;

  state.isCeaseFireActive = shouldCeaseFire;

  if (shouldCeaseFire) {
    // Clear attacking bit (bit 7 = 128) so weapon does not fire into the obstacle
    flags = flags & ~128;
    view.setUint8(2, flags);
    // Do NOT clear im.attacking if player is actively holding down the mouse button (isMouseDown),
    // ensuring that when exiting behind an obstacle, full-auto / continuous fire resumes without manual re-click!
    if (im && 'attacking' in im && !state.isMouseDown) {
      im.attacking = false;
    }
  } else if (state.isMouseDown && isGun && !isFragActive) {
    // Player is holding down mouse (e.g. continuous spray with SMG / rifle) and target path is clear:
    // Ensure weapon continues firing seamlessly without requiring the player to release and click again
    flags = flags | 128;
    view.setUint8(2, flags);
    if (im && 'attacking' in im) {
      im.attacking = true;
    }
  } else if (state.autoFireActive) {
    if (im && !im.attacking && !state.isMouseDown) {
      // Allow clean release for semi-auto / single-fire weapons so server registers subsequent clicks
      flags = flags & ~128;
    } else {
      // Set attacking bit (bit 7 = 128) when auto-fire is actively discharging weapon
      flags = flags | 128;
    }
    view.setUint8(2, flags);
  }

  const rotationOffset = isMobile ? 5 : 3;
  if (buffer.byteLength < rotationOffset + 2) return;

  const meleeApi = window.__SUROI_MELEE_ASSIST_API__;
  const isMeleePursuing = meleeApi && meleeApi.isPursuing && typeof meleeApi.optimalMeleeAngle === 'number';

  if (isFragActive && fragApi) {
    if (fragApi.fragState.pendingRelease) {
      // Clear attacking bit (bit 7) so grenade releases cleanly on server
      flags = flags & ~128;
      view.setUint8(2, flags);
      fragApi.fragState.pendingRelease = false;
      if (im && 'attacking' in im) {
        im.attacking = false;
      }
    }

    // ONLY OVERWRITE ROTATION AND FORCE IF A TARGET HAS ACTUALLY BEEN LOCKED!
    // If not locked, do NOT touch rotation or distance (100% authentic in-game default throw)!
    if (isFragTargetLocked && isTurning && typeof fragApi.fragState.optimalAimAngle === 'number') {
      const assistedNormalized = normalizeAngle(fragApi.fragState.optimalAimAngle);
      const assistedVal = Math.round((assistedNormalized / TWO_PI + 0.5) * 65535);
      view.setUint16(rotationOffset, assistedVal, false); // big-endian

      const distOffset = rotationOffset + 2;
      if (buffer.byteLength >= distOffset + 2) {
        // 128 distanceToMouse = 32768 (0x8000) max throw force
        view.setUint16(distOffset, 0x8000, false);
      }
    }
  } else if ((((config.gunAimAssist || config.fullAssist || config.allAutomatic) && (state.hasTarget || state.isReturningToMouse)) || isMeleePursuing) && isTurning) {
    // Overwrite aim rotation with assisted target angle or optimal melee angle
    const finalAngle = isMeleePursuing ? meleeApi.optimalMeleeAngle : state.assistedAngle;
    const assistedNormalized = normalizeAngle(finalAngle);
    const assistedVal = Math.round((assistedNormalized / TWO_PI + 0.5) * 65535);
    view.setUint16(rotationOffset, assistedVal, false); // big-endian
  }
}

window.WebSocket = class extends OriginalWebSocket {
  constructor(...args) {
    super(...args);
    state.activeSocket = this;

    this.addEventListener('close', () => {
      if (state.activeSocket === this) state.activeSocket = null;
    });

    const origSend = this.send.bind(this);
    this.send = function (data) {
      if (config.enabled && data instanceof ArrayBuffer && data.byteLength >= 3) {
        try {
          modifyOutgoingInputPacket(data);
        } catch (_) {}
      }
      return origSend(data);
    };
  }
};
