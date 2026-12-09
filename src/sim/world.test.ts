// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { timed } from "../../tools/warn-if-slow.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

const W = 48;
const H = 80;
const CAMP_X = 24;
const CAMP_Y = 40;

/** A cavern around the camp with four tunnels to the edges, swarmed by n enemies. */
function scenario(seed: number, n: number): World {
  const world = new World({ width: W, height: H, seed });
  const { map, rng } = world;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const dx = x - CAMP_X;
      const dy = y - CAMP_Y;
      const cavern = dx * dx + dy * dy < 64;
      const tunnel = (Math.abs(dx) <= 1 && y > 2) || (Math.abs(dy) <= 1 && x > 2);
      if (cavern || tunnel) map.set(x, y, Tile.Floor);
    }
  }
  world.flow.setGoals([map.index(CAMP_X, CAMP_Y)]);
  for (let k = 0; k < n; k++) {
    // Start near one of the four tunnel ends.
    const end = rng.int(4);
    const along = rng.range(0, 10);
    const across = rng.range(-1, 2);
    const x = end === 0 ? 3 + along : end === 1 ? W - 4 - along : CAMP_X + across;
    const y = end === 2 ? 3 + along : end === 3 ? H - 4 - along : CAMP_Y + across;
    world.enemies.spawn(x, y, 0, 10);
  }
  return world;
}

function runSteps(world: World, steps: number): void {
  for (let s = 0; s < steps; s++) world.update();
}

describe("World", () => {
  it("is deterministic: the same seed gives the same state, step by step", () => {
    const a = scenario(42, 300);
    const b = scenario(42, 300);
    for (let s = 0; s < 600; s++) {
      a.update();
      b.update();
      if (s % 50 === 0) expect(a.hash()).toBe(b.hash());
    }
    expect(a.hash()).toBe(b.hash());
    expect(scenario(43, 300).hash()).not.toBe(scenario(42, 300).hash());
  });

  it("brings a crowd through the tunnels to the camp without entering rock", () => {
    const world = scenario(1, 300);
    for (let s = 0; s < 120 * STEPS_PER_SECOND && world.enemies.count > 0; s++) {
      world.update();
      const { enemies, map } = world;
      for (let i = 0; i < enemies.count; i++) {
        expect(map.isOpen(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0))).toBe(true);
      }
    }
    expect(world.arrived).toBe(300);
    expect(world.enemies.count).toBe(0);
  });

  it("lets enemies through once mining opens a tunnel to them", () => {
    const world = scenario(2, 0);
    const { map } = world;
    // A sealed pocket two tiles to the right of the cavern's edge.
    for (let x = 36; x < 40; x++) for (let y = 30; y < 34; y++) map.set(x, y, Tile.Floor);
    for (let k = 0; k < 10; k++) world.enemies.spawn(37 + (k % 3) * 0.5, 31 + Math.floor(k / 3) * 0.5, 0, 10);
    runSteps(world, 5 * STEPS_PER_SECOND);
    expect(world.arrived).toBe(0);
    // Dig from the pocket down to the eastern tunnel (row 40, x > 2).
    for (let y = 34; y < 39; y++) map.mine(37, y, 1000);
    runSteps(world, 60 * STEPS_PER_SECOND);
    expect(world.arrived).toBe(10);
  });

  it("steps 1000 enemies within budget (warns only)", () => {
    const world = scenario(3, 1000);
    runSteps(world, 60);
    timed("world step with 1000 enemies (x60)", 60, () => runSteps(world, 60));
    expect(world.step).toBe(120);
  });
});
