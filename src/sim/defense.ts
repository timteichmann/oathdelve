// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The camp's defence: a ballista at the shaft that shoots the nearest enemy
// in range. Killed enemies drop trophies, banked at the camp straight away.
// Recent shots are kept in a small ring for drawing.

import { ENEMY_KINDS } from "./enemies.ts";
import { Resource } from "./resources.ts";
import type { World } from "./world.ts";

/** Range in tiles, steps between shots, damage per hit. */
export const BALLISTA_RANGE = 6;
export const BALLISTA_RELOAD = 40;
export const BALLISTA_DAMAGE = 6;

const SHOT_RING = 16;
const CANDIDATES = 256;

export class Defense {
  cooldown = 0;
  range = BALLISTA_RANGE;
  reload = BALLISTA_RELOAD;
  damage = BALLISTA_DAMAGE;
  /** Recent shots: target position and step, newest at `shotNext - 1`. */
  readonly shotX = new Float64Array(SHOT_RING);
  readonly shotY = new Float64Array(SHOT_RING);
  readonly shotStep = new Int32Array(SHOT_RING).fill(-1);
  shotNext = 0;
  /** Scratch buffer for grid queries. */
  readonly candidates = new Int32Array(CANDIDATES);
}

/** Fires when reloaded and an enemy is in range. Call after enemies moved. */
export function updateDefense(world: World): void {
  const { defense, enemies } = world;
  if (defense.cooldown > 0) {
    defense.cooldown--;
    return;
  }
  const x = world.campX + 0.5;
  const y = world.campY + 0.5;
  // The grid holds this step's positions from before moving; check the
  // exact range again with the current ones.
  const found = world.grid.query(x, y, defense.range + 1, enemies.x, enemies.y, defense.candidates);
  let best = -1;
  let bestDistance = defense.range * defense.range;
  for (let k = 0; k < found; k++) {
    const i = defense.candidates[k] ?? 0;
    const dx = (enemies.x[i] ?? 0) - x;
    const dy = (enemies.y[i] ?? 0) - y;
    const d = dx * dx + dy * dy;
    if (d < bestDistance || (d === bestDistance && i < best)) {
      bestDistance = d;
      best = i;
    }
  }
  if (best < 0) return;
  defense.cooldown = defense.reload;
  const s = defense.shotNext;
  defense.shotNext = (s + 1) % SHOT_RING;
  defense.shotX[s] = enemies.x[best] ?? 0;
  defense.shotY[s] = enemies.y[best] ?? 0;
  defense.shotStep[s] = world.step;
  const hp = (enemies.hp[best] ?? 0) - defense.damage;
  enemies.hp[best] = hp;
  enemies.hitStep[best] = world.step;
  if (hp <= 0) {
    world.stock[Resource.Trophy] = (world.stock[Resource.Trophy] ?? 0) + (ENEMY_KINDS[enemies.kind[best] ?? 0]?.trophies ?? 0);
    world.kills++;
    enemies.remove(best);
  }
}
