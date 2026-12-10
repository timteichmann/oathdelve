// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The dwarves of a mission and their work, all automatic:
//
//   idle   → choose the best rock face within reach and reserve it
//   walk   → follow the path to the open tile next to it
//   mine   → hit it until it breaks, put the yield into the bag
//   return → carry a full bag back along the flow field, bank it at camp
//   home   → back at the shaft after a recall, waiting to go up
//   guard  → told off to defend: bank the bag, stand at a post by the
//            camp and strike at enemies in reach
//   dead   → fallen to the deep's creatures or its hazards, for good
//
// Dwarves have hit points: badly hurt ones go back to the camp to mend
// before working on, and a dwarf hunted by a creature strikes back.
//
// Dwarves that are not guards either delve (dig toward the Heartstone and
// take what lies on the way) or prospect: leave the Heartstone be and go
// after ore and sealed vaults instead.
//
// Under dig orders they also build the stone walls the player ordered,
// from banked stone, and they dig out lairs' nests when told to.
//
// A rock face's score is what it yields (value × units, plus a little for
// pushing outward) per second of walking and mining, so dwarves take rich
// ore when it is worth the trip and otherwise widen the tunnels nearby.

import { damageEnemy, Source } from "./defense.ts";
import { afterBreak, wading } from "./hazards.ts";
import { asleep } from "./lairs.ts";
import { SimEvent } from "./events.ts";
import { FLOW_DX, FLOW_DY } from "./flow.ts";
import type { Mods } from "./mods.ts";
import { isOre, Resource, RESOURCE_COUNT, unitsAt, yieldOf } from "./resources.ts";
import { hitPoints, Tile } from "./tilemap.ts";
import type { World } from "./world.ts";

export const DwarfState = {
  Idle: 0,
  Walk: 1,
  Mine: 2,
  Return: 3,
  Home: 4,
  Guard: 5,
  Dead: 6,
} as const;

/** A dwarf's hit points; mended at the camp, one every HEAL_EVERY steps. */
export const DWARF_HP = 20;
const HEAL_EVERY = 30;
/** Flow distance from the shaft within which dwarves mend. */
const HEAL_DISTANCE = 40;
/** Below this share of its hit points a dwarf goes back to mend, and stays until above HEALED. */
export const WOUNDED = 0.4;
const HEALED = 0.9;
/** A delver's reach (tiles) and steps between blows when striking back; its blow is this share of a guard's. */
const DELVER_RANGE = 1.2;
const DELVER_RELOAD = 50;
const DELVER_SHARE = 0.6;
/** Ember veins scorch whoever mines them: one hit point every this many steps. */
const SCORCH_EVERY = 30;

/** Tiles per second. */
export const DWARF_SPEED = 2;
/** Damage to rock per step (rock has 100 hit points). */
export const MINE_POWER = 2;
/** Units a dwarf carries before walking back. */
export const BAG_CAPACITY = 6;
/** Prospectors: what plain stone is worth to them (of its value), and how much more vaults pull. */
export const PROSPECT_STONE = 0.25;
export const PROSPECT_VAULT = 2;
/** Furthest walk a dwarf considers, in path cost (10 per tile). */
const SEARCH_COST = 900;
/** Score per tile of distance from the camp, so the mine grows outward. */
const EXPLORE_BONUS = 0.1;
/**
 * Pull toward sealed vaults: extra reward for a face, growing steadily as
 * it gets closer to the nearest vault within VAULT_REACH tiles (scaled by
 * mods.vaultPull).
 */
const VAULT_PULL = 12;
const VAULT_REACH = 16;
/**
 * Pull toward the Heartstone, the same way, from the camp on: a face's
 * bonus grows with every tile it lies closer to the Heartstone than the
 * camp does (scaled by mods.heartPull).
 */
export const HEART_PULL = 40;
/** Worth of the Heartstone's own face: once in reach, it is the job. */
const HEART_VALUE = 400;
/** The Heartstone is heavy: its carrier walks at this share of a dwarf's speed (mods.carrySpeed). */
export const HEART_CARRY_SPEED = 0.6;
/** Experience and threat for breaking the Heartstone free. */
const HEART_XP = 30;
const HEART_THREAT = 20;
/** Banked stone a wall takes, how much a wall order is worth to a dwarf, and the trophies of a nest (and one more every NEST_TROPHY_STEP tiles out). */
export const WALL_STONE = 4;
const WALL_VALUE = 60;
const NEST_TROPHIES = 3;
const NEST_TROPHY_STEP = 8;
/** Flow distance to the camp at which a returning dwarf banks its bag. */
const DEPOSIT_DISTANCE = 30;
/** Steps an idle dwarf waits before looking again when nothing was found. */
const IDLE_RETRY = 60;
const PATH_MAX = 256;
/** Stone banked per extra camp hit point with stone walls. */
const STONE_PER_WALL = 10;
const DT = 1 / 60;
/** A guard's reach (tiles), damage per blow and steps between blows. */
export const GUARD_RANGE = 2.5;
export const GUARD_DAMAGE = 5;
export const GUARD_RELOAD = 45;
/** Where guards stand, in tiles from the shaft's centre (clear of the ballistas). */
export const GUARD_POSTS: readonly (readonly [number, number])[] = [
  [-1, 1],
  [1, 1],
  [-1, -1.2],
  [1, -1.2],
  [-2.5, 0.8],
  [2.5, 0.8],
  [-1.5, 2.4],
  [1.5, 2.4],
];
const CANDIDATES = 64;
const candidates = new Int32Array(CANDIDATES);

