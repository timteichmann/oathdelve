// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The dwarves' town at the foot of the mountain, painted in code. It grows
// in stages (townStage) from a run-down camp in the ruins of an older town
// to a proud dwarven city, and every building level shows. The
// cliff with the hall carved into it and a waterfall, grass, cobbled roads
// and a plaza with a well, stone houses seen from the front with their
// right side and sloped roof showing (a 3/4 view with some depth), a
// round smelting tower, a ring of standing stones, and the headframe over
// the shaft. The sun is low in the west: shadows fall to the east.
//
// paintTown() bakes everything that stands still; townLights() and
// townChimneys() say where the scene adds flickering light and smoke.
// Things that stand up from the ground (houses, trees, lamps, the well,
// the gate, the headframe, ruins) can be handed out one by one with their
// foot line, so the scene can draw them in depth order with the folk who
// walk among them.

import type { BakeContext } from "../engine/bake.ts";
import { Rng } from "../engine/rng.ts";
import type { BuildingId } from "../core/progress.ts";
import { forPolygon, hash01, Painter, ramp, shade } from "./paint.ts";

export const TOWN_W = 192;
export const TOWN_H = 448;

/** The tappable box of each building and of the shaft. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const BOXES: Readonly<Record<BuildingId | "shaft", Box>> = {
  hall: { x: 52, y: 40, w: 88, h: 66 },
  tavern: { x: 6, y: 120, w: 56, h: 62 },
  smithy: { x: 132, y: 120, w: 56, h: 62 },
  smelter: { x: 8, y: 206, w: 52, h: 66 },
  runestone: { x: 132, y: 214, w: 54, h: 58 },
  shaft: { x: 66, y: 330, w: 60, h: 70 },
};

const CLIFF_TOP = 46;
const CLIFF_FOOT = 106;
const ROAD_X = 96;
const ROAD_HALF = 7;
const CROSS_1 = 186;
const CROSS_2 = 278;
const PLAZA: readonly [number, number, number] = [96, 232, 22];
const SHAFT_TOP = 352;

export type LightKind = "window" | "fire" | "forge" | "rune" | "lamp";
export interface TownLight {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly kind: LightKind;
}

/** Where the scene's villagers walk: points and the roads between them. */
export const PATH_POINTS: readonly (readonly [number, number])[] = [
  [96, 112], // 0 hall door
  [96, CROSS_1], // 1
  [34, CROSS_1 - 1], // 2 tavern door
  [160, CROSS_1 - 1], // 3 smithy door
  [96, PLAZA[1] - PLAZA[2] + 2], // 4 plaza top
  [78, PLAZA[1] + 6], // 5 plaza left
  [114, PLAZA[1] + 6], // 6 plaza right
  [96, CROSS_2], // 7
  [34, CROSS_2 - 1], // 8 smelter
  [158, CROSS_2 - 1], // 9 rune stones
  [96, SHAFT_TOP + 6], // 10 shaft
];
export const PATH_LINKS: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [1, 3], [1, 4], [4, 5], [4, 6], [5, 7], [6, 7], [7, 8], [7, 9], [7, 10],
];

const OUTLINE = "#1a1220";
const GRASS = "#5a8a3e";
const COBBLE = "#9a8c7a";
const STONE = "#8a8494";
const CLIFF = "#6a6478";
const SLATE = "#4a5470";
const WOOD = "#8a6238";
const GOLD = "#e8c25a";
const WINDOW = "#ffd27a";

type P = Painter;

/**
 * The town's stages, from a run-down camp in the ruins to a proud dwarven
 * city, and the score (twice the hall's level plus every other building's)
 * from which each begins.
 */
export const TOWN_STAGES = ["ruin", "hamlet", "village", "town", "stronghold", "city"] as const;
export const STAGE_SCORES: readonly number[] = [0, 6, 12, 20, 30, 40];

/** How far the town has come (0 = ruin camp … 5 = dwarven city). */
export function townStage(levels: Readonly<Record<BuildingId, number>>): number {
  const score = 2 * levels.hall + levels.smithy + levels.smelter + levels.tavern + levels.runestone;
  let stage = 0;
  while (stage + 1 < STAGE_SCORES.length && score >= (STAGE_SCORES[stage + 1] ?? Infinity)) stage++;
  return stage;
}

/** Dwarves about the town at a stage (and one more per tavern level). */
export function townFolk(levels: Readonly<Record<BuildingId, number>>): number {
  return ([3, 5, 8, 11, 14, 18][townStage(levels)] ?? 3) + levels.tavern;
}

/**
 * Receives one thing standing up from the ground: the y of its foot (where
 * it meets the ground; nearer things have larger ones) and how to paint it.
 */
export type Stand = (foot: number, paint: (p: Painter) => void) => void;

/**
 * Paints the whole town for the given building levels (at their stage,
 * unless one is given). Every part draws from its own random stream, so
 * upgrading one building never moves a tree or a stone anywhere else.
 * With `stand`, things standing up are handed to it (in painting order)
 * instead of being painted onto the ground.
 */
export function paintTown(ctx: BakeContext, levels: Readonly<Record<BuildingId, number>>, stage = townStage(levels), stand?: Stand): void {
  const p = new Painter(ctx);
  const up: Stand = stand ?? ((_, paint) => paint(p));
  grass(p, new Rng(7));
  roads(p, new Rng(8), stage);
  cliff(p, new Rng(9), levels.hall, stage);
  pool(p);
  scatter(p, new Rng(10), stage);
  ruins(up, stage);
  // Back to front, so nearer things overlap farther ones.
  building(up, "tavern", levels.tavern, new Rng(21));
  building(up, "smithy", levels.smithy, new Rng(22));
  if (stage >= 4) up(PLAZA[1] + 7, (q) => fountain(q, stage));
  else up(PLAZA[1] + 5, (q) => well(q, stage));
  building(up, "smelter", levels.smelter, new Rng(23));
  building(up, "runestone", levels.runestone, new Rng(24));
  shaft(p, up, new Rng(12));
  if (stage >= 4) up(GATE_Y + 1, (q) => gate(q, stage));
  trees(up, new Rng(13), stage);
}

// --- Ground -----------------------------------------------------------------

function grass(p: P, rng: Rng): void {
  const g = ramp(GRASS);
  p.rect(0, 0, TOWN_W, TOWN_H, GRASS);
  // Patches of lighter and darker grass, then blades and flowers.
  for (let k = 0; k < 70; k++) {
    const x = rng.int(TOWN_W);
    const y = CLIFF_FOOT + rng.int(TOWN_H - CLIFF_FOOT);
    p.ellipse(x, y, 6 + rng.int(10), 3 + rng.int(5), rng.chance(0.5) ? shade(GRASS, -0.08) : shade(GRASS, 0.06));
  }
  for (let k = 0; k < 1400; k++) {
    const x = rng.int(TOWN_W);
    const y = CLIFF_FOOT + rng.int(TOWN_H - CLIFF_FOOT);
    const c = [g[1], g[3], shade(GRASS, -0.12), shade(GRASS, 0.12)][rng.int(4)] ?? GRASS;
    p.px(x, y, c);
    if (rng.chance(0.3)) {
      // A tuft: two blades.
      p.px(x - 1, y - 1, g[3]);
      p.px(x + 1, y - 1, g[3]);
      p.px(x, y, g[1]);
    }
  }
  for (let k = 0; k < 60; k++) {
    const x = rng.int(TOWN_W);
    const y = CLIFF_FOOT + 6 + rng.int(TOWN_H - CLIFF_FOOT - 6);
    const c = ["#f0e070", "#f0a0c0", "#ffffff", "#a0c0ff"][rng.int(4)] ?? "#fff";
    p.px(x, y, c);
    p.px(x, y + 1, g[1]);
  }
}

function cobbles(p: P, x: number, y: number, w: number, h: number, rng: Rng): void {
  const c = ramp(COBBLE);
  p.rect(x, y, w, h, c[0]);
  for (let j = 0; j < h; j += 3) {
    const offset = (j / 3) % 2 === 0 ? 0 : 2;
    for (let i = -offset; i < w; i += 4) {
      const sx = x + i + rng.int(2);
      const sy = y + j;
      const cw = Math.min(3, x + w - sx);
      const left = Math.max(sx, x);
      if (cw <= 0) continue;
      p.rect(left, sy, cw - (left - sx), 2, rng.chance(0.3) ? c[1] : c[2]);
      p.px(left, sy, c[3]);
    }
  }
}

/** A trodden dirt track with ruts and grass growing through. */
function dirt(p: P, x: number, y: number, w: number, h: number, rng: Rng): void {
  p.rect(x, y, w, h, "#7a6044");
  for (let k = 0; k < (w * h) / 6; k++) p.px(x + rng.int(w), y + rng.int(h), rng.chance(0.5) ? "#6a5038" : "#8a6e4e");
  for (let k = 0; k < (w * h) / 40; k++) {
    const gx = x + rng.int(w);
    const gy = y + rng.int(h);
    p.px(gx, gy, GRASS);
    p.px(gx + 1, gy - 1, shade(GRASS, 0.12));
  }
}

