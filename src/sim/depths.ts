// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The depth ladder: every dive goes to a depth, and winning at the deepest
// one reached opens the next. Deeper mines hide the Heartstone further
// out, send tougher and bigger waves sooner (and a bigger wake when the
// Heartstone is taken), and pay better: richer ore
// and more scrolls for the Heartstone. Depth 1 is the plain game.

export const MAX_DEPTH = 10;
/** Gold of the Heartstone's hoard at the first depth, and how much more per depth. */
export const HOARD_BASE = 10;
export const HOARD_PER_DEPTH = 8;
/** The deep's wake (in normal waves) at the first depth, and how much bigger it gets per depth. */
export const WAKE_BASE = 0.2;
export const WAKE_PER_DEPTH = 0.01;

export interface DepthRules {
  /** Tiles from the camp to the Heartstone. */
  readonly heartDistance: number;
  /** Multipliers on enemy hit points, wave sizes and the deep's stirring. */
  readonly enemyHp: number;
  readonly waveScale: number;
  readonly stirs: number;
  /** Multiplier on the units mined, and ore veins in the mine. */
  readonly yield: number;
  readonly veins: number;
  /** Oath scrolls the Heartstone is worth, and the gold of the hoard that comes up with it. */
  readonly heartScrolls: number;
  readonly heartGold: number;
  /** The deep's wake when the Heartstone is taken, as a multiple of a normal wave: the run home gets harder deeper down. */
  readonly wake: number;
}

export function depthRules(depth: number): DepthRules {
  const d = Math.max(1, Math.min(MAX_DEPTH, Math.floor(depth))) - 1;
  return {
    heartDistance: 30 + 0.8 * d,
    enemyHp: 1 + 0.17 * d,
    waveScale: 1 + 0.1 * d,
    stirs: 1 + 0.15 * d,
    yield: 1 + 0.15 * d,
    veins: 80 + 8 * d,
    heartScrolls: 1 + Math.floor(d / 3),
    heartGold: Math.round(HOARD_BASE + HOARD_PER_DEPTH * d),
    wake: WAKE_BASE + WAKE_PER_DEPTH * d,
  };
}