const FACE_X = [1, -1, 0, 0] as const;
const FACE_Y = [0, 0, 1, -1] as const;

export class Dwarves {
  readonly capacity: number;
  count = 0;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly prevX: Float64Array;
  readonly prevY: Float64Array;
  /** Last movement, for facing and animation. */
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly state: Uint8Array;
  /** Reserved rock tile while walking or mining, else -1. */
  readonly target: Int32Array;
  readonly path: Int32Array;
  readonly pathLength: Int32Array;
  readonly pathPos: Int32Array;
  /** Units carried per resource (capacity × RESOURCE_COUNT). */
  readonly bag: Int32Array;
  readonly bagCount: Int32Array;
  readonly cooldown: Int32Array;
  /** 1 for a prospector, 0 for a delver (guards are neither). */
  readonly prospecting: Uint8Array;
  readonly hp: Int32Array;
  readonly maxHp: Int32Array;
  /** Steps until a delver can strike back again. */
  readonly strike: Int32Array;
  /** Each dwarf's own numbers (trait and rank): multipliers on speed and pick, extra bag units and blow damage. */
  readonly speed: Float64Array;
  readonly power: Float64Array;
  readonly bagBonus: Int32Array;
  readonly blow: Int32Array;
  /** What each dwarf did this dive: units put in its bag, and enemies it killed. */
  readonly units: Int32Array;
  readonly kills: Int32Array;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
    this.prevX = new Float64Array(capacity);
    this.prevY = new Float64Array(capacity);
    this.vx = new Float64Array(capacity);
    this.vy = new Float64Array(capacity);
    this.state = new Uint8Array(capacity);
    this.target = new Int32Array(capacity).fill(-1);
    this.path = new Int32Array(capacity * PATH_MAX);
    this.pathLength = new Int32Array(capacity);
    this.pathPos = new Int32Array(capacity);
    this.bag = new Int32Array(capacity * RESOURCE_COUNT);
    this.bagCount = new Int32Array(capacity);
    this.cooldown = new Int32Array(capacity);
    this.prospecting = new Uint8Array(capacity);
    this.hp = new Int32Array(capacity);
    this.maxHp = new Int32Array(capacity);
    this.strike = new Int32Array(capacity);
    this.speed = new Float64Array(capacity).fill(1);
    this.power = new Float64Array(capacity).fill(1);
    this.bagBonus = new Int32Array(capacity);
    this.blow = new Int32Array(capacity);
    this.units = new Int32Array(capacity);
    this.kills = new Int32Array(capacity);
  }

  spawn(x: number, y: number): number {
    if (this.count === this.capacity) return -1;
    const i = this.count++;
    this.hp[i] = this.maxHp[i] = DWARF_HP;
    this.x[i] = this.prevX[i] = x;
    this.y[i] = this.prevY[i] = y;
    this.state[i] = DwarfState.Idle;
    this.target[i] = -1;
    // Spread the first decisions over a few steps.
    this.cooldown[i] = i * 3;
    return i;
  }
}

/** Whether dwarf i still lives. */
export function alive(world: World, i: number): boolean {
  return world.dwarves.state[i] !== DwarfState.Dead;
}

/** Dwarves still alive. */
export function living(world: World): number {
  let n = 0;
  for (let i = 0; i < world.dwarves.count; i++) if (alive(world, i)) n++;
  return n;
}

/**
 * Hurts dwarf i: at no hit points it falls for good (its bag is lost);
 * badly hurt, it goes back to the camp to mend. The Heartstone wards its
 * carrier, and dwarves home after a recall are out of reach.
 */
export function hurtDwarf(world: World, i: number, damage: number): void {
  const { dwarves } = world;
  const state = dwarves.state[i];
  if (state === DwarfState.Dead || state === DwarfState.Home || i === world.heartCarrier || damage <= 0) return;
  const hp = (dwarves.hp[i] ?? 0) - damage;
  dwarves.hp[i] = hp;
  const x = dwarves.x[i] ?? 0;
  const y = dwarves.y[i] ?? 0;
  if (hp <= 0) {
    dwarves.hp[i] = 0;
    release(world, i);
    dwarves.bag.fill(0, i * RESOURCE_COUNT, (i + 1) * RESOURCE_COUNT);
    dwarves.bagCount[i] = 0;
    dwarves.state[i] = DwarfState.Dead;
    dwarves.prospecting[i] = 0;
    dwarves.vx[i] = 0;
    dwarves.vy[i] = 0;
    world.fallen.push(i);
    world.events.push(SimEvent.DwarfFell, x, y, i);
    return;
  }
  world.events.push(SimEvent.DwarfHurt, x, y, i);
  if (hp < WOUNDED * (dwarves.maxHp[i] ?? DWARF_HP) && (state === DwarfState.Idle || state === DwarfState.Walk || state === DwarfState.Mine)) {
    release(world, i);
    dwarves.state[i] = DwarfState.Return;
  }
}

