// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A flow field: the walking distance from every open tile to the nearest
// goal tile (the camp), shared by every enemy. Costs are whole numbers (10
// straight, 14 diagonal, no cutting corners past rock), so results are
// exact and deterministic. When mining opens a tile, only the distances it
// improves are recomputed; a tile that closes triggers a full rebuild.

import type { TileMap } from "./tilemap.ts";

export const UNREACHABLE = 0x7fffffff;
const STRAIGHT = 10;
const DIAGONAL = 14;

/** Neighbour offsets, straight ones first (fixed order: deterministic ties). */
const DX = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const DY = [0, 0, 1, -1, 1, 1, -1, -1] as const;

/** (ka, va) before (kb, vb): by distance, then by tile index (deterministic). */
function before(ka: number, va: number, kb: number, vb: number): boolean {
  return ka < kb || (ka === kb && va < vb);
}

/** A binary min-heap of (distance, tile) in growable typed arrays. */
class Heap {
  private keys = new Int32Array(256);
  private values = new Int32Array(256);
  size = 0;
  /** Distance of the entry returned by the last pop(). */
  poppedKey = 0;

  push(key: number, value: number): void {
    if (this.size === this.keys.length) {
      const keys = new Int32Array(this.size * 2);
      const values = new Int32Array(this.size * 2);
      keys.set(this.keys);
      values.set(this.values);
      this.keys = keys;
      this.values = values;
    }
    const { keys, values } = this;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const pk = keys[parent] ?? 0;
      const pv = values[parent] ?? 0;
      if (!before(key, value, pk, pv)) break;
      keys[i] = pk;
      values[i] = pv;
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }

  /** Removes the smallest entry and returns its tile. */
  pop(): number {
    const { keys, values } = this;
    const value = values[0] ?? 0;
    this.poppedKey = keys[0] ?? 0;
    const size = --this.size;
    const lastKey = keys[size] ?? 0;
    const lastValue = values[size] ?? 0;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= size) break;
      if (child + 1 < size && before(keys[child + 1] ?? 0, values[child + 1] ?? 0, keys[child] ?? 0, values[child] ?? 0)) {
        child++;
      }
      const ck = keys[child] ?? 0;
      const cv = values[child] ?? 0;
      if (!before(ck, cv, lastKey, lastValue)) break;
      keys[i] = ck;
      values[i] = cv;
      i = child;
    }
    keys[i] = lastKey;
    values[i] = lastValue;
    return value;
  }
}

export class FlowField {
  readonly map: TileMap;
  /** Distance to the nearest goal per tile, UNREACHABLE where none. */
  readonly distance: Int32Array;
  private goals: number[] = [];
  private cursor = 0;
  private readonly heap = new Heap();

  constructor(map: TileMap) {
    this.map = map;
    this.distance = new Int32Array(map.width * map.height).fill(UNREACHABLE);
  }

  /** Sets the goal tiles (indices) and rebuilds the whole field. */
  setGoals(goals: readonly number[]): void {
    this.goals = goals.slice();
    this.rebuild();
  }

  /** Recomputes everything from the goals. */
  rebuild(): void {
    this.distance.fill(UNREACHABLE);
    this.cursor = this.map.changeCount;
    for (const g of this.goals) {
      this.distance[g] = 0;
      this.heap.push(0, g);
    }
    this.propagate();
  }

  /** Catches up with the map's changes since the last call. */
  update(): void {
    const map = this.map;
    let closed = false;
    this.cursor = map.changesSince(this.cursor, (i) => {
      const x = i % map.width;
      const y = (i - x) / map.width;
      if (!map.isOpen(x, y)) {
        if ((this.distance[i] ?? UNREACHABLE) !== UNREACHABLE) closed = true;
        return;
      }
      // A newly opened tile: reach it from its best neighbour, then spread.
      let best = this.distance[i] ?? UNREACHABLE;
      for (let d = 0; d < 8; d++) {
        const nx = x + (DX[d] ?? 0);
        const ny = y + (DY[d] ?? 0);
        if (!this.canStep(x, y, d)) continue;
        const nd = this.distance[ny * map.width + nx] ?? UNREACHABLE;
        if (nd === UNREACHABLE) continue;
        const cost = nd + (d < 4 ? STRAIGHT : DIAGONAL);
        if (cost < best) best = cost;
      }
      if (best < (this.distance[i] ?? UNREACHABLE)) {
        this.distance[i] = best;
        this.heap.push(best, i);
      }
      // Opening a tile can also open diagonal steps between its neighbours.
      for (let d = 0; d < 8; d++) {
        const nx = x + (DX[d] ?? 0);
        const ny = y + (DY[d] ?? 0);
        if (!map.isOpen(nx, ny)) continue;
        const nd = this.distance[ny * map.width + nx] ?? UNREACHABLE;
        if (nd !== UNREACHABLE) this.heap.push(nd, ny * map.width + nx);
      }
    });
    if (closed) this.rebuild();
    else this.propagate();
  }

  /** Distance of tile (x, y), UNREACHABLE outside or where no path exists. */
  at(x: number, y: number): number {
    return this.map.inside(x, y) ? (this.distance[y * this.map.width + x] ?? UNREACHABLE) : UNREACHABLE;
  }

  /**
   * The neighbour direction (0..7, see DX/DY) that leads closest to a goal
   * from tile (x, y), or -1 at a goal or where no path exists.
   */
  direction(x: number, y: number): number {
    let best = this.at(x, y);
    let dir = -1;
    for (let d = 0; d < 8; d++) {
      if (!this.canStep(x, y, d)) continue;
      const nd = this.at(x + (DX[d] ?? 0), y + (DY[d] ?? 0));
      if (nd < best) {
        best = nd;
        dir = d;
      }
    }
    return dir;
  }

  /** Whether one step from (x, y) in direction d stays on open ground. */
  private canStep(x: number, y: number, d: number): boolean {
    const dx = DX[d] ?? 0;
    const dy = DY[d] ?? 0;
    const map = this.map;
    if (!map.isOpen(x + dx, y + dy)) return false;
    // Diagonals need both side tiles open, so nobody cuts a rock corner.
    return d < 4 || (map.isOpen(x + dx, y) && map.isOpen(x, y + dy));
  }

  private propagate(): void {
    const { heap, distance, map } = this;
    const w = map.width;
    while (heap.size > 0) {
      const i = heap.pop();
      const di = heap.poppedKey;
      if (di !== distance[i]) continue; // stale entry
      const x = i % w;
      const y = (i - x) / w;
      for (let d = 0; d < 8; d++) {
        if (!this.canStep(x, y, d)) continue;
        const n = (y + (DY[d] ?? 0)) * w + x + (DX[d] ?? 0);
        const nd = di + (d < 4 ? STRAIGHT : DIAGONAL);
        if (nd < (distance[n] ?? UNREACHABLE)) {
          distance[n] = nd;
          heap.push(nd, n);
        }
      }
    }
  }
}

export const FLOW_DX = DX;
export const FLOW_DY = DY;
