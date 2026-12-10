// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The deterministic simulation of a dig mission: no DOM, no Math.random,
// no rendering, and only operations that give identical results in every
// browser (basic arithmetic and Math.sqrt; no Math.sin/cos/hypot). The same
// seed and the same commands always produce the same mission.

import { Rng } from "../engine/rng.ts";
import { blast, buy, place, rally, rallying, SHOP_ITEMS } from "./actions.ts";
import type { Command, LoggedCommand } from "./commands.ts";
import { damageEnemy, Defense, Source, updateDefense } from "./defense.ts";
import { creatureShares } from "./biomes.ts";
import { alive, allHome, delversStrike, deposit, Dwarves, DwarfState, guardsStrike, hurtDwarf, living, recallDwarves, updateDwarves } from "./dwarves.ts";
import { Enemies, ENEMY_KINDS } from "./enemies.ts";
import { caveIns, wading } from "./hazards.ts";
import { Events, SimEvent } from "./events.ts";
import { decide, FIRST_INCIDENT, maybeIncident } from "./incidents.ts";
import { type Lair, updateLairs, wakeLairs } from "./lairs.ts";
import { baseMods, type Mods } from "./mods.ts";
import { type Oath, oathKept } from "./oaths.ts";
import { Resource } from "./resources.ts";
import { choose, makeOffer, UPGRADES } from "./upgrades.ts";
import { FLOW_DX, FLOW_DY, FlowField, UNREACHABLE } from "./flow.ts";
import { SpatialGrid } from "./grid.ts";
import { PathFinder } from "./paths.ts";
import { RESOURCE_COUNT } from "./resources.ts";
import { Tile, TileMap } from "./tilemap.ts";

export const STEPS_PER_SECOND = 60;
const DT = 1 / STEPS_PER_SECOND;

/** Flow distance (10 per tile) from the shaft within which enemies attack the camp. */
export const ATTACK_DISTANCE = 25;
export const CAMP_HP = 100;
/** Tiles round the shaft (each way) where no wall may be built. */
export const CAMP_CLEAR = 2;
/** Flow distance from the shaft within which tar slows enemies. */
const TAR_DISTANCE = 40;
/** Threat at which the first wave comes, and how the following thresholds grow. */
const FIRST_WAVE_THREAT = 60;
const WAVE_THREAT_STEP = 60;
const WAVE_THREAT_GROWTH = 30;
/**
 * "The deep stirs": threat per second from time below alone, mining or
 * not, growing by the same amount every minute. Sooner or later every
 * mission gets too dangerous to stay.
 */
export const DEEP_STIRS = 0.8;
/**
 * "The deep's fury": after this many minutes below, every enemy that
 * emerges has FURY more of its hit points per further minute, so no
 * defence holds forever and every dive has to end.
 */
export const FURY_AFTER = 4;
export const FURY = 0.3;
/** Flow distance beyond the nearest face within which the deep's wake emerges. */
const WAKE_BAND = 60;
/** Steps between two enemies of a wave emerging. */
const EMERGE_INTERVAL = 15;
/**
 * Enemies burrow out of stone faces at least this far (flow distance, 10
 * per tile) from the shaft; when the mine has none yet, the farthest ones.
 */
export const EMERGE_MIN_DISTANCE = 120;
/** The four straight steps from an open tile to the stone it borders. */
const FACE_DX = [1, -1, 0, 0] as const;
const FACE_DY = [0, 0, 1, -1] as const;
/** Hunters (lurkers, cutpurses): how far (tiles) they keep after their dwarf, how close they get, and their reach. */
const HUNT_REACH = 6;
const HUNT_CLOSE = 0.45;
const BITE_REACH = 0.8;
/** Flow distance from the shaft within which hunters give up and join the attack on the camp. */
const HUNT_CAMP = 60;
/** How far out (tiles) dwarves must be for a lurker to ambush them, or a cutpurse to rob them. */
const LURK_MIN = 10;
const ROB_MIN = 8;
/** Steps a cutpurse rummages in a bag before it has it, and flees with it before it is gone into the rock. */
const ROB_STEPS = 45;
const FLEE_STEPS = 360;
/** Enemies closer than this (tiles) push each other apart. */
const SEPARATION_RADIUS = 0.6;
const SEPARATION_STRENGTH = 2.5;
/** How quickly velocity follows the desired velocity (per second). */
const STEERING = 8;
const MAX_NEIGHBOURS = 16;

export interface WorldOptions {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxEnemies?: number;
  /** Whether level-ups pause for a choice (off in tests of other systems). */
  readonly offers?: boolean;
}

/**
 * The danger meter's tiers: thresholds of the threat. Every tier reached
 * raises the payout of a successful mission.
 */
export const DANGER_TIERS: readonly number[] = [100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000];
export const TIER_BONUS = 0.25;
/** Share of the banked stock kept when the camp falls: nothing. */
export const FAILURE_KEEP = 0;
/** Share of the banked stock kept after a retreat (recalled before the Heartstone came home). */
export const RETREAT_KEEP = 0.5;
/** Default distance of the Heartstone from the camp, in tiles. */
export const HEART_DISTANCE = 30;
/**
 * The wave the deep sends when the Heartstone is taken, as a multiple of a
 * normal one, at the first depth (see depthRules().wake). Small, but it
 * bursts from the rock nearest the camp.
 */
