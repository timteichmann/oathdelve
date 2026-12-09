// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { forPolygon, hash01, hexToRgb, KeyGrid, mix, ramp, rgbToHex, shade } from "./paint.ts";

const brightness = (hex: string): number => hexToRgb(hex).reduce((a, b) => a + b, 0);

describe("colours", () => {
  it("round-trips hex and mixes", () => {
    expect(rgbToHex(hexToRgb("#a33a2e"))).toBe("#a33a2e");
    expect(hexToRgb("#fff")).toEqual([255, 255, 255]);
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });

  it("ramps go from dark to light with the base in the middle", () => {
    const r = ramp("#3d5fa6");
    expect(r[2]).toBe("#3d5fa6");
    for (let i = 1; i < r.length; i++) expect(brightness(r[i] ?? "")).toBeGreaterThan(brightness(r[i - 1] ?? ""));
  });

  it("shadows lean cold and highlights warm", () => {
    const [r, , b] = hexToRgb(shade("#808080", -0.5));
    expect(b).toBeGreaterThan(r);
    const [r2, , b2] = hexToRgb(shade("#808080", 0.5));
    expect(r2).toBeGreaterThan(b2);
  });
});

describe("KeyGrid", () => {
  it("outlines painted pixels and ignores skipped keys", () => {
    const g = new KeyGrid(5, 5);
    g.set(2, 2, "a");
    g.set(0, 0, "e");
    g.outline("k", false, "e");
    expect(g.toRows()).toEqual(["e....", "..k..", ".kak.", "..k..", "....."]);
  });

  it("draws connected lines and stamps flipped", () => {
    const g = new KeyGrid(4, 3);
    g.line(0, 0, 3, 2, "x");
    expect(g.toRows().join("").split("x").length - 1).toBe(4);
    const s = new KeyGrid(3, 1);
    s.stamp(["ab."], 0, 0, true);
    expect(s.toRows()).toEqual([".ba"]);
  });
});

describe("forPolygon", () => {
  it("fills a square exactly", () => {
    let area = 0;
    forPolygon([[0, 0], [4, 0], [4, 3], [0, 3]], (_x, _y, w) => (area += w));
    expect(area).toBe(12);
  });
});

describe("hash01", () => {
  it("is stable and spread out", () => {
    expect(hash01(3, 4, 1)).toBe(hash01(3, 4, 1));
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += hash01(i, i * 7, 2);
    expect(sum / 1000).toBeGreaterThan(0.4);
    expect(sum / 1000).toBeLessThan(0.6);
  });
});
