// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What happened during the last step, for sounds and effects: a small pool
// of parallel arrays, emptied at the start of every step. Events only
// report; nothing in the simulation reads them, so they never change it.
// When more happen in one step than fit, the rest are dropped.

export const SimEvent = {
  /** A ballista shot; (x, y) is the ballista, arg its index. */
  Shot: 0,
  /** An enemy was hit and lived; arg is its kind. */
  Hit: 1,
  /** An enemy was killed; arg is its kind. */
  Kill: 2,
  /** A tile was mined out; arg is the tile kind it was. */
  Break: 3,
  /** A dwarf banked its bag at the camp; arg is the units banked. */
  Deposit: 4,
  /** An enemy struck the camp; arg is the damage. */
  CampHit: 5,
  /** An enemy burrowed out of a stone face; arg is its kind. */
  Emerge: 6,
  /** The camp would have fallen, but rose again. */
  SecondWind: 7,
  /** The Heartstone was broken free and the deep woke; (x, y) is where it lay. */
  DeepWakes: 8,
  /** A guard struck at an enemy; (x, y) is the guard, arg its index. */
  Strike: 9,
  /** A blasting charge went off; (x, y) is the centre of the patch. */
  Blast: 10,
  /** The rally horn sounded; (x, y) is the camp. */
  Rally: 11,
  /** Something was bought for the camp; arg is its index in SHOP_ITEMS. */
  Bought: 12,
  /** A dwarf was hurt; arg is its index. */
  DwarfHurt: 13,
  /** A dwarf fell for good; arg is its index. */
  DwarfFell: 14,
  /** A spore pocket burst; (x, y) is its centre. */
  SporeBurst: 15,
  /** A spring broke and flooded the tunnels; (x, y) is the spring. */
  Flood: 16,
  /** A tunnel caved in; (x, y) is the centre. */
  CaveIn: 17,
  /** A cutpurse took a dwarf's bag; (x, y) is the dwarf, arg the units. */
  Stolen: 18,
  /** A cutpurse got away into the rock with its loot; arg is its kind. */
  Escaped: 19,
  /** A sapper's keg burst against the camp; arg is the damage. */
  SapperBurst: 20,
  /** A tunnel broke into a lair: its sleepers wake. */
  LairBreached: 21,
  /** A lair's nest was dug out: it breeds no more. */
  LairCleared: 22,
  /** The dwarves finished a stone wall. */
  WallBuilt: 23,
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
