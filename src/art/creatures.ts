// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The enemies, painted in code like the dwarves: goblins in a few skins,
// rags and weapons, and beetles in a few shells, with or without a horn.
// Each comes walking (4 frames) and attacking (2 frames), facing right.
//
// Their eyes (and the beetles' shell spots) also come as separate glow
// sprites, drawn additively after the darkness so enemies stay visible
// out of the light; goblins glow in two dots, beetles in a ring of spots,
// so the shape tells them apart, not only the colour.
//
// The deeper biomes add lurkers (cave spiders with a row of eyes),
// shellbacks (beetles under ridged, spiked plates), sappers (goblins with a
// powder keg and a lit fuse) and cutpurses (hooded goblins with a sack).

import type { SheetSpec, SpriteFrames } from "../engine/sprites.ts";
import { KeyGrid, mix, ramp } from "./paint.ts";

const GOBLIN_SKINS = ["#6aa83a", "#8a9e34", "#4f9068"] as const;
const GOBLIN_RAGS = ["#a33a2e", "#6a4a2e", "#4a5a7a", "#8a7a3a"] as const;
const WEAPONS = ["club", "dagger", "spear"] as const;
const BEETLE_SHELLS = ["#6b4a8f", "#2e6e6a", "#8a5a2e"] as const;
const LURKER_BODIES = ["#3a3040", "#4a3a2a", "#2a3a3a"] as const;
const SHELLBACK_PLATES = ["#5a6a7a", "#7a6a50"] as const;

export const GOBLIN_LOOKS = GOBLIN_SKINS.length * GOBLIN_RAGS.length * WEAPONS.length;
export const BEETLE_LOOKS = BEETLE_SHELLS.length * 2;
export const LURKER_LOOKS = LURKER_BODIES.length;
export const SHELLBACK_LOOKS = SHELLBACK_PLATES.length;
export const SAPPER_LOOKS = GOBLIN_SKINS.length;
export const CUTPURSE_LOOKS = GOBLIN_SKINS.length;

/** Sprite name prefix and number of looks per enemy kind (sim/enemies.ts order); glows are <prefix>Glow. */
export const ENEMY_ART: readonly { readonly prefix: string; readonly looks: number }[] = [
  { prefix: "goblin", looks: GOBLIN_LOOKS },
  { prefix: "beetle", looks: BEETLE_LOOKS },
  { prefix: "lurker", looks: LURKER_LOOKS },
  { prefix: "shellback", looks: SHELLBACK_LOOKS },
  { prefix: "sapper", looks: SAPPER_LOOKS },
  { prefix: "cutpurse", looks: CUTPURSE_LOOKS },
];

const W = 22;
const H = 20;
const CX = 11;
const GROUND = H - 1;

/** Where the glow is centred, relative to the feet, per enemy kind (art pixels). */
export const GLOW_CENTRE: readonly (readonly [number, number])[] = [
  [2, -11],
  [3, -4],
  [4, -6],
  [6, -5],
  [2, -11],
  [2, -11],
];

interface Pose {
  readonly bob: number;
  /** Leg phase: offsets of the two feet. */
  readonly a: number;
  readonly b: number;
  /** Weapon raised (attack wind-up) or struck. */
  readonly attack: 0 | 1 | 2;
}

const WALK: readonly Pose[] = [
  { bob: 0, a: -1, b: 1, attack: 0 },
  { bob: 1, a: 0, b: 0, attack: 0 },
  { bob: 0, a: 1, b: -1, attack: 0 },
  { bob: 1, a: 0, b: 0, attack: 0 },
];
const ATTACK: readonly Pose[] = [
  { bob: 1, a: -1, b: 0, attack: 1 },
  { bob: 0, a: 0, b: 1, attack: 2 },
];

/**
 * Keys: k outline; g/G/v skin base, shade, light; r/R rags; w wood;
 * m/M metal; e eyes (glow), n teeth, x mouth.
 */
