// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Placeholder creatures as text maps ('.' is transparent).

import type { SheetSpec } from "../engine/sprites.ts";

export const CREATURE_PALETTE = {
  k: "#1b1420", // outline
  g: "#5f9e3a", // goblin skin
  G: "#86c24f",
  r: "#a33a2e", // cloth
  y: "#e8c25a", // eyes, metal
  b: "#6b4a8f", // beetle shell
  B: "#9a74c4",
  s: "#c79a72", // dwarf skin
  h: "#e2e0d8", // beard
  m: "#7a7f8a", // helmet
  w: "#3d5fa6", // tunic
  o: "#8a6a3a", // wood
  i: "#c9ccd4", // iron
  e: "#ffd34a", // glowing eyes
  a: "#7ff0c8", // glowing antenna tips
  n: "#b89a6a", // sack
  N: "#8a6f45",
} as const;

const GOBLIN = [
  ["...kkkk...", "..kGGGGk..", ".kGyGGyGk.", "kgGGGGGGgk", ".kgGkkGgk.", "..kgggggk.", ".krrrrrrk.", "kgkrrrrkgk", ".k.krrk.k.", "...kgkgk..", "...kk.kk.."],
  ["...kkkk...", "..kGGGGk..", ".kGyGGyGk.", "kgGGGGGGgk", ".kgGkkGgk.", "..kgggggk.", ".krrrrrrk.", "kgkrrrrkgk", ".k.krrk.k.", "..kgk.kgk.", "..kk...kk."],
];

const BEETLE = [
  ["..k....k..", "...k..k...", "..kkkkkk..", ".kBBkkBBk.", "kBBBkkBBBk", "kbBBkkBBbk", "kbbBkkBbbk", ".kbbkkbbk.", "k.kkkkkk.k", ".k.k..k.k."],
  ["..k....k..", "...k..k...", "..kkkkkk..", ".kBBkkBBk.", "kBBBkkBBBk", "kbBBkkBBbk", "kbbBkkBbbk", ".kbbkkbbk.", ".kkkkkkkk.", "k.k....k.k"],
];

const DWARF = [
  ["...kkkk...", "..kmmmmk..", ".kmmymmmk.", ".kssssssk.", ".kshhhhsk.", "kwkhhhhkwk", "kwwkhhkwwk", ".kwwwwwwk.", ".kwyyyywk.", "..kmk.kmk.", "..kk..kk.."],
  ["...kkkk...", "..kmmmmk..", ".kmmymmmk.", ".kssssssk.", ".kshhhhsk.", "kwkhhhhkwk", "kwwkhhkwwk", ".kwwwwwwk.", ".kwyyyywk.", ".kmk..kmk.", ".kk....kk."],
];

/** Swinging the pickaxe: raised, then struck. */
const DWARF_MINE = [
  ["........iii.", "....kkkk.o..", "...kmmmmko..", "..kmmymmmko.", "..kssssssko.", "..kshhhhsk..", ".kwkhhhhkwk.", ".kwwkhhkwwk.", "..kwwwwwwk..", "..kwyyyywk..", "...kmk.kmk..", "...kk..kk..."],
  ["............", "....kkkk....", "...kmmmmk...", "..kmmymmmk..", "..kssssssk..", "..kshhhhsk..", ".kwkhhhhkwko", ".kwwkhhkwwko", "..kwwwwwwk.i", "..kwyyyywkii", "...kmk.kmk..", "...kk..kk..."],
];

/** A full sack, drawn above a dwarf's head. */
const SACK = [["..........", "..........", "..........", "..........", "...kkkk...", "..knnnNk..", "..knnnNk..", "...kkkk..."]];

/** Light parts that stay visible in the dark: eyes and antenna tips. */
const GOBLIN_EYES = GOBLIN.map((frame) => frame.map((row) => row.replace(/[^y]/g, ".").replace(/y/g, "e")));
const BEETLE_GLOW = BEETLE.map((frame) => [frame[0]?.replace(/k/g, "a") ?? "", ...frame.slice(1).map((row) => ".".repeat(row.length))]);

export const CREATURES: SheetSpec = {
  palette: CREATURE_PALETTE,
  sprites: {
    goblin: GOBLIN,
    beetle: BEETLE,
    dwarf: DWARF,
    dwarfMine: DWARF_MINE,
    sack: SACK,
    goblinEyes: GOBLIN_EYES,
    beetleGlow: BEETLE_GLOW,
  },
  cellWidth: 14,
  cellHeight: 14,
  footX: 7,
  footY: 12,
  shadow: { rx: 5, ry: 1, color: "rgba(0, 0, 0, 0.35)" },
  flash: { outlineKey: "k", outline: "#ffffff", fill: "#fff6d0" },
};