export const DEEP_WAKES_FACTOR = 0.2;

/**
 * Damage a blow of `damage` does to the camp: armour shrugs a share off
 * (at least 1 gets through), negative armour makes it hit harder.
 */
export function campBlow(damage: number, mods: Mods): number {
  return mods.campArmor !== 0 ? Math.max(1, Math.round(damage * (1 - mods.campArmor))) : damage;
}

/** How many danger tiers a threat level has reached. */
export function dangerTier(threat: number): number {
  let tier = 0;
  while (tier < DANGER_TIERS.length && threat >= (DANGER_TIERS[tier] ?? Infinity)) tier++;
  return tier;
}

/** Payout multiplier for a successful mission that reached `tier`. */
export function payoutMultiplier(tier: number): number {
  return 1 + TIER_BONUS * tier;
}

/** Enemies in wave n (1-based). */
export function waveSize(wave: number): number {
  return 6 + 3 * wave;
}

/**
 * Total experience needed to reach `level` (level 1 needs none). Each
 * level costs 6 + 3 x level more than the last, so level-ups come often
 * early on and stay frequent: many small choices per mission.
 */
export function xpForLevel(level: number): number {
  const n = level - 1;
  return 6 * n + Math.floor((3 * n * (n + 1)) / 2);
}

export class World {
  readonly map: TileMap;
  readonly flow: FlowField;
  readonly grid: SpatialGrid;
  readonly enemies: Enemies;
  readonly dwarves: Dwarves;
  readonly defense = new Defense();
  /** What happened during the last step (for sounds and effects). */
  readonly events = new Events();
  /** The numbers upgrades change. */
  readonly mods: Mods = baseMods();
  readonly paths: PathFinder;
  /** Per tile: the dwarf that reserved it for mining, or -1. */
  readonly reserved: Int32Array;
  readonly rng: Rng;
  /** The camp's tile (the shaft). */
  campX = 0;
  campY = 0;
  /** Resources banked at the camp this mission. */
  readonly stock = new Int32Array(RESOURCE_COUNT);
  xp = 0;
  level = 1;
  /** Level-ups whose upgrade choice is still to be made. */
  pendingLevelUps = 0;
  /** Upgrade indices on the cards of the current offer; while any are shown, the mission waits. */
  offer: number[] = [];
  /** How often each upgrade was taken, and in which order. */
  readonly stacks = new Int32Array(UPGRADES.length);
  readonly picks: number[] = [];
  /** Separate stream for offers, so cards never change the rest of the simulation. */
  readonly choiceRng: Rng;
  readonly oathRng: Rng;
  /** Oaths to choose from before the mission starts; it waits until one is sworn. */
  oathOffer: Oath[] = [];
  oath: Oath | undefined;
  /** Runes taken on this mission (they also unlock upgrade cards). */
  readonly runes: string[] = [];
  /** Caves where the deep's creatures sleep until a tunnel opens them (see lairs.ts); none without dig orders. */
  lairs: Lair[] = [];
  /** Tile indices of the sealed vaults. */
  vaults: readonly number[] = [];
  /** Where the Heartstone lies (tile index, -1 if none), and how far out it is placed. */
  heart = -1;
  heartDistance = HEART_DISTANCE;
  /** The dwarf carrying the Heartstone home, or -1. */
  heartCarrier = -1;
  /** The incident waiting for a decision (index into INCIDENTS, -1 if none); the dive waits meanwhile. */
  incident = -1;
  /** Whether incidents come up at all (off in tests of other systems), and the step the next is due. */
  incidentsOn = false;
  nextIncident = FIRST_INCIDENT * STEPS_PER_SECOND;
  /** Incidents met this dive, and the options taken (incident * 2 + option). */
  readonly seen: number[] = [];
  readonly decisions: number[] = [];
  readonly incidentRng: Rng;
  /** Oath scrolls the Heartstone itself is worth when it comes home, and the gold of the hoard that comes with it. */
  heartScrolls = 1;
  heartGold = 0;
  /** Dwarves to stand guard at the camp instead of mining, and to prospect instead of delving (the player's choices). */
  guards = 0;
  prospectors = 0;
  /** The rally horn: the step the rally ends, and the step the horn can sound again. */
  rallyUntil = 0;
  rallyReady = 0;
  /** Blasting charges set off so far (each costs more). */
  blasts = 0;
  /** How often each SHOP_ITEMS item was bought (prices rise with it). */
  readonly bought = new Int32Array(SHOP_ITEMS.length);
  /** Tiles of the ballistas placed out in the mine, in order; and per tile, 1 where spikes are set. */
  readonly towers: number[] = [];
  readonly traps: Uint8Array;
  /** The depth of this mine, and how it scales enemy hit points, wave sizes and the deep's stirring. */
  depth = 1;
  enemyHp = 1;
  waveScale = 1;
  stirs = 1;
  /** The deep's wake as a multiple of a normal wave (grows with depth). */
  wakeFactor = DEEP_WAKES_FACTOR;
  /** Furthest from the camp a tile was mined, in tiles. */
  maxDepth = 0;
  /** The biome of this depth (see biomes.ts). */
  biome = 0;
  /** Per tile: 1 where a spring flooded the tunnel. */
  readonly wet: Uint8Array;
  /**
   * Whether the player gives dig orders: then dwarves dig only rock marked
   * in `marked`. Without (bots, tests), they choose their own work.
   */
  orders = false;
  /** Per tile: 1 where rock is ordered dug (kept if it caves in again). */
  readonly marked: Uint8Array;
  /** Per tile: 1 where a stone wall is ordered built, and how far the building has come (wall hit points). */
  readonly walls: Uint8Array;
  readonly building: Float64Array;
  /** Dwarves that fell this dive, in the order they fell. */
  readonly fallen: number[] = [];
  /** Cards and incidents not open yet ("card:id", "incident:id"): never offered. */
  readonly locked = new Set<string>();
  /** Enemy kinds met this dive, one bit each. */
  metKinds = 0;
  /** For the dive's tale: kills per enemy kind, damage dealt per Source, and the lowest the camp fell (share of its hit points). */
  readonly killsByKind = new Int32Array(ENEMY_KINDS.length);
  readonly damageBy = new Float64Array(4);
  lowestCamp = 1;
  private regenAccumulator = 0;
  private readonly offers: boolean;
  /** Stone banked toward the next wall point (stone walls upgrade), and trophies toward the next (trophy walls). */
  stoneForWalls = 0;
  trophiesForWalls = 0;
  /** Rises with mining noise; thresholds bring waves of enemies. */
  threat = 0;
  minedTiles = 0;
  /** All units ever put into a bag this mission (banked or still carried). */
  unitsMined = 0;
  step = 0;
  /**
   * "running" while the dwarves work, "recalling" while they walk back
   * after a recall; then "won" when the Heartstone reaches the camp,
   * "retreated" when everyone is home without it, or "failed" when the
   * camp falls first.
   */
  status: "running" | "recalling" | "won" | "retreated" | "failed" = "running";
  campHp = CAMP_HP;
  campMaxHp = CAMP_HP;
  /** Waves started so far, and the threat that starts the next. */
  wave = 0;
  nextWaveThreat = FIRST_WAVE_THREAT;
  /** Enemies of the current wave still to emerge. */
  emerging = 0;
  /** Of those, how many belong to the deep's wake (they burst out near the camp), and where it woke. */
  wakeLeft = 0;
  wakeX = 0;
  wakeY = 0;
  kills = 0;
  /** Lairs' nests dug out this dive. */
  nestsCleared = 0;
  /** Commands applied so far, with their steps: enough to replay the mission. */
  readonly log: LoggedCommand[] = [];
  private pending: LoggedCommand[] = [];
  private readonly nextVx: Float64Array;
  private readonly nextVy: Float64Array;
  private readonly neighbours = new Int32Array(MAX_NEIGHBOURS);
  /** Stone faces enemies may emerge from, as open tile * 4 + direction. */
  private readonly faces: Int32Array;
  private faceCount = 0;

