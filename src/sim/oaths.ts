// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Oaths: before a mission the troop swears one of three offered Oaths. An
// Oath kept (its goal reached and everyone home by recall) is worth Oath
// scrolls, the more the harder it was. A fallen camp breaks it.

import { Resource } from "./resources.ts";
import type { World } from "./world.ts";

export type OathGoal = "gold" | "gems" | "iron" | "waves" | "tier" | "depth" | "kills" | "tiles" | "trophies" | "nests";

/** Targets per difficulty: easy, bold, reckless. Scrolls are difficulty + 1. */
export const OATH_TARGETS: Readonly<Record<OathGoal, readonly [number, number, number]>> = {
  gold: [10, 25, 50],
  gems: [3, 8, 16],
  iron: [20, 45, 80],
  waves: [3, 5, 8],
  tier: [2, 4, 6],
  depth: [25, 35, 45],
  kills: [25, 60, 120],
  tiles: [120, 250, 400],
  trophies: [30, 70, 140],
  nests: [1, 2, 4],
};
/** Goals without dig orders; with them, no waves come, so digging out nests takes that place. */
const GOALS: readonly OathGoal[] = ["gold", "gems", "iron", "waves", "tier", "depth", "kills", "tiles", "trophies"];
const ORDER_GOALS: readonly OathGoal[] = GOALS.map((goal) => (goal === "waves" ? "nests" : goal));

export interface Oath {
  readonly goal: OathGoal;
  /** 0 easy, 1 bold, 2 reckless. */
  readonly difficulty: number;
  readonly target: number;
  readonly scrolls: number;
}

/** Offers three Oaths with different goals and random difficulties. */
export function offerOaths(world: World): void {
  const rng = world.oathRng;
  const goals = (world.orders ? ORDER_GOALS : GOALS).slice();
  const offer: Oath[] = [];
  for (let k = 0; k < 3 && goals.length > 0; k++) {
    const goal = goals.splice(rng.int(goals.length), 1)[0] ?? "gold";
    const difficulty = rng.int(3);
    offer.push({ goal, difficulty, target: OATH_TARGETS[goal][difficulty] ?? 1, scrolls: difficulty + 1 });
  }
  world.oathOffer = offer;
}

/** How far the sworn Oath's goal has come (compare with its target). */
export function oathProgress(world: World, oath: Oath): number {
  switch (oath.goal) {
    case "gold":
      return world.stock[Resource.Gold] ?? 0;
    case "gems":
      return world.stock[Resource.Gem] ?? 0;
    case "iron":
      return world.stock[Resource.Iron] ?? 0;
    case "trophies":
      return world.stock[Resource.Trophy] ?? 0;
    case "waves":
      return world.wave;
    case "nests":
      return world.nestsCleared;
    case "tier":
      return world.tier;
    case "depth":
      return Math.floor(world.maxDepth);
    case "kills":
      return world.kills;
    case "tiles":
      return world.minedTiles;
  }
}

export function oathKept(world: World): boolean {
  const oath = world.oath;
  return oath !== undefined && oathProgress(world, oath) >= oath.target;
}
