// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The band: the dwarves the player steers through the mine. The leader
// goes where the player points; walking into rock digs it out (the
// others help when they are close). The rest follow in the leader's
// footsteps, a few paces apart, so the band threads through narrow
// tunnels like a string of beads. Every dwarf fights with its own weapon
// (see weapons.ts). A dwarf at 0 hit points falls (carried home wounded
// after the dive); when the leader falls the next takes the lead, and
// when all have fallen the dive is lost.

import { SimEvent } from "./events.ts";
import { afterBreak, wading } from "./hazards.ts";
import { isOre, Resource, RESOURCE_COUNT, unitsAt, yieldOf } from "./resources.ts";
import { hitPoints, Tile } from "./tilemap.ts";
import { weaponIndex } from "./weapons.ts";
import type { World } from "./world.ts";

/** A dwarf's hit points before traits and upgrades. */
export const DWARF_HP = 30;
/** Tiles per second. */
export const DWARF_SPEED = 2.4;
/** Damage to rock per step while digging (rock has 100 hit points). */
export const MINE_POWER = 5;
/** Extra digging per follower close behind the leader, as a share of the leader's. */
export const HELP = 0.25;
const HELP_REACH = 2;
/** The band's size limit without the tavern, and the most it can ever be. */
export const BAND_MAX = 5;
/** Half a dwarf's width (tiles): how close it gets to rock. */
const RADIUS = 0.3;
/** How far (tiles, from its middle) the leader reaches with its pick in the way it is pushing. */
const DIG_REACH = 0.75;
/**
 * Seen from above at an angle, a dwarf stands almost two tiles tall: it
 * keeps further back from rock above it (so its head does not hide the
 * rock) and reaches further up with its pick.
 */
const RADIUS_UP = 0.55;
const DIG_REACH_UP = 1.15;
/** Followers keep this far apart along the leader's trail (tiles), and catch up this much faster than the leader walks. */
const SPACING = 0.75;
const CATCH_UP = 1.3;
/** The trail: a point every TRAIL_STEP tiles the leader walks, the last TRAIL points. */
const TRAIL_STEP = 0.1;
const TRAIL = 256;
/** A follower this far (tiles) from its place for this many steps finds its way there at once. */
const LOST_FAR = 3;
const LOST_STEPS = 60;
/** Within this many tiles of the shaft the band mends, a hit point every MEND_EVERY steps. */
export const SHAFT_REACH = 3;
const MEND_EVERY = 20;
/** Experience and threat for breaking the Heartstone free. */
const HEART_XP = 30;
const HEART_THREAT = 25;
/** Trophies of a nest, and one more every NEST_TROPHY_STEP tiles out. */
const NEST_TROPHIES = 3;
const NEST_TROPHY_STEP = 8;

const FACE_X = [1, -1, 0, 0] as const;
const FACE_Y = [0, 0, 1, -1] as const;

export class Band {
  readonly capacity: number;
  count = 0;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly prevX: Float64Array;
  readonly prevY: Float64Array;
  /** Last movement, for animation; and which way the dwarf faces (-1 left, 1 right). */
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly facing: Int8Array;
  /** 1 while the dwarf lives (a slot past `count` or a fallen dwarf is 0). */
  readonly living: Uint8Array;
  readonly hp: Int32Array;
  readonly maxHp: Int32Array;
  /** Index into WEAPONS, and steps until it can be used again. */
  readonly weapon: Uint8Array;
  readonly cooldown: Int32Array;
  /** From traits, rank and the start's rolls: multipliers on walking speed and pick power, extra damage per blow. */
  readonly speed: Float64Array;
  readonly power: Float64Array;
  readonly blow: Int32Array;
  /** Step of the last hit taken (for the flash), steps a follower has been lost, units dug and kills (for renown). */
  readonly hitStep: Int32Array;
  readonly lost: Int32Array;
  readonly units: Int32Array;
  readonly kills: Int32Array;
  /** Whether the dwarf is digging right now (for drawing), and the tile. */
  readonly digging: Int32Array;
  /** The leader's footsteps: a ring of points, the newest at trailHead - 1. */
  readonly trailX = new Float64Array(TRAIL);
  readonly trailY = new Float64Array(TRAIL);
  trailHead = 0;
  trailLength = 0;