  constructor(options: WorldOptions) {
    const capacity = options.maxEnemies ?? 4096;
    this.map = new TileMap(options.width, options.height, Tile.Rock);
    this.flow = new FlowField(this.map);
    this.grid = new SpatialGrid(options.width, options.height, 1, capacity);
    this.enemies = new Enemies(capacity);
    this.dwarves = new Dwarves(32);
    this.paths = new PathFinder(this.map);
    this.reserved = new Int32Array(options.width * options.height).fill(-1);
    this.rng = new Rng(options.seed);
    this.choiceRng = new Rng((options.seed ^ 0x5bd1e995) >>> 0);
    this.offers = options.offers ?? true;
    this.oathRng = new Rng((options.seed ^ 0x27d4eb2f) >>> 0);
    this.incidentRng = new Rng((options.seed ^ 0x165667b1) >>> 0);
    this.nextVx = new Float64Array(capacity);
    this.nextVy = new Float64Array(capacity);
    this.faces = new Int32Array(options.width * options.height * 4);
    this.wet = new Uint8Array(options.width * options.height);
    this.marked = new Uint8Array(options.width * options.height);
    this.walls = new Uint8Array(options.width * options.height);
    this.traps = new Uint8Array(options.width * options.height);
    this.building = new Float64Array(options.width * options.height);
  }

  /**
   * Orders a stone wall built on the open tile at (x, y) (or takes the
   * order back); false if no wall may go there (rock, or the camp itself).
   */
  orderWall(x: number, y: number, on: boolean): boolean {
    const { map } = this;
    if (!map.inside(x, y)) return false;
    const i = map.index(x, y);
    if (on && (!map.isOpen(x, y) || (Math.abs(x - this.campX) <= CAMP_CLEAR && Math.abs(y - this.campY) <= CAMP_CLEAR))) return false;
    if ((this.walls[i] === 1) === on) return false;
    this.walls[i] = on ? 1 : 0;
    if (!on) this.building[i] = 0;
    return true;
  }

  /** Orders the rock at (x, y) dug (or takes the order back); false if there is no rock to dig there. */
  mark(x: number, y: number, on: boolean): boolean {
    const { map } = this;
    if (!map.inside(x, y)) return false;
    const i = map.index(x, y);
    if (on && !map.isMineable(i)) return false;
    if ((this.marked[i] === 1) === on) return false;
    this.marked[i] = on ? 1 : 0;
    return true;
  }