function roads(p: P, rng: Rng, stage: number): void {
  const c = ramp(COBBLE);
  // Cobbles from the hamlet on (the main road first), dirt tracks before.
  const edge = (x: number, y: number, w: number, h: number, paved: boolean): void => {
    p.rect(x - 1, y - 1, w + 2, h + 2, "rgba(30, 20, 20, 0.25)");
    if (paved) cobbles(p, x, y, w, h, rng);
    else dirt(p, x, y, w, h, rng);
    // A stronghold's roads get dressed curbstones.
    if (paved && stage >= 4) {
      const k = ramp(STONE);
      if (w > h) {
        p.rect(x, y - 1, w, 1, k[3]);
        p.rect(x, y + h, w, 1, k[1]);
      } else {
        p.rect(x - 1, y, 1, h, k[3]);
        p.rect(x + w, y, 1, h, k[1]);
      }
    }
  };
  edge(ROAD_X - ROAD_HALF, CLIFF_FOOT - 2, ROAD_HALF * 2, SHAFT_TOP - CLIFF_FOOT + 12, stage >= 1);
  edge(28, CROSS_1 - 4, 136, 9, stage >= 2);
  edge(28, CROSS_2 - 4, 136, 9, stage >= 2);
  const [px, py, r] = PLAZA;
  if (stage === 0) {
    // No plaza yet: a muddy clearing round the old well.
    p.ellipse(px, py, r, Math.round(r * 0.7), "#7a6044");
    p.ellipse(px - 3, py - 2, r - 6, Math.round((r - 6) * 0.7), "#6a5038");
    return;
  }
  // The plaza: a round of cobbles with a ring of larger flags.
  p.ellipse(px, py, r + 2, Math.round((r + 2) * 0.7), "rgba(30, 20, 20, 0.25)");
  p.ellipse(px, py, r + 1, Math.round((r + 1) * 0.7), c[1]);
  forPolygonEllipse(px, py, r, Math.round(r * 0.7), (x, y, w) => {
    for (let i = 0; i < w; i++) {
      const gx = x + i;
      const ring = Math.floor(Math.hypot(gx - px, (y - py) / 0.7) / 3);
      const tone = (ring + Math.floor(Math.atan2(y - py, gx - px) * 4)) % 3;
      p.px(gx, y, tone === 0 ? c[1] : tone === 1 ? c[2] : c[3]);
    }
  });
  // A city sets a ring of gold into its plaza.
  if (stage >= 5) {
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      p.px(Math.round(px + Math.cos(a) * (r - 2)), Math.round(py + Math.sin(a) * (r - 2) * 0.7), GOLD);
    }
  }
}

function forPolygonEllipse(cx: number, cy: number, rx: number, ry: number, span: (x: number, y: number, w: number) => void): void {
  const points: [number, number][] = [];
  for (let k = 0; k < 24; k++) points.push([cx + Math.cos((k / 24) * Math.PI * 2) * rx, cy + Math.sin((k / 24) * Math.PI * 2) * ry]);
  forPolygon(points, span);
}

// --- The mountain -------------------------------------------------------------

function cliff(p: P, rng: Rng, hallLevel: number, stage: number): void {
  const c = ramp(CLIFF);
  // The rock above: boulders lit from the west, pines and snow here and there.
  p.rect(0, 0, TOWN_W, CLIFF_TOP + 2, c[1]);
  for (let k = 0; k < 120; k++) {
    const x = rng.int(TOWN_W);
    const y = rng.int(CLIFF_TOP);
    const rx = 3 + rng.int(6);
    const ry = 2 + rng.int(3);
    p.ellipse(x, y, rx, ry, c[0]);
    p.ellipse(x - 1, y - 1, rx - 1, ry - 1, rng.chance(0.5) ? c[1] : shade(CLIFF, -0.15));
    p.rect(x - rx + 2, y - ry, Math.max(1, rx - 2), 1, c[2]);
  }
  // Mountain pines along the top.
  for (let k = 0; k < 9; k++) {
    const x = 8 + k * 22 + rng.int(10);
    if (x > 50 && x < 142) continue;
    pine(p, x, 18 + rng.int(20), 0);
  }
  // The face: tall, with strata and cracks, a lit rim on top and dark foot.
  const top = CLIFF_TOP;
  p.rect(0, top, TOWN_W, CLIFF_FOOT - top, c[2]);
  for (let y = top + 4; y < CLIFF_FOOT - 2; y += 5 + rng.int(4)) {
    for (let x = 0; x < TOWN_W; x++) if (rng.chance(0.8)) p.px(x, y + (hash01(x >> 3, y, 3) > 0.5 ? 1 : 0), c[1]);
  }
  for (let x = 0; x < TOWN_W; x += 4 + rng.int(6)) {
    const y = top + 3 + rng.int(20);
    p.line(x, y, x + rng.int(3) - 1, y + 6 + rng.int(14), c[0]);
  }
  // Left half catches the low sun; columns of light and shade.
  for (let x = 0; x < TOWN_W; x += 9 + rng.int(6)) {
    p.rect(x, top + 2, 2, CLIFF_FOOT - top - 6, c[3]);
    p.rect(x + 2, top + 2, 1, CLIFF_FOOT - top - 6, c[1]);
  }
  p.rect(0, top, TOWN_W, 1, c[4]);
  p.rect(0, top + 1, TOWN_W, 1, c[3]);
  p.rect(0, CLIFF_FOOT - 4, TOWN_W, 2, c[1]);
  p.rect(0, CLIFF_FOOT - 2, TOWN_W, 2, c[0]);
  // Rubble at the foot and its shadow on the grass.
  p.rect(0, CLIFF_FOOT, TOWN_W, 4, "rgba(20, 12, 30, 0.35)");
  p.rect(0, CLIFF_FOOT + 4, TOWN_W, 3, "rgba(20, 12, 30, 0.15)");
  for (let k = 0; k < 30; k++) {
    const x = rng.int(TOWN_W);
    if (Math.abs(x - ROAD_X) < 14) continue;
    boulder(p, x, CLIFF_FOOT + 1 + rng.int(4), 1 + rng.int(3));
  }
  // The waterfall from a notch in the rim down into the pool.
  p.rect(18, top - 2, 14, CLIFF_FOOT - top + 6, "#3a6a9a");
  for (let x = 18; x < 32; x++) {
    const tone = (x * 7) % 5;
    p.rect(x, top - 2, 1, CLIFF_FOOT - top + 6, tone === 0 ? "#c8e8ff" : tone < 3 ? "#5a9ad0" : "#4a7ab0");
  }
  p.rect(17, top - 3, 16, 2, "#e8f4ff");

  for (const [x, y] of cliffHomes(stage)) cliffHome(p, x, y);
  hall(p, hallLevel);
}

/** Homes carved into the cliff face: from the town stage on, more as it grows. */
const CLIFF_HOMES: readonly (readonly [number, number])[] = [
  [156, 70], [44, 74], [176, 84], [142, 88], [168, 58], [8, 84], [40, 94], [186, 66],
];

function cliffHomes(stage: number): readonly (readonly [number, number])[] {
  return CLIFF_HOMES.slice(0, [0, 0, 0, 2, 4, 8][stage] ?? 0);
}

/** A dwelling cut into the rock: an arched doorway, a lit window and a ledge. */
function cliffHome(p: P, x: number, y: number): void {
  const s = ramp(STONE);
  p.rect(x - 5, y - 10, 11, 12, OUTLINE);
  p.rect(x - 4, y - 9, 9, 11, shade(CLIFF, -0.45));
  p.rect(x - 3, y - 10, 7, 1, OUTLINE);
  p.rect(x - 2, y - 4, 4, 6, "#3a2414");
  p.px(x + 1, y - 1, GOLD);
  p.rect(x - 3, y - 8, 2, 2, WINDOW);
  p.rect(x + 2, y - 8, 2, 2, WINDOW);
  p.rect(x - 6, y + 2, 13, 2, s[3]);
  p.rect(x - 6, y + 3, 13, 1, s[1]);
}

/**
 * The hall, carved into the cliff, and how it grows: at level 1 the old
 * hall is a boarded-up ruin; then it is cleared, gains columns, gold,
 * banners, statues, carved windows, a golden door, a gallery, a glowing
 * rune and at last the great banners down the cliff.
 */
