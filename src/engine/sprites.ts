// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Sprites are text maps of palette keys in the source ('.' is transparent),
// easy to edit and diff. A SpriteSheet bakes all of them once into a single
// bitmap, with pre-made variants so drawing never needs transforms or
// filters: each frame comes normal, mirrored, as a white hit flash, and as
// a mirrored flash, optionally with a pixel shadow under the feet.

import { bake, type BakeContext } from "./bake.ts";

export type SpriteFrames = readonly (readonly string[])[];

export interface SheetSpec {
  readonly palette: Readonly<Record<string, string>>;
  readonly sprites: Readonly<Record<string, SpriteFrames>>;
  /** Size of every cell; sprites are centred on footX and stand on footY. */
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly footX: number;
  readonly footY: number;
  /** A flat pixel ellipse under the feet. */
  readonly shadow?: { readonly rx: number; readonly ry: number; readonly color: string };
  /** Colours of the flash variants (outline key, everything else). */
  readonly flash?: { readonly outlineKey: string; readonly outline: string; readonly fill: string };
}

/** Variant flags, added to a frame's cell index. */
export const FLIP = 1;
export const FLASH = 2;
const VARIANTS = 4;

export interface Pixel {
  readonly x: number;
  readonly y: number;
  readonly key: string;
}

/** Checks a text map and lists its opaque pixels. Throws on mistakes. */
export function parseSprite(name: string, map: readonly string[], palette: Readonly<Record<string, string>>): Pixel[] {
  const width = map[0]?.length ?? 0;
  const pixels: Pixel[] = [];
  map.forEach((row, y) => {
    if (row.length !== width) throw new Error(`sprite ${name}: row ${y} is ${row.length} wide, expected ${width}`);
    for (let x = 0; x < row.length; x++) {
      const key = row[x] ?? ".";
      if (key === ".") continue;
      if (!(key in palette)) throw new Error(`sprite ${name}: unknown palette key "${key}" at ${x},${y}`);
      pixels.push({ x, y, key });
    }
  });
  return pixels;
}

/** Rows of a flat pixel ellipse: [dy, half width] pairs. */
export function ellipseRows(rx: number, ry: number): [number, number][] {
  const rows: [number, number][] = [];
  for (let dy = -ry; dy <= ry; dy++) {
    const t = ry === 0 ? 0 : dy / (ry + 0.5);
    rows.push([dy, Math.floor(rx * Math.sqrt(Math.max(0, 1 - t * t)) + 0.5)]);
  }
  return rows;
}

export class SpriteSheet {
  readonly image: ImageBitmap;
  readonly spec: SheetSpec;
  readonly columns: number;
  private readonly first = new Map<string, number>();
  private readonly frameCounts: number[] = [];
  /** First cell of each sprite id. */
  private readonly cellBase: number[] = [];

  constructor(spec: SheetSpec) {
    this.spec = spec;
    const parsed: { name: string; frames: Pixel[][]; widths: number[]; heights: number[] }[] = [];
    let cells = 0;
    for (const [name, frames] of Object.entries(spec.sprites)) {
      this.first.set(name, this.frameCounts.length);
      this.frameCounts.push(frames.length);
      parsed.push({
        name,
        frames: frames.map((map, f) => parseSprite(`${name}[${f}]`, map, spec.palette)),
        widths: frames.map((map) => map[0]?.length ?? 0),
        heights: frames.map((map) => map.length),
      });
      cells += frames.length * VARIANTS;
    }
    this.columns = 16;
    const rows = Math.ceil(cells / this.columns);
    let cell = 0;
    this.image = bake(this.columns * spec.cellWidth, rows * spec.cellHeight, (ctx) => {
      for (const sprite of parsed) {
        this.cellBase.push(cell);
        sprite.frames.forEach((pixels, f) => {
          for (let variant = 0; variant < VARIANTS; variant++) {
            const ox = (cell % this.columns) * spec.cellWidth;
            const oy = Math.floor(cell / this.columns) * spec.cellHeight;
            this.paint(ctx, pixels, sprite.widths[f] ?? 0, sprite.heights[f] ?? 0, ox, oy, variant);
            cell++;
          }
        });
      }
    });
  }

  /** The numeric id of a sprite, for fast drawing. Throws if unknown. */
  id(name: string): number {
    const id = this.first.get(name);
    if (id === undefined) throw new Error(`unknown sprite ${name}`);
    return id;
  }

  frames(id: number): number {
    return this.frameCounts[id] ?? 1;
  }

  /**
   * Draws frame `frame` of sprite `id` with its feet at screen (x, y),
   * scaled by a whole-number zoom. `variant` combines FLIP and FLASH.
   */
  draw(ctx: CanvasRenderingContext2D, id: number, frame: number, variant: number, x: number, y: number, zoom: number): void {
    const { cellWidth: w, cellHeight: h, footX, footY } = this.spec;
    const cell = (this.cellBase[id] ?? 0) + (frame % this.frames(id)) * VARIANTS + variant;
    ctx.drawImage(
      this.image,
      (cell % this.columns) * w,
      Math.floor(cell / this.columns) * h,
      w,
      h,
      x - footX * zoom,
      y - footY * zoom,
      w * zoom,
      h * zoom,
    );
  }

  private paint(ctx: BakeContext, pixels: Pixel[], width: number, height: number, ox: number, oy: number, variant: number): void {
    const { spec } = this;
    const flip = (variant & FLIP) !== 0;
    const flash = (variant & FLASH) !== 0;
    if (spec.shadow) {
      ctx.fillStyle = spec.shadow.color;
      for (const [dy, half] of ellipseRows(spec.shadow.rx, spec.shadow.ry)) {
        if (half > 0) ctx.fillRect(ox + spec.footX - half, oy + spec.footY + dy, half * 2, 1);
      }
    }
    const left = ox + spec.footX - Math.floor(width / 2);
    const top = oy + spec.footY - height + 1;
    const flashSpec = spec.flash ?? { outlineKey: "", outline: "#ffffff", fill: "#ffffff" };
    for (const p of pixels) {
      const x = flip ? width - 1 - p.x : p.x;
      ctx.fillStyle = flash
        ? p.key === flashSpec.outlineKey
          ? flashSpec.outline
          : flashSpec.fill
        : (spec.palette[p.key] ?? "#ff00ff");
      ctx.fillRect(left + x, top + p.y, 1, 1);
    }
  }
}
