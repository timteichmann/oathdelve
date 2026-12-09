// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { computeLayout } from "./display.ts";

describe("computeLayout", () => {
  it("scales a typical portrait phone by a whole number and fills the screen", () => {
    const l = computeLayout(390, 844, 3);
    expect(l.scale).toBe(6);
    expect(l.width).toBe(195);
    expect(l.height).toBe(422);
    expect(l.designX).toBe(7);
    expect(l.designY).toBe(51);
    // The canvas covers the screen up to less than one scale step.
    expect(390 * 3 - l.cssWidth * 3).toBeLessThan(6);
    expect(844 * 3 - l.cssHeight * 3).toBeLessThan(6);
  });

  it("always maps one logical pixel to exactly `scale` device pixels", () => {
    for (const [w, h, dpr] of [
      [412, 915, 2.625],
      [360, 800, 3],
      [1920, 1080, 1],
      [1280, 720, 1.5],
      [100, 100, 1],
    ] as const) {
      const l = computeLayout(w, h, dpr);
      expect(Number.isInteger(l.scale)).toBe(true);
      expect(l.cssWidth * dpr).toBeCloseTo(l.width * l.scale, 6);
      expect(l.cssHeight * dpr).toBeCloseTo(l.height * l.scale, 6);
      expect(l.cssLeft * dpr * 2 + l.cssWidth * dpr).toBeLessThanOrEqual(Math.floor(w * dpr) + 1e-6);
    }
  });

  it("widens the logical area on landscape desktops", () => {
    const l = computeLayout(1920, 1080, 1);
    expect(l.scale).toBe(3);
    expect(l.width).toBe(640);
    expect(l.height).toBe(360);
    expect(l.designX).toBe(230);
  });

  it("falls back to scale 1 when the screen is smaller than the design", () => {
    const l = computeLayout(100, 100, 1);
    expect(l.scale).toBe(1);
    expect(l.width).toBe(100);
    expect(l.designX).toBe(-40);
  });
});
