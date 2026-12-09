// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { BALLISTA_DAMAGE, BALLISTA_RELOAD, BALLISTA_RANGE } from "./defense.ts";
import { ENEMY_KINDS } from "./enemies.ts";
import { generateMine } from "./generate.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

/** An open field with the camp in the middle. */
function field(): World {
  const world = new World({ width: 40, height: 40, seed: 1 });
  for (let y = 1; y < 39; y++) for (let x = 1; x < 39; x++) world.map.set(x, y, Tile.Floor);
  world.campX = 20;
  world.campY = 20;
  world.flow.setGoals([world.map.index(20, 20)]);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  return world;
}

describe("the ballista", () => {
  it("shoots the nearest enemy in range and ignores those beyond", () => {
    const world = field();
    world.enemies.spawn(20.5 + BALLISTA_RANGE + 3, 20.5, 0); // out of range
    world.enemies.spawn(20.5 - 4, 20.5, 0); // nearest in range
    world.enemies.spawn(20.5, 20.5 + 5, 0);
    world.update();
    expect(world.enemies.hp[1]).toBe((ENEMY_KINDS[0]?.hp ?? 0) - BALLISTA_DAMAGE);
    expect(world.enemies.hp[0]).toBe(ENEMY_KINDS[0]?.hp);
    expect(world.enemies.hp[2]).toBe(ENEMY_KINDS[0]?.hp);
    expect(world.defense.cooldowns[0]).toBe(BALLISTA_RELOAD);
  });

  it("kills enemies and banks their trophies", () => {
    const world = field();
    world.enemies.spawn(17.5, 20.5, 0);
    world.enemies.spawn(23.5, 20.5, 1);
    for (let s = 0; s < 20 * STEPS_PER_SECOND && world.enemies.count > 0; s++) world.update();
    expect(world.enemies.count).toBe(0);
    expect(world.kills).toBe(2);
    expect(world.stock[Resource.Trophy]).toBe((ENEMY_KINDS[0]?.trophies ?? 0) + (ENEMY_KINDS[1]?.trophies ?? 0));
  });
});

describe("a defended mission", () => {
  it("holds the first waves but falls in the end, deterministically", () => {
    const run = (): World => {
      const world = new World({ width: 64, height: 96, seed: 1, offers: false });
      generateMine(world);
      world.spawnDwarves(6);
      for (let s = 0; s < 20 * 60 * STEPS_PER_SECOND && world.status === "running"; s++) world.update();
      return world;
    };
    const a = run();
    expect(a.wave).toBeGreaterThanOrEqual(2);
    expect(a.kills).toBeGreaterThan(0);
    expect(a.status).toBe("failed");
    expect(run().hash()).toBe(a.hash());
  });
});