function paintGoblin(weapon: (typeof WEAPONS)[number] | "none", pose: Pose, glowOnly: boolean, gear?: "keg" | "hood"): KeyGrid {
  const g = new KeyGrid(W, H);
  const y = -pose.bob;
  // On the back: a sapper's powder keg with a fizzing fuse, or a cutpurse's sack.
  if (gear === "keg") {
    g.rect(CX - 7, GROUND - 11 + y, 5, 6, "w");
    g.rect(CX - 7, GROUND - 10 + y, 5, 1, "M");
    g.rect(CX - 7, GROUND - 7 + y, 5, 1, "M");
    g.line(CX - 5, GROUND - 12 + y, CX - 4, GROUND - 14 + y, "x");
    g.set(CX - 4, GROUND - 15 + y, "e");
  } else if (gear === "hood") {
    g.ellipse(CX - 5, GROUND - 8 + y, 2, 3, "R");
    g.set(CX - 5, GROUND - 11 + y, "w");
  }
  // Back arm.
  g.rect(CX - 3, GROUND - 7 + y, 1, 3, "G");
  // Thin legs and big bare feet.
  const leg = (x: number, key: string): void => {
    g.rect(x, GROUND - 3, 1, 2, key);
    g.rect(x, GROUND - 1, 3, 2, key);
  };
  leg(CX - 2 + pose.a, "G");
  leg(CX + 1 + pose.b, "g");
  // A hunched body in rags, a rope belt.
  g.rect(CX - 2, GROUND - 8 + y, 5, 5, "r");
  g.rect(CX - 3, GROUND - 5 + y, 7, 2, "r");
  g.rect(CX + 2, GROUND - 8 + y, 1, 5, "R");
  g.set(CX - 2, GROUND - 3 + y, "R");
  g.set(CX + 1, GROUND - 3 + y, "R");
  g.rect(CX - 2, GROUND - 6 + y, 5, 1, "w");
  // A big head, low on the shoulders, with long ears.
  const hy = GROUND - 14 + y;
  g.rect(CX - 3, hy + 1, 8, 5, "g");
  g.rect(CX - 2, hy, 6, 1, "g");
  g.rect(CX - 2, hy + 6, 6, 1, "G");
  g.rect(CX - 3, hy + 1, 1, 2, "v");
  g.rect(CX - 2, hy, 2, 1, "v");
  g.rect(CX + 4, hy + 2, 1, 4, "G");
  // Ears: long and drooping back, one up front.
  g.line(CX - 4, hy + 2, CX - 7, hy, "g");
  g.set(CX - 5, hy + 2, "G");
  g.line(CX + 5, hy + 1, CX + 7, hy - 1, "g");
  // A hooked nose and a wide grin with a tooth.
  g.rect(CX + 5, hy + 3, 1, 2, "g");
  g.set(CX + 6, hy + 4, "G");
  g.rect(CX + 1, hy + 5, 3, 1, "x");
  g.set(CX + 2, hy + 5, "n");
  // Glowing eyes.
  g.set(CX + 1, hy + 2, "e");
  g.set(CX + 3, hy + 2, "e");
  if (gear === "hood") {
    // A hood pulled low over the head and ears.
    g.rect(CX - 3, hy - 1, 8, 2, "R");
    g.rect(CX - 4, hy, 2, 5, "R");
    g.set(CX + 5, hy + 1, "R");
  }

  // Front arm and the weapon.
  const ax = CX + 2;
  const ay = GROUND - 7 + y;
  const [hx, hy2] = pose.attack === 1 ? [ax + 1, ay - 3] : pose.attack === 2 ? [ax + 3, ay + 1] : [ax + 2, ay + 1];
  g.line(ax, ay, hx, hy2, "g");
  const up = pose.attack === 1;
  const down = pose.attack === 2;
  switch (weapon) {
    case "none":
      break;
    case "club":
      if (up) {
        g.line(hx, hy2, hx - 2, hy2 - 4, "w");
        g.rect(hx - 4, hy2 - 7, 3, 3, "w");
      } else if (down) {
        g.line(hx, hy2, hx + 4, hy2 + 1, "w");
        g.rect(hx + 4, hy2, 3, 3, "w");
      } else {
        g.line(hx, hy2, hx + 2, hy2 - 4, "w");
        g.rect(hx + 1, hy2 - 7, 3, 3, "w");
      }
      break;
    case "dagger":
      if (up) g.line(hx, hy2 - 1, hx, hy2 - 4, "M");
      else g.line(hx + 1, hy2, hx + 4, hy2 - (down ? -1 : 1), "M");
      break;
    case "spear": {
      const [dx, dy] = up ? [1, -1] : down ? [1, 0.25] : [0.35, -1];
      g.line(hx - dx * 4, hy2 - dy * 4, hx + dx * 7, hy2 + dy * 7, "w");
      g.set(hx + dx * 8, hy2 + dy * 8, "M");
      g.set(hx + dx * 9, hy2 + dy * 9, "M");
      break;
    }
  }
  g.rect(hx, hy2, 1, 1, "g");

  if (glowOnly) return onlyKey(g, "e");
  g.outline("k");
  return g;
}

