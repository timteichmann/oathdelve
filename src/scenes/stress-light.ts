// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Lighting variants for the stress scene, to measure what dynamic light in
// dark tunnels costs on Canvas 2D:
//
// - "tiles":  light per tile that only spreads through open tiles (rock
//             blocks it), drawn as blocky darkness, one stretched pixel per
//             run of equal tiles. No extra canvas.
// - "smooth": the same tile light, written into a tiny image (one pixel per
//             tile) and scaled up with smoothing for soft gradients.
// - "map":    soft round lights drawn additively into a full-screen light
//             layer that is multiplied over the scene. Coloured light, no
//             blocking by rock.
//
// All modes add small additive glows at the light sources.

import { bake, type BakeContext } from "../engine/bake.ts";

export type LightMode = "off" | "tiles" | "smooth" | "map";
export const LIGHT_MODES: readonly LightMode[] = ["off", "tiles", "smooth", "map"];

export interface Cave {
  readonly cols: number;
  readonly rows: number;
  readonly open: Uint8Array;
}

/** Darkness where no light reaches (0..1). */
const AMBIENT_DARK = 0.88;
const LEVELS = 16;
const MAX_LIGHTS = 256;

function radialSprite(radius: number, inner: string, outer: string): ImageBitmap {
  const size = radius * 2;
  return bake(size, size, (ctx: BakeContext) => {
    const g = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

export class Lighting {
  // Light sources of the current frame (struct of arrays).
  count = 0;
  readonly lx = new Float32Array(MAX_LIGHTS);
  readonly ly = new Float32Array(MAX_LIGHTS);
  /** Radius in logical pixels. */
  readonly lr = new Float32Array(MAX_LIGHTS);
  /** Strength 0..1. */
  readonly li = new Float32Array(MAX_LIGHTS);

  private light = new Float32Array(1);
  private visited = new Int32Array(1);
  private queue = new Int32Array(1);
  private distance = new Float32Array(1);
  private stamp = 0;

  /** Darkness levels as a 1-pixel-high strip, stretched per run ("tiles"). */
  private readonly levels = bake(LEVELS, 1, (ctx) => {
    for (let l = 0; l < LEVELS; l++) {
      ctx.fillStyle = `rgba(8, 5, 18, ${((l / (LEVELS - 1)) * AMBIENT_DARK).toFixed(3)})`;
      ctx.fillRect(l, 0, 1, 1);
    }
  });

  /** Warm additive glow around each source (all modes). */
  private readonly glow = radialSprite(12, "rgba(255, 190, 90, 0.55)", "rgba(255, 140, 40, 0)");
  /** Soft white light for the multiplied light layer ("map"). */
  private readonly soft = radialSprite(64, "rgba(255, 236, 200, 1)", "rgba(255, 210, 160, 0)");

  private tiny: OffscreenCanvas | undefined;
  private tinyCtx: OffscreenCanvasRenderingContext2D | undefined;
  private tinyData: ImageData | undefined;
  private layer: OffscreenCanvas | undefined;
  private layerCtx: OffscreenCanvasRenderingContext2D | undefined;

  clear(): void {
    this.count = 0;
  }

  add(x: number, y: number, radius: number, intensity: number): void {
    if (this.count >= MAX_LIGHTS) return;
    const i = this.count++;
    this.lx[i] = x;
    this.ly[i] = y;
    this.lr[i] = radius;
    this.li[i] = intensity;
  }

  /** Darkens the scene drawn so far according to mode. */
  draw(ctx: CanvasRenderingContext2D, mode: LightMode, cave: Cave, tile: number, width: number, height: number): void {
    if (mode === "off") return;
    if (mode === "map") this.drawMap(ctx, width, height);
    else {
      this.computeTiles(cave, tile);
      if (mode === "tiles") this.drawTiles(ctx, cave, tile);
      else this.drawSmooth(ctx, cave, tile);
    }
    this.drawGlows(ctx);
  }

  /**
   * Spreads each light through open tiles (breadth first, 8 neighbours) and
   * sums a falloff by straight distance. Rock tiles next to lit open tiles
   * are lit too (their faces are visible) but pass no light on.
   */
  private computeTiles(cave: Cave, tile: number): void {
    const { cols, rows, open } = cave;
    const n = cols * rows;
    if (this.light.length < n) {
      this.light = new Float32Array(n);
      this.visited = new Int32Array(n);
      this.queue = new Int32Array(n);
      this.distance = new Float32Array(n);
    }
    const light = this.light;
    light.fill(0, 0, n);
    for (let k = 0; k < this.count; k++) {
      const x = this.lx[k] ?? 0;
      const y = this.ly[k] ?? 0;
      const radius = this.lr[k] ?? 0;
      const intensity = this.li[k] ?? 0;
      const sx = Math.floor(x / tile);
      const sy = Math.floor(y / tile);
      if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) continue;
      const stamp = ++this.stamp;
      let head = 0;
      let tail = 0;
      const start = sy * cols + sx;
      this.queue[tail++] = start;
      this.visited[start] = stamp;
      this.distance[start] = 0;
      const maxSteps = (radius / tile) * 1.4;
      while (head < tail) {
        const t = this.queue[head++] ?? 0;
        const tx = t % cols;
        const ty = (t - tx) / cols;
        const dx = (tx + 0.5) * tile - x;
        const dy = (ty + 0.5) * tile - y;
        const f = 1 - (dx * dx + dy * dy) / (radius * radius);
        if (f > 0) light[t] = (light[t] ?? 0) + f * intensity;
        // Rock is lit but stops the light; so does the end of the reach.
        if (!open[t] && t !== start) continue;
        const steps = this.distance[t] ?? 0;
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
            this.distance[nt] = steps + (ox !== 0 && oy !== 0 ? 1.4 : 1);
            this.queue[tail++] = nt;
          }
        }
      }
    }
  }

  private drawTiles(ctx: CanvasRenderingContext2D, cave: Cave, tile: number): void {
    const { cols, rows } = cave;
    const light = this.light;
    for (let ty = 0; ty < rows; ty++) {
      let runStart = 0;
      let runLevel = -1;
      for (let tx = 0; tx <= cols; tx++) {
        let level = -1;
        if (tx < cols) {
          const l = Math.min(1, light[ty * cols + tx] ?? 0);
          level = Math.round((1 - l) * (LEVELS - 1));
        }
        if (level !== runLevel) {
          if (runLevel > 0) {
            ctx.drawImage(this.levels, runLevel, 0, 1, 1, runStart * tile, ty * tile, (tx - runStart) * tile, tile);
          }
          runStart = tx;
          runLevel = level;
        }
      }
    }
  }

  private drawSmooth(ctx: CanvasRenderingContext2D, cave: Cave, tile: number): void {
    const { cols, rows } = cave;
    if (!this.tiny || this.tiny.width !== cols || this.tiny.height !== rows) {
      this.tiny = new OffscreenCanvas(cols, rows);
      this.tinyCtx = this.tiny.getContext("2d") ?? undefined;
      this.tinyData = new ImageData(cols, rows);
      const d = this.tinyData.data;
      for (let i = 0; i < cols * rows; i++) {
        d[i * 4] = 8;
        d[i * 4 + 1] = 5;
        d[i * 4 + 2] = 18;
      }
    }
    const data = this.tinyData;
    const tinyCtx = this.tinyCtx;
    if (!data || !tinyCtx) return;
    const d = data.data;
    const light = this.light;
    for (let i = 0; i < cols * rows; i++) {
      const l = Math.min(1, light[i] ?? 0);
      d[i * 4 + 3] = Math.round((1 - l) * AMBIENT_DARK * 255);
    }
    tinyCtx.putImageData(data, 0, 0);
    const bitmap = this.tiny.transferToImageBitmap();
    ctx.imageSmoothingEnabled = true;
    // Pixel centres sit on tile centres.
    ctx.drawImage(bitmap, 0, 0, cols, rows, 0, 0, cols * tile, rows * tile);
    ctx.imageSmoothingEnabled = false;
    bitmap.close();
  }

  private drawMap(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (!this.layer || this.layer.width !== width || this.layer.height !== height) {
      this.layer = new OffscreenCanvas(width, height);
      this.layerCtx = this.layer.getContext("2d") ?? undefined;
    }
    const lc = this.layerCtx;
    if (!lc) return;
    lc.globalCompositeOperation = "source-over";
    const ambient = Math.round((1 - AMBIENT_DARK) * 255);
    lc.fillStyle = `rgb(${ambient}, ${ambient}, ${Math.round(ambient * 1.6)})`;
    lc.fillRect(0, 0, width, height);
    lc.globalCompositeOperation = "lighter";
    for (let k = 0; k < this.count; k++) {
      const r = this.lr[k] ?? 0;
      lc.globalAlpha = Math.min(1, this.li[k] ?? 0);
      lc.drawImage(this.soft, (this.lx[k] ?? 0) - r, (this.ly[k] ?? 0) - r, r * 2, r * 2);
    }
    lc.globalAlpha = 1;
    const bitmap = this.layer.transferToImageBitmap();
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(bitmap, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    bitmap.close();
  }

  private drawGlows(ctx: CanvasRenderingContext2D): void {
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < this.count; k++) {
      const s = Math.min(1, (this.lr[k] ?? 0) / 40);
      const size = Math.round(24 * s) || 1;
      ctx.drawImage(this.glow, Math.round((this.lx[k] ?? 0) - size / 2), Math.round((this.ly[k] ?? 0) - size / 2 - 4), size, size);
    }
    ctx.globalCompositeOperation = "source-over";
  }
}
