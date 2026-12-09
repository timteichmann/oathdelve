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

describe("upgrade texts", () => {
  it("exist for every upgrade", async () => {
    const { UPGRADES } = await import("../sim/upgrades.ts");
    for (const u of UPGRADES) {
      expect(EN[`upgrade.${u.id}.name` as keyof typeof EN], u.id).toBeDefined();
      expect(EN[`upgrade.${u.id}.text` as keyof typeof EN], u.id).toBeDefined();
      // A drawback is named on its own line, and only cards with one have it.
      expect(EN[`upgrade.${u.id}.cost` as keyof typeof EN] !== undefined, u.id).toBe(u.drawback === true);
    }
  });
});

describe("rune texts", () => {
  it("exist for every rune", async () => {
    const { RUNES } = await import("../sim/runes.ts");
    for (const r of RUNES) {
      expect(EN[`rune.${r.id}.name` as keyof typeof EN], r.id).toBeDefined();
      expect(EN[`rune.${r.id}.text` as keyof typeof EN], r.id).toBeDefined();
    }
  });
});
