// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { alive, DWARF_HP, healBand, hurtDwarf, joinBand, living, toughen } from "./band.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

/** A corridor running east from the shaft at (5, 2), rock round it and gold at its end, with one dwarf. */
function corridor(length = 12): World {
  const world = new World({ width: length + 8, height: 7, seed: 1, offers: false });
  const { map } = world;
  for (let x = 2; x <= length; x++) map.set(x, 3, Tile.Floor);
  map.set(length + 1, 3, Tile.Gold);
  world.campX = 5;
  world.campY = 3;
  world.bandMax = 5;
  world.flow.setGoals([map.index(5, 3)]);
  joinBand(world, 5.5, 3.5);
  return world;
}

function run(world: World, seconds: number): void {
  for (let s = 0; s < seconds * STEPS_PER_SECOND; s++) world.update();
}

describe("the band", () => {
  it("starts with its leader, at full health", () => {
    const world = corridor();
    expect(world.leader).toBe(0);
    expect(living(world)).toBe(1);
    expect(world.band.hp[0]).toBe(DWARF_HP);
  });

  it("goes where the player points, and stands when the stick is let go", () => {
    const world = corridor();
    world.enqueue({ kind: "move", x: 64, y: 0 });
    run(world, 1);
    const x = world.band.x[0] ?? 0;
    expect(x).toBeGreaterThan(7);
    world.enqueue({ kind: "move", x: 0, y: 0 });
    run(world, 1);
    expect(world.band.x[0]).toBeCloseTo(x, 1);
  });

  it("never walks into rock", () => {
    const world = corridor();
    world.enqueue({ kind: "move", x: 0, y: -64 });
    run(world, 1);
    expect(world.map.isOpen(Math.floor(world.band.x[0] ?? 0), Math.floor((world.band.y[0] ?? 0) - 0.3))).toBe(true);
  });

  it("digs what it walks into, and the loot goes to the stock", () => {
    const world = corridor();
    world.enqueue({ kind: "move", x: 64, y: 0 });
    run(world, 8);
    expect(world.map.isOpen(13, 3)).toBe(true);
    expect(world.stock[Resource.Gold]).toBeGreaterThan(0);
    expect(world.minedTiles).toBeGreaterThan(0);
    expect(world.xp).toBeGreaterThan(0);
  });

  it("digs into the rock to the side when pointed there", () => {
    const world = corridor();
    world.enqueue({ kind: "move", x: 0, y: -64 });
    run(world, 2);
    expect(world.map.isOpen(5, 2)).toBe(true);
    expect(world.stock[Resource.Stone]).toBe(world.minedTiles);
  });

  it("is followed by the others along the leader's trail, a few paces behind", () => {
    const world = corridor();
    joinBand(world, 5.5, 3.5);
    joinBand(world, 5.5, 3.5);
    world.enqueue({ kind: "move", x: 64, y: 0 });
    run(world, 1.5);
    const lead = world.band.x[0] ?? 0;
    const second = world.band.x[1] ?? 0;
    const third = world.band.x[2] ?? 0;
    expect(lead).toBeGreaterThan(second);
    expect(second).toBeGreaterThan(third);
    expect(lead - second).toBeGreaterThan(0.5);
    expect(lead - second).toBeLessThan(1.2);
  });

  it("joins no more than its limit", () => {
    const world = corridor();
    world.bandMax = 2;
    expect(joinBand(world, 5.5, 3.5)).toBe(1);
    expect(joinBand(world, 5.5, 3.5)).toBe(-1);
  });

  it("loses a dwarf for good at 0 hit points; the next takes the lead; all fallen loses the dive", () => {
    const world = corridor();
    joinBand(world, 5.5, 3.5);
    hurtDwarf(world, 0, 1000);
    expect(alive(world, 0)).toBe(false);
    expect(world.fallen).toEqual([0]);
    expect(world.leader).toBe(1);
    hurtDwarf(world, 1, 1000);
    world.update();
    expect(world.status).toBe("failed");
  });

  it("lets armour take some of every blow, never all of it", () => {
    const world = corridor();
    world.mods.armor = 10;
    hurtDwarf(world, 0, 3);
    expect(world.band.hp[0]).toBe(DWARF_HP - 1);
  });

  it("rises once with a second wind", () => {
    const world = corridor();
    world.mods.secondWind = 1;
    hurtDwarf(world, 0, 1000);
    expect(alive(world, 0)).toBe(true);
    expect(world.band.hp[0]).toBe(DWARF_HP / 2);
    hurtDwarf(world, 0, 1000);
    expect(alive(world, 0)).toBe(false);
  });

  it("mends at the shaft, and with upgrades anywhere", () => {
    const world = corridor();
    world.band.hp[0] = 10;
    run(world, 2);
    expect(world.band.hp[0]).toBeGreaterThan(10);
    world.band.x[0] = 11.5;
    world.band.hp[0] = 10;
    run(world, 2);
    expect(world.band.hp[0]).toBe(10);
    world.mods.regen = 2;
    run(world, 2);
    expect(world.band.hp[0]).toBeGreaterThanOrEqual(13);
  });

  it("toughens everyone, those joining later too, and heals up to the most", () => {
    const world = corridor();
    toughen(world, 10);
    expect(world.band.maxHp[0]).toBe(DWARF_HP + 10);
    joinBand(world, 5.5, 3.5);
    expect(world.band.maxHp[1]).toBe(DWARF_HP + 10);
    world.band.hp[0] = 1;
    healBand(world, 1000);
    expect(world.band.hp[0]).toBe(DWARF_HP + 10);
  });

  it("leaves at the shaft without the Heartstone, keeping half the loot", () => {
    const world = corridor();
    world.stock[Resource.Iron] = 10;
    world.band.x[0] = 11.5;
    world.enqueue({ kind: "leave" });
    world.update();
    expect(world.status).toBe("running");
    world.band.x[0] = 5.5;
    world.enqueue({ kind: "leave" });
    world.update();
    expect(world.status).toBe("retreated");
    expect(world.payout()[Resource.Iron]).toBe(5);
  });
});

describe("digging", () => {
  it("reaches rock a little ahead, without pressing against it", () => {
    const world = corridor();
    // In the middle of the corridor, the rock above is half a tile away: pointing up digs it.
    world.enqueue({ kind: "move", x: 0, y: -64 });
    world.update();
    expect(world.band.digging[0]).toBe(world.map.index(5, 2));
  });

  it("digs on a diagonal push too", () => {
    const world = corridor();
    world.enqueue({ kind: "move", x: 45, y: -45 });
    world.update();
    expect(world.band.digging[0]).toBeGreaterThanOrEqual(0);
  });
});
