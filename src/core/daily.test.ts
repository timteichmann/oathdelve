// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { bandOf } from "./roster.ts";
import { describe, expect, it } from "vitest";
import { EN } from "../lang/en.ts";
import { MODIFIERS } from "../sim/modifiers.ts";
import { startMission } from "../sim/setup.ts";
import { canDaily, dailyModifier, dailySeed, dailySetup, dayNumber, recordDaily, score, SCROLL_SCORE } from "./daily.ts";
import { freshProgress } from "./progress.ts";

describe("the daily dive", () => {
  it("is one day long, from midnight to midnight UTC", () => {
    const noon = Date.UTC(2026, 11, 10, 12);
    expect(dayNumber(Date.UTC(2026, 11, 10, 0))).toBe(dayNumber(noon));
    expect(dayNumber(Date.UTC(2026, 11, 10, 23, 59, 59))).toBe(dayNumber(noon));
    expect(dayNumber(Date.UTC(2026, 11, 11, 0))).toBe(dayNumber(noon) + 1);
  });

  it("gives every player the same mine and modifier on a day, and another the next", () => {
    const day = dayNumber(Date.UTC(2026, 11, 10));
    expect(dailySeed(day)).toBe(dailySeed(day));
    expect(dailySeed(day)).not.toBe(dailySeed(day + 1));
    expect(dailySeed(day)).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (let d = day; d < day + 100; d++) {
      expect(dailyModifier(d)).not.toBe(dailyModifier(d - 1));
      seen.add(dailyModifier(d));
    }
    expect(seen.size).toBe(MODIFIERS.length);
  });

  it("goes as deep as the town has opened, with its troop, once a day", () => {
    const p = freshProgress();
    p.depth = 6;
    p.dive = 2;
    const day = 20_000;
    const setup = dailySetup(p, day);
    expect(setup.depth).toBe(6);
    expect(setup.seed).toBe(dailySeed(day));
    expect(setup.modifier).toBe(dailyModifier(day));
    expect(setup.crew).toHaveLength(bandOf(p).length);
    expect(canDaily(p, day)).toBe(true);
    recordDaily(p, day, 1200);
    expect(canDaily(p, day)).toBe(false);
    expect(canDaily(p, day + 1)).toBe(true);
    recordDaily(p, day + 1, 800);
    expect(p.daily).toEqual({ day: day + 1, score: 800, best: 1200 });
  });

  it("scores loot by worth and scrolls by the hundred", () => {
    expect(score([10, 0, 0, 1, 1, 0, 0], 2)).toBe(10 + 12 + 20 + 2 * SCROLL_SCORE);
  });

  it("modifiers each change the dive and have texts", () => {
    const plain = { seed: 5, depth: 2, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] };
    const base = startMission(plain, false).world;
    const look = (w: typeof base): string => JSON.stringify({ mods: w.mods, spawn: w.spawnScale, stirs: w.stirs });
    const keys = new Set(Object.keys(EN));
    for (const m of MODIFIERS) {
      expect(look(startMission({ ...plain, modifier: m.id }, false).world), m.id).not.toBe(look(base));
      expect(keys.has(`modifier.${m.id}.name`) && keys.has(`modifier.${m.id}.text`), m.id).toBe(true);
    }
    expect(MODIFIERS.length).toBeGreaterThanOrEqual(6);
  });
});
