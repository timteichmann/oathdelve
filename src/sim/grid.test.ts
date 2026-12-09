// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Rng } from "../engine/rng.ts";
import { SpatialGrid } from "./grid.ts";

function bruteForce(xs: Float32Array, ys: Float32Array, n: number, x: number, y: number, r: number, except: number): number[] {
  const found: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i === except) continue;
    const dx = (xs[i] ?? 0) - x;
    const dy = (ys[i] ?? 0) - y;
    if (dx * dx + dy * dy <= r * r) found.push(i);
  }
  return found;
}

describe("SpatialGrid", () => {
  it("finds exactly the entities a brute-force search finds", () => {
    const rng = new Rng(5);
    const n = 2000;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = rng.range(-2, 66); // a few outside the map on purpose
      ys[i] = rng.range(-2, 130);
    }
    const grid = new SpatialGrid(64, 128, 2, n);
    grid.build(n, xs, ys);
    const out = new Int32Array(n);
    for (let q = 0; q < 200; q++) {
      const x = rng.range(0, 64);
      const y = rng.range(0, 128);
      const r = rng.range(0.1, 6);
      const except = rng.int(n);
      const count = grid.query(x, y, r, xs, ys, out, except);
      const got = Array.from(out.subarray(0, count)).sort((a, b) => a - b);
      expect(got).toEqual(bruteForce(xs, ys, n, x, y, r, except));
    }
  });

  it("stops at the size of the output buffer", () => {
    const xs = new Float32Array([1, 1, 1, 1]);
    const ys = new Float32Array([1, 1, 1, 1]);
    const grid = new SpatialGrid(4, 4, 1, 4);
    grid.build(4, xs, ys);
    const out = new Int32Array(2);
    expect(grid.query(1, 1, 1, xs, ys, out)).toBe(2);
    expect(Array.from(out)).toEqual([0, 1]);
  });

  it("handles rebuilding with fewer entities", () => {
    const xs = new Float32Array([1, 3, 5]);
    const ys = new Float32Array([1, 1, 1]);
    const grid = new SpatialGrid(8, 8, 2, 3);
    grid.build(3, xs, ys);
    grid.build(1, xs, ys);
    const out = new Int32Array(3);
    expect(grid.query(3, 1, 10, xs, ys, out)).toBe(1);
  });
});
