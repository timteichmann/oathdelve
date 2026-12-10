// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Weapons: every dwarf carries one and uses it on its own. Melee weapons
// strike everything round the dwarf; ranged ones loose a bolt at the
// nearest enemy in sight. New weapons are new entries in WEAPONS. Killed
// enemies drop trophies and experience. Recent bolts and swings are kept
// in small rings for drawing.

import { alive, healDwarf } from "./band.ts";
import { ENEMY_KINDS } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { asleep } from "./lairs.ts";
import { Resource, RESOURCE_COUNT } from "./resources.ts";
import type { World } from "./world.ts";

export interface Weapon {
  readonly id: string;
  readonly kind: "melee" | "ranged";
  /** Damage per blow or bolt, steps between them, and reach (tiles: round the dwarf, or the range of a bolt). */
  readonly damage: number;
  readonly reload: number;
  readonly reach: number;
}

export const WEAPONS: readonly Weapon[] = [
  { id: "axe", kind: "melee", damage: 8, reload: 40, reach: 1.4 },
  { id: "crossbow", kind: "ranged", damage: 7, reload: 42, reach: 6 },
];

export function weaponIndex(id: string): number {
  const i = WEAPONS.findIndex((w) => w.id === id);
  return i < 0 ? 0 : i;
}

const RING = 32;
const CANDIDATES = 256;
/** Most extra damage gilded blows give. */
export const GILDED_MAX = 8;
/** How far (tiles) a ricochet flies, the share of the damage it keeps, and the most hops. */
export const RICOCHET_RANGE = 2.5;
export const RICOCHET_SHARE = 0.75;
export const RICOCHET_HOPS = 4;

/** Recent bolts and swings, for drawing. */
export class Volleys {
  readonly shotFromX = new Float64Array(RING);
  readonly shotFromY = new Float64Array(RING);
  readonly shotX = new Float64Array(RING);
  readonly shotY = new Float64Array(RING);
  readonly shotStep = new Int32Array(RING).fill(-1);
  shotNext = 0;
  /** Swings: where (the dwarf), how far they reach, and when. */
  readonly swingX = new Float64Array(RING);
  readonly swingY = new Float64Array(RING);
  readonly swingReach = new Float64Array(RING);
  readonly swingStep = new Int32Array(RING).fill(-1);
  swingNext = 0;
  readonly candidates = new Int32Array(CANDIDATES);
}

/** Reach of weapon w with the upgrades. */
export function reachOf(world: World, w: Weapon): number {
  return w.reach + (w.kind === "melee" ? world.mods.meleeReach : world.mods.rangedReach);
}

/** Damage of one blow of weapon w by dwarf i, with everything that adds to it. */
export function blowOf(world: World, i: number, w: Weapon): number {
  const { mods, band } = world;
  const flat = w.kind === "melee" ? mods.meleeDamage : mods.rangedDamage;
  const gilded = mods.gildedBolts > 0 ? Math.min(GILDED_MAX, Math.floor((world.stock[Resource.Gold] ?? 0) / mods.gildedBolts)) : 0;
  const low = mods.lastStand && (band.hp[i] ?? 0) < 0.5 * (band.maxHp[i] ?? 1) ? 2 : 1;
  return Math.max(1, Math.round((w.damage + flat + (band.blow[i] ?? 0) + gilded) * mods.damage * low));
}

/** Every living dwarf whose weapon is ready uses it. Call after enemies moved. */
export function updateWeapons(world: World): void {
  const { band, mods } = world;
  for (let i = 0; i < band.count; i++) {
    if (!alive(world, i)) continue;
    const wait = band.cooldown[i] ?? 0;
    if (wait > 0) {
      band.cooldown[i] = wait - 1;
      continue;
    }
    const w = WEAPONS[band.weapon[i] ?? 0] ?? WEAPONS[0];
    if (!w) continue;
    const used = w.kind === "melee" ? swing(world, i, w) : shoot(world, i, w);
    if (used) band.cooldown[i] = Math.max(8, Math.round(w.reload * mods.reload));
  }
}

