// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { joinBand } from "./band.ts";
import { BIOMES, biomeOf, creatureShares } from "./biomes.ts";
import { Enemy } from "./enemies.ts";
import { afterBreak, caveIns, CAVE_IN_EVERY, CAVE_IN_FIRST, SPORE_HURT, WADE, wading } from "./hazards.ts";
import { startMission } from "./setup.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

/** An open hall with one dwarf at (6, 5); no burrowers. */
function hall(): World {
  const world = new World({ width: 40, height: 12, seed: 3, offers: false });
  for (let y = 1; y < 11; y++) for (let x = 1; x < 39; x++) world.map.set(x, y, Tile.Floor);
  world.campX = 6;
  world.campY = 5;
  joinBand(world, 6.5, 5.5);
  world.mods.spawnSpacing = 1e9;
  return world;
}

describe("biomes", () => {
  it("come two depths each, the halls first", () => {
    expect([1, 2, 3, 4, 9, 10].map(biomeOf)).toEqual([0, 0, 1, 1, 4, 4]);
    expect(BIOMES[0]?.id).toBe("halls");
  });

  it("bring their own creature and keep the earlier ones, rarer", () => {
    expect(creatureShares(0)).toEqual([]);
    const deep = creatureShares(3);
    expect(deep.map(([k]) => k)).toEqual([Enemy.Lurker, Enemy.Shellback, Enemy.Sapper]);
    expect(deep[2]?.[1]).toBeGreaterThan(deep[0]?.[1] ?? 1);
  });

  it("sow their hazards into the rock deeper down, none in the halls", () => {
    const top = startMission({ seed: 4, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] }, false, false).world;
    const grotto = startMission({ seed: 4, depth: 3, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] }, false, false).world;
    expect(top.map.kind.includes(Tile.Spore)).toBe(false);
    expect(grotto.map.kind.includes(Tile.Spore)).toBe(true);
  });
});

describe("hazards", () => {
  it("a spore pocket bursts the rock round it open and hurts dwarves near", () => {
    const world = hall();
    world.map.set(8, 0, Tile.Rock);
    const hp = world.band.hp[0] ?? 0;
    afterBreak(world, Tile.Spore, 7, 5);
    expect(world.band.hp[0]).toBe(hp - SPORE_HURT);
  });

  it("a spring floods the tunnel round it, and wading is slow", () => {
    const world = hall();
    afterBreak(world, Tile.Spring, 20, 5);
    expect(wading(world, 20.5, 5.5)).toBe(WADE);
    expect(wading(world, 6.5, 5.5)).toBe(1);
  });

  it("cave-ins fill tunnels far from the shaft with rubble, never where anyone stands", () => {
    const world = startMission({ seed: 9, depth: 9, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] }, false, false).world;
    world.enqueue({ kind: "muster", boon: 0, weapon: "axe" });
    world.update();
    // A long open hall far from the shaft.
    for (let x = 4; x < 60; x++) for (let y = 4; y < 7; y++) world.map.set(x, y, Tile.Floor);
    world.step = CAVE_IN_FIRST * CAVE_IN_EVERY * STEPS_PER_SECOND;
    let rubble = 0;
    for (let k = 0; k < 10 && rubble === 0; k++) {
      caveIns(world);
      rubble = world.map.kind.reduce((n, kind) => n + (kind === Tile.Rubble ? 1 : 0), 0);
      world.step += CAVE_IN_EVERY * STEPS_PER_SECOND;
    }
    expect(rubble).toBeGreaterThan(0);
    const lead = world.leader;
    expect(world.map.isOpen(Math.floor(world.band.x[lead] ?? 0), Math.floor(world.band.y[lead] ?? 0))).toBe(true);
  });
});
