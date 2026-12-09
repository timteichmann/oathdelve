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
