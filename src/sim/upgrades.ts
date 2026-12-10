// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The upgrades offered at level-ups. Each has a rarity, a limit on how
// often it can be taken, optionally a requirement, and an effect on the
// world (mostly on world.mods). Names and texts live in the language files
// under upgrade.<id>.name / .text.
//
// Every card has a tag (UPGRADE_TAGS) naming the build it feeds, shown on
// the card. Keystones change a rule of the dive instead of a number; they
// are rare, come once, and each favours a build.
//
// Offers come from their own random stream (world.choiceRng), so looking
// at cards never changes anything else in the simulation.

import type { World } from "./world.ts";

export const Rarity = { Common: 0, Uncommon: 1, Rare: 2, Legendary: 3 } as const;
export type RarityLevel = (typeof Rarity)[keyof typeof Rarity];
/** Base weight of each rarity in an offer. */
export const RARITY_WEIGHT: readonly number[] = [60, 28, 10, 2];

export interface Upgrade {
  readonly id: string;
  readonly rarity: RarityLevel;
  /** How many times it can be taken in one mission. */
  readonly max: number;
  readonly requires?: (world: World) => boolean;
  /** Only offered when this rune is in the mission's loadout. */
  readonly rune?: string;
  /** It makes one thing worse, too (shown as its own line: upgrade.<id>.cost). */
  readonly drawback?: boolean;
  /** It changes a rule of the dive rather than a number (shown as a keystone). */
  readonly keystone?: boolean;
  readonly apply: (world: World) => void;
}

const heal = (world: World, hp: number): void => {
  world.campHp = Math.min(world.campMaxHp, world.campHp + hp);
};

/** A card with a drawback: `apply` gets the mods (and the world for the camp). */
const trade = (id: string, rarity: RarityLevel, max: number, apply: (mods: World["mods"], world: World) => void): Upgrade => ({
  id,
  rarity,
  max,
  drawback: true,
  apply: (w) => apply(w.mods, w),
});