/** Sends every dwarf back to the shaft for good (a recall). */
export function recallDwarves(world: World): void {
  const { dwarves } = world;
  for (let i = 0; i < dwarves.count; i++) {
    if (dwarves.state[i] === DwarfState.Home || dwarves.state[i] === DwarfState.Dead) continue;
    release(world, i);
    dwarves.state[i] = DwarfState.Return;
  }
}

/** Whether every dwarf is back at the shaft after a recall. */
export function allHome(world: World): boolean {
  const { dwarves } = world;
  for (let i = 0; i < dwarves.count; i++) if (dwarves.state[i] !== DwarfState.Home && dwarves.state[i] !== DwarfState.Dead) return false;
  return true;
}

/**
 * Tells off dwarves to guard or sends guards back to work until
 * world.guards stand guard: new guards are those nearest the camp (never
 * the Heartstone's carrier), released ones the last told off.
 */
function assignGuards(world: World): void {
  const { dwarves, flow } = world;
  let guards = 0;
  for (let i = 0; i < dwarves.count; i++) if (dwarves.state[i] === DwarfState.Guard) guards++;
  const wanted = world.guardsNow();
  while (guards < wanted) {
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < dwarves.count; i++) {
      const state = dwarves.state[i];
      if (state === DwarfState.Guard || state === DwarfState.Home || state === DwarfState.Dead || i === world.heartCarrier) continue;
      const d = flow.at(Math.floor(dwarves.x[i] ?? 0), Math.floor(dwarves.y[i] ?? 0));
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    if (best < 0) break;
    release(world, best);
    dwarves.state[best] = DwarfState.Guard;
    dwarves.prospecting[best] = 0;
    dwarves.cooldown[best] = 0;
    guards++;
  }
  for (let i = dwarves.count - 1; i >= 0 && guards > wanted; i--) {
    if (dwarves.state[i] !== DwarfState.Guard) continue;
    dwarves.state[i] = DwarfState.Idle;
    dwarves.cooldown[i] = 0;
    guards--;
  }
}

/**
 * Lets world.prospectors of the dwarves that are not guards prospect (as
 * many as there are): new ones the first in order, released ones the last.
 * The Heartstone's carrier stays a delver.
 */
function assignProspectors(world: World): void {
  const { dwarves } = world;
  const eligible = (i: number): boolean =>
    dwarves.state[i] !== DwarfState.Guard && dwarves.state[i] !== DwarfState.Home && dwarves.state[i] !== DwarfState.Dead && i !== world.heartCarrier;
  let prospectors = 0;
  for (let i = 0; i < dwarves.count; i++) {
    if (dwarves.prospecting[i] && !eligible(i)) dwarves.prospecting[i] = 0;
    if (dwarves.prospecting[i]) prospectors++;
  }
  for (let i = 0; i < dwarves.count && prospectors < world.prospectors; i++) {
    if (dwarves.prospecting[i] || !eligible(i)) continue;
    dwarves.prospecting[i] = 1;
    prospectors++;
  }
  for (let i = dwarves.count - 1; i >= 0 && prospectors > world.prospectors; i--) {
    if (!dwarves.prospecting[i]) continue;
    dwarves.prospecting[i] = 0;
    prospectors--;
  }
}

/** Advances every dwarf by one step, in index order (deterministic). */
export function updateDwarves(world: World): void {
  const { dwarves } = world;
  dwarves.prevX.set(dwarves.x.subarray(0, dwarves.count));
  dwarves.prevY.set(dwarves.y.subarray(0, dwarves.count));
  if (world.status === "running") {
    assignGuards(world);
    assignProspectors(world);
  }
  let post = 0;
  const mending = world.step % HEAL_EVERY === 0;
  for (let i = 0; i < dwarves.count; i++) {
    if (mending && (dwarves.hp[i] ?? 0) < (dwarves.maxHp[i] ?? 0) && alive(world, i) && nearCamp(world, i)) dwarves.hp[i] = (dwarves.hp[i] ?? 0) + 1;
    switch (dwarves.state[i]) {
      case DwarfState.Idle:
        idle(world, i);
        break;
      case DwarfState.Walk:
        walk(world, i);
        break;
      case DwarfState.Mine:
        mine(world, i);
        break;
      case DwarfState.Return:
        carryBack(world, i);
        break;
      case DwarfState.Guard:
        goToPost(world, i, post++);
        break;
    }
  }
}

