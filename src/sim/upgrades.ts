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

import { healBand, toughen } from "./band.ts";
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

/** A card with a drawback: `apply` gets the mods (and the world for the band). */
const trade = (id: string, rarity: RarityLevel, max: number, apply: (mods: World["mods"], world: World) => void): Upgrade => ({
  id,
  rarity,
  max,
  drawback: true,
  apply: (w) => apply(w.mods, w),
});

export const UPGRADES: readonly Upgrade[] = [
  // Weapons, all of them.
  { id: "sharpEdges", rarity: Rarity.Common, max: 5, apply: (w) => void (w.mods.damage *= 1.15) },
  { id: "quickHands", rarity: Rarity.Common, max: 5, apply: (w) => void (w.mods.reload *= 0.88) },
  // Blades: round the dwarf.
  { id: "heavyBlows", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.meleeDamage += 3) },
  { id: "wideSwings", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.meleeReach += 0.3) },
  // Bolts: from afar.
  { id: "barbedBolts", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.rangedDamage += 3) },
  { id: "longerBows", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.rangedReach += 1) },
  { id: "piercingBolts", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.pierce += 1) },
  // The band: hit points, armour, mending, the march.
  { id: "thickHide", rarity: Rarity.Common, max: 4, apply: (w) => toughen(w, 8) },
  { id: "chainmail", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.armor += 1) },
  { id: "mending", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.regen += 0.3) },
  { id: "heartyMeal", rarity: Rarity.Common, max: 99, apply: (w) => healBand(w, 15) },
  { id: "sturdyBoots", rarity: Rarity.Common, max: 4, apply: (w) => void (w.mods.speed *= 1.1) },
  { id: "spikedArmour", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.thorns += 3) },
  {
    id: "newRecruit",
    rarity: Rarity.Uncommon,
    max: 4,
    requires: (w) => w.band.count < w.bandMax,
    apply: (w) => void w.reinforce(),
  },
  // Mining.
  { id: "sharpPicks", rarity: Rarity.Common, max: 5, apply: (w) => void (w.mods.minePower *= 1.25) },
  { id: "oreBreakers", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.orePower *= 1.5) },
  { id: "chainMining", rarity: Rarity.Rare, max: 2, apply: (w) => void (w.mods.chainChance += 0.25) },
  // Loot.
  { id: "prospector", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.oreUnits += 1) },
  { id: "goldFever", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.goldUnits += 3) },
  { id: "gemCutter", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.gemUnits += 3) },
  { id: "luckyStrike", rarity: Rarity.Uncommon, max: 3, apply: (w) => void (w.mods.luckyChance += 0.2) },
  { id: "trophyHunters", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.trophyBonus += 1) },
  { id: "goldenTeeth", rarity: Rarity.Legendary, max: 1, apply: (w) => void (w.mods.killGold += 1) },
  // Noise: fewer or more of the deep's creatures.
  { id: "quietPicks", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.threat *= 0.85) },
  { id: "alarmBell", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.broodSpacing *= 1.12) },
  { id: "deepSleep", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.spawnSpacing *= 1.12) },
  // Luck.
  { id: "scholars", rarity: Rarity.Common, max: 3, apply: (w) => void (w.mods.xp *= 1.2) },
  { id: "fourLeafClover", rarity: Rarity.Uncommon, max: 2, apply: (w) => void (w.mods.luck += 0.5) },
  { id: "quickLearner", rarity: Rarity.Rare, max: 1, apply: (w) => void (w.mods.extraChoices += 3) },
  // Trade-offs: one thing better, another worse. They make builds differ.
  trade("berserkers", Rarity.Uncommon, 2, (m, w) => void ((m.damage *= 1.4), toughen(w, -6))),
  trade("ironRations", Rarity.Common, 2, (m, w) => void (toughen(w, 12), (m.speed *= 0.9))),
  trade("lightLoads", Rarity.Common, 2, (m) => void ((m.speed *= 1.25), (m.armor -= 1))),
  trade("greatAxes", Rarity.Uncommon, 2, (m) => void ((m.meleeDamage += 6), (m.reload *= 1.15))),
  trade("overdrawnBows", Rarity.Common, 3, (m) => void ((m.reload *= 0.75), (m.rangedDamage -= 2))),
  trade("blastingPowder", Rarity.Uncommon, 2, (m) => void ((m.minePower *= 1.6), (m.threat *= 1.3))),
  trade("quietFeet", Rarity.Common, 2, (m) => void ((m.threat *= 0.7), (m.minePower *= 0.8))),
  trade("loudAndProud", Rarity.Uncommon, 2, (m) => void ((m.threat *= 1.3), (m.yield *= 1.3))),
  trade("deepGreed", Rarity.Uncommon, 2, (m) => void ((m.goldUnits += 3), (m.gemUnits += 3), (m.spawnSpacing *= 0.87))),
  trade("bloodOath", Rarity.Uncommon, 1, (m) => void ((m.xp *= 1.5), (m.armor -= 1))),
  trade("warPaint", Rarity.Uncommon, 2, (m) => void ((m.trophyBonus += 2), (m.threat *= 1.35))),
  // Keystones: one rule changed, once a dive.
  { id: "ricochet", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.ricochet = true) },
  { id: "lastStand", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.lastStand = true) },
  {
    id: "shoulders",
    rarity: Rarity.Rare,
    max: 1,
    keystone: true,
    apply: (w) => {
      w.mods.carrySpeed = 1;
      w.wake = Math.round(w.wake * 0.7);
    },
  },
  { id: "echoPicks", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.echo = 0.3) },
  { id: "gildedBlades", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.gildedBolts = 15) },
  { id: "vampire", rarity: Rarity.Rare, max: 1, keystone: true, apply: (w) => void (w.mods.vampire = 1) },
  { id: "secondWind", rarity: Rarity.Legendary, max: 1, keystone: true, apply: (w) => void (w.mods.secondWind += 1) },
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
  { id: "kingsAle", rarity: Rarity.Rare, max: 1, apply: (w) => void ((w.mods.speed *= 1.15), (w.mods.xp *= 1.2)) },
  { id: "ancestorsShield", rarity: Rarity.Rare, max: 1, apply: (w) => void (toughen(w, 15), (w.mods.armor += 1)) },
  { id: "heartforge", rarity: Rarity.Legendary, max: 1, apply: (w) => void (w.heartScrolls += 1) },
  { id: "dwarvenSteel", rarity: Rarity.Legendary, max: 1, apply: (w) => void (w.mods.damage *= 1.3) },
  { id: "oathbound", rarity: Rarity.Legendary, max: 1, apply: (w) => void ((w.mods.extraChoices += 2), (w.mods.luck += 1)) },
  // Cards that only runes bring.
  { id: "runicEdge", rarity: Rarity.Rare, max: 2, rune: "thurisaz", apply: (w) => void ((w.mods.damage *= 1.2), (w.mods.reload *= 0.9)) },
  { id: "deepDelvers", rarity: Rarity.Legendary, max: 1, rune: "uruz", apply: (w) => void (w.mods.oreUnits += 2) },
  { id: "stoneskin", rarity: Rarity.Rare, max: 2, rune: "berkano", apply: (w) => void (w.mods.armor += 1) },
  { id: "roadSong", rarity: Rarity.Uncommon, max: 3, rune: "raido", apply: (w) => void (w.mods.speed *= 1.1) },
  { id: "hearthFire", rarity: Rarity.Uncommon, max: 3, rune: "othala", apply: (w) => void (w.mods.regen += 0.3) },
  { id: "treasureMap", rarity: Rarity.Rare, max: 1, rune: "fehu", apply: (w) => void (w.mods.goldUnits += 3) },
];

