// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { timed } from "../../tools/warn-if-slow.ts";
import { Autopilot, autoplay } from "./autopilot.ts";
import { alive, joinBand } from "./band.ts";
import { Enemy } from "./enemies.ts";
import { SimEvent } from "./events.ts";
import { asleep } from "./lairs.ts";
import { Resource } from "./resources.ts";
import { type MissionSetup, startMission } from "./setup.ts";
import { Tile } from "./tilemap.ts";
import { DANGER_TIERS, dangerTier, payoutMultiplier, spawnRate, STEPS_PER_SECOND, World, xpForLevel } from "./world.ts";

const SETUP: MissionSetup = { seed: 5, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] };

/** An open hall with one dwarf at its middle; burrowers kept out unless asked for. */
function hall(): World {
  const world = new World({ width: 30, height: 20, seed: 9, offers: false });
  for (let y = 1; y < 19; y++) for (let x = 1; x < 29; x++) world.map.set(x, y, Tile.Floor);
  world.campX = 15;
  world.campY = 10;
  joinBand(world, 15.5, 10.5);
  world.mods.spawnSpacing = 1e9;
  return world;
}

function run(world: World, seconds: number): void {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && !world.over; s++) world.update();
}

describe("the danger", () => {
  it("counts its tiers and pays more for each", () => {
    expect(dangerTier(0)).toBe(0);
    expect(dangerTier(DANGER_TIERS[0] ?? 0)).toBe(1);
    expect(dangerTier(1e9)).toBe(DANGER_TIERS.length);
    expect(payoutMultiplier(4)).toBe(2);
  });

  it("brings more burrowers the higher it gets", () => {
    expect(spawnRate(300)).toBeGreaterThan(spawnRate(0));
    const calm = startMission(SETUP, false, false).world;
    const grim = startMission(SETUP, false, false).world;
    grim.threat = 1500;
    for (const w of [calm, grim]) {
      w.enqueue({ kind: "muster", boon: 0 });
      run(w, 10);
    }
    expect(grim.enemies.spawned - grim.lairs.length).toBeGreaterThan(calm.enemies.spawned + 20);
  });

  it("rises with time and with digging", () => {
    const { world } = startMission(SETUP, false, false);
    world.enqueue({ kind: "muster", boon: 0 });
    run(world, 30);
    const idle = world.threat;
    expect(idle).toBeGreaterThan(0);
    const digger = startMission(SETUP, false, false).world;
    digger.enqueue({ kind: "muster", boon: 0 });
    digger.enqueue({ kind: "move", x: 64, y: 0 });
    run(digger, 30);
    expect(digger.minedTiles).toBeGreaterThan(5);
    expect(digger.threat).toBeGreaterThan(idle);
  });
});

describe("enemies", () => {
  it("hunt the band and strike a dwarf in reach once a second", () => {
    const world = hall();
    world.enemies.spawn(25.5, 10.5, Enemy.Goblin, 1000);
    run(world, 8);
    expect(world.band.hp[0]).toBeLessThan(world.band.maxHp[0] ?? 0);
  });

  it("sleep where the band's tunnels do not reach", () => {
    const world = hall();
    for (let y = 1; y < 19; y++) world.map.set(24, y, Tile.Rock);
    const e = world.enemies.spawn(26.5, 10.5, Enemy.Goblin, 1000);
    run(world, 3);
    expect(asleep(world, e)).toBe(true);
    expect(world.enemies.x[e]).toBeCloseTo(26.5, 0);
  });

  it("sappers burst among the band and die doing it", () => {
    const world = hall();
    world.enemies.spawn(18.5, 10.5, Enemy.Sapper, 1000);
    const hp = world.band.hp[0] ?? 0;
    let burst = false;
    for (let s = 0; s < 5 * STEPS_PER_SECOND && !burst; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.SapperBurst) burst = true;
    }
    expect(burst).toBe(true);
    expect(world.band.hp[0]).toBeLessThan(hp);
  });

  it("cutpurses snatch loot and run, and drop it when caught", () => {
    const world = hall();
    world.band.weapon[0] = 0;
    world.band.cooldown[0] = 1e9;
    world.stock[Resource.Gold] = 20;
    const e = world.enemies.spawn(16.2, 10.5, Enemy.Cutpurse, 1000);
    run(world, 2);
    expect(world.stock[Resource.Gold]).toBeLessThan(20);
    expect(world.enemies.flee[e]).toBeGreaterThan(0);
    world.band.cooldown[0] = 0;
    world.enemies.hp[e] = 1;
    world.enemies.x[e] = 16;
    world.enemies.y[e] = 10.5;
    world.grid.build(world.enemies.count, world.enemies.x, world.enemies.y);
    world.update();
    expect(world.stock[Resource.Gold]).toBe(20);
  });

  it("come out of walls near the band, never out of open ground or through the rock", () => {
    const { world } = startMission(SETUP, false, false);
    world.enqueue({ kind: "muster", boon: 0 });
    world.threat = 600;
    world.update();
    const rock = world.map.kind.reduce((n, k) => n + (k === Tile.Floor ? 0 : 1), 0);
    let emerged = 0;
    for (let s = 0; s < 10 * STEPS_PER_SECOND; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) {
        if (world.events.kind[k] !== SimEvent.Emerge) continue;
        emerged++;
        const x = Math.floor(world.events.x[k] ?? 0);
        const y = Math.floor(world.events.y[k] ?? 0);
        expect(world.map.isOpen(x, y)).toBe(true);
        const byWall = !world.map.isOpen(x + 1, y) || !world.map.isOpen(x - 1, y) || !world.map.isOpen(x, y + 1) || !world.map.isOpen(x, y - 1);
        expect(byWall).toBe(true);
      }
    }
    expect(emerged).toBeGreaterThan(5);
    // Only the band digs: whatever opened, the band broke.
    expect(world.map.kind.reduce((n, k) => n + (k === Tile.Floor ? 0 : 1), 0)).toBe(rock - world.minedTiles);
  });
});

