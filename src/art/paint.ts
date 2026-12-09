// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Tools for painting pixel art in code:
//
// - colour ramps in the modern pixel-art manner: shadows shift toward
//   cold purple, highlights toward warm yellow, instead of plain darker
//   and lighter shades of one hue;
// - KeyGrid, a grid of palette keys to compose sprites from parts (body,
//   beard, hat, …) with lines and shapes, outlined automatically, and
//   turned into the text maps a SpriteSheet bakes;
// - Painter, the same shapes drawn straight into a bake context in colour.

import type { BakeContext } from "../engine/bake.ts";

type Rgb = readonly [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  const c = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Mixes two colours: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

const SHADOW = "#2a1c4a";
const LIGHT = "#fff4c8";

/**
 * A shade of `base`: negative amounts darken toward a cold purple, positive
 * ones lighten toward a warm cream (-1 and 1 reach those colours).
 */
export function shade(base: string, amount: number): string {
  if (amount < 0) {
    // Multiply first so dark colours stay dark, then lean toward the shadow hue.
    const [r, g, b] = hexToRgb(base);
    const k = 1 + amount * 0.75;
    const darker = rgbToHex([r * k, g * k, b * k]);
    return mix(darker, SHADOW, -amount * 0.35);
  }
  return mix(base, LIGHT, amount);
}

/** Five steps from deep shadow to highlight, the base in the middle. */
export function ramp(base: string): readonly [string, string, string, string, string] {
  return [shade(base, -0.55), shade(base, -0.28), base, shade(base, 0.22), shade(base, 0.45)];
}

/** A grid of palette keys ('.' is empty) to paint sprites in. */
export class KeyGrid {
  readonly width: number;
  readonly height: number;
  private readonly keys: string[];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.keys = new Array<string>(width * height).fill(".");
  }

  /** Builds a grid from rows of a text map. */
  static from(rows: readonly string[]): KeyGrid {
    const grid = new KeyGrid(rows[0]?.length ?? 0, rows.length);
    rows.forEach((row, y) => [...row].forEach((key, x) => grid.set(x, y, key)));
    return grid;
  }

  get(x: number, y: number): string {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return ".";
    return this.keys[y * this.width + x] ?? ".";
  }

  set(x: number, y: number, key: string): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.keys[y * this.width + x] = key;
  }

  rect(x: number, y: number, w: number, h: number, key: string): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, key);
  }

  /** A line from (x0, y0) to (x1, y1), every pixel touching the next by an edge or corner. */
  line(x0: number, y0: number, x1: number, y1: number, key: string): void {
    forLine(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), (x, y) => this.set(x, y, key));
  }

  /** A filled ellipse around (cx, cy). */
  ellipse(cx: number, cy: number, rx: number, ry: number, key: string): void {
    forEllipse(cx, cy, rx, ry, (x, y, w) => this.rect(x, y, w, 1, key));
  }

  /** Copies the non-empty keys of `rows` with their top-left at (x, y). */
  stamp(rows: readonly string[], x: number, y: number, flip = false): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const key = row[flip ? row.length - 1 - i : i] ?? ".";
        if (key !== ".") this.set(x + i, y + j, key);
      }
    });
  }

  /** Replaces every `from` key by `to`. */
  replace(from: string, to: string): void {
    for (let i = 0; i < this.keys.length; i++) if (this.keys[i] === from) this.keys[i] = to;
  }

  /**
   * Puts `key` on every empty pixel next to a painted one (4-neighbours,
   * or 8 with `corners`), skipping painted pixels whose key is in `skip`
   * (such as glows that need no outline).
   */
  outline(key: string, corners = false, skip = ""): void {
    const add: number[] = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.get(x, y) !== ".") continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1 && !near; dx++) {
            if ((dx === 0 && dy === 0) || (!corners && dx !== 0 && dy !== 0)) continue;
            const k = this.get(x + dx, y + dy);
            near = k !== "." && k !== key && !skip.includes(k);
          }
        }
        if (near) add.push(y * this.width + x);
      }
    }
    for (const i of add) this.keys[i] = key;
  }

  toRows(): string[] {
    const rows: string[] = [];
    for (let y = 0; y < this.height; y++) rows.push(this.keys.slice(y * this.width, (y + 1) * this.width).join(""));
    return rows;
  }
}

/** Calls `put` for every pixel of a line (Bresenham). */
export function forLine(x0: number, y0: number, x1: number, y1: number, put: (x: number, y: number) => void): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    put(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Calls `span(x, y, width)` for each row of a filled ellipse around (cx, cy). */
export function forEllipse(cx: number, cy: number, rx: number, ry: number, span: (x: number, y: number, w: number) => void): void {
  for (let dy = -Math.floor(ry); dy <= Math.floor(ry); dy++) {
    const t = dy / (ry + 0.5);
    const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - t * t)) + 0.5);
    span(Math.round(cx) - half, Math.round(cy) + dy, half * 2 + 1);
  }
}

/** Shapes in colour, straight into a bake context. */
export class Painter {
  readonly ctx: BakeContext;

  constructor(ctx: BakeContext) {
    this.ctx = ctx;
  }

  rect(x: number, y: number, w: number, h: number, colour: string): void {
    if (w <= 0 || h <= 0) return;
    this.ctx.fillStyle = colour;
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  px(x: number, y: number, colour: string): void {
    this.rect(x, y, 1, 1, colour);
  }

  line(x0: number, y0: number, x1: number, y1: number, colour: string): void {
    this.ctx.fillStyle = colour;
    forLine(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), (x, y) => this.ctx.fillRect(x, y, 1, 1));
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, colour: string): void {
    this.ctx.fillStyle = colour;
    forEllipse(cx, cy, rx, ry, (x, y, w) => this.ctx.fillRect(x, y, w, 1));
  }

  /** A filled polygon (even-odd rule, pixel centres). */
  poly(points: readonly (readonly [number, number])[], colour: string): void {
    this.ctx.fillStyle = colour;
    forPolygon(points, (x, y, w) => this.ctx.fillRect(x, y, w, 1));
  }

  /** A checkerboard of `colour` over a rectangle, for soft transitions. */
  dither(x: number, y: number, w: number, h: number, colour: string, phase = 0): void {
    this.ctx.fillStyle = colour;
    for (let j = 0; j < h; j++) for (let i = (j + phase) & 1; i < w; i += 2) this.ctx.fillRect(x + i, y + j, 1, 1);
  }
}

/** Calls `span(x, y, width)` for each run of pixels whose centre is inside the polygon. */
export function forPolygon(points: readonly (readonly [number, number])[], span: (x: number, y: number, w: number) => void): void {
  if (points.length < 3) return;
  let top = Infinity;
  let bottom = -Infinity;
  for (const [, y] of points) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const xs: number[] = [];
  for (let y = Math.floor(top); y <= Math.ceil(bottom); y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i] ?? [0, 0];
      const [bx, by] = points[(i + 1) % points.length] ?? [0, 0];
      if (ay <= cy === by <= cy) continue;
      xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.ceil((xs[k] ?? 0) - 0.5);
      const x1 = Math.floor((xs[k + 1] ?? 0) - 0.5);
      if (x1 >= x0) span(x0, y, x1 - x0 + 1);
    }
  }
}

/** A stable pseudo-random number in [0, 1) for integer coordinates and a salt. */
export function hash01(x: number, y: number, salt = 0): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