/** A melee blow at everything awake in reach of dwarf i. Returns false (and waits) if nothing is. */
function swing(world: World, i: number, w: Weapon): boolean {
  const { band, enemies, volleys } = world;
  const x = band.x[i] ?? 0;
  const y = band.y[i] ?? 0;
  const reach = reachOf(world, w);
  const found = world.grid.query(x, y, reach + 0.5, enemies.x, enemies.y, volleys.candidates);
  // Highest index first, so a kill's swap-removal only moves enemies already struck.
  const hits: number[] = [];
  for (let k = 0; k < found; k++) {
    const e = volleys.candidates[k] ?? 0;
    if (e >= enemies.count || asleep(world, e)) continue;
    const dx = (enemies.x[e] ?? 0) - x;
    const dy = (enemies.y[e] ?? 0) - y;
    if (dx * dx + dy * dy <= reach * reach) hits.push(e);
  }
  if (hits.length === 0) return false;
  hits.sort((a, b) => b - a);
  const s = volleys.swingNext;
  volleys.swingNext = (s + 1) % RING;
  volleys.swingX[s] = x;
  volleys.swingY[s] = y;
  volleys.swingReach[s] = reach;
  volleys.swingStep[s] = world.step;
  world.events.push(SimEvent.Swing, x, y, i);
  // Face the first foe (for drawing).
  band.facing[i] = (enemies.x[hits[hits.length - 1] ?? 0] ?? 0) < x ? -1 : 1;
  const blow = blowOf(world, i, w);
  for (const e of hits) if (damageEnemy(world, e, blow)) credit(world, i);
  return true;
}

/** A bolt from dwarf i at the nearest awake enemy in range and sight. Returns false if there is none. */
function shoot(world: World, i: number, w: Weapon): boolean {
  const { band, enemies, volleys, mods } = world;
  const x = band.x[i] ?? 0;
  const y = band.y[i] ?? 0;
  const range = reachOf(world, w);
  const found = world.grid.query(x, y, range + 1, enemies.x, enemies.y, volleys.candidates);
  let best = -1;
  let bestDistance = range * range;
  for (let k = 0; k < found; k++) {
    const e = volleys.candidates[k] ?? 0;
    if (e >= enemies.count || asleep(world, e)) continue;
    const dx = (enemies.x[e] ?? 0) - x;
    const dy = (enemies.y[e] ?? 0) - y;
    const d = dx * dx + dy * dy;
    if ((d < bestDistance || (d === bestDistance && e < best)) && inSight(world, x, y, enemies.x[e] ?? 0, enemies.y[e] ?? 0)) {
      bestDistance = d;
      best = e;
    }
  }
  if (best < 0) return false;
  const tx = enemies.x[best] ?? 0;
  const ty = enemies.y[best] ?? 0;
  bolt(world, x, y, tx, ty);
  world.events.push(SimEvent.Shot, x, y, i);
  band.facing[i] = tx < x ? -1 : 1;
  const damage = blowOf(world, i, w);
  // Piercing bolts fly on through the enemies just behind the first, along the same line.
  const hits = [best];
  if (mods.pierce > 0) {
    const len = Math.sqrt(bestDistance) || 1;
    const ux = (tx - x) / len;
    const uy = (ty - y) / len;
    for (let k = 0; k < found && hits.length <= mods.pierce; k++) {
      const e = volleys.candidates[k] ?? 0;
      if (e === best || e >= enemies.count || asleep(world, e)) continue;
      const ex = (enemies.x[e] ?? 0) - x;
      const ey = (enemies.y[e] ?? 0) - y;
      const along = ex * ux + ey * uy;
      const off = Math.abs(ex * uy - ey * ux);
      if (along > len && along <= range && off < 0.4) hits.push(e);
    }
  }
  hits.sort((a, b) => b - a);
  for (const e of hits) {
    const ex = enemies.x[e] ?? 0;
    const ey = enemies.y[e] ?? 0;
    if (damageEnemy(world, e, damage)) {
      credit(world, i);
      if (mods.ricochet && e === best) ricochet(world, i, ex, ey, damage);
    }
  }
  return true;
}

