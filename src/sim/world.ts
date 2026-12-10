// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The deterministic simulation of a dive: no DOM, no Math.random, no
// rendering, and only operations that give identical results in every
// browser (basic arithmetic and Math.sqrt; no Math.sin/cos/hypot). The same
// seed and the same commands always produce the same dive.
//
// The player steers a band of dwarves (band.ts) from the shaft out into
// the rock. Digging and time raise the danger, and the danger brings the
// deep's creatures burrowing out of the rock round the band, faster and
// faster until it is overrun. Lairs (lairs.ts) release many more when a
// tunnel breaks in. The dive is won by breaking the Heartstone free and
// bringing it to the shaft; leaving early keeps half the loot, and a band
// that falls keeps nothing.

import { Rng } from "../engine/rng.ts";
import { alive, atShaft, Band, hurtDwarf, joinBand, living, updateBand } from "./band.ts";
import { creatureShares } from "./biomes.ts";
import { BOONS } from "./boons.ts";
import type { Command, LoggedCommand } from "./commands.ts";
import { Enemies, Enemy, ENEMY_KINDS } from "./enemies.ts";
import { Events, SimEvent } from "./events.ts";
import { FLOW_DX, FLOW_DY, FlowField, UNREACHABLE } from "./flow.ts";
import { SpatialGrid } from "./grid.ts";
import { breakable, caveIns, wading } from "./hazards.ts";
import { decide, FIRST_INCIDENT, maybeIncident } from "./incidents.ts";
import { asleep, type Lair, updateLairs, wakeLairs } from "./lairs.ts";
import { updateLost } from "./lost.ts";
import { baseMods, type Mods } from "./mods.ts";
import { type Oath, oathKept } from "./oaths.ts";
import { Resource, RESOURCE_COUNT } from "./resources.ts";
import { Tile, TileMap } from "./tilemap.ts";
import { choose, makeOffer, UPGRADES } from "./upgrades.ts";
import { damageEnemy, inSight, updateWeapons, Volleys, WEAPONS } from "./weapons.ts";

export const STEPS_PER_SECOND = 60;
const DT = 1 / STEPS_PER_SECOND;

/**
 * "The deep stirs": threat per second from time below alone, growing by
 * the same amount every minute. Sooner or later every band is overrun.
 */
export const DEEP_STIRS = 0.8;
/**
 * "The deep's fury": after this many minutes below, every enemy that
 * comes has FURY more of its hit points per further minute.
 */
export const FURY_AFTER = 4;
export const FURY = 0.3;
/**
 * Burrowers: enemies per second at no threat, and the threat that adds one
 * more per second. They come out of the rock FAR_SPAWN tiles or less from
 * the band, NEAR_SPAWN at least (path distance), and never more than
 * MAX_AWAKE are about at once.
 */
export const SPAWN_BASE = 0.4;
export const SPAWN_THREAT = 150;
const NEAR_SPAWN = 6;
const FAR_SPAWN = 13;
/**
 * Diggers: the share of burrowers that come through the rock instead of
 * out of a tunnel wall: they start BURROW_NEAR to BURROW_FAR tiles from
 * the leader (straight line) and dig toward the band at BURROW_SPEED,
 * opening a tunnel of their own, so the band is beset from all sides.
 */
export const DIGGERS = 0.6;
const BURROW_NEAR = 3;
const BURROW_FAR = 8;
const BURROW_SPEED = 1.2;
/** While the Heartstone is struck (and for HEART_RING steps after each blow) and while it is carried, burrowers come SURGE times as fast. */
export const SURGE = 3;
const HEART_RING = 60;
const MAX_AWAKE = 500;
/** Enemies within this many tiles of a dwarf they can see go straight for it, stop this close, and strike within reach. */
const DIRECT = 1.6;
const CLOSE = 0.45;
const STRIKE_REACH = 0.7;
/** A sapper's keg hurts every dwarf this close (tiles). */
const BURST_REACH = 1.4;
/** A cutpurse: steps it rummages before it has its loot, units it takes, steps it flees before it is gone. */
const ROB_STEPS = 40;
const ROB_UNITS = 6;
const FLEE_STEPS = 300;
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

