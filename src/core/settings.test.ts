// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { defaultSettings, nextMotion, parseSettings } from "./settings.ts";

describe("parseSettings", () => {
  it("defaults to everything on and keeps valid choices", () => {
    expect(parseSettings(undefined)).toEqual(defaultSettings());
    expect(parseSettings({ music: false, sounds: true })).toEqual({ music: false, sounds: true, motion: "full" });
    expect(parseSettings({ music: "no", sounds: 0, motion: "wobbly" })).toEqual(defaultSettings());
    expect(parseSettings({ motion: "reduced" }).motion).toBe("reduced");
    expect(parseSettings({ motion: "off" }).motion).toBe("off");
  });

  it("cycles motion from full to reduced to off and back", () => {
    expect(nextMotion("full")).toBe("reduced");
    expect(nextMotion("reduced")).toBe("off");
    expect(nextMotion("off")).toBe("full");
  });
});
