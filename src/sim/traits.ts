// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What makes each dwarf of the roster their own: one trait (good, bad or
// both) and a rank earned over many dives. Both become numbers on the
// dwarf in the mission (speed, pick, bag, blow, hit points); a few traits
// touch the whole troop instead. Names and texts live in the language
// files under trait.<id>.name/.text.

import type { World } from "./world.ts";

export interface DwarfBoost {
  /** Multipliers on walking speed and pick power. */
  readonly speed?: number;
  readonly power?: number;
  /** Extra units the bag holds, damage of a blow, and hit points. */
  readonly bag?: number;
  readonly blow?: number;
  readonly hp?: number;
}

export interface Trait {
  readonly id: string;
  readonly dwarf?: DwarfBoost;
  /** What it does to the whole troop (applied once per dwarf with it). */
  readonly troop?: (world: World) => void;
}

export const TRAITS: readonly Trait[] = [
  { id: "strongBack", dwarf: { bag: 2 } },
  { id: "quickFeet", dwarf: { speed: 1.15 } },
  { id: "heavyHand", dwarf: { power: 1.2, speed: 0.9 } },
  { id: "tough", dwarf: { hp: 10 } },
  { id: "glassJaw", dwarf: { hp: -6, power: 1.15 } },
  { id: "brawler", dwarf: { blow: 3 } },
  { id: "coward", dwarf: { blow: -2, speed: 1.1 } },
  { id: "hummer", dwarf: { power: 1.15 }, troop: (w) => void (w.mods.threat *= 1.05) },
  { id: "lucky", troop: (w) => void (w.mods.luckyChance += 0.05) },
  { id: "butterfingers", dwarf: { bag: -1, power: 1.15 } },
  { id: "oreNose", troop: (w) => void (w.mods.searchCost += 150) },
  { id: "sleepy", dwarf: { speed: 0.85, hp: 6 } },
  { id: "cook", troop: (w) => void (w.mods.campRegen += 0.1) },
  { id: "grumpy", dwarf: { blow: 2, power: 0.95 } },
  { id: "stubborn", dwarf: { hp: 8, power: 1.05 } },
  { id: "ironStomach", dwarf: { hp: 4 }, troop: (w) => void (w.mods.campRegen += 0.15) },
];

/** Highest rank, and the bonuses every rank gives: pick power and speed (shares), hit points, and a blow point every two ranks. */
export const MAX_DWARF_RANK = 5;
export const RANK_POWER = 0.03;
export const RANK_SPEED = 0.015;
export const RANK_HP = 2;

export function traitById(id: string): Trait | undefined {
  return TRAITS.find((t) => t.id === id);
}

/** A dwarf's numbers from its trait and rank. */
export function boostOf(trait: string, rank: number): Required<DwarfBoost> {
  const r = Math.max(0, Math.min(MAX_DWARF_RANK, Math.floor(rank)));
  const own = traitById(trait)?.dwarf ?? {};
  return {
    speed: (own.speed ?? 1) * (1 + RANK_SPEED * r),
    power: (own.power ?? 1) * (1 + RANK_POWER * r),
    bag: own.bag ?? 0,
    blow: (own.blow ?? 0) + Math.floor(r / 2),
    hp: (own.hp ?? 0) + RANK_HP * r,
  };
}