export const UPGRADES: readonly Upgrade[] = [
  // Mining.
  { id: "sharpPicks", rarity: Rarity.Common, max: 5, apply: (w) => void (w.mods.minePower *= 1.25) },
  { id: "oreBreakers", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.orePower *= 1.5) },
  { id: "bigSacks", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.bagCapacity += 2) },
  { id: "sturdyBoots", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.dwarfSpeed *= 1.15) },
  { id: "oreSense", rarity: Rarity.Common, max: 2, apply: (w) => void (w.mods.searchCost += 400) },
  { id: "prospector", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.oreUnits += 1) },
  { id: "goldFever", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.goldUnits += 3) },
  { id: "gemCutter", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.gemUnits += 3) },
  { id: "luckyStrike", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.luckyChance += 0.2) },
  { id: "chainMining", rarity: Rarity.Rare, max: 2, apply: (w) => void (w.mods.chainChance += 0.25) },
  { id: "scholars", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.xp *= 1.2) },
  {
    id: "newRecruit",
    rarity: Rarity.Uncommon,
    max: 4,
    requires: (w) => w.dwarves.count < w.dwarves.capacity,
    apply: (w) => w.spawnDwarves(1),
  },
  {
    id: "overtime",
    rarity: Rarity.Common,
    max: 3,
    drawback: true,
    apply: (w) => {
      w.mods.minePower *= 1.1;
      w.mods.dwarfSpeed *= 1.1;
      w.mods.threat *= 1.1;
    },
  },
  // Noise and danger: trade safety for loot or the other way round.
  { id: "quietPicks", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.threat *= 0.85) },
  {
    id: "loudAndProud",
    rarity: Rarity.Uncommon,
    max: 2,
    drawback: true,
    apply: (w) => {
      w.mods.threat *= 1.3;
      w.mods.yield *= 1.3;
    },
  },
  { id: "alarmBell", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.waveSpacing *= 1.12) },
  // Camp.
  {
    id: "palisade",
    rarity: Rarity.Common,
    max: 4,
    apply: (w) => {
      w.campMaxHp += 25;
      heal(w, 25);
    },
  },
  { id: "mending", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.campRegen += 0.25) },
  { id: "spikedWalls", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.spikes += 2) },
  { id: "tarPits", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.tarSlow = Math.min(0.6, w.mods.tarSlow + 0.3)) },
  { id: "coalStove", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.coalHeal += 1) },
  { id: "stoneWalls", rarity: Rarity.Rare, max: 1, apply: (w) => void (w.mods.stoneWalls = true) },
  { id: "secondWind", rarity: Rarity.Legendary, max: 1, apply: (w) => void (w.mods.secondWind += 1) },
  { id: "heartyMeal", rarity: Rarity.Common, max: 99, apply: (w) => heal(w, 30) },
  // Ballistas.
  { id: "crankedWinches", rarity: Rarity.Common, max: 5, apply: (w) => void (w.mods.ballistaReload *= 0.85) },
  { id: "barbedBolts", rarity: Rarity.Common, max: 5, apply: (w) => void (w.mods.ballistaDamage += 3) },
  { id: "longerBows", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.ballistaRange += 1) },
  { id: "anotherBallista", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.ballistas += 1) },
  { id: "boomBolts", rarity: Rarity.Rare, max: 2, apply: (w) => void (w.mods.splash += 0.5) },
  { id: "trophyHunters", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.trophyBonus += 1) },
  { id: "goldenBolts", rarity: Rarity.Legendary, max: 1, apply: (w) => void (w.mods.killGold += 1) },
  // Guards.
  { id: "shieldWall", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.guardDamage += 3) },
  { id: "warHorn", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.guardReload *= 0.85) },
  { id: "longSpears", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.guardRange += 1) },
  {
    id: "veterans",
    rarity: Rarity.Rare,
    max: 2,
    apply: (w) => {
      w.mods.guardDamage += 4;
      w.mods.guardReload *= 0.8;
    },
  },
  // The goal and the detours.
  { id: "heartCompass", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.heartPull *= 1.5) },
  { id: "dowsingRod", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.vaultPull *= 2.5) },
  // Luck.
  { id: "fourLeafClover", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.luck += 0.5) },
  { id: "quickLearner", rarity: Rarity.Rare, max: 1, apply: (w) => void (w.mods.extraChoices += 3) },
  // Trade-offs: one thing better, another worse. They make builds differ.
  trade("packMules", Rarity.Common, 2, (m) => void ((m.bagCapacity += 4), (m.dwarfSpeed *= 0.75))),
  trade("lightLoads", Rarity.Common, 2, (m) => void ((m.dwarfSpeed *= 1.3), (m.bagCapacity -= 2))),
  trade("blastingPowder", Rarity.Uncommon, 2, (m) => void ((m.minePower *= 1.6), (m.threat *= 1.3))),
  trade("quietFeet", Rarity.Common, 2, (m) => void ((m.threat *= 0.7), (m.minePower *= 0.8))),
  trade("hoarders", Rarity.Common, 2, (m) => void ((m.oreUnits += 2), (m.ballistaReload *= 1.25))),
  trade("tunnelVision", Rarity.Uncommon, 1, (m) => void ((m.heartPull *= 2.5), (m.yield *= 0.75))),
  trade("deepGreed", Rarity.Uncommon, 2, (m) => void ((m.goldUnits += 3), (m.gemUnits += 3), (m.waveSpacing *= 0.85))),
  trade("meltedAxes", Rarity.Uncommon, 2, (m) => void ((m.ballistaDamage += 6), (m.guardDamage -= 6))),
  trade("overdrawnWinches", Rarity.Common, 3, (m) => void ((m.ballistaReload *= 0.7), (m.ballistaDamage -= 3))),
  trade("fortressMind", Rarity.Uncommon, 1, (m) => void ((m.ballistas += 1), (m.dwarfSpeed *= 0.85))),
  trade("berserkers", Rarity.Uncommon, 2, (m, w) => {
    m.guardDamage += 6;
    w.campMaxHp = Math.max(10, Math.round(w.campMaxHp * 0.65));
    w.campHp = Math.min(w.campHp, w.campMaxHp);
  }),
  trade("shieldBearers", Rarity.Common, 2, (m) => void ((m.campArmor = Math.min(0.6, m.campArmor + 0.2)), (m.guardReload *= 1.3))),
  trade("ironRations", Rarity.Common, 2, (m, w) => {
    w.campMaxHp += 40;
    heal(w, 40);
    m.minePower *= 0.75;
  }),
  trade("bloodOath", Rarity.Uncommon, 1, (m) => void ((m.xp *= 1.5), (m.campArmor -= 0.25))),
  trade("warPaint", Rarity.Uncommon, 2, (m) => void ((m.trophyBonus += 2), (m.threat *= 1.35))),
  // Keystones: one rule changed, once a dive.
  { id: "militia", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.militia = true) },
  { id: "ricochet", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.ricochet = true) },
  { id: "lastStand", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.lastStand = true) },
  {
    id: "shoulders",
    rarity: Rarity.Rare,
    max: 1,
    keystone: true,
    apply: (w) => {
      w.mods.carrySpeed = 1;
      w.wakeFactor *= 0.7;
    },
  },
  { id: "echoPicks", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.echo = 0.3) },
  { id: "gildedBolts", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.gildedBolts = 15) },
  { id: "trophyWalls", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.trophyWalls = 5) },
  { id: "guild", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.guild = 2) },
  {
    id: "stillness",
    rarity: Rarity.Legendary,
    max: 1,
    keystone: true,
    drawback: true,
    apply: (w) => {
      w.mods.stillness = true;
      w.stirs *= 1.25;
    },
  },
  // Late cards: the town opens them at its highest levels.
  { id: "mithrilPicks", rarity: Rarity.Legendary, max: 1, apply: (w) => void ((w.mods.minePower *= 1.4), (w.mods.orePower *= 1.2)) },
  trade("greatBallista", Rarity.Rare, 1, (m) => void ((m.ballistaDamage += 8), (m.ballistaReload *= 1.2))),
  {
    id: "ancestorsHall",
    rarity: Rarity.Rare,
    max: 1,
    apply: (w) => {
      w.campMaxHp += 60;
      heal(w, 60);
      w.mods.campArmor = Math.min(0.6, w.mods.campArmor + 0.1);
    },
  },
  { id: "deepMaps", rarity: Rarity.Rare, max: 1, apply: (w) => void ((w.mods.heartPull *= 1.5), (w.mods.vaultPull *= 1.5), (w.mods.searchCost += 300)) },
  { id: "kingsAle", rarity: Rarity.Rare, max: 1, apply: (w) => void ((w.mods.dwarfSpeed *= 1.15), (w.mods.xp *= 1.2)) },
  { id: "tunnelRails", rarity: Rarity.Rare, max: 1, apply: (w) => void ((w.mods.dwarfSpeed *= 1.1), (w.mods.bagCapacity += 2)) },
  { id: "heartforge", rarity: Rarity.Legendary, max: 1, apply: (w) => void (w.heartScrolls += 1) },
  { id: "dwarvenSteel", rarity: Rarity.Legendary, max: 1, apply: (w) => void ((w.mods.guardDamage += 6), (w.mods.ballistaDamage += 3)) },
  { id: "oathbound", rarity: Rarity.Legendary, max: 1, apply: (w) => void ((w.mods.extraChoices += 2), (w.mods.luck += 1)) },
  // Cards that only runes bring.
  {
    id: "runicBolts",
    rarity: Rarity.Rare,
    max: 2,
    rune: "thurisaz",
    apply: (w) => {
      w.mods.ballistaDamage += 6;
      w.mods.ballistaReload *= 0.9;
    },
  },
  { id: "deepDelvers", rarity: Rarity.Legendary, max: 1, rune: "uruz", apply: (w) => void (w.mods.oreUnits += 2) },
  {
    id: "stoneskin",
    rarity: Rarity.Rare,
    max: 2,
    rune: "berkano",
    apply: (w) => void (w.mods.campArmor = Math.min(0.6, w.mods.campArmor + 0.25)),
  },
  { id: "roadSong", rarity: Rarity.Uncommon, max: 3, rune: "raido", apply: (w) => void ((w.mods.dwarfSpeed *= 1.1), (w.mods.bagCapacity += 1)) },
  { id: "hearthFire", rarity: Rarity.Uncommon, max: 3, rune: "othala", apply: (w) => void (w.mods.coalHeal += 1) },
  { id: "treasureMap", rarity: Rarity.Rare, max: 1, rune: "fehu", apply: (w) => void (w.mods.goldUnits += 3) },
];