function hall(p: P, level: number): void {
  const b = BOXES.hall;
  const cx = b.x + b.w / 2;
  const foot = CLIFF_FOOT;
  const s = ramp(STONE);
  if (level === 0) {
    // Only marked out on the rock: chalk lines and a scaffold.
    p.rect(cx - 20, foot - 40, 40, 1, "#e8e0d0");
    p.rect(cx - 20, foot - 40, 1, 38, "#e8e0d0");
    p.rect(cx + 19, foot - 40, 1, 38, "#e8e0d0");
    scaffold(p, cx - 24, foot - 2, 48, 30);
    return;
  }
  // A recess cut into the face, in shade.
  p.rect(cx - 34, foot - 52, 68, 50, shade(CLIFF, -0.35));
  p.rect(cx - 34, foot - 52, 68, 2, shade(CLIFF, -0.5));
  // Carved windows either side, lit (level 6 on).
  if (level >= 6) {
    for (const dx of [-30, 26]) {
      for (const dy of [-46, -34]) {
        p.rect(cx + dx - 1, foot + dy - 1, 6, 8, OUTLINE);
        p.rect(cx + dx, foot + dy, 4, 6, WINDOW);
        p.rect(cx + dx, foot + dy, 4, 1, "#fff1c8");
      }
    }
  }
  // The pediment: a stepped triangle of dressed stone with gold edging.
  const pedTop = foot - 58;
  for (let row = 0; row < 12; row++) {
    const half = 8 + row * 3;
    p.rect(cx - half, pedTop + row, half * 2, 1, row % 4 === 0 ? s[3] : s[2]);
  }
  p.rect(cx - 44, pedTop + 12, 88, 3, s[1]);
  p.rect(cx - 44, pedTop + 12, 88, 1, s[4]);
  if (level >= 3) p.rect(cx - 44, pedTop + 15, 88, 1, GOLD);
  // A rune in the pediment, glowing at level 9.
  const rune = level >= 9 ? "#7ff0e8" : GOLD;
  if (level >= 9) p.ellipse(cx, pedTop + 7, 6, 5, "rgba(127, 240, 232, 0.35)");
  p.rect(cx, pedTop + 3, 1, 8, rune);
  p.line(cx - 3, pedTop + 5, cx, pedTop + 8, rune);
  p.line(cx + 3, pedTop + 5, cx, pedTop + 8, rune);
  // A crown of gold over the pediment at the very top.
  if (level >= 10) {
    p.rect(cx - 6, pedTop - 5, 13, 4, OUTLINE);
    p.rect(cx - 5, pedTop - 4, 11, 2, GOLD);
    for (const dx of [-5, 0, 5]) p.rect(cx + dx, pedTop - 7, 1, 3, GOLD);
  }
  if (level === 1) {
    // The old hall: a cracked pediment, one column left standing, a fallen
    // one in pieces, the door boarded up, rubble on the steps.
    p.line(cx - 20, pedTop + 6, cx - 12, pedTop + 14, OUTLINE);
    p.line(cx + 8, pedTop + 4, cx + 15, pedTop + 13, OUTLINE);
    p.rect(cx - 27, foot - 42, 6, 40, OUTLINE);
    p.rect(cx - 26, foot - 42, 4, 40, s[1]);
    p.rect(cx - 26, foot - 42, 1, 40, s[3]);
    for (let k = 0; k < 3; k++) {
      p.rect(cx + 12 + k * 7, foot - 5 + (k % 2), 6, 4, OUTLINE);
      p.rect(cx + 13 + k * 7, foot - 4 + (k % 2), 4, 2, s[2]);
    }
    p.rect(cx - 11, foot - 28, 22, 26, OUTLINE);
    p.rect(cx - 10, foot - 27, 20, 25, "#2a1a10");
    for (const [y, tilt] of [[-22, 2], [-14, -2], [-7, 1]] as const) {
      p.line(cx - 11, foot + y, cx + 10, foot + y + tilt, OUTLINE);
      p.line(cx - 11, foot + y + 1, cx + 10, foot + y + tilt + 1, "#8a6238");
      p.line(cx - 11, foot + y + 2, cx + 10, foot + y + tilt + 2, "#6a4628");
    }
    for (let k = 0; k < 7; k++) boulder(p, cx - 16 + k * 5, foot + 1 + (k % 3), 1 + (k % 2));
    return;
  }
  // Columns: lit left, shaded right, with capitals and bases.
  const columns = level >= 3 ? [-30, -18, 14, 26] : [-26, 20];
  for (const dx of columns) {
    const x = cx + dx;
    p.rect(x - 1, foot - 42, 6, 40, OUTLINE);
    p.rect(x, foot - 42, 4, 40, s[2]);
    p.rect(x, foot - 42, 1, 40, s[4]);
    p.rect(x + 3, foot - 42, 1, 40, s[1]);
    p.rect(x - 1, foot - 44, 6, 3, level >= 3 ? GOLD : s[3]);
    p.rect(x - 1, foot - 4, 6, 3, s[1]);
  }
  // A gallery over the door (level 8): a balustrade on brackets.
  if (level >= 8) {
    p.rect(cx - 16, foot - 34, 32, 3, OUTLINE);
    p.rect(cx - 15, foot - 34, 30, 2, s[3]);
    for (let x = cx - 14; x < cx + 15; x += 3) p.rect(x, foot - 38, 1, 4, s[2]);
    p.rect(cx - 15, foot - 39, 30, 1, s[4]);
  }
  // The great door: two leaves under a lintel, studded; of gold from level 7.
  const dw = 18;
  const dh = 26;
  const leaf = level >= 7 ? "#b8902a" : "#5a3a22";
  const lit = level >= 7 ? GOLD : "#6a4628";
  p.rect(cx - dw / 2 - 2, foot - dh - 4, dw + 4, dh + 4, OUTLINE);
  p.rect(cx - dw / 2 - 1, foot - dh - 3, dw + 2, 3, s[3]);
  p.rect(cx - dw / 2, foot - dh, dw, dh, leaf);
  p.rect(cx - dw / 2, foot - dh, dw / 2 - 1, dh, lit);
  p.rect(cx - 1, foot - dh, 2, dh, "#2a1a10");
  for (let y = foot - dh + 3; y < foot - 2; y += 6) {
    p.px(cx - 6, y, level >= 7 ? "#fff1a8" : GOLD);
    p.px(cx + 5, y, level >= 7 ? "#fff1a8" : GOLD);
  }
  p.rect(cx - 3, foot - 13, 2, 2, GOLD);
  p.rect(cx + 1, foot - 13, 2, 2, GOLD);
  // Steps down to the road.
  for (let k = 0; k < 3; k++) {
    p.rect(cx - 14 - k * 2, foot - 2 + k * 2, 28 + k * 4, 2, s[3 - k] ?? s[1]);
    p.rect(cx - 14 - k * 2, foot - 2 + k * 2 + 1, 28 + k * 4, 1, s[1]);
  }
  // Banners between the columns, more as the hall grows.
  const banner = (x: number, colour: string, long = 0): void => {
    const r = ramp(colour);
    const len = 18 + long;
    p.rect(x - 1, foot - 44, 8, 1, WOOD);
    p.rect(x, foot - 43, 6, len, r[2]);
    p.rect(x, foot - 43, 1, len, r[3]);
    p.rect(x + 5, foot - 43, 1, len, r[1]);
    p.px(x, foot - 43 + len, r[2]);
    p.px(x + 5, foot - 43 + len, r[2]);
    p.rect(x + 1, foot - 43 + len, 4, 1, r[2]);
    p.rect(x + 2, foot - 42 + len, 2, 1, r[2]);
    p.rect(x + 2, foot - 38, 2, 6, GOLD);
    p.rect(x + 1, foot - 36, 4, 1, GOLD);
  };
  banner(cx - 17, "#a8302a");
  banner(cx + 11, "#a8302a");
  if (level >= 4) {
    banner(cx - 44, "#2e5a9a", level >= 10 ? 22 : 0);
    banner(cx + 38, "#2e5a9a", level >= 10 ? 22 : 0);
  }
  // Statues of the founders flanking the steps (level 5 on).
  if (level >= 5) for (const dx of [-30, 30]) statue(p, cx + dx, foot + 8, level >= 10);
  // Braziers flanking the steps.
  for (const dx of [-20, 20]) brazier(p, cx + dx, foot + 4);
  plaque(p, cx + 32, foot + 10, level);
}

/** A stone dwarf with an axe on a plinth (gilded for a city). */
function statue(p: P, x: number, y: number, gilded: boolean): void {
  const s = ramp(gilded ? "#c8a040" : "#8a8494");
  p.ellipse(x + 3, y + 1, 5, 1, "rgba(20, 12, 40, 0.35)");
  p.rect(x - 4, y - 5, 9, 6, OUTLINE);
  p.rect(x - 3, y - 4, 7, 4, ramp(STONE)[2]);
  p.rect(x - 3, y - 4, 7, 1, ramp(STONE)[4]);
  p.rect(x - 3, y - 15, 7, 11, OUTLINE);
  p.rect(x - 2, y - 14, 5, 9, s[2]);
  p.rect(x - 2, y - 14, 1, 9, s[3]);
  p.rect(x - 2, y - 18, 5, 4, OUTLINE);
  p.rect(x - 1, y - 17, 3, 3, s[3]);
  p.rect(x - 2, y - 11, 5, 3, s[1]);
  p.rect(x + 3, y - 18, 1, 10, OUTLINE);
  p.rect(x + 3, y - 19, 3, 3, s[4]);
}

function brazier(p: P, x: number, y: number): void {
  p.rect(x - 1, y - 5, 2, 5, "#3a3440");
  p.rect(x - 3, y - 7, 6, 2, "#5a5460");
  p.rect(x - 3, y - 7, 6, 1, "#8a8494");
  p.rect(x - 2, y - 9, 4, 2, "#ffb040");
  p.px(x, y - 10, "#fff1a8");
  p.ellipse(x + 2, y, 3, 1, "rgba(20, 12, 30, 0.3)");
}

function pool(p: P): void {
  // The pool under the falls and a brook running off to the west.
  p.ellipse(25, CLIFF_FOOT + 9, 20, 8, OUTLINE);
  p.ellipse(25, CLIFF_FOOT + 9, 19, 7, "#2e5a88");
  p.ellipse(24, CLIFF_FOOT + 8, 15, 5, "#3a6a9a");
  p.rect(14, CLIFF_FOOT + 6, 6, 1, "#9ac8f0");
  p.rect(30, CLIFF_FOOT + 11, 5, 1, "#9ac8f0");
  p.rect(18, CLIFF_FOOT + 2, 14, 3, "#e8f4ff");
  p.rect(0, CLIFF_FOOT + 12, 8, 5, "#2e5a88");
  p.rect(0, CLIFF_FOOT + 13, 7, 3, "#3a6a9a");
  // Stones round the edge.
  for (const [x, y] of [[6, 110], [42, 112], [10, 118], [38, 118], [28, 120], [44, 107]] as const) boulder(p, x, y, 2);
}

