// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Everything the town contributes to a mission, as plain data. Together
// with the command log it is enough to replay a mission exactly.

import { depthRules } from "./depths.ts";
import { generateMine, type MineLayout } from "./generate.ts";
import { runeById } from "./runes.ts";
import { World } from "./world.ts";

export interface MissionSetup {
  readonly seed: number;
  /** Depth on the ladder (1 = the first). */
  readonly depth: number;
  readonly dwarves: number;
  /** Smithy level: better picks and armour. */
  readonly smithy: number;
  /** Rune ids in the loadout. */
  readonly runes: readonly string[];
}

export const MAP_WIDTH = 64;
export const MAP_HEIGHT = 96;

/** Creates the mission's world: mine and depth, dwarves, the smithy's gear and the runes. */
export function startMission(setup: MissionSetup, offers = true): { world: World; layout: MineLayout } {
  const world = new World({ width: MAP_WIDTH, height: MAP_HEIGHT, seed: setup.seed, offers });
  const rules = depthRules(setup.depth);
  world.depth = setup.depth;
  world.heartDistance = rules.heartDistance;
  world.heartScrolls = rules.heartScrolls;
  world.enemyHp = rules.enemyHp;
  world.waveScale = rules.waveScale;
  world.stirs = rules.stirs;
  world.mods.yield *= rules.yield;
  const layout = generateMine(world, undefined, rules.veins);
  world.spawnDwarves(setup.dwarves);
  world.mods.minePower *= 1 + 0.15 * setup.smithy;
  world.mods.orePower *= 1 + 0.1 * setup.smithy;
  world.campMaxHp += 10 * setup.smithy;
  world.campHp = world.campMaxHp;
  for (const id of setup.runes) {
    const rune = runeById(id);
    if (!rune) continue;
    rune.apply(world);
    world.runes.push(id);
  }
  return { world, layout };
}