  constructor(capacity = BAND_MAX) {
    this.capacity = capacity;
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
    this.prevX = new Float64Array(capacity);
    this.prevY = new Float64Array(capacity);
    this.vx = new Float64Array(capacity);
    this.vy = new Float64Array(capacity);
    this.facing = new Int8Array(capacity).fill(1);
    this.living = new Uint8Array(capacity);
    this.hp = new Int32Array(capacity);
    this.maxHp = new Int32Array(capacity);
    this.weapon = new Uint8Array(capacity);
    this.cooldown = new Int32Array(capacity);
    this.speed = new Float64Array(capacity).fill(1);
    this.power = new Float64Array(capacity).fill(1);
    this.blow = new Int32Array(capacity);
    this.hitStep = new Int32Array(capacity).fill(-1000);
    this.lost = new Int32Array(capacity);
    this.units = new Int32Array(capacity);
    this.kills = new Int32Array(capacity);
    this.digging = new Int32Array(capacity).fill(-1);
  }

  /** Puts the trail's first point. */
  startTrail(x: number, y: number): void {
    this.trailX[0] = x;
    this.trailY[0] = y;
    this.trailHead = 1;
    this.trailLength = 1;
  }

  /** The trail point `back` points behind the newest (the oldest kept if the trail is shorter). */
  trailAt(back: number): [number, number] {
    const k = Math.min(back, this.trailLength - 1);
    const i = (this.trailHead - 1 - k + TRAIL * 2) % TRAIL;
    return [this.trailX[i] ?? 0, this.trailY[i] ?? 0];
  }

  private pushTrail(x: number, y: number): void {
    this.trailX[this.trailHead] = x;
    this.trailY[this.trailHead] = y;
    this.trailHead = (this.trailHead + 1) % TRAIL;
    this.trailLength = Math.min(TRAIL, this.trailLength + 1);
  }

  /** Records the leader at (x, y) if it has walked a trail step since the last point. */
  follow(x: number, y: number): void {
    const [lx, ly] = this.trailAt(0);
    const dx = x - lx;
    const dy = y - ly;
    if (dx * dx + dy * dy >= TRAIL_STEP * TRAIL_STEP) this.pushTrail(x, y);
  }
}

/** Whether dwarf i is alive and in the band. */
export function alive(world: World, i: number): boolean {
  return i >= 0 && i < world.band.count && world.band.living[i] === 1;
}

/** Living dwarves in the band. */
export function living(world: World): number {
  let n = 0;
  for (let i = 0; i < world.band.count; i++) if (world.band.living[i] === 1) n++;
  return n;
}

/**
 * Adds a dwarf to the band at (x, y) with the stats and weapon of crew
 * member `world.band.count` (traits, rank, the start's rolls); -1 if the
 * band is full. The first leads.
 */
export function joinBand(world: World, x: number, y: number): number {
  const { band } = world;
  if (band.count >= world.bandMax) return -1;
  const i = band.count++;
  const stats = world.crew[i];
  band.x[i] = band.prevX[i] = x;
  band.y[i] = band.prevY[i] = y;
  band.living[i] = 1;
  band.speed[i] = stats?.speed ?? 1;
  band.power[i] = stats?.power ?? 1;
  band.blow[i] = stats?.blow ?? 0;
  band.maxHp[i] = Math.max(5, DWARF_HP + (stats?.hp ?? 0) + world.mods.maxHp);
  band.hp[i] = band.maxHp[i] ?? 1;
  band.weapon[i] = weaponIndex(stats?.weapon ?? "axe");
  band.cooldown[i] = 0;
  if (i === 0) {
    world.leader = 0;
    band.startTrail(x, y);
  }
  return i;
}

/** Raises every dwarf's hit points (and its most) by `hp`, those who join later too, as a card that toughens the whole band does. */
export function toughen(world: World, hp: number): void {
  const { band } = world;
  world.mods.maxHp += hp;
  for (let i = 0; i < band.count; i++) {
    if (!alive(world, i)) continue;
    band.maxHp[i] = Math.max(5, (band.maxHp[i] ?? 0) + hp);
    band.hp[i] = Math.max(1, Math.min(band.maxHp[i] ?? 0, (band.hp[i] ?? 0) + hp));
  }
}

/** Mends dwarf i by `hp`, up to its most. */
export function healDwarf(world: World, i: number, hp: number): void {
  const { band } = world;
  if (!alive(world, i)) return;
  band.hp[i] = Math.min(band.maxHp[i] ?? 0, (band.hp[i] ?? 0) + hp);
}

/** Mends every living dwarf by `hp`. */
export function healBand(world: World, hp: number): void {
  for (let i = 0; i < world.band.count; i++) healDwarf(world, i, hp);
}

