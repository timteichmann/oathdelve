// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { clock, nextSpeed, roman } from "./hud.ts";

describe("hud helpers", () => {
  it("writes tiers as roman numerals", () => {
    expect([0, 1, 2, 3, 4, 5, 9, 10, 14].map(roman)).toEqual(["-", "I", "II", "III", "IV", "V", "IX", "X", "XIV"]);
  });

  it("formats steps as minutes and seconds", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(60 * 75)).toBe("1:15");
  });

  it("cycles the speed through 1x, 2x, 4x, 8x and back", () => {
    expect([1, 2, 4, 8].map(nextSpeed)).toEqual([2, 4, 8, 1]);
  });
});
