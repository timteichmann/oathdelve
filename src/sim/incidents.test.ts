// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { canDecide, decide, FIRST_INCIDENT, INCIDENTS, INCIDENT_GAP, INCIDENT_SPREAD, maybeIncident } from "./incidents.ts";
import { Resource } from "./resources.ts";
import { startMission } from "./setup.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

const setup = { seed: 3, depth: 3, dwarves: 6, hall: 3, smithy: 2, smelter: 2, runes: [] };

/** A dive that takes the first card at every level-up and stops at the first incident (or the end). */
function untilIncident(world: World, seconds: number): void {
  for (let s = 0; s < seconds * STEPS_PER_SECOND && world.incident < 0 && !world.over; s++) {
    if (world.offer.length > 0) world.enqueue({ kind: "choose", option: 0 });
    world.update();
  }
}

describe("incidents", () => {
  it("come a minute into the dive and make it wait for a decision", () => {
    const { world } = startMission(setup);
    untilIncident(world, 200);
    expect(world.incident).toBeGreaterThanOrEqual(0);
    expect(world.step).toBeGreaterThanOrEqual(FIRST_INCIDENT * STEPS_PER_SECOND);
    const step = world.step;
    for (let k = 0; k < 30; k++) world.update();
    expect(world.step).toBe(step);
    const option = canDecide(world, 0) ? 0 : 1;
    world.enqueue({ kind: "decide", option });
    world.update();
    expect(world.incident).toBe(-1);
    expect(world.decisions).toHaveLength(1);
    expect(world.step).toBe(step + 1);
    // The next one is due 70 to 90 seconds later, and is another.
    expect(world.nextIncident - step).toBeGreaterThanOrEqual(INCIDENT_GAP * STEPS_PER_SECOND);
    expect(world.nextIncident - step).toBeLessThanOrEqual((INCIDENT_GAP + INCIDENT_SPREAD) * STEPS_PER_SECOND);
    const first = world.seen[0];
    untilIncident(world, 200);
    if (world.incident >= 0) expect(world.incident).not.toBe(first);
  });

  it("never come in tests of other systems, nor while the Heartstone is carried", () => {
    const off = startMission(setup, true, false).world;
    untilIncident(off, 120);
    expect(off.seen).toEqual([]);
    const { world } = startMission(setup);
    world.heartCarrier = 0;
    world.step = 10_000;
    world.nextIncident = 0;
    maybeIncident(world);
    expect(world.incident).toBe(-1);
  });

  it("refuse an option the stock cannot pay for", () => {
    const { world } = startMission(setup);
    world.incident = INCIDENTS.findIndex((i) => i.id === "merchant");
    world.stock[Resource.Stone] = 0;
    expect(canDecide(world, 0)).toBe(false);
    expect(decide(world, 0)).toBe(false);
    expect(world.incident).toBeGreaterThanOrEqual(0);
    world.stock[Resource.Stone] = 1000;
    expect(decide(world, 0)).toBe(true);
    expect(world.stock[Resource.Gem]).toBeGreaterThan(0);
  });

  it("all change something, every option of every incident", () => {
    const snapshot = (w: World): string =>
      JSON.stringify({
        mods: w.mods,
        stock: Array.from(w.stock),
        camp: [w.campHp, w.campMaxHp],
        threat: w.threat,
        xp: w.xp,
        waves: [w.nextWaveThreat, w.waveScale],
        dwarves: w.dwarves.count,
        hp: Array.from(w.dwarves.hp.subarray(0, w.dwarves.count)),
      });
    INCIDENTS.forEach((incident, i) => {
      incident.options.forEach((option, k) => {
        const { world } = startMission(setup);
        for (let r = 0; r < 6; r++) world.stock[r] = 1000;
        world.threat = 300;
        world.campHp = world.campMaxHp - 50;
        // Somebody out at work, for the falling stone.
        world.dwarves.state[0] = 2;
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
    expect(INCIDENTS.length).toBeGreaterThanOrEqual(12);
  });
});
