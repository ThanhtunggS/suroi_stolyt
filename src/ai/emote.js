/**
 * Standalone Social, Reply & Kill Celebration Emote Module
 *
 * Completely independent from Combat, Navigation, and Action layers (zero side effects on other modules):
 *   1. Kill Celebration Emotes: fires 3 random equipped emotes per kill gained.
 *   2. Emote Reply: detects incoming emotes from teammates or enemies (via UpdatePacket.emotes + sprite fallback)
 *      and replies promptly with 1-2 random equipped emotes.
 *   3. Frequent Teammate & Enemy Interaction: drops 1-2 random emotes frequently when greeting,
 *      traveling with teammates, spotting, fighting, or knocking enemies.
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { playerRegistry, getLocalPlayerID } from '../core/hooks.js';
import { getPlayerWorldPosition, getEntityKey } from '../core/kinematics.js';
import { getInputManager } from '../guards.js';
import { aiGetKillCount, aiSendRandomEquippedEmote } from './sense.js';

const EMOTE_KILL_BURST_COUNT = 3;
const EMOTE_BURST_GAP_MIN_MS = 550;
const EMOTE_BURST_GAP_MAX_MS = 780;
const EMOTE_SOCIAL_MIN_BURST_GAP_MS = 1800;
const EMOTE_REPLY_MIN_GAP_MS = 1400;
const EMOTE_REPLY_PER_SENDER_COOLDOWN_MS = 2500;
const EMOTE_REPLY_RADIUS = 68;
const EMOTE_TEAMMATE_RADIUS = 48;
const EMOTE_ENEMY_RADIUS = 62;
const EMOTE_KNOCK_RADIUS = 50;
const EMOTE_ENTITY_GREET_COOLDOWN_MS = 7000;

let emoteTrackPlayerId = null;
let emoteLastKillCount = -1;
let emotePendingCount = 0;
let emoteNextEmitAt = 0;
let emoteLastSocialBurstAt = 0;
let emoteLastReplyAt = 0;
let emoteNextTeammateAt = 0;
let emoteNextEnemyAt = 0;
let emoteLastProcessedPacketTime = 0;

const emoteSeenTeammates = new Map();  // key -> lastGreetAt
const emoteSeenEnemies = new Map();    // key -> lastTauntAt
const emoteSeenKnocks = new Set();     // key of already-celebrated downed enemy
const emoteLastReplyBySender = new Map(); // senderKey -> lastReplyAt
const emotePrevSpriteVisible = new Map(); // senderKey -> boolean (fallback sprite detector)

function emoteRandRange(minMs, maxMs) {
  return minMs + Math.random() * (maxMs - minMs);
}

function emoteRandBurst12() {
  return Math.random() < 0.42 ? 1 : 2;
}

function emoteQueueBurst(count, now, initialDelayMs = 120) {
  if (count <= 0) return;
  emotePendingCount = Math.min(9, emotePendingCount + count);
  if (!emoteNextEmitAt || now >= emoteNextEmitAt) {
    emoteNextEmitAt = now + initialDelayMs;
  }
}

export function emoteResetState() {
  emoteTrackPlayerId = null;
  emoteLastKillCount = -1;
  emotePendingCount = 0;
  emoteNextEmitAt = 0;
  emoteLastSocialBurstAt = 0;
  emoteLastReplyAt = 0;
  emoteNextTeammateAt = 0;
  emoteNextEnemyAt = 0;
  emoteLastProcessedPacketTime = 0;
  emoteSeenTeammates.clear();
  emoteSeenEnemies.clear();
  emoteSeenKnocks.clear();
  emoteLastReplyBySender.clear();
  emotePrevSpriteVisible.clear();
}

function emoteGetUIManager() {
  const game = (typeof window !== 'undefined') ? (window.Game || window.__SUROI_GAME__) : null;
  return (typeof window !== 'undefined' && window.__SUROI_UI_MANAGER__) || game?.uiManager || null;
}

function emotePruneTrackingMaps(now) {
  for (const [k, t] of emoteSeenTeammates.entries()) {
    if (now - t > 25000) emoteSeenTeammates.delete(k);
  }
  for (const [k, t] of emoteSeenEnemies.entries()) {
    if (now - t > 25000) emoteSeenEnemies.delete(k);
  }
  for (const [k, t] of emoteLastReplyBySender.entries()) {
    if (now - t > 20000) emoteLastReplyBySender.delete(k);
  }
  if (emoteSeenKnocks.size > 40) {
    emoteSeenKnocks.clear();
  }
  if (emotePrevSpriteVisible.size > 80) {
    emotePrevSpriteVisible.clear();
  }
}

function emoteFindPlayerById(senderId) {
  if (senderId === undefined || senderId === null) return null;
  if (typeof playerRegistry !== 'undefined' && playerRegistry) {
    for (const p of playerRegistry) {
      if (p && !p.dead && !p.destroyed && p.id === senderId) return p;
    }
  }
  if (Array.isArray(state.enemies)) {
    for (const e of state.enemies) {
      if (e?.player && !e.player.dead && !e.player.destroyed && e.player.id === senderId) return e.player;
    }
  }
  return null;
}

function emoteCheckIncomingReplies(localPlayer, localPos, localID, now) {
  if (!localPos) return false;
  if (now - emoteLastReplyAt < EMOTE_REPLY_MIN_GAP_MS) return false;

  let shouldReply = false;
  let replySenderKey = null;

  // Path A: Exact incoming emote packets captured from Game.processUpdate(updateData.emotes)
  const buf = (typeof window !== 'undefined') ? window.__SUROI_INCOMING_EMOTES__ : null;
  if (Array.isArray(buf) && buf.length > 0) {
    let newestTime = emoteLastProcessedPacketTime;
    for (let i = 0; i < buf.length; i++) {
      const ev = buf[i];
      if (!ev || ev.time <= emoteLastProcessedPacketTime) continue;
      if (ev.time > newestTime) newestTime = ev.time;
      if (now - ev.time > 2200) continue;

      const sid = ev.playerID;
      if (sid === localPlayer.id || (localID >= 0 && sid === localID)) continue;

      const sender = emoteFindPlayerById(sid);
      if (sender) {
        const sp = getPlayerWorldPosition(sender);
        if (sp && Math.hypot(sp.x - localPos.x, sp.y - localPos.y) > EMOTE_REPLY_RADIUS) continue;
      }

      const skey = `p_${sid}`;
      const lastRep = emoteLastReplyBySender.get(skey) || 0;
      if (now - lastRep >= EMOTE_REPLY_PER_SENDER_COOLDOWN_MS) {
        shouldReply = true;
        replySenderKey = skey;
      }
    }
    emoteLastProcessedPacketTime = newestTime;
  }

  // Path B: Fallback sprite visibility detector (player.emoteImage.visible rising edge)
  if (!shouldReply && typeof playerRegistry !== 'undefined' && playerRegistry) {
    for (const p of playerRegistry) {
      if (!p || p === localPlayer || p.dead || p.destroyed) continue;
      if (localID >= 0 && p.id === localID) continue;
      const skey = `s_${getEntityKey(p)}`;
      const vis = !!(p.emoteImage?.visible || p.emoteContainer?.visible);
      const prevVis = !!emotePrevSpriteVisible.get(skey);
      emotePrevSpriteVisible.set(skey, vis);

      if (vis && !prevVis) {
        const sp = getPlayerWorldPosition(p);
        if (sp && Math.hypot(sp.x - localPos.x, sp.y - localPos.y) <= EMOTE_REPLY_RADIUS) {
          const lastRep = emoteLastReplyBySender.get(skey) || 0;
          if (now - lastRep >= EMOTE_REPLY_PER_SENDER_COOLDOWN_MS) {
            shouldReply = true;
            replySenderKey = skey;
            break;
          }
        }
      }
    }
  }

  if (shouldReply && replySenderKey) {
    emoteLastReplyBySender.set(replySenderKey, now);
    emoteLastReplyAt = now;
    emoteLastSocialBurstAt = now;
    // Natural human-like 240-520ms reaction delay, then reply with 1-2 random emotes
    emoteQueueBurst(emoteRandBurst12(), now, emoteRandRange(240, 520));
    return true;
  }
  return false;
}

export function updateEmoteModule() {
  if (!config.enabled || !config.allAutomatic) return;

  const player = state.localPlayer;
  if (!player || player.dead || player.destroyed || player.downed) return;

  const im = getInputManager();
  if (!im) return;

  const now = performance.now();
  const pid = player.id ?? null;
  const localID = typeof getLocalPlayerID === 'function' ? getLocalPlayerID() : -1;
  const uim = emoteGetUIManager();
  const curKills = aiGetKillCount(uim);

  // Reset tracking cleanly on new match / respawn
  if (pid !== emoteTrackPlayerId || (emoteLastKillCount >= 0 && curKills < emoteLastKillCount)) {
    emoteResetState();
    emoteTrackPlayerId = pid;
    emoteLastKillCount = curKills;
    emoteLastProcessedPacketTime = now;
    emoteNextTeammateAt = now + emoteRandRange(1500, 2800);
    emoteNextEnemyAt = now + emoteRandRange(1500, 2800);
    return;
  }

  // 1. Kill Celebration Emotes (always prioritized, bypasses social cooldown)
  if (emoteLastKillCount >= 0 && curKills > emoteLastKillCount) {
    const gained = curKills - emoteLastKillCount;
    emoteLastKillCount = curKills;
    emoteQueueBurst(gained * EMOTE_KILL_BURST_COUNT, now, 120);
  } else if (emoteLastKillCount < 0) {
    emoteLastKillCount = curKills;
  }

  const localPos = getPlayerWorldPosition(player);

  // 2. Reply promptly whenever a teammate or enemy emotes nearby
  const replied = emoteCheckIncomingReplies(player, localPos, localID, now);

  // 3. Frequent Social Interaction Emotes with Teammates & Enemies (1-2 emote bursts)
  const canStartSocialBurst =
    !replied &&
    localPos &&
    emotePendingCount === 0 &&
    (now - emoteLastSocialBurstAt >= EMOTE_SOCIAL_MIN_BURST_GAP_MS);

  if (canStartSocialBurst) {
    let triggeredSocial = false;

    // 3A. Teammates nearby (from playerRegistry, identified by teammateName)
    let hasNearbyTeammate = false;
    let newTeammateGreet = false;
    if (typeof playerRegistry !== 'undefined' && playerRegistry) {
      for (const p of playerRegistry) {
        if (!p || p === player || p.dead || p.destroyed || !p.teammateName) continue;
        const tp = getPlayerWorldPosition(p);
        if (!tp) continue;
        const d = Math.hypot(tp.x - localPos.x, tp.y - localPos.y);
        if (d <= EMOTE_TEAMMATE_RADIUS) {
          hasNearbyTeammate = true;
          const key = getEntityKey(p);
          const lastAt = emoteSeenTeammates.get(key) || 0;
          if (now - lastAt >= EMOTE_ENTITY_GREET_COOLDOWN_MS) {
            emoteSeenTeammates.set(key, now);
            newTeammateGreet = true;
          }
        }
      }
    }

    if (hasNearbyTeammate && (newTeammateGreet || now >= emoteNextTeammateAt)) {
      emoteQueueBurst(emoteRandBurst12(), now, 140);
      emoteLastSocialBurstAt = now;
      emoteNextTeammateAt = now + emoteRandRange(2600, 4800);
      triggeredSocial = true;
    }

    // 3B. Enemies nearby (newly spotted, knocked/downed, or frequent combat banter)
    if (!triggeredSocial && Array.isArray(state.enemies) && state.enemies.length > 0) {
      let hasNearbyEnemy = false;
      let newEnemySpotted = false;
      let newEnemyKnocked = false;

      for (const e of state.enemies) {
        if (!e || !e.player || e.player.dead || e.player.destroyed) continue;
        const ep = e.enemyWorldPos || getPlayerWorldPosition(e.player);
        if (!ep) continue;
        const d = Math.hypot(ep.x - localPos.x, ep.y - localPos.y);
        const key = getEntityKey(e.player);

        if (e.isDowned && d <= EMOTE_KNOCK_RADIUS && !emoteSeenKnocks.has(key)) {
          emoteSeenKnocks.add(key);
          newEnemyKnocked = true;
        }
        if (d <= EMOTE_ENEMY_RADIUS) {
          hasNearbyEnemy = true;
          const lastAt = emoteSeenEnemies.get(key) || 0;
          if (now - lastAt >= EMOTE_ENTITY_GREET_COOLDOWN_MS) {
            emoteSeenEnemies.set(key, now);
            newEnemySpotted = true;
          }
        }
      }

      if (newEnemyKnocked || (hasNearbyEnemy && (newEnemySpotted || now >= emoteNextEnemyAt))) {
        emoteQueueBurst(emoteRandBurst12(), now, 130);
        emoteLastSocialBurstAt = now;
        emoteNextEnemyAt = now + emoteRandRange(2400, 4400);
      }
    }

    emotePruneTrackingMaps(now);
  }

  // 4. Drain Emote Queue smoothly
  if (emotePendingCount > 0 && now >= emoteNextEmitAt) {
    aiSendRandomEquippedEmote(im);
    emotePendingCount--;
    emoteNextEmitAt = now + (emotePendingCount > 0 ? emoteRandRange(EMOTE_BURST_GAP_MIN_MS, EMOTE_BURST_GAP_MAX_MS) : 0);
  }
}
