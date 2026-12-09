// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Small visual effects: chips, sparks, dust and glints, as a pool of
// parallel typed arrays (swap-removal, nothing allocated while running).
// Positions are in art pixels on the ground plane plus a height above it,
// so chips fly up, fall back and bounce, the 3/4 view's way of depth.
//
// Effects only: they may use Math.random and never touch the simulation.

import type { Camera } from "../engine/camera.ts";

export const Mode = {
  /** Falls under gravity, bounces once or twice, then lies still and fades. */
  Chip: 0,
  /** Grows and fades in place, slowly rising: dust and smoke. */
  Puff: 1,
  /** Bright, drawn additively after the darkness: sparks, embers, glints. */
  Glow: 2,
} as const;
export type Mode = (typeof Mode)[keyof typeof Mode];

const GRAVITY = 0.12;

export class Particles {
  readonly capacity: number;
  count = 0;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly age: Uint16Array;
  private readonly life: Uint16Array;
  private readonly size: Uint8Array;
  private readonly mode: Uint8Array;
  private readonly colour: Uint8Array;
  /** Colours by index; particles refer to them by number. */
  private readonly colours: string[] = [];
  private readonly colourIndex = new Map<string, number>();

  constructor(capacity = 1024) {
    this.capacity = capacity;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.z = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.age = new Uint16Array(capacity);
    this.life = new Uint16Array(capacity);
    this.size = new Uint8Array(capacity);
    this.mode = new Uint8Array(capacity);
    this.colour = new Uint8Array(capacity);
  }

  /** Adds a particle; the oldest one makes room when the pool is full. */
  add(mode: Mode, colour: string, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size = 1): void {
    let i = this.count;
    if (i >= this.capacity) {
      // Replace the one closest to its end.
      let best = 0;
      let left = Infinity;
      for (let k = 0; k < this.count; k++) {
        const l = (this.life[k] ?? 0) - (this.age[k] ?? 0);
        if (l < left) {
          left = l;
          best = k;
        }
      }
      i = best;
    } else {
      this.count++;
    }
    let c = this.colourIndex.get(colour);
    if (c === undefined) {
      c = this.colours.length;
      this.colours.push(colour);
      this.colourIndex.set(colour, c);
    }
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = Math.max(1, Math.min(65535, Math.round(life)));
    this.size[i] = size;
    this.mode[i] = mode;
    this.colour[i] = c;
  }

  /** A burst of `n` particles flung outward and up from (x, y). */
  burst(n: number, mode: Mode, colours: readonly string[], x: number, y: number, z: number, speed: number, up: number, life: number, size = 1): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      const colour = colours[Math.floor(Math.random() * colours.length)] ?? "#ffffff";
      this.add(mode, colour, x, y, z, Math.cos(a) * s, Math.sin(a) * s * 0.6, up * (0.5 + Math.random() * 0.5), life * (0.7 + Math.random() * 0.6), size);
    }
  }

  /** Advances every particle by one simulation step. */
  update(): void {
    for (let i = this.count - 1; i >= 0; i--) {
      const age = (this.age[i] ?? 0) + 1;
      if (age >= (this.life[i] ?? 0)) {
        this.remove(i);
        continue;
      }
      this.age[i] = age;
      const mode = this.mode[i];
      if (mode === Mode.Chip) {
        let z = (this.z[i] ?? 0) + (this.vz[i] ?? 0);
        let vz = (this.vz[i] ?? 0) - GRAVITY;
        if (z <= 0) {
          // Bounce, losing most of the speed, then lie still.
          z = 0;
          vz = Math.abs(vz) > 0.4 ? -vz * 0.35 : 0;
          this.vx[i] = (this.vx[i] ?? 0) * 0.5;
          this.vy[i] = (this.vy[i] ?? 0) * 0.5;
        }
        this.z[i] = z;
        this.vz[i] = vz;
      } else {
        this.z[i] = (this.z[i] ?? 0) + (this.vz[i] ?? 0);
        this.vx[i] = (this.vx[i] ?? 0) * 0.96;
        this.vy[i] = (this.vy[i] ?? 0) * 0.96;
      }
      this.x[i] = (this.x[i] ?? 0) + (this.vx[i] ?? 0);
      this.y[i] = (this.y[i] ?? 0) + (this.vy[i] ?? 0);
    }
  }

  /** Draws the particles of one kind: chips and puffs before the darkness, glows after it (additively). */
  draw(ctx: CanvasRenderingContext2D, camera: Camera, glow: boolean): void {
    const zoom = camera.zoom;
    for (let i = 0; i < this.count; i++) {
      const mode = this.mode[i];
      if ((mode === Mode.Glow) !== glow) continue;
      const t = (this.age[i] ?? 0) / (this.life[i] ?? 1);
      let size = this.size[i] ?? 1;
      let alpha = 1;
      if (mode === Mode.Chip) alpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      else if (mode === Mode.Puff) {
        size = Math.round(size * (1 + t * 1.5));
        alpha = 0.5 * (1 - t);
      } else alpha = 1 - t * t;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = this.colours[this.colour[i] ?? 0] ?? "#ffffff";
      const sx = camera.screenX(Math.round((this.x[i] ?? 0) - size / 2));
      const sy = camera.screenY(Math.round((this.y[i] ?? 0) - (this.z[i] ?? 0) - size / 2));
      ctx.fillRect(sx, sy, size * zoom, size * zoom);
    }
    ctx.globalAlpha = 1;
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.x[i] = this.x[last] ?? 0;
    this.y[i] = this.y[last] ?? 0;
    this.z[i] = this.z[last] ?? 0;
    this.vx[i] = this.vx[last] ?? 0;
    this.vy[i] = this.vy[last] ?? 0;
    this.vz[i] = this.vz[last] ?? 0;
    this.age[i] = this.age[last] ?? 0;
    this.life[i] = this.life[last] ?? 0;
    this.size[i] = this.size[last] ?? 0;
    this.mode[i] = this.mode[last] ?? 0;
    this.colour[i] = this.colour[last] ?? 0;
  }
}

