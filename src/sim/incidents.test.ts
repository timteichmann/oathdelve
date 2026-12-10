// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { canDecide, decide, FIRST_INCIDENT, INCIDENTS, maybeIncident } from "./incidents.ts";
import { Resource } from "./resources.ts";
import { type MissionSetup, startMission } from "./setup.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

const SETUP: MissionSetup = { seed: 3, depth: 3, dwarves: 1, hall: 3, smithy: 2, smelter: 2, tavern: 2, runes: [] };

function fresh(incidents = true): World {
  const { world } = startMission(SETUP, false, incidents);
  world.enqueue({ kind: "muster", boon: 0, weapon: "axe" });
  world.update();
  return world;
}

describe("incidents", () => {
  it("come a minute into the dive and make it wait for a decision", () => {
    const world = fresh();
    world.band.hp[0] = world.band.maxHp[0] = 1e9;
    for (let s = 0; s < 120 * STEPS_PER_SECOND && world.incident < 0 && !world.over; s++) world.update();
    expect(world.incident).toBeGreaterThanOrEqual(0);
    expect(world.step).toBeGreaterThanOrEqual(FIRST_INCIDENT * STEPS_PER_SECOND);
    const step = world.step;
    world.update();
    expect(world.step).toBe(step);
    world.enqueue({ kind: "decide", option: canDecide(world, 0) ? 0 : 1 });
    world.update();
    expect(world.incident).toBe(-1);
    expect(world.decisions).toHaveLength(1);
  });

  it("never come in tests of other systems, nor while the Heartstone is carried", () => {
    const off = fresh(false);
    off.step = 10_000;
    off.nextIncident = 0;
    maybeIncident(off);
    expect(off.incident).toBe(-1);
    const carried = fresh();
    carried.heartTaken = true;
    carried.step = 10_000;
    carried.nextIncident = 0;
    maybeIncident(carried);
    expect(carried.incident).toBe(-1);
  });

  it("refuse an option the stock cannot pay for", () => {
    const world = fresh();
    world.incident = INCIDENTS.findIndex((i) => i.id === "merchant");
    world.stock[Resource.Stone] = 0;
    expect(canDecide(world, 0)).toBe(false);
    expect(decide(world, 0)).toBe(false);
    world.stock[Resource.Stone] = 1000;
    expect(decide(world, 0)).toBe(true);
    expect(world.stock[Resource.Gem]).toBeGreaterThan(0);
  });

  it("all change something, every option of every incident", () => {
    const snapshot = (w: World): string =>
      JSON.stringify({ mods: w.mods, stock: Array.from(w.stock), threat: w.threat, xp: w.xp, spawn: w.spawnScale, count: w.band.count, hp: Array.from(w.band.hp), max: Array.from(w.band.maxHp) });
    INCIDENTS.forEach((incident, i) => {
      incident.options.forEach((option, k) => {
        const world = fresh();
        for (let r = 0; r < 6; r++) world.stock[r] = 1000;
        world.threat = 300;
        world.band.hp[0] = 20;
        const before = snapshot(world);
        world.incident = i;
        expect(decide(world, k), `${incident.id}.${option.id}`).toBe(true);
        expect(snapshot(world), `${incident.id}.${option.id}`).not.toBe(before);
      });
    });
  });

  it("all have texts", () => {
    const keys = new Set(Object.keys(EN));
    for (const incident of INCIDENTS) {
      expect(keys.has(`incident.${incident.id}.title`), incident.id).toBe(true);
      expect(keys.has(`incident.${incident.id}.text`), incident.id).toBe(true);
      for (const option of incident.options) expect(keys.has(`incident.${incident.id}.${option.id}`), `${incident.id}.${option.id}`).toBe(true);
    }
  });
});
