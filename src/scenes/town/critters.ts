// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town's animals: hens scratching about (and scattering from folk), a
// cat that naps and wanders between its favourite spots, a dog trotting
// after one villager or another, ducks on the pool, a goat on the cliff
// top, crows flying over (some land and peck until someone comes near),
// and fireflies over the grass at dusk. More of them as the town grows.
// Visual only, so Math.random is fine.

import { CritterFrame, FLYING_CRITTERS, GROUND_CRITTERS } from "../../art/critters.ts";
import { BOXES, CLIFF_LINE, POND, TOWN_H, TOWN_W, WATERFALL } from "../../art/town.ts";
import type { Camera } from "../../engine/camera.ts";
import { FLIP, SpriteSheet } from "../../engine/sprites.ts";
import { Mode, type Particles } from "../../fx/particles.ts";

/** Where the folk are, for animals to follow or flee. */
export interface Folk {
  readonly count: number;
  x(k: number): number;
  foot(k: number): number;
}

const Kind = { Hen: 0, Cat: 1, Dog: 2, Duck: 3, Goat: 4, Crow: 5 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

interface Animal {
  readonly kind: Kind;
  readonly sprite: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** Where it keeps to, and how far it strays. */
  readonly homeX: number;
  readonly homeY: number;
  readonly range: number;
  speed: number;
  facing: number;
  /** Steps to stay put; while resting, what it does (peck, sit, sleep, graze). */
  rest: number;
  idle: boolean;
  walked: number;
  /** For the dog: whom it follows. */
  follow: number;
}

interface Flyer {
  x: number;
  y: number;
  /** Height above the ground (pixels). */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Where it means to land, or none. */
  landX: number;
  landY: number;
  flap: number;
}

/** Spots the cat likes: doorsteps, by the barrels, the plaza's edge, the rune stones. */
const CAT_SPOTS: readonly (readonly [number, number])[] = [
  [26, 188],
  [58, 185],
  [118, 244],
  [74, 222],
  [140, 276],
  [182, 186],
  [64, 282],
];

/** Patches of grass at the cliff top where the goat climbs about. */
const CLIFF_TOP_SPOTS: readonly (readonly [number, number])[] = [
  [24, 32],
  [168, 30],
];

const random = (a: number, b: number): number => a + Math.random() * (b - a);

/** Whether an animal may stand at (x, y): on open ground below the cliff, clear of buildings and water. */
export function townGround(x: number, y: number): boolean {
  if (x < 4 || x > TOWN_W - 4 || y < CLIFF_LINE.foot + 12 || y > TOWN_H - 4) return false;
  for (const b of Object.values(BOXES)) {
    if (x > b.x - 2 && x < b.x + b.w + 2 && y > b.y - 2 && y < b.y + b.h - 2) return false;
  }
  const px = (x - POND.x) / (POND.rx + 3);
  const py = (y - POND.y) / (POND.ry + 3);
  return px * px + py * py > 1;
}

export class TownCritters {
  private readonly ground = new SpriteSheet(GROUND_CRITTERS);
  private readonly air = new SpriteSheet(FLYING_CRITTERS);
  private readonly animals: Animal[] = [];
  private readonly flyers: Flyer[] = [];
  private readonly ids: Record<string, number>;
  private readonly crowsAtOnce: number;
  private readonly flyId: number;
  private nextCrow = 120;

  constructor(stage: number) {
    const id = (name: string): number => this.ground.id(name);
    this.ids = { hen: id("hen"), brownHen: id("brownHen"), cat: id("cat"), gingerCat: id("gingerCat"), dog: id("dog"), duck: id("duck"), goat: id("goat"), crow: id("crow") };
    this.flyId = this.air.id("crow");
    const add = (kind: Kind, sprite: number, x: number, y: number, range: number, speed: number): void => {
      this.animals.push({ kind, sprite, x, y, tx: x, ty: y, homeX: x, homeY: y, range, speed, facing: Math.random() < 0.5 ? FLIP : 0, rest: Math.floor(random(0, 200)), idle: true, walked: 0, follow: -1 });
    };
    // A few hens by the tavern from the first; a second flock by the rune stones in a village.
    const hens = [3, 4, 5, 6, 7, 8][stage] ?? 3;
    for (let k = 0; k < hens; k++) {
      const second = stage >= 2 && k % 2 === 1;
      const [hx, hy] = second ? [172, 296] : [22, 200];
      add(Kind.Hen, k % 3 === 2 ? (this.ids["hen"] ?? 0) : (this.ids["brownHen"] ?? 0), hx + random(-8, 8), hy + random(-6, 6), 16, 0.22);
    }
    const [cx, cy] = CAT_SPOTS[0] ?? [26, 188];
    add(Kind.Cat, this.ids["cat"] ?? 0, cx, cy, 0, 0.3);
    if (stage >= 3) {
      const [gx, gy] = CAT_SPOTS[2] ?? [118, 244];
      add(Kind.Cat, this.ids["gingerCat"] ?? 0, gx, gy, 0, 0.3);
    }
    if (stage >= 1) add(Kind.Dog, this.ids["dog"] ?? 0, 100, 200, 0, 0.55);
    for (let k = 0; k < (stage >= 2 ? 3 : 2); k++) add(Kind.Duck, this.ids["duck"] ?? 0, POND.x + (k % 2 === 0 ? -13 : 13) + random(-2, 2), POND.y + random(0, 3), 0, 0.08);
    const [ox, oy] = CLIFF_TOP_SPOTS[stage % 2] ?? [24, 32];
    add(Kind.Goat, this.ids["goat"] ?? 0, ox, oy, 10, 0.12);
    this.crowsAtOnce = stage >= 3 ? 3 : 2;
  }

  /** Animals on the ground, for drawing in depth order with the folk. */
  get count(): number {
    return this.animals.length;
  }
  foot(k: number): number {
    return Math.round(this.animals[k]?.y ?? 0);
  }
  x(k: number): number {
    return Math.round(this.animals[k]?.x ?? 0);
  }

  update(folk: Folk, particles: Particles): void {
    for (const a of this.animals) this.move(a, folk);
    this.updateFlyers(folk);
    // Fireflies blink over the grass at dusk.
    if (Math.random() < 0.18) {
      const x = random(4, TOWN_W - 4);
      const y = random(CLIFF_LINE.foot + 10, TOWN_H - 4);
      if (townGround(x, y)) particles.add(Mode.Glow, Math.random() < 0.5 ? "#e8f070" : "#b8f060", x, y, random(3, 10), random(-0.15, 0.15), random(-0.1, 0.1), random(-0.02, 0.04), random(60, 160));
    }
  }

  private move(a: Animal, folk: Folk): void {
    // Hens and crows scatter from anyone who comes close; the cat moves off too, unhurried.
    if (a.kind === Kind.Hen || a.kind === Kind.Cat) {
      for (let k = 0; k < folk.count; k++) {
        const dx = a.x - folk.x(k);
        const dy = a.y - folk.foot(k);
        const near = a.kind === Kind.Hen ? 10 : 7;
        if (dx * dx + dy * dy > near * near) continue;
        const d = Math.hypot(dx, dy) || 1;
        const fx = a.x + (dx / d) * 14;
        const fy = a.y + (dy / d) * 8;
        if (townGround(fx, fy)) {
          a.tx = fx;
          a.ty = fy;
          a.rest = 0;
          a.speed = a.kind === Kind.Hen ? 0.7 : 0.45;
        }
        break;
      }
    }
    if (a.kind === Kind.Dog) this.heel(a, folk);
    if (a.rest > 0) {
      a.rest--;
      a.idle = true;
      if (a.rest === 0) this.wander(a);
      return;
    }
    const dx = a.tx - a.x;
    const dy = a.ty - a.y;
    const d = Math.hypot(dx, dy);
    if (d <= a.speed) {
      a.x = a.tx;
      a.y = a.ty;
      a.rest = this.restFor(a);
      a.speed = this.pace(a);
      return;
    }
    a.idle = false;
    const nx = a.x + (dx / d) * a.speed;
    const ny = a.y + (dy / d) * a.speed;
    const free = a.kind === Kind.Duck || a.kind === Kind.Goat || a.kind === Kind.Dog || townGround(nx, ny);
    if (!free) {
      a.rest = 20;
      return;
    }
    a.x = nx;
    a.y = ny;
    a.walked += a.speed;
    if (Math.abs(dx) > 0.3) a.facing = dx < 0 ? FLIP : 0;
  }

  private pace(a: Animal): number {
    return a.kind === Kind.Hen ? 0.22 : a.kind === Kind.Cat ? 0.3 : a.kind === Kind.Dog ? 0.55 : a.kind === Kind.Duck ? 0.08 : 0.12;
  }

  private restFor(a: Animal): number {
    switch (a.kind) {
      case Kind.Hen:
        return Math.floor(random(30, 160));
      case Kind.Cat:
        return Math.floor(random(400, 1400));
      case Kind.Dog:
        return 10;
      case Kind.Duck:
        return Math.floor(random(60, 240));
      default:
        return Math.floor(random(200, 600));
    }
  }

  /** Picks somewhere new to go. */
  private wander(a: Animal): void {
    for (let tries = 0; tries < 8; tries++) {
      let x = a.x;
      let y = a.y;
      if (a.kind === Kind.Cat) {
        const spot = CAT_SPOTS[Math.floor(Math.random() * CAT_SPOTS.length)] ?? [a.x, a.y];
        [x, y] = spot;
      } else if (a.kind === Kind.Duck) {
        const t = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random());
        x = POND.x + Math.cos(t) * (POND.rx - 6) * r;
        y = POND.y + 1 + Math.sin(t) * (POND.ry - 3) * r;
        // Clear of the foam under the falls.
        if (Math.abs(x - WATERFALL.x - WATERFALL.w / 2) < WATERFALL.w / 2 + 3) continue;
        a.tx = x;
        a.ty = y;
        return;
      } else if (a.kind === Kind.Goat) {
        a.tx = Math.max(6, Math.min(TOWN_W - 6, a.homeX + random(-a.range, a.range)));
        a.ty = Math.max(CLIFF_LINE.top - 22, Math.min(CLIFF_LINE.top - 4, a.homeY + random(-6, 6)));
        return;
      } else if (a.kind === Kind.Dog) return;
      else {
        x = a.homeX + random(-a.range, a.range);
        y = a.homeY + random(-a.range * 0.6, a.range * 0.6);
      }
      if (townGround(x, y)) {
        a.tx = x;
        a.ty = y;
        return;
      }
    }
    a.rest = 30;
  }

  /** The dog trots after a villager, and now and then picks another. */
  private heel(a: Animal, folk: Folk): void {
    if (folk.count === 0) return;
    if (a.follow < 0 || a.follow >= folk.count || Math.random() < 1 / 1800) a.follow = Math.floor(Math.random() * folk.count);
    const fx = folk.x(a.follow);
    const fy = folk.foot(a.follow);
    const side = a.x < fx ? -9 : 9;
    const dx = fx + side - a.x;
    const dy = fy + 1 - a.y;
    const far = dx * dx + dy * dy;
    if (far > 30) {
      a.tx = fx + side;
      a.ty = fy + 1;
      a.rest = 0;
      a.speed = far > 1600 ? 0.9 : 0.5;
    }
  }

  private updateFlyers(folk: Folk): void {
    if (--this.nextCrow <= 0 && this.flyers.length < this.crowsAtOnce) {
      this.nextCrow = Math.floor(random(400, 1200));
      // In from one side, out the other; some mean to land on the grass.
      const fromLeft = Math.random() < 0.5;
      const y = random(CLIFF_LINE.foot + 30, TOWN_H - 40);
      const land = Math.random() < 0.6;
      let lx = random(20, TOWN_W - 20);
      let ly = y + random(-30, 30);
      if (!townGround(lx, ly)) [lx, ly] = [-1, -1];
      this.flyers.push({ x: fromLeft ? -10 : TOWN_W + 10, y, z: random(28, 44), vx: fromLeft ? 0.9 : -0.9, vy: random(-0.15, 0.15), vz: 0, landX: land ? lx : -1, landY: land ? ly : -1, flap: Math.random() * 10 });
    }
    for (let k = this.flyers.length - 1; k >= 0; k--) {
      const f = this.flyers[k];
      if (!f) continue;
      f.flap++;
      if (f.landX >= 0) {
        // Glide down to the landing spot; peck there until someone comes near, then take off.
        const dx = f.landX - f.x;
        const dy = f.landY - f.y;
        const d = Math.hypot(dx, dy);
        if (d > 1) {
          f.vx = (dx / d) * 0.8;
          f.vy = (dy / d) * 0.8;
          f.z = Math.max(0, Math.min(f.z, d * 0.5));
        } else {
          f.x = f.landX;
          f.y = f.landY;
          f.z = 0;
          f.vx = 0;
          f.vy = 0;
          let scared = Math.random() < 1 / 900;
          for (let i = 0; i < folk.count && !scared; i++) {
            const ex = folk.x(i) - f.x;
            const ey = folk.foot(i) - f.y;
            scared = ex * ex + ey * ey < 400;
          }
          if (scared) {
            f.landX = -1;
            f.vx = (Math.random() < 0.5 ? -1 : 1) * 1.1;
            f.vy = random(-0.3, 0.3);
            f.vz = 0.6;
          }
          continue;
        }
      } else if (f.vz > 0) {
        f.z += f.vz;
        if (f.z > 36) f.vz = 0;
      }
      f.x += f.vx;
      f.y += f.vy;
      if (f.x < -20 || f.x > TOWN_W + 20 || f.y < -20 || f.y > TOWN_H + 20) this.flyers.splice(k, 1);
    }
  }

  /** Draws ground animal k with its feet at screen (sx, sy). */
  draw(ctx: CanvasRenderingContext2D, k: number, sx: number, sy: number, zoom: number): void {
    const a = this.animals[k];
    if (!a) return;
    const step = Math.floor(a.walked / 3) & 1;
    let frame = 0;
    switch (a.kind) {
      case Kind.Hen:
        frame = a.idle ? (Math.floor(a.rest / 12) % 3 === 0 ? CritterFrame.Hen.peck : 0) : (CritterFrame.Hen.walk[step] ?? 0);
        break;
      case Kind.Cat:
        frame = a.idle ? (a.rest > 300 ? CritterFrame.Cat.sleep : CritterFrame.Cat.sit) : (CritterFrame.Cat.walk[step] ?? 1);
        break;
      case Kind.Dog:
        frame = a.idle ? CritterFrame.Dog.sit : (CritterFrame.Dog.walk[step] ?? 0);
        break;
      case Kind.Duck:
        // Bobbing on the water.
        frame = Math.floor((performance.now() / 600 + a.homeX) % 2);
        break;
      case Kind.Goat:
        frame = a.idle && Math.floor(a.rest / 90) % 2 === 0 ? 1 : 0;
        break;
    }
    this.ground.draw(ctx, a.sprite, frame, a.facing, sx, sy, zoom);
    if (a.kind === Kind.Duck) {
      // A ripple round it.
      ctx.fillStyle = "rgba(200, 230, 255, 0.35)";
      ctx.fillRect(sx - 5 * zoom, sy + zoom, 3 * zoom, zoom);
      ctx.fillRect(sx + 3 * zoom, sy + zoom, 3 * zoom, zoom);
    }
  }

  /** Draws the crows: landed ones on the ground and flying ones with their shadows. */
  drawAir(ctx: CanvasRenderingContext2D, camera: Camera): void {
    const zoom = camera.zoom;
    for (const f of this.flyers) {
      const sx = camera.screenX(Math.round(f.x));
      const sy = camera.screenY(Math.round(f.y));
      const facing = f.vx < 0 || (f.vx === 0 && f.landX < TOWN_W / 2) ? FLIP : 0;
      if (f.z <= 0) {
        // Landed: hopping about, pecking.
        const peck = Math.floor(f.flap / 20) % 3 === 0 ? 1 : 0;
        this.ground.draw(ctx, this.ids["crow"] ?? 0, peck, facing, sx, sy, zoom);
        continue;
      }
      ctx.fillStyle = "rgba(20, 12, 40, 0.25)";
      ctx.fillRect(sx - 2 * zoom, sy, 5 * zoom, zoom);
      this.air.draw(ctx, this.flyId, Math.floor(f.flap / 8) & 1, facing, sx, camera.screenY(Math.round(f.y - f.z)), zoom);
    }
  }
}
