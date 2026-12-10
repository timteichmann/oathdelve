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
  /** Loot: multiplier on units, extra units for ore / gold / gems, double-find chance. */
  yield: number;
  oreUnits: number;
  goldUnits: number;
  gemUnits: number;
  luckyChance: number;
  /** Chance that breaking a tile also breaks a neighbour of the same kind. */
  chainChance: number;
  /** Camp: hit points regained per second; per coal unit banked; walls per stone. */
  campRegen: number;
  coalHeal: number;
  stoneWalls: boolean;
  /** Share of attack damage the camp shrugs off. */
  campArmor: number;
  /** Damage to an enemy each time it attacks the camp. */
  spikes: number;
  /** Slowdown (0..1) of enemies near the camp. */
  tarSlow: number;
  /** Bolts: share of damage splashed onto enemies next to the target. */
  splash: number;
  /** Per kill: extra trophies and gold. */
  trophyBonus: number;
  killGold: number;
  /** Times the camp gets back up when it falls. */
  secondWind: number;
  /** Multiplier on the threat between two waves. */
  waveSpacing: number;
  /** Level-up offers that show one more card, and the luck for rare cards. */
  extraChoices: number;
  luck: number;
  /** Guards: extra damage and reach, multiplier on the time between blows. */
  guardDamage: number;
  guardRange: number;
  guardReload: number;
  /** Multipliers on how strongly dwarves dig toward the Heartstone and the vaults. */
  heartPull: number;
  vaultPull: number;
  /** Delvers strike any enemy in reach, not only the creature hunting them. */
  militia: boolean;
  /** Keystones: a bolt that kills flies on to the next enemy; double blows while the camp is low; */
  ricochet: boolean;
  lastStand: boolean;
  /** the Heartstone's carrier walks at this share of a dwarf's speed; */
  carrySpeed: number;
  /** a broken tile cracks the rock round it (share of each neighbour's hit points); */
  echo: number;
  /** bolts hit 1 harder per this much banked gold (0 = off); */
  gildedBolts: number;
  /** every this many trophies banked add a camp hit point (0 = off); */
  trophyWalls: number;
  /** extra ore units for prospectors; */
  guild: number;
  /** mining makes no noise (the deep stirs faster instead). */
  stillness: boolean;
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
    yield: 1,
    oreUnits: 0,
    goldUnits: 0,
    gemUnits: 0,
    luckyChance: 0,
    chainChance: 0,
    campRegen: 0,
    coalHeal: 0,
    stoneWalls: false,
    campArmor: 0,
    spikes: 0,
    tarSlow: 0,
    splash: 0,
    trophyBonus: 0,
    killGold: 0,
    secondWind: 0,
    waveSpacing: 1,
    extraChoices: 0,
    luck: 0,
    guardDamage: 0,
    guardRange: 0,
    guardReload: 1,
    heartPull: 1,
    vaultPull: 1,
    militia: false,
    ricochet: false,
    lastStand: false,
    carrySpeed: 0.6,
    echo: 0,
    gildedBolts: 0,
    trophyWalls: 0,
    guild: 0,
    stillness: false,
  };
}
