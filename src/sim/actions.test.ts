// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { BLAST_COAL, BLAST_THREAT, canBlast, canBuy, canPlace, price, RALLY_COOLDOWN, RALLY_SECONDS, rallyWait, REPAIR_HP } from "./actions.ts";
import { MAX_BALLISTAS } from "./defense.ts";
import { SimEvent } from "./events.ts";
import { DwarfState } from "./dwarves.ts";
import { generateMine } from "./generate.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed = 1): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(6);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  return world;
}

const run = (world: World, seconds: number): void => {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && !world.over; s++) world.update();
};

/** A rock tile next to the open camp, with rock all around it (a face of the mine). */
function face(world: World): [number, number] {
  const { map } = world;
  for (let r = 1; r < 20; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = world.campX + dx;
        const y = world.campY + dy;
        if (map.kind[map.index(x, y)] === Tile.Rock && canBlastIgnoringCoal(world, x, y)) return [x, y];
      }
    }
  }
  throw new Error("no face");
}

function canBlastIgnoringCoal(world: World, x: number, y: number): boolean {
  const coal = world.stock[Resource.Coal] ?? 0;
  world.stock[Resource.Coal] = BLAST_COAL;
  const ok = canBlast(world, x, y);
  world.stock[Resource.Coal] = coal;
  return ok;
}

describe("blasting", () => {
  it("costs coal, opens the patch at once and makes the deep restless", () => {
    const world = mission();
    const [x, y] = face(world);
    world.enqueue({ kind: "blast", x, y });
    world.update();
    // No coal: nothing happens and nothing is logged.
    expect(world.map.kind[world.map.index(x, y)]).toBe(Tile.Rock);
    expect(world.log).toHaveLength(0);
    world.stock[Resource.Coal] = BLAST_COAL + 2;
    const threat = world.threat;
    world.enqueue({ kind: "blast", x, y });
    world.update();
    expect(world.map.kind[world.map.index(x, y)]).toBe(Tile.Floor);
    expect(world.stock[Resource.Coal]).toBe(2);
    expect(world.threat - threat).toBeGreaterThanOrEqual(BLAST_THREAT);
    expect(world.log.map((e) => e.command.kind)).toEqual(["blast"]);
  });

  it("only works on rock and ore at a face of the mine", () => {
    const world = mission();
    world.stock[Resource.Coal] = 100;
    // Deep in the rock, far from any tunnel.
    expect(canBlast(world, 2, 2)).toBe(false);
    // Open floor, the vaults and the Heartstone cannot be blasted.
    expect(canBlast(world, world.campX, world.campY)).toBe(false);
    for (const v of world.vaults) expect(canBlast(world, v % world.map.width, Math.floor(v / world.map.width))).toBe(false);
    if (world.heart >= 0) expect(canBlast(world, world.heart % world.map.width, Math.floor(world.heart / world.map.width))).toBe(false);
  });

  it("never opens vaults or the Heartstone next to it", () => {
    const world = mission();
    world.stock[Resource.Coal] = 100;
    const [x, y] = face(world);
    const { map } = world;
    const vault = map.index(x + 1, y);
    map.kind[vault] = Tile.Vault;
    world.enqueue({ kind: "blast", x, y });
    world.update();
    expect(map.kind[vault]).toBe(Tile.Vault);
  });
});

describe("rally horn", () => {
  it("calls every dwarf to guard for a while, then lets them work again", () => {
    const world = mission(2);
    run(world, 20);
    world.enqueue({ kind: "rally" });
    run(world, 1);
    const guards = (): number => Array.from(world.dwarves.state.subarray(0, world.dwarves.count)).filter((s) => s === DwarfState.Guard).length;
    expect(guards()).toBe(world.dwarves.count);
    run(world, RALLY_SECONDS);
    expect(guards()).toBe(world.guards);
  });

  it("cannot sound again until it has cooled down", () => {
    const world = mission(3);
    world.enqueue({ kind: "rally" });
    world.update();
    expect(rallyWait(world)).toBe(RALLY_COOLDOWN * STEPS_PER_SECOND - 1);
    world.enqueue({ kind: "rally" });
    world.update();
    expect(world.log.filter((e) => e.command.kind === "rally")).toHaveLength(1);
    run(world, RALLY_COOLDOWN);
    world.enqueue({ kind: "rally" });
    world.update();
    expect(world.log.filter((e) => e.command.kind === "rally")).toHaveLength(2);
  });
});

