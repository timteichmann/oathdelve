// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Mode, Particles } from "./particles.ts";

describe("Particles", () => {
  it("expire after their life", () => {
    const p = new Particles(8);
    p.add(Mode.Glow, "#fff", 0, 0, 0, 0, 0, 0, 3);
    p.add(Mode.Puff, "#888", 0, 0, 0, 0, 0, 0, 10);
    p.update();
    p.update();
    expect(p.count).toBe(2);
    p.update();
    expect(p.count).toBe(1);
  });

  it("make room by replacing the one nearest its end when full", () => {
    const p = new Particles(2);
    p.add(Mode.Glow, "#fff", 0, 0, 0, 0, 0, 0, 50);
    p.add(Mode.Glow, "#fff", 0, 0, 0, 0, 0, 0, 5);
    p.add(Mode.Glow, "#fff", 0, 0, 0, 0, 0, 0, 50);
    expect(p.count).toBe(2);
    for (let k = 0; k < 10; k++) p.update();
    expect(p.count).toBe(2);
  });

  it("let chips fall back to the ground and stay", () => {
    const p = new Particles(4);
    p.add(Mode.Chip, "#777", 0, 0, 0, 0, 0, 2, 200);
    let peak = 0;
    for (let k = 0; k < 150; k++) {
      p.update();
      peak = Math.max(peak, (p as unknown as { z: Float32Array }).z[0] ?? 0);
    }
    expect(peak).toBeGreaterThan(5);
    expect((p as unknown as { z: Float32Array }).z[0]).toBe(0);
  });
});
