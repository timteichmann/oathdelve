// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Baked panels by material and size: stone tablets for menus, the HUD and
// buttons, and parchment for Oath scrolls. Each material comes with the
// text colours that read on it.

import { INK, INK_FADED, INK_RED, paintScroll, scrollInterior } from "../../art/scroll.ts";
import { paintStone, STONE_FADED, STONE_GOLD, STONE_RED, STONE_SHADOW, STONE_TEXT, stoneInterior } from "../../art/stone.ts";
import { bake, type BakeContext, release } from "../../engine/bake.ts";

export type Material = "stone" | "parchment";

export interface PanelTheme {
  readonly text: string;
  readonly faded: string;
  /** For what stands out: rare cards, kept Oaths. */
  readonly accent: string;
  /** For danger and loss. */
  readonly danger: string;
  /** Shadow under the text, if any. */
  readonly shadow?: string;
  readonly interior: (w: number, h: number) => { x: number; y: number; w: number; h: number };
}

export const THEMES: Readonly<Record<Material, PanelTheme>> = {
  stone: {
    text: STONE_TEXT,
    faded: STONE_FADED,
    accent: STONE_GOLD,
    danger: STONE_RED,
    shadow: STONE_SHADOW,
    interior: stoneInterior,
  },
  parchment: { text: INK, faded: INK_FADED, accent: INK_RED, danger: INK_RED, interior: scrollInterior },
};

const PAINT: Readonly<Record<Material, (ctx: BakeContext, w: number, h: number) => void>> = {
  stone: paintStone,
  parchment: paintScroll,
};

const MAX_CACHED = 32;

export class Panels {
  private readonly cache = new Map<string, ImageBitmap>();

  /** Draws a w x h panel (in art pixels) of `material` with its top-left at (x, y). */
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, material: Material, x: number, y: number, w: number, h: number, scale = 1): void {
    const key = `${material}:${w}x${h}`;
    let image = this.cache.get(key);
    if (!image) {
      if (this.cache.size >= MAX_CACHED) {
        const [oldest, bitmap] = this.cache.entries().next().value as [string, ImageBitmap];
        release(bitmap);
        this.cache.delete(oldest);
      }
      image = bake(w, h, (c) => PAINT[material](c, w, h));
      this.cache.set(key, image);
    }
    ctx.drawImage(image, x, y, w * scale, h * scale);
  }
}