/** A crew member's numbers in the dive (from traits, rank and the start's rolls), and its weapon. */
export interface CrewStats {
  readonly speed: number;
  readonly power: number;
  readonly blow: number;
  readonly hp: number;
  readonly weapon?: string;
}

/** The danger meter's tiers: every tier reached raises the payout of a won dive. */
export const DANGER_TIERS: readonly number[] = [100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000];
export const TIER_BONUS = 0.25;
/** Share of the stock kept when the band falls: nothing; and after leaving without the Heartstone. */
export const FAILURE_KEEP = 0;
export const RETREAT_KEEP = 0.5;
/** Default distance of the Heartstone from the shaft, in tiles. */
export const HEART_DISTANCE = 36;
/** Creatures that hatch in the lairs when the Heartstone is taken, at the first depth. */
export const WAKE = 20;

/** How many danger tiers a threat level has reached. */
export function dangerTier(threat: number): number {
  let tier = 0;
  while (tier < DANGER_TIERS.length && threat >= (DANGER_TIERS[tier] ?? Infinity)) tier++;
  return tier;
}

/** Payout multiplier for a won dive that reached `tier`. */
export function payoutMultiplier(tier: number): number {
  return 1 + TIER_BONUS * tier;
}

/**
 * Total experience needed to reach `level` (level 1 needs none): ten
 * times the square of the levels gained, so cards come quickly at first
 * and then every quarter of a minute or so.
 */
export function xpForLevel(level: number): number {
  const n = level - 1;
  return 10 * n * n;
}

/** Burrowers per second at a threat (before depth and upgrades). */
export function spawnRate(threat: number): number {
  return SPAWN_BASE + threat / SPAWN_THREAT;
}

