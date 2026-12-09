// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { defaultSettings, parseSettings } from "./settings.ts";

describe("parseSettings", () => {
  it("defaults to everything on and keeps valid choices", () => {
    expect(parseSettings(undefined)).toEqual(defaultSettings());
    expect(parseSettings({ music: false, sounds: true })).toEqual({ music: false, sounds: true });
    expect(parseSettings({ music: "no", sounds: 0 })).toEqual(defaultSettings());
  });
});
