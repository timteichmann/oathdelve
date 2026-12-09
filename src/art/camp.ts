// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The camp around the mine shaft, in parts so creatures can walk in front
// of and behind them: the flat ground (the shaft opening, a fire ring,
// scuffed earth), the headframe over the shaft, the ballista's platform,
// supplies, the ballista itself in 16 directions, and campfire flames.
//
// Positions are in art pixels relative to the camp's centre; each part
// knows the row its foot stands on, for depth sorting.

import { bake, type BakeContext } from "../engine/bake.ts";
import { Painter, ramp, shade } from "./paint.ts";

export interface CampPart {
  readonly image: ImageBitmap;
  /** Top-left relative to the camp's centre. */
  readonly x: number;
  readonly y: number;
  /** Row of the part's foot relative to the camp's centre (for sorting). */
  readonly foot: number;
}

const WOOD = "#8a6238";
const STONE = "#6e6478";

function part(x: number, y: number, w: number, h: number, foot: number, paint: (p: Painter, ox: number, oy: number) => void): CampPart {
  // The painting gets the camp's centre inside the image.
  const image = bake(w, h, (ctx: BakeContext) => paint(new Painter(ctx), -x, -y));
  return { image, x, y, foot };
}

/** A plank lit on top, outlined. */
function beam(p: Painter, x: number, y: number, w: number, h: number): void {
  const wood = ramp(WOOD);
  p.rect(x - 1, y - 1, w + 2, h + 2, "#1e130c");
  p.rect(x, y, w, h, wood[2]);
  if (h >= 2) p.rect(x, y, w, 1, wood[3]);
  if (w >= 2) p.rect(x, y, 1, h, wood[3]);
  if (h >= 3) p.rect(x, y + h - 1, w, 1, wood[1]);
  if (w >= 3 && h > w) p.rect(x + w - 1, y, 1, h, wood[1]);
}

export function bakeCamp(): { ground: CampPart; parts: CampPart[] } {
  const wood = ramp(WOOD);
  const stone = ramp(STONE);

  const ground = part(-30, -26, 60, 46, -100, (p, cx, cy) => {
    // Trodden earth around the camp.
    p.ellipse(cx, cy - 2, 26, 15, "rgba(60, 44, 40, 0.35)");
    p.ellipse(cx, cy - 2, 20, 11, "rgba(70, 52, 44, 0.3)");
    // The shaft: a timber collar, the far wall going down into black.
    const sx = cx - 12;
    const sy = cy - 22;
    p.rect(sx - 2, sy - 2, 28, 18, "#1e130c");
    p.rect(sx - 1, sy - 1, 26, 16, wood[2]);
    p.rect(sx - 1, sy - 1, 26, 1, wood[3]);
    for (let x = 3; x < 26; x += 5) p.rect(sx - 1 + x, sy - 1, 1, 16, wood[1]);
    p.rect(sx + 2, sy + 2, 20, 10, "#07050a");
    p.rect(sx + 2, sy + 2, 20, 1, "#3a2a20");
    p.rect(sx + 2, sy + 3, 20, 1, "#2a1e18");
    p.rect(sx + 2, sy + 4, 20, 1, "#160f12");
    // A ladder down the far wall.
    p.rect(sx + 9, sy + 2, 1, 8, wood[1]);
    p.rect(sx + 14, sy + 2, 1, 8, wood[1]);
    for (let y = 3; y < 10; y += 2) p.rect(sx + 9, sy + y, 6, 1, shade(wood[1], -0.3 + y * 0.05));
    // The near rim, a little brighter.
    p.rect(sx - 1, sy + 13, 26, 2, wood[1]);
    // The fire ring.
    const fx = cx - 19;
    const fy = cy + 9;
    p.ellipse(fx, fy, 5, 3, "#1a1214");
    p.ellipse(fx, fy, 3, 1, "#3a2018");
    for (const [dx, dy] of [[-5, 0], [-4, -2], [-1, -3], [2, -3], [5, 0], [4, 2], [0, 3], [-3, 2]] as const) {
      p.rect(fx + dx - 1, fy + dy - 1, 2, 2, stone[1]);
      p.px(fx + dx - 1, fy + dy - 1, stone[3]);
    }
    // Logs in the fire.
    p.line(fx - 3, fy + 1, fx + 3, fy - 1, "#3a2414");
    p.line(fx - 3, fy - 1, fx + 3, fy + 1, "#4a3020");
  });

  const headframe = part(-16, -46, 32, 34, -9, (p, cx, cy) => {
    // Two leaning legs a side, a crossbeam, the wheel and its rope.
    const top = cy - 42;
    p.line(cx - 14, cy - 10, cx - 9, top + 2, "#1e130c");
    p.line(cx - 13, cy - 10, cx - 8, top + 2, wood[2]);
    p.line(cx - 12, cy - 10, cx - 7, top + 2, wood[1]);
    p.line(cx + 13, cy - 10, cx + 8, top + 2, "#1e130c");
    p.line(cx + 12, cy - 10, cx + 7, top + 2, wood[2]);
    p.line(cx + 11, cy - 10, cx + 6, top + 2, wood[1]);
    beam(p, cx - 11, top + 1, 22, 2);
    beam(p, cx - 11, cy - 22, 22, 1);
    // The wheel.
    p.ellipse(cx, top - 1, 4, 4, "#1e130c");
    p.ellipse(cx, top - 1, 3, 3, "#6a6e78");
    p.ellipse(cx, top - 1, 1, 1, "#2a2a30");
    p.px(cx - 2, top - 3, "#c9ccd4");
    p.rect(cx + 3, top - 1, 1, 30, "#c8b890");
    // A lantern hanging from the beam.
    p.rect(cx - 8, top + 4, 1, 3, "#2a2a30");
    p.rect(cx - 9, top + 7, 3, 4, "#1e130c");
    p.rect(cx - 8, top + 8, 1, 2, "#ffd86a");
  });

  return { ground, parts: [headframe, supplies(wood)] };
}

