// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { BOXES, POND } from "../../art/town.ts";
import { townGround } from "./critters.ts";

describe("townGround", () => {
  it("keeps animals off buildings, out of the pool and off the cliff", () => {
    for (const b of Object.values(BOXES)) expect(townGround(b.x + b.w / 2, b.y + b.h / 2)).toBe(false);
    expect(townGround(POND.x, POND.y)).toBe(false);
    expect(townGround(96, 20)).toBe(false);
  });

  it("lets them walk the grass and the roads", () => {
    expect(townGround(96, 200)).toBe(true);
    expect(townGround(20, 200)).toBe(true);
  });
});
