// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { depthRules, MAX_DEPTH } from "./depths.ts";
import { startMission } from "./setup.ts";
import { HEART_DISTANCE } from "./world.ts";

describe("depths", () => {
  it("start with the plain game and only get harder and richer", () => {
    const first = depthRules(1);
    expect(first).toMatchObject({ heartDistance: HEART_DISTANCE, enemyHp: 1, spawnScale: 1, stirs: 1, yield: 1, heartScrolls: 1 });
    for (let d = 2; d <= MAX_DEPTH; d++) {
      const a = depthRules(d - 1);
      const b = depthRules(d);
      for (const key of Object.keys(a) as (keyof typeof a)[]) expect(b[key], `${key} at ${d}`).toBeGreaterThanOrEqual(a[key]);
    }
    expect(depthRules(99)).toEqual(depthRules(MAX_DEPTH));
  });

  it("shape the mission", () => {
    const { world } = startMission({ seed: 2, depth: MAX_DEPTH, dwarves: 5, hall: 1, smithy: 0, smelter: 0, runes: [] }, false);
    const rules = depthRules(MAX_DEPTH);
    const x = world.heart % world.map.width;
    expect(Math.abs(world.campDistance(x, (world.heart - x) / world.map.width) - rules.heartDistance)).toBeLessThanOrEqual(1.5);
    expect(world.heartScrolls).toBe(rules.heartScrolls);
    expect(world.mods.yield).toBe(rules.yield);
  });
});
