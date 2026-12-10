// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Mine terrain for the 3/4 view, painted once into an atlas of 16 x 16
// cells: floor and rock variants, and overlays a chunk combines per tile
// from its neighbours: the rock's front face where the ground is open
// below it (with the strata and the ore showing), bevelled side edges and
// rims, rounded outer corners, contact shadows on the floor along rock,
// ore on the rock tops, cracks, the vault door, and the clutter on the
// floor (pebbles, bones, mushrooms, puddles, crystals, ...).
//
// Light comes from the upper left: rims and left edges catch it, right
// edges and faces are in shade.
//
// Every biome has its own colours for floor and rock (BIOME_PALETTES),
// and the hazards of the deeper ones their own overlays: spore pockets,
// springs, ember veins and rubble, plus the sheen of flooded floor.

import { bake } from "../engine/bake.ts";
import { Rng } from "../engine/rng.ts";
import { hash01, Painter, ramp, shade } from "./paint.ts";

/** Size of a tile in art pixels. */
export const TILE_PX = 16;
/** Height of a rock's front face, drawn on its lower part. */
export const FACE_PX = 8;

const FLOOR_VARIANTS = 6;
const ROCK_VARIANTS = 6;
const FACE_VARIANTS = 3;

/** Floor clutter, the glowing kinds last. */
export const DECOR = ["pebbles", "pebbles2", "rubble", "bones", "skull", "mushrooms", "puddle", "moss", "roots", "plank", "crack", "glowshrooms", "crystals"] as const;
/** First glowing kind in DECOR. */
export const GLOWING_DECOR = DECOR.indexOf("glowshrooms");

let next = 0;
const cells = (count: number): number => {
  const first = next;
  next += count;
  return first;
};

export const TerrainCell = {
  Floor: cells(FLOOR_VARIANTS),
  Rock: cells(ROCK_VARIANTS),
  Bedrock: cells(2),
  Face: cells(FACE_VARIANTS),
  BedrockFace: cells(1),
  EdgeLeft: cells(1),
  EdgeRight: cells(1),
  Rim: cells(1),
  /** Shade over rock with no open side: the mass recedes, the edges stand out. */
  RockDeep: cells(1),
  /** Outer corners of rock tops, rounded off: top-left, top-right. */
  CornerLeft: cells(1),
  CornerRight: cells(1),
  FloorShadowTop: cells(1),
  FloorShadowLeft: cells(1),
  FloorShadowRight: cells(1),
  /** Ore overlays on rock tops, in the order of the tile kinds Coal..Gem. */
  Ore: cells(4),
  /** Ore showing in the front face, same order. */
  FaceOre: cells(4),
  /** Cracks on rock being mined, light to heavy. */
  Crack: cells(3),
  /** A sealed vault: a carved door with a rune. */
  Vault: cells(1),
  /** Floor clutter, in the order of DECOR. */
  Decor: cells(DECOR.length),
  /** The glowing parts of glowing clutter, drawn additively over the dark. */
  DecorGlow: cells(DECOR.length - GLOWING_DECOR),
  /** The vault's rune alone, to glow. */
  VaultGlow: cells(1),
  /** The Heartstone: a great red crystal grown into the rock. */
  Heartstone: cells(1),
  /** Its bright core alone, to glow. */
  HeartGlow: cells(1),
  /** Hazard overlays on rock tops, in the order of the tile kinds Spore..Rubble; and in the front face. */
  Hazard: cells(4),
  FaceHazard: cells(4),
  /** The glowing parts of spore pockets and ember veins, drawn additively. */
  SporeGlow: cells(1),
  EmberGlow: cells(1),
  /** Water over flooded floor. */
  Wet: cells(1),
  /** A lair's nest: a heap of hide and bone round pale eggs; its eggs alone, to glow. */
  Nest: cells(1),
  NestGlow: cells(1),
  /** A stone wall the dwarves built: dressed blocks on top, and in its front face. */
  Wall: cells(1),
  WallFace: cells(1),
} as const;
const CELLS = next;

const T = TILE_PX;

export interface TerrainPalette {
  readonly floor: string;
  readonly rock: string;
  readonly bedrock: string;
  readonly face: string;
}

