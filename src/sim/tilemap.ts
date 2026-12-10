// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The mine as a grid of tiles: open ground or rock with hit points. Every
// change is appended to a change log, so the flow field, the lighting and
// the renderer can each catch up on what changed since they last looked.

/** Tile kinds. */
export const Tile = {
  Floor: 0,
  Rock: 1,
  /** Cannot be mined: the edge of the world. */
  Bedrock: 2,
  Coal: 3,
  Iron: 4,
  Gold: 5,
  Gem: 6,
  /** A sealed vault holding an Oath scroll. */
  Vault: 7,
  /** The Heartstone: the goal of a dive. Carried to the camp, it wins it. */
  Heartstone: 8,
  /** Hazards of the deeper biomes (see hazards.ts): a spore pocket bursts when broken, */
  Spore: 9,
  /** a spring floods the tunnels round it, */
  Spring: 10,
  /** an ember vein is rich coal that scorches whoever mines it, */
  Ember: 11,
  /** and rubble is what a cave-in leaves: loose, quick to clear. */
  Rubble: 12,
  /** A lair's nest: while it stands, an open lair breeds; broken, it yields trophies. */
  Nest: 13,
  /** A stone wall the dwarves built to seal a tunnel. */
  Wall: 14,
} as const;
export type TileKind = (typeof Tile)[keyof typeof Tile];

/** Hit points of a fresh tile of each kind (0 = not mineable). */
const HIT_POINTS: Record<TileKind, number> = {
  [Tile.Floor]: 0,
  [Tile.Rock]: 100,
  [Tile.Bedrock]: 0,
  [Tile.Coal]: 120,
  [Tile.Iron]: 180,
  [Tile.Gold]: 240,
  [Tile.Gem]: 320,
  [Tile.Vault]: 400,
  [Tile.Heartstone]: 1500,
  [Tile.Spore]: 80,
  [Tile.Spring]: 120,
  [Tile.Ember]: 200,
  [Tile.Rubble]: 40,
  [Tile.Nest]: 500,
  [Tile.Wall]: 150,
};

/** Hit points of a fresh tile of this kind (0 = not mineable). */
export function hitPoints(kind: number): number {
  return HIT_POINTS[kind as TileKind] ?? 0;
}

export class TileMap {
  readonly width: number;
  readonly height: number;
  readonly kind: Uint8Array;
  /** Hit points left; fractional, since pick power is scaled by upgrades. */
  readonly hp: Float64Array;
  private log: Int32Array;
  /** Number of entries in the change log; a consumer's cursor counts up to it. */
  changeCount = 0;

  constructor(width: number, height: number, fill: TileKind = Tile.Rock) {
    this.width = width;
    this.height = height;
    this.kind = new Uint8Array(width * height).fill(fill);
    this.hp = new Float64Array(width * height).fill(HIT_POINTS[fill]);
    this.log = new Int32Array(64);
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Whether units can walk on tile (x, y). Outside the map is solid. */
  isOpen(x: number, y: number): boolean {
    return this.inside(x, y) && this.kind[y * this.width + x] === Tile.Floor;
  }

  /** Whether tile index i can be mined (rock or ore, not bedrock). */
  isMineable(i: number): boolean {
    return (this.hp[i] ?? 0) > 0;
  }

  /** Sets a tile (for map generation and tests) and logs the change. */
  set(x: number, y: number, kind: TileKind): void {
    const i = this.index(x, y);
    if (this.kind[i] === kind) return;
    this.kind[i] = kind;
    this.hp[i] = HIT_POINTS[kind];
    this.record(i);
  }

  /**
   * Deals `damage` to a mineable tile. Returns true if this broke it open.
   */
  mine(x: number, y: number, damage: number): boolean {
    if (!this.inside(x, y)) return false;
    const i = this.index(x, y);
    const hp = this.hp[i] ?? 0;
    if (hp === 0) return false;
    if (damage < hp) {
      this.hp[i] = hp - damage;
      return false;
    }
    this.hp[i] = 0;
    this.kind[i] = Tile.Floor;
    this.record(i);
    return true;
  }

  /** Calls fn for each tile changed since `cursor` and returns the new cursor. */
  changesSince(cursor: number, fn: (index: number) => void): number {
    for (let c = cursor; c < this.changeCount; c++) fn(this.log[c] ?? 0);
    return this.changeCount;
  }

  private record(i: number): void {
    if (this.changeCount === this.log.length) {
      const bigger = new Int32Array(this.log.length * 2);
      bigger.set(this.log);
      this.log = bigger;
    }
    this.log[this.changeCount++] = i;
  }
}
