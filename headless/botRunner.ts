#!/usr/bin/env bun
/**
 * Local Headless Multi-Bot Terminal Runner for Suroi
 *
 * Connects directly over WebSocket to a LOCAL Suroi server (localhost / 127.0.0.1 / ::1)
 * using Suroi's native packet protocol and shares 100% of the browser extension's AI core
 * via `createBotAIInstance` (`headless/ai_core_bundle.mjs`).
 */

import {
  GameConstants,
  GasState,
  InputActions,
  Layer,
  ObjectCategory
} from "../../suroi-master/common/src/constants";
import { EmoteCategory, Emotes } from "../../suroi-master/common/src/definitions/emotes";
import { ArmorType } from "../../suroi-master/common/src/definitions/items/armors";
import { Skins } from "../../suroi-master/common/src/definitions/items/skins";
import { Loots } from "../../suroi-master/common/src/definitions/loots";
import { InputPacket, areDifferent, type InputAction, type InputData } from "../../suroi-master/common/src/packets/inputPacket";
import { JoinPacket } from "../../suroi-master/common/src/packets/joinPacket";
import { PacketType, type PacketDataOut } from "../../suroi-master/common/src/packets/packet";
import { PacketStream } from "../../suroi-master/common/src/packets/packetStream";
import { type MapObject } from "../../suroi-master/common/src/packets/mapPacket";
import { calculateDoorHitboxes } from "../../suroi-master/common/src/utils/math";
import { DefinitionType } from "../../suroi-master/common/src/utils/objectDefinitions";
import { pickRandomInArray } from "../../suroi-master/common/src/utils/random";
import { createBotAIInstance } from "./ai_core_bundle.mjs";

type BotCombatMode = "hybrid" | "melee" | "gun";

interface CliOptions {
  bots: number;
  server: string;
  wsHost: string;
  portOffset: number;
  joinDelay: number;
  rejoin: boolean;
  mode: BotCombatMode;
  prefix: string;
  tui: boolean;
}

const ALLOWED_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function assertLocalhostOnly(urlStr: string, explicitHost?: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid --server URL: "${urlStr}"`);
  }
  if (!ALLOWED_LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Refused non-local host "${parsed.hostname}". Headless runner is strictly restricted to localhost / 127.0.0.1 / ::1.`
    );
  }
  if (explicitHost && !ALLOWED_LOCAL_HOSTS.has(explicitHost)) {
    throw new Error(
      `Refused non-local --ws-host "${explicitHost}". Headless runner is strictly restricted to localhost / 127.0.0.1 / ::1.`
    );
  }
  return parsed;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    bots: 10,
    server: "http://127.0.0.1:8000",
    wsHost: "127.0.0.1",
    portOffset: 8001,
    joinDelay: 120,
    rejoin: false,
    mode: "hybrid",
    prefix: "AI_Bot",
    tui: true
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--bots" && argv[i + 1]) {
      opts.bots = Math.max(1, Math.min(80, parseInt(argv[++i], 10) || 10));
    } else if (arg === "--server" && argv[i + 1]) {
      opts.server = argv[++i];
    } else if (arg === "--ws-host" && argv[i + 1]) {
      opts.wsHost = argv[++i];
    } else if (arg === "--port-offset" && argv[i + 1]) {
      opts.portOffset = parseInt(argv[++i], 10) || 8001;
    } else if (arg === "--join-delay" && argv[i + 1]) {
      opts.joinDelay = Math.max(10, parseInt(argv[++i], 10) || 120);
    } else if (arg === "--rejoin") {
      opts.rejoin = true;
    } else if (arg === "--mode" && argv[i + 1]) {
      const m = argv[++i].toLowerCase();
      if (m === "melee" || m === "gun" || m === "hybrid") opts.mode = m;
    } else if (arg === "--prefix" && argv[i + 1]) {
      opts.prefix = argv[++i].slice(0, 12) || "AI_Bot";
    } else if (arg === "--no-tui") {
      opts.tui = false;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: bun headless/botRunner.ts [options]",
          "  --bots <N>         Number of local bots (default: 10)",
          "  --server <url>     Local Suroi HTTP server URL (default: http://127.0.0.1:8000)",
          "  --ws-host <host>   Local WebSocket host (default: 127.0.0.1)",
          "  --port-offset <N>  Game WS port offset (default: 8001)",
          "  --join-delay <ms>  Delay between joins in ms (default: 120)",
          "  --rejoin           Automatically rejoin after death/game over",
          "  --mode <mode>      hybrid | melee | gun (default: hybrid)",
          "  --prefix <name>    Bot name prefix (default: AI_Bot)",
          "  --no-tui           Disable live ANSI table and print log lines instead"
        ].join("\n")
      );
      process.exit(0);
    }
  }

  const parsedServer = assertLocalhostOnly(opts.server, opts.wsHost);
  if (!argv.includes("--ws-host")) {
    opts.wsHost = parsedServer.hostname;
  }
  return opts;
}

function normalizeRadAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

const VALID_SKINS = Skins.definitions
  .filter(({ hideFromLoadout, rolesRequired }) => !hideFromLoadout && !rolesRequired);
const VALID_EMOTES = Emotes.definitions
  .filter(({ category }) => category !== EmoteCategory.Team);

interface BenchmarkStats {
  matchesCompleted: number;
  wins: number;
  gasDeaths: number;
  totalRank: number;
  totalKills: number;
  totalDamage: number;
  totalSurvivalSec: number;
}

const benchmarkStats: BenchmarkStats = {
  matchesCompleted: 0,
  wins: 0,
  gasDeaths: 0,
  totalRank: 0,
  totalKills: 0,
  totalDamage: 0,
  totalSurvivalSec: 0
};

class HeadlessBot {
  readonly slotIndex: number;
  readonly name: string;
  readonly gameID: number;
  private readonly opts: CliOptions;
  private readonly onMatchEnd: (bot: HeadlessBot) => void;

  private readonly playersMap = new Map<number, any>();
  private readonly obstaclesMap = new Map<number, any>();
  private readonly lootsMap = new Map<number, any>();
  private readonly buildingsMap = new Map<number, any>();
  private readonly projectilesMap = new Map<number, any>();

  private readonly playerRegistry = new Set<any>();
  private readonly obstacleRegistry = new Set<any>();
  private readonly lootRegistry = new Set<any>();
  private readonly buildingRegistry = new Set<any>();
  private readonly projectileRegistry = new Set<any>();

  private readonly inputManager: any;
  private readonly mockWindow: any;
  private readonly botAI: ReturnType<typeof createBotAIInstance>;
  private readonly outStream = new PacketStream(new ArrayBuffer(1024));

  private ws: WebSocket | null = null;
  private localPlayerId: number | null = null;
  private lastInputPacket?: InputData;
  private lastSentAt = 0;
  private lastTickAt = performance.now();
  private lastPosSnapshot: { x: number; y: number; time: number } | null = null;
  private localPerks = new Set<string>();
  private lastDamageSourceGas = false;

  connected = false;
  disconnected = false;
  alive = false;
  rank: number | null = null;
  kills = 0;
  totalTicks = 0;
  stuckTicks = 0;
  statusText = "CONNECTING";

  constructor(slotIndex: number, gameID: number, opts: CliOptions, onMatchEnd: (bot: HeadlessBot) => void) {
    this.slotIndex = slotIndex;
    this.gameID = gameID;
    this.opts = opts;
    this.onMatchEnd = onMatchEnd;
    this.name = `${opts.prefix}_${String(slotIndex).padStart(2, "0")}`;

    this.inputManager = {
      movement: { up: false, down: false, left: false, right: false, moving: false },
      attacking: false,
      rotation: 0,
      distanceToMouse: 140,
      actions: [] as any[],
      addAction: (act: any) => {
        if (act !== undefined) {
          this.inputManager.actions.push(typeof act === "number" ? { type: act } : act);
        }
      }
    };

    const self = this;
    const defaultGas = {
      state: GasState.Inactive,
      currentDuration: 0,
      oldPosition: { x: 962, y: 962 },
      newPosition: { x: 962, y: 962 },
      position: { x: 962, y: 962 },
      oldRadius: 2048,
      newRadius: 2048,
      radius: 2048,
      progress: 0,
      timeLeft: 999
    };

    const uiManager = {
      health: 100,
      maxHealth: 100,
      adrenaline: 0,
      maxAdrenaline: 100,
      kills: 0,
      inventory: {
        activeWeaponIndex: 2,
        weapons: [undefined, undefined, undefined, undefined] as any[],
        items: {} as Record<string, number>,
        lockedSlots: 0,
        scope: { idString: "1x_scope" } as any
      }
    };

    this.mockWindow = {
      InputManager: this.inputManager,
      UIManager: uiManager,
      __SUROI_UI_MANAGER__: uiManager,
      __SUROI_GAS_STATE__: defaultGas,
      __SUROI_GAS_MANAGER__: defaultGas,
      __SUROI_MAP_MANAGER__: {
        width: 1924,
        height: 1924,
        terrain: null,
        _objects: [] as any[]
      },
      __SUROI_OBJECT_POOL__: {
        getCategory(cat: ObjectCategory) {
          switch (cat) {
            case ObjectCategory.Player: return self.playerRegistry;
            case ObjectCategory.Obstacle: return self.obstacleRegistry;
            case ObjectCategory.Loot: return self.lootRegistry;
            case ObjectCategory.Building: return self.buildingRegistry;
            case ObjectCategory.Projectile: return self.projectileRegistry;
            default: return [];
          }
        }
      },
      __SUROI_GAMECONSOLE__: {
        handleQuery(query: string) {
          const parts = String(query || "").trim().split(/\s+/);
          if (parts[0] === "use_consumable" && parts[1]) {
            const itemDef = Loots.fromStringSafe(parts[1]);
            if (itemDef) {
              self.inputManager.actions.push({
                type: InputActions.UseItem,
                item: itemDef
              });
            }
          }
        }
      }
    };

    this.botAI = createBotAIInstance({
      window: this.mockWindow,
      inputManager: this.inputManager,
      playerRegistry: this.playerRegistry,
      obstacleRegistry: this.obstacleRegistry,
      lootRegistry: this.lootRegistry,
      buildingRegistry: this.buildingRegistry,
      projectileRegistry: this.projectileRegistry
    });

    this.botAI.setCombatMode("allAutomatic");
    this.botAI.config.allAutoAutoRejoin = false;
    this.botAI.config.allAutoGunOnly = opts.mode === "gun";

    const wsProtocol = opts.server.startsWith("https") ? "wss" : "ws";
    const port = gameID + opts.portOffset;
    const wsUrl = `${wsProtocol}://${opts.wsHost}:${port}/play`;

    this.ws = new WebSocket(wsUrl);
    this.ws.binaryType = "arraybuffer";
    this.ws.addEventListener("open", () => this.handleOpen());
    this.ws.addEventListener("message", (ev) => this.handleMessage(ev.data));
    this.ws.addEventListener("error", (err) => {
      if (!opts.tui) console.error(`[${this.name}] WS error:`, err);
    });
    this.ws.addEventListener("close", () => {
      const wasAlive = this.alive;
      this.connected = false;
      this.alive = false;
      this.disconnected = true;
      if (this.statusText === "CONNECTING" || wasAlive) {
        this.statusText = "DISCONNECTED";
      }
      this.botAI.disengageAllAutomatic();
    });
  }

