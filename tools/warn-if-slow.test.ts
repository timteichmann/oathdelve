// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { slowMessage, timed } from "./warn-if-slow.ts";

describe("slowMessage", () => {
  it("is silent within budget", () => {
    expect(slowMessage("wave 5", 10, 10, false)).toBeUndefined();
  });

  it("formats a plain warning locally", () => {
    expect(slowMessage("wave 5", 12.345, 10, false)).toBe("warning: wave 5 took 12.3 ms (budget 10 ms)");
  });

  it("formats an annotation on GitHub Actions", () => {
    expect(slowMessage("wave 5", 12, 10, true)).toBe(
      "::warning title=Slow: wave 5::wave 5 took 12.0 ms (budget 10 ms)",
    );
  });
});

describe("timed", () => {
  it("returns the result of the timed function", () => {
    expect(timed("answer", Number.POSITIVE_INFINITY, () => 42)).toBe(42);
  });
});
