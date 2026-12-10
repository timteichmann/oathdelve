// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The camp's defence: ballistas around the shaft that shoot the nearest
// enemy in range. Killed enemies drop trophies, banked at the camp straight
// away. Recent shots are kept in a small ring for drawing.

import { ENEMY_KINDS } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { asleep } from "./lairs.ts";
import type { Mods } from "./mods.ts";
import { Resource, RESOURCE_COUNT } from "./resources.ts";
import { surge } from "./dwarves.ts";
import type { World } from "./world.ts";

/** Range in tiles, steps between shots, damage per hit. */
export const BALLISTA_RANGE = 6;
export const BALLISTA_RELOAD = 40;
export const BALLISTA_DAMAGE = 6;

const SHOT_RING = 32;
const CANDIDATES = 256;
export const MAX_BALLISTAS = 4;
/** Ballistas the player may place out in the mine. */
export const MAX_TOWERS = 8;
/** Spikes: damage to every enemy on them, every this many steps. */
export const SPIKE_DAMAGE = 3;
export const SPIKE_EVERY = 30;
const SPLASH_RADIUS = 1;

/** Where the ballistas stand, in tiles from the shaft's centre. */
export const BALLISTA_SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [-2, -1],
  [2, -1],
  [0, 2],
];

export class Defense {
  /** Steps until each ballista can shoot again. */
  readonly cooldowns = new Int32Array(MAX_BALLISTAS + MAX_TOWERS);
  /** Recent shots: from where, at which position, and when; newest at `shotNext - 1`. */
  readonly shotFromX = new Float64Array(SHOT_RING);
  readonly shotFromY = new Float64Array(SHOT_RING);
  readonly shotX = new Float64Array(SHOT_RING);
  readonly shotY = new Float64Array(SHOT_RING);
  readonly shotStep = new Int32Array(SHOT_RING).fill(-1);
  shotNext = 0;
  /** Scratch buffer for grid queries. */
  readonly candidates = new Int32Array(CANDIDATES);
}

/** Ballista reach in tiles with the upgrades (never below 2). */
export function ballistaRange(mods: Mods): number {
  return Math.max(2, BALLISTA_RANGE + mods.ballistaRange);
}

/** Damage of one bolt with the upgrades (never below 1). */
export function boltDamage(mods: Mods): number {
  return Math.max(1, BALLISTA_DAMAGE + mods.ballistaDamage);
}

/** Ballistas at the camp, then those placed out in the mine. */
export function ballistaCount(world: World): number {
  return Math.min(MAX_BALLISTAS, world.mods.ballistas) + world.towers.length;
}

/** Where ballista b stands (tiles): a spot at the camp, or the middle of its tile out in the mine. */
export function ballistaAt(world: World, b: number): [number, number] {
  const atCamp = Math.min(MAX_BALLISTAS, world.mods.ballistas);
  if (b < atCamp) {
    const [ox, oy] = BALLISTA_SPOTS[b] ?? [0, 0];
    return [world.campX + 0.5 + ox, world.campY + 0.5 + oy];
  }
  const tile = world.towers[b - atCamp] ?? 0;
  const tx = tile % world.map.width;
  return [tx + 0.5, (tile - tx) / world.map.width + 0.5];
}

/** Every reloaded ballista fires at the nearest enemy in range, and spikes bite. Call after enemies moved. */
export function updateDefense(world: World): void {
  const count = ballistaCount(world);
  for (let b = 0; b < count; b++) {
    const [x, y] = ballistaAt(world, b);
    fire(world, b, x, y);
  }
  if (world.step % SPIKE_EVERY !== 0) return;
  const { enemies, map } = world;
  // From the highest index down, so a kill's swap-removal moves only enemies already done.
  for (let e = enemies.count - 1; e >= 0; e--) {
    const tile = map.index(Math.floor(enemies.x[e] ?? 0), Math.floor(enemies.y[e] ?? 0));
    if (world.traps[tile] === 1) damageEnemy(world, e, SPIKE_DAMAGE, Source.Spikes);
  }
}