  /** Whether the mission has ended, one way or another. */
  get over(): boolean {
    return this.status === "won" || this.status === "retreated" || this.status === "failed";
  }

  /** Dwarves to stand guard right now: all of them while the rally horn holds, else the player's choice. */
  guardsNow(): number {
    return rallying(this) && this.status === "running" ? living(this) : Math.min(this.guards, living(this));
  }

  /** The danger tier reached so far. */
  get tier(): number {
    return dangerTier(this.threat);
  }

  /**
   * What the mission brings home: the banked stock times the tier bonus
   * when won, a share of it after a retreat, nothing on failure, and the
   * plain stock while running.
   */
  payout(): Int32Array {
    const factor =
      this.status === "won"
        ? payoutMultiplier(this.tier)
        : this.status === "retreated"
          ? RETREAT_KEEP
          : this.status === "failed"
            ? FAILURE_KEEP
            : 1;
    // Scrolls are counted, not multiplied (see scrollsEarned).
    return this.stock.map((units, r) => (r === Resource.Scroll ? 0 : Math.floor(units * factor)));
  }

  /** Oath scrolls a won mission brings home: the Heartstone's, the kept Oath's and the vaults'. */
  scrollsEarned(): number {
    if (this.status !== "won") return 0;
    return this.heartScrolls + (oathKept(this) ? (this.oath?.scrolls ?? 0) : 0) + (this.stock[Resource.Scroll] ?? 0);
  }

  /** Enemies in wave n at this depth. */
  scaledWave(wave: number): number {
    return Math.round(waveSize(wave) * this.waveScale);
  }

  /**
   * The Heartstone was broken free at (x, y): the deep wakes and bursts
   * from the rock nearest the camp, so the fight there races the
   * (slow, heavily laden) carrier home.
   */
  wakeTheDeep(x: number, y: number): void {
    this.wave++;
    const wake = Math.round(this.scaledWave(this.wave) * this.wakeFactor);
    if (this.orders) {
      // Under dig orders the deep wakes in its lairs: every nest still standing hatches.
      wakeLairs(this, wake);
      this.events.push(SimEvent.DeepWakes, x, y);
      return;
    }
    this.emerging += wake;
    this.wakeLeft = wake;
    this.wakeX = x;
    this.wakeY = y;
    this.events.push(SimEvent.DeepWakes, x, y);
  }

  /** The Heartstone is at the camp: everyone climbs out with what they carry. */
  win(): void {
    for (let i = 0; i < this.dwarves.count; i++) {
      if (!alive(this, i)) continue;
      deposit(this, i);
      this.dwarves.state[i] = DwarfState.Home;
    }
    // The hoard that lay with the Heartstone comes up with it.
    this.stock[Resource.Gold] = (this.stock[Resource.Gold] ?? 0) + this.heartGold;
    this.status = "won";
  }

