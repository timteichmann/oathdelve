// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Generates a mine from the world's seed: solid rock inside a bedrock
// border, an open cavern for the camp in the middle, and winding tunnels
// leading away from it. The tunnel ends are where enemies come from.

import { Tile } from "./tilemap.ts";
import type { World } from "./world.ts";

/** Neighbour steps, straight first. */
const STEP_X = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const STEP_Y = [0, 0, 1, -1, 1, 1, -1, -1] as const;

export interface MineLayout {
  readonly campX: number;
  readonly campY: number;
  /** Tile indices at the far ends of the tunnels. */
  readonly spawnPoints: readonly number[];
}

export function generateMine(world: World, tunnels = 5): MineLayout {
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
    // Spread the tunnels' general headings around the camp.
    let heading = (t * 8 + rng.int(4)) % 8;
    let x = campX;
    let y = campY;
    const length = 18 + rng.int(14);
    for (let s = 0; s < length; s++) {
      if (rng.chance(0.3)) heading = (heading + (rng.chance(0.5) ? 1 : 7)) % 8;
      const nx = x + (STEP_X[heading] ?? 0);
      const ny = y + (STEP_Y[heading] ?? 0);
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
  world.flow.setGoals([map.index(campX, campY)]);
  return { campX, campY, spawnPoints };
}
