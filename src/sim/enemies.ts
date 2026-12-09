// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Enemies as a pool of parallel typed arrays (positions in tile units).
// Removal swaps the last enemy into the gap, so nothing is allocated or
// shifted while a wave runs.

export class Enemies {
  readonly capacity: number;
  count = 0;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Position at the start of the step, for interpolated rendering. */
  readonly prevX: Float64Array;
  readonly prevY: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly kind: Uint8Array;
  readonly hp: Int32Array;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
    this.prevX = new Float64Array(capacity);
    this.prevY = new Float64Array(capacity);
    this.vx = new Float64Array(capacity);
    this.vy = new Float64Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.hp = new Int32Array(capacity);
  }

  /** Adds an enemy and returns its index, or -1 when the pool is full. */
  spawn(x: number, y: number, kind: number, hp: number): number {
    if (this.count === this.capacity) return -1;
    const i = this.count++;
    this.x[i] = this.prevX[i] = x;
    this.y[i] = this.prevY[i] = y;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.kind[i] = kind;
    this.hp[i] = hp;
    return i;
  }

  /** Removes enemy i by moving the last one into its slot. */
  remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.x[i] = this.x[last] ?? 0;
    this.y[i] = this.y[last] ?? 0;
    this.prevX[i] = this.prevX[last] ?? 0;
    this.prevY[i] = this.prevY[last] ?? 0;
    this.vx[i] = this.vx[last] ?? 0;
    this.vy[i] = this.vy[last] ?? 0;
    this.kind[i] = this.kind[last] ?? 0;
    this.hp[i] = this.hp[last] ?? 0;
  }
}
