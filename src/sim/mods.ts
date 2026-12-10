// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The numbers upgrades change. Systems read their values from here instead
// of fixed constants; the defaults reproduce the plain game exactly.

export interface Mods {
  /** The band: walking speed (multiplier), extra hit points per dwarf, damage every blow loses, hit points mended per second. */
  speed: number;
  maxHp: number;
  armor: number;
  regen: number;
  /** Weapons: damage multiplier for all, extra damage for melee and ranged blows, multiplier on the time between them. */
  damage: number;
  meleeDamage: number;
  rangedDamage: number;
  reload: number;
  /** Extra reach of melee weapons and range of ranged ones (tiles); enemies a bolt flies through. */
  meleeReach: number;
  rangedReach: number;
  pierce: number;
  /** Damage dealt back to an enemy each time it strikes a dwarf. */
  thorns: number;
  /** Mining: multiplier on pick power, extra multiplier on ore. */
  minePower: number;
  orePower: number;
  /** Loot: multiplier on units, extra units for ore / gold / gems, double-find chance. */
  yield: number;
  oreUnits: number;
  goldUnits: number;
  gemUnits: number;
  luckyChance: number;
  /** Chance that breaking a tile also breaks a neighbour of the same kind. */
  chainChance: number;
  xp: number;
  /** Noise: multiplier on the threat mining makes; multipliers on the time between hatchings in lairs and between burrowers. */
  threat: number;
  broodSpacing: number;
  spawnSpacing: number;
  /** Per kill: extra trophies and gold. */
  trophyBonus: number;
  killGold: number;
  /** Level-up offers that show one more card, and the luck for rare cards. */
  extraChoices: number;
  luck: number;
  /** Keystones: a bolt that kills flies on to the next enemy; double damage from dwarves below half their hit points; */
  ricochet: boolean;
  lastStand: boolean;
  /** the band's speed while it carries the Heartstone (share of its own); */
  carrySpeed: number;
  /** a broken tile cracks the rock round it (share of each neighbour's hit points); */
  echo: number;
  /** blows hit 1 harder per this much gold carried (0 = off); */
  gildedBolts: number;
  /** hit points a dwarf mends per kill; */
  vampire: number;
  /** times the first dwarf to fall rises again; */
  secondWind: number;
  /** mining makes no noise (the deep stirs faster instead). */
  stillness: boolean;
}

export function baseMods(): Mods {
  return {
    speed: 1,
    maxHp: 0,
    armor: 0,
    regen: 0,
    damage: 1,
    meleeDamage: 0,
    rangedDamage: 0,
    reload: 1,
    meleeReach: 0,
    rangedReach: 0,
    pierce: 0,
    thorns: 0,
    minePower: 1,
    orePower: 1,
    yield: 1,
    oreUnits: 0,
    goldUnits: 0,
    gemUnits: 0,
    luckyChance: 0,
    chainChance: 0,
    xp: 1,
    threat: 1,
    broodSpacing: 1,
    spawnSpacing: 1,
    trophyBonus: 0,
    killGold: 0,
    extraChoices: 0,
    luck: 0,
    ricochet: false,
    lastStand: false,
    carrySpeed: 0.7,
    echo: 0,
    gildedBolts: 0,
    vampire: 0,
    secondWind: 0,
    stillness: false,
  };
}
