// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What persists between missions: the town's stores, buildings, runes and
// the rune loadout, plus a few counters. parseProgress() turns any saved
// JSON (after legacy.ts has migrated it) into a valid Progress, falling
// back to defaults field by field, so a damaged save never breaks the game.

import { MAX_DEPTH } from "../sim/depths.ts";
import { MAX_RANK } from "../sim/runes.ts";
import { migrate } from "./legacy.ts";

export const SAVE_VERSION = 2;

/** Goods kept in the town: the mission resources plus refined steel. */
export const GOODS = ["stone", "coal", "iron", "gold", "gems", "trophies", "steel"] as const;
export type Good = (typeof GOODS)[number];

export const BUILDINGS = ["hall", "smithy", "smelter", "runestone", "tavern"] as const;
export type BuildingId = (typeof BUILDINGS)[number];

export interface Progress {
  version: typeof SAVE_VERSION;
  goods: Record<Good, number>;
  /** Oath scrolls not yet spent on runes. */
  scrolls: number;
  /** Building levels; 0 means not built yet. */
  buildings: Record<BuildingId, number>;
  /** Runes inscribed at the rune stone, by id, with their ranks (1 and up); and those taken on the next mission. */
  runes: Record<string, number>;
  loadout: string[];
  missions: number;
  successes: number;
  /** Deepest depth opened on the ladder, and the depth of the next dive. */
  depth: number;
  dive: number;
  /** Seed of the next mine. */
  nextSeed: number;
}

export function newProgress(): Progress {
  return {
    version: SAVE_VERSION,
    goods: { stone: 0, coal: 0, iron: 0, gold: 0, gems: 0, trophies: 0, steel: 0 },
    scrolls: 0,
    buildings: { hall: 1, smithy: 0, smelter: 0, runestone: 0, tavern: 0 },
    runes: {},
    loadout: [],
    missions: 0,
    successes: 0,
    depth: 1,
    dive: 1,
    nextSeed: 1,
  };
}

const count = (value: unknown, fallback: number, max = 1e9): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(max, Math.floor(value)) : fallback;

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** Any saved JSON (or nothing) to a valid Progress. */
export function parseProgress(raw: unknown): Progress {
  const base = newProgress();
  if (raw === undefined || raw === null) return base;
  const data = record(migrate(raw));
  const goods = record(data["goods"]);
  const buildings = record(data["buildings"]);
  const runes: Record<string, number> = {};
  for (const [id, rank] of Object.entries(record(data["runes"]))) {
    const r = count(rank, 0, MAX_RANK);
    if (r > 0) runes[id] = r;
  }
  const depth = Math.max(1, count(data["depth"], 1, MAX_DEPTH));
  return {
    version: SAVE_VERSION,
    goods: Object.fromEntries(GOODS.map((g) => [g, count(goods[g], 0)])) as Record<Good, number>,
    scrolls: count(data["scrolls"], 0),
    buildings: Object.fromEntries(
      BUILDINGS.map((b) => [b, count(buildings[b], base.buildings[b], 20)]),
    ) as Record<BuildingId, number>,
    runes,
    loadout: [...new Set(strings(data["loadout"]))].filter((r) => r in runes),
    missions: count(data["missions"], 0),
    successes: count(data["successes"], 0),
    depth,
    dive: Math.max(1, Math.min(depth, count(data["dive"], depth))),
    nextSeed: Math.max(1, count(data["nextSeed"], 1, 0x7fffffff)),
  };
}
