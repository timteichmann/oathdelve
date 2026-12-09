// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { summarize } from "./perf.ts";

describe("summarize", () => {
  it("is all zero without frames", () => {
    expect(summarize([])).toEqual({ fps: 0, avg: 0, p95: 0, max: 0, long: 0 });
  });

  it("reports fps, percentiles and long frames", () => {
    const intervals = Array.from({ length: 19 }, () => 16);
    intervals.push(50);
    const s = summarize(intervals);
    expect(s.avg).toBeCloseTo((19 * 16 + 50) / 20);
    expect(s.fps).toBeCloseTo(1000 / s.avg);
    expect(s.p95).toBe(16);
    expect(s.max).toBe(50);
    expect(s.long).toBe(1);
  });
});