export class World {
  readonly map: TileMap;
  readonly flow: FlowField;
  readonly grid: SpatialGrid;
  readonly enemies: Enemies;
  readonly band: Band;
  readonly volleys = new Volleys();
  /** What happened during the last step (for sounds and effects). */
  readonly events = new Events();
  /** The numbers upgrades change. */
  readonly mods: Mods = baseMods();
  readonly rng: Rng;
  /** Separate streams for offers, Oaths and incidents, so choices never change the rest of the dice. */
  readonly choiceRng: Rng;
  readonly oathRng: Rng;
  readonly incidentRng: Rng;
  /** The shaft's tile: where the band starts, mends, and climbs out. */
  campX = 0;
  campY = 0;
  /** Loot the band carries this dive. */
  readonly stock = new Int32Array(RESOURCE_COUNT);
  xp = 0;
  level = 1;
  /** Level-ups whose upgrade choice is still to be made. */
  pendingLevelUps = 0;
  /** Upgrade indices on the cards of the current offer; while any are shown, the dive waits. */
  offer: number[] = [];
  /** How often each upgrade was taken, and in which order. */
  readonly stacks = new Int32Array(UPGRADES.length);
  readonly picks: number[] = [];
  /** Oaths to choose from before the dive starts; it waits until one is sworn. */
  oathOffer: Oath[] = [];
  oath: Oath | undefined;
  /** Boons to choose one from at the start (indices into BOONS), and the weapons the leader may take; the dive waits meanwhile. */
  boonOffer: number[] = [];
  weapons: string[] = ["axe"];
  /** The leader's weapon, and the boon taken (-1 before). */
  weapon = "axe";
  boon = -1;
  /** The start's rolls on the leader: extra hit points, and shares of speed and pick power (for the muster tablet). */
  rolls = { hp: 0, speed: 0, power: 0 };
  /** Runes taken on this dive (they also unlock upgrade cards). */
  readonly runes: string[] = [];
  /** The crew's numbers, in the order they join (the leader first). */
  crew: CrewStats[] = [];
  /** How many dwarves the band may grow to. */
  bandMax = 3;
  /** The dwarf the player steers (index into band), -1 once all have fallen. */
  leader = -1;
  /** Where the player points, -64..64 each way. */
  inputX = 0;
  inputY = 0;
  /** Caves where the deep's creatures sleep until a tunnel opens them (see lairs.ts). */
  lairs: Lair[] = [];
  /** Tiles of the hollows lost dwarves wait in (see lost.ts), and how many were freed. */
  lost: number[] = [];
  rescued = 0;
  /** Tile indices of the sealed vaults. */
  vaults: readonly number[] = [];
  /** Where the Heartstone lies (tile index, -1 if none), how far out it is placed, and whether the band has it. */
  heart = -1;
  heartDistance = HEART_DISTANCE;
  heartTaken = false;
  /** The step the Heartstone was last struck (its ringing draws the deep), -1 before. */
  heartStruck = -1;
  /** The incident waiting for a decision (index into INCIDENTS, -1 if none); the dive waits meanwhile. */
  incident = -1;
  /** Whether incidents come up at all (off in tests of other systems), and the step the next is due. */
  incidentsOn = false;
  nextIncident = FIRST_INCIDENT * STEPS_PER_SECOND;
  /** Incidents met this dive, and the options taken (incident * 2 + option). */
  readonly seen: number[] = [];
  readonly decisions: number[] = [];
  /** Oath scrolls the Heartstone itself is worth when it comes up, and the gold of the hoard that comes with it. */
  heartScrolls = 1;
  heartGold = 0;
  /** The depth of this mine, and how it scales enemy hit points, burrowers and the deep's stirring. */
  depth = 1;
  enemyHp = 1;
  spawnScale = 1;
  stirs = 1;
  /** Creatures hatching in the lairs when the Heartstone is taken. */
  wake = WAKE;
  /** Furthest from the shaft a tile was mined, in tiles. */
  maxDepth = 0;
  /** The biome of this depth (see biomes.ts). */
  biome = 0;
  /** Per tile: 1 where a spring flooded the tunnel. */
  readonly wet: Uint8Array;
  /** Dwarves that fell this dive (band indices), in the order they fell. */
  readonly fallen: number[] = [];
  /** Cards and incidents not open yet ("card:id", "incident:id"): never offered. */
  readonly locked = new Set<string>();
  /** Enemy kinds met this dive, one bit each. */
  metKinds = 0;
  /** For the dive's tale: kills per enemy kind, damage dealt and taken, and the lowest the band's hit points fell (share). */
  readonly killsByKind = new Int32Array(ENEMY_KINDS.length);
  damageDealt = 0;
  damageTaken = 0;
  lowestBand = 1;
  regenAccumulator = 0;
  /** Rises with time, digging and breaches; it brings the burrowers, and its tiers raise the payout. */
  threat = 0;
  minedTiles = 0;
  /** All units ever dug this dive. */
  unitsMined = 0;
  kills = 0;
  /** Lairs' nests dug out this dive. */
  nestsCleared = 0;
  step = 0;
  /** "running" while the band delves, then "won", "retreated" or "failed". */
  status: "running" | "won" | "retreated" | "failed" = "running";
  /** Commands applied so far, with their steps: enough to replay the dive. */
  readonly log: LoggedCommand[] = [];
  private pending: LoggedCommand[] = [];
  private readonly offers: boolean;
  private spawnDebt = 0;
  /** The band's tiles the flow field leads to, as last set. */
  private goalKey = "";
  private readonly nextVx: Float64Array;
  private readonly nextVy: Float64Array;
  private readonly neighbours = new Int32Array(MAX_NEIGHBOURS);

  constructor(options: WorldOptions) {
    const capacity = options.maxEnemies ?? 4096;
    this.map = new TileMap(options.width, options.height, Tile.Rock);
    this.flow = new FlowField(this.map);
    this.grid = new SpatialGrid(options.width, options.height, 1, capacity);
    this.enemies = new Enemies(capacity);
    this.band = new Band();
    this.rng = new Rng(options.seed);
    this.choiceRng = new Rng((options.seed ^ 0x5bd1e995) >>> 0);
    this.oathRng = new Rng((options.seed ^ 0x27d4eb2f) >>> 0);
    this.incidentRng = new Rng((options.seed ^ 0x165667b1) >>> 0);
    this.offers = options.offers ?? true;
    this.nextVx = new Float64Array(capacity);
    this.nextVy = new Float64Array(capacity);
    this.wet = new Uint8Array(options.width * options.height);
  }

