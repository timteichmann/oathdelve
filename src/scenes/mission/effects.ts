// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Turns what happens in the mine into particles: chips flying from the
// rock at every pick strike and a dusty burst when it breaks, sparks where
// bolts hit, goo and smoke when enemies die, golden glints when a bag is
// banked, splinters when the camp is struck, rubble where enemies burrow
// out, rubble and dust where a charge goes off, glints when the camp buys
// something, and embers rising from the campfire.

import { FIRE_AT } from "../../art/camp.ts";
import { TILE_PX } from "../../art/terrain.ts";
import { Mode, type Particles } from "../../fx/particles.ts";
import { DwarfState } from "../../sim/dwarves.ts";
import { SimEvent } from "../../sim/events.ts";
import { Tile } from "../../sim/tilemap.ts";
import type { World } from "../../sim/world.ts";
import { STRIKE, SWING } from "./sounds.ts";

const ROCK_CHIPS = ["#8a7f94", "#6e6478", "#4e4658"];
/** Extra chips by tile kind (Coal..Gem), so ore shows in the spray. */
const ORE_CHIPS: Partial<Record<number, readonly string[]>> = {
  [Tile.Coal]: ["#1a1418", "#3a343e"],
  [Tile.Iron]: ["#c0703e", "#8a4a2a"],
  [Tile.Gold]: ["#ffd860", "#e8b030"],
  [Tile.Gem]: ["#7ff0e8", "#c8fff8"],
  [Tile.Vault]: ["#7ff0e8", "#8a84a0"],
  [Tile.Heartstone]: ["#ff6a4a", "#fff0c8"],
  [Tile.Spore]: ["#7a5a8a", "#8af0b8"],
  [Tile.Spring]: ["#3a6a9a", "#a8e0ff"],
  [Tile.Ember]: ["#1c1214", "#ff8a30"],
};
/** What flies when an enemy is hit or killed, by kind (sim/enemies.ts order). */
const GOO: readonly (readonly string[])[] = [
  ["#6aa83a", "#4a7a2a", "#a33a2e"],
  ["#6b4a8f", "#2a2030", "#9ae8c8"],
  ["#3a3040", "#8a2a2a", "#ff5a4a"],
  ["#5a6a7a", "#c9ccd4", "#2a2030"],
  ["#6aa83a", "#7a5232", "#ffb040"],
  ["#6aa83a", "#3a3448", "#ffd860"],
];
const DUST = "#7a6e80";

export class MissionEffects {
  private readonly world: World;
  private readonly particles: Particles;

  constructor(world: World, particles: Particles) {
    this.world = world;
    this.particles = particles;
  }

  /** A puff of dust at feet standing at (x, y) tiles, or a splash on flooded ground. */
  private footstep(x: number, y: number): void {
    const { world, particles } = this;
    const wet = world.wet[world.map.index(Math.floor(x), Math.floor(y))] === 1;
    const px = x * TILE_PX + (Math.random() - 0.5) * 4;
    const py = y * TILE_PX + 1;
    if (wet) particles.burst(3, Mode.Chip, ["#6aa0d0", "#a8e0ff"], px, py, 0, 0.5, 0.9, 25, 1);
    else particles.add(Mode.Puff, Math.random() < 0.5 ? "#5a5060" : DUST, px, py, 0, (Math.random() - 0.5) * 0.2, 0, 0.03, 28, 2);
  }

