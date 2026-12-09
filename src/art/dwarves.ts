// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Dwarves, painted in code from interchangeable parts: skin, nose, beard
// style and colour, hat or helmet, shirt, trousers and boots. Each part
// has its own list of choices, so their product gives millions of
// different dwarves. A Look is plain data; dwarfSheet() turns it into the
// sprites of one dwarf: standing (with a blink), walking, walking with a
// full sack on the back, and swinging the pickaxe.
//
// The figure faces right in a 3/4 view; the sprite sheet mirrors it.
// Light comes from the upper left: highlights on the left, shade right.

import type { SheetSpec, SpriteFrames } from "../engine/sprites.ts";
import type { Rng } from "../engine/rng.ts";
import { KeyGrid, mix, ramp, shade } from "./paint.ts";

export const SKINS = ["#f2c4a0", "#e0a984", "#c98b62", "#a86b45", "#7d4b30", "#e8b090"] as const;
export const BEARD_COLOURS = [
  "#d9622b", // ginger
  "#a8321e", // red
  "#7a3b1e", // auburn
  "#6b4a2b", // brown
  "#3f2a1c", // dark brown
  "#2a2230", // black
  "#e3c060", // blond
  "#9a9aa2", // grey
  "#eeeae0", // white
  "#c0783c", // copper
] as const;
export const SHIRTS = [
  "#b8382e", // red
  "#3a62b0", // blue
  "#3f8a3e", // green
  "#c99a2e", // ochre
  "#7a4aa8", // purple
  "#2e8a8a", // teal
  "#d0702a", // orange
  "#7a5232", // brown
  "#6e7480", // grey
  "#7e2440", // wine
] as const;
export const TROUSERS = ["#6a4a30", "#4a4a55", "#2e3a5e", "#5a5e30", "#8a7050", "#3a2e2e"] as const;
export const BOOTS = ["#5a3a22", "#3e2818", "#2a2228", "#7a3020"] as const;
/** Helmets are metal, caps and hoods are cloth. */
export const METALS = ["#9aa0ac", "#b8823a", "#c06a3e", "#6a86a8"] as const;
export const CLOTHS = ["#b8382e", "#3a62b0", "#3f8a3e", "#c99a2e", "#7a4aa8", "#d0702a", "#5a4a3e", "#e0d8c8"] as const;

export const BEARD_STYLES = ["long", "forked", "braided", "bushy", "moustache", "round"] as const;
export const HATS = ["candle", "horned", "cap", "crested", "bald", "hood"] as const;
export const NOSES = ["button", "round", "long"] as const;

export type BeardStyle = (typeof BEARD_STYLES)[number];
export type Hat = (typeof HATS)[number];
export type Nose = (typeof NOSES)[number];

export interface Look {
  readonly skin: number;
  readonly nose: number;
  readonly beard: number;
  readonly beardColour: number;
  readonly hat: number;
  /** Index into METALS for helmets, CLOTHS otherwise. */
  readonly hatColour: number;
  readonly shirt: number;
  readonly trousers: number;
  readonly boots: number;
  readonly bushyBrows: boolean;
}

const isHelmet = (hat: Hat): boolean => hat === "candle" || hat === "horned" || hat === "crested";

/** How many different dwarves there are. */
export function lookCount(): number {
  const hats = HATS.reduce((n, hat) => n + (isHelmet(hat) ? METALS.length : hat === "bald" ? 1 : CLOTHS.length), 0);
  return SKINS.length * NOSES.length * BEARD_STYLES.length * BEARD_COLOURS.length * hats * SHIRTS.length * TROUSERS.length * BOOTS.length * 2;
}

export function randomLook(rng: Rng): Look {
  const hat = rng.int(HATS.length);
  const name = HATS[hat] ?? "cap";
  return {
    skin: rng.int(SKINS.length),
    nose: rng.int(NOSES.length),
    beard: rng.int(BEARD_STYLES.length),
    beardColour: rng.int(BEARD_COLOURS.length),
    hat,
    hatColour: rng.int(isHelmet(name) ? METALS.length : CLOTHS.length),
    shirt: rng.int(SHIRTS.length),
    trousers: rng.int(TROUSERS.length),
    boots: rng.int(BOOTS.length),
    bushyBrows: rng.chance(0.5),
  };
}

