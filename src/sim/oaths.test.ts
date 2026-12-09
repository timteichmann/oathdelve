// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { generateMine, VAULT_DISTANCE, VAULTS } from "./generate.ts";
import { type Oath, oathKept, oathProgress, offerOaths } from "./oaths.ts";
import { Resource } from "./resources.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed: number): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(6);
  return world;
}

describe("vaults", () => {
  it("lie sealed in rock far from the camp", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const world = mission(seed);
      expect(world.vaults).toHaveLength(VAULTS);
      for (const v of world.vaults) {
        expect(world.map.kind[v]).toBe(Tile.Vault);
        const x = v % world.map.width;
        expect(world.campDistance(x, (v - x) / world.map.width)).toBeGreaterThanOrEqual(VAULT_DISTANCE);
      }
    }
  });

  it("draw the dwarves to them; a vault's scroll comes home as exactly one scroll", () => {
    let found = 0;
    for (const seed of [1, 2, 3]) {
      const world = mission(seed);
      world.nextWaveThreat = Number.POSITIVE_INFINITY;
      world.mods.heartPull = 0;
      world.mods.vaultPull = 4;
      world.mods.yield = 2;
      world.mods.luckyChance = 1;
      for (let s = 0; s < 12 * 60 * STEPS_PER_SECOND; s++) world.update();
      const opened = world.vaults.filter((v) => world.map.kind[v] !== Tile.Vault).length;
      const carried = Array.from({ length: world.dwarves.count }, (_, i) => world.dwarves.bag[i * 7 + Resource.Scroll] ?? 0);
      expect((world.stock[Resource.Scroll] ?? 0) + carried.reduce((a, b) => a + b, 0)).toBe(opened);
      found += opened;
    }
    expect(found).toBeGreaterThan(0);
  });
});

describe("oaths", () => {
  it("offer three different goals, the same for the same seed", () => {
    const a = mission(4);
    const b = mission(4);
    offerOaths(a);
    offerOaths(b);
    expect(a.oathOffer).toHaveLength(3);
    expect(new Set(a.oathOffer.map((o) => o.goal)).size).toBe(3);
    expect(a.oathOffer).toEqual(b.oathOffer);
    for (const o of a.oathOffer) expect(o.scrolls).toBe(o.difficulty + 1);
  });

  it("hold the mission until one is sworn", () => {
    const world = mission(5);
    offerOaths(world);
    for (let k = 0; k < 20; k++) world.update();
    expect(world.step).toBe(0);
    const chosen = world.oathOffer[2];
    world.enqueue({ kind: "swear", option: 2 });
    world.update();
    expect(world.oath).toEqual(chosen);
    expect(world.oathOffer).toHaveLength(0);
    world.update();
    expect(world.step).toBeGreaterThan(0);
  });

  it("pay their scrolls only when kept and the Heartstone comes home", () => {
    const kept: Oath = { goal: "tiles", difficulty: 0, target: 30, scrolls: 1 };
    const broken: Oath = { goal: "gold", difficulty: 2, target: 999, scrolls: 3 };
    const play = (oath: Oath, end: "win" | "retreat" | "fall"): World => {
      const world = mission(6);
      world.oath = oath;
      world.nextWaveThreat = Number.POSITIVE_INFINITY;
      for (let s = 0; s < 60 * STEPS_PER_SECOND; s++) world.update();
      if (end === "win") {
        world.win();
      } else if (end === "retreat") {
        world.enqueue({ kind: "recall" });
        for (let s = 0; s < 60 * STEPS_PER_SECOND && !world.over; s++) world.update();
      } else {
        world.campHp = 0;
        world.update();
      }
      return world;
    };
    const won = play(kept, "win");
    expect(oathProgress(won, kept)).toBeGreaterThanOrEqual(30);
    expect(oathKept(won)).toBe(true);
    expect(won.scrollsEarned()).toBe(won.heartScrolls + 1 + (won.stock[Resource.Scroll] ?? 0));
    expect(play(broken, "win").scrollsEarned()).toBe(won.heartScrolls + (won.stock[Resource.Scroll] ?? 0));
    const retreated = play(kept, "retreat");
    expect(retreated.status).toBe("retreated");
    expect(oathKept(retreated)).toBe(true);
    expect(retreated.scrollsEarned()).toBe(0);
    const lost = play(kept, "fall");
    expect(lost.status).toBe("failed");
    expect(lost.scrollsEarned()).toBe(0);
  });

  it("are not multiplied by the danger tier", () => {
    const world = mission(7);
    world.stock[Resource.Scroll] = 3;
    world.threat = 5000;
    world.status = "won";
    expect(world.payout()[Resource.Scroll]).toBe(0);
    expect(world.scrollsEarned()).toBe(world.heartScrolls + 3);
  });
});
