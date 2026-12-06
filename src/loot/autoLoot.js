/**
 * Auto Loot (PUBG-style auto pickup driven by Suroi's live #interact-message prompt)
 *
 * Watches Suroi's own loot prompt (#interact-message / #interact-text) in real time:
 *   - Picks up: Ammo, Healing/Supplies, Grenades/Throwables, and strictly HIGHER-LEVEL Armor (Helmet, Vest) & Backpacks.
 *   - NEVER picks up: Guns, Melee weapons, Skins, Perks, or non-loot interactions (Doors, Crates, Revive, etc.).
 *   - Automatically detects the user's actual interact bind — including Right Click (Mouse2) from
 *     the #interact-key icon (<img src="...mouse2...">), InputManager.binds, or localStorage['suroi_config'].
 */
import { state } from '../core/state.js';
import { config } from '../config/config.js';
import { getInputManager } from '../guards.js';

const TRIGGER_COOLDOWN_MS = 140;
const SAME_PROMPT_MAX_TRIES = 4;
const SAME_PROMPT_PAUSE_MS = 1800;

// Non-loot prompts (doors, vaults, revives, switches, etc.) — NEVER trigger on these
const NON_LOOT_RE = /\b(open|close|revive|unlock|activate|deactivate|switch|press|enter|exit|use|heal|reload|cancel|drop|swap|door|gate|vault|bunker|lever|button|generator|toilet|airdrop|crate|locker)\b/i;

// Allowed categories matched against #interact-text
const AMMO_TEXT_RE = /(\b\d+(\.\d+)?\s*(mm|g|ga|cal|acp|lap|sub|ae)\b|\b(9mm|12g|556mm|762mm|50cal|308sub|45acp|338lap|127mm|50ae|bb|flare|firework\s*rocket|power\s*cell|curadell)\b)/i;
const HEAL_TEXT_RE = /\b(gauze|medikit|medkit|cola|tablets|bandage|pills|soda|adrenaline|vaccine|syringe)\b/i;
const THROW_TEXT_RE = /\b(frag|smoke|mirv|confetti|snowball|grenade|c4|molotov|flashbang|mine)\b/i;
const HELMET_TEXT_RE = /\b(helmet|ntk-11|ntk|halycon)\b/i;
const VEST_TEXT_RE = /\b(vest|armor|erv-3|erv|werewolf\s*fur)\b/i;
const PACK_TEXT_RE = /\b(pack|backpack|amp-4|amp|mule|power)\b/i;
const SCOPE_TEXT_RE = /\b(2x|4x|8x|15x|16x)\s*scope\b/i;

let lastTriggerTime = 0;
let releaseTimer = null;
let lastPromptKey = '';
let samePromptTries = 0;
let samePromptPausedUntil = 0;
let observerInitialized = false;

function parseGearLevel(text) {
  const t = String(text || '').toLowerCase();
  const numMatch = /\b(?:lv\.?|lvl\.?|level|tier)\s*(\d)\b/.exec(t);
  if (numMatch) return parseInt(numMatch[1], 10);
  if (t.includes('developer') || t.includes('juggernaut') || t.includes('lv4')) return 4;
  if (t.includes('tactical') || t.includes('heavy') || t.includes('large')) return 3;
  if (t.includes('regular') || t.includes('medium')) return 2;
  if (t.includes('basic') || t.includes('small') || t.includes('light')) return 1;
  return 1;
}

/**
 * Reads the player's currently equipped Helmet / Vest / Backpack level from Suroi's player object,
 * UIManager, or HUD DOM slots.
 */
