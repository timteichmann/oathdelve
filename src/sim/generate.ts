// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Generates a mine from the world's seed: solid rock inside a bedrock
// border, an open cavern for the camp in the middle, and winding tunnels
// leading away from it. The tunnel ends are where enemies come from.

import { Tile, type TileKind } from "./tilemap.ts";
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
  readonly spawnPoints: readonly number[];
}

/** Ores by how far from the camp (tiles) they may appear, and how common. */
export const ORE_TIERS: readonly { readonly kind: TileKind; readonly minDistance: number; readonly weight: number }[] = [
  { kind: Tile.Coal, minDistance: 5, weight: 4 },
  { kind: Tile.Iron, minDistance: 10, weight: 3 },
  { kind: Tile.Gold, minDistance: 20, weight: 2 },
  { kind: Tile.Gem, minDistance: 28, weight: 1 },
];

/** Sealed vaults per mine, and how far from the camp they lie at least. */
export const VAULTS = 2;
export const VAULT_DISTANCE = 30;

export function generateMine(world: World, tunnels = 5, veins = 80): MineLayout {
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
  const spawnPoints: number[] = [];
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
    spawnPoints.push(map.index(x, y));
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
  // Sealed vaults, far out in solid rock.
  const vaults: number[] = [];
  for (let tries = 0; tries < 2000 && vaults.length < VAULTS; tries++) {
    const x = 2 + rng.int(w - 4);
    const y = 2 + rng.int(h - 4);
    const dx = x - campX;
    const dy = y - campY;
    if (dx * dx + dy * dy < VAULT_DISTANCE * VAULT_DISTANCE) continue;
    if (map.kind[map.index(x, y)] === Tile.Floor) continue;
    if (vaults.some((v) => Math.abs((v % w) - x) + Math.abs(Math.floor(v / w) - y) < 20)) continue;
    map.set(x, y, Tile.Vault);
    vaults.push(map.index(x, y));
  }
  world.vaults = vaults;
  world.campX = campX;
  world.campY = campY;
  world.spawnPoints = spawnPoints;
  world.flow.setGoals([map.index(campX, campY)]);
  return { campX, campY, spawnPoints };
}