/** Whether dwarf i is close enough to the shaft to mend. */
function nearCamp(world: World, i: number): boolean {
  const { dwarves } = world;
  return world.flow.at(Math.floor(dwarves.x[i] ?? 0), Math.floor(dwarves.y[i] ?? 0)) <= HEAL_DISTANCE;
}

/**
 * Delvers and prospectors strike back at the creature hunting them (any
 * enemy in reach with mods.militia) when ready. Call after enemies moved.
 */
export function delversStrike(world: World): void {
  const { dwarves, enemies, mods } = world;
  for (let i = 0; i < dwarves.count; i++) {
    const state = dwarves.state[i];
    if (state === DwarfState.Guard || state === DwarfState.Home || state === DwarfState.Dead) continue;
    const wait = dwarves.strike[i] ?? 0;
    if (wait > 0) {
      dwarves.strike[i] = wait - 1;
      continue;
    }
    const x = dwarves.x[i] ?? 0;
    const y = dwarves.y[i] ?? 0;
    const found = world.grid.query(x, y, DELVER_RANGE + 1, enemies.x, enemies.y, candidates);
    let best = -1;
    let bestDistance = DELVER_RANGE * DELVER_RANGE;
    for (let k = 0; k < found; k++) {
      const e = candidates[k] ?? 0;
      if (e >= enemies.count || (!mods.militia && enemies.target[e] !== i) || asleep(world, e)) continue;
      const dx = (enemies.x[e] ?? 0) - x;
      const dy = (enemies.y[e] ?? 0) - y;
      const d = dx * dx + dy * dy;
      if (d < bestDistance || (d === bestDistance && e < best)) {
        bestDistance = d;
        best = e;
      }
    }
    if (best < 0) continue;
    dwarves.strike[i] = DELVER_RELOAD;
    world.events.push(SimEvent.Strike, x, y, i);
    const blow = Math.max(1, Math.round((guardBlow(mods) + (dwarves.blow[i] ?? 0)) * DELVER_SHARE));
    if (damageEnemy(world, best, blow, Source.Delver)) dwarves.kills[i] = (dwarves.kills[i] ?? 0) + 1;
  }
}

/** Where guard number `k` stands. */
export function postOf(world: World, k: number): [number, number] {
  const [ox, oy] = GUARD_POSTS[k % GUARD_POSTS.length] ?? [0, 0];
  // A second ring stands a little further out.
  const ring = 1 + 0.4 * Math.floor(k / GUARD_POSTS.length);
  return [world.campX + 0.5 + ox * ring, world.campY + 0.5 + oy * ring];
}

/** Whether dwarf i is a guard standing at its post. */
export function atPost(world: World, i: number): boolean {
  const { dwarves } = world;
  return dwarves.state[i] === DwarfState.Guard && dwarves.x[i] === dwarves.prevX[i] && dwarves.y[i] === dwarves.prevY[i] && (dwarves.bagCount[i] ?? 0) === 0;
}

/** A guard heads for the camp along the flow field, banks its bag, then walks to its post. */
function goToPost(world: World, i: number, k: number): void {
  const { dwarves, flow } = world;
  const x = dwarves.x[i] ?? 0;
  const y = dwarves.y[i] ?? 0;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (flow.at(tx, ty) > DEPOSIT_DISTANCE) {
    const dir = flow.direction(tx, ty);
    if (dir >= 0) moveToward(world, i, tx + (FLOW_DX[dir] ?? 0) + 0.5, ty + (FLOW_DY[dir] ?? 0) + 0.5);
    return;
  }
  if ((dwarves.bagCount[i] ?? 0) > 0) deposit(world, i);
  const [px, py] = postOf(world, k);
  if (x !== px || y !== py) moveToward(world, i, px, py);
}

/** Damage of a guard's blow with the upgrades (never below 1). */
export function guardBlow(mods: Mods): number {
  return Math.max(1, GUARD_DAMAGE + mods.guardDamage);
}

/** Last Stand: blows and bolts count double while the camp is low. */
export const LAST_STAND = 0.5;
export function surge(world: World): number {
  return world.mods.lastStand && world.campHp < LAST_STAND * world.campMaxHp ? 2 : 1;
}

/** Units a dwarf's bag holds with the upgrades (never below 2). */
export function bagCapacity(mods: Mods): number {
  return Math.max(2, BAG_CAPACITY + mods.bagCapacity);
}

