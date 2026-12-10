// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Lairs: sealed caves in the rock where the deep's creatures sleep. Their
// glowing eyes can be seen through the dark, so the player knows what a
// tunnel will break into. Once a tunnel opens a lair, its sleepers find
// the way to the camp along the tunnels the dwarves dug, and the nest in
// its middle keeps breeding more until it is dealt with: walled off (a
// sealed lair breeds no more until it is opened again) or cleared (its
// nest dug out, for trophies). The richest ore lies round lairs: more
// loot means more breaches. And the Heartstone is set in the wall of a
// lair of its own, so breaking it free always breaks that lair open and
// the carry home is a chase down the dwarves' own tunnel.

import { creatureShares } from "./biomes.ts";
import { Enemy, ENEMY_KINDS } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { UNREACHABLE } from "./flow.ts";
import { ORE_TIERS } from "./generate.ts";
import { Tile, type TileKind } from "./tilemap.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

export interface Lair {
  /** The lair's middle (tile), where its nest is. */
  readonly x: number;
  readonly y: number;
  /** Its open tiles (indices), round the nest. */
  readonly tiles: readonly number[];
  /** Whether a tunnel from the camp reaches it now, and the step the next creature hatches. */
  open: boolean;
  brood: number;
}

/** Whether a lair's nest still stands (else it is cleared and breeds no more). */
export function nestStands(world: World, lair: Lair): boolean {
  return world.map.kind[world.map.index(lair.x, lair.y)] === Tile.Nest;
}

/** Lairs per mine at the first depth (one more every DEPTHS_PER_LAIR depths), plus the Heartstone's guard. */
export const LAIRS = 7;
const DEPTHS_PER_LAIR = 3;
/** How far from the camp lairs lie (tiles): the nearest, and the farthest. */
export const LAIR_NEAR = 8;
export const LAIR_FAR = 36;
/** Rock kept between a lair and any other open ground (tiles), so only digging opens it. */
const LAIR_MARGIN = 2;
/** The Heartstone's guard: its middle this far from the Heartstone (so the Heartstone is in its wall), its size, and how many more sleep in it. */
const GUARD_OFFSET = 2;
const GUARD_RADIUS = 2;
const GUARD_SLEEPERS = 3;
/** Sleepers per lair: a few, and one more every SLEEPERS_PER tiles out. */
const SLEEPERS = 2;
const SLEEPERS_PER = 8;
/** Seconds after a breach before the first new creature hatches, and between hatchings. */
const BROOD_FIRST = 8;
export const BROOD_SECONDS = 10;
/** Chance per rock tile in the ring round a lair to be ore, and how much further out it counts (richer). */
const RING_ORE = 0.4;
const RING_RICHER = 10;
/** Threat a breach raises: the deep hears it. */
const BREACH_THREAT = 20;
/** Steps between looks for breaches. */
const CHECK_EVERY = 6;

const RING_X = [1, -1, 0, 0] as const;
const RING_Y = [0, 0, 1, -1] as const;

/** Lairs in a mine at `depth`, not counting the Heartstone's guard. */
export function lairsAt(depth: number): number {
  return LAIRS + Math.floor((depth - 1) / DEPTHS_PER_LAIR);
}

/**
 * Carves `count` lairs into the rock, spread from near the camp to far
 * out, and one by the Heartstone; seeds richer ore round each and lays
 * the sleepers in. Call after the Heartstone and vaults are placed.
 */
