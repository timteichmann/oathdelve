// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { MAX_RANK, RUNES } from "../sim/runes.ts";
import { MAX_DEPTH } from "../sim/depths.ts";
import { newProgress, parseProgress } from "./progress.ts";
import { bandLimit } from "../sim/setup.ts";
import {
  bankMission,
  chooseDive,
  BUILDING_DEFS,
  buildingDef,
  grow,
  inscribe,
  missionSetup,
  nextRankCost,
  runeRank,
  smelt,
  smeltable,
  toggleLoadout,
  upgradeBlock,
  upgradeBuilding,
} from "./town.ts";

describe("buildings", () => {
  it("cost goods, and none may outgrow the town hall", () => {
    const p = newProgress();
    expect(upgradeBlock(p, "tavern")).toBe("cost");
    p.goods = { ...p.goods, stone: 10000, coal: 10000, gold: 10000, iron: 10000 };
    expect(upgradeBuilding(p, "tavern")).toBe(true);
    expect(p.buildings.tavern).toBe(1);
    const cost = buildingDef("tavern").cost(1);
    expect(p.goods.stone).toBe(10000 - (cost.stone ?? 0));
    expect(upgradeBlock(p, "tavern")).toBe("hall");
    expect(upgradeBuilding(p, "hall")).toBe(true);
    expect(upgradeBuilding(p, "tavern")).toBe(true);
    expect(p.buildings.tavern).toBe(2);
  });

  it("stop at their highest level", () => {
    const p = newProgress();
    p.goods = { stone: 1e6, coal: 1e6, iron: 1e6, gold: 1e6, gems: 1e6, trophies: 1e6, steel: 1e6 };
    while (upgradeBuilding(p, "hall"));
    expect(p.buildings.hall).toBe(buildingDef("hall").maxLevel);
    expect(upgradeBlock(p, "hall")).toBe("max");
  });
});

describe("smelting", () => {
  it("turns iron and coal into steel in whole tranches, more per batch at higher levels", () => {
    const p = newProgress();
    p.goods.iron = 25;
    p.goods.coal = 30;
    expect(smeltable(p)).toBe(0);
    expect(smelt(p, 1)).toBe(0);
    p.buildings.smelter = 2;
    expect(smeltable(p)).toBe(12);
    expect(smelt(p, 100)).toBe(0);
    expect(smelt(p, 10)).toBe(20);
    expect(smelt(p, 1)).toBe(2);
    expect(p.goods).toMatchObject({ iron: 3, coal: 19, steel: 22 });
    expect(smelt(p, 1)).toBe(2);
    expect(smelt(p, 1)).toBe(0);
    expect(smelt(p, 0)).toBe(0);
  });
});

describe("runes", () => {
  it("are inscribed with scrolls at a rune stone, then deepened rank by rank", () => {
    const p = newProgress();
    const rune = RUNES[0];
    if (!rune) throw new Error("no runes");
    p.scrolls = 100;
    expect(inscribe(p, rune.id)).toBe(false);
    p.buildings.runestone = 1;
    let spent = 0;
    for (let rank = 1; rank <= MAX_RANK; rank++) {
      expect(nextRankCost(p, rune.id)).toBe(rune.cost * rank);
      expect(inscribe(p, rune.id)).toBe(true);
      spent += rune.cost * rank;
      expect(runeRank(p, rune.id)).toBe(rank);
    }
    expect(p.scrolls).toBe(100 - spent);
    expect(nextRankCost(p, rune.id)).toBeUndefined();
    expect(inscribe(p, rune.id)).toBe(false);
    expect(inscribe(p, "nonsense")).toBe(false);
    p.scrolls = 0;
    expect(inscribe(p, "uruz")).toBe(false);
  });

  it("fill as many loadout slots as the rune stone has levels", () => {
    const p = newProgress();
    p.buildings.runestone = 1;
    p.runes = { raido: 1, algiz: 3 };
    expect(toggleLoadout(p, "raido")).toBe(true);
    expect(toggleLoadout(p, "algiz")).toBe(false);
    expect(toggleLoadout(p, "raido")).toBe(true);
    expect(p.loadout).toEqual([]);
    expect(toggleLoadout(p, "isa")).toBe(false);
  });
});

describe("missions", () => {
  it("are set up from the town and banked afterwards", () => {
    const p = newProgress();
    p.buildings.tavern = 2;
    p.buildings.smithy = 1;
    p.buildings.runestone = 1;
    p.runes = { algiz: 3 };
    p.loadout = ["algiz"];
    const setup = missionSetup(p);
    expect({ ...setup, crew: undefined, locked: undefined }).toEqual({ seed: 1, depth: 1, dwarves: bandLimit(2), hall: 1, smithy: 1, smelter: 0, runes: [{ id: "algiz", rank: 3 }], crew: undefined, locked: undefined });
    // A young town keeps the keystones locked, but not what the tavern opened.
    expect(setup.locked).toContain("card:ricochet");
    expect(setup.locked).not.toContain("card:stranger");
    // The crew is the band picked in the tavern (the first of the roster until one is picked), with their weapons.
    expect(setup.crew?.map((c) => c.name)).toEqual(p.roster.slice(0, bandLimit(2)).map((d) => d.name));
    expect(setup.crew?.map((c) => c.weapon)).toEqual(p.roster.slice(0, bandLimit(2)).map((d) => d.weapon));
    bankMission(p, [10, 2, 3, 4, 5, 6, 7], 2, true);
    expect(p.goods).toMatchObject({ stone: 10, coal: 2, iron: 3, gold: 4, gems: 5, trophies: 6 });
    expect(p.scrolls).toBe(2);
    expect([p.missions, p.successes, p.nextSeed]).toEqual([1, 1, 2]);
    bankMission(p, [0, 0, 0, 0, 0, 0, 0], 0, false);
    expect([p.missions, p.successes]).toEqual([2, 1]);
  });

  it("open the next depth with a win at the deepest, and let the player dive shallower", () => {
    const p = newProgress();
    const nothing = [0, 0, 0, 0, 0, 0, 0];
    bankMission(p, nothing, 0, false);
    expect([p.depth, p.dive]).toEqual([1, 1]);
    bankMission(p, nothing, 0, true);
    expect([p.depth, p.dive]).toEqual([2, 2]);
    expect(missionSetup(p).depth).toBe(2);
    expect(chooseDive(p, 3)).toBe(false);
    expect(chooseDive(p, 1)).toBe(true);
    // A win above the deepest opens nothing.
    bankMission(p, nothing, 0, true);
    expect([p.depth, p.dive]).toEqual([2, 1]);
    for (let k = 0; k < 20; k++) {
      chooseDive(p, p.depth);
      bankMission(p, nothing, 0, true);
    }
    expect([p.depth, p.dive]).toEqual([MAX_DEPTH, MAX_DEPTH]);
    expect(parseProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(parseProgress({ ...p, depth: 3, dive: 7 })).toMatchObject({ depth: 3, dive: 3 });
  });
});

describe("costs", () => {
  it("grow steeply and come in round numbers", () => {
    for (const def of BUILDING_DEFS) {
      for (let level = 2; level <= def.maxLevel; level++) {
        const before = def.cost(level - 1);
        const now = def.cost(level);
        for (const [good, n] of Object.entries(now)) {
          expect(n % 10, `${def.id} ${level} ${good}`).toBe(0);
          expect(n, `${def.id} ${level} ${good}`).toBeGreaterThanOrEqual(before[good as keyof typeof before] ?? 0);
        }
      }
    }
    expect(grow(100, 4)).toBe(3200);
  });
});