/**
 * Keys: k outline; b/B/c shell base, shade, light; d belly and legs;
 * e eyes and shell spots (glow); h horn.
 */
function paintBeetle(horn: boolean, pose: Pose, glowOnly: boolean): KeyGrid {
  const g = new KeyGrid(W, H);
  const y = -pose.bob;
  const cy = GROUND - 4 + y;
  // Six legs, three a side, stepping in alternation.
  for (let k = 0; k < 3; k++) {
    const lx = CX - 4 + k * 4;
    const step = (k % 2 === 0 ? pose.a : pose.b) * 1;
    g.line(lx, cy + 1, lx - 1 + step, GROUND, "d");
    g.line(lx + 1, cy - 2, lx + 2 + step, cy - 4, "d");
  }
  // The shell: two wing cases with a seam, a sheen top-left.
  g.ellipse(CX - 1, cy - 1, 6, 3, "b");
  g.rect(CX - 6, cy + 1, 11, 1, "B");
  g.rect(CX - 4, cy + 2, 7, 1, "B");
  g.line(CX - 6, cy - 1, CX + 5, cy - 1, "B");
  g.rect(CX - 4, cy - 3, 3, 1, "c");
  g.set(CX - 5, cy - 2, "c");
  // Glowing spots on the shell.
  g.set(CX - 3, cy, "e");
  g.set(CX + 1, cy, "e");
  g.set(CX - 1, cy - 2, "e");
  // The head with mandibles, and the eyes.
  g.rect(CX + 5, cy - 2, 3, 3, "d");
  g.set(CX + 6, cy - 1, "e");
  g.line(CX + 8, cy - 1, CX + 9, cy, "d");
  g.line(CX + 8, cy + 1, CX + 9, cy + 1, "d");
  if (pose.attack === 2) g.set(CX + 10, cy, "d");
  if (horn) {
    g.line(CX + 7, cy - 3, CX + 9, cy - 6, "h");
    g.set(CX + 8, cy - 6, "h");
  } else {
    // Feelers.
    g.line(CX + 7, cy - 3, CX + 10, cy - 5, "d");
  }
  if (glowOnly) return onlyKey(g, "e");
  g.outline("k");
  return g;
}

/**
 * A lurker: a cave spider, low and wide. Keys: k outline; b/B/c body base,
 * shade, light; d legs; e eyes (a row of four, glowing); n fangs.
 */
function paintLurker(pose: Pose, glowOnly: boolean): KeyGrid {
  const g = new KeyGrid(W, H);
  const y = -pose.bob;
  const cy = GROUND - 5 + y;
  // Eight legs, bent high, four a side.
  for (let k = 0; k < 4; k++) {
    const step = (k % 2 === 0 ? pose.a : pose.b) * 1;
    const lx = CX - 5 + k * 3;
    g.line(lx, cy, lx - 2, cy - 3, "d");
    g.line(lx - 2, cy - 3, lx - 3 + step, GROUND, "d");
    g.line(lx + 1, cy, lx + 3, cy - 2, "d");
    g.line(lx + 3, cy - 2, lx + 4 + step, GROUND, "d");
  }
  // A round abdomen behind, a smaller head in front.
  g.ellipse(CX - 3, cy - 1, 4, 3, "b");
  g.rect(CX - 6, cy + 1, 6, 1, "B");
  g.rect(CX - 5, cy - 3, 2, 1, "c");
  g.ellipse(CX + 3, cy, 2, 2, "b");
  g.set(CX + 4, cy + 1, "B");
  // Fangs, longer when it strikes.
  g.set(CX + 5, cy + 2, "n");
  if (pose.attack === 2) g.set(CX + 6, cy + 3, "n");
  // A row of eyes.
  g.set(CX + 2, cy - 1, "e");
  g.set(CX + 3, cy - 2, "e");
  g.set(CX + 4, cy - 1, "e");
  g.set(CX + 5, cy - 1, "e");
  if (glowOnly) return onlyKey(g, "e");
  g.outline("k");
  return g;
}

