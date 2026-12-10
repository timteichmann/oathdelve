// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What persists between missions: the town's stores, buildings, runes and
// the rune loadout, plus a few counters. parseProgress() turns any saved
// JSON into a valid Progress, falling back to defaults field by field, so
// a damaged save never breaks the game. There are no migrations: saves of
// an older shape are simply repaired like damaged ones.

import { WEAPONS } from "../sim/weapons.ts";
import { MAX_DEPTH } from "../sim/depths.ts";
import { MAX_RANK } from "../sim/runes.ts";
import { TRAITS } from "../sim/traits.ts";
import { type DwarfRecord, type FallenRecord, fillRoster, MEMORIAL, troopSize } from "./roster.ts";

export const SAVE_VERSION = 4;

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
  /** The tavern's dwarves by name, the band picked from them (ids, in marching order), the fallen remembered, and the next recruit's number. */
  roster: DwarfRecord[];
  band: number[];
  fallen: FallenRecord[];
  nextDwarfId: number;
  /** What the troop has met so far, for the ledger: enemy kinds, incidents and cards taken (by id). */
  met: { enemies: string[]; incidents: string[]; cards: string[] };
  /** The daily dive: the day it was last dived (-1 never), that dive's score, and the best score yet. */
  daily: { day: number; score: number; best: number };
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
    roster: [],
    band: [],
    fallen: [],
    nextDwarfId: 1,
    met: { enemies: [], incidents: [], cards: [] },
    daily: { day: -1, score: 0, best: 0 },
  };
}

/** A new town with its first troop of recruits. */
export function freshProgress(): Progress {
  const progress = newProgress();
  fillRoster(progress, troopSize(progress));
  return progress;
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
  if (raw === undefined || raw === null) return freshProgress();
  const data = record(raw);
  const goods = record(data["goods"]);
  const buildings = record(data["buildings"]);
  const runes: Record<string, number> = {};
  for (const [id, rank] of Object.entries(record(data["runes"]))) {
    const r = count(rank, 0, MAX_RANK);
    if (r > 0) runes[id] = r;
  }
  const depth = Math.max(1, count(data["depth"], 1, MAX_DEPTH));
  const traits = new Set(TRAITS.map((t) => t.id));
  const seen = new Set<number>();
  const roster: DwarfRecord[] = [];
  for (const item of Array.isArray(data["roster"]) ? data["roster"] : []) {
    const d = record(item);
    const id = count(d["id"], -1);
    if (id < 0 || seen.has(id) || typeof d["name"] !== "string" || !traits.has(String(d["trait"]))) continue;
    seen.add(id);
    const weapon = WEAPONS.some((w) => w.id === d["weapon"]) ? String(d["weapon"]) : "axe";
    roster.push({ id, name: d["name"].slice(0, 40), look: count(d["look"], id, 0xffffffff), trait: String(d["trait"]), weapon, dives: count(d["dives"], 0), wins: count(d["wins"], 0), renown: count(d["renown"], 0) });
  }
  const fallen: FallenRecord[] = [];
  for (const item of Array.isArray(data["fallen"]) ? data["fallen"].slice(0, MEMORIAL) : []) {
    const f = record(item);
    if (typeof f["name"] !== "string") continue;
    fallen.push({ name: f["name"].slice(0, 40), trait: typeof f["trait"] === "string" ? f["trait"] : "", rank: count(f["rank"], 0, 5), depth: Math.max(1, count(f["depth"], 1, MAX_DEPTH)), dive: count(f["dive"], 0) });
  }
  const progress: Progress = {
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
    roster,
    band: [...new Set(Array.isArray(data["band"]) ? data["band"].map((id) => count(id, -1)) : [])].filter((id) => seen.has(id)),
    fallen,
    met: {
      enemies: [...new Set(strings(record(data["met"])["enemies"]))],
      incidents: [...new Set(strings(record(data["met"])["incidents"]))],
      cards: [...new Set(strings(record(data["met"])["cards"]))],
    },
    daily: {
      day: count(record(data["daily"])["day"], -1),
      score: count(record(data["daily"])["score"], 0),
      best: count(record(data["daily"])["best"], 0),
    },
    nextDwarfId: Math.max(1 + Math.max(0, ...roster.map((d) => d.id)), count(data["nextDwarfId"], 1)),
  };
  // Never fewer dwarves than the tavern feeds.
  fillRoster(progress, troopSize(progress));
  return progress;
}
