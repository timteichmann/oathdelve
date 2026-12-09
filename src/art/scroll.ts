// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Parchment scrolls for text boxes, menus and buttons: a paper body with a
// slightly uneven edge and a few stains, between two rolls that stick out
// at the sides. Painted for any size; the stains come from a seed made of
// the size, so the same scroll always looks the same.

import type { BakeContext } from "../engine/bake.ts";
import { Rng } from "../engine/rng.ts";

export const INK = "#3a2418";
export const INK_RED = "#8a2a1e";
export const INK_FADED = "#7a5a3a";
export const PAPER = "#e8d5a8";

const OUTLINE = "#1e130c";
const PAPER_EDGE = "#c9ae78";
const PAPER_STAIN = "#dcc694";
const ROLL = ["#1e130c", "#f0e0b8", "#d9c08a", "#b8995e", "#1e130c"] as const;

/** Height of each roll, and how far rolls stick out on each side. */
export const ROLL_HEIGHT = ROLL.length;
export const ROLL_OVERHANG = 2;

/** The area inside a scroll of size w x h where content goes. */
export function scrollInterior(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const pad = 3;
  return {
    x: ROLL_OVERHANG + pad,
    y: ROLL_HEIGHT + pad - 1,
    w: w - 2 * (ROLL_OVERHANG + pad),
    h: h - 2 * (ROLL_HEIGHT + pad - 1),
  };
}

export function paintScroll(ctx: BakeContext, w: number, h: number): void {
  const rng = new Rng(w * 7919 + h);
  const left = ROLL_OVERHANG;
  const right = w - ROLL_OVERHANG;
  const top = ROLL_HEIGHT - 1;
  const bottom = h - ROLL_HEIGHT + 1;
  // Paper with an outline and darker edges that wobble a little.
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(left - 1, top, right - left + 2, bottom - top);
  ctx.fillStyle = PAPER;
  ctx.fillRect(left, top, right - left, bottom - top);
  for (let y = top; y < bottom; y++) {
    const l = rng.chance(0.25) ? 2 : 1;
    const r = rng.chance(0.25) ? 2 : 1;
    ctx.fillStyle = PAPER_EDGE;
    ctx.fillRect(left, y, l, 1);
    ctx.fillRect(right - r, y, r, 1);
  }
  // A few stains.
  const stains = Math.floor(((right - left) * (bottom - top)) / 180);
  for (let k = 0; k < stains; k++) {
    ctx.fillStyle = PAPER_STAIN;
    const sw = 1 + rng.int(3);
    ctx.fillRect(left + 3 + rng.int(Math.max(1, right - left - 6 - sw)), top + 2 + rng.int(Math.max(1, bottom - top - 4)), sw, 1);
  }
  // Rolls at top and bottom, with darker ends.
  const roll = (y: number): void => {
    ROLL.forEach((colour, row) => {
      ctx.fillStyle = colour;
      ctx.fillRect(1, y + row, w - 2, 1);
    });
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(0, y + 1, 1, ROLL_HEIGHT - 2);
    ctx.fillRect(w - 1, y + 1, 1, ROLL_HEIGHT - 2);
    ctx.fillStyle = ROLL[3];
    ctx.fillRect(1, y + 1, 1, ROLL_HEIGHT - 2);
    ctx.fillRect(w - 2, y + 1, 1, ROLL_HEIGHT - 2);
  };
  roll(0);
  roll(h - ROLL_HEIGHT);
}
