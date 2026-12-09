// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A binary min-heap of (cost, tile) pairs in growable typed arrays, for
// path searches. Ties break by tile index, so results are deterministic.

/** (ka, va) before (kb, vb): by distance, then by tile index (deterministic). */
function before(ka: number, va: number, kb: number, vb: number): boolean {
  return ka < kb || (ka === kb && va < vb);
}

/** A binary min-heap of (distance, tile) in growable typed arrays. */
export class Heap {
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
