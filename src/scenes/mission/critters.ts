// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Life in the mine besides dwarves and the horde: rats scurrying along
// the walls (and bolting from anyone who comes near), bats fluttering
// through the tunnels, spiders letting themselves down on threads from
// the rock faces (and pulling up when a dwarf passes), moths round the
// camp fire, water dripping from the rock, and dust drifting in the
// fire's light. Visual only, so Math.random is fine.

import { FLYING_CRITTERS, GROUND_CRITTERS, CritterFrame } from "../../art/critters.ts";
import { hash01 } from "../../art/paint.ts";
import { TILE_PX } from "../../art/terrain.ts";
import type { Camera } from "../../engine/camera.ts";
import { FLIP, SpriteSheet } from "../../engine/sprites.ts";
import { Mode, type Particles } from "../../fx/particles.ts";
import { DwarfState } from "../../sim/dwarves.ts";
import type { World } from "../../sim/world.ts";
import type { Lighting } from "./lighting.ts";

const MAX_RATS = 3;
const MAX_BATS = 3;
/** Pixels per step. */
const RAT_SPEED = 0.5;
const RAT_DASH = 1.6;
const BAT_SPEED = 0.9;
/** The drowned biome drips far more. */
const DROWNED = 2;

interface Rat {
  alive: boolean;
  x: number;
  y: number;
  tx: number;
  ty: number;
  speed: number;
  facing: number;
  rest: number;
  walked: number;
  /** Steps left before it heads back into the dark. */
  life: number;
}

interface Bat {
  alive: boolean;
  x: number;
  y: number;
  heading: number;
  flap: number;
  life: number;
}

const random = (a: number, b: number): number => a + Math.random() * (b - a);

export class MineCritters {
  private readonly ground = new SpriteSheet(GROUND_CRITTERS);
  private readonly air = new SpriteSheet(FLYING_CRITTERS);
  private readonly ratId: number;
  private readonly batId: number;
  private readonly mothId: number;
  private readonly spiderId: number;
  private readonly rats: Rat[] = [];
  private readonly bats: Bat[] = [];
  private readonly world: World;
  /** Share of rock faces that drip. */
  private readonly drips: number;

  constructor(world: World) {
    this.world = world;
    this.ratId = this.ground.id("rat");
    this.batId = this.air.id("bat");
    this.mothId = this.air.id("moth");
    this.spiderId = this.air.id("spider");
    for (let k = 0; k < MAX_RATS; k++) this.rats.push({ alive: false, x: 0, y: 0, tx: 0, ty: 0, speed: RAT_SPEED, facing: 0, rest: 0, walked: 0, life: 0 });
    for (let k = 0; k < MAX_BATS; k++) this.bats.push({ alive: false, x: 0, y: 0, heading: 0, flap: 0, life: 0 });
    this.drips = world.biome === DROWNED ? 0.2 : 0.05;
  }

  private open(px: number, py: number): boolean {
    return this.world.map.isOpen(Math.floor(px / TILE_PX), Math.floor(py / TILE_PX));
  }

  /** Where the walker found by the last nearest() stands (pixels). */
  private nearX = 0;
  private nearY = 0;

  /** The squared distance (pixels) from (px, py) to the nearest dwarf or enemy, who is then at nearX, nearY. */
  private nearest(px: number, py: number): number {
    const { dwarves, enemies } = this.world;
    let best = 1e9;
    for (let i = 0; i < dwarves.count + enemies.count; i++) {
      const dwarf = i < dwarves.count;
      const j = dwarf ? i : i - dwarves.count;
      if (dwarf && (dwarves.state[j] === DwarfState.Dead || dwarves.state[j] === DwarfState.Home)) continue;
      const x = ((dwarf ? dwarves.x[j] : enemies.x[j]) ?? 0) * TILE_PX;
      const y = ((dwarf ? dwarves.y[j] : enemies.y[j]) ?? 0) * TILE_PX;
      const d = (x - px) * (x - px) + (y - py) * (y - py);
      if (d < best) {
        best = d;
        this.nearX = x;
        this.nearY = y;
      }
    }
    return best;
  }

  /** A random open tile in view (pixel centre) at least `clear` pixels from anyone, if one turns up. */
  private spotInView(camera: Camera, clear: number, nextToRock: boolean): [number, number] | undefined {
    const { map } = this.world;
    const x0 = Math.floor(camera.worldX(0) / TILE_PX);
    const y0 = Math.floor(camera.worldY(0) / TILE_PX);
    const x1 = Math.floor(camera.worldX(camera.viewWidth) / TILE_PX);
    const y1 = Math.floor(camera.worldY(camera.viewHeight) / TILE_PX);
    for (let tries = 0; tries < 12; tries++) {
      const tx = x0 + Math.floor(Math.random() * (x1 - x0 + 1));
      const ty = y0 + Math.floor(Math.random() * (y1 - y0 + 1));
      if (!map.isOpen(tx, ty)) continue;
      if (nextToRock && map.isOpen(tx - 1, ty) && map.isOpen(tx + 1, ty) && map.isOpen(tx, ty - 1)) continue;
      const px = (tx + 0.5) * TILE_PX;
      const py = (ty + 0.7) * TILE_PX;
      if (this.nearest(px, py) < clear * clear) continue;
      return [px, py];
    }
    return undefined;
  }

