// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { SimEvent } from "./events.ts";
import { UNREACHABLE } from "./flow.ts";
import { WALL_STONE } from "./dwarves.ts";
import { asleep, awake, BROOD_SECONDS, lairsAt, nestStands } from "./lairs.ts";
import { offerOaths, oathProgress } from "./oaths.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { startMission, type MissionSetup } from "./setup.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

const SETUP: MissionSetup = { seed: 7, depth: 1, dwarves: 5, hall: 1, smithy: 0, smelter: 0, runes: [], orders: true };

/** Opens a straight tunnel from the camp to lair `k`, up to its nest. */
function tunnelTo(world: World, k: number): void {
  const lair = world.lairs[k];
  if (!lair) throw new Error("no such lair");
  let x = world.campX;
  let y = world.campY;
  while (x !== lair.x || y !== lair.y) {
    if (Math.abs(lair.x - x) >= Math.abs(lair.y - y)) x += Math.sign(lair.x - x);
    else y += Math.sign(lair.y - y);
    // Up to the nest, not through it.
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
  it("lie sealed in the rock, out of reach of the camp, with sleepers inside", () => {
    const { world } = startMission(SETUP, false, false);
    world.update();
    expect(world.lairs.length).toBe(lairsAt(1) + 1);
    for (const lair of world.lairs) {
      expect(lair.open).toBe(false);
      for (const i of lair.tiles) expect(world.flow.distance[i]).toBe(UNREACHABLE);
    }
    expect(world.enemies.count).toBeGreaterThan(0);
    expect(awake(world)).toBe(0);
  });

  it("come only with dig orders", () => {
    const { world } = startMission({ ...SETUP, orders: false }, false, false);
    expect(world.lairs.length).toBe(0);
    expect(world.enemies.count).toBe(0);
  });

  it("wake when a tunnel breaks in, and the sleepers make for the camp", () => {
    const { world } = startMission(SETUP, false, false);
    tunnelTo(world, 0);
    let breached = 0;
    run(world, 1, () => {
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.LairBreached) breached++;
    });
    expect(breached).toBe(1);
    expect(world.lairs[0]?.open).toBe(true);
    expect(world.lairs.slice(1).every((l) => !l.open)).toBe(true);
    const sleepers = world.enemies.count - awake(world);
    expect(awake(world)).toBeGreaterThan(0);
    // The ones of the open lair walk toward the camp.
    let before = 0;
    for (let e = 0; e < world.enemies.count; e++) if (!asleep(world, e)) before += world.flow.at(Math.floor(world.enemies.x[e] ?? 0), Math.floor(world.enemies.y[e] ?? 0));
    run(world, 2);
    let after = 0;
    for (let e = 0; e < world.enemies.count; e++) if (!asleep(world, e)) after += world.flow.at(Math.floor(world.enemies.x[e] ?? 0), Math.floor(world.enemies.y[e] ?? 0));
    expect(after).toBeLessThan(before);
    expect(world.enemies.count - awake(world)).toBe(sleepers);
  });

  it("keep breeding once open", () => {
    const { world } = startMission(SETUP, false, false);
    world.campHp = world.campMaxHp = 1e9;
    tunnelTo(world, 0);
    run(world, 1);
    const spawned = world.enemies.spawned;
    run(world, 8 + 3 * BROOD_SECONDS);
    expect(world.enemies.spawned - spawned).toBeGreaterThanOrEqual(3);
  });

  it("turn out the same for the same seed and orders", () => {
    const a = startMission(SETUP, false, false).world;
    const b = startMission(SETUP, false, false).world;
    tunnelTo(a, 1);
    tunnelTo(b, 1);
    run(a, 20);
    run(b, 20);
    expect(a.hash()).toBe(b.hash());
  });

  it("are spread from near the camp to far out, one by the Heartstone", () => {
    const { world } = startMission(SETUP, false, false);
    const distances = world.lairs.map((l) => world.campDistance(l.x, l.y));
    expect(Math.min(...distances)).toBeLessThan(14);
    expect(Math.max(...distances)).toBeGreaterThan(25);
    const hx = world.heart % world.map.width;
    const hy = Math.floor(world.heart / world.map.width);
    expect(world.lairs.some((l) => Math.abs(l.x - hx) + Math.abs(l.y - hy) <= 9)).toBe(true);
  });
});