/** Every guard at its post strikes the nearest enemy in reach when ready. Call after enemies moved. */
export function guardsStrike(world: World): void {
  const { dwarves, enemies, mods } = world;
  const range = GUARD_RANGE + mods.guardRange;
  for (let i = 0; i < dwarves.count; i++) {
    if (dwarves.state[i] !== DwarfState.Guard) continue;
    const cooldown = dwarves.cooldown[i] ?? 0;
    if (cooldown > 0) {
      dwarves.cooldown[i] = cooldown - 1;
      continue;
    }
    if (!atPost(world, i)) continue;
    const x = dwarves.x[i] ?? 0;
    const y = dwarves.y[i] ?? 0;
    // The grid holds this step's positions from before moving; check the exact reach again.
    const found = world.grid.query(x, y, range + 1, enemies.x, enemies.y, candidates);
    let best = -1;
    let bestDistance = range * range;
    for (let k = 0; k < found; k++) {
      const e = candidates[k] ?? 0;
      if (e >= enemies.count) continue;
      const dx = (enemies.x[e] ?? 0) - x;
      const dy = (enemies.y[e] ?? 0) - y;
      const d = dx * dx + dy * dy;
      if (d < bestDistance || (d === bestDistance && e < best)) {
        bestDistance = d;
        best = e;
      }
    }
    if (best < 0) continue;
    // Face the foe (for drawing) and strike.
    dwarves.vx[i] = (enemies.x[best] ?? 0) - x;
    dwarves.cooldown[i] = Math.max(1, Math.round(GUARD_RELOAD * mods.guardReload));
    world.events.push(SimEvent.Strike, x, y, i);
    if (damageEnemy(world, best, Math.max(1, guardBlow(mods) + (dwarves.blow[i] ?? 0)) * surge(world), Source.Guard)) dwarves.kills[i] = (dwarves.kills[i] ?? 0) + 1;
  }
}

function idle(world: World, i: number): void {
  const { dwarves } = world;
  if ((dwarves.cooldown[i] ?? 0) > 0) {
    dwarves.cooldown[i] = (dwarves.cooldown[i] ?? 0) - 1;
    return;
  }
  // Hurt dwarves mend at the camp before they go out again.
  if ((dwarves.hp[i] ?? 0) < HEALED * (dwarves.maxHp[i] ?? 0) && nearCamp(world, i)) {
    dwarves.cooldown[i] = HEAL_EVERY;
    return;
  }
  if (chooseWork(world, i)) return;
  dwarves.cooldown[i] = IDLE_RETRY;
  // Nothing ordered dug in reach: back to the camp rather than wait out in the dark.
  if (world.orders && !nearCamp(world, i)) dwarves.state[i] = DwarfState.Return;
}

/** Picks and reserves the best rock face in reach. Returns false if none. */
export function chooseWork(world: World, i: number): boolean {
  const { dwarves, map, paths, reserved } = world;
  const w = map.width;
  const here = map.index(Math.floor(dwarves.x[i] ?? 0), Math.floor(dwarves.y[i] ?? 0));
  const { mods } = world;
  const speed = DWARF_SPEED * mods.dwarfSpeed * (dwarves.speed[i] ?? 1);
  const prospector = dwarves.prospecting[i] === 1;
  paths.search(here, SEARCH_COST + mods.searchCost);
  let bestScore = 0;
  let bestRock = -1;
  let bestSpot = -1;
  for (let k = 0; k < paths.orderCount; k++) {
    const spot = paths.order[k] ?? 0;
    const sx = spot % w;
    const sy = (spot - sx) / w;
    const walkSeconds = paths.costTo(spot) / 10 / speed;
    for (let f = 0; f < 4; f++) {
      const rx = sx + (FACE_X[f] ?? 0);
      const ry = sy + (FACE_Y[f] ?? 0);
      if (!map.inside(rx, ry)) continue;
      const rock = ry * w + rx;
      if ((reserved[rock] ?? -1) !== -1) continue;
      if (wallWanted(world, rock)) {
        // A wall to build next to this spot (never from the tile itself).
        if (rock === spot) continue;
        const buildSeconds = Math.max(0, hitPoints(Tile.Wall) - (world.building[rock] ?? 0)) / minePower(world, Tile.Rock, i) / 60;
        const score = WALL_VALUE / (walkSeconds + buildSeconds + 1);
        if (score > bestScore) {
          bestScore = score;
          bestRock = rock;
          bestSpot = spot;
        }
        continue;
      }
      if (!map.isMineable(rock)) continue;
      if (world.orders && world.marked[rock] !== 1) continue;
      const kind = map.kind[rock] ?? 0;
      // Prospectors leave the Heartstone where it is.
      if (kind === Tile.Heartstone && prospector) continue;
      const found = kind === Tile.Heartstone ? undefined : yieldOf(kind);
      if (!found && kind !== Tile.Heartstone) continue;
      const distance = world.campDistance(rx, ry);
      const units = kind === Tile.Vault ? 1 : unitsAt(kind, distance);
      const worth = prospector && kind === Tile.Rock ? PROSPECT_STONE : 1;
      const value = found ? found.value * units * worth : HEART_VALUE;
      // Under the player's orders, no pull of their own toward vaults or the Heartstone.
      const pull = world.orders ? 0 : prospector ? PROSPECT_VAULT * vaultPull(world, rx, ry) : vaultPull(world, rx, ry) + heartPull(world, rx, ry);
      const reward = value + EXPLORE_BONUS * distance + pull;
      const mineSeconds = (map.hp[rock] ?? 0) / minePower(world, map.kind[rock] ?? 0, i) / 60;
      const score = reward / (walkSeconds + mineSeconds + 1);
      // Strictly better only: ties keep the earlier (cheaper) candidate.
      if (score > bestScore) {
        bestScore = score;
        bestRock = rock;
        bestSpot = spot;
      }
    }
  }
  if (bestRock < 0) return false;
  const length = paths.path(bestSpot, dwarves.path.subarray(i * PATH_MAX, (i + 1) * PATH_MAX));
  if (length < 0) return false;
  reserved[bestRock] = i;
  dwarves.target[i] = bestRock;
  dwarves.pathLength[i] = length;
  dwarves.pathPos[i] = 0;
  dwarves.state[i] = length === 0 ? DwarfState.Mine : DwarfState.Walk;
  return true;
}

