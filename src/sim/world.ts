// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The deterministic simulation of a dig mission: no DOM, no Math.random,
// no rendering, and only operations that give identical results in every
// browser (basic arithmetic and Math.sqrt; no Math.sin/cos/hypot). The same
// seed and the same commands always produce the same mission.

import { Rng } from "../engine/rng.ts";
import { blast, buy, rally, rallying } from "./actions.ts";
import type { Command, LoggedCommand } from "./commands.ts";
import { damageEnemy, Defense, updateDefense } from "./defense.ts";
import { allHome, deposit, Dwarves, DwarfState, guardsStrike, recallDwarves, updateDwarves } from "./dwarves.ts";
import { Enemies, ENEMY_KINDS } from "./enemies.ts";
import { Events, SimEvent } from "./events.ts";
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
  /** Tile indices of the sealed vaults. */
  vaults: readonly number[] = [];
  /** Where the Heartstone lies (tile index, -1 if none), and how far out it is placed. */
  heart = -1;
  heartDistance = HEART_DISTANCE;
  /** The dwarf carrying the Heartstone home, or -1. */
  heartCarrier = -1;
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
  readonly bought = new Int32Array(3);
  /** The depth of this mine, and how it scales enemy hit points, wave sizes and the deep's stirring. */
  depth = 1;
  enemyHp = 1;
  waveScale = 1;
  stirs = 1;
  /** The deep's wake as a multiple of a normal wave (grows with depth). */
  wakeFactor = DEEP_WAKES_FACTOR;
  /** Furthest from the camp a tile was mined, in tiles. */
  maxDepth = 0;
  private regenAccumulator = 0;
  private readonly offers: boolean;
  /** Stone banked toward the next wall point (stone walls upgrade). */
  stoneForWalls = 0;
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
    this.nextVx = new Float64Array(capacity);
    this.nextVy = new Float64Array(capacity);
    this.faces = new Int32Array(options.width * options.height * 4);
  }

  /** Whether the mission has ended, one way or another. */
  get over(): boolean {
    return this.status === "won" || this.status === "retreated" || this.status === "failed";
  }

  /** Dwarves to stand guard right now: all of them while the rally horn holds, else the player's choice. */
  guardsNow(): number {
    return rallying(this) && this.status === "running" ? this.dwarves.count : this.guards;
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
    this.emerging += wake;
    this.wakeLeft = wake;
    this.wakeX = x;
    this.wakeY = y;
    this.events.push(SimEvent.DeepWakes, x, y);
  }

  /** The Heartstone is at the camp: everyone climbs out with what they carry. */
  win(): void {
    for (let i = 0; i < this.dwarves.count; i++) {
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
    // An Oath to swear or a level-up to choose: the mission waits meanwhile.
    if (this.oathOffer.length > 0 || this.offer.length > 0) return;
    if (this.status === "running") {
      const minutes = this.step / (60 * STEPS_PER_SECOND);
      this.threat += (DEEP_STIRS * this.stirs * (1 + minutes)) / STEPS_PER_SECOND;
    }
    this.waves();
    flow.update();
    updateDwarves(this);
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
      const dir = flow.direction(tx, ty);
      if (dir >= 0) {
        // Head for the centre of the next tile downhill.
        const gx = tx + (FLOW_DX[dir] ?? 0) + 0.5 - x;
        const gy = ty + (FLOW_DY[dir] ?? 0) + 0.5 - y;
        const len = Math.sqrt(gx * gx + gy * gy);
        if (len > 1e-9) {
          let speed = ENEMY_KINDS[enemies.kind[i] ?? 0]?.speed ?? 1;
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

    // Enemies at the camp attack it once a second (backwards: spikes may kill).
    for (let i = enemies.count - 1; i >= 0; i--) {
      if (flow.at(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0)) > ATTACK_DISTANCE) {
        enemies.attack[i] = 0;
        continue;
      }
      const attack = (enemies.attack[i] ?? 0) + 1;
      if (attack >= STEPS_PER_SECOND) {
        enemies.attack[i] = 0;
        const damage = ENEMY_KINDS[enemies.kind[i] ?? 0]?.damage ?? 0;
        const taken = campBlow(damage, mods);
        this.campHp -= taken;
        this.events.push(SimEvent.CampHit, enemies.x[i] ?? 0, enemies.y[i] ?? 0, taken);
        if (mods.spikes > 0) damageEnemy(this, i, mods.spikes);
      } else {
        enemies.attack[i] = attack;
      }
    }
    updateDefense(this);
    guardsStrike(this);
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
    if (this.threat >= this.nextWaveThreat) {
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
    const beetle = this.wave >= 2 && this.rng.chance(Math.min(0.5, 0.1 * this.wave));
    // Pressed against the stone it came out of, somewhere along the face.
    const along = this.rng.range(0.2, 0.8);
    const dx = FACE_DX[d] ?? 0;
    const dy = FACE_DY[d] ?? 0;
    const ex = tx + (dx === 0 ? along : 0.5 + 0.3 * dx);
    const ey = ty + (dy === 0 ? along : 0.5 + 0.3 * dy);
    const kind = beetle ? 1 : 0;
    const minutes = this.step / (60 * STEPS_PER_SECOND);
    const fury = 1 + FURY * Math.max(0, minutes - FURY_AFTER);
    this.enemies.spawn(ex, ey, kind, Math.round((ENEMY_KINDS[kind]?.hp ?? 1) * this.enemyHp * fury));
    this.events.push(SimEvent.Emerge, ex, ey, beetle ? 1 : 0);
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
    mix(new Uint8Array(new Float64Array([this.xp, this.threat, this.campHp]).buffer));
    const status = ["running", "recalling", "won", "retreated", "failed"].indexOf(this.status);
    mix(this.dwarves.prospecting.subarray(0, d));
    mix(new Uint8Array(new Uint32Array([status, this.guards, this.prospectors, this.step, this.wave, this.emerging, this.kills, this.rng.state, this.minedTiles, this.rallyUntil, this.rallyReady, this.blasts, this.wakeLeft]).buffer));
    mix(new Uint8Array(this.bought.buffer));
    return h >>> 0;
  }
}
