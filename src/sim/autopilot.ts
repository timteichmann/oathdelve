// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A simple player for tests and tools: it takes the first boon, Oath and
// card, steers the band the cheapest way to the Heartstone (digging
// straight through rock, the harder the rock the dearer), and brings it
// back up the shaft. It reads the world and answers with commands, like
// a player would, so its dives replay like any other.

import { canDecide } from "./incidents.ts";
import { Heap } from "./heap.ts";
import { Tile } from "./tilemap.ts";
import type { World } from "./world.ts";

/** Cost of a step onto open ground, and per hit point of rock in the way. */
const OPEN = 10;
const PER_HP = 0.15;
/** Steps between two plans (the map changes as the band digs). */
const REPLAN = 30;
/** Extra cost of tiles next to a lair, when told to steer clear of them. */
const LAIR_COST = 400;

export interface AutopilotOptions {
  /** Steer round lairs rather than through them (the Heartstone's own guard can't be helped). */
  readonly avoidLairs?: boolean;
  /** Seconds spent first on ore and lost dwarves near the band, before going for the Heartstone. */
  readonly warmup?: number;
  /** Index of the card to take at each level-up (default the first). */
  readonly card?: (world: World) => number;
}

export class Autopilot {
  private readonly world: World;
  private readonly options: AutopilotOptions;
  private readonly cost: Int32Array;
  private readonly heap = new Heap();
  private plannedAt = -REPLAN;
  private plannedFor = -1;

  constructor(world: World, options: AutopilotOptions = {}) {
    this.world = world;
    this.options = options;
    this.cost = new Int32Array(world.map.width * world.map.height);
  }

  /** Queues this step's commands on the world. */
  play(): void {
    const w = this.world;
    if (w.boonOffer.length > 0) w.enqueue({ kind: "muster", boon: 0, weapon: w.weapons[w.weapons.length - 1] ?? "axe" });
    if (w.oathOffer.length > 0) w.enqueue({ kind: "swear", option: 0 });
    if (w.offer.length > 0) w.enqueue({ kind: "choose", option: Math.min(w.offer.length - 1, this.options.card?.(w) ?? 0) });
    if (w.incident >= 0) w.enqueue({ kind: "decide", option: canDecide(w, 0) ? 0 : 1 });
    if (w.waiting || w.over || w.leader < 0) return;
    const goal = w.heartTaken || w.heart < 0 ? w.map.index(w.campX, w.campY) : w.step < (this.options.warmup ?? 0) * 60 ? this.nearestFind() : w.heart;
    const [x, y] = this.towards(goal);
    w.enqueue({ kind: "move", x, y });
  }

  /** The nearest ore or lost dwarf's hollow to the leader (straight line), else the Heartstone. */
  private nearestFind(): number {
    const w = this.world;
    const { map, band } = w;
    const lx = band.x[w.leader] ?? 0;
    const ly = band.y[w.leader] ?? 0;
    let best = w.heart;
    let bestD = Number.POSITIVE_INFINITY;
    const consider = (i: number): void => {
      const dx = (i % map.width) + 0.5 - lx;
      const dy = Math.floor(i / map.width) + 0.5 - ly;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    for (const t of w.lost) consider(t);
    for (let i = 0; i < map.kind.length; i++) {
      const k = map.kind[i];
      if (k === Tile.Iron || k === Tile.Gold || k === Tile.Gem) consider(i);
    }
    return best;
  }

  /** Where to point (-64..64 each way) to get to tile `goal` the cheapest way. */
  private towards(goal: number): [number, number] {
    const w = this.world;
    const { map, band } = w;
    if (goal !== this.plannedFor || w.step - this.plannedAt >= REPLAN) this.plan(goal);
    const lead = w.leader;
    const lx = band.x[lead] ?? 0;
    const ly = band.y[lead] ?? 0;
    const tx = Math.floor(lx);
    const ty = Math.floor(ly);
    let best = this.cost[map.index(tx, ty)] ?? 0;
    let bx = tx;
    let by = ty;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!map.inside(nx, ny)) continue;
      const c = this.cost[map.index(nx, ny)] ?? 0;
      if (c < best) {
        best = c;
        bx = nx;
        by = ny;
      }
    }
    // Aim at the middle of the next tile (or of this one, once there).
    const ax = bx + 0.5 - lx;
    const ay = by + 0.5 - ly;
    const len = Math.sqrt(ax * ax + ay * ay);
    if (len < 0.05) return [0, 0];
    return [Math.round((ax / len) * 64), Math.round((ay / len) * 64)];
  }

  /** Cheapest cost to `goal` from every tile, digging allowed. */
  private plan(goal: number): void {
    const w = this.world;
    const { map } = w;
    const { cost, heap } = this;
    this.plannedAt = w.step;
    this.plannedFor = goal;
    cost.fill(0x7fffffff);
    const near = new Uint8Array(cost.length);
    if (this.options.avoidLairs) {
      for (const lair of w.lairs) {
        if (lair.open) continue;
        for (const t of lair.tiles) {
          const x = t % map.width;
          const y = (t - x) / map.width;
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (map.inside(x + dx, y + dy)) near[map.index(x + dx, y + dy)] = 1;
        }
      }
    }
    cost[goal] = 0;
    heap.push(0, goal);
    while (heap.size > 0) {
      const i = heap.pop();
      const ci = heap.poppedKey;
      if (ci !== cost[i]) continue;
      const x = i % map.width;
      const y = (i - x) / map.width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!map.inside(nx, ny)) continue;
        const n = map.index(nx, ny);
        const kind = map.kind[n];
        if (kind === Tile.Bedrock) continue;
        const step = OPEN + (map.isOpen(nx, ny) ? 0 : Math.round((map.hp[n] ?? 0) * PER_HP)) + (near[n] === 1 && n !== goal ? LAIR_COST : 0);
        if (ci + step < (cost[n] ?? 0)) {
          cost[n] = ci + step;
          heap.push(ci + step, n);
        }
      }
    }
  }
}

/** Plays a whole dive with an autopilot, up to `seconds` of dive time; returns the world for checks. */
export function autoplay(world: World, seconds: number, options: AutopilotOptions = {}): World {
  const pilot = new Autopilot(world, options);
  for (let s = 0; s < seconds * 60 && !world.over; s++) {
    pilot.play();
    world.update();
  }
  return world;
}