/** Extra score for digging toward the nearest unopened vault. */
function vaultPull(world: World, x: number, y: number): number {
  let nearest = VAULT_REACH * VAULT_REACH;
  for (const v of world.vaults) {
    if (world.map.kind[v] !== Tile.Vault) continue;
    const dx = (v % world.map.width) - x;
    const dy = Math.floor(v / world.map.width) - y;
    nearest = Math.min(nearest, dx * dx + dy * dy);
  }
  return VAULT_PULL * world.mods.vaultPull * (1 - Math.sqrt(nearest) / VAULT_REACH);
}

/** Extra score for digging toward the Heartstone while it still lies in the rock. */
function heartPull(world: World, x: number, y: number): number {
  const heart = world.heart;
  if (heart < 0 || world.map.kind[heart] !== Tile.Heartstone) return 0;
  const dx = (heart % world.map.width) - x;
  const dy = Math.floor(heart / world.map.width) - y;
  const closer = 1 - Math.sqrt(dx * dx + dy * dy) / world.heartDistance;
  return closer > 0 ? HEART_PULL * world.mods.heartPull * closer : 0;
}

/** Damage per step dwarf i (or a plain dwarf, without i) deals to a tile of this kind. */
export function minePower(world: World, kind: number, i = -1): number {
  const { mods } = world;
  return MINE_POWER * mods.minePower * (isOre(kind) ? mods.orePower : 1) * (i >= 0 ? (world.dwarves.power[i] ?? 1) : 1);
}

/** Moves dwarf i toward (tx, ty); returns true on arrival. */
function moveToward(world: World, i: number, tx: number, ty: number): boolean {
  const { dwarves } = world;
  const x = dwarves.x[i] ?? 0;
  const y = dwarves.y[i] ?? 0;
  const dx = tx - x;
  const dy = ty - y;
  const length = Math.sqrt(dx * dx + dy * dy);
  const speed = DWARF_SPEED * world.mods.dwarfSpeed * (dwarves.speed[i] ?? 1) * (i === world.heartCarrier ? world.mods.carrySpeed : 1) * wading(world, x, y);
  const step = speed * DT;
  if (length <= step) {
    dwarves.x[i] = tx;
    dwarves.y[i] = ty;
    if (length > 0) {
      dwarves.vx[i] = dx / DT;
      dwarves.vy[i] = dy / DT;
    }
    return true;
  }
  dwarves.vx[i] = (dx / length) * speed;
  dwarves.vy[i] = (dy / length) * speed;
  dwarves.x[i] = x + (dx / length) * step;
  dwarves.y[i] = y + (dy / length) * step;
  return false;
}

function release(world: World, i: number): void {
  const target = world.dwarves.target[i] ?? -1;
  if (target >= 0 && world.reserved[target] === i) world.reserved[target] = -1;
  world.dwarves.target[i] = -1;
}

/** Whether a wall is ordered on open tile `i` and the stone for it is banked. */
function wallWanted(world: World, i: number): boolean {
  return world.walls[i] === 1 && world.map.kind[i] === Tile.Floor && (world.stock[Resource.Stone] ?? 0) >= WALL_STONE;
}

/** Whether dwarf i's target is still worth working on: rock to break, or a wall to build. */
function workable(world: World, target: number): boolean {
  return target >= 0 && (world.map.isMineable(target) || wallWanted(world, target));
}

/**
 * Dwarf i builds on the wall at `target`: once it is done and nobody
 * stands in the way, the stone is paid and the tunnel is shut.
 */
