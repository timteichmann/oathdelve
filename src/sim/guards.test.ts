// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { atPost, DwarfState, postOf } from "./dwarves.ts";
import { SimEvent } from "./events.ts";
import { generateMine } from "./generate.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed: number): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(5);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  return world;
}

const run = (world: World, seconds: number): void => {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && !world.over; s++) world.update();
};

const guarding = (world: World): number[] =>
  Array.from({ length: world.dwarves.count }, (_, i) => i).filter((i) => world.dwarves.state[i] === DwarfState.Guard);

describe("guards", () => {
  it("leave work, bank their bags and stand at their posts", () => {
    const world = mission(1);
    run(world, 40);
    world.enqueue({ kind: "guards", count: 2 });
    run(world, 30);
    const guards = guarding(world);
    expect(guards).toHaveLength(2);
    guards.forEach((i, k) => {
      expect(atPost(world, i)).toBe(true);
      expect([world.dwarves.x[i], world.dwarves.y[i]]).toEqual(postOf(world, k));
      expect(world.dwarves.bagCount[i]).toBe(0);
      expect(world.dwarves.target[i]).toBe(-1);
    });
    // The others keep mining.
    expect(world.dwarves.state.subarray(0, 5).filter((s) => s === DwarfState.Mine || s === DwarfState.Walk || s === DwarfState.Return).length).toBeGreaterThan(0);
  });

  it("strike enemies in reach, even without ballistas", () => {
    const world = mission(2);
    world.mods.ballistas = 0;
    world.enqueue({ kind: "guards", count: 3 });
    run(world, 10);
    for (let k = 0; k < 6; k++) world.enemies.spawn(world.campX + 0.5 + (k % 3) - 1, world.campY + 3.5, 0);
    let strikes = 0;
    for (let s = 0; s < 10 * STEPS_PER_SECOND; s++) {
      world.update();
      for (let e = 0; e < world.events.count; e++) if (world.events.kind[e] === SimEvent.Strike) strikes++;
    }
    expect(strikes).toBeGreaterThan(0);
    expect(world.kills).toBe(6);
  });

  it("go back to work when released, and never take the Heartstone's carrier", () => {
    const world = mission(3);
    world.enqueue({ kind: "guards", count: 5 });
    run(world, 20);
    expect(guarding(world)).toHaveLength(5);
    world.enqueue({ kind: "guards", count: 1 });
    run(world, 5);
    expect(guarding(world)).toHaveLength(1);
    world.enqueue({ kind: "guards", count: 99 });
    world.update();
    expect(world.guards).toBe(5);

    const carried = mission(4);
    run(carried, 20);
    carried.heartCarrier = 0;
    carried.enqueue({ kind: "guards", count: 5 });
    carried.update();
    expect(carried.dwarves.state[0]).not.toBe(DwarfState.Guard);
    expect(guarding(carried)).toHaveLength(4);
  });

  it("come home on a recall like everyone else", () => {
    const world = mission(5);
    world.enqueue({ kind: "guards", count: 2 });
    run(world, 30);
    world.enqueue({ kind: "recall" });
    run(world, 60);
    expect(world.status).toBe("retreated");
  });
});