/** Builds a card can feed; names in the language files under tag.<tag>. */
export const TAGS = ["blades", "bolts", "band", "mining", "loot", "noise", "luck"] as const;
export type Tag = (typeof TAGS)[number];

/** The tag of every card, by id. */
export const UPGRADE_TAGS: Readonly<Record<string, Tag>> = {
  sharpEdges: "blades", quickHands: "blades", heavyBlows: "blades", wideSwings: "blades", greatAxes: "blades", berserkers: "blades",
  barbedBolts: "bolts", longerBows: "bolts", piercingBolts: "bolts", overdrawnBows: "bolts", ricochet: "bolts", runicEdge: "bolts",
  thickHide: "band", chainmail: "band", mending: "band", heartyMeal: "band", sturdyBoots: "band", spikedArmour: "band", newRecruit: "band",
  ironRations: "band", lightLoads: "band", lastStand: "band", shoulders: "band", vampire: "band", secondWind: "band", kingsAle: "band",
  ancestorsShield: "band", stoneskin: "band", roadSong: "band", hearthFire: "band", dwarvenSteel: "blades",
  sharpPicks: "mining", oreBreakers: "mining", chainMining: "mining", blastingPowder: "mining", echoPicks: "mining", mithrilPicks: "mining", deepDelvers: "mining",
  prospector: "loot", goldFever: "loot", gemCutter: "loot", luckyStrike: "loot", trophyHunters: "loot", goldenTeeth: "loot", loudAndProud: "loot",
  deepGreed: "loot", warPaint: "loot", gildedBlades: "loot", treasureMap: "loot",
  quietPicks: "noise", alarmBell: "noise", deepSleep: "noise", quietFeet: "noise", stillness: "noise",
  scholars: "luck", fourLeafClover: "luck", quickLearner: "luck", bloodOath: "luck", heartforge: "luck", oathbound: "luck",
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