function getEquippedGearLevel(slotType) {
  const player = state.localPlayer;
  // 1. Direct player equipment fields
  const eq = player?.equipment?.[slotType] || player?.[slotType];
  if (eq) {
    if (typeof eq.level === 'number') return eq.level;
    if (typeof eq.definition?.level === 'number') return eq.definition.level;
    const name = eq.definition?.name || eq.definition?.idString || eq.idString || '';
    if (name) return parseGearLevel(name);
  }

  // 2. UIManager inventory
  const uim = window.UIManager;
  const invItem = uim?.inventory?.[slotType] || uim?.inventory?.equipment?.[slotType];
  if (invItem) {
    if (typeof invItem.level === 'number') return invItem.level;
    if (typeof invItem.definition?.level === 'number') return invItem.definition.level;
  }

  // 3. HUD DOM slot (e.g. #helmet-slot, #vest-slot, #backpack-slot)
  const slotIds = slotType === 'helmet'
    ? ['helmet-slot', 'item-slot-helmet']
    : (slotType === 'vest' ? ['vest-slot', 'item-slot-vest'] : ['backpack-slot', 'item-slot-backpack']);
  for (const id of slotIds) {
    const el = document.getElementById(id);
    if (!el) continue;
    const disp = el.style.display || window.getComputedStyle(el).display;
    if (disp === 'none') return 0;
    const txt = (el.textContent || '').trim();
    const m = /(\d)/.exec(txt);
    if (m) return parseInt(m[1], 10);
    const img = el.querySelector('img');
    if (img?.src) {
      const lvl = parseGearLevel(img.src);
      if (lvl > 0) return lvl;
    }
  }

  return 0;
}

/**
 * Classifies the visible #interact-text prompt.
 * Only explicitly whitelisted non-weapon loot returns true; guns, melee, skins, perks, doors return false.
 */
function shouldAutoLootPrompt(promptText) {
  if (!promptText) return false;
  if (NON_LOOT_RE.test(promptText)) return false;

  // Reject guns that might share a word (e.g. "Vaccinator", "Firework Launcher", "Flare Gun")
  if (/\b(launcher|gun|rifle|pistol|shotgun|sniper|smg|lmg|dmr|bow|vaccinator|sword|knife|axe|hatchet|crowbar|katana|maul|machete|sickle|bat|pan|fists|gloves)\b/i.test(promptText)) {
    return false;
  }

  const botAssist = !!config.allAutomatic;

  // 1. Ammo (e.g. "7.62mm (30)", "9mm (45)", "12g (10)")
  if ((botAssist || config.autoLootAmmo) && AMMO_TEXT_RE.test(promptText)) {
    return true;
  }

  // 2. Healing / Supplies (e.g. "Gauze (5)", "Medikit", "Cola", "Tablets", "Vaccine Syringe")
  if ((botAssist || config.autoLootHealing) && (HEAL_TEXT_RE.test(promptText) || /\bvaccine\b/i.test(promptText))) {
    return true;
  }

  // 3. Grenades / Throwables (e.g. "Frag Grenade", "Smoke Grenade", "C4")
  if ((botAssist || config.autoLootThrowables) && THROW_TEXT_RE.test(promptText)) {
    return true;
  }

  // 4. Scopes (for bot pass-by pickup — only if not already owned)
  if (botAssist && SCOPE_TEXT_RE.test(promptText)) {
    const m = SCOPE_TEXT_RE.exec(promptText);
    const scopeId = m ? `${m[1].toLowerCase()}_scope` : '';
    const slotEl = scopeId ? document.getElementById(`${scopeId}-slot`) : null;
    const alreadyOwned = !!(slotEl && (slotEl.classList.contains('has-item') || slotEl.classList.contains('active')));
    if (!alreadyOwned) return true;
  }

  // 5. Armor (Helmet / Vest) & Backpacks — Suroi's #interact-message ONLY appears when strictly higher level than equipped!
  if (botAssist || config.autoLootArmor) {
    if (HELMET_TEXT_RE.test(promptText) || VEST_TEXT_RE.test(promptText) || PACK_TEXT_RE.test(promptText)) {
      return true;
    }
  }

  return false;
}

/**
 * Detects the user's exact interact/loot input from:
 *   1. The live #interact-key element (supports BOTH keyboard letters and <img src="...mouse2...">!)
 *   2. InputManager.binds
 *   3. localStorage['suroi_config']
 */
