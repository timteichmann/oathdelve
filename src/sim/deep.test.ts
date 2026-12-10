// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The deeper biomes: dwarves' hit points, the new creatures and the hazards.

import { describe, expect, it } from "vitest";
import { BIOMES, biomeOf, creatureShares, hasHazard } from "./biomes.ts";
import { damageEnemy } from "./defense.ts";
import { DWARF_HP, DwarfState, hurtDwarf, living } from "./dwarves.ts";
import { Enemy, ENEMY_KINDS } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { generateMine } from "./generate.ts";
import { afterBreak, caveIns, CAVE_IN_EVERY, sowHazards, SPORE_HURT, wading, WADE } from "./hazards.ts";
import { Resource } from "./resources.ts";
import { startMission } from "./setup.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed: number, depth = 1): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  world.depth = depth;
  world.biome = biomeOf(depth);
  generateMine(world);
  world.spawnDwarves(5);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  return world;
}

const run = (world: World, seconds: number): void => {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && !world.over; s++) world.update();
};

/** Opens a straight corridor of floor from the camp eastwards, `length` tiles long. */
function corridor(world: World, length: number): void {
  for (let x = world.campX; x <= world.campX + length; x++) world.map.set(x, world.campY, Tile.Floor);
  world.flow.update();
}

describe("biomes", () => {
  it("come two depths each, the halls first", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(biomeOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(BIOMES[0]?.creature).toBeUndefined();
    expect(creatureShares(0)).toEqual([]);
  });

  it("bring their own creature and keep the earlier ones, rarer", () => {
    expect(creatureShares(1)).toEqual([[Enemy.Lurker, 0.2]]);
    const deepest = creatureShares(4);
    expect(deepest.map(([kind]) => kind)).toEqual([Enemy.Lurker, Enemy.Shellback, Enemy.Sapper, Enemy.Cutpurse]);
    expect(deepest[3]?.[1]).toBeGreaterThan(deepest[0]?.[1] ?? 1);
    expect(hasHazard(4, Tile.Spore)).toBe(true);
    expect(hasHazard(1, "caveIns")).toBe(false);
  });

  it("sow their hazards into solid rock", () => {
    for (const [depth, tile] of [[3, Tile.Spore], [5, Tile.Spring], [7, Tile.Ember]] as const) {
      const { world } = startMission({ seed: 4, depth, dwarves: 5, hall: 1, smithy: 0, smelter: 0, runes: [] }, false);
      expect(world.map.kind.filter((k) => k === tile).length).toBeGreaterThan(3);
    }
    const plain = startMission({ seed: 4, depth: 2, dwarves: 5, hall: 1, smithy: 0, smelter: 0, runes: [] }, false).world;
    expect(plain.map.kind.some((k) => k >= Tile.Spore)).toBe(false);
  });

  it("leave the first depths' mines exactly as they were", () => {
    const a = mission(9, 2);
    const b = new World({ width: 64, height: 96, seed: 9, offers: false });
    generateMine(b);
    sowHazards(a);
    expect(Array.from(a.map.kind)).toEqual(Array.from(b.map.kind));
  });
});

describe("dwarves' hit points", () => {
  it("fall for good at none, losing the bag", () => {
    const world = mission(1);
    world.dwarves.bag[0 * 7 + Resource.Gold] = 3;
    world.dwarves.bagCount[0] = 3;
    hurtDwarf(world, 0, DWARF_HP);
    expect(world.dwarves.state[0]).toBe(DwarfState.Dead);
    expect(world.dwarves.bagCount[0]).toBe(0);
    expect(world.fallen).toEqual([0]);
    expect(living(world)).toBe(4);
    run(world, 5);
    expect(world.dwarves.state[0]).toBe(DwarfState.Dead);
  });

  it("send the badly hurt home to mend, and they mend there", () => {
    const world = mission(2);
    run(world, 20);
    const i = [0, 1, 2, 3, 4].find((k) => world.dwarves.state[k] === DwarfState.Mine || world.dwarves.state[k] === DwarfState.Walk) ?? 0;
    hurtDwarf(world, i, DWARF_HP - 4);
    expect(world.dwarves.state[i]).toBe(DwarfState.Return);
    run(world, 40);
    expect(world.dwarves.hp[i]).toBeGreaterThan(DWARF_HP - 4);
  });

  it("never touch the Heartstone's carrier", () => {
    const world = mission(3);
    world.heartCarrier = 1;
    hurtDwarf(world, 1, 100);
    expect(world.dwarves.hp[1]).toBe(DWARF_HP);
  });

  it("do not count the fallen as guards or as missing after a retreat", () => {
    const world = mission(4);
    hurtDwarf(world, 0, 100);
    hurtDwarf(world, 1, 100);
    world.enqueue({ kind: "guards", count: 5 });
    run(world, 1);
    expect(world.guardsNow()).toBe(3);
    world.enqueue({ kind: "recall" });
    run(world, 60);
    expect(world.status).toBe("retreated");
  });
});