/** A ballista's platform, relative to the ballista's pivot. */
export function bakePlatform(): CampPart {
  const wood = ramp(WOOD);
  const stone = ramp(STONE);
  return part(-11, -6, 22, 20, 12, (p, cx, cy) => {
    // A squat stone block, its top in light, the front face in shade.
    p.rect(cx - 10, cy - 5, 20, 18, "#140e18");
    p.rect(cx - 9, cy - 4, 18, 9, stone[2]);
    p.rect(cx - 9, cy - 4, 18, 1, stone[4]);
    p.rect(cx - 9, cy - 4, 1, 9, stone[3]);
    p.rect(cx - 9, cy + 5, 18, 7, stone[1]);
    p.rect(cx - 9, cy + 5, 18, 1, stone[3]);
    // Mortar lines on the face.
    for (let x = -6; x < 9; x += 6) p.rect(cx + x, cy + 6, 1, 3, stone[0]);
    p.rect(cx - 9, cy + 9, 18, 1, stone[0]);
    for (let x = -9; x < 9; x += 6) p.rect(cx + x, cy + 10, 1, 2, stone[0]);
    p.rect(cx - 9, cy + 11, 18, 1, stone[0]);
    // The turntable.
    p.ellipse(cx, cy, 5, 3, wood[1]);
    p.ellipse(cx, cy - 1, 4, 2, wood[2]);
  });
}

function supplies(wood: ReturnType<typeof ramp>): CampPart {
  return part(10, -4, 18, 18, 13, (p, cx, cy) => {
    // A crate and a barrel.
    const x = cx + 12;
    const y = cy - 1;
    p.rect(x - 1, y - 1, 10, 10, "#1e130c");
    p.rect(x, y, 8, 3, wood[3]);
    p.rect(x, y + 3, 8, 5, wood[2]);
    p.line(x, y + 3, x + 7, y + 7, wood[1]);
    p.rect(x, y + 3, 8, 1, wood[1]);
    const bx = cx + 22;
    const by = cy + 6;
    p.rect(bx - 3, by - 2, 7, 9, "#1e130c");
    p.rect(bx - 2, by - 1, 5, 7, wood[2]);
    p.ellipse(bx, by - 1, 2, 1, wood[3]);
    p.rect(bx - 2, by + 1, 5, 1, "#6a6e78");
    p.rect(bx - 2, by + 4, 5, 1, "#6a6e78");
    p.rect(bx + 2, by, 1, 6, wood[1]);
  });
}

