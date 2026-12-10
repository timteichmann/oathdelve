// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The daily dive: one mine and one modifier per day (UTC), the same for
// every player, at the deepest depth the town has opened. It can be dived
// once a day; its loot is banked like any dive's, and the best score is
// kept. Everything stays on this device.

import { MODIFIERS } from "../sim/modifiers.ts";
import type { MissionSetup } from "../sim/setup.ts";
import type { Progress } from "./progress.ts";
import { missionSetup } from "./town.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since 1970-01-01 (UTC) at `ms`. */
export function dayNumber(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

function mix(n: number, salt: number): number {
  let h = Math.imul(n ^ salt, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return h >>> 0;
}

/** The mine's seed of a day (never 0). */
export function dailySeed(day: number): number {
  return (mix(day, 0x0da11e) % 0x7ffffffe) + 1;
}

/** The modifiers in the shuffled order of block `block` (MODIFIERS.length days long). */
function blockOrder(block: number): number[] {
  const order = MODIFIERS.map((_, k) => k);
  for (let k = order.length - 1; k > 0; k--) {
    const j = mix(block * 31 + k, 0x5eed) % (k + 1);
    [order[k], order[j]] = [order[j] ?? 0, order[k] ?? 0];
  }
  return order;
}

/**
 * The modifier of a day (an id from MODIFIERS): every block of days shows
 * each modifier once, in a shuffled order, and never the same two days
 * running (a block never starts with the one the last ended with).
 */
export function dailyModifier(day: number): string {
  const n = MODIFIERS.length;
  const block = Math.floor(day / n);
  const order = blockOrder(block);
  if (order[0] === blockOrder(block - 1)[n - 1]) [order[0], order[1]] = [order[1] ?? 0, order[0] ?? 0];
  return MODIFIERS[order[day - block * n] ?? 0]?.id ?? "goldRush";
}

/** Whether today's dive is still to be had. */
export function canDaily(progress: Progress, day: number): boolean {
  return progress.daily.day !== day;
}

/** Today's dive: the town's troop and gear, the day's mine and modifier, at the deepest depth opened. */
export function dailySetup(progress: Progress, day: number): MissionSetup {
  return { ...missionSetup(progress), seed: dailySeed(day), depth: progress.depth, modifier: dailyModifier(day) };
}

/** What a unit of each resource scores, and an Oath scroll. */
const SCORE: readonly number[] = [1, 3, 5, 12, 20, 2];
export const SCROLL_SCORE = 100;

/** A dive's score: its payout by worth, and its scrolls. */
export function score(payout: ArrayLike<number>, scrolls: number): number {
  let total = scrolls * SCROLL_SCORE;
  for (let r = 0; r < SCORE.length; r++) total += (payout[r] ?? 0) * (SCORE[r] ?? 0);
  return total;
}

/** Notes today's dive as done, with its score, and keeps the best. */
export function recordDaily(progress: Progress, day: number, points: number): void {
  progress.daily = { day, score: points, best: Math.max(progress.daily.best, points) };
}
