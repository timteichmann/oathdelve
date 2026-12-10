// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { SimEvent } from "./events.ts";
import { UNREACHABLE } from "./flow.ts";
import { asleep, BROOD_SECONDS, lairsAt, nestStands } from "./lairs.ts";
import { Resource } from "./resources.ts";
import { type MissionSetup, startMission } from "./setup.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

const SETUP: MissionSetup = { seed: 7, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] };

/** A dive past the muster, no cards or incidents, the band too tough to fall and no burrowers. */
function dive(seed = 7): World {
  const { world } = startMission({ ...SETUP, seed }, false, false);
  world.enqueue({ kind: "muster", boon: 0, weapon: "axe" });
  world.update();
  world.band.hp[0] = world.band.maxHp[0] = 1e9;
  world.mods.spawnSpacing = 1e9;
  return world;
}

/** Opens a straight tunnel from the shaft to lair `k`, up to its nest. */
function tunnelTo(world: World, k: number): void {
  const lair = world.lairs[k];
  if (!lair) throw new Error("no such lair");
  let x = world.campX;
  let y = world.campY;
  while (x !== lair.x || y !== lair.y) {
    if (Math.abs(lair.x - x) >= Math.abs(lair.y - y)) x += Math.sign(lair.x - x);
    else y += Math.sign(lair.y - y);
    if (x !== lair.x || y !== lair.y) world.enqueue({ kind: "dig", x, y });
  }
}

function run(world: World, seconds: number, onStep?: () => void): void {
  for (let s = 0; s < seconds * STEPS_PER_SECOND; s++) {
    world.update();
    onStep?.();
  }
}

describe("lairs", () => {
  it("lie sealed in the rock, with a nest and sleepers inside", () => {
    const world = dive();
    expect(world.lairs.length).toBe(lairsAt(1) + 1);
    for (const lair of world.lairs) {
      expect(lair.open).toBe(false);
      expect(nestStands(world, lair)).toBe(true);
      for (const i of lair.tiles) expect(world.flow.distance[i]).toBe(UNREACHABLE);
    }
    for (let e = 0; e < world.enemies.count; e++) expect(asleep(world, e)).toBe(true);
  });

  it("wake when a tunnel breaks in, and the sleepers come for the band", () => {
    const world = dive();
    tunnelTo(world, 1);
    let breached = 0;
    run(world, 1, () => {
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.LairBreached) breached++;
    });
    expect(breached).toBe(1);
    expect(world.lairs[1]?.open).toBe(true);
    let awake = 0;
    for (let e = 0; e < world.enemies.count; e++) if (!asleep(world, e)) awake++;
    expect(awake).toBeGreaterThan(0);
  });

  it("keep breeding while open, and a dug-out nest stops it and pays trophies", () => {
    const world = dive();
    tunnelTo(world, 1);
    run(world, 1);
    const spawned = world.enemies.spawned;
    run(world, 8 + 3 * BROOD_SECONDS);
    expect(world.enemies.spawned - spawned).toBeGreaterThanOrEqual(3);
    const lair = world.lairs[1];
    if (!lair) throw new Error("no lair");
    world.enqueue({ kind: "dig", x: lair.x, y: lair.y });
    world.update();
    expect(nestStands(world, lair)).toBe(false);
    const after = world.enemies.spawned;
    run(world, 3 * BROOD_SECONDS);
    expect(world.enemies.spawned).toBe(after);
  });

  it("pay trophies for a nest the band digs out", () => {
    const world = dive();
    const lair = world.lairs[1];
    if (!lair) throw new Error("no lair");
    tunnelTo(world, 1);
    run(world, 1);
    // Stand by the nest and push into it.
    const tile = lair.tiles.find((t) => Math.abs((t % world.map.width) - lair.x) + Math.abs(Math.floor(t / world.map.width) - lair.y) === 1);
    if (tile === undefined) throw new Error("no tile by the nest");
    const tx = tile % world.map.width;
    const ty = Math.floor(tile / world.map.width);
    world.band.x[0] = tx + 0.5;
    world.band.y[0] = ty + 0.5;
    world.enqueue({ kind: "move", x: Math.sign(lair.x - tx) * 64, y: Math.sign(lair.y - ty) * 64 });
    run(world, 6);
    expect(nestStands(world, lair)).toBe(false);
    expect(world.nestsCleared).toBe(1);
    expect(world.stock[Resource.Trophy]).toBeGreaterThanOrEqual(3);
  });

  it("set the Heartstone in the wall of its guard, so breaking it breaks the lair open", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const world = dive(seed);
      const w = world.map.width;
      const hx = world.heart % w;
      const hy = Math.floor(world.heart / w);
      const touching = world.lairs.some((l) => l.tiles.some((t) => Math.abs((t % w) - hx) + Math.abs(Math.floor(t / w) - hy) === 1));
      expect(touching, `seed ${seed}`).toBe(true);
    }
  });

  it("hatch at every nest still standing when the Heartstone is taken", () => {
    const world = dive();
    for (const lair of world.lairs.slice(1)) world.map.set(lair.x, lair.y, Tile.Floor);
    const before = world.enemies.spawned;
    world.wakeTheDeep(0, 0);
    const born = world.enemies.spawned - before;
    expect(born).toBe(world.wake);
    const lair = world.lairs[0];
    if (!lair) throw new Error("no lair");
    for (let e = world.enemies.count - born; e < world.enemies.count; e++) {
      expect(lair.tiles).toContain(world.map.index(Math.floor(world.enemies.x[e] ?? 0), Math.floor(world.enemies.y[e] ?? 0)));
    }
  });
});
