// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { timed } from "../../tools/warn-if-slow.ts";
import { Tile } from "./tilemap.ts";
import { SimEvent } from "./events.ts";
import { generateMine } from "./generate.ts";
import { ATTACK_DISTANCE, CAMP_HP, EMERGE_MIN_DISTANCE, STEPS_PER_SECOND, waveSize, World } from "./world.ts";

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
  // No waves unless a test asks for them.
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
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
    world.campHp = 1e9; // this test is about walking, not about the camp falling
    for (let s = 0; s < 120 * STEPS_PER_SECOND; s++) {
      world.update();
      const { enemies, map } = world;
      for (let i = 0; i < enemies.count; i++) {
        expect(map.isOpen(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0))).toBe(true);
      }
    }
    // The whole crowd has gathered around the camp (within the cavern).
    const { enemies, flow } = world;
    let attacking = 0;
    for (let i = 0; i < enemies.count; i++) {
      const d = flow.at(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0));
      expect(d).toBeLessThan(110);
      if (d <= ATTACK_DISTANCE) attacking++;
    }
    expect(enemies.count).toBe(300);
    expect(attacking).toBeGreaterThan(20);
    expect(world.campHp).toBeLessThan(1e9);
  });

  it("lets enemies through once mining opens a tunnel to them", () => {
    const world = scenario(2, 0);
    const { map } = world;
    // A sealed pocket two tiles to the right of the cavern's edge.
    for (let x = 36; x < 40; x++) for (let y = 30; y < 34; y++) map.set(x, y, Tile.Floor);
    for (let k = 0; k < 10; k++) world.enemies.spawn(37 + (k % 3) * 0.5, 31 + Math.floor(k / 3) * 0.5, 0, 10);
    runSteps(world, 5 * STEPS_PER_SECOND);
    expect(world.campHp).toBe(CAMP_HP);
    // Dig from the pocket down to the eastern tunnel (row 40, x > 2).
    for (let y = 34; y < 39; y++) map.mine(37, y, 1000);
    runSteps(world, 30 * STEPS_PER_SECOND);
    expect(world.campHp).toBeLessThan(CAMP_HP);
  });

  it("starts a wave when the threat crosses a threshold, enemies emerging one by one", () => {
    const world = scenario(5, 0);
    world.nextWaveThreat = 60;
    runSteps(world, 60);
    expect(world.wave).toBe(0);
    world.threat = 60;
    runSteps(world, 1);
    expect(world.wave).toBe(1);
    expect(world.enemies.count + world.emerging).toBe(waveSize(1));
    runSteps(world, 15 * waveSize(1));
    expect(world.enemies.count).toBe(waveSize(1));
    expect(world.emerging).toBe(0);
    world.threat = world.nextWaveThreat;
    runSteps(world, 1);
    expect(world.wave).toBe(2);
  });

  it("lets enemies emerge only from stone faces far from the shaft", () => {
    const stone = (world: World, x: number, y: number): boolean => {
      const k = world.map.kind[world.map.index(x, y)];
      return k !== Tile.Floor && k !== Tile.Bedrock && k !== Tile.Vault;
    };
    for (let seed = 1; seed <= 20; seed++) {
      const world = new World({ width: 64, height: 96, seed, offers: false });
      generateMine(world);
      world.threat = 60;
      let emerged = 0;
      for (let s = 0; s < 15 * waveSize(1) + 1; s++) {
        world.update();
        const { events } = world;
        for (let e = 0; e < events.count; e++) {
          if (events.kind[e] !== SimEvent.Emerge) continue;
          emerged++;
          const x = events.x[e] ?? 0;
          const y = events.y[e] ?? 0;
          const tx = Math.floor(x);
          const ty = Math.floor(y);
          expect(world.map.isOpen(tx, ty)).toBe(true);
          expect(world.flow.at(tx, ty)).toBeGreaterThanOrEqual(EMERGE_MIN_DISTANCE);
          // Within a few tenths of a tile of the stone it came out of.
          const touching =
            (x - tx > 0.75 && stone(world, tx + 1, ty)) ||
            (x - tx < 0.25 && stone(world, tx - 1, ty)) ||
            (y - ty > 0.75 && stone(world, tx, ty + 1)) ||
            (y - ty < 0.25 && stone(world, tx, ty - 1));
          expect(touching).toBe(true);
        }
      }
      expect(emerged).toBe(waveSize(1));
    }
  });

  it("uses the farthest stone faces when none are far enough", () => {
    const world = new World({ width: 16, height: 16, seed: 1, offers: false });
    // A short corridor from the shaft at (3, 8) to (8, 8), in solid rock.
    for (let x = 3; x <= 8; x++) world.map.set(x, 8, Tile.Floor);
    world.flow.setGoals([world.map.index(3, 8)]);
    world.threat = 60;
    runSteps(world, 15 * waveSize(1) + 1);
    expect(world.enemies.count).toBe(waveSize(1));
    for (let i = 0; i < world.enemies.count; i++) {
      // Born at the dead end (the walking may have moved them a little since).
      expect(world.enemies.x[i] ?? 0).toBeGreaterThan(5);
    }
  });

  it("fails the mission when the camp falls, and then stops", () => {
    const world = scenario(6, 200);
    runSteps(world, 120 * STEPS_PER_SECOND);
    expect(world.status).toBe("failed");
    expect(world.campHp).toBe(0);
    const step = world.step;
    const hash = world.hash();
    runSteps(world, 10);
    expect(world.step).toBe(step);
    expect(world.hash()).toBe(hash);
  });

  it("steps 1000 enemies within budget (warns only)", () => {
    const world = scenario(3, 1000);
    runSteps(world, 60);
    timed("world step with 1000 enemies (x60)", 60, () => runSteps(world, 60));
    expect(world.step).toBe(120);
  });
});
