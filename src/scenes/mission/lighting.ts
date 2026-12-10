// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Dynamic light in the mine. Light is computed per tile and only spreads
// through open tiles, so rock blocks it and side tunnels stay dark. The
// result is written into a tiny image (one pixel per tile) and scaled up
// with smoothing for soft gradients, then warm additive glows are drawn at
// the sources. (The ?stress scene measured this as the cheapest variant.)

import { bake } from "../../engine/bake.ts";
import type { Camera } from "../../engine/camera.ts";
import type { TileMap } from "../../sim/tilemap.ts";
import { TILE_PX } from "../../art/terrain.ts";

/** Darkness where no light reaches (0..1). */
const AMBIENT_DARK = 0.86;
const DARK_RGB = [8, 5, 18] as const;
const MAX_LIGHTS = 256;

export const LightTint = {
  Warm: 0,
  Cyan: 1,
  Violet: 2,
} as const;
export type LightTint = (typeof LightTint)[keyof typeof LightTint];

export class Lighting {
  private readonly map: TileMap;
  count = 0;
  /** Light sources in tile units: position, radius and strength (0..1). */
  private readonly lx = new Float32Array(MAX_LIGHTS);
  private readonly ly = new Float32Array(MAX_LIGHTS);
  private readonly lr = new Float32Array(MAX_LIGHTS);
  private readonly li = new Float32Array(MAX_LIGHTS);
  /** A source's visible glow: 0 none (ambient light), else a LightTint + 1. */
  private readonly lg = new Uint8Array(MAX_LIGHTS);

  private readonly light: Float32Array;
  private readonly visited: Int32Array;
  private readonly queue: Int32Array;
  private readonly steps: Float32Array;
  private stamp = 0;
  private readonly tiny: OffscreenCanvas;
  private readonly tinyCtx: OffscreenCanvasRenderingContext2D;
  private readonly data: ImageData;
  /** Soft glows by tint: warm fire, cold cyan, violet. */
  private readonly glows = [
    ["rgba(255, 190, 90, 0.55)", "rgba(255, 140, 40, 0)"],
    ["rgba(90, 240, 230, 0.3)", "rgba(40, 200, 200, 0)"],
    ["rgba(200, 140, 255, 0.3)", "rgba(150, 80, 240, 0)"],
  ].map(([inner, outer]) =>
    bake(24, 24, (ctx) => {
      const g = ctx.createRadialGradient(12, 12, 0, 12, 12, 12);
      g.addColorStop(0, inner ?? "");
      g.addColorStop(1, outer ?? "");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 24, 24);
    }),
  );

  constructor(map: TileMap) {
    this.map = map;
    const n = map.width * map.height;
    this.light = new Float32Array(n);
    this.visited = new Int32Array(n);
    this.queue = new Int32Array(n);
    this.steps = new Float32Array(n);
    this.tiny = new OffscreenCanvas(map.width, map.height);
    const ctx = this.tiny.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D is not available");
    this.tinyCtx = ctx;
    this.data = new ImageData(map.width, map.height);
    const d = this.data.data;
    for (let i = 0; i < n; i++) {
      d[i * 4] = DARK_RGB[0];
      d[i * 4 + 1] = DARK_RGB[1];
      d[i * 4 + 2] = DARK_RGB[2];
    }
  }

  clear(): void {
    this.count = 0;
  }

  /** Adds a light at (x, y) tiles with a radius in tiles, with a visible glow of a tint (or none). */
  add(x: number, y: number, radius: number, intensity: number, glow: LightTint | false = LightTint.Warm): void {
    if (this.count >= MAX_LIGHTS) return;
    const i = this.count++;
    this.lx[i] = x;
    this.ly[i] = y;
    this.lr[i] = radius;
    this.li[i] = intensity;
    this.lg[i] = glow === false ? 0 : glow + 1;
  }

  /** Darkens everything drawn so far, then adds glows at the sources. */
  draw(ctx: CanvasRenderingContext2D, camera: Camera): void {
    this.compute();
    const { map, data, light } = this;
    const d = data.data;
    for (let i = 0; i < map.width * map.height; i++) {
      const l = Math.min(1, light[i] ?? 0);
      d[i * 4 + 3] = Math.round((1 - l) * AMBIENT_DARK * 255);
    }
    this.tinyCtx.putImageData(data, 0, 0);
    const bitmap = this.tiny.transferToImageBitmap();
    const scale = TILE_PX * camera.zoom;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bitmap, camera.screenX(0), camera.screenY(0), map.width * scale, map.height * scale);
    ctx.imageSmoothingEnabled = false;
    bitmap.close();

    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < this.count; k++) {
      const tint = this.lg[k] ?? 0;
      const image = this.glows[tint - 1];
      if (!image) continue;
      // The glow grows with the light's reach.
      const size = Math.round(Math.max(12, Math.min(40, (this.lr[k] ?? 2) * 7))) * camera.zoom;
      const sx = camera.screenX((this.lx[k] ?? 0) * TILE_PX) - size / 2;
      const sy = camera.screenY((this.ly[k] ?? 0) * TILE_PX) - size / 2;
      ctx.drawImage(image, sx, sy, size, size);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  /** How lit tile (tx, ty) was at the last draw (0 dark .. 1 full). */
  lightAt(tx: number, ty: number): number {
    if (!this.map.inside(tx, ty)) return 0;
    return Math.min(1, this.light[ty * this.map.width + tx] ?? 0);
  }

  /**
   * Spreads each light breadth-first through open tiles and sums a falloff
   * by straight distance. Rock next to lit ground is lit (its faces show)
   * but passes no light on.
   */
  private compute(): void {
    const { map, light } = this;
    const cols = map.width;
    const rows = map.height;
    light.fill(0);
    for (let k = 0; k < this.count; k++) {
      const x = this.lx[k] ?? 0;
      const y = this.ly[k] ?? 0;
      const radius = this.lr[k] ?? 0;
      const intensity = this.li[k] ?? 0;
      const sx = Math.floor(x);
      const sy = Math.floor(y);
      if (!map.inside(sx, sy)) continue;
      const stamp = ++this.stamp;
      let head = 0;
      let tail = 0;
      const start = sy * cols + sx;
      this.queue[tail++] = start;
      this.visited[start] = stamp;
      this.steps[start] = 0;
      const maxSteps = radius * 1.4;
      while (head < tail) {
        const t = this.queue[head++] ?? 0;
        const tx = t % cols;
        const ty = (t - tx) / cols;
        const dx = tx + 0.5 - x;
        const dy = ty + 0.5 - y;
        const f = 1 - (dx * dx + dy * dy) / (radius * radius);
        if (f > 0) light[t] = (light[t] ?? 0) + f * intensity;
        if (!map.isOpen(tx, ty) && t !== start) continue;
        const steps = this.steps[t] ?? 0;
        if (steps >= maxSteps) continue;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = ty + oy;
          if (ny < 0 || ny >= rows) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = tx + ox;
            if ((ox === 0 && oy === 0) || nx < 0 || nx >= cols) continue;
            const nt = ny * cols + nx;
            if (this.visited[nt] === stamp) continue;
            this.visited[nt] = stamp;
            this.steps[nt] = steps + (ox !== 0 && oy !== 0 ? 1.4 : 1);
            this.queue[tail++] = nt;
          }
        }
      }
    }
  }
}
