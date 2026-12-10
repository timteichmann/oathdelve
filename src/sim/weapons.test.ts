// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { joinBand } from "./band.ts";
import { Enemy, ENEMY_KINDS } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { blowOf, damageEnemy, GILDED_MAX, updateWeapons, weaponIndex, WEAPONS } from "./weapons.ts";
import { World } from "./world.ts";

/** An open hall with one dwarf at (10, 5) holding `weapon`; nothing else happens. */
function hall(weapon: string): World {
  const world = new World({ width: 24, height: 12, seed: 2, offers: false });
  for (let y = 1; y < 11; y++) for (let x = 1; x < 23; x++) world.map.set(x, y, Tile.Floor);
  world.campX = 10;
  world.campY = 5;
  world.weapon = weapon;
  joinBand(world, 10.5, 5.5);
  world.band.weapon[0] = weaponIndex(weapon);
  world.flow.setGoals([world.map.index(10, 5)]);
  world.grid.build(0, world.enemies.x, world.enemies.y);
  return world;
}

/** Puts an enemy at (x, y) with `hp` and rebuilds the grid. */
function foe(world: World, x: number, y: number, hp = 1000, kind: number = Enemy.Goblin): number {
  const e = world.enemies.spawn(x, y, kind, hp);
  world.grid.build(world.enemies.count, world.enemies.x, world.enemies.y);
  return e;
}

describe("weapons", () => {
  it("are an axe and a crossbow to start with", () => {
    expect(WEAPONS.map((w) => w.id)).toEqual(["axe", "crossbow"]);
    expect(weaponIndex("nonsense")).toBe(0);
  });

  it("an axe strikes everything in reach at once, nothing beyond", () => {
    const world = hall("axe");
    foe(world, 11.3, 5.5);
    foe(world, 9.7, 5.5);
    foe(world, 14.5, 5.5);
    updateWeapons(world);
    expect(world.enemies.hp[0]).toBeLessThan(1000);
    expect(world.enemies.hp[1]).toBeLessThan(1000);
    expect(world.enemies.hp[2]).toBe(1000);
    expect(world.band.cooldown[0]).toBeGreaterThan(0);
  });

  it("waits, ready, while nothing is in reach", () => {
    const world = hall("axe");
    updateWeapons(world);
    expect(world.band.cooldown[0]).toBe(0);
  });

  it("a crossbow shoots the nearest enemy in sight, never through rock", () => {
    const world = hall("crossbow");
    world.map.set(12, 5, Tile.Rock);
    foe(world, 13.5, 5.5);
    foe(world, 10.5, 9.5);
    updateWeapons(world);
    expect(world.enemies.hp[0]).toBe(1000);
    expect(world.enemies.hp[1]).toBeLessThan(1000);
    expect(world.volleys.shotStep.some((s) => s === world.step)).toBe(true);
  });

  it("piercing bolts fly through the enemies behind the first", () => {
    const world = hall("crossbow");
    world.mods.pierce = 1;
    foe(world, 12.5, 5.5);
    foe(world, 14.5, 5.5);
    updateWeapons(world);
    expect(world.enemies.hp[0]).toBeLessThan(1000);
    expect(world.enemies.hp[1]).toBeLessThan(1000);
  });

  it("ricochets fly on from a kill", () => {
    const world = hall("crossbow");
    world.mods.ricochet = true;
    foe(world, 12.5, 5.5, 1);
    foe(world, 14, 5.5);
    updateWeapons(world);
    expect(world.kills).toBe(1);
    expect(world.enemies.hp[0]).toBeLessThan(1000);
  });

  it("hit harder with upgrades, at low health with Last Stand, and with gold in the bag when gilded", () => {
    const world = hall("axe");
    const axe = WEAPONS[0];
    if (!axe) throw new Error("no axe");
    const plain = blowOf(world, 0, axe);
    expect(plain).toBe(axe.damage);
    world.mods.meleeDamage = 2;
    world.mods.damage = 1.5;
    expect(blowOf(world, 0, axe)).toBe(Math.round((axe.damage + 2) * 1.5));
    world.mods.lastStand = true;
    world.band.hp[0] = 1;
    expect(blowOf(world, 0, axe)).toBe(Math.round((axe.damage + 2) * 1.5 * 2));
    world.mods.lastStand = false;
    world.mods.gildedBolts = 15;
    world.stock[Resource.Gold] = 10_000;
    expect(blowOf(world, 0, axe)).toBe(Math.round((axe.damage + 2 + GILDED_MAX) * 1.5));
  });

  it("a kill drops trophies and experience, counts for the dwarf, and a vampire's blade mends", () => {
    const world = hall("axe");
    world.mods.vampire = 2;
    world.band.hp[0] = 10;
    foe(world, 11, 5.5, 1);
    updateWeapons(world);
    expect(world.kills).toBe(1);
    expect(world.band.kills[0]).toBe(1);
    expect(world.stock[Resource.Trophy]).toBe(ENEMY_KINDS[Enemy.Goblin]?.trophies);
    expect(world.xp).toBeGreaterThan(0);
    expect(world.band.hp[0]).toBe(12);
  });

  it("shells take the edge off every blow, at least 1 gets through", () => {
    const world = hall("axe");
    const e = foe(world, 11, 5.5, 100, Enemy.Shellback);
    damageEnemy(world, e, 2);
    expect(world.enemies.hp[e]).toBe(99);
    damageEnemy(world, e, 10);
    expect(world.enemies.hp[e]).toBe(99 - (10 - (ENEMY_KINDS[Enemy.Shellback]?.armor ?? 0)));
  });

  it("report swings and shots", () => {
    const world = hall("axe");
    foe(world, 11, 5.5);
    world.events.clear();
    updateWeapons(world);
    expect(Array.from(world.events.kind.subarray(0, world.events.count))).toContain(SimEvent.Swing);
  });
});
