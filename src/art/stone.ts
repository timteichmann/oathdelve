// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Stone tablets for menus, the HUD and buttons: dark slate with chiselled
// corners, a bevel (light above and left, dark below and right), an
// engraved frame and a few speckles and cracks. Painted for any size; the
// details come from a seed made of the size, so a tablet always looks the
// same. Text on stone is light, as if carved and lit from above.

import type { BakeContext } from "../engine/bake.ts";
import { Rng } from "../engine/rng.ts";

export const STONE_TEXT = "#ece4d4";
export const STONE_SHADOW = "#120e16";
export const STONE_FADED = "#a99fb0";
export const STONE_GOLD = "#f0c860";
export const STONE_RED = "#ff8a6a";

const OUTLINE = "#120e16";
const FACE = "#3a3344";
const SPECKLE = ["#342e3e", "#443d50", "#2f2939"] as const;
const LIGHT = "#625874";
const LIGHT_2 = "#4b4359";
const DARK = "#221c2a";
const DARK_2 = "#2d2737";
const GROOVE = "#272130";

/** The area inside a tablet of size w x h where content goes. */
export function stoneInterior(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const pad = 5;
  return { x: pad, y: pad, w: w - 2 * pad, h: h - 2 * pad };
}

export function paintStone(ctx: BakeContext, w: number, h: number): void {
  const rng = new Rng(w * 104729 + h * 7);
  const r = (x: number, y: number, rw: number, rh: number, c: string): void => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, rw, rh);
  };
  // Outline with chiselled (cut) corners, then the face.
  r(1, 0, w - 2, h, OUTLINE);
  r(0, 1, w, h - 2, OUTLINE);
  r(1, 1, w - 2, h - 2, FACE);
  // Speckles.
  const speckles = Math.floor((w * h) / 30);
  for (let k = 0; k < speckles; k++) {
    r(2 + rng.int(Math.max(1, w - 4)), 2 + rng.int(Math.max(1, h - 4)), 1, 1, SPECKLE[rng.int(SPECKLE.length)] ?? FACE);
  }
  // Bevel: lit from the top left.
  r(2, 1, w - 4, 1, LIGHT);
  r(1, 2, 1, h - 4, LIGHT);
  r(2, 2, w - 5, 1, LIGHT_2);
  r(2, h - 2, w - 4, 1, DARK);
  r(w - 2, 2, 1, h - 4, DARK);
  r(3, h - 3, w - 5, 1, DARK_2);
  // An engraved frame on bigger tablets: a groove with a lit lower edge.
  if (w >= 20 && h >= 20) {
    r(3, 3, w - 6, 1, GROOVE);
    r(3, 3, 1, h - 6, GROOVE);
    r(4, h - 4, w - 7, 1, LIGHT_2);
    r(w - 4, 4, 1, h - 7, LIGHT_2);
  }
  // A crack or two running in from an edge.
  const cracks = 1 + rng.int(2);
  for (let c = 0; c < cracks; c++) {
    let x = 4 + rng.int(Math.max(1, w - 8));
    let y = rng.chance(0.5) ? 2 : h - 3;
    const dir = y === 2 ? 1 : -1;
    for (let k = 0; k < 2 + rng.int(3); k++) {
      r(x, y, 1, 1, DARK);
      y += dir;
      x += rng.int(3) - 1;
    }
  }
}
