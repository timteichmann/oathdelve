// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { UNREACHABLE } from "./flow.ts";
import { generateMine, ORE_TIERS } from "./generate.ts";
import { Tile } from "./tilemap.ts";
import { STEPS_PER_SECOND, World } from "./world.ts";

function mine(seed: number): { world: World; layout: ReturnType<typeof generateMine> } {
  const world = new World({ width: 64, height: 96, seed });
  return { world, layout: generateMine(world) };
}

describe("generateMine", () => {
  it("is the same for the same seed and differs for another", () => {
    expect(Array.from(mine(7).world.map.kind)).toEqual(Array.from(mine(7).world.map.kind));
    expect(Array.from(mine(8).world.map.kind)).not.toEqual(Array.from(mine(7).world.map.kind));
  });

  it("keeps a bedrock border and connects every tunnel end to the camp", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { world, layout } = mine(seed);
      const { map } = world;
      for (let x = 0; x < map.width; x++) {
        expect(map.kind[map.index(x, 0)]).toBe(Tile.Bedrock);
        expect(map.kind[map.index(x, map.height - 1)]).toBe(Tile.Bedrock);
      }
      expect(map.isOpen(layout.campX, layout.campY)).toBe(true);
      for (const point of layout.spawnPoints) expect(world.flow.distance[point]).not.toBe(UNREACHABLE);
    }
  });
});

describe("ore", () => {
  it("only lies as close to the camp as its tier allows, and every tier appears", () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 10; seed++) {
      const { world, layout } = mine(seed);
      const { map } = world;
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          const kind = map.kind[map.index(x, y)];
          const tier = ORE_TIERS.find((t) => t.kind === kind);
          if (!tier) continue;
          seen.add(tier.kind);
          const d = Math.sqrt((x - layout.campX) ** 2 + (y - layout.campY) ** 2);
          expect(d).toBeGreaterThanOrEqual(tier.minDistance);
        }
      }
    }
    expect([...seen].sort()).toEqual(ORE_TIERS.map((t) => t.kind).sort());
  });
});

describe("commands", () => {
  it("replaying the log from the same seed reproduces the mission", () => {
    const play = (dig: (world: World) => void): World => {
      const { world } = mine(3);
      world.spawnDwarves(4);
      world.threat = 55; // the first wave comes during the run
      for (let s = 0; s < 20 * STEPS_PER_SECOND; s++) {
        dig(world);
        world.update();
      }
      return world;
    };
    // Live: dig a tunnel from the camp eastwards, one tile every 30 steps.
    const live = play((world) => {
      if (world.step % 30 === 0) world.enqueue({ kind: "dig", x: 32 + 6 + world.step / 30, y: 48 });
    });
    expect(live.log.length).toBeGreaterThan(10);
    const replay = play((world) => {
      if (world.step === 0) for (const entry of live.log) world.schedule(entry.step, entry.command);
    });
    expect(replay.hash()).toBe(live.hash());
    expect(replay.log).toEqual(live.log);
  });
});
