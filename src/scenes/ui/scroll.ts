// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Baked parchment scrolls by size, drawn at a whole-number scale.

import { paintScroll } from "../../art/scroll.ts";
import { bake, release } from "../../engine/bake.ts";

const MAX_CACHED = 24;

export class Scrolls {
  private readonly cache = new Map<string, ImageBitmap>();

  /** Draws a w x h scroll (in art pixels) with its top-left at (x, y). */
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, scale = 1): void {
    const key = `${w}x${h}`;
    let image = this.cache.get(key);
    if (!image) {
      if (this.cache.size >= MAX_CACHED) {
        const [oldest, bitmap] = this.cache.entries().next().value as [string, ImageBitmap];
        release(bitmap);
        this.cache.delete(oldest);
      }
      image = bake(w, h, (c) => paintScroll(c, w, h));
      this.cache.set(key, image);
    }
    ctx.drawImage(image, x, y, w * scale, h * scale);
  }
}
