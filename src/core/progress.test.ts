// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { migrateWith } from "./legacy.ts";
import { MAX_RANK } from "../sim/runes.ts";
import { freshProgress, parseProgress } from "./progress.ts";
import { BAND_BASE, bandLimit } from "../sim/setup.ts";
import { BENCH } from "./roster.ts";

describe("parseProgress", () => {
  it("starts a new game from nothing", () => {
    expect(parseProgress(undefined)).toEqual(freshProgress());
    expect(parseProgress("garbage")).toEqual(freshProgress());
    expect(freshProgress().roster).toHaveLength(BAND_BASE + BENCH);
  });

  it("round-trips a save", () => {
    const p = freshProgress();
    p.roster[0]!.renown = 7;
    p.fallen.push({ name: "Bofri the Brief", trait: "glassJaw", rank: 1, depth: 4, dive: 12 });
    p.goods.gold = 42;
    p.scrolls = 3;
    p.buildings.smithy = 1;
    p.runes = { haste: 2, warding: 1 };
    p.loadout = ["haste"];
    p.missions = 7;
    p.nextSeed = 99;
    expect(parseProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it("repairs damaged fields one by one", () => {
    const p = parseProgress({
      goods: { gold: -5, iron: "lots", stone: 12.7, mithril: 3 },
      scrolls: Number.NaN,
      buildings: { hall: 0, smithy: 99 },
      runes: { haste: 2, warding: "x", ward: 0, deep: 99 },
      loadout: ["haste", "unknown"],
      nextSeed: 0,
    });
    expect(p.goods.gold).toBe(0);
    expect(p.goods.iron).toBe(0);
    expect(p.goods.stone).toBe(12);
    expect("mithril" in p.goods).toBe(false);
    expect(p.scrolls).toBe(0);
    expect(p.buildings.hall).toBe(0);
    expect(p.buildings.smithy).toBe(20);
    expect(p.runes).toEqual({ haste: 2, deep: MAX_RANK });
    expect(p.loadout).toEqual(["haste"]);
    expect(p.nextSeed).toBe(1);
  });

  it("drops damaged dwarves and fills the troop with recruits", () => {
    const p = parseProgress({
      version: 3,
      buildings: { hall: 1, tavern: 1 },
      roster: [{ id: 4, name: "Gimra", trait: "tough", renown: 3 }, { id: 4, name: "Twin", trait: "tough" }, { id: 5, name: "X", trait: "nonsense" }, "junk"],
      nextDwarfId: 2,
    });
    expect(p.roster[0]).toMatchObject({ id: 4, name: "Gimra", renown: 3, dives: 0 });
    expect(p.roster).toHaveLength(bandLimit(1) + BENCH);
    expect(new Set(p.roster.map((d) => d.id)).size).toBe(p.roster.length);
    expect(p.nextDwarfId).toBeGreaterThan(Math.max(...p.roster.map((d) => d.id)));
  });
});

describe("migrations", () => {
  it("give runes inscribed before ranks rank 1 (version 1 to 2)", () => {
    const old = { version: 1, scrolls: 2, runes: ["algiz", "uruz", 7], loadout: ["uruz"] };
    const p = parseProgress(old);
    expect(p.version).toBe(4);
    expect(p.runes).toEqual({ algiz: 1, uruz: 1 });
    expect(p.loadout).toEqual(["uruz"]);
    expect(p.scrolls).toBe(2);
  });

  it("give the old troop axes and let the town pick the band (version 3 to 4)", () => {
    const p = parseProgress({ version: 3, roster: [{ id: 3, name: "Gimra", trait: "tough", renown: 5 }], nextDwarfId: 4 });
    expect(p.version).toBe(4);
    expect(p.roster[0]).toMatchObject({ id: 3, name: "Gimra", weapon: "axe", renown: 5 });
    expect(p.band).toEqual([]);
  });

  it("give an old town a troop of recruits (version 2 to 3)", () => {
    const p = parseProgress({ version: 2, buildings: { hall: 3, tavern: 2 }, missions: 40 });
    expect(p.version).toBe(4);
    expect(p.roster).toHaveLength(bandLimit(2) + BENCH);
    expect(p.roster.every((d) => d.renown === 0)).toBe(true);
    expect(p.fallen).toEqual([]);
    expect(p.missions).toBe(40);
  });

  it("run step by step from the save's version", () => {
    const steps = {
      1: (s: Record<string, unknown>) => ({ ...s, version: 2, gold: s["coins"] }),
      2: (s: Record<string, unknown>) => ({ ...s, version: 3, goods: { gold: s["gold"] } }),
    };
    expect(migrateWith({ version: 1, coins: 5 }, steps)).toEqual({ version: 3, coins: 5, gold: 5, goods: { gold: 5 } });
    expect(migrateWith({ version: 3 }, steps)).toEqual({ version: 3 });
  });
});
