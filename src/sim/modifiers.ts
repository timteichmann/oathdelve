// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Modifiers twist a whole dive one way (used by the daily dive): richer
// but louder, a weaker camp but more loot, and so on. Names and texts live
// in the language files under modifier.<id>.name/.text.

import type { World } from "./world.ts";

export interface Modifier {
  readonly id: string;
  readonly apply: (world: World) => void;
}

export const MODIFIERS: readonly Modifier[] = [
  { id: "goldRush", apply: (w) => void ((w.mods.goldUnits += 3), (w.mods.threat *= 1.25)) },
  {
    id: "glassCamp",
    apply: (w) => {
      w.campMaxHp = Math.max(10, Math.round(w.campMaxHp * 0.5));
      w.campHp = w.campMaxHp;
      w.mods.yield *= 1.5;
    },
  },
  { id: "swarm", apply: (w) => void ((w.waveScale *= 1.3), (w.mods.trophyBonus += 2)) },
  { id: "quietDay", apply: (w) => void ((w.mods.threat *= 0.6), (w.stirs *= 1.3)) },
  { id: "hardRock", apply: (w) => void ((w.mods.minePower *= 0.7), (w.mods.oreUnits += 2)) },
  { id: "lightFeet", apply: (w) => void ((w.mods.dwarfSpeed *= 1.3), (w.mods.bagCapacity -= 2)) },
  { id: "ironRain", apply: (w) => void ((w.mods.ballistas += 1), (w.mods.guardDamage -= 3)) },
  { id: "luckyDay", apply: (w) => void ((w.mods.luck += 1), (w.mods.extraChoices += 3)) },
];

export function modifierById(id: string): Modifier | undefined {
  return MODIFIERS.find((m) => m.id === id);
}