  /** Whether the dive has ended, one way or another. */
  get over(): boolean {
    return this.status !== "running";
  }

  /** Whether the dive waits for the player: a boon, an Oath, a card or an incident to choose. */
  get waiting(): boolean {
    return this.boonOffer.length > 0 || this.oathOffer.length > 0 || this.offer.length > 0 || this.incident >= 0;
  }

  /** The danger tier reached so far. */
  get tier(): number {
    return dangerTier(this.threat);
  }

  /**
   * What the dive brings home: the stock times the tier bonus when won, a
   * share of it after leaving early, nothing when the band fell, and the
   * plain stock while running.
   */
  payout(): Int32Array {
    const factor = this.status === "won" ? payoutMultiplier(this.tier) : this.status === "retreated" ? RETREAT_KEEP : this.status === "failed" ? FAILURE_KEEP : 1;
    // Scrolls are counted, not multiplied (see scrollsEarned).
    return this.stock.map((units, r) => (r === Resource.Scroll ? 0 : Math.floor(units * factor)));
  }

  /** Oath scrolls a won dive brings home: the Heartstone's, the kept Oath's and the vaults'. */
  scrollsEarned(): number {
    if (this.status !== "won") return 0;
    return this.heartScrolls + (oathKept(this) ? (this.oath?.scrolls ?? 0) : 0) + (this.stock[Resource.Scroll] ?? 0);
  }

  /** The Heartstone was broken free at (x, y): the deep wakes in its lairs. */
  wakeTheDeep(x: number, y: number): void {
    wakeLairs(this, this.wake);
    this.events.push(SimEvent.DeepWakes, x, y);
  }

  /** Straight-line distance of tile (x, y) from the shaft, in tiles. */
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

  /** Another dwarf joins at the leader's side (a card, an incident, a rune); false if the band is full or gone. */
  reinforce(): boolean {
    const lead = this.leader;
    if (lead < 0) return false;
    return joinBand(this, this.band.x[lead] ?? 0, this.band.y[lead] ?? 0) >= 0;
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
    this.applyCommands();
    if (this.waiting) return;
    const minutes = this.step / (60 * STEPS_PER_SECOND);
    this.threat += (DEEP_STIRS * this.stirs * (1 + minutes)) / STEPS_PER_SECOND;
    caveIns(this);
    this.retarget();
    updateLairs(this);
    updateLost(this);
    updateBand(this);
    this.burrow();
    this.moveEnemies();
    this.tunnel();
    this.strike();
    updateWeapons(this);
    this.settle();
    this.step++;
    // Offers are made at the end of a step, so they exist before the next
    // step's commands (a replayed choice finds its cards).
    if (this.offers && this.offer.length === 0 && this.pendingLevelUps > 0 && !this.over) makeOffer(this);
    maybeIncident(this);
  }

  /** Points the flow field at the band's tiles when they changed, else catches it up with the map. */
  private retarget(): void {
    const { band, map } = this;
    const goals: number[] = [];
    for (let i = 0; i < band.count; i++) {
      if (!alive(this, i)) continue;
      const t = map.index(Math.floor(band.x[i] ?? 0), Math.floor(band.y[i] ?? 0));
      if (!goals.includes(t)) goals.push(t);
    }
    const key = goals.join(",");
    if (key !== this.goalKey) {
      this.goalKey = key;
      this.flow.setGoals(goals);
    } else this.flow.update();
  }

  /** The win, a fallen band, the closest shave. */
  private settle(): void {
    if (this.leader < 0 || living(this) === 0) {
      this.status = "failed";
      return;
    }
    const lead = this.leader;
    if (this.heartTaken && atShaft(this, this.band.x[lead] ?? 0, this.band.y[lead] ?? 0)) {
      // The Heartstone is up the shaft, and the hoard that lay with it.
      this.stock[Resource.Gold] = (this.stock[Resource.Gold] ?? 0) + this.heartGold;
      this.status = "won";
      return;
    }
    let hp = 0;
    let max = 0;
    for (let i = 0; i < this.band.count; i++) {
      if (!alive(this, i)) continue;
      hp += this.band.hp[i] ?? 0;
      max += this.band.maxHp[i] ?? 0;
    }
    if (max > 0) this.lowestBand = Math.min(this.lowestBand, hp / max);
  }

