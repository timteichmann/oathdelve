// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { generateMine, ORE_TIERS } from "./generate.ts";
import { Tile } from "./tilemap.ts";
import { World } from "./world.ts";

function mine(seed: number): { world: World; layout: ReturnType<typeof generateMine> } {
  const world = new World({ width: 64, height: 96, seed });
  return { world, layout: generateMine(world, { lairs: 7, lost: 3 }) };
}

describe("generateMine", () => {
  it("is the same for the same seed and differs for another", () => {
    expect(Array.from(mine(7).world.map.kind)).toEqual(Array.from(mine(7).world.map.kind));
    expect(Array.from(mine(8).world.map.kind)).not.toEqual(Array.from(mine(7).world.map.kind));
  });

  it("keeps a bedrock border and an open cave round the shaft, and nothing else open but lairs and hollows", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { world, layout } = mine(seed);
      const { map } = world;
      for (let x = 0; x < map.width; x++) {
        expect(map.kind[map.index(x, 0)]).toBe(Tile.Bedrock);
        expect(map.kind[map.index(x, map.height - 1)]).toBe(Tile.Bedrock);
      }
      expect(map.isOpen(layout.campX, layout.campY)).toBe(true);
      const sealed = new Set([...world.lairs.flatMap((l) => l.tiles), ...world.lost]);
      for (let i = 0; i < map.kind.length; i++) {
        if (map.kind[i] !== Tile.Floor) continue;
        const near = world.campDistance(i % map.width, Math.floor(i / map.width)) <= 6;
        expect(near || sealed.has(i), `seed ${seed} tile ${i}`).toBe(true);
      }
    }
  });

  it("places the Heartstone about its distance out, and the vaults", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { world } = mine(seed);
      const w = world.map.width;
      expect(world.map.kind[world.heart]).toBe(Tile.Heartstone);
      expect(Math.abs(world.campDistance(world.heart % w, Math.floor(world.heart / w)) - world.heartDistance)).toBeLessThan(4);
      for (const v of world.vaults) expect(world.map.kind[v]).toBe(Tile.Vault);
    }
  });
});

describe("ore", () => {
  it("only lies as close to the shaft as its tier allows (round lairs a tier richer), and every tier appears", () => {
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
          expect(d).toBeGreaterThanOrEqual(tier.minDistance - 10);
        }
      }
    }
    expect([...seen].sort()).toEqual(ORE_TIERS.map((t) => t.kind).sort());
  });
});
