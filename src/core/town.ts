// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town's rules: what buildings cost and do, smelting steel, inscribing
// runes, choosing the loadout, and banking what a mission brings home. All
// pure functions on Progress, so they are easy to test.

import { MAX_DEPTH } from "../sim/depths.ts";
import { Resource } from "../sim/resources.ts";
import { MAX_RANK, rankCost, runeById } from "../sim/runes.ts";
import type { MissionSetup } from "../sim/setup.ts";
import type { BuildingId, Good, Progress } from "./progress.ts";
import { fillRoster, rankOf, troopSize } from "./roster.ts";
import { lockedKeys } from "./unlocks.ts";

export type Cost = Partial<Record<Good, number>>;

export interface BuildingDef {
  readonly id: BuildingId;
  readonly maxLevel: number;
  /** What it costs to reach `level` (1 = building it). */
  readonly cost: (level: number) => Cost;
}

/**
 * Cost that grows with the level to the power of 2.5, rounded to tens:
 * the first levels come quickly, the last ones take many dives.
 */
export function grow(base: number, level: number): number {
  return Math.max(10, Math.round((base * level * level * Math.sqrt(level)) / 10) * 10);
}

export const BUILDING_DEFS: readonly BuildingDef[] = [
  { id: "hall", maxLevel: 10, cost: (l) => (l === 1 ? {} : { stone: grow(140, l), gold: grow(8, l) }) },
  { id: "tavern", maxLevel: 5, cost: (l) => ({ stone: grow(230, l), coal: grow(100, l), gold: grow(50, l) }) },
  { id: "smelter", maxLevel: 5, cost: (l) => ({ stone: grow(180, l), iron: grow(35, l), coal: grow(65, l) }) },
  { id: "smithy", maxLevel: 10, cost: (l) => ({ stone: grow(90, l), iron: grow(25, l), ...(l > 1 ? { steel: grow(6, l) } : {}) }) },
  { id: "runestone", maxLevel: 4, cost: (l) => ({ stone: grow(290, l), gems: grow(30, l), trophies: grow(200, l) }) },
];

export function buildingDef(id: BuildingId): BuildingDef {
  const def = BUILDING_DEFS.find((d) => d.id === id);
  if (!def) throw new Error(`unknown building ${id}`);
  return def;
}

export function canAfford(progress: Progress, cost: Cost): boolean {
  return Object.entries(cost).every(([good, n]) => (progress.goods[good as Good] ?? 0) >= (n ?? 0));
}

function pay(progress: Progress, cost: Cost): void {
  for (const [good, n] of Object.entries(cost)) progress.goods[good as Good] -= n ?? 0;
}

export type UpgradeBlock = "max" | "hall" | "cost";

/** Why a building cannot be raised to its next level, or undefined if it can. */
export function upgradeBlock(progress: Progress, id: BuildingId): UpgradeBlock | undefined {
  const def = buildingDef(id);
  const next = progress.buildings[id] + 1;
  if (next > def.maxLevel) return "max";
  // The hall is the town's level: no other building may outgrow it.
  if (id !== "hall" && next > progress.buildings.hall) return "hall";
  if (!canAfford(progress, def.cost(next))) return "cost";
  return undefined;
}

/** Raises a building one level if possible. Returns true on success. */
export function upgradeBuilding(progress: Progress, id: BuildingId): boolean {
  if (upgradeBlock(progress, id) !== undefined) return false;
  const next = progress.buildings[id] + 1;
  pay(progress, buildingDef(id).cost(next));
  progress.buildings[id] = next;
  return true;
}

/** Iron and coal for one batch, and the steel it gives at a smelter level. */
export const SMELT_IRON = 2;
export const SMELT_COAL = 1;
export function steelPerBatch(level: number): number {
  return level;
}

/** Batches the smelter could smelt from the stores now (0 if it is not built). */
export function smeltable(progress: Progress): number {
  if (progress.buildings.smelter === 0) return 0;
  return Math.min(Math.floor(progress.goods.iron / SMELT_IRON), Math.floor(progress.goods.coal / SMELT_COAL));
}

/** Tranches of batches the smelter offers. */
export const SMELT_TRANCHES: readonly number[] = [1, 10, 100];

