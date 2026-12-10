// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Everything the town contributes to a dive, as plain data. Together with
// the command log it is enough to replay a dive exactly.

import { Rng } from "../engine/rng.ts";
import { BAND_MAX, joinBand } from "./band.ts";
import { biomeOf } from "./biomes.ts";
import { offerBoons } from "./boons.ts";
import { depthRules } from "./depths.ts";
import { generateMine, type MineLayout } from "./generate.ts";
import { sowHazards } from "./hazards.ts";
import { lairsAt } from "./lairs.ts";
import { modifierById } from "./modifiers.ts";
import { runeById, runeStrength } from "./runes.ts";
import { boostOf, traitById } from "./traits.ts";
import { type CrewStats, World } from "./world.ts";

export interface MissionSetup {
  readonly seed: number;
  /** Depth on the ladder (1 = the first). */
  readonly depth: number;
  /** Dwarves the band starts with; the rest of the crew wait in the rock to be dug free. */
  readonly dwarves: number;
  /** Building levels: the hall's mail, the smithy's picks and blades, the smelter's bolts, the tavern's room for more. */
  readonly hall: number;
  readonly smithy: number;
  readonly smelter: number;
  readonly tavern?: number;
  /** Runes in the loadout, with their ranks. */
  readonly runes: readonly { readonly id: string; readonly rank: number }[];
  /**
   * The named dwarves, in the order they join (the leader first): their
   * traits and ranks. Without it, every dwarf is plain. Their look and
   * name only matter to the screen.
   */
  readonly crew?: readonly CrewMember[];
  /** Cards and incidents the town has not opened yet ("card:id", "incident:id"); without it, everything is open. */
  readonly locked?: readonly string[];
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

/** The band's size limit without the tavern; one more every TAVERN_PER_DWARF tavern levels, up to BAND_MAX. */
export const BAND_BASE = 3;
export const TAVERN_PER_DWARF = 2;
/** Hit points per hall level above the first. */
export const HALL_HP = 3;
/** Per smithy level: harder digging, harder blows (shares). */
export const SMITHY_MINING = 0.1;
export const SMITHY_DAMAGE = 0.04;
/** Per smelter level: extra damage of every bolt; the crossbow needs a smelter. */
export const SMELTER_BOLTS = 1;
/** The start's rolls on the leader: hit points, and shares of speed and pick power, each between these. */
export const ROLL_HP: readonly [number, number] = [-4, 6];
export const ROLL_SPEED: readonly [number, number] = [-0.05, 0.08];
export const ROLL_POWER: readonly [number, number] = [-0.08, 0.12];

/** How many dwarves the band may grow to with a tavern of `level`. */
export function bandLimit(level: number): number {
  return Math.min(BAND_MAX, BAND_BASE + Math.floor(Math.max(0, level) / TAVERN_PER_DWARF));
}

/** Weapons the leader may take with a smelter of `level`. */
export function weaponsAt(smelter: number): string[] {
  return smelter >= 1 ? ["axe", "crossbow"] : ["axe"];
}

/** Creates the dive's world: mine and depth, the crew, the town's gear and the runes; level-up offers and incidents come unless turned off. */
export function startMission(setup: MissionSetup, offers = true, incidents = offers): { world: World; layout: MineLayout } {
  const world = new World({ width: MAP_WIDTH, height: MAP_HEIGHT, seed: setup.seed, offers });
  world.incidentsOn = incidents;
  for (const key of setup.locked ?? []) world.locked.add(key);
  const rules = depthRules(setup.depth);
  world.depth = setup.depth;
  world.biome = biomeOf(setup.depth);
  world.heartDistance = rules.heartDistance;
  world.heartScrolls = rules.heartScrolls;
  world.heartGold = rules.heartGold;
  world.enemyHp = rules.enemyHp;
  world.spawnScale = rules.spawnScale;
  world.stirs = rules.stirs;
  world.wake = rules.wake;
  world.mods.yield *= rules.yield;
  world.bandMax = bandLimit(setup.tavern ?? 0);
  world.weapons = weaponsAt(setup.smelter);
  const start = Math.max(1, Math.min(world.bandMax, setup.dwarves));
  // One lost dwarf more than the band has room for, so a missed hollow is no dead end.
  const layout = generateMine(world, { veins: rules.veins, lairs: lairsAt(setup.depth), lost: world.bandMax - start + 1 });
  sowHazards(world);
  // The crew's numbers: traits and ranks, and the start's rolls on the leader (their own dice, so the mine stays the same).
  const rolls = new Rng((setup.seed ^ 0x9e3779b9) >>> 0);
  world.rolls = {
    hp: ROLL_HP[0] + rolls.int(ROLL_HP[1] - ROLL_HP[0] + 1),
    speed: Math.round(rolls.range(ROLL_SPEED[0], ROLL_SPEED[1]) * 100) / 100,
    power: Math.round(rolls.range(ROLL_POWER[0], ROLL_POWER[1]) * 100) / 100,
  };
  const crew: CrewStats[] = [];
  for (let i = 0; i < world.bandMax; i++) {
    const member = setup.crew?.[i];
    const boost = boostOf(member?.trait ?? "", member?.rank ?? 0);
    const lead = i === 0;
    crew.push({
      speed: boost.speed * (lead ? 1 + world.rolls.speed : 1),
      power: boost.power * (lead ? 1 + world.rolls.power : 1),
      blow: boost.blow,
      hp: boost.hp + (lead ? world.rolls.hp : 0),
      // The rest take the weapons the town has, in turn.
      ...(lead ? {} : { weapon: world.weapons[i % world.weapons.length] ?? "axe" }),
    });
    if (member) traitById(member.trait)?.troop?.(world);
  }
  world.crew = crew;
  world.mods.maxHp += HALL_HP * Math.max(0, setup.hall - 1);
  world.mods.minePower *= 1 + SMITHY_MINING * setup.smithy;
  world.mods.damage *= 1 + SMITHY_DAMAGE * setup.smithy;
  world.mods.rangedDamage += SMELTER_BOLTS * setup.smelter;
  if (setup.modifier !== undefined) modifierById(setup.modifier)?.apply(world);
  for (const { id, rank } of setup.runes) {
    const rune = runeById(id);
    if (!rune || rank < 1) continue;
    rune.apply(world, runeStrength(rank));
    world.runes.push(id);
  }
  // The band climbs down the shaft, the leader first.
  for (let k = 0; k < start; k++) joinBand(world, world.campX + 0.5 + (k % 2 === 0 ? 0 : 0.4) * (k > 2 ? -1 : 1), world.campY + 0.9 + 0.2 * k);
  offerBoons(world);
  return { world, layout };
}