// --- Buildings ------------------------------------------------------------------

interface House {
  /** Front-left corner of the base (on the ground) and front width. */
  readonly bx: number;
  readonly by: number;
  readonly w: number;
  readonly wall: number;
  /** How the building recedes: to the right and up. */
  readonly dx: number;
  readonly dy: number;
  readonly ridge: number;
  readonly walls: string;
  readonly roof: string;
  readonly timber?: boolean;
}

/** A house with its front, right side and front roof plane showing. Returns the ridge's right end. */
function house(p: P, h: House, rng: Rng): void {
  const { bx, by, w, wall, dx, dy, ridge } = h;
  const top = by - wall;
  // The shadow, cast east.
  p.poly(
    [
      [bx + w, by],
      [bx + w + dx, by + dy],
      [bx + w + dx + 14, by + dy + 4],
      [bx + w + 12, by + 4],
      [bx + 6, by + 4],
      [bx + 4, by],
    ],
    "rgba(20, 12, 40, 0.3)",
  );
  const wc = ramp(h.walls);
  // Right side wall and gable, in shade.
  p.poly([[bx + w, by], [bx + w + dx, by + dy], [bx + w + dx, top + dy], [bx + w, top]], OUTLINE);
  p.poly([[bx + w + 1, by - 1], [bx + w + dx - 1, by + dy], [bx + w + dx - 1, top + dy], [bx + w + 1, top]], wc[1]);
  const rx = bx + w + dx / 2;
  const ry = top + dy / 2 - ridge;
  p.poly([[bx + w, top], [bx + w + dx, top + dy], [rx, ry]], OUTLINE);
  p.poly([[bx + w + 1, top], [bx + w + dx - 1, top + dy], [rx, ry + 1]], wc[1]);
  // Courses of stone on the side.
  if (!h.timber) for (let y = top + 3; y < by; y += 3) p.line(bx + w + 1, y, bx + w + dx - 1, y + dy, wc[0]);
  // The front wall.
  p.rect(bx - 1, top - 1, w + 2, wall + 2, OUTLINE);
  p.rect(bx, top, w, wall, wc[2]);
  if (h.timber) {
    // Stone below, timber framing above.
    p.rect(bx, top + wall / 2, w, wall / 2, ramp(STONE)[2]);
    stones(p, bx, top + wall / 2, w, wall / 2, STONE, rng);
    for (let x = bx; x < bx + w; x += 7) p.rect(x, top, 1, wall / 2, "#5a3a22");
    p.rect(bx, top, w, 1, "#5a3a22");
    p.rect(bx, top + wall / 2 - 1, w, 1, "#5a3a22");
    for (let x = bx + 1; x + 6 <= bx + w; x += 7) p.line(x, top + wall / 2 - 2, x + 5, top + 1, "#6a4628");
  } else {
    stones(p, bx, top, w, wall, h.walls, rng);
  }
  p.rect(bx, top, 1, wall, wc[3]);
  // Ground contact.
  p.rect(bx, by - 1, w, 1, wc[0]);
  // The front roof plane, from the eave up to the ridge, with rows of slates.
  const rc = ramp(h.roof);
  const eaveL: [number, number] = [bx - 3, top + 2];
  const eaveR: [number, number] = [bx + w + 2, top + 2];
  const ridgeL: [number, number] = [bx + dx / 2 - 1, ry];
  const ridgeR: [number, number] = [rx + 1, ry];
  p.poly([[eaveL[0] - 1, eaveL[1] + 1], [eaveR[0] + 1, eaveR[1] + 1], [ridgeR[0] + 1, ridgeR[1] - 1], [ridgeL[0] - 1, ridgeL[1] - 1]], OUTLINE);
  p.poly([eaveL, eaveR, ridgeR, ridgeL], rc[2]);
  const rows = Math.max(2, Math.round((eaveL[1] - ry) / 3));
  for (let k = 1; k < rows; k++) {
    const t = k / rows;
    const y = Math.round(eaveL[1] + (ry - eaveL[1]) * t);
    const x0 = Math.round(eaveL[0] + (ridgeL[0] - eaveL[0]) * t);
    const x1 = Math.round(eaveR[0] + (ridgeR[0] - eaveR[0]) * t);
    p.rect(x0, y, x1 - x0, 1, rc[1]);
    // Staggered joints between the slates.
    for (let x = x0 + (k % 2) * 2; x < x1; x += 4) p.px(x, y + 1, rc[1]);
    p.rect(x0, y - 1, x1 - x0, 1, rc[3]);
  }
  // Lit left edge of the roof, the eave's shadow on the wall, the ridge.
  p.line(eaveL[0], eaveL[1], ridgeL[0], ridgeL[1], rc[4]);
  p.rect(eaveL[0], eaveL[1], eaveR[0] - eaveL[0], 1, rc[0]);
  p.rect(bx, top + 3, w, 1, "rgba(20, 12, 40, 0.35)");
  p.rect(ridgeL[0], ridgeL[1], ridgeR[0] - ridgeL[0], 1, rc[3]);
}

/** Courses of dressed stone over a wall. */
function stones(p: P, x: number, y: number, w: number, h: number, base: string, rng: Rng): void {
  const s = ramp(base);
  for (let j = 0; j < h; j += 3) {
    p.rect(x, y + j + 2, w, 1, s[1]);
    for (let i = (j / 3) % 2 === 0 ? 3 : 0; i < w; i += 6) p.rect(x + i, y + j, 1, 2, s[1]);
    if (rng.chance(0.6)) p.rect(x + rng.int(Math.max(1, w - 3)), y + j, 2, 1, s[3]);
  }
}

function door(p: P, x: number, y: number, w: number, h: number): void {
  p.rect(x - 1, y - h - 1, w + 2, h + 1, OUTLINE);
  p.rect(x, y - h, w, h, "#5a3a22");
  p.rect(x, y - h, 1, h, "#7a5232");
  for (let k = 2; k < w; k += 3) p.rect(x + k, y - h, 1, h, "#4a2e1a");
  p.px(x + w - 2, y - h / 2, GOLD);
  // A heavy lintel.
  p.rect(x - 2, y - h - 3, w + 4, 2, "#5a5460");
  p.rect(x - 2, y - h - 3, w + 4, 1, "#8a8494");
}

function window(p: P, x: number, y: number, w = 4, h = 5): void {
  p.rect(x - 1, y - 1, w + 2, h + 2, OUTLINE);
  p.rect(x, y, w, h, WINDOW);
  p.rect(x, y, w, 1, "#fff1c8");
  p.rect(x + (w >> 1), y, 1, h, "#5a3a22");
  p.rect(x - 1, y + h + 1, w + 2, 1, "#8a8494");
}

function chimney(p: P, x: number, y: number, h: number): void {
  const s = ramp(STONE);
  p.rect(x - 1, y - h - 1, 7, h + 1, OUTLINE);
  p.rect(x, y - h, 5, h, s[2]);
  p.rect(x, y - h, 1, h, s[3]);
  p.rect(x + 4, y - h, 1, h, s[1]);
  p.rect(x - 1, y - h - 2, 7, 2, s[3]);
  p.rect(x, y - h - 2, 5, 1, "#1a1418");
}

/** A level plaque: a little post with a gold pip per level. */
function plaque(p: P, x: number, y: number, level: number): void {
  if (level <= 0) return;
  const w = level * 3 + 3;
  p.rect(x, y - 2, 1, 6, "#3a2414");
  p.rect(x - (w >> 1) - 1, y - 6, w + 2, 6, OUTLINE);
  p.rect(x - (w >> 1), y - 5, w, 4, WOOD);
  p.rect(x - (w >> 1), y - 5, w, 1, shade(WOOD, 0.3));
  for (let k = 0; k < level; k++) p.rect(x - (w >> 1) + 2 + k * 3, y - 4, 2, 2, GOLD);
}

function scaffold(p: P, x: number, y: number, w: number, h: number): void {
  for (const px of [x, x + w - 2]) p.rect(px, y - h, 2, h, WOOD);
  p.rect(x, y - h, w, 2, WOOD);
  p.rect(x, y - h / 2, w, 2, WOOD);
  p.line(x, y - 2, x + w - 2, y - h + 2, shade(WOOD, -0.3));
}

/** A cleared plot with stakes, a cord, and stone and planks ready. */
function plot(p: P, b: Box, rng: Rng): void {
  const x = b.x + 6;
  const y = b.y + b.h - 34;
  p.rect(x, y, b.w - 12, 28, "#7a6044");
  p.rect(x + 1, y + 1, b.w - 14, 26, "#8a6e4e");
  for (let k = 0; k < 30; k++) p.px(x + 1 + rng.int(b.w - 14), y + 1 + rng.int(26), rng.chance(0.5) ? "#7a6044" : "#9a7e5c");
  for (const [sx, sy] of [[x, y], [x + b.w - 14, y], [x, y + 26], [x + b.w - 14, y + 26]] as const) {
    p.rect(sx, sy - 4, 2, 6, "#5a3a22");
    p.px(sx, sy - 4, "#c09060");
  }
  p.rect(x + 1, y - 3, b.w - 14, 1, "#e8dcc0");
  p.rect(x + 1, y + 23, b.w - 14, 1, "#e8dcc0");
  // A pile of stones and a stack of planks.
  for (let k = 0; k < 6; k++) boulder(p, x + 8 + (k % 3) * 4, y + 12 + Math.floor(k / 3) * 3 - (k > 2 ? 0 : 1), 2);
  for (let k = 0; k < 3; k++) {
    p.rect(x + 22, y + 10 + k * 2, 12, 2, OUTLINE);
    p.rect(x + 22, y + 10 + k * 2, 12, 1, shade(WOOD, 0.1 * k));
  }
}

