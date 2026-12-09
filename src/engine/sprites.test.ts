// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { ellipseRows, parseSprite } from "./sprites.ts";

describe("parseSprite", () => {
  const palette = { k: "#000", g: "#0f0" };

  it("lists opaque pixels and skips '.'", () => {
    expect(parseSprite("t", [".k.", "kgk"], palette)).toEqual([
      { x: 1, y: 0, key: "k" },
      { x: 0, y: 1, key: "k" },
      { x: 1, y: 1, key: "g" },
      { x: 2, y: 1, key: "k" },
    ]);
  });

  it("rejects ragged rows and unknown keys with a useful message", () => {
    expect(() => parseSprite("goblin[0]", ["kk", "k"], palette)).toThrow("goblin[0]: row 1 is 1 wide, expected 2");
    expect(() => parseSprite("goblin[1]", ["kz"], palette)).toThrow('unknown palette key "z" at 1,0');
  });
});

describe("ellipseRows", () => {
  it("is symmetric and widest in the middle", () => {
    const rows = ellipseRows(5, 1);
    expect(rows.map(([dy]) => dy)).toEqual([-1, 0, 1]);
    expect(rows[1]?.[1]).toBe(5);
    expect(rows[0]?.[1]).toBe(rows[2]?.[1]);
    expect(rows[0]?.[1]).toBeLessThan(5);
  });
});