  /** Burrowers: the threat sets how many come each second, out of the rock round the band. */
  private burrow(): void {
    const surge = this.heartTaken || (this.heartStruck >= 0 && this.step - this.heartStruck < HEART_RING) ? SURGE : 1;
    const rate = (spawnRate(this.threat) * this.spawnScale * surge) / this.mods.spawnSpacing;
    this.spawnDebt = Math.min(8, this.spawnDebt + rate / STEPS_PER_SECOND);
    if (this.spawnDebt < 1) return;
    let awake = 0;
    for (let e = 0; e < this.enemies.count; e++) if (!asleep(this, e) || this.enemies.digging[e] === 1) awake++;
    while (this.spawnDebt >= 1 && awake < MAX_AWAKE) {
      this.spawnDebt--;
      const out = this.leader >= 0 && this.rng.chance(DIGGERS) ? this.dig() || this.burrowOne() : this.burrowOne();
      if (!out) break;
      awake++;
    }
  }

  /** One burrower out of a rock face near the band. Returns false if no face fits. */
  private burrowOne(): boolean {
    const { band, map, rng, flow } = this;
    const lead = this.leader;
    if (lead < 0) return false;
    const lx = band.x[lead] ?? 0;
    const ly = band.y[lead] ?? 0;
    // Random tiles round the leader: open, reached, against rock, neither too close nor too far along the tunnels.
    for (let pass = 0; pass < 2; pass++) {
      const near = pass === 0 ? NEAR_SPAWN * 10 : 30;
      for (let tries = 0; tries < 24; tries++) {
        const tx = Math.floor(lx) + rng.int(2 * FAR_SPAWN + 1) - FAR_SPAWN;
        const ty = Math.floor(ly) + rng.int(2 * FAR_SPAWN + 1) - FAR_SPAWN;
        const d = flow.at(tx, ty);
        if (d === UNREACHABLE || d < near || d > FAR_SPAWN * 10 || !map.isOpen(tx, ty)) continue;
        const face = !map.isOpen(tx + 1, ty) ? 0 : !map.isOpen(tx - 1, ty) ? 1 : !map.isOpen(tx, ty + 1) ? 2 : !map.isOpen(tx, ty - 1) ? 3 : -1;
        if (face < 0) continue;
        // Pressed against the stone it came out of.
        const along = rng.range(0.25, 0.75);
        const ex = tx + (face === 0 ? 0.8 : face === 1 ? 0.2 : along);
        const ey = ty + (face === 2 ? 0.8 : face === 3 ? 0.2 : along);
        return this.emerge(ex, ey, false);
      }
    }
    return false;
  }

  /** A burrower comes out at (x, y), digging its way or walking. Returns false if the pool is full. */
  private emerge(x: number, y: number, digging: boolean): boolean {
    const kind = this.creature(this.rng);
    const e = this.enemies.spawn(x, y, kind, Math.round((ENEMY_KINDS[kind]?.hp ?? 1) * this.enemyHp * this.fury()));
    if (e < 0) return false;
    this.enemies.digging[e] = digging ? 1 : 0;
    this.metKinds |= 1 << kind;
    this.events.push(SimEvent.Emerge, x, y, kind);
    return true;
  }

