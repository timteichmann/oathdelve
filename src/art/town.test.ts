// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { BuildingId } from "../core/progress.ts";
import { BUILDING_DEFS } from "../core/town.ts";
import type { BakeContext } from "../engine/bake.ts";
import { Raster } from "./raster.ts";
import { BOXES, paintTown, ruinsAt, TOWN_H, TOWN_STAGES, TOWN_W, townFolk, townLights, townStage } from "./town.ts";

type Levels = Record<BuildingId, number>;

const FRESH: Levels = { hall: 1, smithy: 0, smelter: 0, runestone: 0, tavern: 0 };
const FULL: Levels = { hall: 10, smithy: 10, smelter: 5, runestone: 4, tavern: 5 };
/** A town on its way: one of each stage, as a player might pass through them. */
const PATH: readonly Levels[] = [
  FRESH,
  { hall: 2, smithy: 1, smelter: 0, runestone: 0, tavern: 1 },
  { hall: 3, smithy: 3, smelter: 1, runestone: 1, tavern: 2 },
  { hall: 5, smithy: 5, smelter: 2, runestone: 2, tavern: 3 },
  { hall: 7, smithy: 7, smelter: 4, runestone: 3, tavern: 4 },
  FULL,
];

function paint(levels: Levels, stage?: number): Raster {
  const r = new Raster(TOWN_W, TOWN_H);
  paintTown(r as unknown as BakeContext, levels, stage);
  return r;
}

describe("town stages", () => {
  it("run from the ruin camp of a fresh save to the city of a full town", () => {
    expect(TOWN_STAGES.length).toBeGreaterThanOrEqual(5);
    expect(townStage(FRESH)).toBe(0);
    expect(townStage(FULL)).toBe(TOWN_STAGES.length - 1);
    expect(PATH.map(townStage)).toEqual(PATH.map((_, k) => k));
  });

  it("never fall back when a building grows", () => {
    for (const def of BUILDING_DEFS) {
      for (const base of PATH) {
        for (let l = base[def.id]; l < def.maxLevel; l++) {
          expect(townStage({ ...base, [def.id]: l + 1 })).toBeGreaterThanOrEqual(townStage({ ...base, [def.id]: l }));
        }
      }
    }
  });

  it("bring more folk, more light, and clear the ruins away", () => {
    const folk = PATH.map(townFolk);
    const lights = PATH.map((l) => townLights(l).length);
    for (let k = 1; k < PATH.length; k++) {
      expect(folk[k]).toBeGreaterThan(folk[k - 1] ?? 0);
      expect(lights[k]).toBeGreaterThanOrEqual(lights[k - 1] ?? 0);
    }
    expect(folk[folk.length - 1]).toBeGreaterThanOrEqual(3 * (folk[0] ?? 0));
    expect(lights[lights.length - 1]).toBeGreaterThanOrEqual(3 * (lights[0] ?? 0));
    expect(ruinsAt(0)).toBeGreaterThan(0);
    for (let s = 3; s < TOWN_STAGES.length; s++) expect(ruinsAt(s)).toBe(0);
  });
});

describe("town painting", () => {
  it("shows every single level of every building", () => {
    for (const def of BUILDING_DEFS) {
      for (const base of [FRESH, PATH[3] ?? FRESH]) {
        let last = -1;
        for (let l = def.id === "hall" ? 1 : 0; l <= def.maxLevel; l++) {
          const hash = paint({ ...base, [def.id]: l }).hash();
          expect(hash, `${def.id} ${l}`).not.toBe(last);
          last = hash;
        }
      }
    }
  });

  it("draws each building where it is tapped", () => {
    for (const def of BUILDING_DEFS) {
      if (def.id === "hall") continue;
      // The same stage both times: only the building itself may change.
      const before = paint({ ...PATH[2], [def.id]: 0 } as Levels, 2).rgba;
      const after = paint({ ...PATH[2], [def.id]: def.maxLevel } as Levels, 2).rgba;
      const b = BOXES[def.id];
      let inside = 0;
      let outside = 0;
      let centre = 0;
      for (let y = 0; y < TOWN_H; y++) {
        for (let x = 0; x < TOWN_W; x++) {
          const i = (y * TOWN_W + x) * 4;
          if (before[i] === after[i] && before[i + 1] === after[i + 1] && before[i + 2] === after[i + 2]) continue;
          // The box, with room for shadows and plaques around it.
          if (x >= b.x - 10 && x < b.x + b.w + 16 && y >= b.y - 30 && y < b.y + b.h + 10) inside++;
          else outside++;
          if (Math.abs(x - (b.x + b.w / 2)) <= 6 && Math.abs(y - (b.y + b.h / 2)) <= 6) centre++;
        }
      }
      expect(centre, def.id).toBeGreaterThan(0);
      expect(outside / (inside + outside), def.id).toBeLessThan(0.1);
    }
  });
});