function fire(world: World, b: number, x: number, y: number): void {
  const { defense, enemies, mods } = world;
  const cooldown = defense.cooldowns[b] ?? 0;
  if (cooldown > 0) {
    defense.cooldowns[b] = cooldown - 1;
    return;
  }
  const range = ballistaRange(mods);
  // The grid holds this step's positions from before moving; check the
  // exact range again with the current ones.
  const found = world.grid.query(x, y, range + 1, enemies.x, enemies.y, defense.candidates);
  let best = -1;
  let bestDistance = range * range;
  for (let k = 0; k < found; k++) {
    const i = defense.candidates[k] ?? 0;
    // Sleepers lie behind rock, out of a bolt's way.
    if (i >= enemies.count || asleep(world, i)) continue;
    const dx = (enemies.x[i] ?? 0) - x;
    const dy = (enemies.y[i] ?? 0) - y;
    const d = dx * dx + dy * dy;
    if (d < bestDistance || (d === bestDistance && i < best)) {
      bestDistance = d;
      best = i;
    }
  }
  if (best < 0) return;
  defense.cooldowns[b] = Math.max(1, Math.round(BALLISTA_RELOAD * mods.ballistaReload));
  const s = defense.shotNext;
  defense.shotNext = (s + 1) % SHOT_RING;
  defense.shotFromX[s] = x;
  defense.shotFromY[s] = y;
  defense.shotX[s] = enemies.x[best] ?? 0;
  defense.shotY[s] = enemies.y[best] ?? 0;
  defense.shotStep[s] = world.step;
  world.events.push(SimEvent.Shot, x, y, b);
  const damage = boltNow(world);
  const tx = enemies.x[best] ?? 0;
  const ty = enemies.y[best] ?? 0;
  if (mods.splash <= 0) {
    if (damageEnemy(world, best, damage) && mods.ricochet) ricochet(world, tx, ty, damage);
    return;
  }
  // Splash: enemies next to the target take a share. Damage from the
  // highest index down, so removals do not move enemies still to be hit.
  const near = world.grid.query(tx, ty, SPLASH_RADIUS + 0.5, enemies.x, enemies.y, defense.candidates);
  const hits: number[] = [best];
  for (let k = 0; k < near; k++) {
    const j = defense.candidates[k] ?? 0;
    if (j === best || j >= enemies.count || asleep(world, j)) continue;
    const dx = (enemies.x[j] ?? 0) - tx;
    const dy = (enemies.y[j] ?? 0) - ty;
    if (dx * dx + dy * dy <= SPLASH_RADIUS * SPLASH_RADIUS) hits.push(j);
  }
  hits.sort((a, b) => b - a);
  const splashDamage = Math.max(1, Math.floor(damage * mods.splash));
  let killed = false;
  for (const j of hits) {
    const dead = damageEnemy(world, j, j === best ? damage : splashDamage);
    if (j === best) killed = dead;
  }
  if (killed && mods.ricochet) ricochet(world, tx, ty, damage);
}

/** Damage of a bolt right now: with gilded bolts (gold banked) and a last stand. */
export function boltNow(world: World): number {
  const { mods } = world;
  const gilded = mods.gildedBolts > 0 ? Math.min(GILDED_MAX, Math.floor((world.stock[Resource.Gold] ?? 0) / mods.gildedBolts)) : 0;
  return (boltDamage(mods) + gilded) * surge(world);
}

/** Most extra damage gilded bolts give. */
export const GILDED_MAX = 8;
/** How far (tiles) a ricochet flies, and the share of the bolt's damage it keeps. */
export const RICOCHET_RANGE = 2.5;
export const RICOCHET_SHARE = 0.75;
/** Most times one bolt flies on. */
export const RICOCHET_HOPS = 4;

