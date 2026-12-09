// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The deterministic simulation of a dig mission: no DOM, no Math.random,
// no rendering, and only operations that give identical results in every
// browser (basic arithmetic and Math.sqrt; no Math.sin/cos/hypot). The same
// seed and the same commands always produce the same mission.

import { Rng } from "../engine/rng.ts";
import type { Command, LoggedCommand } from "./commands.ts";
import { Dwarves, updateDwarves } from "./dwarves.ts";
import { Enemies } from "./enemies.ts";
import { FLOW_DX, FLOW_DY, FlowField } from "./flow.ts";
import { SpatialGrid } from "./grid.ts";
import { PathFinder } from "./paths.ts";
import { RESOURCE_COUNT } from "./resources.ts";
import { Tile, TileMap } from "./tilemap.ts";

export const STEPS_PER_SECOND = 60;
const DT = 1 / STEPS_PER_SECOND;

/** Walking speed in tiles per second. */
const ENEMY_SPEED = 1.5;
/** Enemies closer than this (tiles) push each other apart. */
const SEPARATION_RADIUS = 0.6;
const SEPARATION_STRENGTH = 2.5;
/** How quickly velocity follows the desired velocity (per second). */
const STEERING = 8;
const MAX_NEIGHBOURS = 16;

export interface WorldOptions {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxEnemies?: number;
}

/** Total experience needed to reach `level` (level 1 needs none). */
export function xpForLevel(level: number): number {
  return 10 * (level - 1) * level;
}

export class World {
  readonly map: TileMap;
  readonly flow: FlowField;
  readonly grid: SpatialGrid;
  readonly enemies: Enemies;
  readonly dwarves: Dwarves;
  readonly paths: PathFinder;
  /** Per tile: the dwarf that reserved it for mining, or -1. */
  readonly reserved: Int32Array;
  readonly rng: Rng;
  /** The camp's tile (the shaft). */
  campX = 0;
  campY = 0;
  /** Resources banked at the camp this mission. */
  readonly stock = new Int32Array(RESOURCE_COUNT);
  xp = 0;
  level = 1;
  /** Level-ups whose upgrade choice is still to be made. */
  pendingLevelUps = 0;
  /** Rises with mining noise; thresholds bring waves of enemies. */
  threat = 0;
  minedTiles = 0;
  /** All units ever put into a bag this mission (banked or still carried). */
  unitsMined = 0;
  step = 0;
  /** Enemies that reached the camp so far. */
  arrived = 0;
  /** Tiles enemies come from, and steps between two arrivals (0 = none). */
  spawnPoints: readonly number[] = [];
  spawnInterval = 0;
  /** Commands applied so far, with their steps: enough to replay the mission. */
  readonly log: LoggedCommand[] = [];
  private pending: LoggedCommand[] = [];
  private readonly nextVx: Float64Array;
  private readonly nextVy: Float64Array;
  private readonly neighbours = new Int32Array(MAX_NEIGHBOURS);

  constructor(options: WorldOptions) {
    const capacity = options.maxEnemies ?? 4096;
    this.map = new TileMap(options.width, options.height, Tile.Rock);
    this.flow = new FlowField(this.map);
    this.grid = new SpatialGrid(options.width, options.height, 1, capacity);
    this.enemies = new Enemies(capacity);
    this.dwarves = new Dwarves(32);
    this.paths = new PathFinder(this.map);
    this.reserved = new Int32Array(options.width * options.height).fill(-1);
    this.rng = new Rng(options.seed);
    this.nextVx = new Float64Array(capacity);
    this.nextVy = new Float64Array(capacity);
  }

