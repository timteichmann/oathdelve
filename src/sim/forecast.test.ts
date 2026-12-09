// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { defenceDps, Foreboding, foresee, GRIM_AT, OMEN_HOLD, Omen, omenOf, UNEASY_AT } from "./forecast.ts";
import { generateMine } from "./generate.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed = 1): World {
  const world = new World({ width: 64, height: 96, seed, offers: false });
  generateMine(world);
  world.spawnDwarves(5);
  world.nextWaveThreat = Number.POSITIVE_INFINITY;
  // Open up some mine so there are faces to emerge from.
  for (let s = 0; s < 60 * STEPS_PER_SECOND; s++) world.update();
  return world;
}

describe("forecast", () => {
  it("expects nothing when the next wave is tiny and the defence strong", () => {
    const world = mission();
    world.wave = 0;
    world.mods.ballistas = 4;
    world.mods.ballistaDamage = 30;
    expect(foresee(world).now).toBe(0);
    expect(foresee(world).next).toBe(0);
  });

  it("expects more damage from bigger and tougher waves", () => {
    const world = mission();
    world.mods.ballistas = 1;
    const at = (wave: number, hp: number): number => {
      world.wave = wave;
      world.enemyHp = hp;
      return foresee(world).next;
    };
    let last = -1;
    for (const wave of [2, 5, 10, 20]) {
      const damage = at(wave, 1);
      expect(damage).toBeGreaterThanOrEqual(last);
      last = damage;
    }
    expect(last).toBeGreaterThan(0);
    expect(at(10, 3)).toBeGreaterThan(at(10, 1));
  });

  it("expects less damage with more ballistas, harder bolts and more guards", () => {
    const world = mission();
    world.wave = 12;
    const next = (): number => foresee(world).next;
    const base = next();
    expect(base).toBeGreaterThan(0);
    world.mods.ballistas = 2;
    const two = next();
    expect(two).toBeLessThan(base);
    world.mods.ballistaDamage = 6;
    const harder = next();
    expect(harder).toBeLessThan(two);
    world.guards = 3;
    expect(next()).toBeLessThanOrEqual(harder);
    expect(defenceDps(world)).toBeGreaterThan(0);
  });

  it("counts enemies already about in the fight now", () => {
    const world = mission();
    world.mods.ballistas = 0;
    expect(foresee(world).now).toBe(0);
    for (let k = 0; k < 10; k++) world.enemies.spawn(world.campX + 0.5, world.campY + 4.5, 0);
    expect(foresee(world).now).toBeGreaterThan(0);
  });

  it("names the omen by the share of the camp a fight costs", () => {
    expect(omenOf(0)).toBe(Omen.Calm);
    expect(omenOf(UNEASY_AT)).toBe(Omen.Uneasy);
    expect(omenOf(GRIM_AT)).toBe(Omen.Grim);
  });

  it("does not change the simulation", () => {
    const a = mission(3);
    const b = mission(3);
    for (let s = 0; s < 30 * STEPS_PER_SECOND; s++) {
      a.update();
      b.update();
      if (s % STEPS_PER_SECOND === 0) foresee(a);
    }
    expect(a.hash()).toBe(b.hash());
  });
});

describe("foreboding", () => {
  it("sounds the alarm once when the omen turns grim and holds, not on a blip", () => {
    const world = mission();
    const calm = (): void => {
      world.wave = 0;
      world.mods.ballistas = 4;
      world.mods.ballistaDamage = 50;
    };
    const grim = (): void => {
      world.wave = 15;
      world.mods.ballistas = 0;
    };
    const foreboding = new Foreboding();
    calm();
    expect(foreboding.update(world)).toBeUndefined();
    // A blip: grim for one check only.
    grim();
    expect(foreboding.update(world)).toBeUndefined();
    calm();
    expect(foreboding.update(world)).toBeUndefined();
    expect(foreboding.omen).toBe(Omen.Calm);
    // Held: the alarm once the omen has held OMEN_HOLD checks in a row, then quiet.
    grim();
    const said = Array.from({ length: OMEN_HOLD + 1 }, () => foreboding.update(world));
    expect(said).toEqual([...Array.from({ length: OMEN_HOLD - 1 }, () => undefined), "grim", undefined]);
    expect(foreboding.omen).toBe(Omen.Grim);
    // A wave starting under a grim omen is called out again.
    world.wave = 16;
    expect(foreboding.update(world)).toBe("wave");
  });

  it("keeps quiet while the Heartstone is carried home", () => {
    const world = mission();
    world.mods.ballistas = 0;
    world.wave = 15;
    world.heartCarrier = 0;
    const foreboding = new Foreboding();
    for (let k = 0; k < 5; k++) expect(foreboding.update(world)).toBeUndefined();
    expect(foreboding.omen).toBe(Omen.Grim);
  });
});