/** Grid size; the feet stand on the bottom row, centred. */
export const DWARF_W = 26;
export const DWARF_H = 27;
const CX = 13;

/** A pose of the figure for one frame. */
interface Pose {
  /** Body raised by this many pixels (breathing, steps). */
  readonly bob: number;
  /** Horizontal offsets of the back and front foot; lifted feet are raised. */
  readonly backFoot: number;
  readonly frontFoot: number;
  readonly backLift: number;
  readonly frontLift: number;
  /** Arm swing (-1 back … 1 forward) when not holding the pick up. */
  readonly swing: number;
  readonly blink: boolean;
  /** Pickaxe: angle in eighth turns (0 = up, 2 = forward, 3 = down-forward), or none. */
  readonly pick?: number;
  readonly sack: boolean;
}

/**
 * Keys: k outline; s/S/r skin, shade, nose tip; e eye; b/B/c beard base,
 * shade, highlight; h/H/j hat base, shade, highlight; a/A hat accent;
 * t/T/u shirt; p/P trousers; o/O boots; l belt; g buckle and rings;
 * w/W handle; m/M pick metal; F candle, f flame; q/Q sack.
 */
function paintFigure(look: Look, pose: Pose): KeyGrid {
  const g = new KeyGrid(DWARF_W, DWARF_H);
  const hat = HATS[look.hat] ?? "cap";
  const beard = BEARD_STYLES[look.beard] ?? "long";
  const nose = NOSES[look.nose] ?? "round";
  const y0 = -pose.bob; // body offset
  const ground = DWARF_H - 1;

  // The sack hangs behind, on the back.
  if (pose.sack) {
    g.ellipse(CX - 5, ground - 9 + y0, 3, 3, "q");
    g.rect(CX - 7, ground - 8 + y0, 2, 3, "Q");
    g.rect(CX - 6, ground - 13 + y0, 2, 1, "Q");
    g.set(CX - 4, ground - 11 + y0, "Q");
  }

  // Back arm (behind the body) when not holding the pick with both hands.
  const armY = ground - 9 + y0;
  if (pose.pick === undefined) {
    const sx = Math.round(-pose.swing);
    g.rect(CX - 4 + sx, armY, 2, 3, "T");
    g.set(CX - 4 + sx, armY + 3, "S");
    g.set(CX - 3 + sx, armY + 3, "S");
  }

  if (pose.pick !== undefined) paintPick(g, pose.pick, armY, false);

  // Legs and boots.
  const leg = (x: number, lift: number, back: boolean): void => {
    const top = ground - 3 + y0;
    g.rect(x, top, 2, ground - 1 - lift - top, back ? "P" : "p");
    g.rect(x, ground - 1 - lift, 3, 2, back ? "O" : "o");
    g.set(x + 3, ground - lift, back ? "O" : "o");
    if (!back) g.set(x, ground - 1 - lift, "O");
  };
  leg(CX - 3 + pose.backFoot, pose.backLift, true);
  leg(CX + 0 + pose.frontFoot, pose.frontLift, false);

  // Torso: a barrel, lit from the left.
  const top = ground - 10 + y0;
  g.rect(CX - 4, top, 8, 1, "t");
  g.rect(CX - 5, top + 1, 10, 5, "t");
  g.rect(CX - 4, top + 6, 8, 1, "t");
  g.rect(CX - 5, top + 1, 1, 4, "u");
  g.rect(CX + 3, top + 1, 2, 6, "T");
  g.rect(CX - 4, top + 6, 8, 1, "T");
  // Belt with a buckle.
  g.rect(CX - 5, top + 5, 10, 1, "l");
  g.rect(CX, top + 5, 2, 1, "g");

  // Head: face and ears under the hat.
  const head = top - 6;
  g.rect(CX - 3, head + 1, 7, 6, "s");
  g.rect(CX - 4, head + 2, 1, 4, "s");
  g.rect(CX - 3, head + 5, 1, 2, "S");
  g.set(CX - 4, head + 4, "S"); // ear
  // Eyes look right; brows in the beard colour.
  const eyeY = head + 3;
  if (pose.blink) {
    g.set(CX, eyeY, "S");
    g.set(CX + 3, eyeY, "S");
  } else {
    g.set(CX, eyeY, "e");
    g.set(CX + 3, eyeY, "e");
  }
  g.rect(CX - 1, eyeY - 1, 2, 1, "B");
  g.rect(CX + 3, eyeY - 1, 2, 1, "B");
  if (look.bushyBrows) {
    g.set(CX - 1, eyeY - 2, "b");
    g.set(CX + 4, eyeY - 2, "b");
  }

  // Beard, from the cheeks down over the chest.
  const by = head + 5;
  const beardRect = (x: number, y: number, w: number, h: number, key = "b"): void => g.rect(CX + x, by + y, w, h, key);
  switch (beard) {
    case "long":
      beardRect(-3, 0, 8, 5);
      beardRect(-2, 5, 6, 2);
      beardRect(-1, 7, 4, 1);
      beardRect(0, 8, 2, 1, "B");
      beardRect(3, 1, 2, 5, "B");
      beardRect(-2, 1, 1, 3, "c");
      break;
    case "forked":
      beardRect(-3, 0, 8, 4);
      beardRect(-2, 4, 3, 3);
      beardRect(2, 4, 3, 3);
      beardRect(-1, 7, 2, 1, "B");
      beardRect(3, 7, 2, 1, "B");
      beardRect(4, 1, 1, 6, "B");
      beardRect(-2, 1, 1, 2, "c");
      break;
    case "braided":
      beardRect(-3, 0, 8, 3);
      beardRect(-1, 3, 4, 5);
      beardRect(0, 8, 2, 1, "B");
      beardRect(-1, 4, 4, 1, "g");
      beardRect(-1, 6, 4, 1, "g");
      beardRect(3, 1, 2, 2, "B");
      beardRect(-2, 1, 1, 1, "c");
      break;
    case "bushy":
      beardRect(-4, 0, 9, 3);
      beardRect(-3, 3, 8, 2);
      beardRect(-2, 5, 6, 1, "B");
      beardRect(4, 0, 1, 5, "B");
      beardRect(-3, 1, 1, 2, "c");
      break;
    case "moustache":
      beardRect(-1, 0, 5, 4);
      beardRect(0, 4, 3, 2);
      beardRect(1, 6, 1, 1, "B");
      // The moustache sweeps out past the cheeks.
      beardRect(-3, 0, 2, 1);
      beardRect(4, 0, 3, 1);
      beardRect(-4, -1, 1, 1);
      beardRect(7, -1, 1, 1);
      beardRect(3, 1, 1, 3, "B");
      break;
    case "round":
      beardRect(-4, 0, 9, 6);
      beardRect(-3, 6, 7, 2);
      beardRect(-1, 8, 3, 1, "B");
      beardRect(4, 1, 1, 6, "B");
      beardRect(-4, 1, 1, 4, "c");
      beardRect(-3, 1, 1, 1, "c");
      break;
  }
  // The mouth hides in the beard; the nose sits on top of it.
  const ny = head + 4;
  switch (nose) {
    case "button":
      g.rect(CX + 2, ny, 2, 2, "s");
      g.set(CX + 3, ny + 1, "r");
      break;
    case "round":
      g.rect(CX + 2, ny, 3, 2, "s");
      g.rect(CX + 2, ny + 2, 3, 1, "S");
      g.set(CX + 4, ny + 1, "r");
      g.set(CX + 3, ny, "r");
      break;
    case "long":
      g.rect(CX + 2, ny - 1, 2, 3, "s");
      g.rect(CX + 4, ny + 1, 2, 1, "s");
      g.set(CX + 5, ny + 1, "r");
      g.rect(CX + 2, ny + 2, 3, 1, "S");
      break;
  }

  // Hat or helmet.
  const hy = head;
  switch (hat) {
    case "candle":
    case "crested":
    case "horned": {
      // A dome with a brim, highlight on the left.
      g.rect(CX - 3, hy - 3, 7, 1, "h");
      g.rect(CX - 4, hy - 2, 9, 3, "h");
      g.rect(CX - 5, hy + 1, 11, 1, "H");
      g.rect(CX - 3, hy - 2, 2, 2, "j");
      g.rect(CX + 3, hy - 2, 2, 3, "H");
      g.set(CX - 2, hy - 3, "j");
      if (hat === "candle") {
        g.rect(CX, hy - 6, 1, 3, "F");
        g.set(CX, hy - 7, "f");
        g.set(CX, hy - 8, "f");
      } else if (hat === "crested") {
        g.rect(CX - 2, hy - 5, 6, 2, "a");
        g.rect(CX - 1, hy - 6, 4, 1, "a");
        g.rect(CX + 2, hy - 5, 2, 2, "A");
      } else {
        // Horns curving up from both sides.
        g.rect(CX - 6, hy - 2, 2, 1, "a");
        g.rect(CX - 7, hy - 4, 1, 2, "a");
        g.set(CX - 7, hy - 5, "A");
        g.rect(CX + 5, hy - 2, 2, 1, "a");
        g.rect(CX + 7, hy - 4, 1, 2, "a");
        g.set(CX + 7, hy - 5, "A");
      }
      break;
    }
    case "cap": {
      // A knitted cap flopping backwards, with a bobble.
      g.rect(CX - 4, hy - 2, 9, 3, "h");
      g.rect(CX - 3, hy - 3, 6, 1, "h");
      g.rect(CX - 5, hy - 4, 4, 2, "h");
      g.rect(CX - 7, hy - 3, 2, 2, "h");
      g.rect(CX - 4, hy + 1, 9, 1, "H");
      g.rect(CX + 2, hy - 2, 3, 3, "H");
      g.rect(CX - 3, hy - 2, 2, 1, "j");
      g.rect(CX - 9, hy - 2, 2, 2, "a");
      g.set(CX - 9, hy - 2, "j");
      break;
    }
    case "bald": {
      // A shiny pate with hair around the sides.
      g.rect(CX - 3, hy - 2, 7, 3, "s");
      g.rect(CX - 2, hy - 3, 5, 1, "s");
      g.rect(CX - 2, hy - 2, 2, 1, "j");
      g.rect(CX - 4, hy, 2, 3, "b");
      g.rect(CX + 4, hy, 1, 2, "B");
      break;
    }
    case "hood": {
      // A cloth hood over the head and shoulders.
      g.rect(CX - 4, hy - 3, 8, 1, "h");
      g.rect(CX - 5, hy - 2, 10, 3, "h");
      g.rect(CX - 5, hy + 1, 2, 6, "h");
      g.rect(CX - 6, hy + 5, 3, 3, "H");
      g.rect(CX + 3, hy - 2, 2, 3, "H");
      g.rect(CX - 4, hy - 2, 2, 1, "j");
      g.rect(CX - 1, hy + 1, 4, 1, "H");
      break;
    }
  }

  // Front arm, and the pickaxe.
  if (pose.pick === undefined) {
    const sx = Math.round(pose.swing);
    g.rect(CX + 3 + sx, armY, 2, 3, "t");
    g.set(CX + 4 + sx, armY, "T");
    g.rect(CX + 3 + sx, armY + 3, 2, 1, "s");
    if (!pose.sack) {
      // The pick hangs from the hand.
      g.line(CX + 4 + sx, armY + 3, CX + 7 + sx, armY - 1, "w");
      g.line(CX + 6 + sx, armY - 3, CX + 9 + sx, armY, "m");
      g.set(CX + 9 + sx, armY, "M");
    }
  } else {
    paintPick(g, pose.pick, armY, true);
  }

  g.outline("k", false, "f");
  return g;
}

