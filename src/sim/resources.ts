// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What mining yields. Better ores lie further from the camp (see
// generate.ts), and every ore tile yields more units the further from the
// camp it is: the reward for the risk of long trips.

import { Tile, type TileKind } from "./tilemap.ts";

export const Resource = {
  Stone: 0,
  Coal: 1,
  Iron: 2,
  Gold: 3,
  Gem: 4,
  /** Dropped by enemies. */
  Trophy: 5,
  /** Found in sealed vaults; fuels rune magic in the town. */
  Scroll: 6,
} as const;
export type ResourceKind = (typeof Resource)[keyof typeof Resource];
export const RESOURCE_COUNT = 7;

export interface TileYield {
  readonly resource: ResourceKind;
  /** Worth of one unit, for the dwarves' choices. */
  readonly value: number;
  /** Experience for mining the tile. */
  readonly xp: number;
  /** How much the noise of mining it raises the threat. */
  readonly threat: number;
}

const YIELDS: Partial<Record<TileKind, TileYield>> = {
  [Tile.Rock]: { resource: Resource.Stone, value: 1, xp: 1, threat: 1 },
  [Tile.Coal]: { resource: Resource.Coal, value: 3, xp: 2, threat: 1.5 },
  [Tile.Iron]: { resource: Resource.Iron, value: 5, xp: 4, threat: 2 },
  [Tile.Gold]: { resource: Resource.Gold, value: 12, xp: 8, threat: 3 },
  [Tile.Gem]: { resource: Resource.Gem, value: 20, xp: 12, threat: 4 },
  [Tile.Vault]: { resource: Resource.Scroll, value: 80, xp: 30, threat: 15 },
  [Tile.Spore]: { resource: Resource.Stone, value: 1, xp: 1, threat: 1 },
  [Tile.Spring]: { resource: Resource.Stone, value: 1, xp: 1, threat: 1 },
  [Tile.Ember]: { resource: Resource.Coal, value: 3, xp: 3, threat: 2 },
  [Tile.Rubble]: { resource: Resource.Stone, value: 1, xp: 0.5, threat: 0.5 },
  [Tile.Nest]: { resource: Resource.Trophy, value: 10, xp: 15, threat: 5 },
  [Tile.Wall]: { resource: Resource.Stone, value: 1, xp: 0, threat: 0.5 },
};

/** The yield of mining a tile of this kind, or undefined if it yields nothing. */
export function yieldOf(kind: number): TileYield | undefined {
  return YIELDS[kind as TileKind];
}

/** Tiles from the camp per extra unit a mined tile yields. */
export const UNITS_STEP = 16;

/** Whether a tile counts as ore for picks and bonuses: coal to gems, vaults, the Heartstone and ember veins. */
export function isOre(kind: number): boolean {
  return (kind >= Tile.Coal && kind <= Tile.Heartstone) || kind === Tile.Ember;
}

/** Units an ember vein yields over a plain coal tile at the same distance. */
export const EMBER_UNITS = 3;

/** Units a tile of `kind` yields at `distance` tiles from the camp: stone (whatever it came from) is always one. */
export function unitsAt(kind: number, distance: number): number {
  if (yieldOf(kind)?.resource === Resource.Stone) return 1;
  const units = 1 + Math.floor(distance / UNITS_STEP);
  return kind === Tile.Ember ? units * EMBER_UNITS : units;
}