/** Smelts exactly `batches` batches if the stores allow. Returns the steel made (0 if not). */
export function smelt(progress: Progress, batches: number): number {
  if (batches < 1 || smeltable(progress) < batches) return 0;
  progress.goods.iron -= batches * SMELT_IRON;
  progress.goods.coal -= batches * SMELT_COAL;
  const steel = batches * steelPerBatch(progress.buildings.smelter);
  progress.goods.steel += steel;
  return steel;
}

/** A rune's rank in the town (0 if not inscribed yet). */
export function runeRank(progress: Progress, id: string): number {
  return progress.runes[id] ?? 0;
}

/** Scrolls to inscribe a rune or deepen it by one rank, or undefined at its highest rank. */
export function nextRankCost(progress: Progress, id: string): number | undefined {
  const rune = runeById(id);
  const rank = runeRank(progress, id);
  return rune && rank < MAX_RANK ? rankCost(rune, rank + 1) : undefined;
}

/** Inscribes a rune with Oath scrolls, or deepens it by one rank. Returns true on success. */
export function inscribe(progress: Progress, id: string): boolean {
  const cost = nextRankCost(progress, id);
  if (cost === undefined || progress.buildings.runestone === 0 || progress.scrolls < cost) return false;
  progress.scrolls -= cost;
  progress.runes[id] = runeRank(progress, id) + 1;
  return true;
}

/** Runes that can be taken on a mission: one per rune stone level. */
export function loadoutSlots(progress: Progress): number {
  return progress.buildings.runestone;
}

/** Puts an inscribed rune into the loadout, or takes it out. */
export function toggleLoadout(progress: Progress, id: string): boolean {
  const at = progress.loadout.indexOf(id);
  if (at >= 0) {
    progress.loadout.splice(at, 1);
    return true;
  }
  if (runeRank(progress, id) === 0 || progress.loadout.length >= loadoutSlots(progress)) return false;
  progress.loadout.push(id);
  return true;
}

/** The next dive's setup from the town's state: the leader is the first of the roster, the next ones wait in the rock. */
export function missionSetup(progress: Progress): MissionSetup {
  const size = troopSize(progress);
  fillRoster(progress, size);
  return {
    seed: progress.nextSeed,
    depth: progress.dive,
    dwarves: 1,
    tavern: progress.buildings.tavern,
    crew: progress.roster.slice(0, size).map((d) => ({ trait: d.trait, rank: rankOf(d.renown), look: d.look, name: d.name })),
    locked: lockedKeys(progress).filter((k) => !k.startsWith("trait:")),
    hall: progress.buildings.hall,
    smithy: progress.buildings.smithy,
    smelter: progress.buildings.smelter,
    runes: progress.loadout.slice(0, loadoutSlots(progress)).map((id) => ({ id, rank: runeRank(progress, id) })),
  };
}

/** Picks the depth of the next dive, up to the deepest opened. Returns true if it changed. */
export function chooseDive(progress: Progress, depth: number): boolean {
  if (depth < 1 || depth > progress.depth || depth === progress.dive) return false;
  progress.dive = depth;
  return true;
}

/**
 * Banks a finished mission: its payout and scrolls (both zero after a
 * failure). A win counts as a success; a win at the deepest depth opened
 * opens the next one, and the next dive goes there.
 */
export function bankMission(progress: Progress, payout: ArrayLike<number>, scrolls: number, won: boolean): void {
  const goods: [Good, number][] = [
    ["stone", Resource.Stone],
    ["coal", Resource.Coal],
    ["iron", Resource.Iron],
    ["gold", Resource.Gold],
    ["gems", Resource.Gem],
    ["trophies", Resource.Trophy],
  ];
  for (const [good, r] of goods) progress.goods[good] += payout[r] ?? 0;
  progress.scrolls += scrolls;
  progress.missions++;
  if (won) progress.successes++;
  if (won && progress.dive === progress.depth && progress.depth < MAX_DEPTH) {
    progress.depth++;
    progress.dive = progress.depth;
  }
  progress.nextSeed = (progress.nextSeed % 0x7ffffffe) + 1;
}
