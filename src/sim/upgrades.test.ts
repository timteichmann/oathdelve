// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { ballistaRange, boltDamage } from "./defense.ts";
import { bagCapacity, guardBlow } from "./dwarves.ts";
import { generateMine } from "./generate.ts";
import { Tile } from "./tilemap.ts";
import { choose, makeOffer, Rarity, upgradeIndex, UPGRADES } from "./upgrades.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mission(seed: number, offers = true): World {
  const world = new World({ width: 64, height: 96, seed, offers });
  generateMine(world);
  world.spawnDwarves(6);
  return world;
}

/** Everything an upgrade may change, as a comparable snapshot. */
function snapshot(world: World): string {
  return JSON.stringify({ mods: world.mods, max: world.campMaxHp, hp: world.campHp, dwarves: world.dwarves.count, heart: world.heartScrolls, stirs: world.stirs, wake: world.wakeFactor });
}

/** For every number an upgrade changes: +1 if more is better for the player, -1 if less is. */
const BETTER: Readonly<Record<string, 1 | -1>> = {
  threat: -1,
  ballistaReload: -1,
  guardReload: -1,
  campMaxHp: 1,
  campHp: 1,
  stirs: -1,
  wakeFactor: -1,
};

/** Which of the world's numbers an upgrade made better and which worse. */
function effects(id: string): { better: string[]; worse: string[] } {
  const world = mission(5, false);
  const flat = (): Record<string, number> => ({
    ...Object.fromEntries(Object.entries(world.mods).map(([k, v]) => [k, Number(v)])),
    campMaxHp: world.campMaxHp,
    campHp: world.campHp,
    dwarves: world.dwarves.count,
    stirs: world.stirs,
    wakeFactor: world.wakeFactor,
  });
  world.campHp = world.campMaxHp - 50;
  const before = flat();
  UPGRADES[upgradeIndex(id)]?.apply(world);
  const after = flat();
  const better: string[] = [];
  const worse: string[] = [];
  for (const key of Object.keys(after)) {
    const change = (after[key] ?? 0) - (before[key] ?? 0);
    if (change === 0) continue;
    (change * (BETTER[key] ?? 1) > 0 ? better : worse).push(key);
  }
  return { better, worse };
}

describe("trade-offs", () => {
  it("make one thing better and another worse; no other card makes anything worse", () => {
    const trades = UPGRADES.filter((u) => u.drawback);
    expect(trades.length).toBeGreaterThanOrEqual(12);
    for (const u of UPGRADES) {
      const { better, worse } = effects(u.id);
      if (u.drawback) {
        expect(better.length, u.id).toBeGreaterThan(0);
        expect(worse.length, u.id).toBeGreaterThan(0);
      } else {
        expect(worse, u.id).toEqual([]);
      }
    }
  });

  it("keep every stat sane when all are stacked to the limit", () => {
    const world = mission(6, false);
    for (const u of UPGRADES) for (let k = 0; k < Math.min(u.max, 5); k++) u.apply(world);
    const { mods } = world;
    expect(ballistaRange(mods)).toBeGreaterThanOrEqual(2);
    expect(boltDamage(mods)).toBeGreaterThanOrEqual(1);
    expect(guardBlow(mods)).toBeGreaterThanOrEqual(1);
    expect(bagCapacity(mods)).toBeGreaterThanOrEqual(2);
    expect(mods.dwarfSpeed).toBeGreaterThan(0);
    expect(mods.minePower).toBeGreaterThan(0);
    expect(mods.threat).toBeGreaterThan(0);
    expect(mods.campArmor).toBeLessThanOrEqual(0.6);
    expect(world.campMaxHp).toBeGreaterThan(0);
    expect(world.campHp).toBeLessThanOrEqual(world.campMaxHp);
    // Only drawbacks pull the worst of them down, and not to nothing.
    const lean = mission(7, false);
    for (const u of UPGRADES.filter((x) => x.drawback)) for (let k = 0; k < u.max; k++) u.apply(lean);
    expect(ballistaRange(lean.mods)).toBeGreaterThanOrEqual(2);
    expect(bagCapacity(lean.mods)).toBeGreaterThanOrEqual(2);
    expect(boltDamage(lean.mods)).toBeGreaterThanOrEqual(1);
    expect(lean.campMaxHp).toBeGreaterThan(0);
  });

  it("show up often once the level-ups come", () => {
    const world = mission(8);
    world.pendingLevelUps = 400;
    makeOffer(world);
    let withTrade = 0;
    let offers = 0;
    for (let k = 0; k < 400 && world.offer.length > 0; k++) {
      offers++;
      if (world.offer.some((i) => UPGRADES[i]?.drawback)) withTrade++;
      choose(world, k % world.offer.length);
    }
    expect(withTrade / offers).toBeGreaterThanOrEqual(0.3);
  });
});

describe("upgrades", () => {
  it("have unique ids and sensible limits", () => {
    expect(new Set(UPGRADES.map((u) => u.id)).size).toBe(UPGRADES.length);
    expect(UPGRADES.length).toBeGreaterThanOrEqual(30);
    for (const u of UPGRADES) expect(u.max).toBeGreaterThan(0);
    for (const r of [Rarity.Common, Rarity.Uncommon, Rarity.Rare, Rarity.Legendary]) {
      expect(UPGRADES.some((u) => u.rarity === r)).toBe(true);
    }
  });

  it("bring rune cards only with their rune", () => {
    const plain = mission(11);
    plain.pendingLevelUps = 1000;
    makeOffer(plain);
    for (let k = 0; k < 1000 && plain.offer.length > 0; k++) choose(plain, 0);
    expect(plain.picks.some((i) => UPGRADES[i]?.rune !== undefined)).toBe(false);
    const runed = mission(11);
    runed.runes.push("uruz");
    runed.pendingLevelUps = 1000;
    makeOffer(runed);
    for (let k = 0; k < 1000 && runed.offer.length > 0; k++) choose(runed, 0);
    expect(runed.picks).toContain(upgradeIndex("deepDelvers"));
    expect(runed.picks).not.toContain(upgradeIndex("stoneskin"));
  });

  it("each change something", () => {
    for (const upgrade of UPGRADES) {
      const world = mission(1);
      world.campHp = 50;
      const before = snapshot(world);
      upgrade.apply(world);
      expect(snapshot(world), upgrade.id).not.toBe(before);
    }
  });
});

