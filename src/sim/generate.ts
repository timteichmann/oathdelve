// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Generates a mine from the world's seed: solid rock inside a bedrock
// border, an open cave round the shaft in the middle, the Heartstone far
// out in solid rock, open caverns joined to the shaft's cave by winding
// tunnels, ore veins richer further out, sealed vaults and lairs (see
// lairs.ts), the only closed spaces. The rest the band digs itself.

import { Tile, type TileKind } from "./tilemap.ts";
import { placeLairs } from "./lairs.ts";
import type { World } from "./world.ts";

/** Neighbour steps, straight first. */
const STEP_X = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const STEP_Y = [0, 0, 1, -1, 1, 1, -1, -1] as const;

export interface MineLayout {
  readonly campX: number;
  readonly campY: number;
}

export interface MineOptions {
  /** Ore veins, open caverns, and lairs (not counting the Heartstone's guard). */
  readonly veins?: number;
  readonly caverns?: number;
  readonly lairs?: number;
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
/** Solid rock all round the Heartstone (tiles), so no tunnel leads straight to it: when it is placed, and kept from the caverns and tunnels. */
const HEART_CLEARANCE = 6;
const HEART_KEEP = 7;
/** Open caverns per mine, from this near the shaft to this far (tiles). */
export const CAVERNS = 11;
const CAVERN_NEAR = 8;
const CAVERN_FAR = 40;
/** Tiles kept free between the Heartstone and a vault, so they are two different trips. */
const VAULT_HEART_GAP = 14;

export function generateMine(world: World, options: MineOptions = {}): MineLayout {
  const veins = options.veins ?? 80;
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
  // The shaft's cave: a slightly squashed circle.
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (dx * dx * 16 + dy * dy * 25 <= 400) open(campX + dx, campY + dy);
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
  // Open caverns, spread out from the shaft and each joined by a winding
  // tunnel to one nearer in: ways to walk, kept clear of the Heartstone.
  const centres: [number, number][] = [[campX, campY]];
  const keep = (x: number, y: number): boolean => Math.abs(x - hx) <= HEART_KEEP && Math.abs(y - hy) <= HEART_KEEP;
  const carve = (x: number, y: number): void => {
    if (x > 1 && y > 1 && x < w - 2 && y < h - 2 && !keep(x, y) && map.kind[map.index(x, y)] === Tile.Rock) map.set(x, y, Tile.Floor);
  };
  const caverns = options.caverns ?? CAVERNS;
  for (let k = 0; k < caverns; k++) {
    const near = CAVERN_NEAR + ((CAVERN_FAR - CAVERN_NEAR) * k) / caverns;
    const far = CAVERN_NEAR + ((CAVERN_FAR - CAVERN_NEAR) * (k + 1)) / caverns;
    for (let tries = 0; tries < 200; tries++) {
      const cx = 5 + rng.int(w - 10);
      const cy = 5 + rng.int(h - 10);
      const d = Math.sqrt((cx - campX) * (cx - campX) + (cy - campY) * (cy - campY));
      if (d < near || d > far || (cx - hx) * (cx - hx) + (cy - hy) * (cy - hy) < (HEART_KEEP + 4) * (HEART_KEEP + 4)) continue;
      if (centres.some(([ox, oy]) => (ox - cx) * (ox - cx) + (oy - cy) * (oy - cy) < 49)) continue;
      // A ragged blob.
      const rx = 2 + rng.int(4);
      const ry = 2 + rng.int(3);
      for (let dy = -ry; dy <= ry; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          const q = (dx / (rx + 0.5)) * (dx / (rx + 0.5)) + (dy / (ry + 0.5)) * (dy / (ry + 0.5));
          if (q <= 0.7 + 0.3 * rng.next()) carve(cx + dx, cy + dy);
        }
      }
      // A tunnel to the nearest cavern already there (or the shaft's cave), wandering a little, one or two tiles wide.
      let [tx, ty] = centres[0] ?? [campX, campY];
      for (const [ox, oy] of centres) if ((ox - cx) * (ox - cx) + (oy - cy) * (oy - cy) < (tx - cx) * (tx - cx) + (ty - cy) * (ty - cy)) [tx, ty] = [ox, oy];
      const wide = rng.chance(0.5);
      let x = cx;
      let y = cy;
      for (let steps = 0; steps < 200 && (x !== tx || y !== ty); steps++) {
        const dx = tx - x;
        const dy = ty - y;
        if (rng.chance(0.2)) {
          // A wiggle across the way.
          if (Math.abs(dx) >= Math.abs(dy)) y += rng.chance(0.5) ? 1 : -1;
          else x += rng.chance(0.5) ? 1 : -1;
        } else if (Math.abs(dx) >= Math.abs(dy)) x += Math.sign(dx);
        else y += Math.sign(dy);
        carve(x, y);
        if (wide) carve(x + (Math.abs(dx) >= Math.abs(dy) ? 0 : 1), y + (Math.abs(dx) >= Math.abs(dy) ? 1 : 0));
      }
      centres.push([cx, cy]);
      break;
    }
  }
  // Nothing open the shaft cannot be reached from: lairs come later, sealed on purpose.
  const reach = new Uint8Array(w * h);
  const queue = [map.index(campX, campY)];
  reach[queue[0] ?? 0] = 1;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q] ?? 0;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = map.index(x + dx, y + dy);
      if (reach[n] === 1 || !map.isOpen(x + dx, y + dy)) continue;
      reach[n] = 1;
      queue.push(n);
    }
  }
  for (let i = 0; i < w * h; i++) if (map.kind[i] === Tile.Floor && reach[i] !== 1) map.set(i % w, Math.floor(i / w), Tile.Rock);
  const dist = (px: number, py: number): number => Math.sqrt((px - campX) * (px - campX) + (py - campY) * (py - campY));
  // Ore veins: short random walks through rock, richer further out.
  for (let v = 0; v < veins; v++) {
    let x = 1 + rng.int(w - 2);
    let y = 1 + rng.int(h - 2);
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
  placeLairs(world, options.lairs ?? 0);
  world.flow.setGoals([map.index(campX, campY)]);
  return { campX, campY };
}
