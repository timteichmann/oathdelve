// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Dwarves going about the town: each walks the roads from point to point,
// stops a while, and walks on. Visual only, so Math.random is fine; each
// villager's look is fixed by its number.

import { dwarfSheet, randomLook } from "../../art/dwarves.ts";
import { PATH_LINKS, PATH_POINTS } from "../../art/town.ts";
import { Rng } from "../../engine/rng.ts";
import { FLIP, SpriteSheet } from "../../engine/sprites.ts";

/** Pixels per step (60 per second). */
const SPEED = 0.35;

interface Villager {
  readonly sheet: SpriteSheet;
  x: number;
  y: number;
  /** The point walked to, and the one before. */
  to: number;
  from: number;
  /** Steps left to stand still. */
  rest: number;
  facing: number;
  walked: number;
}

export class Villagers {
  private readonly list: Villager[] = [];
  private readonly anim: { idle: number; walk: number };

  constructor(count: number) {
    for (let k = 0; k < count; k++) {
      const sheet = new SpriteSheet(dwarfSheet(randomLook(new Rng(9000 + k * 7919))));
      const at = Math.floor(Math.random() * PATH_POINTS.length);
      const [x, y] = PATH_POINTS[at] ?? [0, 0];
      this.list.push({ sheet, x, y, to: at, from: at, rest: Math.floor(Math.random() * 120), facing: 0, walked: 0 });
    }
    const first = this.list[0]?.sheet;
    this.anim = { idle: first?.id("idle") ?? 0, walk: first?.id("walk") ?? 0 };
  }

  update(): void {
    for (const v of this.list) {
      if (v.rest > 0) {
        v.rest--;
        if (v.rest === 0) v.to = this.next(v.to, v.from);
        continue;
      }
      const [tx, ty] = PATH_POINTS[v.to] ?? [v.x, v.y];
      const dx = tx - v.x;
      const dy = ty - v.y;
      const d = Math.hypot(dx, dy);
      if (d <= SPEED) {
        v.x = tx;
        v.y = ty;
        v.from = v.to;
        // Stop at the ends of roads (doors, the shaft) a good while, elsewhere briefly.
        const ends = PATH_LINKS.filter(([a, b]) => a === v.to || b === v.to).length;
        v.rest = ends === 1 ? 120 + Math.floor(Math.random() * 300) : Math.random() < 0.3 ? 30 + Math.floor(Math.random() * 90) : 1;
        continue;
      }
      v.x += (dx / d) * SPEED;
      v.y += (dy / d) * SPEED;
      v.walked += SPEED;
      if (Math.abs(dx) > 0.2) v.facing = dx < 0 ? FLIP : 0;
    }
  }

  /** A neighbour of `at`, rather not the one just come from. */
  private next(at: number, from: number): number {
    const options = PATH_LINKS.filter(([a, b]) => a === at || b === at).map(([a, b]) => (a === at ? b : a));
    const onward = options.filter((o) => o !== from);
    const pool = onward.length > 0 && Math.random() < 0.85 ? onward : options;
    return pool[Math.floor(Math.random() * pool.length)] ?? at;
  }

  get count(): number {
    return this.list.length;
  }

  /** Where villager k stands (town pixels). */
  x(k: number): number {
    return this.list[k]?.x ?? 0;
  }
  foot(k: number): number {
    return Math.round(this.list[k]?.y ?? 0);
  }

  /** Draws villager k at screen position (sx, sy) of its feet. */
  draw(ctx: CanvasRenderingContext2D, k: number, sx: number, sy: number, zoom: number): void {
    const v = this.list[k];
    if (!v) return;
    if (v.rest > 0) v.sheet.draw(ctx, this.anim.idle, Math.random() < 0.004 ? 1 : 0, v.facing, sx, sy, zoom);
    else v.sheet.draw(ctx, this.anim.walk, Math.floor(v.walked / 3) & 3, v.facing, sx, sy, zoom);
  }
}