describe("camp shop", () => {
  it("spends banked loot, and every purchase costs more", () => {
    const world = mission(4);
    world.campHp = 40;
    world.stock[Resource.Stone] = 100;
    const first = price(world, "repair")[Resource.Stone] ?? 0;
    world.enqueue({ kind: "buy", item: "repair" });
    world.update();
    expect(world.campHp).toBe(40 + REPAIR_HP);
    expect(world.stock[Resource.Stone]).toBe(100 - first);
    expect(price(world, "repair")[Resource.Stone]).toBeGreaterThan(first);
  });

  it("refuses what cannot be paid or would do nothing", () => {
    const world = mission(5);
    expect(canBuy(world, "barricade")).toBe(false);
    world.stock[Resource.Stone] = 1000;
    // A whole camp needs no repair.
    expect(canBuy(world, "repair")).toBe(false);
    world.stock[Resource.Iron] = 1000;
    world.stock[Resource.Gold] = 1000;
    for (let k = 0; k < 10; k++) {
      world.enqueue({ kind: "buy", item: "ballista" });
      world.update();
    }
    expect(world.mods.ballistas).toBe(MAX_BALLISTAS);
    const max = world.campMaxHp;
    world.enqueue({ kind: "buy", item: "barricade" });
    world.update();
    expect(world.campMaxHp).toBeGreaterThan(max);
  });
});

describe("replays with actions", () => {
  it("reproduce the dive exactly", () => {
    const play = (): World => {
      const world = mission(6);
      world.stock[Resource.Coal] = 50;
      world.stock[Resource.Stone] = 200;
      const [x, y] = face(world);
      world.schedule(30, { kind: "blast", x, y });
      world.schedule(200, { kind: "rally" });
      world.schedule(400, { kind: "buy", item: "barricade" });
      run(world, 40);
      return world;
    };
    expect(play().hash()).toBe(play().hash());
  });
});

describe("placed defences", () => {
  /** A corridor running east from the camp at (5, 2), under dig orders, with loot banked. */
  function corridor(): World {
    const world = new World({ width: 30, height: 5, seed: 3, offers: false });
    const { map } = world;
    for (let x = 1; x <= 28; x++) map.set(x, 2, Tile.Floor);
    world.campX = 5;
    world.campY = 2;
    world.flow.setGoals([map.index(5, 2)]);
    world.orders = true;
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    world.stock[Resource.Stone] = 200;
    world.stock[Resource.Iron] = 100;
    world.update();
    return world;
  }

  it("a ballista placed out in the mine shoots what comes down the tunnel", () => {
    const world = corridor();
    world.enqueue({ kind: "place", item: "tower", x: 20, y: 2 });
    world.update();
    expect(world.towers).toEqual([world.map.index(20, 2)]);
    expect(world.stock[Resource.Iron]).toBeLessThan(100);
    world.enemies.spawn(25.5, 2.5, 0, 1000);
    let shots = 0;
    for (let s = 0; s < 3 * STEPS_PER_SECOND; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.Shot) shots++;
    }
    expect(shots).toBeGreaterThan(0);
  });

  it("spikes hurt whatever walks over them", () => {
    const world = corridor();
    world.enqueue({ kind: "place", item: "spikes", x: 15, y: 2 });
    world.update();
    expect(world.traps[world.map.index(15, 2)]).toBe(1);
    // Walking west over them takes longer than the spikes take to bite again.
    world.enemies.spawn(20.5, 2.5, 0, 1000);
    for (let s = 0; s < 6 * STEPS_PER_SECOND; s++) world.update();
    expect(world.enemies.hp[0]).toBeLessThan(1000);
  });

  it("go only on open ground the tunnels reach, clear of the shaft, one per tile, never for nothing", () => {
    const world = corridor();
    expect(canPlace(world, "tower", 20, 1)).toBe(false);
    expect(canPlace(world, "tower", 5, 2)).toBe(false);
    expect(canPlace(world, "spikes", 9, 2)).toBe(true);
    world.enqueue({ kind: "place", item: "spikes", x: 9, y: 2 });
    world.update();
    expect(canPlace(world, "tower", 9, 2)).toBe(false);
    world.stock.fill(0);
    expect(canPlace(world, "tower", 12, 2)).toBe(false);
  });

  it("are not bought through the plain shop", () => {
    const world = corridor();
    world.enqueue({ kind: "buy", item: "tower" });
    world.update();
    expect(world.towers.length).toBe(0);
    expect(world.stock[Resource.Iron]).toBe(100);
  });
});
