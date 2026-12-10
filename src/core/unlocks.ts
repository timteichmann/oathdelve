// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What the town's growth and the climb down open up: cards (all the
// keystones among them), incidents and the traits recruits can have. Each
// needs a building at a level or a depth reached; until then a mission
// goes without it (MissionSetup.locked) and no recruit has the trait.
// Every step of the town or the ladder should bring something new.

import { MAX_DEPTH } from "../sim/depths.ts";
import type { BuildingId, Progress } from "./progress.ts";

export type Need = { readonly building: BuildingId; readonly level: number } | { readonly depth: number };

export interface Unlock {
  readonly kind: "card" | "incident" | "trait";
  readonly id: string;
  readonly need: Need;
}

const card = (id: string, need: Need): Unlock => ({ kind: "card", id, need });
const incident = (id: string, need: Need): Unlock => ({ kind: "incident", id, need });
const trait = (id: string, need: Need): Unlock => ({ kind: "trait", id, need });

export const UNLOCKS: readonly Unlock[] = [
  // The hall: the town's level.
  card("lastStand", { building: "hall", level: 2 }),
  incident("armoury", { building: "hall", level: 3 }),
  card("secondWind", { building: "hall", level: 4 }),
  trait("brawler", { building: "hall", level: 5 }),
  card("vampire", { building: "hall", level: 6 }),
  card("stillness", { building: "hall", level: 7 }),
  trait("ironStomach", { building: "hall", level: 8 }),
  card("ancestorsShield", { building: "hall", level: 9 }),
  card("oathbound", { building: "hall", level: 10 }),
  // The smithy.
  card("chainMining", { building: "smithy", level: 2 }),
  trait("hummer", { building: "smithy", level: 2 }),
  card("echoPicks", { building: "smithy", level: 3 }),
  card("greatAxes", { building: "smithy", level: 4 }),
  trait("grumpy", { building: "smithy", level: 5 }),
  trait("stubborn", { building: "smithy", level: 6 }),
  card("wideSwings", { building: "smithy", level: 7 }),
  card("mithrilPicks", { building: "smithy", level: 8 }),
  card("dwarvenSteel", { building: "smithy", level: 9 }),
  card("heartforge", { building: "smithy", level: 10 }),
  // The smelter (its first level makes crossbows).
  card("piercingBolts", { building: "smelter", level: 1 }),
  card("ricochet", { building: "smelter", level: 2 }),
  card("overdrawnBows", { building: "smelter", level: 3 }),
  card("gildedBlades", { building: "smelter", level: 4 }),
  card("goldenTeeth", { building: "smelter", level: 5 }),
  // The rune stone.
  card("quickLearner", { building: "runestone", level: 1 }),
  card("spikedArmour", { building: "runestone", level: 2 }),
  card("deepSleep", { building: "runestone", level: 3 }),
  // The tavern.
  incident("stranger", { building: "tavern", level: 1 }),
  trait("cook", { building: "tavern", level: 1 }),
  card("newRecruit", { building: "tavern", level: 2 }),
  incident("pony", { building: "tavern", level: 2 }),
  trait("lucky", { building: "tavern", level: 2 }),
  card("shoulders", { building: "tavern", level: 3 }),
  trait("oreNose", { building: "tavern", level: 3 }),
  card("berserkers", { building: "tavern", level: 4 }),
  card("kingsAle", { building: "tavern", level: 5 }),
  // The climb down.
  incident("shrine", { depth: 2 }),
  incident("parley", { depth: 3 }),
  incident("ghost", { depth: 4 }),
  incident("rivals", { depth: 5 }),
  incident("geode", { depth: 6 }),
];

/** The key of an unlock in MissionSetup.locked: "card:id", "incident:id" or "trait:id". */
export function keyOf(u: Pick<Unlock, "kind" | "id">): string {
  return `${u.kind}:${u.id}`;
}

export function needMet(progress: Pick<Progress, "buildings" | "depth">, need: Need): boolean {
  return "depth" in need ? progress.depth >= Math.min(MAX_DEPTH, need.depth) : progress.buildings[need.building] >= need.level;
}

/** Keys of everything still locked. */
export function lockedKeys(progress: Pick<Progress, "buildings" | "depth">): string[] {
  return UNLOCKS.filter((u) => !needMet(progress, u.need)).map(keyOf);
}

/** Whether a card, incident or trait is open (things that never need unlocking always are). */
export function isOpen(progress: Pick<Progress, "buildings" | "depth">, kind: Unlock["kind"], id: string): boolean {
  const u = UNLOCKS.find((x) => x.kind === kind && x.id === id);
  return !u || needMet(progress, u.need);
}

/** What opened between two states of the town (e.g. before and after a dive, or a building's new level). */
export function newlyOpen(before: Pick<Progress, "buildings" | "depth">, after: Pick<Progress, "buildings" | "depth">): Unlock[] {
  return UNLOCKS.filter((u) => !needMet(before, u.need) && needMet(after, u.need));
}

/** What the next level of a building will open. */
export function openedBy(building: BuildingId, level: number): Unlock[] {
  return UNLOCKS.filter((u) => "building" in u.need && u.need.building === building && u.need.level === level);
}

/** A copy of what unlocks depend on, to compare later. */
export function snapshot(progress: Pick<Progress, "buildings" | "depth">): Pick<Progress, "buildings" | "depth"> {
  return { buildings: { ...progress.buildings }, depth: progress.depth };
}
