// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { TRAITS } from "../sim/traits.ts";
import { freshProgress } from "./progress.ts";
import { BAND_BASE, bandLimit } from "../sim/setup.ts";
import { afterDive, bandOf, BENCH, fillRoster, nameOf, openWeapons, RANK_RENOWN, rankOf, recruit, toggleBand } from "./roster.ts";

describe("the roster", () => {
  it("names, looks and traits recruits the same way every time", () => {
    const a = freshProgress();
    const b = freshProgress();
    expect(a.roster).toEqual(b.roster);
    expect(new Set(a.roster.map((d) => d.name)).size).toBeGreaterThan(1);
    expect(nameOf(17)).toBe(nameOf(17));
    expect(recruit(a).id).toBe(BAND_BASE + BENCH + 1);
  });

  it("ranks dwarves by their renown", () => {
    expect(rankOf(0)).toBe(0);
    expect(rankOf((RANK_RENOWN[1] ?? 0) - 1)).toBe(0);
    expect(rankOf(RANK_RENOWN[1] ?? 0)).toBe(1);
    expect(rankOf(10_000)).toBe(5);
  });

  it("rewards the band that stood, brings the fallen home wounded, keeps everyone", () => {
    const p = freshProgress();
    const [first, second, third] = p.roster;
    if (first) first.renown = (RANK_RENOWN[1] ?? 0) - 2;
    const ids = [first?.id ?? 0, second?.id ?? 0, third?.id ?? 0];
    const size = p.roster.length;
    const news = afterDive(p, ids, { won: true, depth: 4, fallen: [1], units: [10, 50, 30], kills: [0, 0, 5] }, size);
    expect(news.fallen).toEqual([second?.name]);
    expect(news.hero).toBe(third?.name);
    expect(p.roster).toHaveLength(size);
    expect(p.roster.some((d) => d.id === second?.id)).toBe(true);
    expect(second).toMatchObject({ dives: 1, wins: 0, renown: 0 });
    expect(first).toMatchObject({ dives: 1, wins: 1, renown: RANK_RENOWN[1] });
    expect(third).toMatchObject({ dives: 1, wins: 1, renown: 3 });
    expect(news.rankUps.map((r) => r.name)).toContain(first?.name);
  });

  it("picks the band from the roster, within the tavern's room, never empty", () => {
    const p = freshProgress();
    expect(bandOf(p).map((d) => d.id)).toEqual(p.roster.slice(0, bandLimit(0)).map((d) => d.id));
    const bench = p.roster[p.roster.length - 1];
    if (!bench) throw new Error("no bench");
    expect(toggleBand(p, bench.id)).toBe(false);
    const out = bandOf(p)[0];
    if (!out) throw new Error("no band");
    expect(toggleBand(p, out.id)).toBe(true);
    expect(toggleBand(p, bench.id)).toBe(true);
    expect(bandOf(p).map((d) => d.id)).toContain(bench.id);
    expect(bandOf(p).map((d) => d.id)).not.toContain(out.id);
    while (p.band.length > 1) toggleBand(p, p.band[0] ?? 0);
    expect(toggleBand(p, p.band[0] ?? 0)).toBe(false);
  });

  it("arms recruits with what the roster lacks, and brings one when the town can make a new weapon", () => {
    const p = freshProgress();
    expect(new Set(p.roster.map((d) => d.weapon))).toEqual(new Set(["axe", "spear", "crossbow"]));
    p.buildings.smithy = 2;
    p.buildings.smelter = 2;
    expect(openWeapons(p)).toEqual(["axe", "spear", "crossbow", "hammer", "bombs"]);
    expect(recruit(p).weapon).toBe("hammer");
    const before = p.roster.length;
    fillRoster(p, before);
    expect(p.roster.length).toBe(before + 2);
    expect(p.roster.slice(-2).map((d) => d.weapon)).toEqual(["hammer", "bombs"]);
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
