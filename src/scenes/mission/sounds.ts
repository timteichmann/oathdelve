// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What the mission sounds like: after every simulation step, the step's
// events (shots, kills, breaks, ...), the pickaxe strikes on screen and the
// mission's big changes (waves, tiers, level-ups, the end) become sounds.
// Sounds in the world are panned by where they happen on screen and fade
// with distance from it.

import type { SoundId } from "../../art/sounds.ts";
import { TILE_PX } from "../../art/terrain.ts";
import type { PlayOptions } from "../../engine/audio.ts";
import type { Camera } from "../../engine/camera.ts";
import { DwarfState } from "../../sim/dwarves.ts";
import { Enemy } from "../../sim/enemies.ts";
import { SimEvent } from "../../sim/events.ts";
import { oathKept } from "../../sim/oaths.ts";
import { Tile } from "../../sim/tilemap.ts";
import type { World } from "../../sim/world.ts";

/** Steps of a dwarf's pickaxe swing, and the step in it at which the pick strikes. */
export const SWING = 16;
export const STRIKE = 8;
/** How far a sound carries beyond the screen's edge, in screens. */
const REACH = 0.6;
/** Pitch of a breaking tile by kind: heavier ores sound deeper. */
const BREAK_RATE: Partial<Record<number, number>> = { [Tile.Coal]: 0.9, [Tile.Iron]: 1.08, [Tile.Gold]: 1.12, [Tile.Gem]: 1.2 };

export interface Player {
  play(id: SoundId, options?: PlayOptions): void;
}

/** Pan and volume for a sound at screen position (sx, sy) on a view of the given size. */
export function placement(sx: number, sy: number, width: number, height: number): { pan: number; volume: number } {
  const outX = sx < 0 ? -sx : sx > width ? sx - width : 0;
  const outY = sy < 0 ? -sy : sy > height ? sy - height : 0;
  const out = Math.max(outX / width, outY / height);
  const pan = Math.max(-1, Math.min(1, (sx / width) * 2 - 1)) * 0.6;
  return { pan, volume: Math.max(0, 1 - out / REACH) };
}

export class MissionSounds {
  private readonly world: World;
  private readonly camera: Camera;
  private readonly audio: Player;
  private lastStep: number;
  private wave: number;
  private tier: number;
  private level: number;
  private status: World["status"];
  private kept: boolean;
  private oathsShown = false;
  private incident = -1;

  constructor(world: World, camera: Camera, audio: Player) {
    this.world = world;
    this.camera = camera;
    this.audio = audio;
    this.lastStep = world.step;
    this.wave = world.wave;
    this.tier = world.tier;
    this.level = world.level;
    this.status = world.status;
    this.kept = oathKept(world);
  }

  /** Plays a sound at a position in the mine (tile units). */
  at(id: SoundId, x: number, y: number, volume = 1, rate = 1): void {
    const { camera } = this;
    const { pan, volume: near } = placement(camera.screenX(x * TILE_PX), camera.screenY(y * TILE_PX), camera.viewWidth, camera.viewHeight);
    // Zoomed out, the mine sounds a little further away.
    const v = volume * near * (0.7 + 0.1 * Math.min(3, camera.zoom));
    if (v > 0.01) this.audio.play(id, { pan, volume: v, rate });
  }

  /** Call after every simulation step. */
  afterStep(): void {
    const { world, audio } = this;
    if (world.incident >= 0 && world.incident !== this.incident) audio.play("mission.incident");
    this.incident = world.incident;
    if (world.oathOffer.length > 0 && !this.oathsShown) {
      this.oathsShown = true;
      audio.play("mission.oaths");
    }
    if (world.step === this.lastStep) return;
    this.lastStep = world.step;
    this.events();
    this.picks();

    if (world.wave > this.wave) audio.play("mission.wave");
    else if (world.tier > this.tier) audio.play("mission.tier");
    if (world.level > this.level) audio.play("mission.levelUp");
    const kept = oathKept(world);
    if (kept && !this.kept) audio.play("mission.oathKept");
    if (world.status !== this.status) {
      if (world.status === "recalling") audio.play("mission.recall");
      if (world.status === "won" || world.status === "retreated") audio.play("mission.won");
      if (world.status === "failed") audio.play("mission.lost");
    }
    this.wave = world.wave;
    this.tier = world.tier;
    this.level = world.level;
    this.kept = kept;
    this.status = world.status;
  }