/** Hurts dwarf i (armour takes some off, at least 1 gets through); it falls at 0. */
export function hurtDwarf(world: World, i: number, damage: number): void {
  const { band } = world;
  if (!alive(world, i) || damage <= 0) return;
  const dealt = Math.max(1, Math.round(damage - world.mods.armor));
  band.hp[i] = (band.hp[i] ?? 0) - dealt;
  band.hitStep[i] = world.step;
  world.damageTaken += dealt;
  world.events.push(SimEvent.DwarfHurt, band.x[i] ?? 0, band.y[i] ?? 0, i);
  if ((band.hp[i] ?? 0) > 0) return;
  if (world.mods.secondWind > 0) {
    world.mods.secondWind--;
    band.hp[i] = Math.max(1, Math.round((band.maxHp[i] ?? 0) / 2));
    return;
  }
  band.hp[i] = 0;
  band.living[i] = 0;
  world.fallen.push(i);
  world.events.push(SimEvent.DwarfFell, band.x[i] ?? 0, band.y[i] ?? 0, i);
  if (i !== world.leader) return;
  // The next takes the lead, where it stands; the trail starts afresh from there.
  for (let j = 0; j < band.count; j++) {
    if (!alive(world, j)) continue;
    world.leader = j;
    band.startTrail(band.x[j] ?? 0, band.y[j] ?? 0);
    return;
  }
  world.leader = -1;
}

/** Whether (x, y) lies within reach of the shaft. */
export function atShaft(world: World, x: number, y: number): boolean {
  const dx = x - world.campX - 0.5;
  const dy = y - world.campY - 0.5;
  return dx * dx + dy * dy <= SHAFT_REACH * SHAFT_REACH;
}

/** The band's walking speed now (the leader's own, upgrades, the Heartstone's weight). */
export function bandSpeed(world: World): number {
  const lead = world.leader;
  return DWARF_SPEED * world.mods.speed * (world.band.speed[lead] ?? 1) * (world.heartTaken ? world.mods.carrySpeed : 1);
}

/** Moves the band one step: the leader as the player points (digging what it walks into), the rest after it. */
export function updateBand(world: World): void {
  const { band } = world;
  band.prevX.set(band.x.subarray(0, band.count));
  band.prevY.set(band.y.subarray(0, band.count));
  for (let i = 0; i < band.count; i++) band.digging[i] = -1;
  const lead = world.leader;
  if (lead < 0) return;
  steerLeader(world, lead);
  band.follow(band.x[lead] ?? 0, band.y[lead] ?? 0);
  let rank = 0;
  for (let i = 0; i < band.count; i++) {
    if (i === lead || !alive(world, i)) continue;
    rank++;
    followLeader(world, i, rank);
  }
  mend(world);
}

/** The leader walks where the player points; pushing into rock digs it. */
function steerLeader(world: World, i: number): void {
  const { band } = world;
  let ix = world.inputX / 64;
  let iy = world.inputY / 64;
  const len = Math.sqrt(ix * ix + iy * iy);
  if (len < 0.15) {
    band.vx[i] = 0;
    band.vy[i] = 0;
    return;
  }
  if (len > 1) {
    ix /= len;
    iy /= len;
  }
  const x = band.x[i] ?? 0;
  const y = band.y[i] ?? 0;
  const speed = bandSpeed(world) * wading(world, x, y);
  const dt = 1 / 60;
  const blockedX = slide(world, i, ix * speed * dt, 0);
  const blockedY = slide(world, i, 0, iy * speed * dt);
  band.vx[i] = ((band.x[i] ?? 0) - x) * 60;
  band.vy[i] = ((band.y[i] ?? 0) - y) * 60;
  if (ix !== 0) band.facing[i] = ix < 0 ? -1 : 1;
  // Pushing toward rock within reach digs it: straight ahead first, then the
  // stronger of the two sides of a diagonal push, then whatever blocked the step.
  const { map } = world;
  const nx = band.x[i] ?? 0;
  const ny = band.y[i] ?? 0;
  const here = map.index(Math.floor(nx), Math.floor(ny));
  const reach = (dx: number, dy: number): number => {
    const tx = Math.floor(nx + dx * DIG_REACH);
    const ty = Math.floor(ny + dy * (dy < 0 ? DIG_REACH_UP : DIG_REACH));
    return map.inside(tx, ty) ? map.index(tx, ty) : -1;
  };
  const sideX = ix !== 0 ? reach(Math.sign(ix), 0) : -1;
  const sideY = iy !== 0 ? reach(0, Math.sign(iy)) : -1;
  const order = [reach(ix, iy), ...(Math.abs(ix) >= Math.abs(iy) ? [sideX, sideY, blockedX, blockedY] : [sideY, sideX, blockedY, blockedX])];
  for (const tile of order) {
    if (tile >= 0 && tile !== here && map.isMineable(tile)) {
      dig(world, i, tile);
      return;
    }
  }
}