function building(up: Stand, id: BuildingId, level: number, rng: Rng): void {
  const b = BOXES[id];
  if (level === 0) {
    up(b.y + b.h - 6, (p) => plot(p, b, rng));
    return;
  }
  const by = b.y + b.h - 4;
  up(by, (p) => buildingBody(p, id, b, by, level, rng));
  up(b.y + b.h + 4, (p) => plaque(p, b.x + 2, b.y + b.h + 4, level));
}

function buildingBody(p: P, id: BuildingId, b: Box, by: number, level: number, rng: Rng): void {
  switch (id) {
    case "tavern": {
      house(p, { bx: b.x + 4, by, w: 36, wall: 18, dx: 10, dy: -12, ridge: 14, walls: "#d6bc8c", roof: "#8a4a32", timber: true }, rng);
      chimney(p, b.x + 30, by - 30, 10);
      door(p, b.x + 18, by, 7, 10);
      window(p, b.x + 8, by - 15);
      window(p, b.x + 30, by - 15);
      window(p, b.x + 8, by - 7, 4, 4);
      window(p, b.x + 30, by - 7, 4, 4);
      // A hanging sign with a foaming mug.
      p.rect(b.x + 1, by - 16, 6, 1, "#3a2414");
      p.rect(b.x + 1, by - 15, 1, 2, "#3a2414");
      p.rect(b.x - 1, by - 13, 8, 7, OUTLINE);
      p.rect(b.x, by - 12, 6, 5, WOOD);
      p.rect(b.x + 1, by - 11, 3, 3, "#e8b040");
      p.rect(b.x + 1, by - 12, 3, 1, "#ffffff");
      p.px(b.x + 4, by - 10, "#e8e0d0");
      barrel(p, b.x + 44, by - 1);
      barrel(p, b.x + 50, by + 1);
      if (level >= 2) bench(p, b.x + 2, by + 4);
      if (level >= 4) {
        // Flower boxes under the windows.
        for (const wx of [8, 30]) {
          p.rect(b.x + wx - 1, by - 8, 6, 2, "#5a3a22");
          for (let k = 0; k < 3; k++) p.px(b.x + wx + k * 2, by - 9, k % 2 ? "#f0a0c0" : "#f0e070");
        }
      }
      if (level >= 5) {
        // A terrace: a table with mugs and a lantern on a pole.
        p.rect(b.x + 20, by + 6, 10, 2, OUTLINE);
        p.rect(b.x + 20, by + 6, 10, 1, WOOD);
        p.rect(b.x + 21, by + 8, 1, 2, "#3a2414");
        p.rect(b.x + 28, by + 8, 1, 2, "#3a2414");
        p.rect(b.x + 22, by + 4, 2, 2, "#e8b040");
        p.rect(b.x + 26, by + 4, 2, 2, "#e8b040");
        p.rect(b.x + 36, by - 8, 1, 14, "#3a2414");
        p.rect(b.x + 35, by - 11, 3, 3, WINDOW);
      }
      break;
    }
    case "smithy": {
      house(p, { bx: b.x + 4, by, w: 32, wall: 16, dx: 10, dy: -12, ridge: 12, walls: STONE, roof: SLATE }, rng);
      chimney(p, b.x + 8, by - 28, 12);
      door(p, b.x + 24, by, 7, 10);
      // The forge in the front wall: a glowing hearth.
      p.rect(b.x + 7, by - 11, 11, 9, OUTLINE);
      p.rect(b.x + 8, by - 10, 9, 7, "#3a1a10");
      p.rect(b.x + 9, by - 6, 7, 3, "#ff8a30");
      p.rect(b.x + 10, by - 5, 5, 1, "#fff1a8");
      p.rect(b.x + 7, by - 12, 11, 1, "#8a8494");
      // The anvil on a stump outside, a quench barrel, a rack of tools.
      anvil(p, b.x + 42, by + 2);
      barrel(p, b.x + 50, by - 4, "#3a6a9a");
      if (level >= 2) {
        p.rect(b.x - 2, by - 10, 1, 10, "#3a2414");
        p.line(b.x - 4, by - 9, b.x - 4, by - 2, "#c9ccd4");
        p.rect(b.x - 5, by - 10, 3, 2, "#9aa0ac");
      }
      smithyYard(p, b.x, by, level);
      break;
    }
    case "smelter":
      tower(p, b.x + 26, by, level);
      break;
    case "runestone":
      stoneRing(p, b.x + b.w / 2, by - 12, level);
      break;
    case "hall":
      break;
  }
  if (level >= 3 && (id === "tavern" || id === "smithy")) {
    // Gold finials on the ridge.
    p.rect(b.x + 8, by - 36, 2, 3, GOLD);
    p.rect(b.x + 40, by - 36, 2, 3, GOLD);
  }
}

/** What the smithy gathers level by level: a grindstone, coal, bellows, racks of axes, a banner, a gilded anvil, a great hammer sign. */
function smithyYard(p: P, x: number, by: number, level: number): void {
  if (level >= 4) {
    // A grindstone on a frame.
    p.rect(x + 46, by - 14, 1, 6, "#3a2414");
    p.rect(x + 52, by - 14, 1, 6, "#3a2414");
    p.ellipse(x + 49, by - 14, 3, 3, OUTLINE);
    p.ellipse(x + 49, by - 14, 2, 2, "#9a94a4");
  }
  if (level >= 5) for (let k = 0; k < 5; k++) p.rect(x + 38 + (k % 3) * 3, by + 4 - Math.floor(k / 3) * 2, 3, 2, "#1a1418");
  if (level >= 6) {
    // Bellows by the hearth.
    p.poly([[x + 18, by - 4], [x + 24, by - 7], [x + 24, by - 1]], OUTLINE);
    p.poly([[x + 19, by - 4], [x + 23, by - 6], [x + 23, by - 2]], "#7a5232");
  }
  if (level >= 7) {
    // A rack of axes.
    p.rect(x + 1, by + 2, 12, 1, "#3a2414");
    for (let k = 0; k < 3; k++) {
      p.rect(x + 2 + k * 4, by - 6, 1, 8, "#5a3a22");
      p.rect(x + 3 + k * 4, by - 6, 2, 3, "#c9ccd4");
    }
  }
  if (level >= 8) {
    // A banner with a hammer on the wall.
    const r = ramp("#2e5a9a");
    p.rect(x + 28, by - 16, 5, 9, r[2]);
    p.rect(x + 28, by - 16, 1, 9, r[3]);
    p.rect(x + 30, by - 14, 1, 4, GOLD);
    p.rect(x + 29, by - 14, 3, 1, GOLD);
  }
  if (level >= 9) {
    // The anvil gilded.
    p.rect(x + 38, by - 5, 8, 1, GOLD);
  }
  if (level >= 10) {
    // A great hammer sign on the roof.
    p.rect(x + 22, by - 42, 1, 8, "#3a2414");
    p.rect(x + 19, by - 45, 7, 4, OUTLINE);
    p.rect(x + 20, by - 44, 5, 2, GOLD);
  }
}

/** The smelter: a round stone furnace tower with a glowing mouth and a conical hood. */
function tower(p: P, cx: number, by: number, level: number): void {
  const s = ramp("#7a7080");
  const r = 13;
  const h = 30 + level * 4;
  // Shadow east.
  p.poly([[cx, by + 3], [cx + r + 16, by + 2], [cx + r + 14, by - 6], [cx + r - 2, by - 6]], "rgba(20, 12, 40, 0.3)");
  // The body: columns shaded across, lit from the west.
  p.rect(cx - r - 1, by - h, 2 * r + 2, h + 1, OUTLINE);
  for (let i = -r; i < r; i++) {
    const t = (i + r) / (2 * r);
    const tone = t < 0.15 ? s[3] : t < 0.55 ? s[2] : t < 0.85 ? s[1] : s[0];
    p.rect(cx + i, by - h, 1, h, tone);
  }
  p.ellipse(cx, by, r, 3, OUTLINE);
  for (let i = -r; i < r; i++) {
    const t = (i + r) / (2 * r);
    p.rect(cx + i, by - 2, 1, 2 + Math.round(Math.sqrt(Math.max(0, 1 - ((i + 0.5) / r) ** 2)) * 2), t < 0.55 ? s[2] : s[1]);
  }
  // Courses of stone, curving round.
  for (let y = by - h + 4; y < by - 2; y += 4) {
    for (let i = -r + 1; i < r; i += 1) {
      const curve = Math.round(Math.sqrt(Math.max(0, 1 - (i / r) ** 2)) * 2);
      p.px(cx + i, y + curve, s[0]);
    }
  }
  // Iron bands.
  for (const y of [by - h + 6, by - 10]) p.rect(cx - r, y, 2 * r, 1, "#3a3440");
  // The glowing furnace mouth.
  p.rect(cx - 6, by - 12, 12, 10, OUTLINE);
  p.rect(cx - 5, by - 11, 10, 8, "#3a1a10");
  p.rect(cx - 4, by - 7, 8, 4, "#ff7a2a");
  p.rect(cx - 3, by - 6, 6, 2, "#ffd060");
  p.rect(cx - 2, by - 5, 4, 1, "#fff4c8");
  p.rect(cx - 6, by - 13, 12, 1, s[4]);
  // The hood and flue.
  const top = by - h;
  p.poly([[cx - r - 3, top + 1], [cx + r + 3, top + 1], [cx + 4, top - 10], [cx - 4, top - 10]], OUTLINE);
  p.poly([[cx - r - 2, top], [cx + r + 2, top], [cx + 3, top - 9], [cx - 3, top - 9]], "#4a4450");
  p.line(cx - r - 2, top, cx - 3, top - 9, "#7a7484");
  p.rect(cx - 3, top - 18, 6, 9, OUTLINE);
  p.rect(cx - 2, top - 17, 4, 8, "#5a5460");
  p.rect(cx - 2, top - 17, 1, 8, "#7a7484");
  // Piles of ore and coal beside it.
  for (let k = 0; k < 5; k++) p.rect(cx + r + 2 + (k % 3) * 3, by - 3 - Math.floor(k / 3) * 2, 3, 2, k % 2 ? "#a5552f" : "#2a2228");
  for (let k = 0; k < 4; k++) p.rect(cx - r - 8 + (k % 2) * 3, by - 2 - Math.floor(k / 2) * 2, 3, 2, "#1a1418");
  p.px(cx + r + 3, by - 5, "#e09a68");
}