export function placeLairs(world: World, count: number): void {
  const { map, rng } = world;
  const lairs: Lair[] = [];
  /** Whether a lair fits there, solid rock all round (the Heartstone allowed only for its guard). */
  const free = (cx: number, cy: number, rx: number, ry: number, guard = false): boolean => {
    for (let y = cy - ry - LAIR_MARGIN; y <= cy + ry + LAIR_MARGIN; y++) {
      for (let x = cx - rx - LAIR_MARGIN; x <= cx + rx + LAIR_MARGIN; x++) {
        if (x < 2 || y < 2 || x >= map.width - 2 || y >= map.height - 2) return false;
        const k = map.kind[map.index(x, y)];
        if (k === Tile.Heartstone && guard) continue;
        if (k === Tile.Floor || k === Tile.Heartstone || k === Tile.Vault || k === Tile.Bedrock || k === Tile.Nest) return false;
      }
    }
    return true;
  };
  /** Whether a lair of `radius` fits at (cx, cy) with one tile of rock round it, the Heartstone allowed. */
  const freeTight = (cx: number, cy: number, radius: number): boolean => {
    for (let y = cy - radius - 1; y <= cy + radius + 1; y++) {
      for (let x = cx - radius - 1; x <= cx + radius + 1; x++) {
        if (x < 2 || y < 2 || x >= map.width - 2 || y >= map.height - 2) return false;
        const k = map.kind[map.index(x, y)];
        if (k === Tile.Floor || k === Tile.Bedrock || k === Tile.Nest) return false;
      }
    }
    return true;
  };
  const carve = (cx: number, cy: number, rx: number, ry: number): void => {
    const tiles: number[] = [];
    for (let y = cy - ry; y <= cy + ry; y++) {
      for (let x = cx - rx; x <= cx + rx; x++) {
        const dx = (x - cx) / (rx + 0.5);
        const dy = (y - cy) / (ry + 0.5);
        const kind = map.kind[map.index(x, y)];
        // Never over the Heartstone or a vault (a guard squeezed in may reach them).
        if (dx * dx + dy * dy > 1 || kind === Tile.Heartstone || kind === Tile.Vault) continue;
        if (x === cx && y === cy) {
          map.set(x, y, Tile.Nest);
          continue;
        }
        map.set(x, y, Tile.Floor);
        tiles.push(map.index(x, y));
      }
    }
    lairs.push({ x: cx, y: cy, tiles, open: false, brood: 0 });
  };
  const tryLair = (pick: () => [number, number]): boolean => {
    for (let tries = 0; tries < 300; tries++) {
      const [cx, cy] = pick();
      const rx = 2 + rng.int(2);
      const ry = 2 + rng.int(2);
      if (!free(cx, cy, rx, ry)) continue;
      carve(cx, cy, rx, ry);
      return true;
    }
    return false;
  };
  // The Heartstone's guard first, so it always fits: beside the Heartstone
  // on one side, the Heartstone in its wall.
  let guard: Lair | undefined;
  if (world.heart >= 0) {
    const hx = world.heart % map.width;
    const hy = Math.floor(world.heart / map.width);
    const start = rng.int(4);
    // Full size where it fits, else smaller, else wherever it stays on the map.
    for (let pass = 0; pass < 3 && !guard; pass++) {
      const radius = pass === 0 ? GUARD_RADIUS : 1;
      for (let k = 0; k < 4 && !guard; k++) {
        const d = (start + k) % 4;
        const cx = hx + (RING_X[d] ?? 0) * (pass === 0 ? GUARD_OFFSET : 2);
        const cy = hy + (RING_Y[d] ?? 0) * (pass === 0 ? GUARD_OFFSET : 2);
        // The last try asks for less rock round it, but never touches open ground.
        const fits = pass < 2 ? free(cx, cy, radius, radius, true) : freeTight(cx, cy, radius);
        if (!fits) continue;
        carve(cx, cy, radius, radius);
        guard = lairs[lairs.length - 1];
      }
    }
  }
  // Spread over the distance: the k-th lair in the k-th band out.
  for (let k = 0; k < count; k++) {
    const near = LAIR_NEAR + ((LAIR_FAR - LAIR_NEAR) * k) / count;
    const far = LAIR_NEAR + ((LAIR_FAR - LAIR_NEAR) * (k + 1)) / count;
    tryLair(() => around(world, world.campX, world.campY, near, far));
  }
  world.lairs = lairs;
  for (const lair of lairs) {
    ringOre(world, lair);
    const distance = world.campDistance(lair.x, lair.y);
    const sleepers = Math.round((SLEEPERS + distance / SLEEPERS_PER) * world.spawnScale * (lair === guard ? GUARD_SLEEPERS : 1));
    for (let s = 0; s < sleepers; s++) {
      const tile = lair.tiles[rng.int(lair.tiles.length)] ?? 0;
      const tx = tile % map.width;
      hatch(world, tx + rng.range(0.25, 0.75), (tile - tx) / map.width + rng.range(0.25, 0.75), distance);
    }
  }
}

/** A random tile between `near` and `far` tiles from (x, y). */
function around(world: World, x: number, y: number, near: number, far: number): [number, number] {
  const { rng } = world;
  for (;;) {
    const dx = rng.int(2 * Math.ceil(far) + 1) - Math.ceil(far);
    const dy = rng.int(2 * Math.ceil(far) + 1) - Math.ceil(far);
    const d2 = dx * dx + dy * dy;
    if (d2 >= near * near && d2 <= far * far) return [x + dx, y + dy];
  }
}