/**
 * A shellback: a big beetle under ridged plates with spikes along the top.
 * Keys as the beetle's; s spikes.
 */
function paintShellback(pose: Pose, glowOnly: boolean): KeyGrid {
  const g = new KeyGrid(W, H);
  const y = -pose.bob;
  const cy = GROUND - 5 + y;
  for (let k = 0; k < 3; k++) {
    const lx = CX - 5 + k * 4;
    const step = (k % 2 === 0 ? pose.a : pose.b) * 1;
    g.line(lx, cy + 2, lx - 1 + step, GROUND, "d");
  }
  // A tall, plated shell: three bands, each with a ridge.
  g.ellipse(CX - 1, cy - 1, 7, 4, "b");
  for (const bx of [CX - 5, CX - 1, CX + 3]) {
    g.line(bx, cy - 4, bx, cy + 2, "B");
    g.set(bx - 1, cy - 3, "c");
  }
  g.rect(CX - 7, cy + 2, 13, 1, "B");
  // Spikes along the top.
  for (const sx of [CX - 5, CX - 2, CX + 1, CX + 4]) {
    g.set(sx, cy - 5, "s");
    g.set(sx, cy - 6, "s");
  }
  // A low head with a heavy jaw, and two eyes.
  g.rect(CX + 6, cy - 1, 3, 3, "d");
  g.set(CX + 7, cy, "e");
  g.line(CX + 9, cy + 1, CX + 10, cy + (pose.attack === 2 ? 2 : 1), "d");
  if (glowOnly) return onlyKey(g, "e");
  g.outline("k");
  return g;
}

function onlyKey(g: KeyGrid, key: string): KeyGrid {
  const out = new KeyGrid(g.width, g.height);
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (g.get(x, y) === key) out.set(x, y, key);
  return out;
}

const rows = (grids: KeyGrid[]): SpriteFrames => grids.map((grid) => grid.toRows());

/** Sprite names: goblin<look>, beetle<look>, each with walk frames 0-3 and attack frames 4-5. */
export function goblinName(look: number): string {
  return `goblin${look % GOBLIN_LOOKS}`;
}

export function beetleName(look: number): string {
  return `beetle${look % BEETLE_LOOKS}`;
}

/** Sprite name of look `look` of enemy kind `kind`. */
export function enemyName(kind: number, look: number): string {
  const art = ENEMY_ART[kind] ?? ENEMY_ART[0];
  return `${art?.prefix ?? "goblin"}${look % (art?.looks ?? 1)}`;
}

