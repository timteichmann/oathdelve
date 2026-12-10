// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { joinBand } from "./band.ts";
import { type MissionSetup, startMission } from "./setup.ts";
import { choose, makeOffer, Rarity, TAGS, UPGRADE_TAGS, UPGRADES } from "./upgrades.ts";
import type { World } from "./world.ts";

const SETUP: MissionSetup = { seed: 6, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 1, tavern: 4, runes: [] };

function fresh(): World {
  const { world } = startMission(SETUP, true, false);
  world.enqueue({ kind: "muster", boon: 0, weapon: "axe" });
  world.update();
  return world;
}

/** What a card could change, to see that it did. */
function snapshot(w: World): string {
  return JSON.stringify({ mods: w.mods, hp: Array.from(w.band.hp), max: Array.from(w.band.maxHp), count: w.band.count, wake: w.wake, scrolls: w.heartScrolls, stirs: w.stirs });
}

describe("upgrade cards", () => {
  it("have unique ids, sensible limits, a tag with a name and texts", () => {
    const keys = new Set(Object.keys(EN));
    expect(new Set(UPGRADES.map((u) => u.id)).size).toBe(UPGRADES.length);
    for (const u of UPGRADES) {
      expect(u.max, u.id).toBeGreaterThanOrEqual(1);
      const tag = UPGRADE_TAGS[u.id];
      expect(tag, u.id).toBeDefined();
      expect(TAGS).toContain(tag);
      expect(keys.has(`tag.${tag ?? ""}`), u.id).toBe(true);
      if (u.drawback) expect(keys.has(`upgrade.${u.id}.cost`), u.id).toBe(true);
    }
    expect(UPGRADES.length).toBeGreaterThanOrEqual(45);
  });

  it("each change something", () => {
    for (const u of UPGRADES) {
      const world = fresh();
      world.band.hp[0] = 5;
      const before = snapshot(world);
      u.apply(world);
      expect(snapshot(world), u.id).not.toBe(before);
    }
  });

  it("keystones are rare, come once, and number at least eight", () => {
    const keystones = UPGRADES.filter((u) => u.keystone);
    expect(keystones.length).toBeGreaterThanOrEqual(8);
    for (const k of keystones) {
      expect(k.max, k.id).toBe(1);
      expect(k.rarity, k.id).toBeGreaterThanOrEqual(Rarity.Rare);
    }
  });

  it("show distinct cards, the same for the same seed, within their limits", () => {
    const a = fresh();
    const b = fresh();
    for (const w of [a, b]) {
      w.pendingLevelUps = 1;
      makeOffer(w);
    }
    expect(a.offer).toEqual(b.offer);
    expect(new Set(a.offer).size).toBe(a.offer.length);
    expect(a.offer).toHaveLength(3);
    for (let k = 0; k < 400; k++) {
      a.pendingLevelUps = 1;
      makeOffer(a);
      if (a.offer.length === 0) break;
      choose(a, 0);
    }
    UPGRADES.forEach((u, i) => expect(a.stacks[i] ?? 0, u.id).toBeLessThanOrEqual(u.max));
  });

  it("pause the dive until a card is chosen", () => {
    const world = fresh();
    world.gainXp(1000);
    world.update();
    expect(world.offer.length).toBeGreaterThan(0);
    const step = world.step;
    world.update();
    expect(world.step).toBe(step);
    world.enqueue({ kind: "choose", option: 0 });
    world.update();
    expect(world.picks).toHaveLength(1);
  });

  it("bring rune cards only with their rune, and a new recruit only while the band has room", () => {
    const world = fresh();
    for (let k = 0; k < 200; k++) {
      world.pendingLevelUps = 1;
      makeOffer(world);
      for (const i of world.offer) expect(UPGRADES[i]?.rune, UPGRADES[i]?.id).toBeUndefined();
    }
    while (joinBand(world, world.campX + 0.5, world.campY + 0.5) >= 0);
    const recruit = UPGRADES.findIndex((u) => u.id === "newRecruit");
    expect(UPGRADES[recruit]?.requires?.(world)).toBe(false);
  });

  it("show a fourth card while quick learner lasts", () => {
    const world = fresh();
    world.mods.extraChoices = 1;
    world.pendingLevelUps = 1;
    makeOffer(world);
    expect(world.offer).toHaveLength(4);
  });
});