  /** Straight-line distance of tile (x, y) from the camp, in tiles. */
  campDistance(x: number, y: number): number {
    const dx = x - this.campX;
    const dy = y - this.campY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  gainXp(amount: number): void {
    this.xp += amount;
    while (this.xp >= xpForLevel(this.level + 1)) {
      this.level++;
      this.pendingLevelUps++;
    }
  }

  /** Places n dwarves around the camp. */
  spawnDwarves(n: number): void {
    for (let k = 0; k < n; k++) {
      const ox = ((k % 3) - 1) * 0.3;
      const oy = (Math.floor(k / 3) % 3 - 1) * 0.3;
      this.dwarves.spawn(this.campX + 0.5 + ox, this.campY + 0.5 + oy);
    }
  }

  /** Queues a command for the next step. */
  enqueue(command: Command): void {
    this.schedule(this.step, command);
  }

  /** Queues a command for a given step (from now on), e.g. from a replay log. */
  schedule(step: number, command: Command): void {
    this.pending.push({ step: Math.max(step, this.step), command });
  }

  /** Advances the simulation by one fixed step. */
  update(): void {
    this.events.clear();
    if (this.over) return;
    const { enemies, flow, grid, map, mods } = this;
    this.applyCommands();
    // An Oath to swear, a level-up to choose or an incident to decide: the mission waits meanwhile.
    if (this.oathOffer.length > 0 || this.offer.length > 0 || this.incident >= 0) return;
    if (this.status === "running") {
      const minutes = this.step / (60 * STEPS_PER_SECOND);
      this.threat += (DEEP_STIRS * this.stirs * (1 + minutes)) / STEPS_PER_SECOND;
    }
    this.waves();
    caveIns(this);
    flow.update();
    updateLairs(this);
    updateDwarves(this);
    this.hunt();
    const n = enemies.count;
    enemies.prevX.set(enemies.x.subarray(0, n));
    enemies.prevY.set(enemies.y.subarray(0, n));
    grid.build(n, enemies.x, enemies.y);

    // Pass 1: every velocity from the positions of the previous step, so the
    // order of enemies does not matter.
    for (let i = 0; i < n; i++) {
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      let dvx = 0;
      let dvy = 0;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      const kind = ENEMY_KINDS[enemies.kind[i] ?? 0];
      const prey = enemies.target[i] ?? -1;
      const dir = flow.direction(tx, ty);
      if ((enemies.flee[i] ?? 0) > 0 || prey >= 0) {
        // Fleeing straight away from the camp, or after its dwarf.
        const fleeing = (enemies.flee[i] ?? 0) > 0;
        const gx = fleeing ? x - this.campX - 0.5 : (this.dwarves.x[prey] ?? 0) - x;
        const gy = fleeing ? y - this.campY - 0.5 : (this.dwarves.y[prey] ?? 0) - y;
        const len = Math.sqrt(gx * gx + gy * gy);
        if (len > (fleeing ? 1e-9 : HUNT_CLOSE)) {
          const speed = (kind?.speed ?? 1) * wading(this, x, y);
          dvx = (gx / len) * speed;
          dvy = (gy / len) * speed;
        }
      } else if (dir >= 0) {
        // Head for the centre of the next tile downhill.
        const gx = tx + (FLOW_DX[dir] ?? 0) + 0.5 - x;
        const gy = ty + (FLOW_DY[dir] ?? 0) + 0.5 - y;
        const len = Math.sqrt(gx * gx + gy * gy);
        if (len > 1e-9) {
          let speed = (kind?.speed ?? 1) * wading(this, x, y);
          if (mods.tarSlow > 0 && flow.at(tx, ty) <= TAR_DISTANCE) speed *= 1 - mods.tarSlow;
          dvx = (gx / len) * speed;
          dvy = (gy / len) * speed;
        }
      }
      const found = grid.query(x, y, SEPARATION_RADIUS, enemies.x, enemies.y, this.neighbours, i);
      for (let k = 0; k < found; k++) {
        const j = this.neighbours[k] ?? 0;
        let ox = x - (enemies.x[j] ?? 0);
        let oy = y - (enemies.y[j] ?? 0);
        let dist = Math.sqrt(ox * ox + oy * oy);
        if (dist < 1e-6) {
          // Exactly on top of each other: split by index, deterministically.
          ox = i < j ? 1 : -1;
          oy = 0;
          dist = 1;
        }
        const push = ((SEPARATION_RADIUS - Math.min(dist, SEPARATION_RADIUS)) / SEPARATION_RADIUS) * SEPARATION_STRENGTH;
        dvx += (ox / dist) * push;
        dvy += (oy / dist) * push;
      }
      const vx = enemies.vx[i] ?? 0;
      const vy = enemies.vy[i] ?? 0;
      const blend = Math.min(1, STEERING * DT);
      this.nextVx[i] = vx + (dvx - vx) * blend;
      this.nextVy[i] = vy + (dvy - vy) * blend;
    }

    // Pass 2: move, sliding along rock instead of entering it.
    for (let i = 0; i < n; i++) {
      const vx = this.nextVx[i] ?? 0;
      const vy = this.nextVy[i] ?? 0;
      enemies.vx[i] = vx;
      enemies.vy[i] = vy;
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      const nx = x + vx * DT;
      const ny = y + vy * DT;
      if (map.isOpen(Math.floor(nx), Math.floor(ny))) {
        enemies.x[i] = nx;
        enemies.y[i] = ny;
      } else if (map.isOpen(Math.floor(nx), Math.floor(y))) {
        enemies.x[i] = nx;
        enemies.vy[i] = 0;
      } else if (map.isOpen(Math.floor(x), Math.floor(ny))) {
        enemies.y[i] = ny;
        enemies.vx[i] = 0;
      } else {
        enemies.vx[i] = 0;
        enemies.vy[i] = 0;
      }
    }

    // Enemies at the camp attack it once a second (backwards: spikes may
    // kill); hunters bite or rob their dwarf; cutpurses get away.
    for (let i = enemies.count - 1; i >= 0; i--) {
      const kind = ENEMY_KINDS[enemies.kind[i] ?? 0];
      const flee = enemies.flee[i] ?? 0;
      if (flee > 0) {
        enemies.flee[i] = flee + 1;
        if (flee + 1 >= FLEE_STEPS) {
          this.events.push(SimEvent.Escaped, enemies.x[i] ?? 0, enemies.y[i] ?? 0, enemies.kind[i] ?? 0);
          enemies.remove(i);
        }
        continue;
      }
      const prey = enemies.target[i] ?? -1;
      if (prey >= 0) {
        const dx = (this.dwarves.x[prey] ?? 0) - (enemies.x[i] ?? 0);
        const dy = (this.dwarves.y[prey] ?? 0) - (enemies.y[i] ?? 0);
        if (dx * dx + dy * dy > BITE_REACH * BITE_REACH) {
          enemies.attack[i] = 0;
          continue;
        }
        const attack = (enemies.attack[i] ?? 0) + 1;
        if (kind?.thief && attack >= ROB_STEPS) {
          enemies.attack[i] = 0;
          this.rob(i, prey);
        } else if (!kind?.thief && attack >= STEPS_PER_SECOND) {
          enemies.attack[i] = 0;
          hurtDwarf(this, prey, kind?.bite ?? 0);
        } else enemies.attack[i] = attack;
        continue;
      }
      if (flow.at(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0)) > ATTACK_DISTANCE) {
        enemies.attack[i] = 0;
        continue;
      }
      if (kind?.burst) {
        // A sapper's keg goes off against the palisade, and the sapper with it.
        const taken = campBlow(kind.burst, mods);
        this.campHp -= taken;
        this.events.push(SimEvent.SapperBurst, enemies.x[i] ?? 0, enemies.y[i] ?? 0, taken);
        enemies.remove(i);
        continue;
      }
      const attack = (enemies.attack[i] ?? 0) + 1;
      if (attack >= STEPS_PER_SECOND) {
        enemies.attack[i] = 0;
        const damage = kind?.damage ?? 0;
        const taken = campBlow(damage, mods);
        this.campHp -= taken;
        this.events.push(SimEvent.CampHit, enemies.x[i] ?? 0, enemies.y[i] ?? 0, taken);
        if (mods.spikes > 0) damageEnemy(this, i, mods.spikes, Source.Spikes);
      } else {
        enemies.attack[i] = attack;
      }
    }
    updateDefense(this);
    guardsStrike(this);
    delversStrike(this);
    if (mods.campRegen > 0 && this.campHp > 0) {
      this.regenAccumulator += mods.campRegen / STEPS_PER_SECOND;
      while (this.regenAccumulator >= 1) {
        this.regenAccumulator--;
        if (this.campHp < this.campMaxHp) this.campHp++;
      }
    }
    if (this.campHp <= 0 && mods.secondWind > 0) {
      mods.secondWind--;
      this.campHp = Math.round(this.campMaxHp * 0.3);
      this.events.push(SimEvent.SecondWind, this.campX + 0.5, this.campY + 0.5);
    }
    if (this.campMaxHp > 0 && this.status === "running") this.lowestCamp = Math.min(this.lowestCamp, Math.max(0, this.campHp) / this.campMaxHp);
    if (this.status === "won") {
      // Won during this step (the Heartstone came home): the camp held.
    } else if (this.campHp <= 0) {
      this.campHp = 0;
      this.status = "failed";
    } else if (this.status === "recalling" && allHome(this)) {
      this.status = "retreated";
    }
    this.step++;
    // Offers are made at the end of a step, so they exist before the next
    // step's commands (a replayed choice finds its cards).
    if (this.offers && this.offer.length === 0 && this.pendingLevelUps > 0 && this.status !== "failed") makeOffer(this);
    maybeIncident(this);
  }

