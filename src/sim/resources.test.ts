// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Resource, unitsAt, yieldOf } from "./resources.ts";
import { Tile } from "./tilemap.ts";

describe("resources", () => {
  it("lets every mineable tile yield something and floor or bedrock nothing", () => {
    expect(yieldOf(Tile.Rock)?.resource).toBe(Resource.Stone);
    expect(yieldOf(Tile.Gem)?.resource).toBe(Resource.Gem);
    expect(yieldOf(Tile.Floor)).toBeUndefined();
    expect(yieldOf(Tile.Bedrock)).toBeUndefined();
  });

  it("values better ores higher", () => {
    const values = [Tile.Rock, Tile.Coal, Tile.Iron, Tile.Gold, Tile.Gem].map((k) => yieldOf(k)?.value ?? 0);
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });

  it("yields more units further from the camp", () => {
    expect(unitsAt(0)).toBe(1);
    expect(unitsAt(15.9)).toBe(1);
    expect(unitsAt(16)).toBe(2);
    expect(unitsAt(40)).toBe(3);
  });
});