  /** Advances the critters by one step and adds drifting dust round the fire (while the dive runs and particles are given). */
  update(camera: Camera, particles: Particles | undefined): void {
    for (const rat of this.rats) {
      if (rat.alive) this.moveRat(rat);
      else if (Math.random() < 1 / 400) {
        const spot = this.spotInView(camera, 3 * TILE_PX, true);
        if (spot) Object.assign(rat, { alive: true, x: spot[0], y: spot[1], tx: spot[0], ty: spot[1], rest: 20, life: Math.floor(random(600, 1800)), walked: 0 });
      }
    }
    for (const bat of this.bats) {
      if (bat.alive) this.moveBat(bat);
      else if (Math.random() < 1 / 500) {
        const spot = this.spotInView(camera, 2 * TILE_PX, false);
        if (spot) Object.assign(bat, { alive: true, x: spot[0], y: spot[1], heading: Math.random() * Math.PI * 2, life: Math.floor(random(500, 1400)) });
      }
    }
    // Dust drifting up in the fire's light.
    if (particles && Math.random() < 0.1) {
      const world = this.world;
      const cx = (world.campX + 0.5) * TILE_PX;
      const cy = (world.campY + 0.5) * TILE_PX;
      particles.add(Mode.Glow, Math.random() < 0.5 ? "#4a3a2a" : "#3a3028", cx + random(-36, 36), cy + random(-28, 28), random(2, 18), random(-0.05, 0.05), random(-0.03, 0.03), random(0.01, 0.04), random(180, 320));
    }
  }

  private moveRat(rat: Rat): void {
    rat.life--;
    // Anyone near: bolt the other way.
    const near = this.nearest(rat.x, rat.y);
    if (near < 30 * 30) {
      const dx = rat.x - this.nearX;
      const dy = rat.y - this.nearY;
      const d = Math.sqrt(near) || 1;
      this.aimRat(rat, rat.x + (dx / d) * 40, rat.y + (dy / d) * 40);
      rat.speed = RAT_DASH;
      rat.rest = 0;
    }
    if (rat.rest > 0) {
      rat.rest--;
      if (rat.rest > 0) return;
      if (rat.life <= 0) {
        rat.alive = false;
        return;
      }
      // Off along the wall a little way, or across.
      this.aimRat(rat, rat.x + random(-48, 48), rat.y + random(-32, 32));
      rat.speed = Math.random() < 0.3 ? RAT_DASH : RAT_SPEED;
    }
    const dx = rat.tx - rat.x;
    const dy = rat.ty - rat.y;
    const d = Math.hypot(dx, dy);
    if (d <= rat.speed) {
      rat.x = rat.tx;
      rat.y = rat.ty;
      rat.rest = Math.floor(random(30, 160));
      return;
    }
    rat.x += (dx / d) * rat.speed;
    rat.y += (dy / d) * rat.speed;
    rat.walked += rat.speed;
    if (Math.abs(dx) > 0.2) rat.facing = dx < 0 ? FLIP : 0;
  }

  /** Sets a rat's goal: toward (x, y), only as far as open ground runs straight. */
  private aimRat(rat: Rat, x: number, y: number): void {
    const dx = x - rat.x;
    const dy = y - rat.y;
    const d = Math.hypot(dx, dy) || 1;
    let reach = 0;
    for (let s = 4; s <= d; s += 4) {
      if (!this.open(rat.x + (dx / d) * s, rat.y + (dy / d) * s)) break;
      reach = s;
    }
    rat.tx = rat.x + (dx / d) * reach;
    rat.ty = rat.y + (dy / d) * reach;
  }

  private moveBat(bat: Bat): void {
    bat.life--;
    bat.flap++;
    if (bat.life <= 0) {
      bat.alive = false;
      return;
    }
    bat.heading += random(-0.3, 0.3);
    for (let tries = 0; tries < 6; tries++) {
      const nx = bat.x + Math.cos(bat.heading) * BAT_SPEED;
      const ny = bat.y + Math.sin(bat.heading) * BAT_SPEED * 0.75;
      // Keep a little clear of the rock: look ahead before flying on.
      if (this.open(nx + Math.cos(bat.heading) * 6, ny + Math.sin(bat.heading) * 6)) {
        bat.x = nx;
        bat.y = ny;
        return;
      }
      bat.heading += Math.PI * random(0.4, 1);
    }
  }

