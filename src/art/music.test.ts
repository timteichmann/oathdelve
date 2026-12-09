// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { levels, Synth } from "../engine/synth.ts";
import { MUSIC_LENGTH, renderMusic } from "./music.ts";

const RATE = 24000;

describe("music", () => {
  const s = new Synth(RATE, 3);
  const music = renderMusic(s);

  it("loops in whole bars, with no jump at the seam", () => {
    expect(music.length).toBe(Math.round(MUSIC_LENGTH * RATE));
    let step = 0;
    for (let k = 1; k < music.length; k++) step += Math.abs((music[k] ?? 0) - (music[k - 1] ?? 0));
    step /= music.length;
    expect(Math.abs((music[0] ?? 0) - (music[music.length - 1] ?? 0))).toBeLessThan(step * 3);
  });

  it("is bass heavy, with overtones phone speakers can still play", () => {
    const band = (from: number, to: number): number => {
      const part = music.slice();
      for (let k = 0; k < 2; k++) {
        if (from > 0) s.filter(part, "highpass", from);
        s.filter(part, "lowpass", to);
      }
      return levels(part).rms;
    };
    const low = band(0, 150);
    const mid = band(150, 500);
    const high = band(500, 4000);
    expect(low).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(high);
    // Small speakers play almost nothing below 150 Hz.
    expect(mid).toBeGreaterThan(low * 0.3);
  });

  it("never goes quiet for long", () => {
    for (let t = 0; t + 3 <= MUSIC_LENGTH; t += 3) {
      expect(levels(music.subarray(t * RATE, (t + 3) * RATE)).rms).toBeGreaterThan(0.05);
    }
  });
});
