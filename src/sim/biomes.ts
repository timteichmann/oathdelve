// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The deep is not the same all the way down: every two depths of the
// ladder lie in another biome, and each biome brings one new creature and
// one new hazard on top of what came before. The first biome is the plain
// game. Names and texts live in the language files under biome.<id>.

import { Enemy } from "./enemies.ts";
import { Tile, type TileKind } from "./tilemap.ts";

export interface Biome {
  readonly id: string;
  /** The creature it brings (from the second biome on). */
  readonly creature?: number;
  /** The hazard it brings: a tile kind sown into the rock, or cave-ins. */
  readonly hazard?: TileKind | "caveIns";
}

export const BIOMES: readonly Biome[] = [
  { id: "halls" },
  { id: "grotto", creature: Enemy.Lurker, hazard: Tile.Spore },
  { id: "drowned", creature: Enemy.Shellback, hazard: Tile.Spring },
  { id: "embers", creature: Enemy.Sapper, hazard: Tile.Ember },
  { id: "heart", creature: Enemy.Cutpurse, hazard: "caveIns" },
];

/** Depths per biome. */
export const BIOME_DEPTHS = 2;

/** The biome (index into BIOMES) of a depth on the ladder. */
export function biomeOf(depth: number): number {
  return Math.max(0, Math.min(BIOMES.length - 1, Math.floor((Math.max(1, depth) - 1) / BIOME_DEPTHS)));
}

/**
 * Share of a wave's enemies each new creature takes, by kind, at a biome:
 * every creature met so far keeps coming deeper down, rarer once
 * the next one arrives. The rest are goblins and beetles as on the first depths.
 */
export function creatureShares(biome: number): readonly (readonly [number, number])[] {
  const shares: [number, number][] = [];
  for (let b = 1; b <= biome && b < BIOMES.length; b++) {
    const creature = BIOMES[b]?.creature;
    if (creature === undefined) continue;
    shares.push([creature, b === biome ? 0.2 : 0.08]);
  }
  return shares;
}

/** Whether a biome sows this hazard (each biome keeps those of the biomes above it). */
export function hasHazard(biome: number, hazard: TileKind | "caveIns"): boolean {
  for (let b = 0; b <= biome && b < BIOMES.length; b++) if (BIOMES[b]?.hazard === hazard) return true;
  return false;
}
