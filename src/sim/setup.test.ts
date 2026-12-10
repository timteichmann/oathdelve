// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { DWARF_HP } from "./band.ts";
import { BOONS } from "./boons.ts";
import { RUNES, runeStrength } from "./runes.ts";
import { bandLimit, HALL_HP, type MissionSetup, ROLL_HP, ROLL_POWER, ROLL_SPEED, SMELTER_BOLTS, SMITHY_DAMAGE, SMITHY_MINING, startMission } from "./setup.ts";
import { WEAPONS } from "./weapons.ts";
import { boostOf } from "./traits.ts";

const plain: MissionSetup = { seed: 3, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] };

describe("startMission", () => {
  it("starts the whole band at the shaft, each with its own weapon", () => {
    const { world } = startMission({ ...plain, dwarves: 3, crew: [{ trait: "tough", rank: 0, weapon: "hammer" }, { trait: "tough", rank: 0, weapon: "bombs" }, { trait: "tough", rank: 0 }] }, false, false);
    expect(world.band.count).toBe(3);
    expect(world.leader).toBe(0);
    expect(Array.from(world.band.weapon.subarray(0, 3)).map((k) => WEAPONS[k]?.id)).toEqual(["hammer", "bombs", "axe"]);
  });

  it("lets the tavern make room for more, up to five", () => {
    expect([0, 1, 2, 3, 4, 5].map(bandLimit)).toEqual([3, 3, 4, 4, 5, 5]);
  });


  it("applies the town's gear", () => {
    const { world } = startMission({ ...plain, hall: 3, smithy: 2, smelter: 5 }, false, false);
    expect(world.mods.maxHp).toBe(2 * HALL_HP);
    expect(world.mods.minePower).toBeCloseTo(1 + 2 * SMITHY_MINING);
    expect(world.mods.damage).toBeCloseTo(1 + 2 * SMITHY_DAMAGE);
    expect(world.mods.rangedDamage).toBe(5 * SMELTER_BOLTS);
    expect(world.band.maxHp[0]).toBe(DWARF_HP + 2 * HALL_HP + world.rolls.hp);
  });

  it("rolls the leader's numbers, within their bounds, the same for the same seed", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { world } = startMission({ ...plain, seed }, false, false);
      const again = startMission({ ...plain, seed }, false, false).world;
      expect(world.rolls).toEqual(again.rolls);
      expect(world.rolls.hp).toBeGreaterThanOrEqual(ROLL_HP[0]);
      expect(world.rolls.hp).toBeLessThanOrEqual(ROLL_HP[1]);
      expect(world.rolls.speed).toBeGreaterThanOrEqual(ROLL_SPEED[0] - 0.005);
      expect(world.rolls.speed).toBeLessThanOrEqual(ROLL_SPEED[1] + 0.005);
      expect(world.rolls.power).toBeGreaterThanOrEqual(ROLL_POWER[0] - 0.005);
      expect(world.rolls.power).toBeLessThanOrEqual(ROLL_POWER[1] + 0.005);
    }
  });

  it("gives the crew their traits and ranks", () => {
    const { world } = startMission({ ...plain, crew: [{ trait: "tough", rank: 3 }] }, false, false);
    expect(world.band.maxHp[0]).toBe(DWARF_HP + boostOf("tough", 3).hp + world.rolls.hp);
  });

  it("makes runes stronger with their rank, and gives every rune an effect", () => {
    const one = startMission({ ...plain, runes: [{ id: "uruz", rank: 1 }] }, false, false).world;
    const five = startMission({ ...plain, runes: [{ id: "uruz", rank: 5 }] }, false, false).world;
    expect(five.mods.minePower).toBeCloseTo(1 + 0.3 * runeStrength(5));
    expect(one.mods.minePower).toBeCloseTo(1.3);
    const base = JSON.stringify(startMission(plain, false, false).world.mods);
    for (const rune of RUNES) {
      const { world } = startMission({ ...plain, runes: [{ id: rune.id, rank: 1 }] }, false, false);
      expect(JSON.stringify(world.mods) !== base || world.pendingLevelUps > 0, rune.id).toBe(true);
    }
  });

  it("offers three different boons, each with an effect", () => {
    const { world } = startMission(plain, false, false);
    expect(new Set(world.boonOffer).size).toBe(3);
    for (let b = 0; b < BOONS.length; b++) {
      const w = startMission(plain, false, false).world;
      const before = JSON.stringify([w.mods, Array.from(w.band.maxHp)]);
      BOONS[b]?.apply(w);
      expect(JSON.stringify([w.mods, Array.from(w.band.maxHp)]), BOONS[b]?.id).not.toBe(before);
    }
  });
});
