// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Placeholder art for the town on the surface, in the same 3/4 view as the
// mine: grass and paths, timber houses with a roof colour and a sign per
// building, the rune stone, staked-out plots for buildings not built yet,
// and the headframe over the shaft.

import type { BakeContext } from "../engine/bake.ts";
import { Rng } from "../engine/rng.ts";

type Paint = (ctx: BakeContext, x: number, y: number) => void;

const r = (ctx: BakeContext, x: number, y: number, w: number, h: number, c: string): void => {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
};

export function paintGrass(ctx: BakeContext, w: number, h: number, seed: number): void {
  const rng = new Rng(seed);
  r(ctx, 0, 0, w, h, "#4f7a3a");
  for (let k = 0; k < (w * h) / 6; k++) {
    const c = ["#5c8a44", "#46703a", "#5a8240", "#3f6634"][rng.int(4)] ?? "#4f7a3a";
    r(ctx, rng.int(w), rng.int(h), 1, rng.chance(0.3) ? 2 : 1, c);
  }
  for (let k = 0; k < (w * h) / 900; k++) {
    // Little flowers.
    r(ctx, rng.int(w), rng.int(h), 1, 1, ["#e8d86a", "#e89ab0", "#ffffff"][rng.int(3)] ?? "#fff");
  }
}

/** A dirt path from (x0, y0) to (x1, y1), 6 px wide, along x then y. */
export function paintPath(ctx: BakeContext, x0: number, y0: number, x1: number, y1: number): void {
  const along = (x: number, y: number, w: number, h: number): void => {
    r(ctx, x, y, w, h, "#8a6e4a");
    r(ctx, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), "#9c7f56");
  };
  along(Math.min(x0, x1) - 3, y0 - 3, Math.abs(x1 - x0) + 6, 6);
  along(x1 - 3, Math.min(y0, y1) - 3, 6, Math.abs(y1 - y0) + 6);
}

/** A tree whose trunk stands at (x, y). */
export const paintTree: Paint = (ctx, x, y) => {
  r(ctx, x - 6, y - 1, 12, 2, "rgba(0,0,0,0.25)");
  r(ctx, x - 1, y - 6, 3, 6, "#5e4524");
  r(ctx, x - 6, y - 17, 12, 11, "#2f5a2a");
  r(ctx, x - 5, y - 19, 10, 2, "#2f5a2a");
  r(ctx, x - 4, y - 17, 6, 4, "#3f7034");
  r(ctx, x - 3, y - 18, 3, 1, "#4f8440");
};

export interface HouseStyle {
  readonly roof: string;
  readonly roofDark: string;
  readonly sign: (ctx: BakeContext, x: number, y: number) => void;
  readonly chimney?: boolean;
}

/** A 40 x 40 timber house; (x, y) is the top-left of its 40 x 40 box. */
export function paintHouse(ctx: BakeContext, x: number, y: number, style: HouseStyle): void {
  // Shadow, walls with timber framing, door and windows.
  r(ctx, x + 2, y + 38, 38, 2, "rgba(0,0,0,0.25)");
  r(ctx, x + 3, y + 18, 34, 20, "#1e130c");
  r(ctx, x + 4, y + 19, 32, 18, "#d6bc8c");
  for (const fx of [4, 14, 25, 35]) r(ctx, x + fx, y + 19, 1, 18, "#6a4a28");
  r(ctx, x + 4, y + 27, 32, 1, "#6a4a28");
  r(ctx, x + 16, y + 26, 8, 11, "#1e130c");
  r(ctx, x + 17, y + 27, 6, 10, "#7a5a32");
  r(ctx, x + 21, y + 32, 1, 1, "#e8c25a");
  for (const wx of [7, 28]) {
    r(ctx, x + wx, y + 22, 5, 4, "#1e130c");
    r(ctx, x + wx + 1, y + 23, 3, 2, "#f0d890");
  }
  // Roof: a gable seen from the front, darker eaves.
  for (let row = 0; row < 16; row++) {
    const inset = Math.max(0, 15 - row) >> 1;
    r(ctx, x + 1 + inset, y + 3 + row, 38 - 2 * inset, 1, row % 4 === 3 ? style.roofDark : style.roof);
  }
  r(ctx, x, y + 18, 40, 2, style.roofDark);
  r(ctx, x + 8, y + 2, 24, 1, "#1e130c");
  if (style.chimney) {
    r(ctx, x + 29, y - 2, 5, 9, "#5a5060");
    r(ctx, x + 29, y - 2, 5, 1, "#1e130c");
  }
  style.sign(ctx, x + 20, y + 10);
}

