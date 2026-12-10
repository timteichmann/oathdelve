// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { DWARF_SPEED, DwarfState, HEART_CARRY_SPEED } from "./dwarves.ts";
import { SimEvent } from "./events.ts";
import { generateMine } from "./generate.ts";
import { Resource, RESOURCE_COUNT } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { DANGER_TIERS, dangerTier, DEEP_WAKES_FACTOR, payoutMultiplier, RETREAT_KEEP, STEPS_PER_SECOND, waveSize, World } from "./world.ts";

function mission(seed: number): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(6);
  return world;
}

function run(world: World, seconds: number): void {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && !world.over; s++) {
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
  it("brings every dwarf home with its load and ends the mission in a retreat", () => {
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
    expect(world.status).toBe("retreated");
    expect(world.minedTiles).toBe(mined);
    expect(Array.from(world.stock).reduce((a, b) => a + b, 0)).toBe(banked + carried);
    // Nothing changes after the end.
    const hash = world.hash();
    world.update();
    expect(world.hash()).toBe(hash);
  });

  it("keeps half the loot after a retreat, without the tier bonus, and nothing on failure", () => {
    const back = mission(2);
    back.nextWaveThreat = Number.POSITIVE_INFINITY;
    back.mods.heartPull = 0;
    run(back, 90);
    back.enqueue({ kind: "recall" });
    run(back, 60);
    expect(back.status).toBe("retreated");
    expect(back.tier).toBeGreaterThan(0);
    const pay = back.payout();
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      expect(pay[r]).toBe(r === Resource.Scroll ? 0 : Math.floor((back.stock[r] ?? 0) * RETREAT_KEEP));
    }
    expect(back.scrollsEarned()).toBe(0);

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
    expect(["retreated", "failed"]).toContain(a.status);
    expect(play().hash()).toBe(a.hash());
  });
});

describe("the Heartstone", () => {
  it("lies in solid rock about its distance from the camp", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const world = mission(seed);
      expect(world.map.kind[world.heart]).toBe(Tile.Heartstone);
      const x = world.heart % world.map.width;
      expect(Math.abs(world.campDistance(x, (world.heart - x) / world.map.width) - world.heartDistance)).toBeLessThanOrEqual(1.5);
    }
  });

  it("wakes the deep when broken and wins the mission at the camp, with the tier bonus", () => {
    const world = mission(4);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    let woke = -1;
    for (let s = 0; s < 20 * 60 * STEPS_PER_SECOND && !world.over; s++) {
      const wave = world.wave;
      world.update();
      for (let k = 0; k < world.events.count; k++) {
        if (world.events.kind[k] !== SimEvent.DeepWakes) continue;
        woke = world.step;
        expect(world.heartCarrier).toBeGreaterThanOrEqual(0);
        expect(world.wave).toBe(wave + 1);
        expect(world.emerging).toBe(Math.round(DEEP_WAKES_FACTOR * waveSize(world.wave)));
        expect(world.wakeLeft).toBe(world.emerging);
      }
    }
    expect(woke).toBeGreaterThan(0);
    expect(world.status).toBe("won");
    expect(world.map.kind[world.heart]).toBe(Tile.Floor);
    // Everyone climbs out with what they carried.
    for (let i = 0; i < world.dwarves.count; i++) expect(world.dwarves.bagCount[i]).toBe(0);
    const pay = world.payout();
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      expect(pay[r]).toBe(r === Resource.Scroll ? 0 : Math.floor((world.stock[r] ?? 0) * payoutMultiplier(world.tier)));
    }
    expect(world.scrollsEarned()).toBe(world.heartScrolls + (world.stock[Resource.Scroll] ?? 0));
  });

  it("is carried home slowly while the deep's wake bursts out near the camp", () => {
    const world = mission(4);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    const heartDistance = world.campDistance(world.heart % world.map.width, Math.floor(world.heart / world.map.width));
    const emerged: number[] = [];
    let carrierStep = 0;
    for (let s = 0; s < 20 * 60 * STEPS_PER_SECOND && !world.over; s++) {
      const c = world.heartCarrier;
      const x = c >= 0 ? (world.dwarves.x[c] ?? 0) : 0;
      const y = c >= 0 ? (world.dwarves.y[c] ?? 0) : 0;
      world.update();
      if (c >= 0 && world.heartCarrier === c && world.dwarves.state[c] === DwarfState.Return) {
        carrierStep = Math.max(carrierStep, Math.hypot((world.dwarves.x[c] ?? 0) - x, (world.dwarves.y[c] ?? 0) - y));
      }
      for (let k = 0; k < world.events.count; k++) {
        if (world.events.kind[k] === SimEvent.Emerge && world.heartCarrier >= 0) emerged.push(world.campDistance(Math.floor(world.events.x[k] ?? 0), Math.floor(world.events.y[k] ?? 0)));
      }
    }
    expect(world.status).toBe("won");
    // Laden: slower than a free dwarf.
    expect(carrierStep).toBeLessThanOrEqual((HEART_CARRY_SPEED * DWARF_SPEED * world.mods.dwarfSpeed) / STEPS_PER_SECOND + 1e-9);
    // The wake comes out of the rock much closer to the camp than the Heartstone lay.
    expect(emerged.length).toBeGreaterThan(0);
    for (const d of emerged) expect(d).toBeLessThan(heartDistance - 5);
  });
});
