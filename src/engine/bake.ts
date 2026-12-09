// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Every image cache goes through bake(): draw once into an OffscreenCanvas
// and turn it into an ImageBitmap. Drawing one canvas onto another every
// frame dropped Firefox for Android to ~10 fps and made the audio crackle;
// bitmaps fixed both.

export type BakeContext = OffscreenCanvasRenderingContext2D;

/** Totals for the ?perf overlay. */
export const bakeStats = { bitmaps: 0, pixels: 0, baked: 0 };

/** Draws once into a fresh width x height surface and returns it as a bitmap. */
export function bake(width: number, height: number, draw: (ctx: BakeContext) => void): ImageBitmap {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("OffscreenCanvas 2D is not available");
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  const bitmap = canvas.transferToImageBitmap();
  bakeStats.bitmaps++;
  bakeStats.pixels += w * h;
  bakeStats.baked++;
  return bitmap;
}

/** Frees a bitmap made by bake(). */
export function release(bitmap: ImageBitmap): void {
  bakeStats.bitmaps--;
  bakeStats.pixels -= bitmap.width * bitmap.height;
  bitmap.close();
}

/**
 * A baked image that is rebuilt only when its key changes. The key must
 * contain everything the picture depends on (size, language, state, …).
 */
export class BakedLayer {
  private bitmap: ImageBitmap | undefined;
  private key: string | undefined;

  private readonly bakeFn: typeof bake;
  private readonly releaseFn: typeof release;

  /** The functions can be swapped for tests. */
  constructor(bakeFn: typeof bake = bake, releaseFn: typeof release = release) {
    this.bakeFn = bakeFn;
    this.releaseFn = releaseFn;
  }

  get(key: string, width: number, height: number, draw: (ctx: BakeContext) => void): ImageBitmap {
    if (this.bitmap === undefined || key !== this.key) {
      this.clear();
      this.bitmap = this.bakeFn(width, height, draw);
      this.key = key;
    }
    return this.bitmap;
  }

  clear(): void {
    if (this.bitmap !== undefined) this.releaseFn(this.bitmap);
    this.bitmap = undefined;
    this.key = undefined;
  }
}