describe("offers", () => {
  it("show distinct cards, the same for the same seed", () => {
    const a = mission(5);
    const b = mission(5);
    for (const w of [a, b]) {
      w.pendingLevelUps = 1;
      makeOffer(w);
    }
    expect(a.offer).toHaveLength(3);
    expect(new Set(a.offer).size).toBe(3);
    expect(a.offer).toEqual(b.offer);
  });

  it("never offer an upgrade beyond its limit, and stop offering when all are taken", () => {
    const world = mission(6);
    world.pendingLevelUps = 1000;
    makeOffer(world);
    for (let k = 0; k < 1000 && world.offer.length > 0; k++) choose(world, k % world.offer.length);
    UPGRADES.forEach((u, i) => expect(world.stacks[i] ?? 0, u.id).toBeLessThanOrEqual(u.max));
    // Cards that runes bring are not on offer without their rune.
    const limits = UPGRADES.reduce((n, u) => n + (u.rune === undefined ? u.max : 0), 0);
    expect(world.picks.length).toBeLessThanOrEqual(limits);
    expect(world.picks.length).toBeGreaterThan(limits - 10); // only "new recruit" may stop early
    // With nothing left to offer, the mission does not pause.
    const step = world.step;
    world.update();
    expect(world.step).toBe(step + 1);
  });

  it("pause the mission until a card is chosen", () => {
    const world = mission(7);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    while (world.offer.length === 0) world.update();
    const step = world.step;
    for (let k = 0; k < 30; k++) world.update();
    expect(world.step).toBe(step);
    const pending = world.pendingLevelUps;
    world.enqueue({ kind: "choose", option: 1 });
    world.update();
    expect(world.pendingLevelUps).toBe(pending - 1);
    expect(world.picks).toHaveLength(1);
  });

  it("show a fourth card while quick learner lasts", () => {
    const world = mission(8);
    world.mods.extraChoices = 1;
    world.pendingLevelUps = 2;
    makeOffer(world);
    expect(world.offer).toHaveLength(4);
    choose(world, 0);
    expect(world.offer).toHaveLength(3);
  });

  it("replay identically with the choices in the log", () => {
    const play = (choices?: World["log"]): World => {
      const world = mission(9);
      if (choices) for (const entry of choices) world.schedule(entry.step, entry.command);
      for (let k = 0; k < 4 * 60 * STEPS_PER_SECOND && world.status === "running"; k++) {
        if (!choices && world.offer.length > 0) world.enqueue({ kind: "choose", option: world.step % world.offer.length });
        world.update();
      }
      return world;
    };
    const live = play();
    expect(live.picks.length).toBeGreaterThan(3);
    const replay = play(live.log);
    expect(replay.picks).toEqual(live.picks);
    expect(replay.hash()).toBe(live.hash());
  });
});

describe("upgrade effects", () => {
  it("big sacks let dwarves carry more before walking back", () => {
    const world = mission(10, false);
    UPGRADES[upgradeIndex("bigSacks")]?.apply(world);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    let most = 0;
    for (let k = 0; k < 60 * STEPS_PER_SECOND; k++) {
      world.update();
      for (let i = 0; i < world.dwarves.count; i++) most = Math.max(most, world.dwarves.bagCount[i] ?? 0);
    }
    expect(most).toBeGreaterThanOrEqual(6);
  });

  it("another ballista shoots alongside the first", () => {
    const world = new World({ width: 40, height: 40, seed: 1, offers: false });
    for (let y = 1; y < 39; y++) for (let x = 1; x < 39; x++) world.map.set(x, y, Tile.Floor);
    world.campX = 20;
    world.campY = 20;
    world.flow.setGoals([world.map.index(20, 20)]);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    UPGRADES[upgradeIndex("anotherBallista")]?.apply(world);
    world.enemies.spawn(16.5, 18.5, 1);
    world.enemies.spawn(24.5, 18.5, 1);
    world.update();
    expect(world.defense.shotStep.filter((s) => s === 0)).toHaveLength(2);
  });

  it("spiked walls hurt attackers, and a second wind saves the camp once", () => {
    const world = new World({ width: 40, height: 40, seed: 1, offers: false });
    for (let y = 1; y < 39; y++) for (let x = 1; x < 39; x++) world.map.set(x, y, Tile.Floor);
    world.campX = 20;
    world.campY = 20;
    world.flow.setGoals([world.map.index(20, 20)]);
    world.nextWaveThreat = Number.POSITIVE_INFINITY;
    world.mods.ballistas = 0;
    UPGRADES[upgradeIndex("spikedWalls")]?.apply(world);
    UPGRADES[upgradeIndex("secondWind")]?.apply(world);
    for (let k = 0; k < 40; k++) world.enemies.spawn(20.5 + (k % 5) * 0.2, 21.5, 1, 1000);
    world.campHp = 5;
    for (let k = 0; k < 3 * STEPS_PER_SECOND; k++) world.update();
    expect(world.mods.secondWind).toBe(0);
    expect(world.enemies.hp[0]).toBeLessThan(1000);
  });
});
