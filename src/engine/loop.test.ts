// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { FixedStep } from "./loop.ts";

function run(time: FixedStep, frames: readonly number[]): { steps: number[]; alphas: number[] } {
  const steps: number[] = [];
  const alphas = frames.map((now) => time.advance(now, (s) => steps.push(s)));
  return { steps, alphas };
}

describe("FixedStep", () => {
  it("runs one step per step interval regardless of the frame rate", () => {
    const at60 = new FixedStep({ stepMs: 10 });
    const at120 = new FixedStep({ stepMs: 10 });
    const a = run(at60, [0, 20, 40, 60, 80, 100]);
    const b = run(at120, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]);
    expect(a.steps).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(b.steps).toEqual(a.steps);
  });

  it("returns the fraction of a step left over for interpolation", () => {
    const time = new FixedStep({ stepMs: 10 });
    const { alphas } = run(time, [0, 4, 15, 30]);
    expect(alphas[0]).toBe(0);
    expect(alphas[1]).toBeCloseTo(0.4);
    expect(alphas[2]).toBeCloseTo(0.5);
    expect(alphas[3]).toBeCloseTo(0);
  });

  it("caps the catch-up after a hitch and drops the rest", () => {
    const time = new FixedStep({ stepMs: 10, maxSteps: 3 });
    const { steps, alphas } = run(time, [0, 1005]);
    expect(steps).toEqual([0, 1, 2]);
    expect(time.dropped).toBe(970);
    expect(alphas[1]).toBeCloseTo(0.5);
  });

  it("ignores time going backwards and resumes cleanly after a reset", () => {
    const time = new FixedStep({ stepMs: 10 });
    run(time, [100, 90]);
    expect(time.step).toBe(0);
    time.resetClock();
    run(time, [5000, 5010]);
    expect(time.step).toBe(1);
  });
});
