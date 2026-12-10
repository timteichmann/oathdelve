// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Save migrations, and only here: each step turns the raw JSON of one
// save version into the next, before parseProgress() validates it. Old
// formats never leak into the normal parsing code, and a step can be
// deleted once no saves of its version are left.

type Raw = Record<string, unknown>;

/** Steps by the version they upgrade from. Version 1 is the first. */
const STEPS: Readonly<Record<number, (save: Raw) => Raw>> = {
  // 1 → 2: runes got ranks; every rune inscribed before is rank 1.
  1: (save) => ({
    ...save,
    version: 2,
    runes: Array.isArray(save["runes"])
      ? Object.fromEntries(save["runes"].filter((id): id is string => typeof id === "string").map((id) => [id, 1]))
      : save["runes"],
  }),
  // 2 → 3: the troop became a roster of named dwarves; an old town starts with an empty one (filled with recruits).
  2: (save) => ({ ...save, version: 3, roster: [], fallen: [], nextDwarfId: 1, met: { enemies: [], incidents: [], cards: [] }, daily: { day: -1, score: 0, best: 0 } }),
  // 3 → 4: every dwarf carries its own weapon (the old troop all took axes), and the town picks the band.
  3: (save) => ({
    ...save,
    version: 4,
    roster: Array.isArray(save["roster"]) ? save["roster"].map((d: unknown) => (typeof d === "object" && d !== null ? { ...d, weapon: "axe" } : d)) : save["roster"],
    band: [],
  }),
};

/** Brings raw saved JSON up to the current version (unknown shapes pass through). */
export function migrate(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  let save = raw as Raw;
  for (;;) {
    const version = typeof save["version"] === "number" ? save["version"] : 1;
    const step = STEPS[version];
    if (!step) return save;
    save = step(save);
  }
}

/** For tests: migrate with a given set of steps. */
export function migrateWith(raw: Raw, steps: Readonly<Record<number, (save: Raw) => Raw>>): Raw {
  let save = raw;
  for (;;) {
    const version = typeof save["version"] === "number" ? save["version"] : 1;
    const step = steps[version];
    if (!step) return save;
    save = step(save);
  }
}