/** A bolt that killed flies on from (x, y) to the nearest enemy in reach, and on again while it kills. */
function ricochet(world: World, x: number, y: number, damage: number, hop = 1): void {
  const { defense, enemies } = world;
  const found = world.grid.query(x, y, RICOCHET_RANGE + 1, enemies.x, enemies.y, defense.candidates);
  let best = -1;
  let bestDistance = RICOCHET_RANGE * RICOCHET_RANGE;
  for (let k = 0; k < found; k++) {
    const i = defense.candidates[k] ?? 0;
    if (i >= enemies.count || asleep(world, i)) continue;
    const dx = (enemies.x[i] ?? 0) - x;
    const dy = (enemies.y[i] ?? 0) - y;
    const d = dx * dx + dy * dy;
    if (d < bestDistance || (d === bestDistance && i < best)) {
      bestDistance = d;
      best = i;
    }
  }
  if (best < 0) return;
  const s = defense.shotNext;
  defense.shotNext = (s + 1) % SHOT_RING;
  defense.shotFromX[s] = x;
  defense.shotFromY[s] = y;
  defense.shotX[s] = enemies.x[best] ?? 0;
  defense.shotY[s] = enemies.y[best] ?? 0;
  defense.shotStep[s] = world.step;
  const nx = enemies.x[best] ?? 0;
  const ny = enemies.y[best] ?? 0;
  const left = Math.max(1, Math.floor(damage * RICOCHET_SHARE));
  if (damageEnemy(world, best, left) && hop < RICOCHET_HOPS) ricochet(world, nx, ny, left, hop + 1);
}

/** Who dealt damage, for the dive's tale (World.damageBy). */
export const Source = { Bolt: 0, Guard: 1, Delver: 2, Spikes: 3 } as const;
export type Source = (typeof Source)[keyof typeof Source];

/** Hurts enemy i; a kill drops its trophies and removes it. Returns true on a kill. */
export function damageEnemy(world: World, i: number, damage: number, source: Source = Source.Bolt): boolean {
  const { enemies } = world;
  const kind = enemies.kind[i] ?? 0;
  // A shell takes the edge off every blow.
  const armor = ENEMY_KINDS[kind]?.armor ?? 0;
  const dealt = Math.min(enemies.hp[i] ?? 0, armor > 0 ? Math.max(1, damage - armor) : damage);
  world.damageBy[source] = (world.damageBy[source] ?? 0) + dealt;
  const hp = (enemies.hp[i] ?? 0) - (armor > 0 ? Math.max(1, damage - armor) : damage);
  enemies.hp[i] = hp;
  enemies.hitStep[i] = world.step;
  if (hp > 0) {
    world.events.push(SimEvent.Hit, enemies.x[i] ?? 0, enemies.y[i] ?? 0, kind);
    return false;
  }
  world.events.push(SimEvent.Kill, enemies.x[i] ?? 0, enemies.y[i] ?? 0, kind);
  const trophies = (ENEMY_KINDS[kind]?.trophies ?? 0) + world.mods.trophyBonus;
  world.stock[Resource.Trophy] = (world.stock[Resource.Trophy] ?? 0) + trophies;
  if (world.mods.trophyWalls > 0) {
    // Trophy Walls: skulls on the palisade.
    world.trophiesForWalls += trophies;
    while (world.trophiesForWalls >= world.mods.trophyWalls) {
      world.trophiesForWalls -= world.mods.trophyWalls;
      world.campMaxHp++;
      world.campHp++;
    }
  }
  if (world.mods.killGold > 0) world.stock[Resource.Gold] = (world.stock[Resource.Gold] ?? 0) + world.mods.killGold;
  // A cutpurse caught drops what it stole; it finds its way to the camp.
  for (let r = 0; r < RESOURCE_COUNT; r++) world.stock[r] = (world.stock[r] ?? 0) + (enemies.loot[i * RESOURCE_COUNT + r] ?? 0);
  world.kills++;
  world.killsByKind[kind] = (world.killsByKind[kind] ?? 0) + 1;
  enemies.remove(i);
  return true;
}
