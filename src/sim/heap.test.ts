// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Rng } from "../engine/rng.ts";
import { Heap } from "./heap.ts";

describe("Heap", () => {
  it("pops by cost, then by tile, and grows as needed", () => {
    const rng = new Rng(9);
    const heap = new Heap();
    const entries: [number, number][] = [];
    for (let i = 0; i < 1000; i++) {
      const entry: [number, number] = [rng.int(50), rng.int(10000)];
      entries.push(entry);
      heap.push(entry[0], entry[1]);
    }
    entries.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const popped: [number, number][] = [];
    while (heap.size > 0) {
      const tile = heap.pop();
      popped.push([heap.poppedKey, tile]);
    }
    expect(popped).toEqual(entries);
  });
});