/** The pickaxe held in both hands; drawn twice, behind the body when raised and in front otherwise. */
function paintPick(g: KeyGrid, angle: number, armY: number, front: boolean): void {
  // Per angle: hands' position relative to the shoulder, handle direction.
  const grips: readonly (readonly [number, number, number, number])[] = [
    [1, -2, -0.8, -0.6],
    [3, -2, 0.6, -0.8],
    [4, 0, 1, 0],
    [4, 1, 0.8, 0.6],
    [4, 2, 0.45, 0.9],
  ];
  const [gx, gy, dx, dy] = grips[angle] ?? [4, 0, 1, 0];
  const hx = CX + gx;
  const hy = armY + 1 + gy;
  const behind = angle <= 1;
  if (behind !== front) {
    const length = angle === 0 ? 9 : 7;
    const ex = hx + dx * length;
    const ey = hy + dy * length;
    g.line(hx, hy, ex, ey, "w");
    // The head lies across the handle's end, its long point curving forward.
    g.line(ex - dy * 2, ey + dx * 2, ex + dy * 4, ey - dx * 4, "m");
    g.line(ex - dy * 2 - dx, ey + dx * 2 - dy, ex + dy * 1 - dx, ey - dx * 1 - dy, "m");
    g.set(Math.round(ex + dy * 4), Math.round(ey - dx * 4), "M");
  }
  if (front) {
    // The arm reaches from the shoulder to the hands.
    g.line(CX + 2, armY, hx - 1, hy, "t");
    g.line(CX + 3, armY, hx, hy, "t");
    g.set(CX + 2, armY + 1, "T");
    g.rect(hx - 1, hy, 2, 1, "s");
  }
}