/** The rune stones: a ring of standing stones around a tall one with a glowing rune. */
function stoneRing(p: P, cx: number, cy: number, level: number): void {
  const s = ramp("#6e6a80");
  p.ellipse(cx, cy + 4, 22, 10, "rgba(40, 30, 60, 0.25)");
  p.ellipse(cx, cy + 4, 18, 8, shade(GRASS, -0.15));
  const count = 4 + level;
  const stone = (x: number, y: number, h: number): void => {
    p.ellipse(x + 3, y, 4, 1, "rgba(20, 12, 40, 0.35)");
    p.rect(x - 3, y - h - 1, 7, h + 1, OUTLINE);
    p.rect(x - 2, y - h, 5, h, s[2]);
    p.rect(x - 2, y - h, 1, h, s[3]);
    p.rect(x + 2, y - h, 1, h, s[1]);
    p.rect(x - 2, y - h - 1, 5, 1, s[4]);
  };
  const ring: [number, number, number][] = [];
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2 - Math.PI / 2;
    ring.push([Math.round(cx + Math.cos(a) * 19), Math.round(cy + 3 + Math.sin(a) * 9), 9 + ((k * 3) % 4)]);
  }
  ring.sort((a, b) => a[1] - b[1]);
  // Stones behind the centre first, then the tall one, then those in front.
  for (const [x, y, h] of ring) if (y <= cy + 3) stone(x, y, h);
  const top = cy - 22;
  p.ellipse(cx + 4, cy + 4, 6, 2, "rgba(20, 12, 40, 0.35)");
  p.rect(cx - 6, top - 1, 13, 28, OUTLINE);
  p.rect(cx - 5, top, 11, 27, s[2]);
  p.rect(cx - 5, top, 2, 27, s[3]);
  p.rect(cx + 4, top, 2, 27, s[1]);
  p.rect(cx - 4, top - 2, 9, 2, s[4]);
  p.rect(cx - 4, top - 2, 9, 1, OUTLINE);
  // The rune: a stave with two branches.
  const rune = "#7ff0e8";
  p.rect(cx, top + 4, 1, 18, rune);
  p.line(cx - 3, top + 7, cx, top + 10, rune);
  p.line(cx + 3, top + 7, cx, top + 10, rune);
  p.line(cx - 3, top + 13, cx, top + 16, rune);
  p.px(cx, top + 10, "#e8fffc");
  for (const [x, y, h] of ring) if (y > cy + 3) stone(x, y, h);
}

function barrel(p: P, x: number, y: number, top = "#6a4628"): void {
  const w = ramp(WOOD);
  p.rect(x - 4, y - 9, 8, 10, OUTLINE);
  p.rect(x - 3, y - 8, 6, 8, w[2]);
  p.rect(x - 3, y - 8, 1, 8, w[3]);
  p.rect(x + 2, y - 8, 1, 8, w[1]);
  p.rect(x - 3, y - 6, 6, 1, "#5a5460");
  p.rect(x - 3, y - 2, 6, 1, "#5a5460");
  p.ellipse(x, y - 8, 2, 1, top);
  p.ellipse(x + 3, y + 1, 3, 1, "rgba(20, 12, 40, 0.3)");
}

function bench(p: P, x: number, y: number): void {
  p.rect(x, y, 14, 2, OUTLINE);
  p.rect(x, y, 14, 1, WOOD);
  p.rect(x + 1, y + 2, 1, 2, "#3a2414");
  p.rect(x + 12, y + 2, 1, 2, "#3a2414");
}

function anvil(p: P, x: number, y: number): void {
  p.rect(x - 3, y - 4, 6, 5, "#5a3a22");
  p.rect(x - 3, y - 4, 6, 1, "#7a5232");
  p.rect(x - 5, y - 8, 10, 4, OUTLINE);
  p.rect(x - 4, y - 7, 8, 2, "#8a8e98");
  p.rect(x - 4, y - 7, 8, 1, "#c9ccd4");
  p.rect(x + 4, y - 7, 2, 1, "#8a8e98");
  p.rect(x - 2, y - 5, 4, 1, "#5a5e68");
  p.ellipse(x + 3, y + 1, 4, 1, "rgba(20, 12, 40, 0.3)");
}

function well(p: P, stage: number): void {
  const [cx, cy] = PLAZA;
  const s = ramp(STONE);
  if (stage === 0) {
    // The old well: a ring of tumbled stones, no roof, a broken post.
    p.ellipse(cx, cy, 8, 4, OUTLINE);
    p.ellipse(cx, cy, 7, 3, s[2]);
    p.ellipse(cx, cy, 5, 2, "#1a2a40");
    for (const [dx, dy] of [[-9, 3], [8, 2], [5, 5], [-4, 6]] as const) boulder(p, cx + dx, cy + dy, 2);
    p.rect(cx - 7, cy - 6, 2, 6, "#3a2414");
    p.line(cx + 2, cy + 4, cx + 10, cy - 1, "#3a2414");
    return;
  }
  p.ellipse(cx + 3, cy + 6, 9, 3, "rgba(20, 12, 40, 0.3)");
  p.ellipse(cx, cy, 8, 4, OUTLINE);
  p.ellipse(cx, cy, 7, 3, s[3]);
  p.ellipse(cx, cy, 5, 2, "#1a2a40");
  p.rect(cx - 8, cy, 17, 5, OUTLINE);
  p.rect(cx - 7, cy, 15, 4, s[2]);
  p.rect(cx - 7, cy, 2, 4, s[3]);
  p.rect(cx + 5, cy, 3, 4, s[1]);
  p.rect(cx - 7, cy + 2, 15, 1, s[1]);
  // Posts, a little roof and the bucket.
  p.rect(cx - 7, cy - 12, 2, 12, "#3a2414");
  p.rect(cx + 6, cy - 12, 2, 12, "#3a2414");
  p.poly([[cx - 10, cy - 11], [cx + 11, cy - 11], [cx + 6, cy - 17], [cx - 5, cy - 17]], OUTLINE);
  p.poly([[cx - 9, cy - 12], [cx + 10, cy - 12], [cx + 5, cy - 16], [cx - 4, cy - 16]], SLATE);
  p.line(cx - 9, cy - 12, cx - 4, cy - 16, shade(SLATE, 0.4));
  p.rect(cx, cy - 11, 1, 6, "#c8b890");
  p.rect(cx - 1, cy - 5, 3, 3, WOOD);
}

/** A fountain with a dwarf on a pillar where the well was (stronghold on; gilded for a city). */
function fountain(p: P, stage: number): void {
  const [cx, cy] = PLAZA;
  const s = ramp(STONE);
  p.ellipse(cx + 3, cy + 6, 13, 4, "rgba(20, 12, 40, 0.3)");
  p.ellipse(cx, cy + 2, 12, 6, OUTLINE);
  p.ellipse(cx, cy + 2, 11, 5, s[3]);
  p.ellipse(cx, cy + 1, 9, 4, "#3a6a9a");
  p.rect(cx - 6, cy, 3, 1, "#9ac8f0");
  p.rect(cx + 3, cy + 3, 4, 1, "#9ac8f0");
  p.rect(cx - 12, cy + 2, 25, 3, OUTLINE);
  p.rect(cx - 11, cy + 2, 23, 2, s[2]);
  p.rect(cx - 11, cy + 2, 23, 1, s[4]);
  statue(p, cx, cy + 1, stage >= 5);
}

/** A stone gate over the road near the shaft (stronghold on; gold and banners for a city). */
const GATE_Y = 324;

