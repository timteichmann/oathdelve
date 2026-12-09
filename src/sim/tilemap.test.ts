// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Tile, TileMap } from "./tilemap.ts";

describe("TileMap", () => {
  it("starts as rock and treats the outside as solid", () => {
    const map = new TileMap(4, 3);
    expect(map.isOpen(1, 1)).toBe(false);
    expect(map.isOpen(-1, 0)).toBe(false);
    expect(map.isOpen(4, 0)).toBe(false);
    map.set(1, 1, Tile.Floor);
    expect(map.isOpen(1, 1)).toBe(true);
  });

  it("opens rock once its hit points are used up", () => {
    const map = new TileMap(4, 4);
    expect(map.mine(2, 2, 60)).toBe(false);
    expect(map.isOpen(2, 2)).toBe(false);
    expect(map.mine(2, 2, 60)).toBe(true);
    expect(map.isOpen(2, 2)).toBe(true);
    expect(map.mine(2, 2, 60)).toBe(false);
  });

  it("keeps fractional damage, so rock never ends up solid with no hit points", () => {
    const map = new TileMap(4, 4);
    let hits = 0;
    while (!map.mine(1, 1, 2.3)) {
      hits++;
      expect(map.isMineable(map.index(1, 1))).toBe(true);
    }
    // 100 hit points at 2.3 a hit: the 44th hit breaks it.
    expect(hits + 1).toBe(44);
    expect(map.isOpen(1, 1)).toBe(true);
  });

  it("cannot mine bedrock or outside the map", () => {
    const map = new TileMap(3, 3, Tile.Bedrock);
    expect(map.mine(1, 1, 1000)).toBe(false);
    expect(map.mine(5, 5, 1000)).toBe(false);
    expect(map.isOpen(1, 1)).toBe(false);
  });

  it("logs every change for each consumer separately", () => {
    const map = new TileMap(100, 100);
    map.set(0, 0, Tile.Floor);
    let flow = 0;
    const seen: number[] = [];
    flow = map.changesSince(flow, (i) => seen.push(i));
    expect(seen).toEqual([0]);
    for (let x = 0; x < 100; x++) map.mine(x, 5, 1000);
    let light = 0;
    const lit: number[] = [];
    light = map.changesSince(light, (i) => lit.push(i));
    flow = map.changesSince(flow, (i) => seen.push(i));
    expect(lit).toHaveLength(101);
    expect(seen).toHaveLength(101);
    expect(seen[100]).toBe(map.index(99, 5));
    expect(flow).toBe(light);
  });
});
