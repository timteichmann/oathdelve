// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { SoundSpec } from "../engine/audio.ts";
import { levels, Synth } from "../engine/synth.ts";
import { SOUND_SPECS } from "./sounds.ts";

describe("sounds", () => {
  for (const [id, spec] of Object.entries(SOUND_SPECS) as [string, SoundSpec][]) {
    it(`${id} renders cleanly at common sample rates`, () => {
      for (const rate of spec.rate ? [spec.rate] : [44100, 48000]) {
        for (let v = 0; v < (spec.variants ?? 1); v++) {
          const samples = spec.render(new Synth(rate, 1 + v), v);
          expect(samples.every(Number.isFinite)).toBe(true);
          const { peak, rms } = levels(samples);
          expect(peak).toBeLessThanOrEqual(1);
          expect(rms).toBeGreaterThan(0.005);
          const seconds = samples.length / rate;
          if (id.startsWith("amb.") || spec.music) {
            // Loops: the end runs on into the start without a jump.
            expect(Math.abs((samples[0] ?? 0) - (samples[samples.length - 1] ?? 0))).toBeLessThan(0.05);
          } else {
            expect(seconds).toBeLessThan(4);
            // Nothing is cut off while still loud: the last 20 ms are quiet.
            expect(levels(samples.subarray(samples.length - Math.floor(rate * 0.02))).peak).toBeLessThan(0.1);
          }
        }
      }
    });
  }
});