/**
 * Moves dwarf i by (dx, dy) (one of them 0), keeping RADIUS from rock.
 * Brushing a corner nudges it toward the tile's middle, so it slips into
 * tunnels. Returns the tile index that blocked it head-on, or -1.
 */
function slide(world: World, i: number, dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return -1;
  const { band, map } = world;
  const x = band.x[i] ?? 0;
  const y = band.y[i] ?? 0;
  const horizontal = dx !== 0;
  const d = horizontal ? dx : dy;
  const lead = (horizontal ? x : y) + d + Math.sign(d) * (!horizontal && d < 0 ? RADIUS_UP : RADIUS);
  const side = horizontal ? y : x;
  const probe = (along: number, across: number): boolean => (horizontal ? map.isOpen(Math.floor(along), Math.floor(across)) : map.isOpen(Math.floor(across), Math.floor(along)));
  const centre = probe(lead, side);
  const low = probe(lead, side - RADIUS * 0.8);
  const high = probe(lead, side + RADIUS * 0.8);
  if (centre && low && high) {
    if (horizontal) band.x[i] = x + dx;
    else band.y[i] = y + dy;
    return -1;
  }
  if (centre) {
    // A corner in the way: ease toward the middle of the row (or column).
    const mid = Math.floor(side) + 0.5;
    const nudge = Math.min(Math.abs(d), Math.abs(mid - side)) * Math.sign(mid - side);
    if (horizontal) band.y[i] = y + nudge;
    else band.x[i] = x + nudge;
    return -1;
  }
  return horizontal ? map.index(Math.floor(lead), Math.floor(side)) : map.index(Math.floor(side), Math.floor(lead));
}

/** Follower i (the rank-th behind the leader) walks to its place on the leader's trail. */
function followLeader(world: World, i: number, rank: number): void {
  const { band } = world;
  const [tx, ty] = band.trailAt(Math.round((rank * SPACING) / TRAIL_STEP));
  const x = band.x[i] ?? 0;
  const y = band.y[i] ?? 0;
  const dx = tx - x;
  const dy = ty - y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 0.05) {
    band.vx[i] = 0;
    band.vy[i] = 0;
    band.lost[i] = 0;
    return;
  }
  const step = Math.min(dist, (bandSpeed(world) * CATCH_UP * wading(world, x, y)) / 60);
  slide(world, i, (dx / dist) * step, 0);
  slide(world, i, 0, (dy / dist) * step);
  band.vx[i] = ((band.x[i] ?? 0) - x) * 60;
  band.vy[i] = ((band.y[i] ?? 0) - y) * 60;
  if (Math.abs(dx) > 0.02) band.facing[i] = dx < 0 ? -1 : 1;
  // Stuck far behind (round a corner the trail cut): straight to its place.
  band.lost[i] = dist > LOST_FAR ? (band.lost[i] ?? 0) + 1 : 0;
  if ((band.lost[i] ?? 0) >= LOST_STEPS) {
    band.x[i] = tx;
    band.y[i] = ty;
    band.lost[i] = 0;
  }
}

/** Mending: near the shaft, and from upgrades (Mending, ale and the like). */
function mend(world: World): void {
  const { band, mods } = world;
  const atRest = world.step % MEND_EVERY === 0;
  if (mods.regen > 0) world.regenAccumulator += mods.regen / 60;
  const regen = Math.floor(world.regenAccumulator);
  world.regenAccumulator -= regen;
  for (let i = 0; i < band.count; i++) {
    if (!alive(world, i)) continue;
    let hp = regen;
    if (atRest && atShaft(world, band.x[i] ?? 0, band.y[i] ?? 0)) hp++;
    if (hp > 0) healDwarf(world, i, hp);
  }
}

/** Pick power of dwarf i on a tile of `kind`, with the helpers close behind. */
export function digPower(world: World, i: number, kind: number): number {
  const { band, mods } = world;
  let helpers = 0;
  for (let j = 0; j < band.count; j++) {
    if (j === i || !alive(world, j)) continue;
    const dx = (band.x[j] ?? 0) - (band.x[i] ?? 0);
    const dy = (band.y[j] ?? 0) - (band.y[i] ?? 0);
    if (dx * dx + dy * dy <= HELP_REACH * HELP_REACH) helpers++;
  }
  return MINE_POWER * mods.minePower * (isOre(kind) ? mods.orePower : 1) * (band.power[i] ?? 1) * (1 + HELP * helpers);
}

