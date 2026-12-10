// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Small animals that make the town and the mine feel lived in: hens, a
// cat, a dog, ducks, crows and a mountain goat in the town; rats, bats,
// spiders and moths in the mine. All face right (the sheet mirrors them),
// as text maps of palette keys like every sprite ('.' or ' ' is clear;
// rows are padded to the widest).

import type { SheetSpec, SpriteFrames } from "../engine/sprites.ts";

const PALETTE: Readonly<Record<string, string>> = {
  o: "#1a1220",
  w: "#f0ece0",
  W: "#bcb4a6",
  n: "#b86e36",
  N: "#7e4824",
  r: "#d8382a",
  y: "#f0b030",
  k: "#140e18",
  g: "#6e6876",
  G: "#4a4452",
  c: "#e08a3a",
  C: "#a85a22",
  e: "#d8e848",
  b: "#8e5c32",
  B: "#5e3a20",
  t: "#e0c090",
  d: "#2e7a4a",
  D: "#8a6a4a",
  E: "#5e4a36",
  q: "#2e2a36",
  Q: "#4a4456",
  p: "#e0a0a0",
  s: "#7a7078",
  S: "#544c5a",
  v: "#3e3048",
  V: "#2a2034",
  R: "#ff5a40",
  m: "#efe4c8",
  h: "#b0a080",
};

/** Pads rows to the widest and turns spaces into clear pixels. */
function grid(rows: readonly string[]): string[] {
  const width = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => r.padEnd(width, " ").replaceAll(" ", "."));
}
const frames = (...maps: (readonly string[])[]): SpriteFrames => maps.map(grid);
/** The same frames with some palette keys swapped (a brown hen from a white one, ...). */
const recolour = (maps: SpriteFrames, swap: Readonly<Record<string, string>>): SpriteFrames =>
  maps.map((rows) => rows.map((row) => [...row].map((k) => swap[k] ?? k).join("")));

// --- On the ground --------------------------------------------------------------

const HEN_BODY = [
  "wo  owwo ",
  "wwoowwwo ",
  "owwwWwwo ",
  " oWWWWo  ",
];
const HEN = frames(
  ["      rr ", "     owwo", "o    owky", ...HEN_BODY, "  y  y   "],
  ["      rr ", "     owwo", "o    owky", ...HEN_BODY, "   yy    "],
  // Pecking: head down at the ground.
  ["         ", "         ", "o        ", "wo  oooo ", "wwowwwwwo", "owwwWwwwor", " oWWWWowky", "  y  y oo "],
);
const BROWN_HEN = recolour(HEN, { w: "n", W: "N" });

const CAT_GREY = frames(
  // Sitting, the tail round its feet.
  ["    o o ", "   ogogo", "   ogeGo", "   oggGo", "o  ogggo", "go ogggo", " goggggo", "  oooooo"],
  // Walking.
  ["o      o o ", "go    ogogo", " goooogggeo", "  oggggggGo", "  ogo  ogo ", "  oo   oo  "],
  ["o      o o ", "go    ogogo", " goooogggeo", "  oggggggGo", "   ogoogo  ", "   oo oo   "],
  // Asleep, curled up.
  ["  oooo  ", " ogggggo", "oggGgggo", "ogggggGo", " oooooo "],
);
const CAT_GINGER = recolour(CAT_GREY, { g: "c", G: "C" });

const DOG = frames(
  ["         oo   ", "o       obBo  ", "bo      obkboo", " bo ooooobbbbk", "  obbbbbbbbBo ", "  obbbbbbbbo  ", "  obo    obo  ", "  oo     oo   "],
  ["         oo   ", "        obBo  ", "o       obkboo", "bboooooobbbbbk", "  obbbbbbbbBo ", "  obbbbbbbbo  ", "   obo  obo   ", "   oo   oo    "],
  // Sitting, tail wagging.
  ["     oo   ", "    obBo  ", "    obkboo", "    obbbbk", "o  obbbo  ", "bo obbtbo ", " bobbbbbo ", "  oooooo  "],
);

