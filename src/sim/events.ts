// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What happened during the last step, for sounds and effects: a small pool
// of parallel arrays, emptied at the start of every step. Events only
// report; nothing in the simulation reads them, so they never change it.
// When more happen in one step than fit, the rest are dropped.

export const SimEvent = {
  /** A crossbow (or other ranged weapon) loosed a bolt; (x, y) is the dwarf, arg its index. */
  Shot: 0,
  /** An enemy was hit and lived; arg is its kind. */
  Hit: 1,
  /** An enemy was killed; arg is its kind. */
  Kill: 2,
  /** A tile was mined out; arg is the tile kind it was. */
  Break: 3,
  /** A dwarf swung a melee weapon; (x, y) is the dwarf, arg its index. */
  Swing: 4,
  /** A dwarf was hurt; arg is its index. */
  DwarfHurt: 5,
  /** A dwarf fell for good; arg is its index. */
  DwarfFell: 6,
  /** An enemy burrowed out of the rock or hatched; arg is its kind. */
  Emerge: 7,
  /** The Heartstone was broken free and the deep woke; (x, y) is where it lay. */
  DeepWakes: 8,
  /** A tunnel broke into a lair: its sleepers wake. */
  LairBreached: 9,
  /** A lair's nest was dug out: it breeds no more. */
  LairCleared: 10,
  /** A spore pocket burst; (x, y) is its centre. */
  SporeBurst: 11,
  /** A spring broke and flooded the tunnels; (x, y) is the spring. */
  Flood: 12,
  /** A tunnel caved in; (x, y) is the centre. */
  CaveIn: 13,
  /** A cutpurse snatched loot; (x, y) is the dwarf it robbed, arg the units. */
  Stolen: 14,
  /** A cutpurse got away into the rock with its loot; arg is its kind. */
  Escaped: 15,
  /** A sapper's keg burst among the band; arg is the damage. */
  SapperBurst: 16,
  /** A lost dwarf was dug free and joined the band; arg is its index. */
  Joined: 17,
  /** A bomb burst; (x, y) is where, arg the dwarf who threw it. */
  Burst: 18,
} as const;
export type SimEvent = (typeof SimEvent)[keyof typeof SimEvent];

export class Events {
  readonly capacity: number;
  count = 0;
  readonly kind: Uint8Array;
  readonly arg: Int32Array;
  readonly x: Float64Array;
  readonly y: Float64Array;

  constructor(capacity = 256) {
    this.capacity = capacity;
    this.kind = new Uint8Array(capacity);
    this.arg = new Int32Array(capacity);
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
  }

  push(kind: SimEvent, x: number, y: number, arg = 0): void {
    const i = this.count;
    if (i >= this.capacity) return;
    this.kind[i] = kind;
    this.arg[i] = arg;
    this.x[i] = x;
    this.y[i] = y;
    this.count = i + 1;
  }

  clear(): void {
    this.count = 0;
  }
}