/** Signs, centred at (x, y) on the roof. */
export const SIGNS: Readonly<Record<string, (ctx: BakeContext, x: number, y: number) => void>> = {
  hall: (ctx, x, y) => {
    // A banner with a crown.
    r(ctx, x - 4, y - 4, 8, 9, "#e8c25a");
    r(ctx, x - 3, y - 3, 6, 7, "#7a2e2a");
    r(ctx, x - 2, y - 1, 5, 2, "#e8c25a");
    r(ctx, x - 2, y - 2, 1, 1, "#e8c25a");
    r(ctx, x, y - 2, 1, 1, "#e8c25a");
    r(ctx, x + 2, y - 2, 1, 1, "#e8c25a");
  },
  tavern: (ctx, x, y) => {
    // A mug of ale.
    r(ctx, x - 3, y - 3, 6, 7, "#e8e0d0");
    r(ctx, x - 2, y - 1, 4, 5, "#d9a040");
    r(ctx, x + 3, y - 1, 2, 3, "#e8e0d0");
    r(ctx, x - 3, y - 4, 6, 1, "#ffffff");
  },
  smelter: (ctx, x, y) => {
    // A flame.
    r(ctx, x - 2, y - 1, 5, 5, "#e07030");
    r(ctx, x - 1, y - 4, 3, 4, "#ffb040");
    r(ctx, x, y - 5, 1, 2, "#fff1a8");
    r(ctx, x - 1, y + 1, 3, 2, "#fff1a8");
  },
  smithy: (ctx, x, y) => {
    // An anvil.
    r(ctx, x - 4, y - 2, 9, 2, "#c9ccd4");
    r(ctx, x - 1, y, 3, 2, "#9a9ea8");
    r(ctx, x - 3, y + 2, 7, 2, "#7a7f8a");
    r(ctx, x + 4, y - 2, 2, 1, "#c9ccd4");
  },
};

export const HOUSE_STYLES: Readonly<Record<string, HouseStyle>> = {
  hall: { roof: "#8a3a32", roofDark: "#6a2a24", sign: SIGNS["hall"] ?? (() => {}) },
  tavern: { roof: "#9a7040", roofDark: "#7a5530", sign: SIGNS["tavern"] ?? (() => {}), chimney: true },
  smelter: { roof: "#5a5060", roofDark: "#433a4a", sign: SIGNS["smelter"] ?? (() => {}), chimney: true },
  smithy: { roof: "#3d5a8a", roofDark: "#2e456a", sign: SIGNS["smithy"] ?? (() => {}), chimney: true },
};

/** The rune stone: a standing stone with a glowing rune, in a 40 x 40 box. */
export const paintRuneStone: Paint = (ctx, x, y) => {
  r(ctx, x + 10, y + 37, 22, 3, "rgba(0,0,0,0.25)");
  r(ctx, x + 13, y + 6, 14, 32, "#1e130c");
  r(ctx, x + 14, y + 7, 12, 30, "#6b6070");
  r(ctx, x + 14, y + 7, 3, 30, "#857a8a");
  r(ctx, x + 23, y + 7, 3, 30, "#4f4558");
  r(ctx, x + 15, y + 5, 10, 2, "#1e130c");
  // The rune: a stave with two branches, glowing.
  r(ctx, x + 19, y + 12, 2, 16, "#7ff0e8");
  r(ctx, x + 16, y + 15, 2, 2, "#7ff0e8");
  r(ctx, x + 17, y + 17, 2, 2, "#7ff0e8");
  r(ctx, x + 21, y + 17, 2, 2, "#7ff0e8");
  r(ctx, x + 22, y + 15, 2, 2, "#7ff0e8");
  r(ctx, x + 19, y + 18, 2, 2, "#e8fffc");
};

/** A staked-out plot for a building not built yet, in a 40 x 40 box. */
export const paintPlot: Paint = (ctx, x, y) => {
  r(ctx, x + 4, y + 16, 32, 20, "#7a6040");
  r(ctx, x + 5, y + 17, 30, 18, "#8a6e4a");
  for (const [sx, sy] of [
    [4, 14],
    [35, 14],
    [4, 34],
    [35, 34],
  ] as const) {
    r(ctx, x + sx, y + sy, 2, 5, "#5e4524");
    r(ctx, x + sx, y + sy, 2, 1, "#b08850");
  }
  r(ctx, x + 6, y + 15, 29, 1, "#d9c08a");
  r(ctx, x + 6, y + 35, 29, 1, "#d9c08a");
};

/** The headframe over the mine shaft, in a 48 x 48 box. */
export const paintShaft: Paint = (ctx, x, y) => {
  r(ctx, x + 8, y + 28, 32, 18, "#1e130c");
  r(ctx, x + 10, y + 30, 28, 14, "#0b0810");
  r(ctx, x + 8, y + 28, 32, 2, "#8a6a3a");
  r(ctx, x + 8, y + 44, 32, 2, "#5e4524");
  // The A-frame and its wheel.
  for (let k = 0; k < 24; k++) {
    r(ctx, x + 10 + (k >> 1), y + 28 - k, 2, 1, "#6a4a28");
    r(ctx, x + 36 - (k >> 1), y + 28 - k, 2, 1, "#6a4a28");
  }
  r(ctx, x + 19, y + 2, 10, 8, "#1e130c");
  r(ctx, x + 20, y + 3, 8, 6, "#9a9ea8");
  r(ctx, x + 22, y + 5, 4, 2, "#1e130c");
  r(ctx, x + 23, y + 9, 1, 21, "#c9ccd4");
};

/** Gold pips for a building's level on a little plank; (x, y) is the plank's centre. */
export function paintLevel(ctx: BakeContext, x: number, y: number, level: number): void {
  if (level <= 0) return;
  const w = level * 4 + 2;
  r(ctx, x - (w >> 1), y - 3, w, 6, "#1e130c");
  r(ctx, x - (w >> 1) + 1, y - 2, w - 2, 4, "#8a6a3a");
  for (let k = 0; k < level; k++) r(ctx, x - (w >> 1) + 2 + k * 4, y - 1, 2, 2, "#f0c860");
}