  /**
   * Hunters let go of dwarves that died, went home, got too far away or
   * reached the camp's shelter (then they go for the camp); lurkers let
   * go of hurt dwarves that got away toward the camp, and cutpurses of
   * dwarves whose bags are empty.
   */
  private hunt(): void {
    const { enemies, dwarves } = this;
    for (let i = 0; i < enemies.count; i++) {
      const prey = enemies.target[i] ?? -1;
      if (prey < 0) continue;
      const state = dwarves.state[prey];
      const dx = (dwarves.x[prey] ?? 0) - (enemies.x[i] ?? 0);
      const dy = (dwarves.y[prey] ?? 0) - (enemies.y[i] ?? 0);
      const thief = ENEMY_KINDS[enemies.kind[i] ?? 0]?.thief === true;
      if (
        state === DwarfState.Dead ||
        state === DwarfState.Home ||
        prey === this.heartCarrier ||
        dx * dx + dy * dy > HUNT_REACH * HUNT_REACH ||
        this.flow.at(Math.floor(dwarves.x[prey] ?? 0), Math.floor(dwarves.y[prey] ?? 0)) <= HUNT_CAMP ||
        (thief && (dwarves.bagCount[prey] ?? 0) === 0) ||
        // A lurker lets go of a dwarf that ran out of its reach, hurt, for the camp.
        (!thief && state === DwarfState.Return && dx * dx + dy * dy > BITE_REACH * BITE_REACH)
      ) {
        enemies.target[i] = -1;
        enemies.attack[i] = 0;
      }
    }
  }

