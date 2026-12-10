// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { living } from "./band.ts";
import { SimEvent } from "./events.ts";
import { UNREACHABLE } from "./flow.ts";
import { type MissionSetup, startMission } from "./setup.ts";
import type { World } from "./world.ts";

const SETUP: MissionSetup = { seed: 4, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] };

function dive(setup: MissionSetup = SETUP): World {
  const { world } = startMission(setup, false, false);
  world.enqueue({ kind: "muster", boon: 0, weapon: "axe" });
  world.update();
  world.mods.spawnSpacing = 1e9;
  return world;
}

describe("lost dwarves", () => {
  it("wait sealed in hollows, one more than the band has room for", () => {
    const world = dive();
    expect(world.lost.length).toBe(world.bandMax - 1 + 1);
    for (const t of world.lost) expect(world.flow.distance[t]).toBe(UNREACHABLE);
  });

  it("join the band when a tunnel reaches them", () => {
    const world = dive();
    const t = world.lost[0] ?? 0;
    const tx = t % world.map.width;
    const ty = Math.floor(t / world.map.width);
    // Open a way from the shaft to the hollow.
    let x = world.campX;
    let y = world.campY;
    while (x !== tx || y !== ty) {
      if (x !== tx) x += Math.sign(tx - x);
      else y += Math.sign(ty - y);
      world.enqueue({ kind: "dig", x, y });
    }
    let joined = false;
    for (let s = 0; s < 30; s++) {
      world.update();
      for (let k = 0; k < world.events.count; k++) if (world.events.kind[k] === SimEvent.Joined) joined = true;
    }
    expect(joined).toBe(true);
    expect(living(world)).toBe(2);
    expect(world.rescued).toBe(1);
    expect(world.lost).not.toContain(t);
  });

  it("bring only experience once the band is full", () => {
    const world = dive();
    world.bandMax = 1;
    const t = world.lost[0] ?? 0;
    world.map.set(t % world.map.width, Math.floor(t / world.map.width), 0);
    world.flow.distance[t] = 10;
    const xp = world.xp;
    world.lost.splice(1);
    world.update();
    expect(living(world)).toBe(1);
    expect(world.xp).toBeGreaterThan(xp);
  });
});