describe("sealing and clearing lairs", () => {
  it("each lair has a nest in its middle", () => {
    const { world } = startMission(SETUP, false, false);
    for (const lair of world.lairs) expect(nestStands(world, lair)).toBe(true);
  });

  it("a wall across the tunnel seals a breached lair: no more breeding until it is opened again", () => {
    const { world } = startMission(SETUP, false, false);
    world.campHp = world.campMaxHp = 1e9;
    world.stock[Resource.Stone] = 100;
    tunnelTo(world, 0);
    run(world, 1);
    expect(world.lairs[0]?.open).toBe(true);
    // Wall off the tunnel's first tile out of the camp's cave.
    const lair = world.lairs[0];
    if (!lair) throw new Error("no lair");
    let x = world.campX;
    let y = world.campY;
    while (world.campDistance(x, y) < 6.5) {
      if (Math.abs(lair.x - x) >= Math.abs(lair.y - y)) x += Math.sign(lair.x - x);
      else y += Math.sign(lair.y - y);
    }
    expect(world.orderWall(x, y, true)).toBe(true);
    let built = false;
    run(world, 60, () => {
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.WallBuilt) built = true;
    });
    expect(built).toBe(true);
    expect(world.map.kind[world.map.index(x, y)]).toBe(Tile.Wall);
    expect(world.stock[Resource.Stone]).toBe(100 - WALL_STONE);
    run(world, 1);
    expect(world.lairs[0]?.open).toBe(false);
    const spawned = world.enemies.spawned;
    run(world, 3 * BROOD_SECONDS);
    expect(world.enemies.spawned).toBe(spawned);
  });

  it("no wall is built without the stone for it, nor in the camp", () => {
    const { world } = startMission(SETUP, false, false);
    expect(world.orderWall(world.campX + 1, world.campY, true)).toBe(false);
    expect(world.orderWall(world.campX + 4, world.campY, true)).toBe(true);
    run(world, 20);
    expect(world.map.kind[world.map.index(world.campX + 4, world.campY)]).toBe(Tile.Floor);
  });

  it("a dug-out nest yields trophies and its lair breeds no more", () => {
    const { world } = startMission(SETUP, false, false);
    world.campHp = world.campMaxHp = 1e9;
    tunnelTo(world, 0);
    const lair = world.lairs[0];
    if (!lair) throw new Error("no lair");
    world.enqueue({ kind: "mark", x: lair.x, y: lair.y, on: true });
    let cleared = false;
    run(world, 120, () => {
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.LairCleared) cleared = true;
    });
    expect(cleared).toBe(true);
    expect(nestStands(world, lair)).toBe(false);
    expect(world.stock[Resource.Trophy]).toBeGreaterThanOrEqual(3);
    const spawned = world.enemies.spawned;
    run(world, 3 * BROOD_SECONDS);
    expect(world.enemies.spawned).toBe(spawned);
  });
});

describe("walls", () => {
  it("stand even where the tunnel was ordered dug", () => {
    const { world } = startMission(SETUP, false, false);
    const x = world.campX;
    const y = world.campY - 6;
    world.stock[Resource.Stone] = 10;
    for (let k = 5; k <= 7; k++) world.mark(x, world.campY - k, true);
    run(world, 30);
    expect(world.map.isOpen(x, y)).toBe(true);
    world.orderWall(x, y, true);
    run(world, 40);
    expect(world.map.kind[world.map.index(x, y)]).toBe(Tile.Wall);
  });
});

describe("the deep's wake under dig orders", () => {
  it("hatches at every nest still standing, none at cleared ones", () => {
    const { world } = startMission(SETUP, false, false);
    const before = world.enemies.spawned;
    // Clear all but one nest.
    for (const lair of world.lairs.slice(1)) world.map.set(lair.x, lair.y, Tile.Floor);
    world.wakeTheDeep(0, 0);
    const born = world.enemies.spawned - before;
    expect(born).toBeGreaterThan(0);
    const lair = world.lairs[0];
    if (!lair) throw new Error("no lair");
    for (let e = world.enemies.count - born; e < world.enemies.count; e++) {
      expect(lair.tiles).toContain(world.map.index(Math.floor(world.enemies.x[e] ?? 0), Math.floor(world.enemies.y[e] ?? 0)));
    }
  });
});

describe("oaths under dig orders", () => {
  it("offer digging out nests instead of holding waves, and count the nests", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { world } = startMission({ ...SETUP, seed }, false, false);
      offerOaths(world);
      expect(world.oathOffer.some((o) => o.goal === "waves")).toBe(false);
    }
    expect(oathProgress(startMission(SETUP, false, false).world, { goal: "nests", difficulty: 0, target: 1, scrolls: 1 })).toBe(0);
  });
});

describe("the Heartstone's guard", () => {
  it("has the Heartstone in its wall, so breaking it free breaks the lair open", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { world } = startMission({ ...SETUP, seed }, false, false);
      const w = world.map.width;
      const hx = world.heart % w;
      const hy = Math.floor(world.heart / w);
      const touching = world.lairs.some((l) => l.tiles.some((t) => Math.abs((t % w) - hx) + Math.abs(Math.floor(t / w) - hy) === 1));
      expect(touching, `seed ${seed}`).toBe(true);
    }
  });
});