  /** Straight-line distance of tile (x, y) from the camp, in tiles. */
  campDistance(x: number, y: number): number {
    const dx = x - this.campX;
    const dy = y - this.campY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  gainXp(amount: number): void {
    this.xp += amount;
    while (this.xp >= xpForLevel(this.level + 1)) {
      this.level++;
      this.pendingLevelUps++;
    }
  }

  /** Places n dwarves around the camp. */
  spawnDwarves(n: number): void {
    for (let k = 0; k < n; k++) {
      const ox = ((k % 3) - 1) * 0.3;
      const oy = (Math.floor(k / 3) % 3 - 1) * 0.3;
      this.dwarves.spawn(this.campX + 0.5 + ox, this.campY + 0.5 + oy);
    }
  }

  /** Queues a command for the next step. */
  enqueue(command: Command): void {
    this.schedule(this.step, command);
  }

  /** Queues a command for a given step (from now on), e.g. from a replay log. */
  schedule(step: number, command: Command): void {
    this.pending.push({ step: Math.max(step, this.step), command });
  }

  /** Advances the simulation by one fixed step. */
  update(): void {
    const { enemies, flow, grid, map } = this;
    this.applyCommands();
    this.spawn();
    flow.update();
    updateDwarves(this);
    const n = enemies.count;
    enemies.prevX.set(enemies.x.subarray(0, n));
    enemies.prevY.set(enemies.y.subarray(0, n));
    grid.build(n, enemies.x, enemies.y);

    // Pass 1: every velocity from the positions of the previous step, so the
    // order of enemies does not matter.
    for (let i = 0; i < n; i++) {
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      let dvx = 0;
      let dvy = 0;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      const dir = flow.direction(tx, ty);
      if (dir >= 0) {
        // Head for the centre of the next tile downhill.
        const gx = tx + (FLOW_DX[dir] ?? 0) + 0.5 - x;
        const gy = ty + (FLOW_DY[dir] ?? 0) + 0.5 - y;
        const len = Math.sqrt(gx * gx + gy * gy);
        if (len > 1e-9) {
          dvx = (gx / len) * ENEMY_SPEED;
          dvy = (gy / len) * ENEMY_SPEED;
        }
      }
      const found = grid.query(x, y, SEPARATION_RADIUS, enemies.x, enemies.y, this.neighbours, i);
      for (let k = 0; k < found; k++) {
        const j = this.neighbours[k] ?? 0;
        let ox = x - (enemies.x[j] ?? 0);
        let oy = y - (enemies.y[j] ?? 0);
        let dist = Math.sqrt(ox * ox + oy * oy);
        if (dist < 1e-6) {
          // Exactly on top of each other: split by index, deterministically.
          ox = i < j ? 1 : -1;
          oy = 0;
          dist = 1;
        }
        const push = ((SEPARATION_RADIUS - Math.min(dist, SEPARATION_RADIUS)) / SEPARATION_RADIUS) * SEPARATION_STRENGTH;
        dvx += (ox / dist) * push;
        dvy += (oy / dist) * push;
      }
      const vx = enemies.vx[i] ?? 0;
      const vy = enemies.vy[i] ?? 0;
      const blend = Math.min(1, STEERING * DT);
      this.nextVx[i] = vx + (dvx - vx) * blend;
      this.nextVy[i] = vy + (dvy - vy) * blend;
    }

    // Pass 2: move, sliding along rock instead of entering it.
    for (let i = 0; i < n; i++) {
      const vx = this.nextVx[i] ?? 0;
      const vy = this.nextVy[i] ?? 0;
      enemies.vx[i] = vx;
      enemies.vy[i] = vy;
      const x = enemies.x[i] ?? 0;
      const y = enemies.y[i] ?? 0;
      const nx = x + vx * DT;
      const ny = y + vy * DT;
      if (map.isOpen(Math.floor(nx), Math.floor(ny))) {
        enemies.x[i] = nx;
        enemies.y[i] = ny;
      } else if (map.isOpen(Math.floor(nx), Math.floor(y))) {
        enemies.x[i] = nx;
        enemies.vy[i] = 0;
      } else if (map.isOpen(Math.floor(x), Math.floor(ny))) {
        enemies.y[i] = ny;
        enemies.vx[i] = 0;
      } else {
        enemies.vx[i] = 0;
        enemies.vy[i] = 0;
      }
    }

    // Enemies on a goal tile have reached the camp (backwards: swap-remove).
    for (let i = enemies.count - 1; i >= 0; i--) {
      if (flow.at(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0)) === 0) {
        enemies.remove(i);
        this.arrived++;
      }
    }
    this.step++;
  }

  private applyCommands(): void {
    if (this.pending.length === 0) return;
    const later: LoggedCommand[] = [];
    for (const entry of this.pending) {
      if (entry.step > this.step) {
        later.push(entry);
        continue;
      }
      const { command } = entry;
      if (command.kind === "dig") this.map.mine(command.x, command.y, 0xffff);
      this.log.push({ step: this.step, command });
    }
    this.pending = later;
  }

  /** Debug trickle: one enemy every spawnInterval steps at a random spawn point. */
  private spawn(): void {
    if (this.spawnInterval <= 0 || this.spawnPoints.length === 0 || this.step % this.spawnInterval !== 0) return;
    const point = this.spawnPoints[this.rng.int(this.spawnPoints.length)] ?? 0;
    const tx = point % this.map.width;
    const ty = (point - tx) / this.map.width;
    this.enemies.spawn(tx + this.rng.range(0.2, 0.8), ty + this.rng.range(0.2, 0.8), this.rng.int(2), 10);
  }

  /** A hash of the whole simulation state, to compare runs. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (bytes: Uint8Array): void => {
      for (let k = 0; k < bytes.length; k++) h = Math.imul(h ^ (bytes[k] ?? 0), 0x01000193);
    };
    const n = this.enemies.count;
    mix(new Uint8Array(this.enemies.x.buffer, 0, n * 8));
    mix(new Uint8Array(this.enemies.y.buffer, 0, n * 8));
    mix(new Uint8Array(this.enemies.vx.buffer, 0, n * 8));
    mix(new Uint8Array(this.enemies.vy.buffer, 0, n * 8));
    const d = this.dwarves.count;
    mix(new Uint8Array(this.dwarves.x.buffer, 0, d * 8));
    mix(new Uint8Array(this.dwarves.y.buffer, 0, d * 8));
    mix(this.dwarves.state.subarray(0, d));
    mix(new Uint8Array(this.stock.buffer));
    mix(this.map.kind);
    mix(new Uint8Array(new Float64Array([this.xp, this.threat]).buffer));
    mix(new Uint8Array(new Uint32Array([this.step, this.arrived, this.rng.state, this.minedTiles]).buffer));
    return h >>> 0;
  }
}