function gate(p: P, stage: number): void {
  const s = ramp(STONE);
  const y = GATE_Y;
  for (const x of [ROAD_X - ROAD_HALF - 6, ROAD_X + ROAD_HALF + 1]) {
    p.ellipse(x + 5, y + 1, 5, 1, "rgba(20, 12, 40, 0.35)");
    p.rect(x - 1, y - 24, 7, 25, OUTLINE);
    p.rect(x, y - 23, 5, 23, s[2]);
    p.rect(x, y - 23, 1, 23, s[4]);
    p.rect(x + 4, y - 23, 1, 23, s[1]);
  }
  p.rect(ROAD_X - ROAD_HALF - 8, y - 29, ROAD_HALF * 2 + 16, 6, OUTLINE);
  p.rect(ROAD_X - ROAD_HALF - 7, y - 28, ROAD_HALF * 2 + 14, 4, s[3]);
  p.rect(ROAD_X - ROAD_HALF - 7, y - 28, ROAD_HALF * 2 + 14, 1, s[4]);
  if (stage >= 5) {
    p.rect(ROAD_X - ROAD_HALF - 7, y - 25, ROAD_HALF * 2 + 14, 1, GOLD);
    const r = ramp("#a8302a");
    for (const x of [ROAD_X - 6, ROAD_X + 3]) {
      p.rect(x, y - 24, 4, 10, r[2]);
      p.rect(x, y - 24, 1, 10, r[3]);
      p.rect(x + 1, y - 21, 2, 3, GOLD);
    }
  }
}

function shaft(p: P, up: Stand, rng: Rng): void {
  const b = BOXES.shaft;
  const cx = b.x + b.w / 2;
  const w = ramp(WOOD);
  // A spoil heap of grey rubble beside it.
  p.ellipse(b.x + 4, b.y + 54, 14, 7, "#5a5460");
  for (let k = 0; k < 24; k++) boulder(p, b.x - 6 + rng.int(22), b.y + 48 + rng.int(10), 1 + rng.int(2));
  // The shaft's timber collar and black depths.
  const sy = b.y + 42;
  p.rect(cx - 16, sy - 2, 32, 20, OUTLINE);
  p.rect(cx - 15, sy - 1, 30, 18, w[2]);
  p.rect(cx - 15, sy - 1, 30, 1, w[3]);
  for (let x = 3; x < 30; x += 5) p.rect(cx - 15 + x, sy - 1, 1, 18, w[1]);
  p.rect(cx - 12, sy + 2, 24, 12, "#07050a");
  p.rect(cx - 12, sy + 2, 24, 2, "#2a1e18");
  p.rect(cx - 15, sy + 15, 30, 2, w[1]);
  // Rails coming down the road to it, and a cart of ore.
  for (const dx of [-4, 3]) p.rect(cx + dx, SHAFT_TOP - 2, 1, sy - SHAFT_TOP + 1, "#5a5e68");
  for (let y = SHAFT_TOP; y < sy - 1; y += 3) p.rect(cx - 6, y, 12, 1, "#5a3a22");
  up(sy, (q) => headframe(q, cx, sy));
  up(SHAFT_TOP + 5, (q) => cart(q, cx));
}

/** The headframe over the shaft: legs, beams, the big wheel, a lantern. */
function headframe(p: P, cx: number, sy: number): void {
  const w = ramp(WOOD);
  const top = BOXES.shaft.y + 4;
  for (const [x0, x1] of [[cx - 15, cx - 7], [cx + 14, cx + 6]] as const) {
    p.line(x0 - 1, sy, x1 - 1, top + 6, OUTLINE);
    p.line(x0, sy, x1, top + 6, w[2]);
    p.line(x0 + 1, sy, x1 + 1, top + 6, w[1]);
  }
  p.rect(cx - 12, top + 5, 24, 3, OUTLINE);
  p.rect(cx - 11, top + 5, 22, 2, w[3]);
  p.rect(cx - 13, sy - 14, 26, 3, OUTLINE);
  p.rect(cx - 12, sy - 14, 24, 2, w[2]);
  p.ellipse(cx, top + 2, 7, 7, OUTLINE);
  p.ellipse(cx, top + 2, 6, 6, "#6a6e78");
  p.ellipse(cx, top + 2, 4, 4, OUTLINE);
  p.ellipse(cx, top + 2, 1, 1, "#9aa0ac");
  for (let a = 0; a < 6; a++) p.line(cx, top + 2, cx + Math.round(Math.cos(a) * 4), top + 2 + Math.round(Math.sin(a) * 4), "#6a6e78");
  p.px(cx - 4, top - 2, "#c9ccd4");
  p.rect(cx + 6, top + 2, 1, sy - top, "#c8b890");
  // A lantern on the frame.
  p.rect(cx - 12, sy - 22, 3, 4, OUTLINE);
  p.rect(cx - 11, sy - 21, 1, 2, WINDOW);
}

/** A cart of ore on the rails. */
function cart(p: P, cx: number): void {
  const ky = SHAFT_TOP + 2;
  p.rect(cx - 7, ky - 7, 14, 8, OUTLINE);
  p.rect(cx - 6, ky - 6, 12, 6, "#5a5e68");
  p.rect(cx - 6, ky - 6, 12, 1, "#8a8e98");
  for (let k = 0; k < 6; k++) p.rect(cx - 5 + k * 2, ky - 8 - (k % 2), 2, 2, k % 3 === 0 ? "#a5552f" : k % 3 === 1 ? "#2a2228" : "#8a8494");
  p.rect(cx - 6, ky + 1, 3, 2, OUTLINE);
  p.rect(cx + 3, ky + 1, 3, 2, OUTLINE);
}

// --- Greenery and odds and ends -------------------------------------------------

function boulder(p: P, x: number, y: number, r: number): void {
  const s = ramp("#7a7486");
  p.ellipse(x, y, r + 1, Math.max(1, r), OUTLINE);
  p.ellipse(x, y, r, Math.max(1, r - 1), s[2]);
  p.rect(x - r + 1, y - Math.max(1, r - 1), Math.max(1, r), 1, s[3]);
}

const TREES: readonly (readonly [number, number, number])[] = [
  [8, 196, 1], [184, 196, 0], [70, 132, 0], [124, 132, 1], [6, 300, 0], [186, 300, 1], [50, 318, 0], [142, 318, 1],
  [16, 352, 1], [176, 352, 0], [30, 410, 0], [162, 408, 1], [10, 436, 1], [118, 432, 0], [62, 438, 1], [186, 440, 0],
  [146, 380, 0], [44, 376, 1],
];

function trees(up: Stand, rng: Rng, stage: number): void {
  const sorted = [...TREES].sort((a, b) => a[1] - b[1]);
  for (const [x, y, kind] of sorted) {
    if (kind === 0) {
      const size = 1 + rng.int(2);
      up(y + 1, (p) => pine(p, x, y, size));
    } else up(y + 1, (p) => roundTree(p, x, y));
  }
  // Bushes and lamp posts.
  for (const [x, y] of BUSHES) up(y, (p) => bush(p, x, y));
  for (const [x, y] of lamps(stage)) up(y + 1, (p) => lamp(p, x, y, stage >= 5));
}

/** Bushes along the roads. */
export const BUSHES: readonly (readonly [number, number])[] = [[70, 168], [124, 170], [62, 296], [132, 296], [74, 400], [120, 400]];

/** Lamp posts: one by the shaft in a hamlet, at the crossings in a village, along the roads in a town. */
const LAMPS: readonly (readonly [number, number])[] = [
  [86, SHAFT_TOP - 8],
  [86, CROSS_1 - 6],
  [107, CROSS_2 - 6],
  [107, CROSS_1 - 6],
  [86, CROSS_2 - 6],
  [107, 140],
  [86, 150],
];

function lamps(stage: number): readonly (readonly [number, number])[] {
  return LAMPS.slice(0, [0, 1, 3, 5, 7, 7][stage] ?? 0);
}

function pine(p: P, x: number, y: number, size: number): void {
  const g = ramp("#2e5a3a");
  const h = 18 + size * 4;
  p.ellipse(x + 8, y + 1, 8, 2, "rgba(20, 12, 40, 0.3)");
  p.rect(x - 1, y - 4, 3, 5, "#4a3020");
  for (let tier = 0; tier < 3; tier++) {
    const ty = y - 4 - tier * (h / 4);
    const half = 9 + size - tier * 3;
    const tall = h / 3;
    p.poly([[x - half - 1, ty + 1], [x + half + 2, ty + 1], [x + 0.5, ty - tall - 1]], OUTLINE);
    p.poly([[x - half, ty], [x + half + 1, ty], [x + 0.5, ty - tall]], g[2]);
    p.poly([[x + 1, ty], [x + half + 1, ty], [x + 0.5, ty - tall]], g[1]);
    p.line(x - half + 1, ty - 1, x, ty - tall + 1, g[3]);
    p.rect(x - half + 2, ty - 1, half * 2 - 2, 1, g[0]);
  }
}

function roundTree(p: P, x: number, y: number): void {
  const g = ramp("#4a7a34");
  p.ellipse(x + 8, y + 1, 9, 3, "rgba(20, 12, 40, 0.3)");
  p.rect(x - 1, y - 6, 3, 7, "#5a3a22");
  p.rect(x - 1, y - 6, 1, 7, "#7a5232");
  const cy = y - 14;
  p.ellipse(x, cy, 10, 9, OUTLINE);
  p.ellipse(x, cy, 9, 8, g[1]);
  p.ellipse(x - 1, cy - 1, 8, 7, g[2]);
  p.ellipse(x - 3, cy - 3, 4, 3, g[3]);
  p.ellipse(x - 4, cy - 4, 1, 1, g[4]);
  for (const [dx, dy] of [[4, 2], [-5, 3], [2, -5], [6, -2]] as const) p.ellipse(x + dx, cy + dy, 2, 1, g[1]);
  // Apples.
  p.px(x + 3, cy - 1, "#c83a2a");
  p.px(x - 4, cy + 3, "#c83a2a");
}

