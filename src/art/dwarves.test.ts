// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Rng } from "../engine/rng.ts";
import { parseSprite } from "../engine/sprites.ts";
import { dwarfSheet, lookCount, randomLook } from "./dwarves.ts";

describe("dwarves", () => {
  it("come in millions of looks", () => {
    expect(lookCount()).toBeGreaterThan(1_000_000);
  });

  it("are the same for the same seed", () => {
    expect(randomLook(new Rng(5))).toEqual(randomLook(new Rng(5)));
    expect(dwarfSheet(randomLook(new Rng(5)))).toEqual(dwarfSheet(randomLook(new Rng(5))));
  });

  it("paint only palette keys, in every frame of many looks", () => {
    const rng = new Rng(1);
    for (let n = 0; n < 200; n++) {
      const spec = dwarfSheet(randomLook(rng));
      for (const [name, frames] of Object.entries(spec.sprites)) {
        frames.forEach((map, f) => {
          const pixels = parseSprite(`${name}[${f}]`, map, spec.palette);
          expect(pixels.length).toBeGreaterThan(60);
          // Nothing is cut off at the grid's edges but the feet on the ground.
          expect(map[0]?.replace(/\./g, "")).toBe("");
        });
      }
    }
  });
});