export const BALLISTA_DIRECTIONS = 16;
export const BALLISTA_SIZE = 24;

/**
 * The ballista, turned to each of 16 directions (0 = right, counting
 * clockwise), loaded and unloaded: index = direction * 2 + (loaded ? 1 : 0).
 */
export function bakeBallista(): ImageBitmap[] {
  const images: ImageBitmap[] = [];
  const wood = ramp(WOOD);
  const c = BALLISTA_SIZE / 2;
  for (let d = 0; d < BALLISTA_DIRECTIONS; d++) {
    const angle = (d / BALLISTA_DIRECTIONS) * Math.PI * 2;
    const dx = Math.cos(angle);
    // Seen from above at an angle, depth is squashed a little.
    const dy = Math.sin(angle) * 0.75;
    for (const loaded of [false, true]) {
      images.push(
        bake(BALLISTA_SIZE, BALLISTA_SIZE, (ctx) => {
          const p = new Painter(ctx);
          const at = (along: number, across: number): [number, number] => [c + dx * along - dy * across, c + dy * along + dx * across];
          // The stock with its outline.
          const [bx, by] = at(-5, 0);
          const [fx, fy] = at(6, 0);
          for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) p.line(bx + ox, by + oy, fx + ox, fy + oy, "#1e130c");
          p.line(bx, by, fx, fy, wood[2]);
          // The bow arms, swept back.
          const [l1x, l1y] = at(3, -7);
          const [r1x, r1y] = at(3, 7);
          const [mx, my] = at(5, 0);
          for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
            p.line(mx + ox, my + oy, l1x + ox, l1y + oy, "#1e130c");
            p.line(mx + ox, my + oy, r1x + ox, r1y + oy, "#1e130c");
          }
          p.line(mx, my, l1x, l1y, wood[3]);
          p.line(mx, my, r1x, r1y, wood[3]);
          // The string, drawn back when loaded.
          const [sx, sy] = at(loaded ? -3 : 2, 0);
          p.line(l1x, l1y, sx, sy, "#e8dcc0");
          p.line(r1x, r1y, sx, sy, "#e8dcc0");
          if (loaded) {
            const [tx, ty] = at(8, 0);
            p.line(sx, sy, tx, ty, "#c9ccd4");
            p.px(Math.round(tx), Math.round(ty), "#ffffff");
          }
          // The pivot.
          p.rect(c - 1, c - 1, 2, 2, "#3a3a44");
        }),
      );
    }
  }
  return images;
}

export const FIRE_FRAMES = 4;

/** Campfire flames, 4 frames of 10 x 12, side by side; the base at the bottom centre. */
export function bakeFire(): ImageBitmap {
  return bake(10 * FIRE_FRAMES, 12, (ctx) => {
    const p = new Painter(ctx);
    const shapes: readonly (readonly number[])[] = [
      [2, 3, 4, 3, 3, 2, 2, 1, 1, 0],
      [3, 4, 3, 3, 2, 2, 1, 1, 0, 0],
      [2, 3, 4, 4, 3, 2, 1, 1, 1, 0],
      [3, 3, 4, 3, 2, 2, 2, 1, 0, 0],
    ];
    shapes.forEach((halfWidths, f) => {
      const ox = f * 10 + 5;
      halfWidths.forEach((half, row) => {
        const y = 11 - row;
        const sway = row > 5 ? ((f + row) % 3) - 1 : 0;
        if (half <= 0) return;
        p.rect(ox - half + sway, y, half * 2, 1, row < 3 ? "#e8602a" : "#ff9a3a");
        if (half > 1) p.rect(ox - half + 1 + sway, y, half * 2 - 2, 1, row < 6 ? "#ffd060" : "#ffb040");
        if (half > 2 && row < 4) p.rect(ox - 1 + sway, y, 2, 1, "#fff4c8");
      });
      if (f % 2 === 0) p.px(ox + 2, 1 + f, "#ffb040");
    });
  });
}

/** Where the fire burns, relative to the camp's centre. */
export const FIRE_AT: readonly [number, number] = [-19, 9];
