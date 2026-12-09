// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { RUNES } from "../sim/runes.ts";
import { newProgress } from "./progress.ts";
import {
  BASE_DWARVES,
  bankMission,
  buildingDef,
  inscribe,
  missionSetup,
  smelt,
  toggleLoadout,
  upgradeBlock,
  upgradeBuilding,
} from "./town.ts";

describe("buildings", () => {
  it("cost goods, and none may outgrow the town hall", () => {
    const p = newProgress();
    expect(upgradeBlock(p, "tavern")).toBe("cost");
    p.goods = { ...p.goods, stone: 1000, coal: 1000, gold: 1000, iron: 1000 };
    expect(upgradeBuilding(p, "tavern")).toBe(true);
    expect(p.buildings.tavern).toBe(1);
    const cost = buildingDef("tavern").cost(1);
    expect(p.goods.stone).toBe(1000 - (cost.stone ?? 0));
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
  it("turns iron and coal into steel, more per batch at higher levels", () => {
    const p = newProgress();
    p.goods.iron = 9;
    p.goods.coal = 3;
    expect(smelt(p)).toBe(0);
    p.buildings.smelter = 2;
    expect(smelt(p)).toBe(6);
    expect(p.goods.iron).toBe(3);
    expect(p.goods.coal).toBe(0);
    expect(p.goods.steel).toBe(6);
  });
});

describe("runes", () => {
  it("are inscribed with scrolls at a rune stone, once each", () => {
    const p = newProgress();
    const rune = RUNES[0];
    if (!rune) throw new Error("no runes");
    p.scrolls = 10;
    expect(inscribe(p, rune.id)).toBe(false);
    p.buildings.runestone = 1;
    expect(inscribe(p, rune.id)).toBe(true);
    expect(p.scrolls).toBe(10 - rune.cost);
    expect(inscribe(p, rune.id)).toBe(false);
    expect(inscribe(p, "nonsense")).toBe(false);
  });

  it("fill as many loadout slots as the rune stone has levels", () => {
    const p = newProgress();
    p.buildings.runestone = 1;
    p.runes = ["raido", "algiz"];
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
    p.runes = ["algiz"];
    p.loadout = ["algiz"];
    expect(missionSetup(p)).toEqual({ seed: 1, dwarves: BASE_DWARVES + 2, smithy: 1, runes: ["algiz"] });
    bankMission(p, [10, 2, 3, 4, 5, 6, 7], 2, true);
    expect(p.goods).toMatchObject({ stone: 10, coal: 2, iron: 3, gold: 4, gems: 5, trophies: 6 });
    expect(p.scrolls).toBe(2);
    expect([p.missions, p.successes, p.nextSeed]).toEqual([1, 1, 2]);
    bankMission(p, [0, 0, 0, 0, 0, 0, 0], 0, false);
    expect([p.missions, p.successes]).toEqual([2, 1]);
  });
});
