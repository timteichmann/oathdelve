// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Path search from one tile to everywhere reachable (Dijkstra with the
// shared step rules). One search tells a dwarf the walking cost to every
// candidate work spot at once, and the path to the one it picks.

import { Heap } from "./heap.ts";
import { canStep, DX, DY, stepCost } from "./steps.ts";
import type { TileMap } from "./tilemap.ts";

export class PathFinder {
  readonly map: TileMap;
  private readonly cost: Int32Array;
  private readonly parent: Int32Array;
  /** Which search last reached a tile (avoids clearing arrays). */
  private readonly seen: Int32Array;
  private search_ = 0;
  private readonly heap = new Heap();
  /** Tiles reached by the last search, in order of cost. */
  readonly order: Int32Array;
  orderCount = 0;

  constructor(map: TileMap) {
    this.map = map;
    const n = map.width * map.height;
    this.cost = new Int32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Int32Array(n);
    this.order = new Int32Array(n);
  }

  /** Finds the cheapest costs from `start` to every open tile within maxCost. */
  search(start: number, maxCost = 0x7fffffff): void {
    const { map, cost, parent, seen, heap } = this;
    const id = ++this.search_;
    const w = map.width;
    this.orderCount = 0;
    heap.size = 0;
    seen[start] = id;
    cost[start] = 0;
    parent[start] = -1;
    heap.push(0, start);
    while (heap.size > 0) {
      const t = heap.pop();
      const c = heap.poppedKey;
      if (c !== cost[t]) continue;
      this.order[this.orderCount++] = t;
      const x = t % w;
      const y = (t - x) / w;
      for (let d = 0; d < 8; d++) {
        if (!canStep(map, x, y, d)) continue;
        const n = (y + (DY[d] ?? 0)) * w + x + (DX[d] ?? 0);
        const nc = c + stepCost(d);
        if (nc > maxCost) continue;
        if (seen[n] !== id || nc < (cost[n] ?? 0)) {
          seen[n] = id;
          cost[n] = nc;
          parent[n] = t;
          heap.push(nc, n);
        }
      }
    }
  }

  reached(tile: number): boolean {
    return this.seen[tile] === this.search_;
  }

  /** Cost of the last search to `tile` (only valid if reached). */
  costTo(tile: number): number {
    return this.cost[tile] ?? 0;
  }

  /**
   * Writes the path from the last search's start (excluded) to `target`
   * (included) into `out` and returns its length, or -1 if `target` was not
   * reached or the path does not fit.
   */
  path(target: number, out: Int32Array): number {
    if (!this.reached(target)) return -1;
    let length = 0;
    for (let t = target; this.parent[t] !== -1; t = this.parent[t] ?? -1) length++;
    if (length > out.length) return -1;
    let k = length;
    for (let t = target; this.parent[t] !== -1; t = this.parent[t] ?? -1) out[--k] = t;
    return length;
  }
}
