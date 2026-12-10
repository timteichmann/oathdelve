// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { timed } from "../../tools/warn-if-slow.ts";
import { chooseWork, DwarfState } from "./dwarves.ts";
import { generateMine } from "./generate.ts";
import { RESOURCE_COUNT } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

/** A mission without waves: these tests are about mining. */
function mission(seed: number, dwarves: number): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(dwarves);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  return world;
}

function sum(values: ArrayLike<number>): number {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i] ?? 0;
  return total;
}

describe("dwarves", () => {
  it("walk to rich ore rather than mining plain rock next to them", () => {
    const world = new World({ width: 20, height: 5, seed: 1 });
    const { map } = world;
    for (let x = 5; x <= 14; x++) map.set(x, 2, Tile.Floor);
    map.set(15, 2, Tile.Gold);
    world.campX = 9;
    world.campY = 2;
    world.flow.setGoals([map.index(9, 2)]);
    world.dwarves.spawn(9.5, 2.5);
    expect(chooseWork(world, 0)).toBe(true);
    expect(world.dwarves.target[0]).toBe(map.index(15, 2));
    expect(world.reserved[map.index(15, 2)]).toBe(0);
  });

  it("never share a rock face and never stand in rock", () => {
    const world = mission(4, 8);
    for (let s = 0; s < 90 * STEPS_PER_SECOND; s++) {
      world.update();
      const { dwarves, map } = world;
      const targets = new Set<number>();
      for (let i = 0; i < dwarves.count; i++) {
        expect(map.isOpen(Math.floor(dwarves.x[i] ?? 0), Math.floor(dwarves.y[i] ?? 0))).toBe(true);
        const t = dwarves.target[i] ?? -1;
        if (t < 0) continue;
        expect(targets.has(t)).toBe(false);
        targets.add(t);
        expect(world.reserved[t]).toBe(i);
      }
    }
  });

  it("mine, carry back and bank everything they dig, gaining experience and threat", () => {
    const world = mission(1, 6);
    for (let s = 0; s < 120 * STEPS_PER_SECOND; s++) world.update();
    const carried = sum(world.dwarves.bag.subarray(0, world.dwarves.count * RESOURCE_COUNT));
    expect(world.minedTiles).toBeGreaterThan(100);
    expect(sum(world.stock)).toBeGreaterThan(100);
    expect(sum(world.stock) + carried).toBe(world.unitsMined);
    expect(world.level).toBeGreaterThan(1);
    expect(world.pendingLevelUps).toBe(world.level - 1);
    expect(world.threat).toBeGreaterThan(0);
    // Some dwarves are out working at any time.
    const states = Array.from(world.dwarves.state.subarray(0, world.dwarves.count));
    expect(states.some((st) => st !== DwarfState.Idle)).toBe(true);
  });

  it("is deterministic", () => {
    const a = mission(9, 6);
    const b = mission(9, 6);
    for (let s = 0; s < 60 * STEPS_PER_SECOND; s++) {
      a.update();
      b.update();
    }
    expect(a.hash()).toBe(b.hash());
  });

  it("steps twelve dwarves within budget (warns only)", () => {
    const world = mission(2, 12);
    for (let s = 0; s < 600; s++) world.update();
    timed("600 steps with 12 dwarves", 100, () => {
      for (let s = 0; s < 600; s++) world.update();
    });
    expect(world.step).toBe(1200);
  });
});

describe("dig orders", () => {
  /** A corridor from the camp at (9, 2) to gold at (15, 2), rock all round, under the player's orders. */
  function corridor(): World {
    const world = new World({ width: 20, height: 5, seed: 1, offers: false });
    const { map } = world;
    for (let x = 5; x <= 14; x++) map.set(x, 2, Tile.Floor);
    map.set(15, 2, Tile.Gold);
    world.campX = 9;
    world.campY = 2;
    world.flow.setGoals([map.index(9, 2)]);
    world.orders = true;
    world.dwarves.spawn(9.5, 2.5);
    return world;
  }

  it("leave unmarked rock alone, even rich ore", () => {
    const world = corridor();
    expect(chooseWork(world, 0)).toBe(false);
  });

  it("dig marked rock, and only that", () => {
    const world = corridor();
    world.enqueue({ kind: "mark", x: 9, y: 1, on: true });
    world.update();
    expect(world.marked[world.map.index(9, 1)]).toBe(1);
    expect(world.dwarves.target[0]).toBe(world.map.index(9, 1));
  });

  it("refuse marks on open ground and take marks back", () => {
    const world = corridor();
    expect(world.mark(9, 2, true)).toBe(false);
    expect(world.mark(15, 2, true)).toBe(true);
    expect(world.mark(15, 2, false)).toBe(true);
    expect(world.marked[world.map.index(15, 2)]).toBe(0);
  });

  it("walk back to the camp when nothing is left to dig", () => {
    const world = corridor();
    world.dwarves.x[0] = 14.5;
    for (let s = 0; s < 4 * STEPS_PER_SECOND; s++) world.update();
    expect(world.dwarves.x[0]).toBeLessThan(13);
  });

  it("break marked rock open and bank what it held", () => {
    const world = corridor();
    world.mark(15, 2, true);
    for (let s = 0; s < 60 * STEPS_PER_SECOND && world.stock.every((u) => u === 0); s++) world.update();
    expect(world.map.isOpen(15, 2)).toBe(true);
    expect(sum(world.stock)).toBeGreaterThan(0);
  });
});