describe("the deep's creatures", () => {
  it("shellbacks shrug off part of every blow", () => {
    const world = mission(1);
    const e = world.enemies.spawn(world.campX + 0.5, world.campY + 0.5, Enemy.Shellback, 30);
    damageEnemy(world, e, 5);
    expect(world.enemies.hp[e]).toBe(30 - (5 - (ENEMY_KINDS[Enemy.Shellback]?.armor ?? 0)));
    damageEnemy(world, e, 1);
    expect(world.enemies.hp[e]).toBe(30 - (5 - (ENEMY_KINDS[Enemy.Shellback]?.armor ?? 0)) - 1);
  });

  it("sappers burst against the camp and die doing it", () => {
    const world = mission(2);
    world.mods.ballistas = 0;
    const before = world.campHp;
    world.enemies.spawn(world.campX + 0.5, world.campY + 1.5, Enemy.Sapper, 8);
    world.update();
    expect(world.enemies.count).toBe(0);
    expect(world.campHp).toBe(before - (ENEMY_KINDS[Enemy.Sapper]?.burst ?? 0));
    expect(world.kills).toBe(0);
  });

  it("lurkers bite the dwarf they hunt, and it strikes back", () => {
    const world = mission(3);
    world.mods.ballistas = 0;
    corridor(world, 16);
    const d = 0;
    world.dwarves.x[d] = world.campX + 14.5;
    world.dwarves.y[d] = world.campY + 0.5;
    world.dwarves.state[d] = DwarfState.Mine;
    world.dwarves.target[d] = -1;
    const e = world.enemies.spawn(world.campX + 14.8, world.campY + 0.5, Enemy.Lurker, 40);
    world.enemies.target[e] = d;
    let bites = 0;
    let strikes = 0;
    for (let s = 0; s < 3 * STEPS_PER_SECOND; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) {
        if (world.events.kind[k] === SimEvent.DwarfHurt && world.events.arg[k] === d) bites++;
        if (world.events.kind[k] === SimEvent.Strike && world.events.arg[k] === d) strikes++;
      }
    }
    expect(bites).toBeGreaterThan(0);
    expect(strikes).toBeGreaterThan(0);
  });

  it("cutpurses take a laden dwarf's bag and get away with it, unless caught", () => {
    const world = mission(4);
    world.mods.ballistas = 0;
    corridor(world, 20);
    const d = 0;
    world.dwarves.x[d] = world.campX + 16.5;
    world.dwarves.y[d] = world.campY + 0.5;
    world.dwarves.state[d] = DwarfState.Mine;
    world.dwarves.bag[d * 7 + Resource.Gem] = 4;
    world.dwarves.bagCount[d] = 4;
    world.dwarves.strike[d] = 10_000;
    const e = world.enemies.spawn(world.campX + 16.8, world.campY + 0.5, Enemy.Cutpurse, 12);
    world.enemies.target[e] = d;
    let stolen = false;
    for (let s = 0; s < 2 * STEPS_PER_SECOND && !stolen; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.Stolen) stolen = true;
    }
    expect(stolen).toBe(true);
    expect(world.dwarves.bagCount[d]).toBe(0);
    // Caught before it is gone: the gems come back to the camp.
    const thief = [...Array(world.enemies.count).keys()].find((k) => world.enemies.kind[k] === Enemy.Cutpurse) ?? -1;
    expect(world.enemies.flee[thief]).toBeGreaterThan(0);
    damageEnemy(world, thief, 100);
    expect(world.stock[Resource.Gem]).toBe(4);
  });

  it("burst beside dwarves out in the mine, deeper down", () => {
    const { world } = startMission({ seed: 7, depth: 3, dwarves: 6, hall: 5, smithy: 3, smelter: 2, runes: [] }, false);
    world.guards = 1;
    let hunters = 0;
    for (let s = 0; s < 240 * STEPS_PER_SECOND && !world.over && hunters === 0; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.Emerge && world.events.arg[k] === Enemy.Lurker) hunters++;
    }
    expect(hunters).toBeGreaterThan(0);
  });
});

describe("hazards", () => {
  it("a spore pocket bursts open the rock round it and hurts dwarves near", () => {
    const world = mission(5);
    const x = world.campX + 6;
    const y = world.campY;
    world.map.set(x, y, Tile.Spore);
    world.dwarves.x[0] = x - 0.5;
    world.dwarves.y[0] = y + 0.5;
    world.map.mine(x, y, 0xffff);
    afterBreak(world, Tile.Spore, x, y);
    expect(world.dwarves.hp[0]).toBe(DWARF_HP - SPORE_HURT);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(world.map.isOpen(x + dx, y + dy)).toBe(true);
  });

  it("a spring floods the tunnel round it, and wading is slow", () => {
    const world = mission(6);
    corridor(world, 12);
    const x = world.campX + 12;
    const y = world.campY + 1;
    world.map.set(x, y, Tile.Spring);
    world.map.mine(x, y, 0xffff);
    afterBreak(world, Tile.Spring, x, y);
    expect(world.wet[world.map.index(x, y - 1)]).toBe(1);
    expect(wading(world, x + 0.5, y - 0.5)).toBe(WADE);
    expect(wading(world, world.campX + 0.5, world.campY + 0.5)).toBe(1);
  });

  it("cave-ins fill tunnels far out with rubble, but never cut anyone off", () => {
    const world = mission(7, 9);
    corridor(world, 26);
    world.status = "running";
    // A dwarf at the far end of the corridor: the corridor may not close behind it.
    world.dwarves.x[0] = world.campX + 26.5;
    world.dwarves.y[0] = world.campY + 0.5;
    world.dwarves.state[0] = DwarfState.Idle;
    world.dwarves.cooldown[0] = 1_000_000;
    let caved = 0;
    for (let k = 0; k < 6; k++) {
      world.step = (k + 2) * CAVE_IN_EVERY * STEPS_PER_SECOND;
      const before = world.events.count;
      caveIns(world);
      if (world.events.count > before) caved++;
    }
    world.flow.update();
    expect(world.flow.at(world.campX + 26, world.campY)).toBeLessThan(1e6);
    expect(world.map.kind.some((k) => k === Tile.Rubble) || caved === 0).toBe(true);
    expect(caved).toBeGreaterThan(0);
  });
});