/** Rich ore in the rock round a lair: what lies RING_RICHER tiles further out. */
function ringOre(world: World, lair: Lair): void {
  const { map, rng } = world;
  const inLair = new Set(lair.tiles);
  for (const tile of lair.tiles) {
    const tx = tile % map.width;
    const ty = (tile - tx) / map.width;
    for (let d = 0; d < 4; d++) {
      for (let r = 1; r <= 2; r++) {
        const x = tx + (RING_X[d] ?? 0) * r;
        const y = ty + (RING_Y[d] ?? 0) * r;
        const i = map.index(x, y);
        if (inLair.has(i) || map.kind[i] !== Tile.Rock || !rng.chance(RING_ORE)) continue;
        const distance = world.campDistance(x, y) + RING_RICHER;
        let ore: TileKind = Tile.Rock;
        for (const tier of ORE_TIERS) if (distance >= tier.minDistance && rng.chance(0.6)) ore = tier.kind;
        if (ore !== Tile.Rock) map.set(x, y, ore);
      }
    }
  }
}

/** A creature for a lair `distance` tiles out: goblins, beetles further out, and the biome's own. */
function hatch(world: World, x: number, y: number, distance: number): number {
  const { rng } = world;
  let kind: number = rng.chance(Math.min(0.5, distance / 60)) ? Enemy.Beetle : Enemy.Goblin;
  let roll = rng.next();
  for (const [creature, share] of creatureShares(world.biome)) {
    if (roll < share) {
      kind = creature;
      break;
    }
    roll -= share;
  }
  world.metKinds |= 1 << kind;
  return world.enemies.spawn(x, y, kind, Math.round((ENEMY_KINDS[kind]?.hp ?? 1) * world.enemyHp * world.fury()));
}

/** Whether lair tile index `i` has been reached from the camp. */
function reached(world: World, i: number): boolean {
  return (world.flow.distance[i] ?? UNREACHABLE) !== UNREACHABLE;
}

/** Breaks lairs open that a tunnel reached, and lets open lairs breed. Call after the flow field is up to date. */
export function updateLairs(world: World): void {
  const { lairs, map, rng } = world;
  if (lairs.length === 0) return;
  if (world.step % CHECK_EVERY === 0) {
    for (const lair of lairs) {
      const open = lair.tiles.some((i) => reached(world, i));
      if (open === lair.open) continue;
      // Opened (again): the sleepers wake; walled off: it breeds no more meanwhile.
      lair.open = open;
      if (!open) continue;
      lair.brood = world.step + BROOD_FIRST * STEPS_PER_SECOND;
      world.threat += BREACH_THREAT * world.mods.threat;
      world.events.push(SimEvent.LairBreached, lair.x + 0.5, lair.y + 0.5);
    }
  }
  if (world.status !== "running") return;
  for (const lair of lairs) {
    if (!lair.open || world.step < lair.brood || !nestStands(world, lair)) continue;
    lair.brood = world.step + Math.max(1, Math.round((BROOD_SECONDS * STEPS_PER_SECOND * world.mods.broodSpacing) / world.spawnScale));
    // Out of the nest onto a tile beside it.
    const tile = lair.tiles[rng.int(lair.tiles.length)] ?? 0;
    const tx = tile % map.width;
    const x = tx + rng.range(0.3, 0.7);
    const y = (tile - tx) / map.width + rng.range(0.3, 0.7);
    if (map.isOpen(tx, (tile - tx) / map.width) && hatch(world, x, y, world.campDistance(lair.x, lair.y)) >= 0) {
      world.events.push(SimEvent.Emerge, x, y, world.enemies.kind[world.enemies.count - 1] ?? 0);
    }
  }
}

/**
 * The Heartstone was taken: every nest still standing hatches its share
 * of `count` creatures at once. Walled-off lairs keep theirs inside, and
 * cleared ones have none: dealing with lairs pays on the way home.
 */
export function wakeLairs(world: World, count: number): void {
  const { lairs, map, rng } = world;
  const nests = lairs.filter((lair) => nestStands(world, lair));
  if (nests.length === 0) return;
  for (let k = 0; k < count; k++) {
    const lair = nests[k % nests.length];
    if (!lair) continue;
    const tile = lair.tiles[rng.int(lair.tiles.length)] ?? 0;
    const tx = tile % map.width;
    const x = tx + rng.range(0.3, 0.7);
    const y = (tile - tx) / map.width + rng.range(0.3, 0.7);
    if (hatch(world, x, y, world.campDistance(lair.x, lair.y)) >= 0) world.events.push(SimEvent.Emerge, x, y, world.enemies.kind[world.enemies.count - 1] ?? 0);
  }
}

/** Whether enemy e still sleeps (in a lair no tunnel has reached). */
export function asleep(world: World, e: number): boolean {
  const x = Math.floor(world.enemies.x[e] ?? 0);
  const y = Math.floor(world.enemies.y[e] ?? 0);
  return world.flow.at(x, y) === UNREACHABLE;
}

/** Enemies awake (out of a lair or never in one). */
export function awake(world: World): number {
  let n = 0;
  for (let e = 0; e < world.enemies.count; e++) if (!asleep(world, e)) n++;
  return n;
}
