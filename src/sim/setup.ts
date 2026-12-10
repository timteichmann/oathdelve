// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Everything the town contributes to a mission, as plain data. Together
// with the command log it is enough to replay a mission exactly.

import { biomeOf } from "./biomes.ts";
import { depthRules } from "./depths.ts";
import { DWARF_HP } from "./dwarves.ts";
import { sowHazards } from "./hazards.ts";
import { modifierById } from "./modifiers.ts";
import { boostOf, traitById } from "./traits.ts";
import { generateMine, type MineLayout } from "./generate.ts";
import { lairsAt } from "./lairs.ts";
import { runeById, runeStrength } from "./runes.ts";
import { World } from "./world.ts";

export interface MissionSetup {
  readonly seed: number;
  /** Depth on the ladder (1 = the first). */
  readonly depth: number;
  readonly dwarves: number;
  /** Building levels: the hall's walls, the smithy's picks and axes, the smelter's bolts. */
  readonly hall: number;
  readonly smithy: number;
  readonly smelter: number;
  /** Runes in the loadout, with their ranks. */
  readonly runes: readonly { readonly id: string; readonly rank: number }[];
  /**
   * The named dwarves going down, in order (the first `dwarves` of them):
   * their traits and ranks. Without it, every dwarf is plain. Their look
   * and name only matter to the screen.
   */
  readonly crew?: readonly CrewMember[];
  /** Cards and incidents the town has not opened yet ("card:id", "incident:id"); without it, everything is open. */
  readonly locked?: readonly string[];
  /** Whether the player gives dig orders (only marked rock is dug); without, dwarves choose their own work (bots, tests). */
  readonly orders?: boolean;
  /** A modifier twisting the whole dive (modifiers.ts), e.g. the daily dive's. */
  readonly modifier?: string;
}

export interface CrewMember {
  readonly trait: string;
  readonly rank: number;
  readonly look?: number;
  readonly name?: string;
}

export const MAP_WIDTH = 64;
export const MAP_HEIGHT = 96;

/** Camp hit points per hall level above the first. */
export const HALL_HP = 15;
/** Per smithy level: faster mining, faster on ore, harder guard blows. */
export const SMITHY_MINING = 0.1;
export const SMITHY_ORE = 0.05;
export const SMITHY_GUARD = 1;
/** Per smelter level: bolt damage; and the levels that each add a ballista. */
export const SMELTER_BOLTS = 1;
export const SMELTER_BALLISTAS: readonly number[] = [3, 5];

/** Creates the mission's world: mine and depth, dwarves, the town's gear and the runes; level-up offers and incidents come unless turned off. */
export function startMission(setup: MissionSetup, offers = true, incidents = offers): { world: World; layout: MineLayout } {
  const world = new World({ width: MAP_WIDTH, height: MAP_HEIGHT, seed: setup.seed, offers });
  world.incidentsOn = incidents;
  world.orders = setup.orders === true;
  for (const key of setup.locked ?? []) world.locked.add(key);
  const rules = depthRules(setup.depth);
  world.depth = setup.depth;
  world.biome = biomeOf(setup.depth);
  world.heartDistance = rules.heartDistance;
  world.heartScrolls = rules.heartScrolls;
  world.heartGold = rules.heartGold;
  world.enemyHp = rules.enemyHp;
  world.waveScale = rules.waveScale;
  world.stirs = rules.stirs;
  world.wakeFactor = rules.wake;
  world.mods.yield *= rules.yield;
  // Under dig orders the mine starts as the camp's cave alone, with lairs in the rock.
  const layout = world.orders ? generateMine(world, 0, rules.veins, lairsAt(setup.depth)) : generateMine(world, undefined, rules.veins);
  sowHazards(world);
  world.spawnDwarves(setup.dwarves);
  setup.crew?.slice(0, setup.dwarves).forEach((member, i) => {
    const boost = boostOf(member.trait, member.rank);
    const { dwarves } = world;
    dwarves.speed[i] = boost.speed;
    dwarves.power[i] = boost.power;
    dwarves.bagBonus[i] = boost.bag;
    dwarves.blow[i] = boost.blow;
    dwarves.maxHp[i] = dwarves.hp[i] = Math.max(5, DWARF_HP + boost.hp);
    traitById(member.trait)?.troop?.(world);
  });
  world.campMaxHp += HALL_HP * Math.max(0, setup.hall - 1);
  world.mods.minePower *= 1 + SMITHY_MINING * setup.smithy;
  world.mods.orePower *= 1 + SMITHY_ORE * setup.smithy;
  world.mods.guardDamage += SMITHY_GUARD * setup.smithy;
  world.mods.ballistaDamage += SMELTER_BOLTS * setup.smelter;
  world.mods.ballistas += SMELTER_BALLISTAS.filter((level) => setup.smelter >= level).length;
  world.campHp = world.campMaxHp;
  if (setup.modifier !== undefined) modifierById(setup.modifier)?.apply(world);
  for (const { id, rank } of setup.runes) {
    const rune = runeById(id);
    if (!rune || rank < 1) continue;
    rune.apply(world, runeStrength(rank));
    world.runes.push(id);
  }
  return { world, layout };
}