/** Whether the line from (x0, y0) to (x1, y1) runs through open ground only. */
export function inSight(world: World, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.ceil(Math.sqrt(dx * dx + dy * dy) * 3);
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    if (!world.map.isOpen(Math.floor(x0 + dx * t), Math.floor(y0 + dy * t))) return false;
  }
  return true;
}

function bolt(world: World, x0: number, y0: number, x1: number, y1: number): void {
  const v = world.volleys;
  const s = v.shotNext;
  v.shotNext = (s + 1) % RING;
  v.shotFromX[s] = x0;
  v.shotFromY[s] = y0;
  v.shotX[s] = x1;
  v.shotY[s] = y1;
  v.shotStep[s] = world.step;
}

/** A bolt that killed flies on from (x, y) to the nearest enemy in reach, and on again while it kills. */
function ricochet(world: World, i: number, x: number, y: number, damage: number, hop = 1): void {
  const { enemies, volleys } = world;
  const found = world.grid.query(x, y, RICOCHET_RANGE + 1, enemies.x, enemies.y, volleys.candidates);
  let best = -1;
  let bestDistance = RICOCHET_RANGE * RICOCHET_RANGE;
  for (let k = 0; k < found; k++) {
    const e = volleys.candidates[k] ?? 0;
    if (e >= enemies.count || asleep(world, e)) continue;
    const dx = (enemies.x[e] ?? 0) - x;
    const dy = (enemies.y[e] ?? 0) - y;
    const d = dx * dx + dy * dy;
    if (d < bestDistance || (d === bestDistance && e < best)) {
      bestDistance = d;
      best = e;
    }
  }
  if (best < 0) return;
  const nx = enemies.x[best] ?? 0;
  const ny = enemies.y[best] ?? 0;
  bolt(world, x, y, nx, ny);
  const left = Math.max(1, Math.floor(damage * RICOCHET_SHARE));
  if (damageEnemy(world, best, left)) {
    credit(world, i);
    if (hop < RICOCHET_HOPS) ricochet(world, i, nx, ny, left, hop + 1);
  }
}

/** Dwarf i made a kill: it counts for its renown, and a vampire's blade mends it. */
function credit(world: World, i: number): void {
  world.band.kills[i] = (world.band.kills[i] ?? 0) + 1;
  if (world.mods.vampire > 0) healDwarf(world, i, world.mods.vampire);
}

/** Hurts enemy e; a kill drops its trophies and experience and removes it. Returns true on a kill. */
export function damageEnemy(world: World, e: number, damage: number): boolean {
  const { enemies } = world;
  const kind = enemies.kind[e] ?? 0;
  const def = ENEMY_KINDS[kind];
  // A shell takes the edge off every blow.
  const armor = def?.armor ?? 0;
  const dealt = armor > 0 ? Math.max(1, damage - armor) : damage;
  world.damageDealt += Math.min(enemies.hp[e] ?? 0, dealt);
  const hp = (enemies.hp[e] ?? 0) - dealt;
  enemies.hp[e] = hp;
  enemies.hitStep[e] = world.step;
  if (hp > 0) {
    world.events.push(SimEvent.Hit, enemies.x[e] ?? 0, enemies.y[e] ?? 0, kind);
    return false;
  }
  world.events.push(SimEvent.Kill, enemies.x[e] ?? 0, enemies.y[e] ?? 0, kind);
  world.stock[Resource.Trophy] = (world.stock[Resource.Trophy] ?? 0) + (def?.trophies ?? 0) + world.mods.trophyBonus;
  if (world.mods.killGold > 0) world.stock[Resource.Gold] = (world.stock[Resource.Gold] ?? 0) + world.mods.killGold;
  // A cutpurse caught drops what it snatched.
  for (let r = 0; r < RESOURCE_COUNT; r++) world.stock[r] = (world.stock[r] ?? 0) + (enemies.loot[e * RESOURCE_COUNT + r] ?? 0);
  world.gainXp((def?.xp ?? 1) * world.mods.xp);
  world.kills++;
  world.killsByKind[kind] = (world.killsByKind[kind] ?? 0) + 1;
  enemies.remove(e);
  return true;
}