  private events(): void {
    const { events } = this.world;
    for (let k = 0; k < events.count; k++) {
      const x = events.x[k] ?? 0;
      const y = events.y[k] ?? 0;
      const arg = events.arg[k] ?? 0;
      switch (events.kind[k]) {
        case SimEvent.Shot:
          this.at("def.shot", x, y);
          break;
        case SimEvent.Hit:
          this.at("def.hit", x, y, 1, arg === Enemy.Beetle ? 0.8 : arg === Enemy.Shellback ? 0.65 : 1);
          break;
        case SimEvent.Kill:
          if (arg === Enemy.Beetle || arg === Enemy.Shellback) this.at("enemy.beetle", x, y, 1, arg === Enemy.Shellback ? 0.75 : 1);
          else if (arg === Enemy.Lurker) this.at("enemy.lurker", x, y);
          else this.at("enemy.goblin", x, y, 1, arg === Enemy.Sapper ? 1.15 : arg === Enemy.Cutpurse ? 1.08 : 1);
          break;
        case SimEvent.Break:
          if (arg === Tile.Vault || arg === Tile.Heartstone) {
            this.at("mine.vault", x, y, 1.5);
            break;
          }
          this.at("mine.break", x, y, 1, BREAK_RATE[arg] ?? 1);
          if (arg === Tile.Gold || arg === Tile.Gem) this.at("mine.glint", x, y, 1, arg === Tile.Gem ? 1.25 : 1);
          break;
        case SimEvent.Deposit:
          this.at("camp.deposit", x, y);
          break;
        case SimEvent.CampHit:
          this.at("camp.hit", x, y, 1.5);
          break;
        case SimEvent.Emerge:
          this.at("enemy.emerge", x, y, 1.5, arg === Enemy.Beetle || arg === Enemy.Shellback ? 0.75 : arg === Enemy.Lurker ? 1.3 : 1);
          break;
        case SimEvent.DwarfHurt:
          this.at("dwarf.hurt", x, y, 1.2);
          break;
        case SimEvent.DwarfFell:
          this.audio.play("dwarf.fell");
          break;
        case SimEvent.SporeBurst:
          this.at("hazard.spore", x, y, 1.6);
          break;
        case SimEvent.Flood:
          this.at("hazard.flood", x, y, 1.6);
          break;
        case SimEvent.CaveIn:
          this.audio.play("hazard.caveIn", { volume: 0.8 });
          break;
        case SimEvent.Stolen:
          this.at("enemy.stolen", x, y, 1.6);
          break;
        case SimEvent.SapperBurst:
          this.at("enemy.sapper", x, y, 2);
          break;
        case SimEvent.SecondWind:
          this.audio.play("camp.secondWind");
          break;
        case SimEvent.Blast:
          this.at("act.blast", x, y, 2);
          break;
        case SimEvent.Rally:
          this.audio.play("act.rally");
          break;
        case SimEvent.Bought:
          this.audio.play("act.buy");
          break;
      }
    }
  }

  /** The pick strikes when a mining dwarf's swing comes down. */
  private picks(): void {
    const { dwarves, step } = this.world;
    for (let i = 0; i < dwarves.count; i++) {
      if (dwarves.state[i] !== DwarfState.Mine || (step + i * 5) % SWING !== STRIKE) continue;
      this.at("mine.pick", dwarves.x[i] ?? 0, dwarves.y[i] ?? 0);
    }
  }
}