  /** Cutpurse e takes dwarf i's bag and flees with it. */
  private rob(e: number, i: number): void {
    const { enemies, dwarves } = this;
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      enemies.loot[e * RESOURCE_COUNT + r] = (enemies.loot[e * RESOURCE_COUNT + r] ?? 0) + (dwarves.bag[i * RESOURCE_COUNT + r] ?? 0);
      dwarves.bag[i * RESOURCE_COUNT + r] = 0;
    }
    this.events.push(SimEvent.Stolen, dwarves.x[i] ?? 0, dwarves.y[i] ?? 0, dwarves.bagCount[i] ?? 0);
    dwarves.bagCount[i] = 0;
    enemies.target[e] = -1;
    enemies.flee[e] = 1;
  }

  /**
   * A dwarf for a hunter of `kind` to go after: one working far out (a
   * lurker), or carrying loot out there (a cutpurse); -1 if there is none.
   */
  private prey(kind: number): number {
    const { dwarves } = this;
    const thief = ENEMY_KINDS[kind]?.thief === true;
    let count = 0;
    const pick = (i: number): boolean => {
      const state = dwarves.state[i];
      if (i === this.heartCarrier) return false;
      const d = this.campDistance(dwarves.x[i] ?? 0, dwarves.y[i] ?? 0);
      if (thief) return (dwarves.bagCount[i] ?? 0) > 0 && d >= ROB_MIN && (state === DwarfState.Walk || state === DwarfState.Mine || state === DwarfState.Return);
      return d >= LURK_MIN && (state === DwarfState.Walk || state === DwarfState.Mine);
    };
    for (let i = 0; i < dwarves.count; i++) if (pick(i)) count++;
    if (count === 0) return -1;
    let k = this.rng.int(count);
    for (let i = 0; i < dwarves.count; i++) if (pick(i) && k-- === 0) return i;
    return -1;
  }

  private applyCommands(): void {
    if (this.pending.length === 0) return;
    const later: LoggedCommand[] = [];
    for (const entry of this.pending) {
      if (entry.step > this.step) {
        later.push(entry);
        continue;
      }
      const { command } = entry;
      if (command.kind === "dig") this.map.mine(command.x, command.y, 0xffff);
      else if (command.kind === "mark") {
        if (!this.mark(command.x, command.y, command.on)) continue;
      } else if (command.kind === "wall") {
        if (!this.orderWall(command.x, command.y, command.on)) continue;
      }
      else if (command.kind === "recall" && this.status === "running") {
        this.status = "recalling";
        recallDwarves(this);
      } else if (command.kind === "choose") {
        if (!choose(this, command.option)) continue;
      } else if (command.kind === "guards") {
        if (this.status !== "running") continue;
        this.guards = Math.max(0, Math.min(this.dwarves.count, Math.floor(command.count)));
      } else if (command.kind === "prospectors") {
        if (this.status !== "running") continue;
        this.prospectors = Math.max(0, Math.min(this.dwarves.count, Math.floor(command.count)));
      } else if (command.kind === "blast") {
        if (!blast(this, command.x, command.y)) continue;
      } else if (command.kind === "rally") {
        if (!rally(this)) continue;
      } else if (command.kind === "buy") {
        if (!buy(this, command.item)) continue;
      } else if (command.kind === "place") {
        if (!place(this, command.item, command.x, command.y)) continue;
      } else if (command.kind === "decide") {
        if (!decide(this, command.option)) continue;
      } else if (command.kind === "swear") {
        const oath = this.oathOffer[command.option];
        if (!oath) continue;
        this.oath = oath;
        this.oathOffer = [];
      }
      this.log.push({ step: this.step, command });
    }
    this.pending = later;
  }

  /**
   * Starts a wave when the threat crosses the next threshold, and lets its
   * enemies emerge one by one from random stone faces. Beetles join from
   * the second wave on, more of them each time.
   */
  private waves(): void {
    // Under dig orders the enemies come from the lairs the tunnels open, not in waves.
    if (!this.orders && this.threat >= this.nextWaveThreat) {
      this.wave++;
      this.emerging += this.scaledWave(this.wave);
      this.nextWaveThreat += (WAVE_THREAT_STEP + WAVE_THREAT_GROWTH * this.wave) * this.mods.waveSpacing;
    }
    if (this.emerging === 0 || this.step % EMERGE_INTERVAL !== 0) return;
    const fromWake = this.wakeLeft > 0;
    const count = fromWake ? this.wakeFaces() : this.findFaces();
    if (count === 0) return;
    const face = this.faces[this.rng.int(count)] ?? 0;
    const d = face & 3;
    const tile = face >> 2;
    const tx = tile % this.map.width;
    const ty = (tile - tx) / this.map.width;
    // Below the first biome, some of a wave are the deep's own creatures.
    let creature = -1;
    let prey = -1;
    if (this.biome > 0) {
      let roll = this.rng.next();
      for (const [kind, share] of creatureShares(this.biome)) {
        if (roll < share) {
          creature = kind;
          break;
        }
        roll -= share;
      }
      if (creature >= 0 && (ENEMY_KINDS[creature]?.bite || ENEMY_KINDS[creature]?.thief)) {
        // Hunters burst from the rock right by a dwarf out in the mine, or not at all.
        prey = fromWake ? -1 : this.prey(creature);
        if (prey < 0) creature = -1;
      }
    }
    const beetle = this.wave >= 2 && this.rng.chance(Math.min(0.5, 0.1 * this.wave));
    // Pressed against the stone it came out of, somewhere along the face.
    const along = this.rng.range(0.2, 0.8);
    const dx = FACE_DX[d] ?? 0;
    const dy = FACE_DY[d] ?? 0;
    let ex = tx + (dx === 0 ? along : 0.5 + 0.3 * dx);
    let ey = ty + (dy === 0 ? along : 0.5 + 0.3 * dy);
    if (prey >= 0) {
      // Out of the rock beside its dwarf (on the dwarf's own open tile).
      const px = this.dwarves.x[prey] ?? 0;
      const py = this.dwarves.y[prey] ?? 0;
      ex = Math.floor(px) + 0.5 + (px - Math.floor(px) < 0.5 ? 0.35 : -0.35);
      ey = Math.floor(py) + 0.5;
    }
    const kind = creature >= 0 ? creature : beetle ? 1 : 0;
    const minutes = this.step / (60 * STEPS_PER_SECOND);
    const fury = 1 + FURY * Math.max(0, minutes - FURY_AFTER);
    const e = this.enemies.spawn(ex, ey, kind, Math.round((ENEMY_KINDS[kind]?.hp ?? 1) * this.enemyHp * fury));
    if (e >= 0 && prey >= 0) this.enemies.target[e] = prey;
    this.metKinds |= 1 << kind;
    this.events.push(SimEvent.Emerge, ex, ey, kind);
    this.emerging--;
    if (fromWake) this.wakeLeft--;
  }

  /**
   * The faces the deep's wake bursts from: the nearest ones enemies may
   * use (within WAKE_BAND of the nearest), so the fight at the camp races
   * the Heartstone's carrier home.
   */
  private wakeFaces(): number {
    const all = this.findFaces();
    const { faces } = this;
    const distance = this.flow.distance;
    let nearest = Number.POSITIVE_INFINITY;
    for (let k = 0; k < all; k++) nearest = Math.min(nearest, distance[(faces[k] ?? 0) >> 2] ?? UNREACHABLE);
    let near = 0;
    for (let k = 0; k < all; k++) {
      const face = faces[k] ?? 0;
      if ((distance[face >> 2] ?? UNREACHABLE) <= nearest + WAKE_BAND) faces[near++] = face;
    }
    return near;
  }

  /**
   * Collects the stone faces enemies may emerge from: rock or ore (never
   * bedrock or a vault) bordering open ground the enemies can walk to the
   * shaft from, at least EMERGE_MIN_DISTANCE away, or else the farthest
   * such faces. Returns how many there are in `faces`.
   */
  private findFaces(): number {
    const farthest = this.scanFaces(EMERGE_MIN_DISTANCE);
    if (farthest >= 0 && farthest < EMERGE_MIN_DISTANCE) this.scanFaces(farthest);
    return this.faceCount;
  }

  /**
   * Fills `faces` with the faces at least `min` away (setting faceCount)
   * and returns the distance of the farthest face of all, -1 if none.
   */
  private scanFaces(min: number): number {
    const { faces } = this;
    const { width, height, kind } = this.map;
    const distance = this.flow.distance;
    let count = 0;
    let farthest = -1;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        const di = distance[i] ?? UNREACHABLE;
        if (kind[i] !== Tile.Floor || di === UNREACHABLE) continue;
        for (let d = 0; d < 4; d++) {
          const k = kind[i + (FACE_DX[d] ?? 0) + (FACE_DY[d] ?? 0) * width];
          if (k === Tile.Floor || k === Tile.Bedrock || k === Tile.Vault || k === Tile.Heartstone) continue;
          if (di > farthest) farthest = di;
          if (di >= min) faces[count++] = i * 4 + d;
        }
      }
    }
    this.faceCount = count;
    return farthest;
  }

  /** A hash of the whole simulation state, to compare runs. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (bytes: Uint8Array): void => {
      for (let k = 0; k < bytes.length; k++) h = Math.imul(h ^ (bytes[k] ?? 0), 0x01000193);
    };
    const n = this.enemies.count;
    mix(new Uint8Array(this.enemies.x.buffer, 0, n * 8));
    mix(new Uint8Array(this.enemies.y.buffer, 0, n * 8));
    mix(new Uint8Array(this.enemies.vx.buffer, 0, n * 8));
    mix(new Uint8Array(this.enemies.vy.buffer, 0, n * 8));
    const d = this.dwarves.count;
    mix(new Uint8Array(this.dwarves.x.buffer, 0, d * 8));
    mix(new Uint8Array(this.dwarves.y.buffer, 0, d * 8));
    mix(this.dwarves.state.subarray(0, d));
    mix(new Uint8Array(this.stock.buffer));
    mix(new Uint8Array(this.stacks.buffer));
    mix(new TextEncoder().encode(this.runes.join(",")));
    mix(new TextEncoder().encode(JSON.stringify([this.oath ?? null, this.oathOffer])));
    mix(new Uint8Array(new Int32Array(this.offer).buffer));
    mix(this.map.kind);
    mix(this.marked);
    mix(this.walls);
    mix(this.traps);
    mix(new Uint8Array(new Int32Array(this.towers).buffer));
    mix(new Uint8Array(this.building.buffer));
    mix(new Uint8Array(new Float64Array([this.xp, this.threat, this.campHp]).buffer));
    const status = ["running", "recalling", "won", "retreated", "failed"].indexOf(this.status);
    mix(this.dwarves.prospecting.subarray(0, d));
    mix(new Uint8Array(this.dwarves.hp.buffer, 0, d * 4));
    mix(new Uint8Array(this.dwarves.speed.buffer, 0, d * 8));
    mix(new Uint8Array(this.dwarves.power.buffer, 0, d * 8));
    mix(new Uint8Array(new Uint32Array([status, this.guards, this.prospectors, this.step, this.wave, this.emerging, this.kills, this.rng.state, this.minedTiles, this.rallyUntil, this.rallyReady, this.blasts, this.wakeLeft]).buffer));
    mix(new Uint8Array(this.bought.buffer));
    mix(new Uint8Array(new Int32Array(this.lairs.flatMap((l) => [l.open ? 1 : 0, l.brood])).buffer));
    mix(new Uint8Array(new Int32Array([this.incident, this.nextIncident, this.incidentRng.state, ...this.seen, ...this.decisions]).buffer));
    return h >>> 0;
  }
}
