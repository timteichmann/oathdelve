// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Runes, inscribed at the rune stone with Oath scrolls. Before a mission
// the player picks a few for the loadout: each gives a boost for that
// mission, and some also add their own upgrade cards to the level-up pool.
// Names and texts live in the language files under rune.<id>.name/.text.

import type { World } from "./world.ts";

export interface Rune {
  readonly id: string;
  /** Oath scrolls to inscribe it (rank 1); each further rank costs this times the rank. */
  readonly cost: number;
  /** Applies the rune at a strength (1 at rank 1, see runeStrength). */
  readonly apply: (world: World, strength: number) => void;
}

/** Highest rank a rune can be deepened to. */
export const MAX_RANK = 5;

/** How strong a rune of `rank` is: 1 at rank 1, 0.4 more per rank. */
export function runeStrength(rank: number): number {
  return 0.6 + 0.4 * rank;
}

/** Oath scrolls to bring `rune` to `rank`. */
export function rankCost(rune: Rune, rank: number): number {
  return rune.cost * rank;
}

export const RUNES: readonly Rune[] = [
  { id: "raido", cost: 1, apply: (w, s) => void (w.mods.dwarfSpeed *= 1 + 0.2 * s) },
  {
    id: "algiz",
    cost: 1,
    apply: (w, s) => {
      w.campMaxHp += Math.round(40 * s);
      w.campHp += Math.round(40 * s);
    },
  },
  { id: "kenaz", cost: 1, apply: (w, s) => void ((w.mods.searchCost += Math.round(500 * s)), (w.mods.luck += 0.5 * s)) },
  { id: "fehu", cost: 2, apply: (w, s) => void ((w.mods.goldUnits += Math.round(s)), (w.mods.gemUnits += Math.round(s))) },
  { id: "isa", cost: 2, apply: (w, s) => void (w.mods.threat /= 1 + 0.25 * s) },
  { id: "thurisaz", cost: 2, apply: (w, s) => void ((w.mods.ballistaDamage += Math.round(4 * s)), (w.mods.spikes += Math.round(2 * s))) },
  { id: "jera", cost: 2, apply: (w, s) => void (w.pendingLevelUps += Math.round(2 * s)) },
  { id: "othala", cost: 2, apply: (w, s) => void (w.mods.campRegen += 0.5 * s) },
  { id: "uruz", cost: 3, apply: (w, s) => void (w.mods.minePower *= 1 + 0.3 * s) },
  { id: "berkano", cost: 3, apply: (w, s) => w.spawnDwarves(Math.round(s)) },
];

export function runeById(id: string): Rune | undefined {
  return RUNES.find((r) => r.id === id);
}
