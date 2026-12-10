// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The hazards of the deeper biomes (see biomes.ts):
//
//   spore pockets  burst when broken: the rock round them falls open (a
//                  free tunnel, no loot), dwarves close by are hurt, and the
//                  bang stirs the deep
//   springs        flood the tunnels round them when broken: everyone
//                  wades slower there for the rest of the dive
//   ember veins    rich coal that scorches whoever mines it (dwarves.ts)
//   cave-ins       now and then a stretch of tunnel far from the camp falls
//                  in and fills with rubble
//
// Hazards are sown into solid rock when the mine is made, from the
// world's own random stream, after everything else.

import { BIOMES, biomeOf, hasHazard } from "./biomes.ts";
import { DwarfState, hurtDwarf } from "./dwarves.ts";
import { SimEvent } from "./events.ts";
import { UNREACHABLE } from "./flow.ts";
import { Tile, type TileKind } from "./tilemap.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

/** A spore pocket's burst: tiles from its centre it opens, tiles within which it hurts, the hurt, and its threat. */
export const SPORE_RADIUS = 1;
export const SPORE_REACH = 2;
export const SPORE_HURT = 8;
export const SPORE_THREAT = 25;
/** Tiles a spring floods at most, and how far from it. */
export const FLOOD_TILES = 30;
export const FLOOD_REACH = 5;
/** Speed in flooded tunnels, as a share. */
export const WADE = 0.6;
/** Cave-ins: the first after this many seconds, then one every CAVE_IN_EVERY; never closer to the camp than CAVE_IN_MIN tiles. */
export const CAVE_IN_FIRST = 60;
export const CAVE_IN_EVERY = 40;
export const CAVE_IN_MIN = 12;

/** How many of each hazard a mine gets: the biome's own, and half as many of those of the biomes above. */
const SOWN: Partial<Record<TileKind, { count: number; size: number; min: number; max: number }>> = {
  [Tile.Spore]: { count: 12, size: 1, min: 6, max: 30 },
  [Tile.Spring]: { count: 8, size: 1, min: 8, max: 30 },
  [Tile.Ember]: { count: 9, size: 4, min: 8, max: 34 },
};

/** Whether a tile kind may be blown open (by a charge or a burst): rock, ore, rubble and the hazards. */
export function breakable(kind: number): boolean {
  return (
    kind === Tile.Rock ||
    kind === Tile.Coal ||
    kind === Tile.Iron ||
    kind === Tile.Gold ||
    kind === Tile.Gem ||
    kind === Tile.Spore ||
    kind === Tile.Spring ||
    kind === Tile.Ember ||
    kind === Tile.Rubble
  );
}

/** Sows the mine's hazards into solid rock (biome by world.depth). */
export function sowHazards(world: World): void {
  const biome = biomeOf(world.depth);
  const { map, rng } = world;
  for (let b = 1; b <= biome; b++) {
    const hazard = BIOMES[b]?.hazard;
    if (hazard === undefined || hazard === "caveIns") continue;
    const sown = SOWN[hazard];
    if (!sown) continue;
    const count = b === biome ? sown.count : Math.ceil(sown.count / 2);
    let placed = 0;
    for (let tries = 0; tries < 2000 && placed < count; tries++) {
      let x = 2 + rng.int(map.width - 4);
      let y = 2 + rng.int(map.height - 4);
      const d = world.campDistance(x, y);
      if (d < sown.min || d > sown.max || map.kind[map.index(x, y)] !== Tile.Rock) continue;
      placed++;
      // Veins wander a few steps; single pockets stay put.
      for (let k = 0; k < sown.size; k++) {
        if (map.kind[map.index(x, y)] === Tile.Rock && world.campDistance(x, y) >= sown.min) map.set(x, y, hazard);
        const dir = rng.int(4);
        const nx = x + (dir === 0 ? 1 : dir === 1 ? -1 : 0);
        const ny = y + (dir === 2 ? 1 : dir === 3 ? -1 : 0);
        if (nx > 1 && ny > 1 && nx < map.width - 2 && ny < map.height - 2) {
          x = nx;
          y = ny;
        }
      }
    }
  }
}

/** What happens when a tile of `kind` at (x, y) has just been broken open. */
export function afterBreak(world: World, kind: number, x: number, y: number): void {
  if (kind === Tile.Spore) burst(world, x, y);
  else if (kind === Tile.Spring) flood(world, x, y);
}

/** A spore pocket bursts at (x, y). */
function burst(world: World, x: number, y: number): void {
  const { map, dwarves } = world;
  world.events.push(SimEvent.SporeBurst, x + 0.5, y + 0.5);
  world.threat += SPORE_THREAT * world.mods.threat;
  const chained: number[] = [];
  for (let dy = -SPORE_RADIUS; dy <= SPORE_RADIUS; dy++) {
    for (let dx = -SPORE_RADIUS; dx <= SPORE_RADIUS; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (!map.inside(nx, ny)) continue;
      const i = map.index(nx, ny);
      const k = map.kind[i] ?? 0;
      if (!breakable(k) || (world.reserved[i] ?? -1) >= 0) continue;
      map.mine(nx, ny, 0xffff);
      world.minedTiles++;
      if (k === Tile.Spore || k === Tile.Spring) chained.push(k, nx, ny);
    }
  }
  for (let i = 0; i < dwarves.count; i++) {
    const dx = (dwarves.x[i] ?? 0) - (x + 0.5);
    const dy = (dwarves.y[i] ?? 0) - (y + 0.5);
    if (dx * dx + dy * dy <= SPORE_REACH * SPORE_REACH) hurtDwarf(world, i, SPORE_HURT);
  }
  // Pockets next to it go off too.
  for (let k = 0; k < chained.length; k += 3) afterBreak(world, chained[k] ?? 0, chained[k + 1] ?? 0, chained[k + 2] ?? 0);
}