const DUCK = frames(
  ["     oo   ", "    oddo  ", "    odkoyy", "o   oddo  ", "Doooodo   ", "oDDDDDDo  ", " oEEEEEo  "],
  ["          ", "     oo   ", "    oddo  ", "o   odkoyy", "Doooodo   ", "oDDDDDDo  ", " oEEEEEo  "],
);

const CROW = frames(
  ["    oo  ", "   oqkoy", "o oqqqo ", "qoqqqQo ", " oqqqo  ", "  y y   "],
  // Pecking.
  ["        ", "        ", "o  ooo  ", "qooqqqo ", " oqqqQqo", "  oqqoky", "  y y oo"],
);

const GOAT = frames(
  [
    "        oo   ",
    "       oGGo  ",
    "       oGwwo ",
    "       owkwwo",
    "o     owwwWWo",
    "wooooowwwoWo ",
    " owwwwwwwo   ",
    " owwwwwwWo   ",
    " owo  owo    ",
    " owo  owo    ",
    " oo   oo     ",
  ],
  // Grazing: head down.
  [
    "             ",
    "             ",
    "             ",
    "o            ",
    "wooooooooo   ",
    " owwwwwwwwoo ",
    " owwwwwwwGGo ",
    " owwwwwWwowwo",
    " owo  owoowko",
    " owo  owo oWo",
    " oo   oo     ",
  ],
)

const RAT = frames(
  ["      op   ", "  oossssso ", "ppossssssko", "  osoooso  "],
  ["      op   ", "  oossssso ", "ppossssssko", "   oosoo   "],
  // Sniffing, up on its haunches.
  ["      op ", "     osso", "  oossskp", "ppossssSo", "  oosooo "],
);

// --- In the air -----------------------------------------------------------------

const BAT = frames(
  ["V       V", "VV     VV", " VVovoVV ", "   oRo   ", "    o    "],
  ["         ", "         ", "VVVovoVVV", " V oRo V ", "    o    "],
  ["         ", "   ovo   ", " VVoRoVV ", "VV  o  VV", "V       V"],
);

const CROW_FLYING = frames(
  ["qq     qq", " qq   qq ", "  qqqqqqy", "    q    "],
  ["         ", "  qqqqqqy", " qq   qq ", "qq     qq"],
);

const MOTH = frames(["m m", "hmh"], [" m ", "mhm"]);

const SPIDER = frames(["o o o", " oko ", "okkko", "o o o"], [" o o ", "ooko ", "okkko", " o o "]);

/** Critters that walk the ground: with a little shadow under their feet. */
export const GROUND_CRITTERS: SheetSpec = {
  palette: PALETTE,
  sprites: { hen: HEN, brownHen: BROWN_HEN, cat: CAT_GREY, gingerCat: CAT_GINGER, dog: DOG, duck: DUCK, crow: CROW, goat: GOAT, rat: RAT },
  cellWidth: 16,
  cellHeight: 12,
  footX: 8,
  footY: 10,
  shadow: { rx: 3, ry: 1, color: "rgba(20, 12, 40, 0.3)" },
};

/** Critters in the air (no shadow at their feet; the scene casts one on the ground). */
export const FLYING_CRITTERS: SheetSpec = {
  palette: PALETTE,
  sprites: { bat: BAT, crow: CROW_FLYING, moth: MOTH, spider: SPIDER },
  cellWidth: 11,
  cellHeight: 7,
  footX: 5,
  footY: 5,
};

/** Frames of each walking critter: walk cycle, then the idle pose(s). */
export const CritterFrame = {
  Walk0: 0,
  Walk1: 1,
  /** Hens and crows peck, cats sit (frame 0) or sleep (3), the dog sits (2), the goat grazes, rats sniff. */
  Hen: { walk: [0, 1], peck: 2 },
  Cat: { sit: 0, walk: [1, 2], sleep: 3 },
  Dog: { walk: [0, 1], sit: 2 },
  Rat: { run: [0, 1], sniff: 2 },
} as const;
