// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// How units step between tiles: eight directions, straight ones first (a
// fixed order keeps ties deterministic), whole-number costs, and no
// cutting corners past rock.

import type { TileMap } from "./tilemap.ts";

export const DX = [1, -1, 0, 0, 1, -1, 1, -1] as const;
export const DY = [0, 0, 1, -1, 1, 1, -1, -1] as const;
export const STRAIGHT = 10;
export const DIAGONAL = 14;

export function stepCost(d: number): number {
  return d < 4 ? STRAIGHT : DIAGONAL;
}

/** Whether one step from (x, y) in direction d stays on open ground. */
export function canStep(map: TileMap, x: number, y: number, d: number): boolean {
  const dx = DX[d] ?? 0;
  const dy = DY[d] ?? 0;
  if (!map.isOpen(x + dx, y + dy)) return false;
  return d < 4 || (map.isOpen(x + dx, y) && map.isOpen(x, y + dy));
}
