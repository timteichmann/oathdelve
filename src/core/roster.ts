// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town's dwarves by name. The tavern's troop is a roster that lasts
// from dive to dive: every dwarf has a name, a look, a trait, and renown
// earned on the dives it lived through, which gives it a rank. A dwarf
// that falls below is gone for good and remembered in the tavern; a new
// recruit (rank 0, free) takes its place, so losing one costs experience,
// not the next dive.

import { bandLimit } from "../sim/setup.ts";
import { MAX_DWARF_RANK, TRAITS } from "../sim/traits.ts";
import type { Progress } from "./progress.ts";
import { isOpen } from "./unlocks.ts";

export interface DwarfRecord {
  readonly id: number;
  readonly name: string;
  /** Seed of the dwarf's look (art/dwarves.ts randomLook). */
  readonly look: number;
  readonly trait: string;
  dives: number;
  wins: number;
  renown: number;
}

export interface FallenRecord {
  readonly name: string;
  readonly trait: string;
  readonly rank: number;
  /** The depth it fell at, and the town's dive count then. */
  readonly depth: number;
  readonly dive: number;
}

/** How many dwarves the roster readies for a dive: as many as the band may grow to (the leader and those waiting in the rock). */
export function troopSize(progress: Progress): number {
  return bandLimit(progress.buildings.tavern);
}

/** Renown each rank needs, from rank 0 up. */
export const RANK_RENOWN: readonly number[] = [0, 4, 12, 25, 45, 75];
/** Renown for living through a dive, for winning it, and for being its hero. */
export const RENOWN_DIVE = 1;
export const RENOWN_WIN = 1;
export const RENOWN_HERO = 1;
/** How many of the fallen the tavern remembers. */
export const MEMORIAL = 30;

/** A dwarf's rank from its renown. */
export function rankOf(renown: number): number {
  let rank = 0;
  while (rank < MAX_DWARF_RANK && renown >= (RANK_RENOWN[rank + 1] ?? Infinity)) rank++;
  return rank;
}

const FIRST = [
  "Bofri", "Gimra", "Durla", "Thrain", "Hilda", "Borin", "Nali", "Kili", "Dagna", "Fundin", "Grimsa", "Orla",
  "Brokk", "Sindri", "Thyra", "Balin", "Runa", "Oin", "Vigga", "Dvalin", "Hrefna", "Nyr", "Tova", "Frerin",
];
const EPITHETS = [
  "Stonebeard", "the Damp", "Ironfoot", "Two-Picks", "the Loud", "Coalcheek", "the Lost", "Deepdelver", "Gravelgut",
  "the Unwashed", "Oakenshin", "Rockjaw", "the Lucky", "Quarrelaxe", "Mudboot", "the Elder", "Barrelbelly", "Copperbraid",
  "the Brief", "Anvilnose",
];

/** A stable mix of a number, for names, looks and traits. */
function mix(n: number, salt: number): number {
  let h = Math.imul(n ^ salt, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** The name of recruit number `id`. */
export function nameOf(id: number): string {
  return `${FIRST[mix(id, 1) % FIRST.length] ?? "Bofri"} ${EPITHETS[mix(id, 2) % EPITHETS.length] ?? "Stonebeard"}`;
}

/** A new recruit for the roster (rank 0). */
export function recruit(progress: Progress): DwarfRecord {
  const id = progress.nextDwarfId++;
  // Only traits the town has opened.
  const traits = TRAITS.filter((t) => isOpen(progress, "trait", t.id));
  return { id, name: nameOf(id), look: mix(id, 3), trait: traits[mix(id, 4) % traits.length]?.id ?? "tough", dives: 0, wins: 0, renown: 0 };
}

/** Fills the roster with recruits up to `size`. */
export function fillRoster(progress: Progress, size: number): void {
  while (progress.roster.length < size) progress.roster.push(recruit(progress));
}

/** How one dive went for the crew (indices into the crew, in the order it went down). */
export interface DiveReport {
  readonly won: boolean;
  readonly depth: number;
  /** Crew indices of the dwarves that fell. */
  readonly fallen: readonly number[];
  /** Per crew member: units mined and enemies killed. */
  readonly units: ArrayLike<number>;
  readonly kills: ArrayLike<number>;
}

/** What changed on the roster after a dive, for the player to read. */
export interface RosterNews {
  readonly hero?: string;
  readonly rankUps: readonly { readonly name: string; readonly rank: number }[];
  readonly fallen: readonly string[];
}

/**
 * Updates the crew that went down (the first `crew` of the roster: the
 * leader and those who joined the band) after a dive: the fallen leave for the memorial, the rest gain renown (more for
 * a win, more for the dive's hero), and recruits fill the gaps up to `size`.
 */
export function afterDive(progress: Progress, crew: number, report: DiveReport, size: number): RosterNews {
  const members = progress.roster.slice(0, crew);
  // The hero: most units mined plus kills (a kill counts as three units), alive at the end.
  let hero = -1;
  let best = 0;
  members.forEach((_, i) => {
    if (report.fallen.includes(i)) return;
    const deeds = (report.units[i] ?? 0) + 3 * (report.kills[i] ?? 0);
    if (deeds > best) {
      best = deeds;
      hero = i;
    }
  });
  const rankUps: { name: string; rank: number }[] = [];
  const fallen: string[] = [];
  members.forEach((dwarf, i) => {
    if (report.fallen.includes(i)) {
      fallen.push(dwarf.name);
      progress.fallen.unshift({ name: dwarf.name, trait: dwarf.trait, rank: rankOf(dwarf.renown), depth: report.depth, dive: progress.missions });
      return;
    }
    const before = rankOf(dwarf.renown);
    dwarf.dives++;
    if (report.won) dwarf.wins++;
    dwarf.renown += RENOWN_DIVE + (report.won ? RENOWN_WIN : 0) + (i === hero ? RENOWN_HERO : 0);
    const after = rankOf(dwarf.renown);
    if (after > before) rankUps.push({ name: dwarf.name, rank: after });
  });
  progress.roster = progress.roster.filter((_, i) => i >= crew || !report.fallen.includes(i));
  progress.fallen.length = Math.min(progress.fallen.length, MEMORIAL);
  fillRoster(progress, size);
  return { ...(hero >= 0 ? { hero: members[hero]?.name ?? "" } : {}), rankUps, fallen };
}
