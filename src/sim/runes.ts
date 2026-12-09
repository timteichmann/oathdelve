// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Runes, inscribed at the rune stone with Oath scrolls. Before a mission
// the player picks a few for the loadout: each gives a boost for that
// mission, and some also add their own upgrade cards to the level-up pool.
// Names and texts live in the language files under rune.<id>.name/.text.

import type { World } from "./world.ts";

export interface Rune {
  readonly id: string;
  /** Oath scrolls to inscribe it. */
  readonly cost: number;
  readonly apply: (world: World) => void;
}

export const RUNES: readonly Rune[] = [
  { id: "raido", cost: 1, apply: (w) => void (w.mods.dwarfSpeed *= 1.2) },
  {
    id: "algiz",
    cost: 1,
    apply: (w) => {
      w.campMaxHp += 40;
      w.campHp += 40;
    },
  },
  { id: "kenaz", cost: 1, apply: (w) => void ((w.mods.searchCost += 500), (w.mods.luck += 0.5)) },
  { id: "fehu", cost: 2, apply: (w) => void ((w.mods.goldUnits += 1), (w.mods.gemUnits += 1)) },
  { id: "isa", cost: 2, apply: (w) => void (w.mods.threat *= 0.8) },
  { id: "thurisaz", cost: 2, apply: (w) => void ((w.mods.ballistaDamage += 4), (w.mods.spikes += 2)) },
  { id: "jera", cost: 2, apply: (w) => void (w.pendingLevelUps += 2) },
  { id: "othala", cost: 2, apply: (w) => void (w.mods.campRegen += 0.5) },
  { id: "uruz", cost: 3, apply: (w) => void (w.mods.minePower *= 1.3) },
  { id: "berkano", cost: 3, apply: (w) => w.spawnDwarves(1) },
];

export function runeById(id: string): Rune | undefined {
  return RUNES.find((r) => r.id === id);
}