  private handleOpen(): void {
    this.connected = true;
    this.alive = true;
    this.statusText = "JOINED";
    const skin = pickRandomInArray(VALID_SKINS);
    const botEmotes = Array.from({ length: 6 }, () => pickRandomInArray(VALID_EMOTES));
    this.mockWindow.__SUROI_JOINED_EMOTES_REF__ = [...botEmotes, undefined, undefined];
    const pkt = JoinPacket.create({
      name: this.name,
      isMobile: false,
      skin,
      emotes: botEmotes
    });
    this.sendPacket(pkt);
  }

  private sendPacket(packet: any): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.outStream.stream.index = 0;
    this.outStream.serialize(packet);
    this.ws.send(this.outStream.getBuffer());
  }

  private handleMessage(rawData: any): void {
    if (!(rawData instanceof ArrayBuffer)) return;
    const stream = new PacketStream(rawData);
    while (true) {
      let pkt: PacketDataOut | undefined;
      try {
        pkt = stream.deserialize();
      } catch {
        break;
      }
      if (!pkt) break;
      this.onPacket(pkt);
    }
  }

  private createLootCanInteract(lootObj: any): (player: any) => boolean {
    const uim = this.mockWindow.UIManager;
    const perks = this.localPerks;
    return (player: any): boolean => {
      if (!player || player.dead || player.downed) return false;
      const def = lootObj.definition;
      if (!def) return false;
      const { weapons, lockedSlots, items } = uim.inventory;
      switch (def.defType) {
        case DefinitionType.Gun: {
          for (let i = 0; i < weapons.length; i++) {
            const w = weapons[i];
            if (
              w?.definition?.defType === DefinitionType.Gun &&
              (def.idString === w.definition.dualVariant || (def === w.definition && w.definition.dualVariant)) &&
              !(lockedSlots & (1 << i))
            ) {
              return true;
            }
          }
          const activeIdx = uim.inventory.activeWeaponIndex;
          return (!weapons[0] && !(lockedSlots & 1)) ||
            (!weapons[1] && !(lockedSlots & 2)) ||
            (GameConstants.player.inventorySlotTypings[activeIdx] === DefinitionType.Gun &&
              def !== weapons[activeIdx]?.definition &&
              !(lockedSlots & (1 << activeIdx)));
        }
        case DefinitionType.Melee:
          return def !== weapons[2]?.definition && !(lockedSlots & 4);
        case DefinitionType.HealingItem:
        case DefinitionType.Ammo:
        case DefinitionType.Throwable: {
          const cap = player.equipment?.backpack?.maxCapacity?.[def.idString] ?? 999;
          return !(lockedSlots & 8) && ((items[def.idString] || 0) + 1 <= cap);
        }
        case DefinitionType.Armor:
          if (def.armorType === ArmorType.Helmet) return def.level > (player.helmetLevel || 0);
          if (def.armorType === ArmorType.Vest) return def.level > (player.vestLevel || 0);
          return false;
        case DefinitionType.Backpack:
          return def.level > (player.backpackLevel || 0);
        case DefinitionType.Scope:
          return (items[def.idString] || 0) === 0;
        case DefinitionType.Skin:
          return true;
        case DefinitionType.Perk:
          return !perks.has(def.idString);
        default:
          return true;
      }
    };
  }

  private upsertObject(id: number, type: ObjectCategory, partialData: any, fullData?: any): void {
    if (type === ObjectCategory.Player) {
      let obj = this.playersMap.get(id);
      if (!obj) {
        obj = {
          id,
          type,
          isPlayer: true,
          position: { x: 0, y: 0 },
          rotation: 0,
          layer: Layer.Ground,
          dead: false,
          downed: false,
          teamID: 0,
          helmetLevel: 0,
          vestLevel: 0,
          backpackLevel: 0,
          equipment: { helmet: null, vest: null, backpack: null },
          hasPerk: (perkId: string) => (id === this.localPlayerId ? this.localPerks.has(perkId) : false)
        };
        this.playersMap.set(id, obj);
        this.playerRegistry.add(obj);
      }
      if (partialData.position) obj.position = { x: partialData.position.x, y: partialData.position.y };
      if (typeof partialData.rotation === "number") obj.rotation = partialData.rotation;
      if ("animation" in partialData) obj.animation = partialData.animation;
      if ("action" in partialData) obj.action = partialData.action ?? null;
      if (fullData) {
        obj.layer = fullData.layer ?? 0;
        obj.dead = !!fullData.dead;
        obj.downed = !!fullData.downed;
        obj.teamID = fullData.teamID ?? 0;
        obj.activeItem = fullData.activeItem;
        obj.infected = !!fullData.infected;
        obj.helmet = fullData.helmet || null;
        obj.vest = fullData.vest || null;
        obj.backpack = fullData.backpack || null;
        obj.helmetLevel = fullData.helmet?.level ?? 0;
        obj.vestLevel = fullData.vest?.level ?? 0;
        obj.backpackLevel = fullData.backpack?.level ?? 0;
        obj.equipment = {
          helmet: fullData.helmet || null,
          vest: fullData.vest || null,
          backpack: fullData.backpack || null
        };
      }
      return;
    }

    if (type === ObjectCategory.Obstacle) {
      let obj = this.obstaclesMap.get(id);
      if (!obj) {
        obj = {
          id,
          type,
          isObstacle: true,
          scale: 1,
          dead: false,
          destroyed: false,
          layer: Layer.Ground,
          orientation: 0,
          rotation: 0
        };
        this.obstaclesMap.set(id, obj);
        this.obstacleRegistry.add(obj);
      }
      if (typeof partialData.scale === "number") obj.scale = partialData.scale;
      if (typeof partialData.dead === "boolean") obj.dead = partialData.dead;
      if (fullData) {
        const def = fullData.definition;
        obj.definition = def;
        obj.idString = def?.idString;
        obj.position = { x: fullData.position.x, y: fullData.position.y };
        obj.layer = fullData.layer ?? 0;
        obj.orientation = fullData.rotation?.orientation ?? 0;
        obj.rotation = fullData.rotation?.rotation ?? 0;
        obj.activated = !!fullData.activated;
        obj.isDoor = !!def?.isDoor;
        obj.door = fullData.door ? { ...fullData.door } : undefined;
      }
      if (obj.definition && obj.position) {
        if (obj.isDoor && obj.door && obj.door.offset !== 0) {
          try {
            const doorHbs = calculateDoorHitboxes(obj.definition, obj.position, obj.orientation);
            obj.hitbox = obj.door.offset === 3 && "openAltHitbox" in doorHbs && doorHbs.openAltHitbox
              ? doorHbs.openAltHitbox
              : doorHbs.openHitbox;
          } catch {
            obj.hitbox = obj.definition.hitbox?.transform?.(obj.position, obj.scale, obj.orientation);
          }
        } else {
          obj.hitbox = obj.definition.hitbox?.transform?.(obj.position, obj.scale, obj.orientation);
        }
      }
      return;
    }

    if (type === ObjectCategory.Building) {
      let obj = this.buildingsMap.get(id);
      if (!obj) {
        obj = {
          id,
          type,
          isBuilding: true,
          dead: false,
          destroyed: false,
          layer: Layer.Ground,
          orientation: 0
        };
        this.buildingsMap.set(id, obj);
        this.buildingRegistry.add(obj);
      }
      if (typeof partialData.dead === "boolean") obj.dead = partialData.dead;
      if (typeof partialData.layer === "number") obj.layer = partialData.layer;
      if (fullData) {
        const def = fullData.definition;
        obj.definition = def;
        obj.position = { x: fullData.position.x, y: fullData.position.y };
        obj.orientation = fullData.orientation ?? 0;
        if (def?.hitbox?.transform) {
          obj.hitbox = def.hitbox.transform(obj.position, 1, obj.orientation);
        }
        if (def?.ceilingHitbox?.transform) {
          obj.ceilingHitbox = def.ceilingHitbox.transform(obj.position, 1, obj.orientation);
        }
      }
      return;
    }

    if (type === ObjectCategory.Loot) {
      let obj = this.lootsMap.get(id);
      if (!obj) {
        obj = {
          id,
          type,
          isLoot: true,
          dead: false,
          destroyed: false,
          position: { x: 0, y: 0 },
          layer: Layer.Ground,
          count: 1
        };
        obj.canInteract = this.createLootCanInteract(obj);
        this.lootsMap.set(id, obj);
        this.lootRegistry.add(obj);
      }
      if (partialData.position) obj.position = { x: partialData.position.x, y: partialData.position.y };
      if (typeof partialData.layer === "number") obj.layer = partialData.layer;
      if (fullData) {
        obj.definition = fullData.definition;
        obj.idString = fullData.definition?.idString;
        obj.count = fullData.count ?? 1;
      }
      return;
    }

    if (type === ObjectCategory.Projectile) {
      let obj = this.projectilesMap.get(id);
      if (!obj) {
        obj = {
          id,
          type,
          isProjectile: true,
          destroyed: false,
          position: { x: 0, y: 0 },
          layer: Layer.Ground,
          activated: false,
          isC4: false
        };
        this.projectilesMap.set(id, obj);
        this.projectileRegistry.add(obj);
      }
      if (partialData.position) obj.position = { x: partialData.position.x, y: partialData.position.y };
      if (typeof partialData.layer === "number") obj.layer = partialData.layer;
      if (fullData) {
        obj.definition = fullData.definition;
        obj.activated = !!fullData.activated;
        obj.isC4 = fullData.definition?.idString === "c4";
      }
    }
  }

  private removeObject(id: number): void {
    const p = this.playersMap.get(id);
    if (p) { this.playersMap.delete(id); this.playerRegistry.delete(p); }
    const o = this.obstaclesMap.get(id);
    if (o) { o.destroyed = true; this.obstaclesMap.delete(id); this.obstacleRegistry.delete(o); }
    const l = this.lootsMap.get(id);
    if (l) { l.destroyed = true; this.lootsMap.delete(id); this.lootRegistry.delete(l); }
    const b = this.buildingsMap.get(id);
    if (b) { b.destroyed = true; this.buildingsMap.delete(id); this.buildingRegistry.delete(b); }
    const pr = this.projectilesMap.get(id);
    if (pr) { pr.destroyed = true; this.projectilesMap.delete(id); this.projectileRegistry.delete(pr); }
  }

  private onPacket(packet: PacketDataOut): void {
    switch (packet.type) {
      case PacketType.Map: {
        const mm = this.mockWindow.__SUROI_MAP_MANAGER__;
        mm.width = packet.width;
        mm.height = packet.height;
        mm._objects = [];
        for (const mObj of (packet.objects as MapObject[]) ?? []) {
          if (mObj.type === ObjectCategory.Building) {
            const bObj: any = {
              id: mObj.id,
              type: ObjectCategory.Building,
              isBuilding: true,
              dead: false,
              destroyed: false,
              definition: mObj.definition,
              position: { x: mObj.position.x, y: mObj.position.y },
              layer: mObj.layer ?? 0,
              orientation: mObj.orientation ?? 0
            };
            if (mObj.definition?.hitbox?.transform) {
              bObj.hitbox = mObj.definition.hitbox.transform(bObj.position, 1, bObj.orientation);
            }
            mm._objects.push(bObj);
          }
        }
        break;
      }

      case PacketType.Update: {
        const pd = packet.playerData;
        const uim = this.mockWindow.UIManager;

        if (pd) {
          if (pd.id?.id !== undefined) {
            this.localPlayerId = pd.id.id;
          }
          if (pd.minMax) {
            uim.maxHealth = pd.minMax.maxHealth || 100;
            uim.maxAdrenaline = pd.minMax.maxAdrenaline || 100;
          }
          if (typeof pd.health === "number") {
            uim.health = pd.health * (uim.maxHealth || 100);
          }
          if (typeof pd.adrenaline === "number") {
            uim.adrenaline = pd.adrenaline * (uim.maxAdrenaline || 100);
          }
          if (typeof pd.lockedSlots === "number") {
            uim.inventory.lockedSlots = pd.lockedSlots;
          }
          if (pd.inventory) {
            uim.inventory.activeWeaponIndex = pd.inventory.activeWeaponIndex;
            uim.inventory.weapons = pd.inventory.weapons.map((w: any) =>
              w ? { definition: w.definition, count: w.count } : undefined
            );
          }
          if (pd.items) {
            uim.inventory.items = { ...pd.items.items };
            uim.inventory.scope = pd.items.scope;
          }
          if (pd.perks) {
            this.localPerks = new Set(pd.perks.map((p: any) => p.idString));
          }
        }

        if (packet.gas || typeof packet.gasProgress === "number") {
          const gs = this.mockWindow.__SUROI_GAS_STATE__;
          if (packet.gas) {
            gs.state = packet.gas.state;
            gs.currentDuration = packet.gas.currentDuration;
            gs.oldPosition = { ...packet.gas.oldPosition };
            gs.newPosition = { ...packet.gas.newPosition };
            gs.oldRadius = packet.gas.oldRadius;
            gs.newRadius = packet.gas.newRadius;
            if (gs.state !== GasState.Advancing) {
              gs.position = { ...gs.oldPosition };
              gs.radius = gs.oldRadius;
            }
          }
          if (typeof packet.gasProgress === "number") {
            const p = Math.max(0, Math.min(1, packet.gasProgress));
            gs.progress = p;
            gs.timeLeft = Math.max(0, gs.currentDuration * (1 - p));
            if (gs.state === GasState.Advancing) {
              gs.position = {
                x: gs.oldPosition.x + (gs.newPosition.x - gs.oldPosition.x) * p,
                y: gs.oldPosition.y + (gs.newPosition.y - gs.oldPosition.y) * p
              };
              gs.radius = gs.oldRadius + (gs.newRadius - gs.oldRadius) * p;
            }
          }
        }

        for (const obj of packet.fullDirtyObjects ?? []) {
          this.upsertObject(obj.id, obj.type, obj.data, obj.data.full);
        }
        for (const obj of packet.partialDirtyObjects ?? []) {
          this.upsertObject(obj.id, obj.type, obj.data, undefined);
        }
        for (const delId of packet.deletedObjects ?? []) {
          this.removeObject(delId);
        }
        for (const killEv of packet.kills ?? []) {
          if (killEv.victimId === this.localPlayerId && killEv.damageSource === 4) {
            this.lastDamageSourceGas = true;
          }
          if (killEv.killed && (killEv.creditedId === this.localPlayerId || killEv.attackerId === this.localPlayerId) && killEv.victimId !== this.localPlayerId) {
            this.kills = typeof killEv.kills === "number" ? killEv.kills : (this.kills + 1);
            this.mockWindow.UIManager.kills = this.kills;
          }
        }
        break;
      }

      case PacketType.GameOver: {
        this.alive = false;
        this.rank = packet.rank;
        const me = packet.teammates?.[0];
        this.kills = me?.kills ?? this.kills;
        this.statusText = packet.rank === 1 ? "WON #1" : `DEAD #${packet.rank}`;

        benchmarkStats.matchesCompleted++;
        if (packet.rank === 1) benchmarkStats.wins++;
        if (this.lastDamageSourceGas) benchmarkStats.gasDeaths++;
        benchmarkStats.totalRank += packet.rank;
        benchmarkStats.totalKills += this.kills;
        benchmarkStats.totalDamage += me?.damageDone ?? 0;
        benchmarkStats.totalSurvivalSec += me?.timeAlive ?? 0;

        if (!this.opts.tui) {
          console.log(
            `[${this.name}] Rank #${packet.rank} | Kills: ${this.kills} | Dmg: ${me?.damageDone ?? 0} | Time: ${me?.timeAlive ?? 0}s${this.lastDamageSourceGas ? " (GAS)" : ""}`
          );
        }

        this.disconnect();
        this.onMatchEnd(this);
        break;
      }
    }
  }

  private toSuroiAction(raw: any): InputAction | null {
    if (!raw) return null;
    if (typeof raw === "object" && "item" in raw && raw.item) {
      return raw as InputAction;
    }
    if (typeof raw === "object" && raw.type === InputActions.Emote && raw.emote) {
      return { type: InputActions.Emote, emote: raw.emote };
    }
    const type: InputActions = typeof raw === "number" ? raw : raw.type;
    if ("slot" in raw && typeof raw.slot === "number") {
      return { type: type as InputActions.EquipItem, slot: raw.slot };
    }
    switch (type) {
      case InputActions.Interact:
      case InputActions.Reload:
      case InputActions.Cancel:
      case InputActions.Loot:
      case InputActions.ExplodeC4:
      case InputActions.SwapGunSlots:
      case InputActions.EquipLastItem:
      case InputActions.EquipOtherWeapon:
        return { type };
      default:
        return null;
    }
  }

  tick(now: number): void {
    if (!this.connected || !this.alive || this.localPlayerId === null) return;
    const localPlayer = this.playersMap.get(this.localPlayerId);
    if (!localPlayer || localPlayer.dead || localPlayer.downed) return;

    const dt = Math.min(0.1, Math.max(0.005, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;

    // 1. Sync AI state & enemies from replicated objects
    const st = this.botAI.state;
    st.localPlayer = localPlayer;
    st.localWorldVel = this.botAI.updateEntityVelocity("__local__", localPlayer.position, now);

    const pLayer = typeof localPlayer.layer === "number" ? localPlayer.layer : 0;
    const enemies: any[] = [];
    for (const [eid, p] of this.playersMap) {
      if (eid === this.localPlayerId || !p || p.dead || p.destroyed || p.downed) continue;
      if (localPlayer.teamID && p.teamID && p.teamID === localPlayer.teamID) continue;
      const eLayer = typeof p.layer === "number" ? p.layer : 0;
      const dist = Math.hypot(p.position.x - localPlayer.position.x, p.position.y - localPlayer.position.y);
      const vel = this.botAI.updateEntityVelocity(eid, p.position, now);
      enemies.push({
        id: eid,
        player: p,
        enemyWorldPos: { x: p.position.x, y: p.position.y },
        enemyWorldVel: vel,
        layer: eLayer,
        isSameFloor: Math.abs(eLayer - pLayer) <= 1,
        distFromCenter: dist * 20,
        screenX: p.position.x * 20,
        screenY: p.position.y * 20,
        damageDealt: 0
      });
    }
    st.enemies = enemies;

    // Track stuck telemetry while moving
    this.totalTicks++;
    if (this.inputManager.movement.moving) {
      if (!this.lastPosSnapshot) {
        this.lastPosSnapshot = { x: localPlayer.position.x, y: localPlayer.position.y, time: now };
      } else if (now - this.lastPosSnapshot.time >= 1000) {
        const moved = Math.hypot(
          localPlayer.position.x - this.lastPosSnapshot.x,
          localPlayer.position.y - this.lastPosSnapshot.y
        );
        if (moved < 1.2) this.stuckTicks++;
        this.lastPosSnapshot = { x: localPlayer.position.x, y: localPlayer.position.y, time: now };
      }
    } else {
      this.lastPosSnapshot = null;
    }

    // 2. Execute shared AI core (Enemy Sight / Evade -> Ricochet -> Decision Tree -> Aim -> Actions)
    this.botAI.updateEnemyGunSightsAndAutoEvade?.();
    this.botAI.updateRicochetPrediction();
    this.botAI.updateAllAutomaticTargeting();

    const aimTarget = st.allAutoAimTarget;
    if (aimTarget && typeof aimTarget.angle === "number" && !Number.isNaN(aimTarget.angle)) {
      const currentRot = this.inputManager.rotation || 0;
      const maxStep = 30.0 * dt;
      const diff = normalizeRadAngle(aimTarget.angle - currentRot);
      const step = Math.abs(diff) <= maxStep ? diff : Math.sign(diff) * maxStep;
      const nextAngle = normalizeRadAngle(currentRot + step);
      this.inputManager.rotation = nextAngle;
      this.inputManager.distanceToMouse = Math.max(20, Math.min(256, aimTarget.dist || 140));
      st.assistedAngle = nextAngle;
      st.hasTarget = true;
    } else {
      st.hasTarget = false;
    }

    this.botAI.updateAllAutomaticActions();

    // 3. Serialize & send InputPacket when changed or every 100ms
    const drained: InputAction[] = [];
    while (this.inputManager.actions.length > 0 && drained.length < 7) {
      const act = this.toSuroiAction(this.inputManager.actions.shift());
      if (act) drained.push(act);
    }

    const mv = this.inputManager.movement;
    const pkt = InputPacket.create({
      movement: {
        up: !!mv.up,
        down: !!mv.down,
        left: !!mv.left,
        right: !!mv.right
      },
      attacking: !!this.inputManager.attacking,
      isMobile: false,
      turning: true,
      rotation: this.inputManager.rotation || 0,
      distanceToMouse: this.inputManager.distanceToMouse || 140,
      pingSeq: 0,
      actions: drained
    });

    if (drained.length > 0 || !this.lastInputPacket || areDifferent(pkt, this.lastInputPacket) || now - this.lastSentAt >= 100) {
      this.sendPacket(pkt);
      this.lastInputPacket = pkt;
      this.lastSentAt = now;
    }
  }

  getDashboardRow() {
    const uim = this.mockWindow.UIManager;
    const lp = this.localPlayerId !== null ? this.playersMap.get(this.localPlayerId) : null;
    const w0 = uim.inventory.weapons[0]?.definition?.name || "-";
    const w1 = uim.inventory.weapons[1]?.definition?.name || "-";
    const stuckPct = this.totalTicks > 0 ? ((this.stuckTicks / this.totalTicks) * 100).toFixed(1) : "0.0";
    const armor = `H${lp?.helmetLevel ?? 0}/V${lp?.vestLevel ?? 0}/B${lp?.backpackLevel ?? 0}`;
    return {
      name: this.name,
      status: this.alive ? (this.botAI.state.allAutoModeLabel || "ACTIVE") : this.statusText,
      hp: Math.round(uim.health),
      adr: Math.round(uim.adrenaline),
      weapons: `${w0} | ${w1}`,
      armor,
      kills: this.kills,
      goal: this.botAI.state.allAutoGoalLabel || "-",
      stuckPct
    };
  }

  disconnect(): void {
    this.connected = false;
    this.alive = false;
    this.disconnected = true;
    try {
      this.ws?.close();
    } catch {}
    this.ws = null;
  }
}

async function fetchLocalGameID(serverUrl: string): Promise<number> {
  const res = await fetch(`${serverUrl.replace(/\/$/, "")}/api/getGame`);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${serverUrl}/api/getGame`);
  const data = (await res.json()) as { success: boolean; gameID?: number };
  if (!data.success || typeof data.gameID !== "number") {
    throw new Error(`Local Suroi server returned unsuccessful /api/getGame response`);
  }
  return data.gameID;
}

function renderDashboard(bots: HeadlessBot[], opts: CliOptions): void {
  const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
  const aliveCount = bots.filter((b) => b.alive).length;
  const n = benchmarkStats.matchesCompleted;
  const avgRank = n > 0 ? (benchmarkStats.totalRank / n).toFixed(1) : "-";
  const avgKills = n > 0 ? (benchmarkStats.totalKills / n).toFixed(2) : "-";
  const winRate = n > 0 ? `${((benchmarkStats.wins / n) * 100).toFixed(1)}%` : "-";
  const avgStuck = bots.length > 0
    ? (bots.reduce((acc, b) => acc + (b.totalTicks > 0 ? (b.stuckTicks / b.totalTicks) * 100 : 0), 0) / bots.length).toFixed(1)
    : "0.0";

  const lines: string[] = [];
  lines.push("\x1b[2J\x1b[H");
  lines.push(`=== SUROI LOCAL HEADLESS BOT RUNNER (${opts.mode.toUpperCase()}) ===`);
  lines.push(
    `Server: ${opts.server} | Bots Alive: ${aliveCount}/${bots.length} | Matches: ${n} | Winrate: ${winRate} | AvgRank: #${avgRank} | AvgKills: ${avgKills} | GasDeaths: ${benchmarkStats.gasDeaths} | Stuck: ${avgStuck}% | RSS: ${rssMb} MB`
  );
  lines.push("-".repeat(118));
  lines.push(
    `${"BOT".padEnd(11)} ${"STATE".padEnd(12)} ${"HP/ADR".padEnd(9)} ${"ARMOR".padEnd(9)} ${"WEAPONS".padEnd(34)} ${"GOAL".padEnd(28)} ${"STUCK%".padStart(6)}`
  );
  lines.push("-".repeat(118));

  for (const b of bots) {
    const r = b.getDashboardRow();
    lines.push(
      `${r.name.padEnd(11)} ${r.status.slice(0, 11).padEnd(12)} ${`${r.hp}/${r.adr}`.padEnd(9)} ${r.armor.padEnd(9)} ${r.weapons.slice(0, 33).padEnd(34)} ${r.goal.slice(0, 27).padEnd(28)} ${r.stuckPct.padStart(6)}`
    );
  }
  process.stdout.write(lines.join("\n") + "\n");
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  console.log(`Starting ${opts.bots} headless bot(s) -> ${opts.server} (mode=${opts.mode}, rejoin=${opts.rejoin})`);

  const bots: HeadlessBot[] = [];
  let shuttingDown = false;

  const spawnSlot = async (slotIdx: number): Promise<void> => {
    if (shuttingDown) return;
    const gameID = await fetchLocalGameID(opts.server);
    const bot = new HeadlessBot(slotIdx, gameID, opts, (finishedBot) => {
      if (shuttingDown || !opts.rejoin) return;
      setTimeout(() => {
        spawnSlot(finishedBot.slotIndex).catch((err) => {
          if (!opts.tui) console.error(`[Slot ${finishedBot.slotIndex}] Rejoin failed:`, err);
        });
      }, 600);
    });
    const existingIdx = bots.findIndex((b) => b.slotIndex === slotIdx);
    if (existingIdx >= 0) bots[existingIdx] = bot;
    else bots.push(bot);
  };

  for (let i = 1; i <= opts.bots; i++) {
    await spawnSlot(i);
    await new Promise((r) => setTimeout(r, opts.joinDelay));
  }

  const tickTimer = setInterval(() => {
    const now = performance.now();
    for (const bot of bots) {
      bot.tick(now);
    }
    if (!opts.rejoin && bots.length > 0 && bots.every((b) => b.disconnected)) {
      cleanupAndExit(0);
    }
  }, 33);

  const tuiTimer = opts.tui
    ? setInterval(() => renderDashboard(bots, opts), 500)
    : null;

  const cleanupAndExit = (code: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(tickTimer);
    if (tuiTimer) clearInterval(tuiTimer);
    for (const b of bots) b.disconnect();
    if (opts.tui) renderDashboard(bots, opts);
    console.log(
      `\nSummary: ${benchmarkStats.matchesCompleted} matches | Wins: ${benchmarkStats.wins} | Total Kills: ${benchmarkStats.totalKills} | Gas Deaths: ${benchmarkStats.gasDeaths}`
    );
    process.exit(code);
  };

  process.on("SIGINT", () => cleanupAndExit(0));
  process.on("SIGTERM", () => cleanupAndExit(0));
}

main().catch((err) => {
  console.error("Fatal runner error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
