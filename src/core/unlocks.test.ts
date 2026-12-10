// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { MAX_DEPTH } from "../sim/depths.ts";
import { Enemy } from "../sim/enemies.ts";
import { INCIDENTS, maybeIncident } from "../sim/incidents.ts";
import { startMission } from "../sim/setup.ts";
import { TRAITS } from "../sim/traits.ts";
import { makeOffer, UPGRADES } from "../sim/upgrades.ts";
import { ledgerLines, recordFinds } from "./ledger.ts";
import { freshProgress } from "./progress.ts";
import { fillRoster } from "./roster.ts";
import { BUILDING_DEFS, missionSetup } from "./town.ts";
import { isOpen, keyOf, lockedKeys, newlyOpen, openedBy, snapshot, UNLOCKS } from "./unlocks.ts";

const built = (): ReturnType<typeof freshProgress> => {
  const p = freshProgress();
  for (const def of BUILDING_DEFS) p.buildings[def.id] = def.maxLevel;
  p.depth = MAX_DEPTH;
  return p;
};

describe("unlocks", () => {
  it("name real cards, incidents and traits, each once, and plenty of them", () => {
    expect(UNLOCKS.length).toBeGreaterThanOrEqual(25);
    expect(new Set(UNLOCKS.map(keyOf)).size).toBe(UNLOCKS.length);
    for (const u of UNLOCKS) {
      const known = u.kind === "card" ? UPGRADES.some((x) => x.id === u.id) : u.kind === "incident" ? INCIDENTS.some((x) => x.id === u.id) : TRAITS.some((x) => x.id === u.id);
      expect(known, keyOf(u)).toBe(true);
    }
    // Every keystone waits for the town.
    for (const card of UPGRADES.filter((x) => x.keystone)) expect(UNLOCKS.some((u) => u.id === card.id), card.id).toBe(true);
  });

  it("open as the town grows and the troop goes deeper", () => {
    const young = freshProgress();
    expect(lockedKeys(young)).toContain("card:ricochet");
    expect(isOpen(young, "card", "sharpPicks")).toBe(true);
    expect(lockedKeys(built())).toEqual([]);
    const after = freshProgress();
    after.buildings.smelter = 2;
    after.depth = 2;
    expect(newlyOpen(snapshot(young), after).map(keyOf).sort()).toEqual(["card:piercingBolts", "card:ricochet", "incident:shrine"]);
    expect(openedBy("smelter", 2).map((u) => u.id)).toEqual(["ricochet"]);
  });

  it("keep locked cards and incidents out of a mission, and traits away from recruits", () => {
    const p = freshProgress();
    const { world } = startMission(missionSetup(p));
    world.oathOffer = [];
    for (let k = 0; k < 300; k++) {
      makeOffer(world);
      for (const i of world.offer) expect(world.locked.has(`card:${UPGRADES[i]?.id}`), UPGRADES[i]?.id).toBe(false);
    }
    for (let k = 0; k < 20; k++) {
      world.incident = -1;
      world.nextIncident = 0;
      world.seen.length = 0;
      maybeIncident(world);
      expect(world.locked.has(`incident:${INCIDENTS[world.incident]?.id}`)).toBe(false);
    }
    fillRoster(p, 200);
    for (const d of p.roster) expect(isOpen(p, "trait", d.trait), d.trait).toBe(true);
  });
});

describe("the ledger", () => {
  it("counts what the troop met, once each, and names what comes next", () => {
    const p = freshProgress();
    recordFinds(p, { kinds: (1 << Enemy.Goblin) | (1 << Enemy.Lurker), incidents: [0, 0, 1], cards: [0, 1, 1] });
    recordFinds(p, { kinds: 1 << Enemy.Goblin, incidents: [1], cards: [] });
    expect(p.met.enemies).toEqual(["goblin", "lurker"]);
    expect(p.met.incidents).toHaveLength(2);
    expect(p.met.cards).toHaveLength(2);
    const lines = ledgerLines(p, String);
    expect(lines.some((l) => l.right === `2/${6}`)).toBe(true);
    expect(lines.filter((l) => l.tone === "faded" && l.right !== undefined).length).toBeGreaterThan(0);
  });
});