/** Builds a card can feed; names in the language files under tag.<tag>. */
export const TAGS = ["mining", "haul", "camp", "bolts", "guards", "loot", "noise", "luck"] as const;
export type Tag = (typeof TAGS)[number];

/** The tag of every card, by id. */
export const UPGRADE_TAGS: Readonly<Record<string, Tag>> = {
  sharpPicks: "mining", oreBreakers: "mining", bigSacks: "haul", sturdyBoots: "haul", oreSense: "mining", prospector: "loot",
  goldFever: "loot", gemCutter: "loot", luckyStrike: "loot", chainMining: "mining", scholars: "luck", newRecruit: "mining",
  overtime: "mining", quietPicks: "noise", loudAndProud: "loot", alarmBell: "noise", palisade: "camp", mending: "camp",
  spikedWalls: "camp", tarPits: "camp", coalStove: "camp", stoneWalls: "camp", secondWind: "camp", heartyMeal: "camp",
  crankedWinches: "bolts", barbedBolts: "bolts", longerBows: "bolts", anotherBallista: "bolts", boomBolts: "bolts",
  trophyHunters: "loot", goldenBolts: "loot", shieldWall: "guards", warHorn: "guards", longSpears: "guards", veterans: "guards",
  heartCompass: "haul", dowsingRod: "loot", fourLeafClover: "luck", quickLearner: "luck", packMules: "haul", lightLoads: "haul",
  blastingPowder: "mining", quietFeet: "noise", hoarders: "loot", tunnelVision: "haul", deepGreed: "loot", meltedAxes: "bolts",
  overdrawnWinches: "bolts", fortressMind: "bolts", berserkers: "guards", shieldBearers: "camp", ironRations: "camp",
  bloodOath: "luck", warPaint: "guards", runicBolts: "bolts", deepDelvers: "mining", stoneskin: "camp", roadSong: "haul",
  hearthFire: "camp", treasureMap: "loot",
  militia: "guards", ricochet: "bolts", lastStand: "camp", shoulders: "haul", echoPicks: "mining", gildedBolts: "loot",
  trophyWalls: "guards", guild: "loot", stillness: "noise",
  tunnelRails: "haul", heartforge: "luck", mithrilPicks: "mining", greatBallista: "bolts", ancestorsHall: "camp", deepMaps: "haul", kingsAle: "haul", dwarvenSteel: "guards",
  oathbound: "luck",
};