/** Dwarf i hacks at `tile`; when it breaks, its loot goes to the band's stock. */
function dig(world: World, i: number, tile: number): void {
  const { map, band } = world;
  const tx = tile % map.width;
  const ty = (tile - tx) / map.width;
  const kind = map.kind[tile] ?? 0;
  band.digging[i] = tile;
  if (kind === Tile.Heartstone) world.heartStruck = world.step;
  if (kind === Tile.Ember && world.step % 30 === 0) hurtDwarf(world, i, 1);
  if (!map.mine(tx, ty, digPower(world, i, kind))) return;
  broke(world, i, kind, tx, ty);
  // Chain mining: the break may run on into a neighbour of the same kind.
  if (world.mods.chainChance > 0) {
    for (let f = 0; f < 4; f++) {
      const nx = tx + (FACE_X[f] ?? 0);
      const ny = ty + (FACE_Y[f] ?? 0);
      if (!map.inside(nx, ny) || map.kind[map.index(nx, ny)] !== kind || !map.isMineable(map.index(nx, ny))) continue;
      if (kind === Tile.Heartstone || kind === Tile.Nest || kind === Tile.Vault || !world.rng.chance(world.mods.chainChance)) continue;
      map.mine(nx, ny, 0xffff);
      broke(world, i, kind, nx, ny);
      break;
    }
  }
}

/** A tile of `kind` at (x, y) was broken by dwarf i. */
function broke(world: World, i: number, kind: number, x: number, y: number): void {
  world.events.push(SimEvent.Break, x + 0.5, y + 0.5, kind);
  world.minedTiles++;
  const distance = world.campDistance(x, y);
  if (distance > world.maxDepth) world.maxDepth = distance;
  if (kind === Tile.Heartstone) {
    world.heartTaken = true;
    world.gainXp(HEART_XP * world.mods.xp);
    world.threat += HEART_THREAT * world.mods.threat;
    world.wakeTheDeep(x + 0.5, y + 0.5);
    return;
  }
  if (kind === Tile.Nest) world.nestsCleared++;
  collect(world, i, kind, distance);
  afterBreak(world, kind, x, y);
  if (world.mods.echo > 0) echo(world, x, y);
}

/** Echoing Picks: a break cracks the rock round it (never vaults, nests or the Heartstone). */
function echo(world: World, x: number, y: number): void {
  const { map } = world;
  for (let f = 0; f < 4; f++) {
    const nx = x + (FACE_X[f] ?? 0);
    const ny = y + (FACE_Y[f] ?? 0);
    if (!map.inside(nx, ny)) continue;
    const n = map.index(nx, ny);
    const kind = map.kind[n] ?? 0;
    if (kind === Tile.Vault || kind === Tile.Heartstone || kind === Tile.Nest || !map.isMineable(n)) continue;
    const hp = map.hp[n] ?? 0;
    map.mine(nx, ny, Math.min(hp - 1, hitPoints(kind) * world.mods.echo));
  }
}

/** The yield of a broken tile of `kind`, `distance` tiles out, goes to the stock. */
function collect(world: World, i: number, kind: number, distance: number): void {
  const found = yieldOf(kind);
  if (!found) return;
  const { mods, rng } = world;
  // A vault holds exactly one scroll: no bonuses apply.
  let units = kind === Tile.Vault ? 1 : kind === Tile.Nest ? NEST_TROPHIES + Math.floor(distance / NEST_TROPHY_STEP) : unitsAt(kind, distance);
  if (isOre(kind) && kind !== Tile.Vault) units += mods.oreUnits;
  if (kind === Tile.Gold) units += mods.goldUnits;
  if (kind === Tile.Gem) units += mods.gemUnits;
  if (mods.yield !== 1 && kind !== Tile.Vault) {
    const exact = units * mods.yield;
    units = Math.floor(exact);
    if (exact > units && rng.chance(exact - units)) units++;
  }
  if (mods.luckyChance > 0 && kind !== Tile.Vault && rng.chance(mods.luckyChance)) units *= 2;
  world.stock[found.resource] = (world.stock[found.resource] ?? 0) + units;
  world.band.units[i] = (world.band.units[i] ?? 0) + units;
  world.unitsMined += units;
  world.gainXp(found.xp * mods.xp);
  if (!mods.stillness) world.threat += found.threat * mods.threat;
}

/** Units of loot the band carries, all resources but scrolls. */
export function carried(world: World): number {
  let n = 0;
  for (let r = 0; r < RESOURCE_COUNT; r++) if (r !== Resource.Scroll) n += world.stock[r] ?? 0;
  return n;
}