/** A spring breaks at (x, y) and floods the open tunnels round it. */
function flood(world: World, x: number, y: number): void {
  const { map, wet } = world;
  world.events.push(SimEvent.Flood, x + 0.5, y + 0.5);
  const start = map.index(x, y);
  const queue = [start];
  const seen = new Set<number>([start]);
  let flooded = 0;
  for (let q = 0; q < queue.length && flooded < FLOOD_TILES; q++) {
    const i = queue[q] ?? 0;
    const tx = i % map.width;
    const ty = (i - tx) / map.width;
    wet[i] = 1;
    flooded++;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = tx + dx;
      const ny = ty + dy;
      const n = map.index(nx, ny);
      if (seen.has(n) || !map.isOpen(nx, ny) || Math.abs(nx - x) > FLOOD_REACH || Math.abs(ny - y) > FLOOD_REACH) continue;
      seen.add(n);
      queue.push(n);
    }
  }
}

/** Speed factor for walking at (x, y): slower where the tunnels are flooded. */
export function wading(world: World, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return world.map.inside(tx, ty) && world.wet[ty * world.map.width + tx] === 1 ? WADE : 1;
}

/**
 * Cave-ins (in biomes that have them), checked every step: when one is
 * due, a 3x3 stretch of open tunnel far from the camp with nobody in it
 * fills with rubble, unless that would cut anyone off from the camp.
 */
export function caveIns(world: World): void {
  if (world.status !== "running" || !hasHazard(biomeOf(world.depth), "caveIns")) return;
  const seconds = world.step / STEPS_PER_SECOND;
  if (seconds < CAVE_IN_FIRST || world.step % (CAVE_IN_EVERY * STEPS_PER_SECOND) !== 0) return;
  const { map } = world;
  // Candidates: open tiles far enough out, in a stable order.
  const spots: number[] = [];
  for (let y = 2; y < map.height - 2; y++) {
    for (let x = 2; x < map.width - 2; x++) {
      if (map.kind[map.index(x, y)] === Tile.Floor && world.campDistance(x, y) >= CAVE_IN_MIN) spots.push(map.index(x, y));
    }
  }
  for (let tries = 0; tries < 8 && spots.length > 0; tries++) {
    const centre = spots[world.rng.int(spots.length)] ?? 0;
    if (collapse(world, centre % map.width, Math.floor(centre / map.width))) return;
  }
}

/** Fills the open tiles round (x, y) with rubble; undoes it and returns false if anyone is in the way or would be cut off. */
function collapse(world: World, x: number, y: number): boolean {
  const { map, dwarves, enemies } = world;
  const occupied = (tx: number, ty: number): boolean => {
    for (let i = 0; i < dwarves.count; i++) {
      if (dwarves.state[i] === DwarfState.Dead) continue;
      if (Math.abs(Math.floor(dwarves.x[i] ?? 0) - tx) <= 1 && Math.abs(Math.floor(dwarves.y[i] ?? 0) - ty) <= 1) return true;
    }
    for (let i = 0; i < enemies.count; i++) {
      if (Math.abs(Math.floor(enemies.x[i] ?? 0) - tx) <= 1 && Math.abs(Math.floor(enemies.y[i] ?? 0) - ty) <= 1) return true;
    }
    return false;
  };
  const filled: number[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!map.isOpen(tx, ty) || world.campDistance(tx, ty) < CAVE_IN_MIN || occupied(tx, ty)) continue;
      filled.push(map.index(tx, ty));
    }
  }
  if (filled.length < 3) return false;
  for (const i of filled) {
    map.set(i % map.width, Math.floor(i / map.width), Tile.Rubble);
    world.wet[i] = 0;
  }
  world.flow.update();
  // Nobody may be shut off from the camp.
  const cutOff = (px: number, py: number): boolean => world.flow.at(Math.floor(px), Math.floor(py)) === UNREACHABLE;
  let bad = false;
  for (let i = 0; i < dwarves.count && !bad; i++) if (dwarves.state[i] !== DwarfState.Dead && cutOff(dwarves.x[i] ?? 0, dwarves.y[i] ?? 0)) bad = true;
  for (let i = 0; i < enemies.count && !bad; i++) if (cutOff(enemies.x[i] ?? 0, enemies.y[i] ?? 0)) bad = true;
  if (bad) {
    for (const i of filled) map.set(i % map.width, Math.floor(i / map.width), Tile.Floor);
    world.flow.update();
    return false;
  }
  world.events.push(SimEvent.CaveIn, x + 0.5, y + 0.5);
  return true;
}
