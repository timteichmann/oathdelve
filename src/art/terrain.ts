// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Placeholder terrain tiles for the 3/4 view, painted once into an atlas:
// floor and rock variants plus overlays for rock front faces, rock side
// edges, rims, and contact shadows on the floor next to rock.

import { bake, type BakeContext } from "../engine/bake.ts";
import { Rng } from "../engine/rng.ts";

/** Size of a tile in art pixels. */
export const TILE_PX = 16;
/** Height of a rock's front face, drawn on its lower part. */
export const FACE_PX = 7;

export const TerrainCell = {
  Floor: 0, // 4 variants
  Rock: 4, // 4 variants
  Bedrock: 8, // 2 variants
  Face: 10,
  BedrockFace: 11,
  EdgeLeft: 12,
  EdgeRight: 13,
  Rim: 14,
  FloorShadowTop: 15,
  FloorShadowLeft: 16,
  FloorShadowRight: 17,
} as const;
const CELLS = 18;

const T = TILE_PX;

function speckle(ctx: BakeContext, ox: number, rng: Rng, colours: readonly string[], count: number, top = 0, bottom = T): void {
  for (let k = 0; k < count; k++) {
    ctx.fillStyle = colours[rng.int(colours.length)] ?? "#fff";
    ctx.fillRect(ox + rng.int(T), top + rng.int(bottom - top), 1, 1);
  }
}

export function bakeTerrainAtlas(): ImageBitmap {
  return bake(CELLS * T, T, (ctx) => {
    const rng = new Rng(2026);
    const cell = (index: number, paint: (ox: number) => void): void => paint(index * T);
    for (let v = 0; v < 4; v++) {
      cell(TerrainCell.Floor + v, (ox) => {
        ctx.fillStyle = "#3b2f2a";
        ctx.fillRect(ox, 0, T, T);
        speckle(ctx, ox, rng, ["#352a25", "#433630", "#30261f"], 22);
        if (v === 3) {
          ctx.fillStyle = "#4e4038";
          ctx.fillRect(ox + 4 + rng.int(6), 4 + rng.int(6), 2, 1);
        }
      });
      cell(TerrainCell.Rock + v, (ox) => {
        ctx.fillStyle = "#6b6070";
        ctx.fillRect(ox, 0, T, T);
        speckle(ctx, ox, rng, ["#615667", "#776c7c", "#5a5060"], 30);
        // A crack or two.
        ctx.fillStyle = "#574d5d";
        const cx = rng.int(T - 4);
        const cy = rng.int(T - 6);
        ctx.fillRect(ox + cx, cy, 1, 2);
        ctx.fillRect(ox + cx + 1, cy + 2, 1, 2);
      });
    }
    for (let v = 0; v < 2; v++) {
      cell(TerrainCell.Bedrock + v, (ox) => {
        ctx.fillStyle = "#2c2633";
        ctx.fillRect(ox, 0, T, T);
        speckle(ctx, ox, rng, ["#26202c", "#342d3b"], 24);
      });
    }
    const face = (ox: number, base: string, dark: string, light: string): void => {
      ctx.fillStyle = base;
      ctx.fillRect(ox, T - FACE_PX, T, FACE_PX);
      ctx.fillStyle = light;
      ctx.fillRect(ox, T - FACE_PX - 1, T, 1);
      ctx.fillStyle = dark;
      for (let x = 1; x < T; x += 3 + rng.int(2)) ctx.fillRect(ox + x, T - FACE_PX + 1 + rng.int(2), 1, 3 + rng.int(3));
      ctx.fillRect(ox, T - 1, T, 1);
    };
    cell(TerrainCell.Face, (ox) => face(ox, "#43384a", "#382f3e", "#8a7f90"));
    cell(TerrainCell.BedrockFace, (ox) => face(ox, "#1e1923", "#16121a", "#3a3342"));
    cell(TerrainCell.EdgeLeft, (ox) => {
      ctx.fillStyle = "#3e3444";
      ctx.fillRect(ox, 0, 1, T);
    });
    cell(TerrainCell.EdgeRight, (ox) => {
      ctx.fillStyle = "#3e3444";
      ctx.fillRect(ox + T - 1, 0, 1, T);
    });
    cell(TerrainCell.Rim, (ox) => {
      ctx.fillStyle = "#857a8a";
      ctx.fillRect(ox, 0, T, 1);
    });
    cell(TerrainCell.FloorShadowTop, (ox) => {
      ctx.fillStyle = "rgba(10, 6, 12, 0.45)";
      ctx.fillRect(ox, 0, T, 2);
      ctx.fillStyle = "rgba(10, 6, 12, 0.2)";
      ctx.fillRect(ox, 2, T, 2);
    });
    cell(TerrainCell.FloorShadowLeft, (ox) => {
      ctx.fillStyle = "rgba(10, 6, 12, 0.3)";
      ctx.fillRect(ox, 0, 2, T);
    });
    cell(TerrainCell.FloorShadowRight, (ox) => {
      ctx.fillStyle = "rgba(10, 6, 12, 0.3)";
      ctx.fillRect(ox + T - 2, 0, 2, T);
    });
  });
}