/** Index of an upgrade by id (throws if unknown). */
export function upgradeIndex(id: string): number {
  const i = UPGRADES.findIndex((u) => u.id === id);
  if (i < 0) throw new Error(`unknown upgrade ${id}`);
  return i;
}

/** Fills world.offer with distinct upgrades, weighted by rarity and luck. */
export function makeOffer(world: World): void {
  let cards = 3;
  if (world.mods.extraChoices > 0) {
    world.mods.extraChoices--;
    cards++;
  }
  const candidates: number[] = [];
  const weights: number[] = [];
  UPGRADES.forEach((upgrade, i) => {
    if ((world.stacks[i] ?? 0) >= upgrade.max) return;
    if (upgrade.requires && !upgrade.requires(world)) return;
    if (upgrade.rune !== undefined && !world.runes.includes(upgrade.rune)) return;
    if (world.locked.size > 0 && world.locked.has(`card:${upgrade.id}`)) return;
    const base = RARITY_WEIGHT[upgrade.rarity] ?? 1;
    candidates.push(i);
    weights.push(upgrade.rarity >= Rarity.Rare ? base * (1 + world.mods.luck) : base);
  });
  const offer: number[] = [];
  const rng = world.choiceRng;
  while (offer.length < cards && candidates.length > 0) {
    let total = 0;
    for (const w of weights) total += w;
    let pick = rng.next() * total;
    let k = 0;
    while (k < weights.length - 1 && pick >= (weights[k] ?? 0)) {
      pick -= weights[k] ?? 0;
      k++;
    }
    offer.push(candidates[k] ?? 0);
    candidates.splice(k, 1);
    weights.splice(k, 1);
  }
  world.offer = offer;
}

/** Takes card `option` of the current offer. Returns false if there is no such card. */
export function choose(world: World, option: number): boolean {
  const index = world.offer[option];
  if (index === undefined) return false;
  const upgrade = UPGRADES[index];
  if (!upgrade) return false;
  upgrade.apply(world);
  world.stacks[index] = (world.stacks[index] ?? 0) + 1;
  world.picks.push(index);
  world.pendingLevelUps--;
  world.offer = [];
  if (world.pendingLevelUps > 0) makeOffer(world);
  return true;
}
