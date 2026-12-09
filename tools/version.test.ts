// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { nextVersion } from "./version.ts";

describe("nextVersion", () => {
  it("starts at x.y.0 without matching tags", () => {
    expect(nextVersion("0.1.0", [])).toBe("0.1.0");
    expect(nextVersion("0.1.0", ["v0.0.7", "", "release"])).toBe("0.1.0");
  });

  it("counts up from the highest patch of the same major.minor", () => {
    expect(nextVersion("0.1.0", ["v0.1.0", "v0.1.9", "v0.1.10", "v0.1.2"])).toBe("0.1.11");
  });

  it("restarts the patch when major or minor is bumped", () => {
    expect(nextVersion("0.2.0", ["v0.1.5", "v1.2.3"])).toBe("0.2.0");
    expect(nextVersion("1.0.0", ["v0.9.4", "v1.0.0"])).toBe("1.0.1");
  });

  it("ignores tags that only look similar", () => {
    expect(nextVersion("0.1.0", ["v0.1.3-rc", "v0.10.4", "x0.1.8", " v0.1.1\r"])).toBe("0.1.2");
  });

  it("rejects a malformed package version", () => {
    expect(() => nextVersion("0.1", [])).toThrow();
  });
});