function build(world: World, i: number, target: number): void {
  const { dwarves, enemies, map } = world;
  const tx = target % map.width;
  const ty = (target - tx) / map.width;
  dwarves.vx[i] = tx + 0.5 - (dwarves.x[i] ?? 0);
  dwarves.vy[i] = 0;
  const full = hitPoints(Tile.Wall);
  world.building[target] = Math.min(full, (world.building[target] ?? 0) + minePower(world, Tile.Rock, i));
  if ((world.building[target] ?? 0) < full) return;
  // Wait until the tile is clear: nobody is walled in.
  for (let e = 0; e < enemies.count; e++) if (Math.floor(enemies.x[e] ?? 0) === tx && Math.floor(enemies.y[e] ?? 0) === ty) return;
  for (let d = 0; d < dwarves.count; d++) {
    if (d !== i && alive(world, d) && Math.floor(dwarves.x[d] ?? 0) === tx && Math.floor(dwarves.y[d] ?? 0) === ty) return;
  }
  world.stock[Resource.Stone] = (world.stock[Resource.Stone] ?? 0) - WALL_STONE;
  map.set(tx, ty, Tile.Wall);
  world.walls[target] = 0;
  // The tunnel's old dig order does not tear the new wall down again.
  world.marked[target] = 0;
  world.building[target] = 0;
  world.events.push(SimEvent.WallBuilt, tx + 0.5, ty + 0.5);
  release(world, i);
  dwarves.state[i] = DwarfState.Idle;
}

function walk(world: World, i: number): void {
  const { dwarves, map } = world;
  const target = dwarves.target[i] ?? -1;
  if (!workable(world, target)) {
    release(world, i);
    dwarves.state[i] = DwarfState.Idle;
    return;
  }
  const pos = dwarves.pathPos[i] ?? 0;
  const tile = dwarves.path[i * PATH_MAX + pos] ?? 0;
  const tx = tile % map.width;
  const ty = (tile - tx) / map.width;
  // The way was shut (a cave-in): find other work.
  if (!map.isOpen(tx, ty)) {
    release(world, i);
    dwarves.state[i] = DwarfState.Idle;
    return;
  }
  if (moveToward(world, i, tx + 0.5, ty + 0.5)) {
    dwarves.pathPos[i] = pos + 1;
    if (pos + 1 >= (dwarves.pathLength[i] ?? 0)) dwarves.state[i] = DwarfState.Mine;
  }
}

function mine(world: World, i: number): void {
  const { dwarves, map } = world;
  const target = dwarves.target[i] ?? -1;
  if (!workable(world, target)) {
    release(world, i);
    dwarves.state[i] = DwarfState.Idle;
    return;
  }
  if (map.kind[target] === Tile.Floor) {
    build(world, i, target);
    return;
  }
  const tx = target % map.width;
  const ty = (target - tx) / map.width;
  // Face the rock (for drawing) without moving.
  dwarves.vx[i] = tx + 0.5 - (dwarves.x[i] ?? 0);
  dwarves.vy[i] = 0;
  const kind = map.kind[target] ?? 0;
  if (kind === Tile.Ember && (world.step + i) % SCORCH_EVERY === 0) {
    hurtDwarf(world, i, 1);
    if (dwarves.state[i] !== DwarfState.Mine) return;
  }
  if (!map.mine(tx, ty, minePower(world, kind, i))) return;
  release(world, i);
  world.events.push(SimEvent.Break, tx + 0.5, ty + 0.5, kind);
  world.minedTiles++;
  if (kind === Tile.Nest) {
    world.nestsCleared++;
    world.events.push(SimEvent.LairCleared, tx + 0.5, ty + 0.5);
  }
  if (kind === Tile.Heartstone) {
    // Off home with it, at once: the deep has noticed.
    world.heartCarrier = i;
    world.gainXp(HEART_XP * world.mods.xp);
    world.threat += HEART_THREAT * world.mods.threat;
    world.wakeTheDeep(tx + 0.5, ty + 0.5);
    dwarves.state[i] = DwarfState.Return;
    return;
  }
  collect(world, i, kind, tx, ty);
  afterBreak(world, kind, tx, ty);
  if (world.mods.echo > 0) echo(world, tx, ty);
  if (dwarves.state[i] !== DwarfState.Mine) return;
  // Chain mining: the break may run on into a neighbour of the same kind.
  if (world.mods.chainChance > 0) {
    for (let f = 0; f < 4; f++) {
      const nx = tx + (FACE_X[f] ?? 0);
      const ny = ty + (FACE_Y[f] ?? 0);
      if (!map.inside(nx, ny)) continue;
      const n = map.index(nx, ny);
      if (map.kind[n] !== kind || !map.isMineable(n) || (world.reserved[n] ?? -1) !== -1) continue;
      if (world.orders && world.marked[n] !== 1) continue;
      if (!world.rng.chance(world.mods.chainChance)) continue;
      map.mine(nx, ny, 0xffff);
      world.events.push(SimEvent.Break, nx + 0.5, ny + 0.5, kind);
      collect(world, i, kind, nx, ny);
      world.minedTiles++;
      afterBreak(world, kind, nx, ny);
      break;
    }
  }
  const capacity = Math.max(2, bagCapacity(world.mods) + (dwarves.bagBonus[i] ?? 0));
  dwarves.state[i] = (dwarves.bagCount[i] ?? 0) >= capacity ? DwarfState.Return : DwarfState.Idle;
}

