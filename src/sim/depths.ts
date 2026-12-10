// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The depth ladder: every dive goes to a depth, and winning at the deepest
// one reached opens the next. Deeper mines hide the Heartstone further
// out, send tougher creatures and more of them (and a bigger wake when the
// Heartstone is taken), and pay better: richer ore and more scrolls for
// the Heartstone. Depth 1 is the plain game.

export const MAX_DEPTH = 10;
/** Gold of the Heartstone's hoard at the first depth, and how much more per depth. */
export const HOARD_BASE = 10;
export const HOARD_PER_DEPTH = 8;
/** Creatures hatching when the Heartstone is taken at the first depth, and how many more per depth. */
export const WAKE_BASE = 20;
export const WAKE_PER_DEPTH = 3;

export interface DepthRules {
  /** Tiles from the shaft to the Heartstone. */
  readonly heartDistance: number;
  /** Multipliers on enemy hit points, on how many come (burrowers, sleepers, broods) and on the deep's stirring. */
  readonly enemyHp: number;
  readonly spawnScale: number;
  readonly stirs: number;
  /** Multiplier on the units mined, and ore veins in the mine. */
  readonly yield: number;
  readonly veins: number;
  /** Oath scrolls the Heartstone is worth, and the gold of the hoard that comes up with it. */
  readonly heartScrolls: number;
  readonly heartGold: number;
  /** Creatures hatching in the lairs when the Heartstone is taken: the run home gets harder deeper down. */
  readonly wake: number;
}

export function depthRules(depth: number): DepthRules {
  const d = Math.max(1, Math.min(MAX_DEPTH, Math.floor(depth))) - 1;
  return {
    heartDistance: 36 + 0.8 * d,
    enemyHp: 1 + 0.17 * d,
    spawnScale: 1 + 0.1 * d,
    stirs: 1 + 0.15 * d,
    yield: 1 + 0.15 * d,
    veins: 80 + 8 * d,
    heartScrolls: 1 + Math.floor(d / 3),
    heartGold: Math.round(HOARD_BASE + HOARD_PER_DEPTH * d),
    wake: WAKE_BASE + WAKE_PER_DEPTH * d,
  };
}