function bush(p: P, x: number, y: number): void {
  const g = ramp("#3e6e34");
  p.ellipse(x + 3, y + 1, 5, 1, "rgba(20, 12, 40, 0.3)");
  p.ellipse(x, y - 2, 5, 3, OUTLINE);
  p.ellipse(x, y - 2, 4, 2, g[2]);
  p.rect(x - 3, y - 4, 3, 1, g[3]);
  p.px(x + 1, y - 3, "#e8d86a");
}

function lamp(p: P, x: number, y: number, pennant: boolean): void {
  p.ellipse(x + 4, y + 1, 4, 1, "rgba(20, 12, 40, 0.3)");
  p.rect(x, y - 14, 2, 15, OUTLINE);
  p.rect(x, y - 13, 1, 14, "#4a4450");
  p.rect(x - 2, y - 18, 6, 5, OUTLINE);
  p.rect(x - 1, y - 17, 4, 3, WINDOW);
  p.rect(x - 2, y - 19, 6, 1, "#4a4450");
  if (pennant) {
    const r = ramp("#a8302a");
    p.rect(x + 2, y - 12, 4, 6, r[2]);
    p.rect(x + 2, y - 12, 1, 6, r[3]);
    p.px(x + 4, y - 10, GOLD);
  }
}

function scatter(p: P, rng: Rng, stage: number): void {
  // Stray rocks and a few crates and sacks about the place.
  for (let k = 0; k < 26; k++) {
    const x = rng.int(TOWN_W);
    const y = CLIFF_FOOT + 20 + rng.int(TOWN_H - CLIFF_FOOT - 24);
    if (Math.abs(x - ROAD_X) < ROAD_HALF + 4) continue;
    if (Object.values(BOXES).some((b) => x > b.x - 4 && x < b.x + b.w + 4 && y > b.y - 4 && y < b.y + b.h + 8)) continue;
    boulder(p, x, y, 1 + rng.int(2));
  }
  // A fence along the brook's bank: broken in the ruins, mended in a village.
  for (let x = 2; x < 50; x += 6) {
    if (stage < 2 && (x === 14 || x === 32)) continue;
    p.rect(x, 126, 1, 5, "#5a3a22");
    p.px(x, 126, "#8a6238");
  }
  if (stage >= 2) {
    p.rect(2, 127, 48, 1, "#7a5232");
    p.rect(2, 129, 48, 1, "#6a4628");
  } else {
    p.rect(2, 127, 10, 1, "#7a5232");
    p.rect(20, 129, 10, 1, "#6a4628");
    p.line(38, 127, 48, 131, "#7a5232");
  }
}

/** Where the ruins lie that the town clears away as it grows, and what each is. */
const RUINS: readonly (readonly [number, number, number])[] = [
  [72, 152, 0], [122, 156, 1], [30, 304, 2], [158, 300, 0], [24, 388, 3], [168, 392, 1], [70, 424, 0], [128, 426, 2],
];

/** How many ruins still stand at a stage. */
export function ruinsAt(stage: number): number {
  return [8, 5, 2, 0, 0, 0][stage] ?? 0;
}

/** The ruins of the old town: broken walls, a fallen hut, a wrecked cart, weeds. */
function ruins(up: Stand, stage: number): void {
  for (const [x, y, kind] of RUINS.slice(0, ruinsAt(stage))) up(y + 2, (p) => ruin(p, x, y, kind));
}

function ruin(p: P, x: number, y: number, kind: number): void {
  const s = ramp("#7a7486");
  {
    p.ellipse(x + 4, y + 2, 12, 3, "rgba(20, 12, 40, 0.25)");
    if (kind === 0) {
      // A broken wall: courses of stone with a jagged top.
      for (let k = 0; k < 4; k++) {
        const h = [9, 6, 11, 4][k] ?? 6;
        p.rect(x - 8 + k * 4, y - h - 1, 5, h + 1, OUTLINE);
        p.rect(x - 7 + k * 4, y - h, 3, h, s[2]);
        p.rect(x - 7 + k * 4, y - h, 3, 1, s[3]);
      }
      boulder(p, x + 9, y, 2);
    } else if (kind === 1) {
      // A fallen hut: a roof slumped on the ground, a doorpost still up.
      p.poly([[x - 9, y], [x + 9, y], [x + 4, y - 7], [x - 6, y - 5]], OUTLINE);
      p.poly([[x - 8, y - 1], [x + 8, y - 1], [x + 3, y - 6], [x - 5, y - 4]], "#6a4a30");
      for (let k = -6; k < 8; k += 3) p.line(x + k, y - 1, x + k - 1, y - 5, "#4a3020");
      p.rect(x + 9, y - 10, 2, 10, "#3a2414");
    } else if (kind === 2) {
      // A wrecked cart: tipped box and a lost wheel.
      p.rect(x - 7, y - 6, 11, 6, OUTLINE);
      p.rect(x - 6, y - 5, 9, 4, "#6a4628");
      p.ellipse(x + 8, y - 2, 3, 3, OUTLINE);
      p.ellipse(x + 8, y - 2, 2, 2, "#5a3a22");
      p.line(x - 10, y, x - 6, y - 3, "#3a2414");
    } else {
      // Rank weeds and nettles.
      for (let k = 0; k < 9; k++) {
        const wx = x - 8 + k * 2;
        p.line(wx, y, wx + (k % 2 ? 1 : -1), y - 5 - (k % 3) * 2, shade("#4a6a2e", (k % 3) * 0.1));
      }
    }
    // Weeds round every ruin.
    for (let k = 0; k < 5; k++) p.line(x - 10 + k * 5, y + 1, x - 10 + k * 5, y - 2, "#4a6a2e");
  }
}

/** Light sources: windows, the forge, furnace, braziers, the rune, lamps. */
export function townLights(levels: Readonly<Record<BuildingId, number>>): TownLight[] {
  const lights: TownLight[] = [];
  const add = (x: number, y: number, radius: number, kind: LightKind): void => void lights.push({ x, y, radius, kind });
  const stage = townStage(levels);
  for (const [x, y] of lamps(stage)) add(x + 1, y - 16, 22, "lamp");
  add(cx(BOXES.shaft) - 11, BOXES.shaft.y + 42 - 20, 14, "lamp");
  for (const [x, y] of cliffHomes(stage)) add(x, y - 7, 12, "window");
  if (stage >= 4) {
    add(PLAZA[0] - 8, PLAZA[1] + 2, 14, "lamp");
    add(PLAZA[0] + 8, PLAZA[1] + 2, 14, "lamp");
  }
  if (levels.hall > 6) for (const dx of [-28, 28]) add(cx(BOXES.hall) + dx, CLIFF_FOOT - 40, 12, "window");
  if (levels.tavern >= 5) add(BOXES.tavern.x + 36, BOXES.tavern.y + BOXES.tavern.h - 4 - 10, 12, "lamp");
  if (levels.hall > 1) {
    const hx = cx(BOXES.hall);
    add(hx - 20, CLIFF_FOOT - 5, 20, "fire");
    add(hx + 20, CLIFF_FOOT - 5, 20, "fire");
    add(hx, CLIFF_FOOT - 12, 18, "window");
  }
  if (levels.tavern > 0) {
    const b = BOXES.tavern;
    const by = b.y + b.h - 4;
    for (const [x, y] of [[10, -13], [32, -13], [10, -5], [32, -5]] as const) add(b.x + x, by + y, 12, "window");
  }
  if (levels.smithy > 0) {
    const b = BOXES.smithy;
    add(b.x + 12, b.y + b.h - 9, 22, "forge");
  }
  if (levels.smelter > 0) {
    const b = BOXES.smelter;
    add(b.x + 26, b.y + b.h - 10, 26, "forge");
  }
  if (levels.runestone > 0) {
    const b = BOXES.runestone;
    add(cx(b), b.y + b.h - 4 - 12 - 10, 26, "rune");
  }
  return lights;
}

/** Chimney tops that smoke: [x, y, dark]. */
export function townChimneys(levels: Readonly<Record<BuildingId, number>>): (readonly [number, number, boolean])[] {
  const out: (readonly [number, number, boolean])[] = [];
  if (levels.tavern > 0) out.push([BOXES.tavern.x + 32, BOXES.tavern.y + BOXES.tavern.h - 4 - 42, false]);
  if (levels.smithy > 0) out.push([BOXES.smithy.x + 10, BOXES.smithy.y + BOXES.smithy.h - 4 - 42, true]);
  if (levels.smelter > 0) out.push([BOXES.smelter.x + 26, BOXES.smelter.y + BOXES.smelter.h - 4 - 30 - levels.smelter * 4 - 19, true]);
  return out;
}

/** The pool under the falls: centre and radii of its open water. */
export const POND = { x: 25, y: CLIFF_FOOT + 9, rx: 18, ry: 6 } as const;
/** The cliff behind the town: its top edge and its foot. */
export const CLIFF_LINE = { top: CLIFF_TOP, foot: CLIFF_FOOT } as const;

/** Where the waterfall falls (for its animated sheen): x range and y range. */
export const WATERFALL = { x: 18, w: 14, top: CLIFF_TOP - 2, bottom: CLIFF_FOOT + 4 } as const;

const cx = (b: Box): number => b.x + b.w / 2;
