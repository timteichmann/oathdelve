// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Little role markers that float over a dwarf's head: a shield for a
// guard, a gem for a prospector, a pick for a delver. They differ in
// shape, not only colour, and are drawn after the light so they show in
// the dark.

import { bake } from "../engine/bake.ts";
import { Painter } from "./paint.ts";

export const Marker = { Guard: 0, Prospector: 1, Delver: 2 } as const;
export type Marker = (typeof Marker)[keyof typeof Marker];

/** Size of one marker cell, in pixels. */
export const MARKER_SIZE = 7;

const OUTLINE = "#140e1a";
/** Per marker: its shape (o outline, a light, b mid, c dark, w wood) and colours. */
const WOOD = "#9a6a3a";
const MARKERS: readonly { readonly rows: readonly string[]; readonly a: string; readonly b: string; readonly c: string }[] = [
  {
    rows: ["ooooooo", "oabbbco", "oabbbco", "oabbbco", ".obbco.", "..oco..", "...o..."],
    a: "#eef2f6",
    b: "#aab8c6",
    c: "#6a7888",
  },
  {
    rows: ["..ooo..", ".oaabo.", "oaabbco", "obbbcco", ".obcco.", "..oco..", "...o..."],
    a: "#fff4c0",
    b: "#f0c040",
    c: "#b07818",
  },
  {
    rows: [".ooooo.", "oabbbco", "bcowocc", "o.owo.o", "..owo..", "..owo..", "..ooo.."],
    a: "#ffc8a0",
    b: "#e08a50",
    c: "#9a5030",
  },
];

/** All markers side by side, one MARKER_SIZE cell each, in Marker order. */
export function bakeMarkers(): ImageBitmap {
  return bake(MARKER_SIZE * MARKERS.length, MARKER_SIZE, (ctx) => {
    const p = new Painter(ctx);
    MARKERS.forEach((marker, k) => {
      marker.rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          const key = row[x];
          const colour =
            key === "o" ? OUTLINE : key === "a" ? marker.a : key === "b" ? marker.b : key === "c" ? marker.c : key === "w" ? WOOD : undefined;
          if (colour) p.px(k * MARKER_SIZE + x, y, colour);
        }
      });
    });
  });
}

/** Marker shapes, for tests. */
export const MARKER_ROWS = MARKERS.map((m) => m.rows);