/** Floor and rock colours per biome (see sim/biomes.ts): halls, grotto, drowned, embers, heart. */
export const BIOME_PALETTES: readonly TerrainPalette[] = [
  { floor: "#2f2632", rock: "#5e5468", bedrock: "#2a2534", face: "#3a3046" },
  { floor: "#26302a", rock: "#4f6058", bedrock: "#222a28", face: "#31403a" },
  { floor: "#232c38", rock: "#4d5a72", bedrock: "#1f2532", face: "#2d3850" },
  { floor: "#33231f", rock: "#6a4c44", bedrock: "#2c1e1c", face: "#45302c" },
  { floor: "#2b2a30", rock: "#6c6874", bedrock: "#26242c", face: "#403c4a" },
];

/**
 * Which clutter lies on floor tile (x, y), if any (index into DECOR), or -1.
 * Stable per position, so rebaking never changes it.
 */
export function decorAt(x: number, y: number): number {
  const h = hash01(x, y, 11);
  if (h > 0.2) return -1;
  // Glowing kinds are rarer than the rest.
  const k = hash01(x, y, 12);
  if (k < 0.12) return GLOWING_DECOR + Math.floor(hash01(x, y, 13) * (DECOR.length - GLOWING_DECOR));
  return Math.floor(hash01(x, y, 14) * GLOWING_DECOR);
}

