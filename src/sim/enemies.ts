// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Enemies as a pool of parallel typed arrays (positions in tile units).
// Removal swaps the last enemy into the gap, so nothing is allocated or
// shifted while a wave runs.

import { RESOURCE_COUNT } from "./resources.ts";

export interface EnemyKind {
  readonly name: string;
  readonly hp: number;
  /** Tiles per second. */
  readonly speed: number;
  /** Damage to the camp per attack (one per second). */
  readonly damage: number;
  /** Trophies dropped when killed. */
  readonly trophies: number;
  /** Damage every hit loses to its shell (at least 1 gets through). */
  readonly armor?: number;
  /** Damage of a bite to the dwarf it hunts (lurkers), once a second. */
  readonly bite?: number;
  /** Damage it bursts on the camp with, dying (sappers); no blows then. */
  readonly burst?: number;
  /** It hunts dwarves carrying loot and steals their bags (cutpurses). */
  readonly thief?: boolean;
}

/** Enemy kinds by index (the order matters to replays). */
export const Enemy = { Goblin: 0, Beetle: 1, Lurker: 2, Shellback: 3, Sapper: 4, Cutpurse: 5 } as const;

export const ENEMY_KINDS: readonly EnemyKind[] = [
  { name: "goblin", hp: 10, speed: 1.5, damage: 3, trophies: 1 },
  { name: "beetle", hp: 24, speed: 1.0, damage: 5, trophies: 2 },
  { name: "lurker", hp: 12, speed: 1.8, damage: 2, trophies: 2, bite: 3 },
  { name: "shellback", hp: 30, speed: 0.8, damage: 6, trophies: 3, armor: 3 },
  { name: "sapper", hp: 8, speed: 2.2, damage: 0, trophies: 2, burst: 12 },
  { name: "cutpurse", hp: 12, speed: 2.0, damage: 2, trophies: 2, thief: true },
];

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
  /** Steps spent attacking the camp since the last blow. */
  readonly attack: Int32Array;
  /** Step of the last hit taken (for the hit flash), or -1. */
  readonly hitStep: Int32Array;
  /** A running number per spawn: a stable identity across swap-removal (e.g. for looks). */
  readonly serial: Int32Array;
  /** The dwarf a hunter is after, or -1 (then it goes for the camp). */
  readonly target: Int32Array;
  /** Steps a cutpurse has been fleeing with its loot (0 = not fleeing). */
  readonly flee: Int32Array;
  /** Loot a cutpurse carries off, per resource (capacity × RESOURCE_COUNT). */
  readonly loot: Int32Array;
  /** Enemies spawned so far. */
  spawned = 0;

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
    this.attack = new Int32Array(capacity);
    this.hitStep = new Int32Array(capacity);
    this.serial = new Int32Array(capacity);
    this.target = new Int32Array(capacity).fill(-1);
    this.flee = new Int32Array(capacity);
    this.loot = new Int32Array(capacity * RESOURCE_COUNT);
  }

  /** Adds an enemy and returns its index, or -1 when the pool is full. */
  spawn(x: number, y: number, kind: number, hp = ENEMY_KINDS[kind]?.hp ?? 1): number {
    if (this.count === this.capacity) return -1;
    const i = this.count++;
    this.x[i] = this.prevX[i] = x;
    this.y[i] = this.prevY[i] = y;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.kind[i] = kind;
    this.hp[i] = hp;
    this.attack[i] = 0;
    this.hitStep[i] = -1;
    this.serial[i] = this.spawned++;
    this.target[i] = -1;
    this.flee[i] = 0;
    this.loot.fill(0, i * RESOURCE_COUNT, (i + 1) * RESOURCE_COUNT);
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
    this.attack[i] = this.attack[last] ?? 0;
    this.hitStep[i] = this.hitStep[last] ?? -1;
    this.serial[i] = this.serial[last] ?? 0;
    this.target[i] = this.target[last] ?? -1;
    this.flee[i] = this.flee[last] ?? 0;
    this.loot.copyWithin(i * RESOURCE_COUNT, last * RESOURCE_COUNT, (last + 1) * RESOURCE_COUNT);
  }
}
