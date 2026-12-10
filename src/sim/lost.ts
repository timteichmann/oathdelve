// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Lost dwarves: earlier delvers walled in by a cave-in, waiting in little
// hollows in the rock with their lamps still lit. The band starts small
// and grows by digging them free: once a tunnel reaches a hollow, its
// dwarf joins (while the band has room; otherwise it heads for the shaft
// alone and the band only gains the experience of the rescue).

import { joinBand } from "./band.ts";
import { UNREACHABLE } from "./flow.ts";
import { Tile } from "./tilemap.ts";
import type { World } from "./world.ts";

/** How far from the shaft hollows lie (tiles), and rock kept round them. */
export const LOST_NEAR = 7;
export const LOST_FAR = 30;
const MARGIN = 2;
/** Experience for a rescue when the band is full. */
const RESCUE_XP = 15;

/** Carves `count` hollows, each with a lost dwarf, spread out from the shaft. Call after the lairs are placed. */
export function placeLost(world: World, count: number): void {
  const { map, rng } = world;
  const lost: number[] = [];
  for (let k = 0; k < count; k++) {
    const near = LOST_NEAR + ((LOST_FAR - LOST_NEAR) * k) / Math.max(1, count);
    const far = LOST_NEAR + ((LOST_FAR - LOST_NEAR) * (k + 1)) / Math.max(1, count);
    for (let tries = 0; tries < 400; tries++) {
      const x = 2 + rng.int(map.width - 4);
      const y = 2 + rng.int(map.height - 4);
      const d = world.campDistance(x, y);
      if (d < near || d > far || !solidAround(world, x, y)) continue;
      map.set(x, y, Tile.Floor);
      lost.push(map.index(x, y));
      break;
    }
  }
  world.lost = lost;
}

/** Whether (x, y) and the rock round it are plain rock or ore (nothing open, special or at the edge). */
function solidAround(world: World, x: number, y: number): boolean {
  const { map } = world;
  for (let dy = -MARGIN; dy <= MARGIN; dy++) {
    for (let dx = -MARGIN; dx <= MARGIN; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 1 || ny < 1 || nx >= map.width - 1 || ny >= map.height - 1) return false;
      const k = map.kind[map.index(nx, ny)];
      if (k === Tile.Floor || k === Tile.Bedrock || k === Tile.Vault || k === Tile.Heartstone || k === Tile.Nest) return false;
    }
  }
  return true;
}

/** Frees lost dwarves the band's tunnels have reached. Call after the flow field is up to date. */
export function updateLost(world: World): void {
  const { lost, map } = world;
  for (let k = lost.length - 1; k >= 0; k--) {
    const tile = lost[k] ?? 0;
    if ((world.flow.distance[tile] ?? UNREACHABLE) === UNREACHABLE) continue;
    lost.splice(k, 1);
    world.rescued++;
    const tx = tile % map.width;
    if (joinBand(world, tx + 0.5, (tile - tx) / map.width + 0.5) < 0) world.gainXp(RESCUE_XP * world.mods.xp);
  }
}
