// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { boltNow, damageEnemy, GILDED_MAX } from "./defense.ts";
import { DwarfState, LAST_STAND, surge } from "./dwarves.ts";
import { Enemy } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { generateMine } from "./generate.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { TAGS, upgradeIndex, UPGRADE_TAGS, UPGRADES } from "./upgrades.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed: number): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(5);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  return world;
}

const take = (world: World, id: string): void => {
  const i = upgradeIndex(id);
  UPGRADES[i]?.apply(world);
  world.stacks[i] = (world.stacks[i] ?? 0) + 1;
};

describe("keystones", () => {
  it("are rare, come once, and number at least eight", () => {
    const keystones = UPGRADES.filter((u) => u.keystone);
    expect(keystones.length).toBeGreaterThanOrEqual(8);
    for (const k of keystones) {
      expect(k.max, k.id).toBe(1);
      expect(k.rarity, k.id).toBeGreaterThanOrEqual(2);
    }
  });

  it("Miners' Militia: dwarves at work strike any foe in reach", () => {
    const world = mission(1);
    world.mods.ballistas = 0;
    take(world, "militia");
    world.dwarves.state[0] = DwarfState.Idle;
    world.dwarves.cooldown[0] = 10_000;
    world.enemies.spawn((world.dwarves.x[0] ?? 0) + 0.5, world.dwarves.y[0] ?? 0, Enemy.Goblin, 100);
    let strikes = 0;
    for (let s = 0; s < 2 * STEPS_PER_SECOND; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.Strike) strikes++;
    }
    expect(strikes).toBeGreaterThan(0);
  });

  it("Ricochet Bolts: a killing bolt flies on", () => {
    const world = mission(2);
    take(world, "ricochet");
    const x = world.campX + 3.5;
    const y = world.campY + 0.5;
    world.enemies.spawn(x, y, Enemy.Goblin, 1);
    world.enemies.spawn(x + 1, y, Enemy.Goblin, 100);
    world.grid.build(world.enemies.count, world.enemies.x, world.enemies.y);
    world.defense.cooldowns[0] = 0;
    // Fire the one ballista once.
    world.update();
    expect(world.kills).toBe(1);
    expect(world.enemies.hp[0]).toBeLessThan(100);
  });

  it("Last Stand: blows and bolts count double while the camp is low", () => {
    const world = mission(3);
    const plain = boltNow(world);
    take(world, "lastStand");
    expect(surge(world)).toBe(1);
    world.campHp = Math.floor(world.campMaxHp * LAST_STAND) - 1;
    expect(surge(world)).toBe(2);
    expect(boltNow(world)).toBe(2 * plain);
  });

  it("Gilded Bolts: banked gold sharpens the bolts, up to a limit", () => {
    const world = mission(4);
    const plain = boltNow(world);
    take(world, "gildedBolts");
    world.stock[Resource.Gold] = 45;
    expect(boltNow(world)).toBe(plain + 3);
    world.stock[Resource.Gold] = 10_000;
    expect(boltNow(world)).toBe(plain + GILDED_MAX);
  });

  it("Trophy Walls: kills nail up hit points", () => {
    const world = mission(5);
    take(world, "trophyWalls");
    const before = world.campMaxHp;
    for (let k = 0; k < 10; k++) damageEnemy(world, world.enemies.spawn(world.campX + 0.5, world.campY + 2.5, Enemy.Goblin, 1), 5);
    expect(world.campMaxHp).toBe(before + 2);
  });

  it("Shoulder to Shoulder: the Heartstone goes at full speed, the deep wakes softer", () => {
    const world = mission(6);
    const wake = world.wakeFactor;
    take(world, "shoulders");
    expect(world.mods.carrySpeed).toBe(1);
    expect(world.wakeFactor).toBeLessThan(wake);
  });

  it("Echoing Picks: a break cracks the rock round it but never breaks it", () => {
    const world = mission(7);
    take(world, "echoPicks");
    for (let s = 0; s < 30 * STEPS_PER_SECOND; s++) world.update();
    let cracked = 0;
    for (let i = 0; i < world.map.kind.length; i++) {
      const kind = world.map.kind[i] ?? 0;
      if (kind === Tile.Rock && (world.map.hp[i] ?? 0) < 100 && world.reserved[i] === -1) cracked++;
    }
    expect(cracked).toBeGreaterThan(0);
  });

  it("Prospectors' Guild and Stillness of Stone: more ore for prospectors, no noise from picks", () => {
    const loud = mission(8);
    const quiet = mission(8);
    take(quiet, "stillness");
    quiet.stirs = loud.stirs;
    loud.prospectors = quiet.prospectors = 5;
    take(quiet, "guild");
    for (let s = 0; s < 40 * STEPS_PER_SECOND; s++) {
      loud.update();
      quiet.update();
    }
    expect(quiet.threat).toBeLessThan(loud.threat);
    expect(quiet.mods.guild).toBeGreaterThan(0);
  });
});

describe("card tags", () => {
  it("every card has a tag with a name", () => {
    for (const u of UPGRADES) expect(TAGS, u.id).toContain(UPGRADE_TAGS[u.id]);
    for (const tag of TAGS) expect(Object.keys(EN), tag).toContain(`tag.${tag}`);
  });
});
