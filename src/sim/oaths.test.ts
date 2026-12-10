// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { OATH_TARGETS, oathKept, oathProgress, offerOaths } from "./oaths.ts";
import { Resource } from "./resources.ts";
import { type MissionSetup, startMission } from "./setup.ts";

const SETUP: MissionSetup = { seed: 3, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] };

describe("oaths", () => {
  it("offer three different goals, the same for the same seed", () => {
    const a = startMission(SETUP, false, false).world;
    const b = startMission(SETUP, false, false).world;
    offerOaths(a);
    offerOaths(b);
    expect(a.oathOffer).toEqual(b.oathOffer);
    expect(new Set(a.oathOffer.map((o) => o.goal)).size).toBe(3);
  });

  it("hold the dive until one is sworn", () => {
    const { world } = startMission(SETUP, false, false);
    world.enqueue({ kind: "muster", boon: 0, weapon: "axe" });
    offerOaths(world);
    world.update();
    world.update();
    expect(world.step).toBe(0);
    world.enqueue({ kind: "swear", option: 2 });
    world.update();
    expect(world.oath).toBeDefined();
    expect(world.step).toBe(1);
  });

  it("pay their scrolls only when kept and the dive is won", () => {
    const { world } = startMission(SETUP, false, false);
    world.oath = { goal: "gold", difficulty: 1, target: 10, scrolls: 2 };
    world.stock[Resource.Gold] = 10;
    expect(oathKept(world)).toBe(true);
    world.status = "retreated";
    expect(world.scrollsEarned()).toBe(0);
    world.status = "won";
    expect(world.scrollsEarned()).toBe(world.heartScrolls + 2);
  });

  it("count every goal from the dive", () => {
    const { world } = startMission(SETUP, false, false);
    world.nestsCleared = 2;
    world.rescued = 1;
    world.stock[Resource.Scroll] = 1;
    const at = (goal: keyof typeof OATH_TARGETS): number => oathProgress(world, { goal, difficulty: 0, target: 1, scrolls: 1 });
    expect(at("nests")).toBe(2);
    expect(at("rescue")).toBe(1);
    expect(at("vaults")).toBe(1);
  });

  it("all have texts", () => {
    const keys = new Set(Object.keys(EN));
    for (const goal of Object.keys(OATH_TARGETS)) {
      expect(keys.has(`oath.${goal}`), goal).toBe(true);
      expect(keys.has(`oath.short.${goal}`), goal).toBe(true);
    }
  });
});
