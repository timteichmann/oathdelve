// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Rng } from "./rng.ts";

describe("Rng", () => {
  it("is deterministic for a seed", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it("matches the reference mulberry32 sequence", () => {
    const rng = new Rng(1);
    expect([rng.next(), rng.next(), rng.next()].map((v) => Math.floor(v * 4294967296))).toEqual([
      2693262067, 11749833, 2265367787,
    ]);
  });

  it("resumes from a saved state", () => {
    const rng = new Rng(7);
    rng.next();
    const saved = rng.state;
    const expected = rng.next();
    const restored = new Rng(0);
    restored.state = saved;
    expect(restored.next()).toBe(expected);
  });

  it("stays within its ranges", () => {
    const rng = new Rng(3);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const n = rng.int(6);
      expect(Number.isInteger(n) && n >= 0 && n < 6).toBe(true);
    }
  });
});
