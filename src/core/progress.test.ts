// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { migrateWith } from "./legacy.ts";
import { newProgress, parseProgress } from "./progress.ts";

describe("parseProgress", () => {
  it("starts a new game from nothing", () => {
    expect(parseProgress(undefined)).toEqual(newProgress());
    expect(parseProgress("garbage")).toEqual(newProgress());
  });

  it("round-trips a save", () => {
    const p = newProgress();
    p.goods.gold = 42;
    p.scrolls = 3;
    p.buildings.smithy = 2;
    p.runes = ["haste", "warding"];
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
      runes: ["haste", 3, "haste"],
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
    expect(p.runes).toEqual(["haste"]);
    expect(p.loadout).toEqual(["haste"]);
    expect(p.nextSeed).toBe(1);
  });
});

describe("migrations", () => {
  it("run step by step from the save's version", () => {
    const steps = {
      1: (s: Record<string, unknown>) => ({ ...s, version: 2, gold: s["coins"] }),
      2: (s: Record<string, unknown>) => ({ ...s, version: 3, goods: { gold: s["gold"] } }),
    };
    expect(migrateWith({ version: 1, coins: 5 }, steps)).toEqual({ version: 3, coins: 5, gold: 5, goods: { gold: 5 } });
    expect(migrateWith({ version: 3 }, steps)).toEqual({ version: 3 });
  });
});