  /** Call after every simulation step. */
  afterStep(): void {
    const { world, particles: p } = this;
    const { events } = world;
    for (let k = 0; k < events.count; k++) {
      const x = (events.x[k] ?? 0) * TILE_PX;
      const y = (events.y[k] ?? 0) * TILE_PX;
      const arg = events.arg[k] ?? 0;
      switch (events.kind[k]) {
        case SimEvent.Break: {
          // The tile's centre; spray from its lower half, where the face was.
          p.burst(10, Mode.Chip, [...ROCK_CHIPS, ...(ORE_CHIPS[arg] ?? [])], x, y + 3, 4, 1.1, 1.6, 90, 1);
          p.burst(5, Mode.Puff, [DUST], x, y + 2, 2, 0.4, 0.15, 40, 3);
          if (arg === Tile.Gold || arg === Tile.Gem || arg === Tile.Vault || arg === Tile.Heartstone) p.burst(4, Mode.Glow, ORE_CHIPS[arg] ?? ["#ffffff"], x, y, 6, 0.6, 0.4, 30, 1);
          break;
        }
        case SimEvent.Hit:
          p.burst(5, Mode.Glow, ["#fff1a8", "#ffffff", "#ffb040"], x, y, 6, 1.2, 0.8, 12, 1);
          p.burst(2, Mode.Chip, GOO[arg] ?? GOO[0] ?? [], x, y, 6, 0.7, 1.2, 60, 1);
          break;
        case SimEvent.Kill:
          p.burst(9, Mode.Chip, GOO[arg] ?? GOO[0] ?? [], x, y, 6, 1, 1.5, 80, 1);
          p.burst(6, Mode.Puff, ["#4a4250", "#5a5060"], x, y, 4, 0.4, 0.25, 45, 3);
          p.burst(4, Mode.Glow, ["#fff1a8", "#ffd860"], x, y, 8, 0.5, 0.6, 30, 1);
          break;
        case SimEvent.Deposit:
          for (let n = 0; n < Math.min(6, 2 + arg); n++) {
            p.add(Mode.Glow, n % 2 ? "#ffd860" : "#fff1a8", x + (Math.random() - 0.5) * 8, y, 8 + Math.random() * 4, 0, 0, 0.35 + Math.random() * 0.2, 35);
          }
          break;
        case SimEvent.CampHit:
          p.burst(3, Mode.Chip, ["#8a6238", "#c09060"], x, y, 6, 0.9, 1.2, 60, 1);
          break;
        case SimEvent.Emerge:
          p.burst(12, Mode.Chip, ROCK_CHIPS, x, y, 3, 1.2, 1.8, 90, 1);
          p.burst(6, Mode.Puff, [DUST], x, y, 2, 0.5, 0.2, 50, 4);
          break;
        case SimEvent.Blast:
          // Rubble over the whole patch and a slow cloud of dust (no flash).
          p.burst(48, Mode.Chip, ROCK_CHIPS, x, y, 20, 2.2, 2, 110, 1);
          p.burst(24, Mode.Puff, [DUST, "#5a5060"], x, y, 18, 0.6, 0.1, 110, 5);
          break;
        case SimEvent.Bought:
          p.burst(8, Mode.Glow, ["#ffd860", "#fff1a8"], x, y, 10, 0.5, 0.5, 35, 1);
          break;
        case SimEvent.DwarfHurt:
          p.burst(4, Mode.Chip, ["#c0402e", "#8a2a1e"], x, y - 8, 4, 0.8, 1.2, 40, 1);
          break;
        case SimEvent.DwarfFell:
          p.burst(14, Mode.Puff, [DUST, "#5a5060"], x, y - 4, 6, 0.4, 0.08, 90, 3);
          p.burst(6, Mode.Glow, ["#fff1a8", "#c8d8ff"], x, y - 6, 4, 0.2, -0.05, 90, 1);
          break;
        case SimEvent.SporeBurst:
          p.burst(30, Mode.Glow, ["#8af0b8", "#5ad09a", "#c8ffe0"], x, y, 18, 0.5, -0.02, 120, 1);
          p.burst(20, Mode.Puff, ["#4a6a5a", "#6a8a7a"], x, y, 16, 0.4, 0.02, 120, 4);
          p.burst(24, Mode.Chip, ROCK_CHIPS, x, y, 14, 1.6, 1.6, 90, 1);
          break;
        case SimEvent.Flood:
          p.burst(24, Mode.Chip, ["#6aa0d0", "#a8e0ff", "#3a6a9a"], x, y, 8, 1.6, 1.4, 70, 1);
          break;
        case SimEvent.CaveIn:
          p.burst(40, Mode.Chip, ROCK_CHIPS, x, y, 22, 1.2, 2, 100, 1);
          p.burst(26, Mode.Puff, [DUST, "#5a5060"], x, y, 22, 0.5, 0.08, 140, 5);
          break;
        case SimEvent.Stolen:
          p.burst(8, Mode.Glow, ["#ffd860", "#fff1a8"], x, y - 6, 8, 0.9, 1, 40, 1);
          break;
        case SimEvent.Escaped:
          p.burst(10, Mode.Chip, ROCK_CHIPS, x, y, 4, 1, 1.4, 70, 1);
          break;
        case SimEvent.SapperBurst:
          p.burst(30, Mode.Glow, ["#ffb040", "#ff7a30", "#fff1a8"], x, y, 10, 1.6, 0.6, 40, 1);
          p.burst(20, Mode.Puff, ["#4a4250", "#5a5060"], x, y, 10, 0.6, 0.1, 90, 4);
          p.burst(14, Mode.Chip, ["#8a6238", "#c09060"], x, y, 8, 1.6, 1.6, 70, 1);
          break;
      }
    }

    // Chips fly where a pick strikes the rock.
    const { dwarves, step, map } = world;
    for (let i = 0; i < dwarves.count; i++) {
      const target = dwarves.target[i] ?? -1;
      if (dwarves.state[i] !== DwarfState.Mine || target < 0 || (step + i * 5) % SWING !== STRIKE) continue;
      const tx = (target % map.width) + 0.5;
      const ty = Math.floor(target / map.width) + 0.5;
      const dx = (dwarves.x[i] ?? 0) - tx;
      const dy = (dwarves.y[i] ?? 0) - ty;
      // On the rock's side facing the dwarf.
      const hx = (tx + Math.sign(dx) * 0.45 * (Math.abs(dx) > Math.abs(dy) ? 1 : 0)) * TILE_PX;
      const hy = (ty + Math.sign(dy) * 0.45 * (Math.abs(dy) >= Math.abs(dx) ? 1 : 0)) * TILE_PX;
      const kind = map.kind[target] ?? Tile.Rock;
      p.burst(3, Mode.Chip, [...ROCK_CHIPS, ...(ORE_CHIPS[kind] ?? [])], hx, hy + 2, 5, 0.8, 1.2, 50, 1);
      p.add(Mode.Glow, "#fff1a8", hx, hy + 2, 6, 0, 0, 0, 4, 1);
    }

    // Dust kicked up underfoot (splashes on flooded ground), now and then.
    for (let i = 0; i < dwarves.count; i++) {
      if ((step + i * 5) % 16 !== 0) continue;
      const x = dwarves.x[i] ?? 0;
      const y = dwarves.y[i] ?? 0;
      if (x === dwarves.prevX[i] && y === dwarves.prevY[i]) continue;
      this.footstep(x, y);
    }
    const { enemies } = world;
    if (enemies.count < 120) {
      for (let i = 0; i < enemies.count; i++) {
        if ((step + (enemies.serial[i] ?? 0) * 7) % 20 !== 0) continue;
        const x = enemies.x[i] ?? 0;
        const y = enemies.y[i] ?? 0;
        if (x === enemies.prevX[i] && y === enemies.prevY[i]) continue;
        this.footstep(x, y);
      }
    }

    // Embers drift up from the campfire.
    if (Math.random() < 0.08) {
      const fx = (world.campX + 0.5) * TILE_PX + FIRE_AT[0];
      const fy = (world.campY + 0.5) * TILE_PX + FIRE_AT[1];
      p.add(Mode.Glow, Math.random() < 0.5 ? "#ffb040" : "#ff7a30", fx + (Math.random() - 0.5) * 4, fy, 6, (Math.random() - 0.5) * 0.15, 0, 0.25 + Math.random() * 0.2, 50 + Math.random() * 40);
    }
    p.update();
  }
}
