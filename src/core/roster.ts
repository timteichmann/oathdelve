// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town's dwarves by name. The tavern keeps a roster that lasts from
// dive to dive: every dwarf has a name, a look, a trait, its own weapon,
// and renown earned on its dives, which gives it a rank. The player picks
// the band from the roster (as many as the tavern has room for), and with
// it the weapons the band carries. A bigger tavern brings recruits, each
// with a weapon the roster lacks. A dwarf that falls in a dive is carried
// home wounded and earns no renown for that dive, but stays.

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
  /** The weapon it carries (an id in WEAPONS). */
  readonly weapon: string;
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

/** Dwarves on the bench besides the band, so there is a choice. */
export const BENCH = 2;

/** How many dwarves the tavern keeps: room for the band and the bench. */
export function troopSize(progress: Progress): number {
  return bandLimit(progress.buildings.tavern) + BENCH;
}

/** Weapons the town can arm recruits with: axe, spear and crossbow from the start; the hammer from the smithy, bombs from the smelter. */
export function openWeapons(progress: Pick<Progress, "buildings">): string[] {
  const { smithy, smelter } = progress.buildings;
  return ["axe", "spear", "crossbow", ...(smithy >= 2 ? ["hammer"] : []), ...(smelter >= 2 ? ["bombs"] : [])];
}

/** The band for the next dive: the dwarves picked (that still exist), up to the tavern's room; the first of the roster if none are picked. */
export function bandOf(progress: Progress): DwarfRecord[] {
  const room = bandLimit(progress.buildings.tavern);
  const picked = progress.band.map((id) => progress.roster.find((d) => d.id === id)).filter((d): d is DwarfRecord => d !== undefined);
  return (picked.length > 0 ? picked : progress.roster).slice(0, room);
}

/** Puts a dwarf into the band (if there is room) or takes it out. Returns whether it changed. */
export function toggleBand(progress: Progress, id: number): boolean {
  if (!progress.roster.some((d) => d.id === id)) return false;
  // An untouched band starts from the default one.
  if (progress.band.length === 0) progress.band = bandOf(progress).map((d) => d.id);
  const at = progress.band.indexOf(id);
  if (at >= 0) {
    if (progress.band.length === 1) return false;
    progress.band.splice(at, 1);
    return true;
  }
  if (progress.band.length >= bandLimit(progress.buildings.tavern)) return false;
  progress.band.push(id);
  return true;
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

/** A new recruit for the roster (rank 0), carrying the open weapon the roster has fewest of. */
export function recruit(progress: Progress): DwarfRecord {
  const id = progress.nextDwarfId++;
  // Only traits the town has opened.
  const traits = TRAITS.filter((t) => isOpen(progress, "trait", t.id));
  const weapons = openWeapons(progress);
  let weapon = weapons[0] ?? "axe";
  let fewest = Number.POSITIVE_INFINITY;
  for (const w of weapons) {
    const n = progress.roster.filter((d) => d.weapon === w).length;
    if (n < fewest) {
      fewest = n;
      weapon = w;
    }
  }
  return { id, name: nameOf(id), look: mix(id, 3), trait: traits[mix(id, 4) % traits.length]?.id ?? "tough", weapon, dives: 0, wins: 0, renown: 0 };
}

/** Fills the roster with recruits up to `size`; and whenever the town can make a weapon nobody carries, a recruit comes with it. */
export function fillRoster(progress: Progress, size: number): void {
  while (progress.roster.length < size) progress.roster.push(recruit(progress));
  for (const weapon of openWeapons(progress)) {
    if (!progress.roster.some((d) => d.weapon === weapon)) progress.roster.push(recruit(progress));
  }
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
 * Updates the band that went down (dwarf ids, in its order) after a dive:
 * those who fell come home wounded and earn nothing this time, the rest
 * gain renown (more for a win, more for the dive's hero), and recruits
 * fill the tavern up to `size`.
 */
export function afterDive(progress: Progress, band: readonly number[], report: DiveReport, size: number): RosterNews {
  const members = band.map((id) => progress.roster.find((d) => d.id === id));
  // The hero: most units mined plus kills (a kill counts as three units), standing at the end.
  let hero = -1;
  let best = 0;
  members.forEach((dwarf, i) => {
    if (!dwarf || report.fallen.includes(i)) return;
    const deeds = (report.units[i] ?? 0) + 3 * (report.kills[i] ?? 0);
    if (deeds > best) {
      best = deeds;
      hero = i;
    }
  });
  const rankUps: { name: string; rank: number }[] = [];
  const fallen: string[] = [];
  members.forEach((dwarf, i) => {
    if (!dwarf) return;
    dwarf.dives++;
    if (report.fallen.includes(i)) {
      fallen.push(dwarf.name);
      return;
    }
    const before = rankOf(dwarf.renown);
    if (report.won) dwarf.wins++;
    dwarf.renown += RENOWN_DIVE + (report.won ? RENOWN_WIN : 0) + (i === hero ? RENOWN_HERO : 0);
    const after = rankOf(dwarf.renown);
    if (after > before) rankUps.push({ name: dwarf.name, rank: after });
  });
  fillRoster(progress, size);
  return { ...(hero >= 0 ? { hero: members[hero]?.name ?? "" } : {}), rankUps, fallen };
}
