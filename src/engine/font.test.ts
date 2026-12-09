// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { STORYBOOK } from "../art/font.ts";
import { type FontSpec, PixelFont, validateFont } from "./font.ts";

describe("the storybook font", () => {
  it("is valid and covers printable ASCII", () => {
    validateFont(STORYBOOK);
    for (let c = 32; c < 127; c++) expect(STORYBOOK.glyphs[String.fromCharCode(c)]).toBeDefined();
  });
});

describe("PixelFont", () => {
  const font = new PixelFont(STORYBOOK);
  const w = (ch: string): number => STORYBOOK.glyphs[ch]?.[0]?.length ?? 0;

  it("measures glyph widths plus spacing between them", () => {
    expect(font.measure("")).toBe(0);
    expect(font.measure("A")).toBe(w("A"));
    expect(font.measure("Ab")).toBe(w("A") + 1 + w("b"));
    // Unknown characters use the fallback glyph.
    expect(font.measure("☃")).toBe(w("?"));
  });

  it("wraps at spaces and newlines within the width", () => {
    const text = "The dwarves dig too deep, again.\nThen they dig deeper.";
    const max = 80;
    const lines = font.wrap(text, max);
    for (const line of lines) expect(font.measure(line)).toBeLessThanOrEqual(max);
    expect(lines.join(" ")).toBe(text.replace("\n", " "));
    expect(lines.length).toBeGreaterThan(2);
  });

  it("splits a word longer than a line", () => {
    const lines = font.wrap("Supercalifragilistic", 30);
    for (const line of lines) expect(font.measure(line)).toBeLessThanOrEqual(30);
    expect(lines.join("")).toBe("Supercalifragilistic");
  });

  it("rejects broken glyphs", () => {
    const broken: FontSpec = { ...STORYBOOK, glyphs: { ...STORYBOOK.glyphs, x: ["#", "##"] } };
    expect(() => validateFont(broken)).toThrow('"x" has 2 rows');
  });
});