  /** A digger in the rock round the leader: plain rock or ore, not by a lair, the Heartstone or a vault. */
  private dig(): boolean {
    const { band, map, rng } = this;
    const lead = this.leader;
    const lx = band.x[lead] ?? 0;
    const ly = band.y[lead] ?? 0;
    for (let tries = 0; tries < 16; tries++) {
      const tx = Math.floor(lx) + rng.int(2 * BURROW_FAR + 1) - BURROW_FAR;
      const ty = Math.floor(ly) + rng.int(2 * BURROW_FAR + 1) - BURROW_FAR;
      const dx = tx + 0.5 - lx;
      const dy = ty + 0.5 - ly;
      const d2 = dx * dx + dy * dy;
      if (d2 < BURROW_NEAR * BURROW_NEAR || d2 > BURROW_FAR * BURROW_FAR || !map.inside(tx, ty) || !breakable(map.kind[map.index(tx, ty)] ?? 0)) continue;
      if (this.nearSpecial(tx, ty)) continue;
      return this.emerge(tx + 0.5, ty + 0.5, true);
    }
    return false;
  }

  /** Whether tile (x, y) touches a lair, the Heartstone, a vault or a lost dwarf's hollow (diggers keep clear of them). */
  private nearSpecial(x: number, y: number): boolean {
    const { map } = this;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!map.inside(x + dx, y + dy)) return true;
        const i = map.index(x + dx, y + dy);
        const k = map.kind[i];
        if (k === Tile.Heartstone || k === Tile.Vault || k === Tile.Nest || k === Tile.Bedrock) return true;
        if (k === Tile.Floor && this.flow.distance[i] === UNREACHABLE) return true;
      }
    }
    return false;
  }

  /** Diggers work their way straight at the nearest dwarf, opening the rock as they go; once in the open they walk. */
  private tunnel(): void {
    const { enemies, map } = this;
    for (let i = 0; i < enemies.count; i++) {
      if (enemies.digging[i] !== 1) continue;
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      const [prey] = this.nearestDwarf(x, y);
      if (prey < 0) continue;
      const gx = (this.band.x[prey] ?? 0) - x;
      const gy = (this.band.y[prey] ?? 0) - y;
      const len = Math.sqrt(gx * gx + gy * gy);
      if (len < 1e-9) continue;
      const step = (BURROW_SPEED * (ENEMY_KINDS[enemies.kind[i] ?? 0]?.speed ?? 1)) / 1.6 / STEPS_PER_SECOND;
      const nx = x + (gx / len) * step;
      const ny = y + (gy / len) * step;
      const tx = Math.floor(nx);
      const ty = Math.floor(ny);
      if (!map.isOpen(tx, ty)) {
        // The way on is rock it can break, or it gives up digging and walks.
        if (!breakable(map.kind[map.index(tx, ty)] ?? 0) || this.nearSpecial(tx, ty)) {
          enemies.digging[i] = 0;
          continue;
        }
        map.mine(tx, ty, 0xffff);
      }
      enemies.prevX[i] = x;
      enemies.prevY[i] = y;
      enemies.x[i] = nx;
      enemies.y[i] = ny;
      enemies.vx[i] = (gx / len) * step * STEPS_PER_SECOND;
      enemies.vy[i] = (gy / len) * step * STEPS_PER_SECOND;
      // Broken through into the band's tunnels: from here on it walks.
      if (map.isOpen(tx, ty) && this.flow.at(tx, ty) !== UNREACHABLE && this.flow.at(tx, ty) <= 20) enemies.digging[i] = 0;
    }
  }

  /** The deep's fury now: the multiplier on new enemies' hit points. */
  fury(): number {
    const minutes = this.step / (60 * STEPS_PER_SECOND);
    return 1 + FURY * Math.max(0, minutes - FURY_AFTER);
  }

  /** What kind of creature comes: the biome's own sometimes, beetles more often as the danger grows, else goblins. */
  creature(rng: Rng): number {
    let roll = rng.next();
    for (const [kind, share] of creatureShares(this.biome)) {
      if (roll < share) return kind;
      roll -= share;
    }
    return rng.chance(Math.min(0.5, 0.1 + this.threat / 2000)) ? Enemy.Beetle : Enemy.Goblin;
  }

  /** The living dwarf nearest to (x, y), and its squared distance. */
  private nearestDwarf(x: number, y: number): [number, number] {
    const { band } = this;
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < band.count; i++) {
      if (!alive(this, i)) continue;
      const dx = (band.x[i] ?? 0) - x;
      const dy = (band.y[i] ?? 0) - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return [best, bestD];
  }

  /** Enemies hunt the band: along the tunnels, the last stretch straight at a dwarf; cutpurses with loot run away. */
  private moveEnemies(): void {
    const { enemies, flow, grid, map, band } = this;
    const n = enemies.count;
    enemies.prevX.set(enemies.x.subarray(0, n));
    enemies.prevY.set(enemies.y.subarray(0, n));
    grid.build(n, enemies.x, enemies.y);
    const lead = this.leader;
    // Pass 1: every velocity from the positions of the previous step, so the order of enemies does not matter.
    for (let i = 0; i < n; i++) {
      if (enemies.digging[i] === 1) {
        // Diggers move on their own (see tunnel).
        this.nextVx[i] = 0;
        this.nextVy[i] = 0;
        continue;
      }
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      let dvx = 0;
      let dvy = 0;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      const kind = ENEMY_KINDS[enemies.kind[i] ?? 0];
      const speed = (kind?.speed ?? 1) * wading(this, x, y);
      const [prey, preyD] = this.nearestDwarf(x, y);
      if ((enemies.flee[i] ?? 0) > 0 && lead >= 0) {
        // Off with the loot, straight away from the band.
        const gx = x - (band.x[lead] ?? 0);
        const gy = y - (band.y[lead] ?? 0);
        const len = Math.sqrt(gx * gx + gy * gy);
        if (len > 1e-9) {
          dvx = (gx / len) * speed;
          dvy = (gy / len) * speed;
        }
      } else if (prey >= 0 && preyD <= DIRECT * DIRECT && inSight(this, x, y, band.x[prey] ?? 0, band.y[prey] ?? 0)) {
        const gx = (band.x[prey] ?? 0) - x;
        const gy = (band.y[prey] ?? 0) - y;
        const len = Math.sqrt(gx * gx + gy * gy);
        if (len > CLOSE) {
          dvx = (gx / len) * speed;
          dvy = (gy / len) * speed;
        }
      } else {
        const dir = flow.direction(tx, ty);
        if (dir >= 0) {
          // Head for the centre of the next tile downhill.
          const gx = tx + (FLOW_DX[dir] ?? 0) + 0.5 - x;
          const gy = ty + (FLOW_DY[dir] ?? 0) + 0.5 - y;
          const len = Math.sqrt(gx * gx + gy * gy);
          if (len > 1e-9) {
            dvx = (gx / len) * speed;
            dvy = (gy / len) * speed;
          }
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
      if (enemies.digging[i] === 1) continue;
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
  }

  /** Enemies in reach of a dwarf strike once a second; sappers burst, cutpurses snatch loot and flee. Backwards: thorns may kill. */
  private strike(): void {
    const { enemies, band } = this;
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
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      const [prey, d] = this.nearestDwarf(x, y);
      if (prey < 0 || d > STRIKE_REACH * STRIKE_REACH) {
        enemies.attack[i] = 0;
        continue;
      }
      if (kind?.burst) {
        // A sapper's keg goes off among the band, and the sapper with it.
        for (let j = 0; j < band.count; j++) {
          const dx = (band.x[j] ?? 0) - x;
          const dy = (band.y[j] ?? 0) - y;
          if (alive(this, j) && dx * dx + dy * dy <= BURST_REACH * BURST_REACH) hurtDwarf(this, j, kind.burst);
        }
        this.events.push(SimEvent.SapperBurst, x, y, kind.burst);
        enemies.remove(i);
        continue;
      }
      const attack = (enemies.attack[i] ?? 0) + 1;
      if (kind?.thief && attack >= ROB_STEPS) {
        enemies.attack[i] = 0;
        this.rob(i, prey);
        continue;
      }
      if (attack < STEPS_PER_SECOND) {
        enemies.attack[i] = attack;
        continue;
      }
      enemies.attack[i] = 0;
      hurtDwarf(this, prey, kind?.damage ?? 0);
      if (this.mods.thorns > 0) damageEnemy(this, i, this.mods.thorns);
    }
  }

  /** Cutpurse e snatches ROB_UNITS of the loot the band has most of, near dwarf i, and flees with it. */
  private rob(e: number, i: number): void {
    const { enemies, stock } = this;
    let best = -1;
    for (let r = 0; r < RESOURCE_COUNT; r++) if (r !== Resource.Scroll && (stock[r] ?? 0) > (best < 0 ? 0 : (stock[best] ?? 0))) best = r;
    if (best >= 0) {
      const units = Math.min(ROB_UNITS, stock[best] ?? 0);
      stock[best] = (stock[best] ?? 0) - units;
      enemies.loot[e * RESOURCE_COUNT + best] = (enemies.loot[e * RESOURCE_COUNT + best] ?? 0) + units;
      this.events.push(SimEvent.Stolen, this.band.x[i] ?? 0, this.band.y[i] ?? 0, units);
    }
    enemies.flee[e] = 1;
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
      if (command.kind === "move") {
        const x = Math.max(-64, Math.min(64, Math.round(command.x)));
        const y = Math.max(-64, Math.min(64, Math.round(command.y)));
        if (x === this.inputX && y === this.inputY) continue;
        this.inputX = x;
        this.inputY = y;
      } else if (command.kind === "dig") this.map.mine(command.x, command.y, 0xffff);
      else if (command.kind === "leave") {
        const lead = this.leader;
        if (this.status !== "running" || this.heartTaken || lead < 0 || !atShaft(this, this.band.x[lead] ?? 0, this.band.y[lead] ?? 0)) continue;
        this.status = "retreated";
      } else if (command.kind === "choose") {
        if (!choose(this, command.option)) continue;
      } else if (command.kind === "decide") {
        if (!decide(this, command.option)) continue;
      } else if (command.kind === "swear") {
        const oath = this.oathOffer[command.option];
        if (!oath) continue;
        this.oath = oath;
        this.oathOffer = [];
      } else if (command.kind === "muster") {
        if (!this.muster(command.boon, command.weapon)) continue;
      }
      this.log.push({ step: this.step, command });
    }
    this.pending = later;
  }

  /** Takes boon `option` of the offer and arms the leader with `weapon`. Returns false if either is not on offer. */
  private muster(option: number, weapon: string): boolean {
    const boon = this.boonOffer[option];
    if (boon === undefined || !this.weapons.includes(weapon)) return false;
    this.weapon = weapon;
    this.band.weapon[0] = Math.max(0, WEAPONS.findIndex((w) => w.id === weapon));
    this.boon = boon;
    this.boonOffer = [];
    BOONS[boon]?.apply(this);
    return true;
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
    mix(new Uint8Array(this.enemies.hp.buffer, 0, n * 4));
    const b = this.band.count;
    mix(new Uint8Array(this.band.x.buffer, 0, b * 8));
    mix(new Uint8Array(this.band.y.buffer, 0, b * 8));
    mix(new Uint8Array(this.band.hp.buffer, 0, b * 4));
    mix(this.band.living.subarray(0, b));
    mix(this.band.weapon.subarray(0, b));
    mix(new Uint8Array(this.stock.buffer));
    mix(new Uint8Array(this.stacks.buffer));
    mix(new TextEncoder().encode(this.runes.join(",")));
    mix(new TextEncoder().encode(JSON.stringify([this.oath ?? null, this.oathOffer, this.boonOffer, this.weapon])));
    mix(new Uint8Array(new Int32Array(this.offer).buffer));
    mix(this.map.kind);
    mix(new Uint8Array(new Float64Array([this.xp, this.threat, this.spawnDebt]).buffer));
    const status = ["running", "won", "retreated", "failed"].indexOf(this.status);
    mix(new Uint8Array(new Int32Array([status, this.leader, this.inputX, this.inputY, this.step, this.kills, this.rng.state, this.minedTiles, this.heartTaken ? 1 : 0, this.rescued, this.nestsCleared]).buffer));
    mix(new Uint8Array(new Int32Array(this.lairs.flatMap((l) => [l.open ? 1 : 0, l.brood])).buffer));
    mix(new Uint8Array(new Int32Array([this.incident, this.nextIncident, this.incidentRng.state, ...this.seen, ...this.decisions]).buffer));
    return h >>> 0;
  }
}