/** The palette of one dwarf. */
export function lookPalette(look: Look): Record<string, string> {
  const hat = HATS[look.hat] ?? "cap";
  const skin = ramp(SKINS[look.skin] ?? SKINS[0]);
  const beard = ramp(BEARD_COLOURS[look.beardColour] ?? BEARD_COLOURS[0]);
  const hatBase = isHelmet(hat) ? (METALS[look.hatColour] ?? METALS[0]) : (CLOTHS[look.hatColour] ?? CLOTHS[0]);
  const hatRamp = ramp(hatBase);
  const accent = hat === "horned" ? ramp("#e8dcc0") : hat === "crested" ? ramp("#b8382e") : hat === "cap" ? ramp("#f0ece0") : ramp(shade(hatBase, -0.4));
  const shirt = ramp(SHIRTS[look.shirt] ?? SHIRTS[0]);
  const trousers = ramp(TROUSERS[look.trousers] ?? TROUSERS[0]);
  const boots = ramp(BOOTS[look.boots] ?? BOOTS[0]);
  return {
    k: "#1a1220",
    s: skin[2],
    S: skin[1],
    r: mix(skin[2], "#e04848", 0.35),
    e: "#1a1220",
    b: beard[2],
    B: beard[1],
    c: beard[3],
    h: hatRamp[2],
    H: hatRamp[1],
    j: hatRamp[4],
    a: accent[2],
    A: accent[1],
    t: shirt[2],
    T: shirt[1],
    u: shirt[3],
    p: trousers[2],
    P: trousers[1],
    o: boots[2],
    O: boots[1],
    l: "#3a2418",
    g: "#e8c25a",
    w: "#9a6a3a",
    W: "#6a4424",
    m: "#a8aeb8",
    M: "#f0f4ff",
    F: "#f0e6c8",
    f: "#ffd86a",
    q: "#b89a6a",
    Q: "#8a6f45",
  };
}