export function bakeTerrainAtlas(biome = 0): ImageBitmap {
  const palette = BIOME_PALETTES[biome] ?? BIOME_PALETTES[0];
  const FLOOR = palette?.floor ?? "#2f2632";
  const ROCK = palette?.rock ?? "#5e5468";
  const BEDROCK = palette?.bedrock ?? "#2a2534";
  const FACE = palette?.face ?? "#3a3046";
  return bake(CELLS * T, T, (ctx) => {
    const p = new Painter(ctx);
    const rng = new Rng(2026);
    const cell = (index: number, paint: (ox: number) => void): void => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(index * T, 0, T, T);
      ctx.clip();
      paint(index * T);
      ctx.restore();
    };
    const speckle = (ox: number, colours: readonly string[], count: number, top = 0, bottom = T): void => {
      for (let k = 0; k < count; k++) p.px(ox + rng.int(T), top + rng.int(bottom - top), colours[rng.int(colours.length)] ?? "#fff");
    };

    // Floor: packed earth with grit and the odd flat stone.
    const floor = ramp(FLOOR);
    for (let v = 0; v < FLOOR_VARIANTS; v++) {
      cell(TerrainCell.Floor + v, (ox) => {
        p.rect(ox, 0, T, T, FLOOR);
        for (let k = 0; k < 6; k++) p.dither(ox + rng.int(T - 4), rng.int(T - 3), 3 + rng.int(3), 2, floor[1], k);
        speckle(ox, [floor[1], floor[1], shade(FLOOR, 0.1)], 14);
        speckle(ox, [shade(FLOOR, 0.15)], 3);
        if (v % 2 === 0) {
          const x = ox + 3 + rng.int(8);
          const y = 3 + rng.int(8);
          p.rect(x, y, 3, 2, shade(FLOOR, 0.1));
          p.rect(x, y + 2, 3, 1, floor[0]);
          p.px(x, y, shade(FLOOR, 0.2));
        }
      });
    }

    // Rock tops: a jumble of boulders, each lit on its upper left.
    const rock = ramp(ROCK);
    const boulders = (ox: number, base: readonly string[], count: number, dark: string): void => {
      p.rect(ox, 0, T, T, dark);
      for (let k = 0; k < count; k++) {
        const cx = rng.int(T);
        const cy = rng.int(T);
        const rx = 2 + rng.int(3);
        const ry = 2 + rng.int(2);
        const tone = rng.int(2);
        // Wrapped around the cell's edges, so neighbouring tiles join up.
        for (const wx of [-T, 0, T]) {
          for (const wy of [-T, 0, T]) {
            const x = ox + cx + wx;
            const y = cy + wy;
            p.ellipse(x, y, rx, ry, base[1 + tone] ?? dark);
            p.ellipse(x - 1, y - 1, rx - 1, ry - 1, base[2 + tone] ?? dark);
            p.rect(x - rx + 1, y - ry, Math.max(1, rx - 1), 1, base[3 + tone] ?? dark);
          }
        }
      }
    };
    for (let v = 0; v < ROCK_VARIANTS; v++) cell(TerrainCell.Rock + v, (ox) => boulders(ox, [rock[0], rock[1], rock[2], rock[3], shade(ROCK, 0.3)], 7, rock[0]));
    const bedrock = ramp(BEDROCK);
    for (let v = 0; v < 2; v++) cell(TerrainCell.Bedrock + v, (ox) => boulders(ox, [bedrock[0], bedrock[1], bedrock[2], bedrock[3], bedrock[3]], 5, bedrock[0]));

    // Front faces: strata running across, cracks down, dark at the foot.
    const face = (ox: number, base: string): void => {
      const f = ramp(base);
      const top = T - FACE_PX;
      p.rect(ox, top, T, FACE_PX, base);
      p.rect(ox, top, T, 1, f[4]);
      p.rect(ox, top + 1, T, 1, f[3]);
      for (let k = 0; k < 2; k++) {
        const y = top + 3 + k * 2 + rng.int(2);
        for (let x = 0; x < T; x++) if (rng.chance(0.75)) p.px(ox + x, y, f[1]);
      }
      for (let x = 1; x < T; x += 3 + rng.int(3)) p.rect(ox + x, top + 2 + rng.int(2), 1, 2 + rng.int(3), f[0]);
      p.rect(ox, T - 2, T, 1, f[1]);
      p.rect(ox, T - 1, T, 1, f[0]);
    };
    for (let v = 0; v < FACE_VARIANTS; v++) cell(TerrainCell.Face + v, (ox) => face(ox, FACE));
    cell(TerrainCell.BedrockFace, (ox) => face(ox, shade(BEDROCK, -0.2)));
    cell(TerrainCell.RockDeep, (ox) => p.rect(ox, 0, T, T, "rgba(12, 6, 20, 0.35)"));
    // Side edges: the left one catches the light, the right one is in shade.
    cell(TerrainCell.EdgeLeft, (ox) => {
      p.rect(ox, 0, 1, T, rock[4]);
      p.rect(ox + 1, 0, 1, T, rock[3]);
    });
    cell(TerrainCell.EdgeRight, (ox) => {
      p.rect(ox + T - 2, 0, 1, T, rock[1]);
      p.rect(ox + T - 1, 0, 1, T, rock[0]);
    });
    cell(TerrainCell.Rim, (ox) => {
      p.rect(ox, 0, T, 1, shade(ROCK, 0.5));
      p.rect(ox, 1, T, 1, rock[3]);
    });
    // Outer corners: rounded off with floor showing through.
    cell(TerrainCell.CornerLeft, (ox) => {
      p.rect(ox, 0, 3, 1, FLOOR);
      p.rect(ox, 1, 1, 2, FLOOR);
      p.px(ox + 1, 1, shade(ROCK, 0.5));
    });
    cell(TerrainCell.CornerRight, (ox) => {
      p.rect(ox + T - 3, 0, 3, 1, FLOOR);
      p.rect(ox + T - 1, 1, 1, 2, FLOOR);
      p.px(ox + T - 2, 1, rock[3]);
    });
    // Contact shadows on the floor along rock.
    cell(TerrainCell.FloorShadowTop, (ox) => {
      p.rect(ox, 0, T, 2, "rgba(8, 4, 14, 0.55)");
      p.rect(ox, 2, T, 2, "rgba(8, 4, 14, 0.3)");
      p.rect(ox, 4, T, 2, "rgba(8, 4, 14, 0.12)");
    });
    cell(TerrainCell.FloorShadowLeft, (ox) => {
      p.rect(ox, 0, 2, T, "rgba(8, 4, 14, 0.35)");
      p.rect(ox + 2, 0, 1, T, "rgba(8, 4, 14, 0.15)");
    });
    cell(TerrainCell.FloorShadowRight, (ox) => {
      p.rect(ox + T - 2, 0, 2, T, "rgba(8, 4, 14, 0.35)");
      p.rect(ox + T - 3, 0, 1, T, "rgba(8, 4, 14, 0.15)");
    });

    // Ores, each with its own shape so colour is not the only cue.
    const coal = (ox: number, x: number, y: number): void => {
      p.rect(ox + x, y, 3, 2, "#141016");
      p.rect(ox + x + 1, y + 2, 2, 1, "#0c0a0e");
      p.px(ox + x, y, "#4a4452");
      p.px(ox + x + 1, y, "#2e2a34");
    };
    const iron = (ox: number, x: number, y: number): void => {
      p.line(ox + x, y, ox + x + 3, y + 2, "#a5552f");
      p.line(ox + x, y + 1, ox + x + 2, y + 2, "#7a3a22");
      p.px(ox + x, y, "#e09a68");
      p.px(ox + x + 2, y + 1, "#d07a48");
    };
    const gold = (ox: number, x: number, y: number): void => {
      p.rect(ox + x, y, 2, 2, "#d8a830");
      p.rect(ox + x, y + 2, 2, 1, "#8a6014");
      p.px(ox + x + 2, y + 1, "#a87a1c");
      p.px(ox + x, y, "#fff1a8");
    };
    const gem = (ox: number, x: number, y: number): void => {
      // A little crystal: a pointed prism, lit left.
      p.rect(ox + x, y, 3, 3, "#2a8a9a");
      p.rect(ox + x + 1, y - 1, 1, 1, "#7ff0e8");
      p.rect(ox + x, y, 1, 3, "#7ff0e8");
      p.rect(ox + x + 2, y, 1, 3, "#1e5a70");
      p.px(ox + x + 1, y + 1, "#ffffff");
    };
    const ores = [coal, iron, gold, gem];
    const spots: readonly (readonly [number, number])[] = [[2, 2], [9, 1], [5, 5], [11, 6], [2, 7]];
    ores.forEach((ore, k) => {
      cell(TerrainCell.Ore + k, (ox) => {
        for (const [x, y] of spots.slice(0, k === 3 ? 3 : 5)) ore(ox, x, y);
      });
      cell(TerrainCell.FaceOre + k, (ox) => {
        for (const [x, y] of [[3, T - 6], [10, T - 5]] as const) ore(ox, x, y);
      });
    });
    for (let stage = 0; stage < 3; stage++) {
      cell(TerrainCell.Crack + stage, (ox) => {
        const lines: (readonly [number, number, number, number])[] = [
          [7, 1, 8, 5],
          [8, 5, 6, 9],
          [3, 3, 6, 4],
          [11, 2, 12, 6],
          [12, 6, 14, 8],
          [4, 6, 3, 10],
        ];
        for (const [x0, y0, x1, y1] of lines.slice(0, 2 + stage * 2)) {
          p.line(ox + x0, y0, ox + x1, y1, "#140e1a");
          p.line(ox + x0 + 1, y0, ox + x1 + 1, y1, shade(ROCK, 0.3));
        }
      });
    }

    // A sealed vault: a door of dressed stone in a carved frame, with a rune.
    const rune = (ox: number, colour: string, core: string): void => {
      p.rect(ox + 8, 2, 1, 6, colour);
      p.px(ox + 6, 3, colour);
      p.px(ox + 7, 4, colour);
      p.px(ox + 9, 4, colour);
      p.px(ox + 10, 3, colour);
      p.px(ox + 8, 4, core);
    };
    cell(TerrainCell.Vault, (ox) => {
      p.rect(ox + 1, 0, 14, T, "#2a2433");
      p.rect(ox + 2, 0, 12, 11, "#6a6280");
      p.rect(ox + 3, 1, 10, 9, "#4e4862");
      p.rect(ox + 3, 1, 10, 1, "#8a84a0");
      p.rect(ox + 7, 1, 1, 9, "#2a2433");
      p.rect(ox + 2, 11, 12, 1, "#2a2433");
      p.rect(ox + 1, 12, 14, 4, "#3a3448");
      p.rect(ox + 1, 12, 14, 1, "#6a6280");
      rune(ox, "#7ff0e8", "#e8fffc");
    });
    cell(TerrainCell.VaultGlow, (ox) => rune(ox, "#3a9a90", "#a0fff0"));

    // The Heartstone: a faceted crystal, lit side up-left, with a bright core.
    const heartCore = (ox: number, colour: string, core: string): void => {
      p.rect(ox + 7, 5, 2, 4, colour);
      p.rect(ox + 6, 6, 4, 2, colour);
      p.px(ox + 7, 6, core);
    };
    cell(TerrainCell.Heartstone, (ox) => {
      const rows: readonly (readonly [number, number])[] = [
        [7, 2], [6, 4], [5, 6], [4, 8], [3, 10], [3, 10], [3, 10], [4, 8], [5, 6], [6, 4], [7, 2],
      ];
      rows.forEach(([x, w], k) => {
        p.rect(ox + x, 2 + k, w, 1, "#5a0e1e");
        if (w > 2) p.rect(ox + x + 1, 2 + k, w - 2, 1, k < 5 ? "#c8283a" : "#8e1a2c");
      });
      // Facets: a light upper-left plane and a dark lower-right one.
      p.line(ox + 5, 5, ox + 7, 3, "#f06a6a");
      p.line(ox + 4, 7, ox + 7, 4, "#e04656");
      p.line(ox + 9, 11, ox + 11, 9, "#6a1424");
      p.px(ox + 6, 4, "#ffd0c0");
      heartCore(ox, "#ff6a4a", "#fff0c8");
      // Shadow where it sinks into the rock.
      p.rect(ox + 4, 13, 8, 1, "#1e1626");
    });
    cell(TerrainCell.HeartGlow, (ox) => heartCore(ox, "#c03020", "#ffc080"));

    // Hazards, each with its own shape (not only colour).
    const spore = (ox: number, x: number, y: number, glowOnly: boolean): void => {
      // A bulging pod with pale spots.
      if (!glowOnly) {
        p.ellipse(ox + x, y + 1, 3, 2, "#2a1e30");
        p.ellipse(ox + x, y, 3, 2, "#7a5a8a");
        p.ellipse(ox + x - 1, y - 1, 1, 1, "#b08ac0");
      }
      p.px(ox + x + 1, y, glowOnly ? "#5ad09a" : "#b8ffd8");
      p.px(ox + x - 1, y + 1, glowOnly ? "#3aa070" : "#8af0b8");
    };
    const spring = (ox: number, x: number, y: number): void => {
      // A dark seep with bright drops.
      p.rect(ox + x, y, 2, 4, "#1a2638");
      p.px(ox + x, y, "#7ac0f0");
      p.px(ox + x + 1, y + 2, "#4a88c0");
      p.px(ox + x, y + 4, "#a8e0ff");
    };
    const ember = (ox: number, x: number, y: number, glowOnly: boolean): void => {
      // A dark lump split by glowing cracks.
      if (!glowOnly) p.rect(ox + x - 1, y - 1, 5, 4, "#1c1214");
      p.line(ox + x, y, ox + x + 2, y + 2, glowOnly ? "#c04010" : "#ff8a30");
      p.px(ox + x + 2, y, glowOnly ? "#a03008" : "#ffc060");
    };
    const rubble = (ox: number, x: number, y: number): void => {
      p.rect(ox + x, y + 1, 3, 1, rock[0]);
      p.rect(ox + x, y, 3, 1, rock[3]);
      p.px(ox + x, y, shade(ROCK, 0.5));
    };
    const hazardSpots: readonly (readonly [number, number])[] = [[4, 4], [11, 3], [8, 9], [3, 11], [12, 11]];
    cell(TerrainCell.Hazard, (ox) => {
      for (const [x, y] of hazardSpots.slice(0, 3)) spore(ox, x, y, false);
    });
    cell(TerrainCell.Hazard + 1, (ox) => {
      for (const [x, y] of hazardSpots.slice(0, 3)) spring(ox, x, y);
      p.ellipse(ox + 8, 13, 4, 1, "#2a4a6a");
      p.rect(ox + 6, 13, 3, 1, "#6aa0d0");
    });
    cell(TerrainCell.Hazard + 2, (ox) => {
      for (const [x, y] of hazardSpots) ember(ox, x, y, false);
    });
    cell(TerrainCell.Hazard + 3, (ox) => {
      p.rect(ox, 0, T, T, rock[1]);
      for (let k = 0; k < 14; k++) rubble(ox, 1 + rng.int(T - 4), 1 + rng.int(T - 3));
    });
    cell(TerrainCell.FaceHazard, (ox) => spore(ox, 7, T - 5, false));
    cell(TerrainCell.FaceHazard + 1, (ox) => {
      for (const x of [3, 8, 12]) {
        p.rect(ox + x, T - FACE_PX + 1, 1, FACE_PX - 2, "#3a6a9a");
        p.px(ox + x, T - 2, "#a8e0ff");
      }
    });
    cell(TerrainCell.FaceHazard + 2, (ox) => {
      ember(ox, 3, T - 6, false);
      ember(ox, 10, T - 5, false);
    });
    cell(TerrainCell.FaceHazard + 3, (ox) => {
      for (const x of [2, 7, 11]) rubble(ox, x, T - 4);
    });
    cell(TerrainCell.SporeGlow, (ox) => {
      for (const [x, y] of hazardSpots.slice(0, 3)) spore(ox, x, y, true);
    });
    cell(TerrainCell.EmberGlow, (ox) => {
      for (const [x, y] of hazardSpots) ember(ox, x, y, true);
    });
    cell(TerrainCell.Wet, (ox) => {
      p.rect(ox, 0, T, T, "rgba(40, 90, 150, 0.35)");
      for (let k = 0; k < 4; k++) {
        const x = ox + 1 + rng.int(T - 6);
        const y = 2 + rng.int(T - 4);
        p.rect(x, y, 4, 1, "rgba(160, 210, 255, 0.45)");
      }
    });

    // Floor clutter.
    const bone = "#d8d0bc";
    const boneShade = "#8a8270";
    const paintDecor = (name: (typeof DECOR)[number], ox: number, glowOnly: boolean): void => {
      switch (name) {
        case "pebbles":
        case "pebbles2":
          for (let k = 0; k < (name === "pebbles" ? 4 : 7); k++) {
            const x = ox + 2 + rng.int(T - 5);
            const y = 2 + rng.int(T - 5);
            const big = rng.chance(0.4);
            p.rect(x, y + 1, big ? 3 : 2, 1, floor[0]);
            p.rect(x, y, big ? 3 : 2, 1, rock[2]);
            p.px(x, y, rock[4]);
          }
          break;
        case "rubble":
          for (let k = 0; k < 5; k++) {
            const x = ox + 3 + rng.int(8);
            const y = 4 + rng.int(7);
            p.ellipse(x, y + 1, 2, 1, floor[0]);
            p.ellipse(x, y, 2, 1, rock[1]);
            p.rect(x - 1, y - 1, 2, 1, rock[3]);
          }
          break;
        case "bones":
          p.line(ox + 3, 9, ox + 10, 7, bone);
          p.line(ox + 3, 10, ox + 10, 8, boneShade);
          p.rect(ox + 2, 8, 2, 2, bone);
          p.rect(ox + 10, 6, 2, 2, bone);
          p.line(ox + 6, 12, ox + 11, 12, bone);
          p.px(ox + 5, 12, boneShade);
          break;
        case "skull":
          p.ellipse(ox + 8, 8, 3, 2, bone);
          p.rect(ox + 6, 10, 4, 2, bone);
          p.rect(ox + 6, 12, 4, 1, boneShade);
          p.px(ox + 7, 8, "#140e1a");
          p.px(ox + 9, 8, "#140e1a");
          p.px(ox + 8, 11, boneShade);
          p.px(ox + 6, 6, "#fff8e8");
          break;
        case "mushrooms":
          for (const [x, y, c] of [[5, 9, "#a04030"], [9, 7, "#c06040"], [11, 11, "#a04030"]] as const) {
            p.rect(ox + x, y + 1, 1, 2, "#d8cfb8");
            p.rect(ox + x - 1, y, 3, 1, c);
            p.px(ox + x - 1, y, "#f0a080");
            p.px(ox + x, y + 3, floor[0]);
          }
          break;
        case "glowshrooms":
          for (const [x, y] of [[5, 9], [8, 6], [10, 10], [4, 12]] as const) {
            if (!glowOnly) {
              p.rect(ox + x, y + 1, 1, 2, "#a8d8d0");
              p.px(ox + x, y + 3, floor[0]);
            }
            p.rect(ox + x - 1, y, 3, 1, glowOnly ? "#3a9aa0" : "#5ee0e0");
            p.px(ox + x, y, glowOnly ? "#80fff0" : "#c8fff8");
          }
          break;
        case "crystals":
          for (const [x, y, h] of [[6, 7, 5], [9, 8, 4], [4, 10, 3], [11, 11, 2]] as const) {
            if (!glowOnly) p.rect(ox + x - 1, y + h, 3, 1, floor[0]);
            p.rect(ox + x, y, 1, h, glowOnly ? "#8a50c0" : "#c890ff");
            p.rect(ox + x + 1, y + 1, 1, h - 1, glowOnly ? "#5a2a90" : "#7a40b8");
            p.px(ox + x, y, glowOnly ? "#d8b0ff" : "#f4e8ff");
          }
          break;
        case "puddle":
          p.ellipse(ox + 8, 9, 5, 2, "#1a1828");
          p.ellipse(ox + 8, 9, 4, 1, "#2a3448");
          p.rect(ox + 5, 8, 3, 1, "#5a6c88");
          p.px(ox + 10, 10, "#5a6c88");
          break;
        case "moss":
          for (let k = 0; k < 14; k++) p.px(ox + 3 + rng.int(10), 4 + rng.int(9), ["#3a5a34", "#4a7040", "#2e4a2c"][rng.int(3)] ?? "#3a5a34");
          p.dither(ox + 5, 7, 6, 3, "#3a5a34");
          break;
        case "roots":
          p.line(ox + 1, 3, ox + 6, 7, "#5a3a28");
          p.line(ox + 6, 7, ox + 9, 13, "#5a3a28");
          p.line(ox + 6, 7, ox + 12, 8, "#4a3020");
          p.px(ox + 2, 3, "#7a5238");
          break;
        case "plank":
          p.line(ox + 2, 11, ox + 13, 7, "#2a1a14");
          p.line(ox + 2, 10, ox + 13, 6, "#7a5232");
          p.line(ox + 2, 9, ox + 13, 5, "#9a6a3a");
          p.px(ox + 7, 8, "#c9ccd4");
          break;
        case "crack":
          p.line(ox + 2, 6, ox + 7, 8, "#18121c");
          p.line(ox + 7, 8, ox + 13, 7, "#18121c");
          p.line(ox + 7, 8, ox + 8, 12, "#18121c");
          p.line(ox + 2, 7, ox + 7, 9, floor[3]);
          break;
      }
    };
    DECOR.forEach((name, k) => {
      cell(TerrainCell.Decor + k, (ox) => paintDecor(name, ox, false));
      if (k >= GLOWING_DECOR) cell(TerrainCell.DecorGlow + k - GLOWING_DECOR, (ox) => paintDecor(name, ox, true));
    });

    // A lair's nest: a ragged mound of hide and bone, eggs in a hollow on top.
    const eggs = (ox: number, shell: string, glint: string): void => {
      for (const [x, y] of [[6, 6], [9, 5], [8, 8]] as const) {
        p.ellipse(ox + x, y, 1, 1, shell);
        p.px(ox + x - 1, y - 1, glint);
      }
    };
    cell(TerrainCell.Nest, (ox) => {
      p.ellipse(ox + 8, 9, 7, 5, "#1a1018");
      p.ellipse(ox + 8, 8, 6, 4, "#4a2a32");
      p.ellipse(ox + 8, 7, 5, 3, "#6a3a3a");
      p.ellipse(ox + 8, 7, 3, 2, "#2a161c");
      // Bones and twigs sticking out of it.
      p.line(ox + 1, 10, ox + 4, 8, "#d8d0bc");
      p.line(ox + 12, 4, ox + 14, 7, "#d8d0bc");
      p.line(ox + 11, 11, ox + 14, 12, "#8a6a4a");
      p.px(ox + 3, 4, "#8a6a4a");
      p.line(ox + 2, 5, ox + 4, 6, "#8a6a4a");
      eggs(ox, "#d8d0a0", "#fffbe0");
    });
    cell(TerrainCell.NestGlow, (ox) => eggs(ox, "#8a7a30", "#d0c060"));

    // A dwarf-built wall: courses of dressed blocks, joints offset row by row.
    const blocks = (ox: number, y0: number, y1: number, light: string, dark: string, joint: string): void => {
      for (let y = y0, row = 0; y < y1; y += 4, row++) {
        p.rect(ox, y, T, Math.min(4, y1 - y), light);
        p.rect(ox, Math.min(y + 3, y1 - 1), T, 1, dark);
        for (let x = row % 2 === 0 ? 0 : 4; x < T; x += 8) p.rect(ox + x, y, 1, Math.min(3, y1 - y), joint);
      }
    };
    cell(TerrainCell.Wall, (ox) => blocks(ox, 0, T, "#7a7488", "#4a4458", "#3a3448"));
    cell(TerrainCell.WallFace, (ox) => blocks(ox, T - FACE_PX, T, "#5a5468", "#2e2a3a", "#2a2634"));
  });
}