/** The palette keys of each variant are renamed so all fit one sheet. */
function creatureSpec(): SheetSpec {
  const palette: Record<string, string> = {
    k: "#140e18",
    e: "#ffd34a",
    "*": mix("#7ff0c8", "#ffffff", 0.2),
    x: "#3a1418",
    n: "#f0ead0",
    w: "#7a5232",
    M: "#c9ccd4",
    d: "#2a2030",
    h: "#d8cfb8",
    s: "#e8e0d0",
    "+": "#ff5a4a",
  };
  const sprites: Record<string, SpriteFrames> = {};
  // Variant colours use keys from a pool of letters not otherwise used.
  const pool = [..."ABCDEFGIJLNOPQRSTUVYZabcfgijlopqrstuvyz0123456789"].filter((c) => !(c in palette));
  let next = 0;
  const key = (colour: string): string => {
    const found = Object.entries(palette).find(([, c]) => c === colour);
    if (found) return found[0];
    const k = pool[next++];
    if (k === undefined) throw new Error("creature palette is full");
    palette[k] = colour;
    return k;
  };
  const recolour = (frames: SpriteFrames, map: Record<string, string>): SpriteFrames =>
    frames.map((frame) => frame.map((row) => [...row].map((c) => map[c] ?? c).join("")));

  for (const weapon of WEAPONS) {
    const frames = rows([...WALK, ...ATTACK].map((pose) => paintGoblin(weapon, pose, false)));
    GOBLIN_SKINS.forEach((skin, s) => {
      GOBLIN_RAGS.forEach((rag, r) => {
        const sk = ramp(skin);
        const rg = ramp(rag);
        const look = (WEAPONS.indexOf(weapon) * GOBLIN_SKINS.length + s) * GOBLIN_RAGS.length + r;
        sprites[goblinName(look)] = recolour(frames, { g: key(sk[2]), G: key(sk[1]), v: key(sk[3]), r: key(rg[2]), R: key(rg[1]) });
      });
    });
  }
  for (const horn of [false, true]) {
    const frames = rows([...WALK, ...ATTACK].map((pose) => paintBeetle(horn, pose, false)));
    BEETLE_SHELLS.forEach((shell, s) => {
      const sh = ramp(shell);
      sprites[beetleName((horn ? 1 : 0) * BEETLE_SHELLS.length + s)] = recolour(frames, { b: key(sh[2]), B: key(sh[1]), c: key(sh[4]), e: "*" });
    });
  }
  const lurker = rows([...WALK, ...ATTACK].map((pose) => paintLurker(pose, false)));
  LURKER_BODIES.forEach((body, k) => {
    const b = ramp(body);
    sprites[enemyName(2, k)] = recolour(lurker, { b: key(b[2]), B: key(b[1]), c: key(b[4]), e: "+" });
  });
  const shellback = rows([...WALK, ...ATTACK].map((pose) => paintShellback(pose, false)));
  SHELLBACK_PLATES.forEach((plate, k) => {
    const b = ramp(plate);
    sprites[enemyName(3, k)] = recolour(shellback, { b: key(b[2]), B: key(b[1]), c: key(b[4]), e: "*" });
  });
  const sapper = rows([...WALK, ...ATTACK].map((pose) => paintGoblin("none", pose, false, "keg")));
  const cutpurse = rows([...WALK, ...ATTACK].map((pose) => paintGoblin("dagger", pose, false, "hood")));
  GOBLIN_SKINS.forEach((skin, k) => {
    const sk = ramp(skin);
    const rag = ramp(GOBLIN_RAGS[k % GOBLIN_RAGS.length] ?? "#6a4a2e");
    const cloak = ramp("#3a3448");
    sprites[enemyName(4, k)] = recolour(sapper, { g: key(sk[2]), G: key(sk[1]), v: key(sk[3]), r: key(rag[2]), R: key(rag[1]) });
    sprites[enemyName(5, k)] = recolour(cutpurse, { g: key(sk[2]), G: key(sk[1]), v: key(sk[3]), r: key(cloak[2]), R: key(cloak[1]) });
  });
  // Glows: goblin eyes are warm, beetle spots cold, lurker eyes red.
  sprites["goblinGlow"] = rows([...WALK, ...ATTACK].map((pose) => paintGoblin("club", pose, true)));
  sprites["beetleGlow"] = recolour(rows([...WALK, ...ATTACK].map((pose) => paintBeetle(false, pose, true))), { e: "*" });
  sprites["lurkerGlow"] = recolour(rows([...WALK, ...ATTACK].map((pose) => paintLurker(pose, true))), { e: "+" });
  sprites["shellbackGlow"] = recolour(rows([...WALK, ...ATTACK].map((pose) => paintShellback(pose, true))), { e: "*" });
  sprites["sapperGlow"] = rows([...WALK, ...ATTACK].map((pose) => paintGoblin("none", pose, true, "keg")));
  sprites["cutpurseGlow"] = rows([...WALK, ...ATTACK].map((pose) => paintGoblin("dagger", pose, true, "hood")));
  return {
    palette,
    sprites,
    cellWidth: W,
    cellHeight: H + 2,
    footX: CX,
    footY: GROUND,
    shadow: { rx: 5, ry: 1, color: "rgba(10, 4, 20, 0.4)" },
    flash: { outlineKey: "k", outline: "#ffffff", fill: "#fff6d0" },
  };
}

export const CREATURES: SheetSpec = creatureSpec();
/** First attack frame. */
export const ATTACK_FRAME = WALK.length;