const STAND: Pose = { bob: 0, backFoot: 0, frontFoot: 0, backLift: 0, frontLift: 0, swing: 0, blink: false, sack: false };

/** Frames of each animation. */
function animations(look: Look): Record<string, SpriteFrames> {
  const frames = (poses: readonly Pose[]): SpriteFrames => poses.map((pose) => paintFigure(look, pose).toRows());
  const walk = (sack: boolean): Pose[] => [
    { ...STAND, sack, backFoot: -1, frontFoot: 1, swing: 1 },
    { ...STAND, sack, bob: 1, backFoot: 0, frontFoot: 0, frontLift: 1, swing: 0 },
    { ...STAND, sack, backFoot: 1, frontFoot: -1, swing: -1 },
    { ...STAND, sack, bob: 1, backFoot: 0, frontFoot: 0, backLift: 1, swing: 0 },
  ];
  return {
    idle: frames([STAND, { ...STAND, blink: true }]),
    walk: frames(walk(false)),
    carry: frames(walk(true)),
    // Raise, swing, strike.
    mine: frames([
      { ...STAND, pick: 0, bob: 1 },
      { ...STAND, pick: 2 },
      { ...STAND, pick: 4, backFoot: -1 },
    ]),
  };
}

export function dwarfSheet(look: Look): SheetSpec {
  return {
    palette: lookPalette(look),
    sprites: animations(look),
    cellWidth: DWARF_W,
    cellHeight: DWARF_H + 2,
    footX: CX,
    footY: DWARF_H - 1,
    shadow: { rx: 5, ry: 1, color: "rgba(10, 4, 20, 0.4)" },
    flash: { outlineKey: "k", outline: "#ffffff", fill: "#fff6d0" },
  };
}
