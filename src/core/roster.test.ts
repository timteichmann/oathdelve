// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { TRAITS } from "../sim/traits.ts";
import { freshProgress } from "./progress.ts";
import { BAND_BASE } from "../sim/setup.ts";
import { afterDive, MEMORIAL, nameOf, RANK_RENOWN, rankOf, recruit } from "./roster.ts";

describe("the roster", () => {
  it("names, looks and traits recruits the same way every time", () => {
    const a = freshProgress();
    const b = freshProgress();
    expect(a.roster).toEqual(b.roster);
    expect(new Set(a.roster.map((d) => d.name)).size).toBeGreaterThan(1);
    expect(nameOf(17)).toBe(nameOf(17));
    expect(recruit(a).id).toBe(BAND_BASE + 1);
  });

  it("ranks dwarves by their renown", () => {
    expect(rankOf(0)).toBe(0);
    expect(rankOf((RANK_RENOWN[1] ?? 0) - 1)).toBe(0);
    expect(rankOf(RANK_RENOWN[1] ?? 0)).toBe(1);
    expect(rankOf(10_000)).toBe(5);
  });

  it("rewards the crew that lived, remembers the fallen and fills the gaps", () => {
    const p = freshProgress();
    const [first, second, third] = p.roster;
    if (first) first.renown = (RANK_RENOWN[1] ?? 0) - 2;
    const news = afterDive(p, 5, { won: true, depth: 4, fallen: [1], units: [10, 50, 30, 0, 0], kills: [0, 0, 5, 0, 0] }, BAND_BASE);
    expect(news.fallen).toEqual([second?.name]);
    expect(news.hero).toBe(third?.name);
    expect(p.roster).toHaveLength(BAND_BASE);
    expect(p.roster.some((d) => d.id === second?.id)).toBe(false);
    expect(p.fallen[0]).toMatchObject({ name: second?.name, depth: 4 });
    expect(first).toMatchObject({ dives: 1, wins: 1, renown: RANK_RENOWN[1] });
    expect(third).toMatchObject({ dives: 1, wins: 1, renown: 3 });
    expect(news.rankUps.map((r) => r.name)).toContain(first?.name);
    // The new recruit goes at the end of the roster.
    expect(p.roster[BAND_BASE - 1]?.renown).toBe(0);
  });

  it("remembers only so many of the fallen", () => {
    const p = freshProgress();
    for (let k = 0; k < MEMORIAL + 5; k++) afterDive(p, 1, { won: false, depth: 1, fallen: [0], units: [0], kills: [0] }, BAND_BASE);
    expect(p.fallen).toHaveLength(MEMORIAL);
  });

  it("every trait has a name and a text", () => {
    const keys = new Set(Object.keys(EN));
    for (const trait of TRAITS) {
      expect(keys.has(`trait.${trait.id}.name`), trait.id).toBe(true);
      expect(keys.has(`trait.${trait.id}.text`), trait.id).toBe(true);
    }
    expect(TRAITS.length).toBeGreaterThanOrEqual(12);
  });
});
