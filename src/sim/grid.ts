// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A uniform grid over the map for neighbour queries (targeting, collisions,
// splash damage) without comparing every pair. Rebuilt each step with a
// counting sort: no allocation, and entities stay in index order within a
// cell, so queries are deterministic.

export class SpatialGrid {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  /** First slot in `items` of each cell (length cells + 1). */
  private readonly start: Int32Array;
  private readonly cellOf: Int32Array;
  /** Entity indices sorted by cell. */
  private readonly items: Int32Array;
  private count = 0;
  /** The span of cells sorted in the last build (empty when hi < lo). */
  private lo = 0;
  private hi = -1;

  /** worldWidth/Height and cellSize in the same unit (tiles). */
  constructor(worldWidth: number, worldHeight: number, cellSize: number, capacity: number) {
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.ceil(worldWidth / cellSize));
    this.rows = Math.max(1, Math.ceil(worldHeight / cellSize));
    this.start = new Int32Array(this.cols * this.rows + 1);
    this.cellOf = new Int32Array(capacity);
    this.items = new Int32Array(capacity);
  }

  private cellX(x: number): number {
    const c = Math.floor(x / this.cellSize);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  private cellY(y: number): number {
    const c = Math.floor(y / this.cellSize);
    return c < 0 ? 0 : c >= this.rows ? this.rows - 1 : c;
  }

  /**
   * Sorts entities 0..count-1 at (xs[i], ys[i]) into cells. Outside
   * positions clamp to the edge. Only the span of cells from the first to
   * the last one used is sorted; queries treat cells outside it as empty,
   * so a few enemies on a big map cost little.
   */
  build(count: number, xs: Float32Array | Float64Array, ys: Float32Array | Float64Array): void {
    const { start, cellOf, items } = this;
    this.count = count;
    let lo = Number.POSITIVE_INFINITY;
    let hi = -1;
    for (let i = 0; i < count; i++) {
      const cell = this.cellY(ys[i] ?? 0) * this.cols + this.cellX(xs[i] ?? 0);
      cellOf[i] = cell;
      if (cell < lo) lo = cell;
      if (cell > hi) hi = cell;
    }
    this.lo = count > 0 ? lo : 0;
    this.hi = hi;
    if (count === 0) return;
    // Counting sort over the used span: start[c + 1] counts cell c, then
    // prefix sums give each cell's first slot.
    start.fill(0, lo, hi + 2);
    for (let i = 0; i < count; i++) {
      const c = (cellOf[i] ?? 0) + 1;
      start[c] = (start[c] ?? 0) + 1;
    }
    for (let c = lo + 1; c <= hi + 1; c++) start[c] = (start[c] ?? 0) + (start[c - 1] ?? 0);
    // Fill each cell from its start; `start` is shifted by one cell meanwhile
    // and restored afterwards.
    for (let i = 0; i < count; i++) {
      const cell = cellOf[i] ?? 0;
      const slot = start[cell] ?? 0;
      items[slot] = i;
      start[cell] = slot + 1;
    }
    for (let c = hi + 1; c > lo; c--) start[c] = start[c - 1] ?? 0;
    start[lo] = 0;
  }

  /**
   * Writes the indices of entities within `radius` of (x, y) into `out`
   * (up to its length) and returns how many were found. `except` is skipped.
   */
  query(
    x: number,
    y: number,
    radius: number,
    xs: Float32Array | Float64Array,
    ys: Float32Array | Float64Array,
    out: Int32Array,
    except = -1,
  ): number {
    const r2 = radius * radius;
    const x0 = this.cellX(x - radius);
    const x1 = this.cellX(x + radius);
    const y0 = this.cellY(y - radius);
    const y1 = this.cellY(y + radius);
    let found = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const cell = cy * this.cols + cx;
        if (cell < this.lo || cell > this.hi) continue;
        const end = this.start[cell + 1] ?? 0;
        for (let s = this.start[cell] ?? 0; s < end; s++) {
          const i = this.items[s] ?? 0;
          if (i === except) continue;
          const dx = (xs[i] ?? 0) - x;
          const dy = (ys[i] ?? 0) - y;
          if (dx * dx + dy * dy <= r2) {
            if (found === out.length) return found;
            out[found++] = i;
          }
        }
      }
    }
    return found;
  }

  /** Entities sorted in the last build. */
  get size(): number {
    return this.count;
  }
}