function detectBoundInput(im) {
  // 1. Live #interact-key icon or text (always reflects the exact active keybind shown on screen!)
  const keyElem = document.getElementById('interact-key');
  if (keyElem) {
    const img = keyElem.querySelector('img');
    const imgHint = `${img?.src || ''} ${img?.alt || ''} ${keyElem.innerHTML || ''}`.toLowerCase();
    if (/mouse\s*2|rmb|right[_-]?click|button[_-]?2/.test(imgHint)) return 'Mouse2';
    if (/mouse\s*1|mmb|middle[_-]?click|button[_-]?1/.test(imgHint)) return 'Mouse1';
    if (/mouse\s*3|button[_-]?3/.test(imgHint)) return 'Mouse3';
    if (/mouse\s*4|button[_-]?4/.test(imgHint)) return 'Mouse4';
    const txt = (keyElem.textContent || '').trim();
    if (txt) {
      if (/^rmb$/i.test(txt)) return 'Mouse2';
      if (/^mmb$/i.test(txt)) return 'Mouse1';
      return txt;
    }
  }

  // 2. InputManager.binds
  if (im && im.binds) {
    try {
      for (const actionName of ['loot', 'interact']) {
        let inputs = null;
        if (typeof im.binds.getInputsBoundToAction === 'function') {
          inputs = im.binds.getInputsBoundToAction(actionName);
        } else if (typeof im.binds.get === 'function') {
          inputs = im.binds.get(actionName);
        } else if (Array.isArray(im.binds[actionName])) {
          inputs = im.binds[actionName];
        }
        if (Array.isArray(inputs) && inputs.length > 0 && inputs[0]) {
          return String(inputs[0]);
        }
      }
    } catch (_) {}
  }

  // 3. localStorage['suroi_config']
  try {
    const raw = localStorage.getItem('suroi_config');
    if (raw) {
      const parsed = JSON.parse(raw);
      const binds = parsed?.binds || parsed?.keybinds;
      if (binds) {
        const list = binds.loot || binds.interact;
        if (Array.isArray(list) && list.length > 0 && list[0]) return String(list[0]);
        if (typeof list === 'string' && list) return list;
      }
    }
  } catch (_) {}

  return config.autoLootKeyCode || 'KeyF';
}

function dispatchBoundInput(bindStr) {
  const b = String(bindStr || 'KeyF').trim();
  const canvas = document.querySelector('#game canvas') || document.getElementById('game') || document.body;

  // Mouse button bind (e.g. Mouse2 = Right Click)
  const mouseMatch = /^mouse\s*(\d+)$/i.exec(b);
  if (mouseMatch) {
    const button = parseInt(mouseMatch[1], 10);
    if (button === 0 || isNaN(button)) return false;

    const buttonsMask = button === 2 ? 2 : (button === 1 ? 4 : (1 << button));
    const x = state.mouseX || window.innerWidth / 2;
    const y = state.mouseY || window.innerHeight / 2;
    const downInit = { button, buttons: buttonsMask, clientX: x, clientY: y, bubbles: true, cancelable: true, view: window };
    const upInit = { button, buttons: 0, clientX: x, clientY: y, bubbles: true, cancelable: true, view: window };

    // Dispatch on canvas with bubbles: true so listeners on canvas, #game, document, and window ALL receive it
    const pDown = new PointerEvent('pointerdown', downInit);
    pDown.__suroiAssistSynthetic = true;
    const mDown = new MouseEvent('mousedown', downInit);
    mDown.__suroiAssistSynthetic = true;
    canvas.dispatchEvent(pDown);
    canvas.dispatchEvent(mDown);

    if (releaseTimer) clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
      const pUp = new PointerEvent('pointerup', upInit);
      pUp.__suroiAssistSynthetic = true;
      const mUp = new MouseEvent('mouseup', upInit);
      mUp.__suroiAssistSynthetic = true;
      canvas.dispatchEvent(pUp);
      canvas.dispatchEvent(mUp);
    }, 35);
    return true;
  }

  // Keyboard bind (e.g. 'F', 'KeyF', 'E', 'Space')
  let code = b;
  let key = b;
  if (b.length === 1 && /[a-z]/i.test(b)) {
    code = `Key${b.toUpperCase()}`;
    key = b.toLowerCase();
  } else if (b.startsWith('Key') && b.length === 4) {
    key = b.slice(3).toLowerCase();
  } else if (b.toLowerCase() === 'space' || b === ' ') {
    code = 'Space';
    key = ' ';
  }
  const keyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : 70;
  const init = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };

  const downEvt = new KeyboardEvent('keydown', init);
  downEvt.__suroiAssistSynthetic = true;
  window.dispatchEvent(downEvt);

  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    const upEvt = new KeyboardEvent('keyup', init);
    upEvt.__suroiAssistSynthetic = true;
    window.dispatchEvent(upEvt);
  }, 35);
  return true;
}

function alIsInventoryRejectionVisible() {
  const el = document.getElementById('inventory-message');
  if (!el || el.offsetParent === null || el.style.display === 'none' || el.hidden) return false;
  const txt = (el.textContent || '').trim();
  return !!(txt && /already|equipped|space|better|cannot|full|locked/i.test(txt));
}

