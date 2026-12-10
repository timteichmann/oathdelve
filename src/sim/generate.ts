// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Generates a mine from the world's seed: solid rock inside a bedrock
// border, an open cavern for the camp in the middle, and winding tunnels
// leading away from it (none under dig orders), and lairs sealed in the
// rock (see lairs.ts). Without lairs, enemies burrow out of the tunnels'
// far stone faces (see World.waves).

import { Tile, type TileKind } from "./tilemap.ts";
import { placeLairs } from "./lairs.ts";
import type { World } from "./world.ts";

/** Neighbour steps, straight first. */
const STEP_X = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const STEP_Y = [0, 0, 1, -1, 1, 1, -1, -1] as const;
/** The eight directions around the compass, so a turn by one is 45 degrees. */
const RING_X = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const RING_Y = [0, 1, 1, 1, 0, -1, -1, -1] as const;

export interface MineLayout {
  readonly campX: number;
  readonly campY: number;
  /** Tile indices at the far ends of the tunnels. */
  readonly tunnelEnds: readonly number[];
}

/** Ores by how far from the camp (tiles) they may appear, and how common. */
export const ORE_TIERS: readonly { readonly kind: TileKind; readonly minDistance: number; readonly weight: number }[] = [
  { kind: Tile.Coal, minDistance: 5, weight: 4 },
  { kind: Tile.Iron, minDistance: 10, weight: 3 },
  { kind: Tile.Gold, minDistance: 20, weight: 2 },
  { kind: Tile.Gem, minDistance: 28, weight: 1 },
];

/** Sealed vaults per mine, and how far from the camp they lie: at least, and at most that much further. */
export const VAULTS = 2;
export const VAULT_DISTANCE = 24;
export const VAULT_BAND = 8;
/** Solid rock all round the Heartstone (tiles), so no tunnel leads straight to it. */
const HEART_CLEARANCE = 6;
/** Tiles kept free between the Heartstone and a vault, so they are two different trips. */
const VAULT_HEART_GAP = 14;

export function generateMine(world: World, tunnels = 5, veins = 80, lairs = 0): MineLayout {
  const { map, rng } = world;
  const w = map.width;
  const h = map.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      map.set(x, y, x === 0 || y === 0 || x === w - 1 || y === h - 1 ? Tile.Bedrock : Tile.Rock);
    }
  }
  const campX = Math.floor(w / 2);
  const campY = Math.floor(h / 2);
  const open = (x: number, y: number): void => {
    if (x > 0 && y > 0 && x < w - 1 && y < h - 1) map.set(x, y, Tile.Floor);
  };
  // The camp cavern: a slightly squashed circle.
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (dx * dx * 16 + dy * dy * 25 <= 400) open(campX + dx, campY + dy);
    }
  }
  const tunnelEnds: number[] = [];
  for (let t = 0; t < tunnels; t++) {
    // Spread the tunnels' general headings around the camp; a tunnel winds
    // but never turns more than 45 degrees off its own, so it leads away.
    const general = Math.floor((t * 8) / tunnels) + rng.int(2);
    let turn = 0;
    let x = campX;
    let y = campY;
    const length = 18 + rng.int(14);
    for (let s = 0; s < length; s++) {
      if (rng.chance(0.3)) turn = Math.max(-1, Math.min(1, turn + (rng.chance(0.5) ? 1 : -1)));
      const heading = (general + turn + 8) % 8;
      const nx = x + (RING_X[heading] ?? 0);
      const ny = y + (RING_Y[heading] ?? 0);
      if (nx < 3 || ny < 3 || nx > w - 4 || ny > h - 4) break;
      x = nx;
      y = ny;
      open(x, y);
      // Tunnels are two tiles wide, so crowds can pass each other.
      open(x + 1, y);
      open(x, y + 1);
    }
    tunnelEnds.push(map.index(x, y));
  }
  // Ore veins: short random walks through rock, richer further out.
  for (let v = 0; v < veins; v++) {
    let x = 1 + rng.int(w - 2);
    let y = 1 + rng.int(h - 2);
    const dist = (px: number, py: number): number => Math.sqrt((px - campX) * (px - campX) + (py - campY) * (py - campY));
    let total = 0;
    for (const tier of ORE_TIERS) if (dist(x, y) >= tier.minDistance) total += tier.weight;
    if (total === 0) continue;
    let pick = rng.int(total);
    let ore: (typeof ORE_TIERS)[number] | undefined;
    for (const tier of ORE_TIERS) {
      if (dist(x, y) < tier.minDistance) continue;
      if (pick < tier.weight) {
        ore = tier;
        break;
      }
      pick -= tier.weight;
    }
    if (!ore) continue;
    const size = 3 + rng.int(5);
    for (let k = 0; k < size; k++) {
      if (map.kind[map.index(x, y)] === Tile.Rock && dist(x, y) >= ore.minDistance) map.set(x, y, ore.kind);
      const d = rng.int(4);
      const nx = x + (STEP_X[d] ?? 0);
      const ny = y + (STEP_Y[d] ?? 0);
      if (nx > 0 && ny > 0 && nx < w - 1 && ny < h - 1) {
        x = nx;
        y = ny;
      }
    }
  }
  const nearFloor = (x: number, y: number, r: number): boolean => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) if (map.isOpen(x + dx, y + dy)) return true;
    }
    return false;
  };
  // The Heartstone, as close to its distance as fits in the mine, in solid rock.
  let heart = -1;
  let heartMiss = Number.POSITIVE_INFINITY;
  for (let tries = 0; tries < 2000 && heartMiss > 1; tries++) {
    const x = 3 + rng.int(w - 6);
    const y = 3 + rng.int(h - 6);
    const i = map.index(x, y);
    if (nearFloor(x, y, HEART_CLEARANCE)) continue;
    const dx = x - campX;
    const dy = y - campY;
    const miss = Math.abs(Math.sqrt(dx * dx + dy * dy) - world.heartDistance);
    if (miss < heartMiss) {
      heartMiss = miss;
      heart = i;
    }
  }
  map.set(heart % w, Math.floor(heart / w), Tile.Heartstone);
  world.heart = heart;
  const hx = heart % w;
  const hy = Math.floor(heart / w);
  // Sealed vaults, far out in solid rock.
  const vaults: number[] = [];
  for (let tries = 0; tries < 2000 && vaults.length < VAULTS; tries++) {
    const x = 2 + rng.int(w - 4);
    const y = 2 + rng.int(h - 4);
    const dx = x - campX;
    const dy = y - campY;
    const d2 = dx * dx + dy * dy;
    if (d2 < VAULT_DISTANCE * VAULT_DISTANCE || d2 > (VAULT_DISTANCE + VAULT_BAND) * (VAULT_DISTANCE + VAULT_BAND)) continue;
    const kind = map.kind[map.index(x, y)];
    if (kind === Tile.Floor || kind === Tile.Heartstone) continue;
    if (Math.abs(hx - x) + Math.abs(hy - y) < VAULT_HEART_GAP) continue;
    if (vaults.some((v) => Math.abs((v % w) - x) + Math.abs(Math.floor(v / w) - y) < 20)) continue;
    map.set(x, y, Tile.Vault);
    vaults.push(map.index(x, y));
  }
  world.vaults = vaults;
  world.campX = campX;
  world.campY = campY;
  if (lairs > 0) placeLairs(world, lairs);
  world.flow.setGoals([map.index(campX, campY)]);
  return { campX, campY, tunnelEnds };
}