describe("a dive", () => {
  it("waits for the boon, then starts", () => {
    const { world } = startMission(SETUP, false, false);
    expect(world.boonOffer).toHaveLength(3);
    world.update();
    expect(world.step).toBe(0);
    world.enqueue({ kind: "muster", boon: 1 });
    world.update();
    expect(world.boonOffer).toEqual([]);
    expect(world.step).toBe(1);
  });

  it("refuses a boon not on offer", () => {
    const { world } = startMission(SETUP, false, false);
    world.enqueue({ kind: "muster", boon: 7 });
    world.update();
    expect(world.boonOffer).toHaveLength(3);
  });

  it("is won by bringing the Heartstone to the shaft, with the tier bonus and the hoard", () => {
    const { world } = startMission(SETUP, false, false);
    world.enqueue({ kind: "muster", boon: 0 });
    world.update();
    world.heartTaken = true;
    world.threat = DANGER_TIERS[1] ?? 0;
    world.stock[Resource.Iron] = 10;
    world.update();
    expect(world.status).toBe("won");
    expect(world.payout()[Resource.Iron]).toBe(Math.floor(10 * payoutMultiplier(world.tier)));
    expect(world.stock[Resource.Gold]).toBe(world.heartGold);
    expect(world.scrollsEarned()).toBeGreaterThanOrEqual(world.heartScrolls);
  });

  it("brings nothing home when the band falls", () => {
    const { world } = startMission(SETUP, false, false);
    world.stock[Resource.Gold] = 50;
    world.status = "failed";
    expect(world.payout()[Resource.Gold]).toBe(0);
    expect(world.scrollsEarned()).toBe(0);
  });

  it("levels up ever more slowly", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(3) - xpForLevel(2)).toBeLessThan(xpForLevel(10) - xpForLevel(9));
  });

  it("can be played to the end: the Heartstone comes up and the dive is won", () => {
    let won = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const { world } = startMission({ ...SETUP, seed }, true, true);
      autoplay(world, 300, { avoidLairs: true });
      if (world.status === "won") won++;
      expect(world.over).toBe(true);
    }
    expect(won).toBeGreaterThan(0);
  });

  it("replays exactly from the setup and the log", () => {
    const live = startMission({ ...SETUP, seed: 11 }).world;
    const pilot = new Autopilot(live, { avoidLairs: true, warmup: 30 });
    for (let s = 0; s < 90 * STEPS_PER_SECOND && !live.over; s++) {
      pilot.play();
      live.update();
    }
    const replay = startMission({ ...SETUP, seed: 11 }).world;
    for (const entry of live.log) replay.schedule(entry.step, entry.command);
    // Paused steps differ in number, so compare at the same simulation step.
    while (replay.step < live.step && !replay.over) replay.update();
    expect(live.picks.length).toBeGreaterThan(0);
    expect(replay.hash()).toBe(live.hash());
  });

  it("steps a crowd of 500 enemies round the band within budget (warns only)", () => {
    const world = hall();
    world.band.hp[0] = world.band.maxHp[0] = 1e9;
    for (let k = 0; k < 500; k++) world.enemies.spawn(2 + (k % 26), 2 + Math.floor(k / 26) * 0.8, Enemy.Goblin, 1e6);
    timed("500 enemies, 60 steps", 60, () => run(world, 1));
    expect(alive(world, 0)).toBe(true);
  });
});