function executePickup(tryClickPrompt = false) {
  const game = window.Game || window.__SUROI_GAME__;
  const im = getInputManager();
  let triggered = false;

  // 0. Direct InputManager action (InputActions.Loot = 15) — picks up closest loot without touching doors or resetting attack
  if (im) {
    try {
      const queueArr = Array.isArray(im.actions) ? im.actions : (Array.isArray(im._actions) ? im._actions : null);
      const before = queueArr ? queueArr.length : 0;
      if (typeof im.addAction === 'function') {
        im.addAction(15);
        if (!queueArr || queueArr.length > before) triggered = true;
      }
      if (!triggered && queueArr && queueArr.length <= 7) {
        queueArr.push({ type: 15 });
        triggered = true;
      }
    } catch (_) {}
  }

  // Fallback click on #interact-message when prompt stayed visible across retries (e.g. minified addAction or gear stands)
  if (!triggered || tryClickPrompt) {
    const msg = document.getElementById('interact-message');
    if (msg && msg.offsetParent !== null && msg.style.display !== 'none' && !msg.hidden) {
      try { msg.click(); triggered = true; } catch (_) {}
    }
  }
  if (triggered) return true;

  // 1. Authoritative Suroi GameConsole command (completely independent of keybinds!)
  const gc = game?.console || im?.game?.console || window.__SUROI_GAMECONSOLE__ || window.GameConsole;
  if (gc && typeof gc.handleQuery === 'function') {
    try {
      const cmds = gc.commands;
      const hasLootCmd = !!(cmds && (typeof cmds.has === 'function' ? cmds.has('loot') : ('loot' in cmds)));
      gc.handleQuery(hasLootCmd ? 'loot' : 'interact', 'always');
      return true;
    } catch (_) {}
  }

  // 2. Only fall back to DOM input dispatch when InputManager was not captured
  const bindInput = detectBoundInput(im);
  if (dispatchBoundInput(bindInput)) {
    return true;
  }

  return false;
}

function getVisibleInteractPrompt() {
  const msg = document.getElementById('interact-message');
  if (!msg || msg.offsetParent === null || msg.style.display === 'none' || msg.hidden) {
    return null;
  }
  const textElem = document.getElementById('interact-text') || msg;
  const text = (textElem.textContent || '').trim();
  return text || null;
}

function ensurePromptObserver() {
  if (observerInitialized || typeof MutationObserver === 'undefined') return;
  const msg = document.getElementById('interact-message');
  if (!msg) return;
  observerInitialized = true;
  const obs = new MutationObserver(() => {
    if (config.enabled && (config.autoLoot || config.allAutomatic)) {
      updateAutoLoot();
    }
  });
  obs.observe(msg, { attributes: true, childList: true, subtree: true, characterData: true });
}

export function updateAutoLoot() {
  if (!config.enabled || (!config.autoLoot && !config.allAutomatic)) return;

  ensurePromptObserver();

  const player = state.localPlayer;
  if (!player || player.dead || player.destroyed || player.downed) return;
  // Don't interrupt healing (2) or reviving (3)
  if (player.action && (player.action.type === 2 || player.action.type === 3)) return;

  const promptText = getVisibleInteractPrompt();
  if (!promptText) {
    // Prompt disappeared (item picked up or walked away): reset retry counter
    lastPromptKey = '';
    samePromptTries = 0;
    return;
  }

  if (!shouldAutoLootPrompt(promptText)) return;

  const now = performance.now();
  if (now - lastTriggerTime < TRIGGER_COOLDOWN_MS) return;

  if (alIsInventoryRejectionVisible()) {
    lastPromptKey = promptText;
    samePromptTries = 0;
    samePromptPausedUntil = now + SAME_PROMPT_PAUSE_MS;
    return;
  }

  // Guard against spamming when inventory is full (prompt stays on same item)
  if (promptText === lastPromptKey) {
    if (now < samePromptPausedUntil) return;
    samePromptTries++;
    if (samePromptTries > SAME_PROMPT_MAX_TRIES) {
      samePromptTries = 0;
      samePromptPausedUntil = now + SAME_PROMPT_PAUSE_MS;
      return;
    }
  } else {
    lastPromptKey = promptText;
    samePromptTries = 1;
    samePromptPausedUntil = 0;
  }

  lastTriggerTime = now;
  executePickup(samePromptTries >= 2);
}
