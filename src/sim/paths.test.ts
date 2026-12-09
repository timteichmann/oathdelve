// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { FlowField } from "./flow.ts";
import { PathFinder } from "./paths.ts";
import { Tile, TileMap } from "./tilemap.ts";

function parse(rows: readonly string[]): TileMap {
  const map = new TileMap(rows[0]?.length ?? 0, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] !== "#") map.set(x, y, Tile.Floor);
  });
  return map;
}

describe("PathFinder", () => {
  const map = parse([
    "......", //
    ".####.",
    ".#..#.",
    ".####.",
    "......",
  ]);

  it("agrees with the flow field's distances", () => {
    const paths = new PathFinder(map);
    const start = map.index(0, 0);
    paths.search(start);
    const flow = new FlowField(map);
    flow.setGoals([start]);
    for (let i = 0; i < map.width * map.height; i++) {
      if (map.isOpen(i % map.width, Math.floor(i / map.width))) {
        const inside = i === map.index(2, 2) || i === map.index(3, 2);
        expect(paths.reached(i)).toBe(!inside);
        if (!inside) expect(paths.costTo(i)).toBe(flow.distance[i]);
      }
    }
  });

  it("returns a connected path to the target", () => {
    const paths = new PathFinder(map);
    paths.search(map.index(0, 0));
    const out = new Int32Array(64);
    const n = paths.path(map.index(5, 4), out);
    expect(n).toBeGreaterThan(0);
    expect(out[n - 1]).toBe(map.index(5, 4));
    let prev = map.index(0, 0);
    for (let k = 0; k < n; k++) {
      const t = out[k] ?? 0;
      expect(Math.abs((t % 6) - (prev % 6))).toBeLessThanOrEqual(1);
      expect(Math.abs(Math.floor(t / 6) - Math.floor(prev / 6))).toBeLessThanOrEqual(1);
      prev = t;
    }
    expect(paths.path(map.index(2, 2), out)).toBe(-1);
    expect(paths.path(map.index(5, 4), new Int32Array(2))).toBe(-1);
  });

  it("stops at the maximum cost and lists tiles in order of cost", () => {
    const paths = new PathFinder(map);
    paths.search(map.index(0, 0), 20);
    expect(paths.reached(map.index(2, 0))).toBe(true);
    expect(paths.reached(map.index(3, 0))).toBe(false);
    let last = -1;
    for (let k = 0; k < paths.orderCount; k++) {
      const c = paths.costTo(paths.order[k] ?? 0);
      expect(c).toBeGreaterThanOrEqual(last);
      last = c;
    }
  });
});
