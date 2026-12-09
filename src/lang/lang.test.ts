// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { STORYBOOK } from "../art/font.ts";
import { EN } from "./en.ts";
import { t } from "./index.ts";

describe("t", () => {
  it("fills in placeholders and leaves unknown ones visible", () => {
    expect(t("hud.camp", { hp: 72, max: 100 })).toBe("Camp 72/100");
    expect(t("hud.camp", { hp: 72 })).toBe("Camp 72/{max}");
  });

  it("only uses characters the pixel font can draw", () => {
    for (const [key, text] of Object.entries(EN)) {
      for (const ch of text) expect(STORYBOOK.glyphs[ch], `${key}: "${ch}"`).toBeDefined();
    }
  });
});