  /** Rats and dangling spiders: on and near the ground, under the walkers. */
  drawGround(ctx: CanvasRenderingContext2D, camera: Camera, step: number): void {
    const zoom = camera.zoom;
    for (const rat of this.rats) {
      if (!rat.alive) continue;
      const frame = rat.rest > 0 ? (Math.floor(rat.rest / 25) % 2 === 0 ? CritterFrame.Rat.sniff : 0) : (CritterFrame.Rat.run[Math.floor(rat.walked / 3) & 1] ?? 0);
      this.ground.draw(ctx, this.ratId, frame, rat.facing, camera.screenX(Math.round(rat.x)), camera.screenY(Math.round(rat.y)), zoom);
    }
    // Spiders on threads under some rock faces, pulled up while anyone is near.
    this.facesInView(camera, (tx, ty) => {
      if (hash01(tx, ty, 41) > 0.04) return;
      const x = tx * TILE_PX + 3 + Math.floor(hash01(tx, ty, 42) * 10);
      const top = (ty + 1) * TILE_PX - 1;
      const near = this.nearest(x, top + 8) < 22 * 22;
      const drop = near ? 1 : Math.round(4 + 5 * (0.5 + 0.5 * Math.sin(step / 70 + tx * 1.7 + ty)));
      ctx.fillStyle = "rgba(200, 200, 215, 0.45)";
      ctx.fillRect(camera.screenX(x), camera.screenY(top), zoom, drop * zoom);
      this.air.draw(ctx, this.spiderId, Math.floor(step / 40 + tx) & 1, 0, camera.screenX(x), camera.screenY(top + drop + 3), zoom);
    });
  }

  /** Bats in the air, over the walkers but under the darkness. */
  drawAir(ctx: CanvasRenderingContext2D, camera: Camera): void {
    const zoom = camera.zoom;
    for (const bat of this.bats) {
      if (!bat.alive) continue;
      const z = 14 + 3 * Math.sin(bat.flap / 9);
      const frame = Math.floor(bat.flap / 4) % 3;
      this.air.draw(ctx, this.batId, frame, Math.cos(bat.heading) < 0 ? FLIP : 0, camera.screenX(Math.round(bat.x)), camera.screenY(Math.round(bat.y - z)), zoom);
    }
  }

  /** What catches the light after the darkness: moths round the fire and drops of water. */
  drawLit(ctx: CanvasRenderingContext2D, camera: Camera, lighting: Lighting, fireX: number, fireY: number, now: number): void {
    const zoom = camera.zoom;
    // Moths circling the camp fire.
    for (let k = 0; k < 3; k++) {
      const a = now * (1.1 + k * 0.37) + k * 2.1;
      const r = 7 + k * 3 + 2 * Math.sin(now * 2.3 + k);
      const x = fireX + Math.cos(a) * r;
      const y = fireY - 6 - k * 2 + Math.sin(a) * r * 0.5 + Math.sin(now * 5 + k) * 1.5;
      this.air.draw(ctx, this.mothId, Math.floor(now * 12 + k) & 1, 0, camera.screenX(Math.round(x)), camera.screenY(Math.round(y)), zoom);
    }
    // Water dripping from some rock faces, catching the light.
    const steps = Math.floor(now * 60);
    ctx.globalCompositeOperation = "lighter";
    this.facesInView(camera, (tx, ty) => {
      if (hash01(tx, ty, 43) > this.drips) return;
      const light = lighting.lightAt(tx, ty + 1);
      if (light < 0.08) return;
      const period = 90 + Math.floor(hash01(tx, ty, 44) * 200);
      const phase = (steps + Math.floor(hash01(tx, ty, 45) * period)) % period;
      const x = tx * TILE_PX + 2 + Math.floor(hash01(tx, ty, 46) * 12);
      const top = (ty + 1) * TILE_PX - 1;
      const fall = 12;
      ctx.globalAlpha = Math.min(1, 0.3 + light);
      ctx.fillStyle = "#6a8aa8";
      if (phase < 20) {
        // Swelling on the rock, then falling.
        if (phase < 12) ctx.fillRect(camera.screenX(x), camera.screenY(top), zoom, zoom);
        else ctx.fillRect(camera.screenX(x), camera.screenY(top + Math.round(((phase - 12) / 8) ** 2 * fall)), zoom, 2 * zoom);
      } else if (phase < 28) {
        const s = Math.floor((phase - 20) / 3) + 1;
        ctx.fillRect(camera.screenX(x - s), camera.screenY(top + fall + 1 - (s === 2 ? 1 : 0)), zoom, zoom);
        ctx.fillRect(camera.screenX(x + s), camera.screenY(top + fall + 1 - (s === 2 ? 1 : 0)), zoom, zoom);
      }
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /** Calls `face(tx, ty)` for every rock tile in view with open ground below it (a front face). */
  private facesInView(camera: Camera, face: (tx: number, ty: number) => void): void {
    const { map } = this.world;
    const x0 = Math.max(0, Math.floor(camera.worldX(0) / TILE_PX));
    const y0 = Math.max(0, Math.floor(camera.worldY(0) / TILE_PX) - 1);
    const x1 = Math.min(map.width - 1, Math.floor(camera.worldX(camera.viewWidth) / TILE_PX));
    const y1 = Math.min(map.height - 2, Math.floor(camera.worldY(camera.viewHeight) / TILE_PX));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!map.isOpen(tx, ty) && map.isOpen(tx, ty + 1)) face(tx, ty);
      }
    }
  }
}
