// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The numbers upgrades change. Systems read their values from here instead
// of fixed constants; the defaults reproduce the plain game exactly.

export interface Mods {
  /** Dwarves: multipliers and additions. */
  minePower: number;
  /** Extra multiplier for mining ore (not plain rock). */
  orePower: number;
  dwarfSpeed: number;
  bagCapacity: number;
  /** Extra path cost (10 per tile) dwarves will walk for work. */
  searchCost: number;
  xp: number;
  threat: number;
  /** Ballistas: how many, and their stats. */
  ballistas: number;
  ballistaDamage: number;
  ballistaReload: number;
  ballistaRange: number;
}

export function baseMods(): Mods {
  return {
    minePower: 1,
    orePower: 1,
    dwarfSpeed: 1,
    bagCapacity: 0,
    searchCost: 0,
    xp: 1,
    threat: 1,
    ballistas: 1,
    ballistaDamage: 0,
    ballistaReload: 1,
    ballistaRange: 0,
  };
}
