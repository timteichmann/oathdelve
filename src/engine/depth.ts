// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Back-to-front order for a few dozen things drawn each frame: add each
// with its foot line, a group and an index, sort, then walk the order.
// Reuses its arrays, so a frame allocates nothing once it has grown.

export class DepthOrder {
  private foot = new Float64Array(64);
  private tag = new Int32Array(64);
  /** Entries in order after sort(). */
  private order = new Int32Array(64);
  count = 0;

  clear(): void {
    this.count = 0;
  }

  /** Adds a thing standing at `foot` (larger is nearer), from `group`, number `index` there. */
  add(foot: number, group: number, index: number): void {
    if (this.count === this.foot.length) this.grow();
    const k = this.count++;
    this.foot[k] = foot;
    this.tag[k] = group * 65536 + index;
  }

  /** Sorts back to front; things on the same line keep the order they were added in. */
  sort(): void {
    const { order, foot } = this;
    for (let k = 0; k < this.count; k++) {
      const f = foot[k] ?? 0;
      let j = k;
      while (j > 0 && (foot[order[j - 1] ?? 0] ?? 0) > f) {
        order[j] = order[j - 1] ?? 0;
        j--;
      }
      order[j] = k;
    }
  }

  /** The foot line, group and index of the k-th thing back to front. */
  footAt(k: number): number {
    return this.foot[this.order[k] ?? 0] ?? 0;
  }
  groupAt(k: number): number {
    return Math.floor((this.tag[this.order[k] ?? 0] ?? 0) / 65536);
  }
  indexAt(k: number): number {
    return (this.tag[this.order[k] ?? 0] ?? 0) % 65536;
  }

  private grow(): void {
    const n = this.foot.length * 2;
    const foot = new Float64Array(n);
    const tag = new Int32Array(n);
    foot.set(this.foot);
    tag.set(this.tag);
    this.foot = foot;
    this.tag = tag;
    this.order = new Int32Array(n);
  }
}
