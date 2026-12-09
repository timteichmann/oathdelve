// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Events, SimEvent } from "./events.ts";
import { generateMine } from "./generate.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

describe("events", () => {
  it("drop what does not fit and empty on clear", () => {
    const events = new Events(2);
    events.push(SimEvent.Shot, 1, 2, 3);
    events.push(SimEvent.Kill, 4, 5, 1);
    events.push(SimEvent.Break, 6, 7);
    expect(events.count).toBe(2);
    expect([events.kind[1], events.x[1], events.y[1], events.arg[1]]).toEqual([SimEvent.Kill, 4, 5, 1]);
    events.clear();
    expect(events.count).toBe(0);
  });

  it("report a mission's shots, kills, breaks and deposits as they happen", () => {
    const world = new World({ width: 64, height: 96, seed: 4, offers: false });
    generateMine(world);
    world.spawnDwarves(6);
    const seen = new Map<number, number>();
    let campDamage = 0;
    for (let s = 0; s < 8 * 60 * STEPS_PER_SECOND && world.status === "running"; s++) {
      world.update();
      const { events } = world;
      for (let k = 0; k < events.count; k++) {
        const kind = events.kind[k] ?? 0;
        seen.set(kind, (seen.get(kind) ?? 0) + 1);
        if (kind === SimEvent.CampHit) campDamage += events.arg[k] ?? 0;
      }
    }
    expect(seen.get(SimEvent.Break)).toBe(world.minedTiles);
    expect(seen.get(SimEvent.Kill)).toBe(world.kills);
    expect(seen.get(SimEvent.Shot) ?? 0).toBeGreaterThan(0);
    expect(seen.get(SimEvent.Hit) ?? 0).toBeGreaterThan(0);
    expect(seen.get(SimEvent.Deposit) ?? 0).toBeGreaterThan(0);
    expect(seen.get(SimEvent.Emerge) ?? 0).toBe(world.kills + world.enemies.count);
    if (world.status === "failed") expect(campDamage).toBeGreaterThanOrEqual(100);
  });
});
