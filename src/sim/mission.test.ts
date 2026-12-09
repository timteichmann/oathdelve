// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { DwarfState } from "./dwarves.ts";
import { generateMine } from "./generate.ts";
import { RESOURCE_COUNT } from "./resources.ts";
import { DANGER_TIERS, dangerTier, payoutMultiplier, STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed: number): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(6);
  return world;
}

function run(world: World, seconds: number): void {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && (world.status === "running" || world.status === "recalling"); s++) {
    world.update();
  }
}

describe("danger tiers", () => {
  it("count the thresholds reached", () => {
    expect(dangerTier(0)).toBe(0);
    expect(dangerTier((DANGER_TIERS[0] ?? 0) - 1)).toBe(0);
    expect(dangerTier(DANGER_TIERS[0] ?? 0)).toBe(1);
    expect(dangerTier(DANGER_TIERS[2] ?? 0)).toBe(3);
    expect(dangerTier(1e9)).toBe(DANGER_TIERS.length);
    expect(payoutMultiplier(0)).toBe(1);
    expect(payoutMultiplier(2)).toBe(1.5);
  });
});

describe("recall", () => {
  it("brings every dwarf home with its load and ends the mission successfully", () => {
    const world = mission(1);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    run(world, 20);
    const carried = Array.from(world.dwarves.bagCount.subarray(0, world.dwarves.count)).reduce((a, b) => a + b, 0);
    const banked = Array.from(world.stock).reduce((a, b) => a + b, 0);
    world.enqueue({ kind: "recall" });
    world.update();
    expect(world.status).toBe("recalling");
    // Nobody keeps working or holds a reservation.
    for (let i = 0; i < world.dwarves.count; i++) {
      expect(world.dwarves.target[i]).toBe(-1);
      expect([DwarfState.Return, DwarfState.Home]).toContain(world.dwarves.state[i]);
    }
    const mined = world.minedTiles;
    run(world, 60);
    expect(world.status).toBe("succeeded");
    expect(world.minedTiles).toBe(mined);
    expect(Array.from(world.stock).reduce((a, b) => a + b, 0)).toBe(banked + carried);
    // Nothing changes after the end.
    const hash = world.hash();
    world.update();
    expect(world.hash()).toBe(hash);
  });

  it("pays the tier bonus on success and nothing on failure", () => {
    const won = mission(2);
    won.nextWaveThreat = Number.POSITIVE_INFINITY;
    run(won, 90);
    won.enqueue({ kind: "recall" });
    run(won, 60);
    expect(won.status).toBe("succeeded");
    const tier = won.tier;
    expect(tier).toBeGreaterThan(0);
    const pay = won.payout();
    for (let r = 0; r < RESOURCE_COUNT; r++) expect(pay[r]).toBe(Math.floor((won.stock[r] ?? 0) * payoutMultiplier(tier)));

    const lost = mission(2);
    run(lost, 20 * 60);
    expect(lost.status).toBe("failed");
    const kept = lost.payout();
    expect(Array.from(lost.stock).some((units) => units > 0)).toBe(true);
    for (let r = 0; r < RESOURCE_COUNT; r++) expect(kept[r]).toBe(0);
  });

  it("is ignored once the mission is over and replays deterministically", () => {
    const play = (): World => {
      const world = mission(3);
      run(world, 30);
      world.enqueue({ kind: "recall" });
      run(world, 120);
      return world;
    };
    const a = play();
    expect(["succeeded", "failed"]).toContain(a.status);
    expect(play().hash()).toBe(a.hash());
  });
});
