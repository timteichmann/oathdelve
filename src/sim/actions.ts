// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What the player can do during a dive besides choosing cards and roles.
// None of it steers a dwarf directly; each costs something:
//
//   blast   a charge of banked coal opens a 3x3 patch of rock at once, but
//           the bang makes the deep restless (threat)
//   rally   the horn calls every dwarf to the camp for a while; long
//           cooldown, and nobody mines meanwhile
//   buy     banked loot buys the camp repairs, a barricade or another
//           ballista: safer now, less to bring home

import { MAX_BALLISTAS, MAX_TOWERS } from "./defense.ts";
import { SimEvent } from "./events.ts";
import { UNREACHABLE } from "./flow.ts";
import { afterBreak, breakable } from "./hazards.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

/**
 * Coal the first blasting charge costs (every further one costs half as
 * much again), the patch it opens (tiles from the centre), and the threat
 * of the bang.
 */
export const BLAST_COAL = 6;
export const BLAST_RADIUS = 1;
export const BLAST_THREAT = 60;

/** Prices rise with depth, as loot does: by this share per depth below the first. */
export const DEPTH_PRICE = 0.25;

function depthPrice(world: World): number {
  return 1 + DEPTH_PRICE * Math.max(0, world.depth - 1);
}

/** Coal the next blasting charge costs. */
export function blastCost(world: World): number {
  return Math.round(BLAST_COAL * depthPrice(world) * 1.5 ** world.blasts);
}

/** Seconds the rally lasts, and seconds from its start until the horn can sound again. */
export const RALLY_SECONDS = 25;
export const RALLY_COOLDOWN = 90;

export type ShopItem = "repair" | "barricade" | "ballista" | "tower" | "spikes";
export const SHOP_ITEMS: readonly ShopItem[] = ["repair", "barricade", "ballista", "tower", "spikes"];
/** Items bought for a spot in the mine (see place): a ballista on its own, and spikes in the floor. */
export type PlacedItem = "tower" | "spikes";
export function isPlaced(item: ShopItem): item is PlacedItem {
  return item === "tower" || item === "spikes";
}

/**
 * What each item costs the first time at the first depth (units of banked
 * resources); every purchase of it costs half as much again.
 */
const SHOP_BASE: Readonly<Record<ShopItem, Partial<Record<number, number>>>> = {
  repair: { [Resource.Stone]: 20 },
  barricade: { [Resource.Stone]: 30, [Resource.Iron]: 6 },
  ballista: { [Resource.Iron]: 15, [Resource.Gold]: 4 },
  tower: { [Resource.Stone]: 15, [Resource.Iron]: 8 },
  spikes: { [Resource.Stone]: 6, [Resource.Iron]: 2 },
};
/** Hit points a repair mends, and the barricade adds (and mends). */
export const REPAIR_HP = 25;
export const BARRICADE_HP = 20;


/**
 * Whether a charge may be set at tile (x, y): the dive is on, there is
 * coal for it, the tile is rock or ore, and the patch touches open ground
 * the dwarves can reach (a face of the mine, not somewhere deep in the rock).
 */
export function canBlast(world: World, x: number, y: number): boolean {
  if (world.status !== "running" || (world.stock[Resource.Coal] ?? 0) < blastCost(world)) return false;
  const { map, flow } = world;
  if (!map.inside(x, y) || !breakable(map.kind[map.index(x, y)] ?? 0)) return false;
  for (let dy = -BLAST_RADIUS - 1; dy <= BLAST_RADIUS + 1; dy++) {
    for (let dx = -BLAST_RADIUS - 1; dx <= BLAST_RADIUS + 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (map.inside(nx, ny) && map.kind[map.index(nx, ny)] === Tile.Floor && flow.at(nx, ny) !== UNREACHABLE) return true;
    }
  }
  return false;
}

/** Sets off a charge at (x, y): opens the rock and ore around it (their loot is lost in the rubble). Returns false if it may not. */
export function blast(world: World, x: number, y: number): boolean {
  if (!canBlast(world, x, y)) return false;
  const { map } = world;
  world.stock[Resource.Coal] = (world.stock[Resource.Coal] ?? 0) - blastCost(world);
  world.blasts++;
  for (let dy = -BLAST_RADIUS; dy <= BLAST_RADIUS; dy++) {
    for (let dx = -BLAST_RADIUS; dx <= BLAST_RADIUS; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      const kind = map.kind[map.index(nx, ny)] ?? 0;
      if (!map.inside(nx, ny) || !breakable(kind)) continue;
      map.mine(nx, ny, 0xffff);
      world.minedTiles++;
      // Pockets and springs go off as if mined, from a safe distance.
      afterBreak(world, kind, nx, ny);
    }
  }
  world.threat += BLAST_THREAT * world.mods.threat;
  world.events.push(SimEvent.Blast, x + 0.5, y + 0.5);
  return true;
}