/** Echoing Picks: a break cracks the rock round it (never vaults or the Heartstone). */
function echo(world: World, x: number, y: number): void {
  const { map } = world;
  for (let f = 0; f < 4; f++) {
    const nx = x + (FACE_X[f] ?? 0);
    const ny = y + (FACE_Y[f] ?? 0);
    if (!map.inside(nx, ny)) continue;
    const kind = map.kind[map.index(nx, ny)] ?? 0;
    if (kind === Tile.Vault || kind === Tile.Heartstone || !map.isMineable(map.index(nx, ny))) continue;
    // Cracked, never broken: some hit points always remain.
    const hp = map.hp[map.index(nx, ny)] ?? 0;
    map.mine(nx, ny, Math.min(hp - 1, hitPoints(kind) * world.mods.echo));
  }
}

/** Puts the yield of a broken tile of `kind` at (x, y) into dwarf i's bag. */
function collect(world: World, i: number, kind: number, x: number, y: number): void {
  const found = yieldOf(kind);
  if (!found) return;
  const { dwarves, mods, rng } = world;
  const distance = world.campDistance(x, y);
  if (distance > world.maxDepth) world.maxDepth = distance;
  // A vault holds exactly one scroll: no bonuses apply.
  let units = kind === Tile.Vault ? 1 : kind === Tile.Nest ? NEST_TROPHIES + Math.floor(distance / NEST_TROPHY_STEP) : unitsAt(kind, distance);
  if (isOre(kind) && kind !== Tile.Vault) units += mods.oreUnits;
  if (kind === Tile.Gold) units += mods.goldUnits;
  if (kind === Tile.Gem) units += mods.gemUnits;
  if (mods.guild > 0 && dwarves.prospecting[i] && isOre(kind) && kind !== Tile.Vault) units += mods.guild;
  if (mods.yield !== 1 && kind !== Tile.Vault) {
    const exact = units * mods.yield;
    units = Math.floor(exact);
    if (exact > units && rng.chance(exact - units)) units++;
  }
  if (mods.luckyChance > 0 && kind !== Tile.Vault && rng.chance(mods.luckyChance)) units *= 2;
  dwarves.bag[i * RESOURCE_COUNT + found.resource] = (dwarves.bag[i * RESOURCE_COUNT + found.resource] ?? 0) + units;
  dwarves.bagCount[i] = (dwarves.bagCount[i] ?? 0) + units;
  dwarves.units[i] = (dwarves.units[i] ?? 0) + units;
  world.unitsMined += units;
  world.gainXp(found.xp * mods.xp);
  if (!mods.stillness) world.threat += found.threat * mods.threat;
}

/** Banks dwarf i's bag at the camp, with the camp upgrades that feed on it. */
export function deposit(world: World, i: number): void {
  const { dwarves, mods } = world;
  const coal = dwarves.bag[i * RESOURCE_COUNT + Resource.Coal] ?? 0;
  const stone = dwarves.bag[i * RESOURCE_COUNT + Resource.Stone] ?? 0;
  const units = dwarves.bagCount[i] ?? 0;
  if (units > 0) world.events.push(SimEvent.Deposit, dwarves.x[i] ?? 0, dwarves.y[i] ?? 0, units);
  for (let r = 0; r < RESOURCE_COUNT; r++) {
    world.stock[r] = (world.stock[r] ?? 0) + (dwarves.bag[i * RESOURCE_COUNT + r] ?? 0);
    dwarves.bag[i * RESOURCE_COUNT + r] = 0;
  }
  dwarves.bagCount[i] = 0;
  if (mods.coalHeal > 0 && coal > 0) world.campHp = Math.min(world.campMaxHp, world.campHp + coal * mods.coalHeal);
  if (mods.stoneWalls) {
    world.stoneForWalls += stone;
    while (world.stoneForWalls >= STONE_PER_WALL) {
      world.stoneForWalls -= STONE_PER_WALL;
      world.campMaxHp++;
      world.campHp++;
    }
  }
}

function carryBack(world: World, i: number): void {
  const { dwarves, flow } = world;
  const x = dwarves.x[i] ?? 0;
  const y = dwarves.y[i] ?? 0;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (flow.at(tx, ty) <= DEPOSIT_DISTANCE) {
    deposit(world, i);
    if (i === world.heartCarrier) {
      world.win();
      return;
    }
    dwarves.state[i] = world.status === "recalling" ? DwarfState.Home : DwarfState.Idle;
    return;
  }
  const dir = flow.direction(tx, ty);
  if (dir < 0) {
    dwarves.state[i] = DwarfState.Idle;
    dwarves.cooldown[i] = IDLE_RETRY;
    return;
  }
  moveToward(world, i, tx + (FLOW_DX[dir] ?? 0) + 0.5, ty + (FLOW_DY[dir] ?? 0) + 0.5);
}