/** Steps until the rally horn can sound again (0 = ready). */
export function rallyWait(world: World): number {
  return Math.max(0, world.rallyReady - world.step);
}

/** Whether the rally is on: every dwarf at the camp. */
export function rallying(world: World): boolean {
  return world.step < world.rallyUntil;
}

/** Sounds the rally horn. Returns false while it cannot. */
export function rally(world: World): boolean {
  if (world.status !== "running" || rallyWait(world) > 0) return false;
  world.rallyUntil = world.step + RALLY_SECONDS * STEPS_PER_SECOND;
  world.rallyReady = world.step + RALLY_COOLDOWN * STEPS_PER_SECOND;
  world.events.push(SimEvent.Rally, world.campX + 0.5, world.campY + 0.5);
  return true;
}

/** What `item` costs now, per resource (units). */
export function price(world: World, item: ShopItem): Partial<Record<number, number>> {
  const bought = world.bought[SHOP_ITEMS.indexOf(item)] ?? 0;
  const factor = depthPrice(world) * 1.5 ** bought;
  const out: Partial<Record<number, number>> = {};
  for (const [r, units] of Object.entries(SHOP_BASE[item])) out[Number(r)] = Math.round((units ?? 0) * factor);
  return out;
}

/** Whether `item` can be bought now: the dive is on, the stock covers it, and it would do something. */
export function canBuy(world: World, item: ShopItem): boolean {
  if (world.status !== "running") return false;
  if (item === "repair" && world.campHp >= world.campMaxHp) return false;
  if (item === "ballista" && world.mods.ballistas >= MAX_BALLISTAS) return false;
  for (const [r, units] of Object.entries(price(world, item))) if ((world.stock[Number(r)] ?? 0) < (units ?? 0)) return false;
  return true;
}

/**
 * Whether `item` may be placed at tile (x, y): it can be bought, the tile
 * is open ground the camp's tunnels reach, clear of the shaft, and holds
 * nothing placed yet (no more ballistas than MAX_TOWERS).
 */
export function canPlace(world: World, item: PlacedItem, x: number, y: number): boolean {
  if (!canBuy(world, item)) return false;
  const { map, flow } = world;
  if (!map.isOpen(x, y) || flow.at(x, y) === UNREACHABLE) return false;
  if (Math.abs(x - world.campX) <= 1 && Math.abs(y - world.campY) <= 1) return false;
  const i = map.index(x, y);
  if (world.towers.includes(i) || world.traps[i] === 1) return false;
  return item !== "tower" || world.towers.length < MAX_TOWERS;
}

/** Buys `item` and puts it at (x, y). Returns false if it may not. */
export function place(world: World, item: PlacedItem, x: number, y: number): boolean {
  if (!canPlace(world, item, x, y)) return false;
  pay(world, item);
  const i = world.map.index(x, y);
  if (item === "tower") world.towers.push(i);
  else world.traps[i] = 1;
  world.events.push(SimEvent.Bought, x + 0.5, y + 0.5, SHOP_ITEMS.indexOf(item));
  return true;
}

function pay(world: World, item: ShopItem): void {
  for (const [r, units] of Object.entries(price(world, item))) world.stock[Number(r)] = (world.stock[Number(r)] ?? 0) - (units ?? 0);
  const k = SHOP_ITEMS.indexOf(item);
  world.bought[k] = (world.bought[k] ?? 0) + 1;
}

/** Buys `item` with banked loot. Returns false if it cannot be bought (placed items go through place). */
export function buy(world: World, item: ShopItem): boolean {
  if (isPlaced(item) || !canBuy(world, item)) return false;
  pay(world, item);
  const k = SHOP_ITEMS.indexOf(item);
  if (item === "repair") world.campHp = Math.min(world.campMaxHp, world.campHp + REPAIR_HP);
  if (item === "barricade") {
    world.campMaxHp += BARRICADE_HP;
    world.campHp = Math.min(world.campMaxHp, world.campHp + BARRICADE_HP);
  }
  if (item === "ballista") world.mods.ballistas += 1;
  world.events.push(SimEvent.Bought, world.campX + 0.5, world.campY + 0.5, k);
  return true;
}
