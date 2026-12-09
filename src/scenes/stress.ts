// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Stress test (?stress): many enemies with shadows, hit flashes and particle
// bursts swarm a camp, drawn straight to Canvas 2D at the most zoomed-out
// scale. It measures how far Canvas 2D carries before WebGL is needed.
//
// URL options: n=<count> (start count), ramp (search the highest smooth
// count automatically), lighter (additive particles), noshadow, nofx,
// light=tiles|smooth|map (dynamic lighting, see stress-light.ts).

import { bake, BakedLayer, release, type BakeContext } from "../engine/bake.ts";
import type { Display } from "../engine/display.ts";
import { perf as globalPerf, PerfMonitor } from "../engine/perf.ts";
import { Rng } from "../engine/rng.ts";
import { type Cave, LIGHT_MODES, Lighting, type LightMode } from "./stress-light.ts";

// --- Art: text maps of palette keys ('.' is transparent) ---------------------

const PALETTE: Record<string, string> = {
  k: "#1b1420", // outline
  g: "#5f9e3a", // goblin skin
  G: "#86c24f",
  r: "#a33a2e", // cloth
  y: "#e8c25a", // eyes, metal
  b: "#6b4a8f", // beetle shell
  B: "#9a74c4",
  s: "#c79a72", // dwarf skin
  h: "#e2e0d8", // beard
  m: "#7a7f8a", // helmet
  w: "#3d5fa6", // tunic
};

const GOBLIN = [
  [
    "...kkkk...",
    "..kGGGGk..",
    ".kGyGGyGk.",
    "kgGGGGGGgk",
    ".kgGkkGgk.",
    "..kgggggk.",
    ".krrrrrrk.",
    "kgkrrrrkgk",
    ".k.krrk.k.",
    "...kgkgk..",
    "...kk.kk..",
  ],
  [
    "...kkkk...",
    "..kGGGGk..",
    ".kGyGGyGk.",
    "kgGGGGGGgk",
    ".kgGkkGgk.",
    "..kgggggk.",
    ".krrrrrrk.",
    "kgkrrrrkgk",
    ".k.krrk.k.",
    "..kgk.kgk.",
    "..kk...kk.",
  ],
];

const BEETLE = [
  [
    "..........",
    "..k....k..",
    "...k..k...",
    "..kkkkkk..",
    ".kBBkkBBk.",
    "kBBBkkBBBk",
    "kbBBkkBBbk",
    "kbbBkkBbbk",
    ".kbbkkbbk.",
    "k.kkkkkk.k",
    ".k.k..k.k.",
  ],
  [
    "..........",
    "..k....k..",
    "...k..k...",
    "..kkkkkk..",
    ".kBBkkBBk.",
    "kBBBkkBBBk",
    "kbBBkkBBbk",
    "kbbBkkBbbk",
    ".kbbkkbbk.",
    ".kkkkkkkk.",
    "k.k....k.k",
  ],
];

const DWARF = [
  [
    "...kkkk...",
    "..kmmmmk..",
    ".kmmymmmk.",
    ".kssssssk.",
    ".kshhhhsk.",
    "kwkhhhhkwk",
    "kwwkhhkwwk",
    ".kwwwwwwk.",
    ".kwyyyywk.",
    "..kmk.kmk.",
    "..kk..kk..",
  ],
  [
    "...kkkk...",
    "..kmmmmk..",
    ".kmmymmmk.",
    ".kssssssk.",
    ".kshhhhsk.",
    "kwkhhhhkwk",
    "kwwkhhkwwk",
    ".kwwwwwwk.",
    ".kwyyyywk.",
    ".kmk..kmk.",
    ".kk....kk.",
  ],
];

const KINDS = [GOBLIN, BEETLE, DWARF] as const;
const ENEMY_KINDS = 2;
const DWARF_KIND = 2;
const FRAMES = 2;
/** normal, flipped, flash, flash flipped */
const VARIANTS = 4;

/** Atlas cell: sprite plus room for its shadow. */
const CW = 12;
const CH = 14;
/** Where the feet are inside a cell. */
const FOOT_X = 6;
const FOOT_Y = 12;

function cellIndex(kind: number, frame: number, variant: number): number {
  return (kind * FRAMES + frame) * VARIANTS + variant;
}

function paintSprite(
  ctx: BakeContext,
  map: readonly string[],
  x0: number,
  y0: number,
  flip: boolean,
  flash: boolean,
  shadow: boolean,
): void {
  const h = map.length;
  const w = map[0]?.length ?? 0;
  const left = x0 + FOOT_X - Math.floor(w / 2);
  const top = y0 + FOOT_Y - h;
  if (shadow) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.ellipse(x0 + FOOT_X, y0 + FOOT_Y, 5, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let y = 0; y < h; y++) {
    const row = map[y] ?? "";
    for (let x = 0; x < w; x++) {
      const key = row[flip ? w - 1 - x : x] ?? ".";
      if (key === ".") continue;
      ctx.fillStyle = flash ? (key === "k" ? "#ffffff" : "#fff6d0") : (PALETTE[key] ?? "#f0f");
      ctx.fillRect(left + x, top + y, 1, 1);
    }
  }
}

function bakeAtlas(shadow: boolean): { image: ImageBitmap; columns: number } {
  const cells = KINDS.length * FRAMES * VARIANTS;
  const columns = 16;
  const rows = Math.ceil(cells / columns);
  const image = bake(columns * CW, rows * CH, (ctx) => {
    KINDS.forEach((frames, kind) => {
      frames.forEach((map, frame) => {
        for (let variant = 0; variant < VARIANTS; variant++) {
          const i = cellIndex(kind, frame, variant);
          const flip = variant % 2 === 1;
          const flash = variant >= 2;
          paintSprite(ctx, map, (i % columns) * CW, Math.floor(i / columns) * CH, flip, flash, shadow);
        }
      });
    });
  });
  return { image, columns };
}

/** Particle frames: bright to dim, large to small (pre-baked, no globalAlpha). */
const PARTICLE_FRAMES = 6;
const PARTICLE_COLOURS = ["#fff8d0", "#ffe070", "#ffb040", "#e07030", "#a04028", "#602820"];
const PARTICLE_SIZES = [3, 3, 2, 2, 1, 1];

function bakeParticles(): ImageBitmap {
  return bake(PARTICLE_FRAMES * 4, 4, (ctx) => {
    for (let f = 0; f < PARTICLE_FRAMES; f++) {
      const size = PARTICLE_SIZES[f] ?? 1;
      ctx.fillStyle = PARTICLE_COLOURS[f] ?? "#fff";
      const o = Math.floor((4 - size) / 2);
      ctx.fillRect(f * 4 + o, o, size, size);
    }
  });
}

// --- Background: a cave with rock faces, baked per size -------------------

const TILE = 8;

function makeCave(width: number, height: number, campX: number, campY: number): Cave {
  const cols = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE) + 1;
  const rng = new Rng(1234);
  const open = new Uint8Array(cols * rows);
  const radius = Math.min(width, height) * 0.46;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const dx = tx * TILE + TILE / 2 - campX;
      const dy = (ty * TILE + TILE / 2 - campY) * 0.8;
      const d = Math.hypot(dx, dy);
      const wobble = rng.range(-14, 14);
      // An open cavern plus four tunnels toward the screen edges.
      const tunnel = Math.abs(dx) < 10 || Math.abs(dy) < 8;
      open[ty * cols + tx] = d < radius + wobble || tunnel ? 1 : 0;
    }
  }
  return { cols, rows, open };
}

function paintCave(ctx: BakeContext, cave: Cave, campX: number, campY: number): void {
  const { cols, rows, open } = cave;
  const rng = new Rng(5678);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const x = tx * TILE;
      const y = ty * TILE;
      const shade = rng.int(3);
      if (open[ty * cols + tx]) {
        ctx.fillStyle = ["#3b2f2a", "#3f322c", "#382c27"][shade] ?? "#3b2f2a";
        ctx.fillRect(x, y, TILE, TILE);
        if (rng.chance(0.15)) {
          ctx.fillStyle = "#4b3d35";
          ctx.fillRect(x + rng.int(7), y + rng.int(7), 1, 1);
        }
      } else {
        const below = ty + 1 < rows ? open[(ty + 1) * cols + tx] : 0;
        ctx.fillStyle = ["#6b6070", "#665b6b", "#716676"][shade] ?? "#6b6070";
        ctx.fillRect(x, y, TILE, TILE);
        if (below) {
          // Front face of the rock, so tunnels read as cut into it.
          ctx.fillStyle = "#3e3444";
          ctx.fillRect(x, y + 3, TILE, TILE - 3);
          ctx.fillStyle = "#857a8a";
          ctx.fillRect(x, y + 2, TILE, 1);
        }
      }
    }
  }
  // The camp: a tent and a palisade ring around the shaft.
  ctx.fillStyle = "#1a1418";
  ctx.fillRect(campX - 6, campY - 4, 12, 8);
  ctx.fillStyle = "#8a6a3a";
  for (let a = 0; a < 28; a++) {
    const angle = (a / 28) * Math.PI * 2;
    const px = Math.round(campX + Math.cos(angle) * 26);
    const py = Math.round(campY + Math.sin(angle) * 20);
    ctx.fillRect(px - 1, py - 6, 2, 7);
    ctx.fillStyle = "#5e4524";
    ctx.fillRect(px - 1, py - 6, 2, 1);
    ctx.fillStyle = "#8a6a3a";
  }
}

// --- Entities (struct of arrays, swap-remove, no allocation per frame) -------

const MAX_ENEMIES = 20000;
const MAX_PARTICLES = 40000;
const DWARVES = 24;

class Stress {
  readonly display: Display;
  readonly perf: PerfMonitor;
  readonly rng = new Rng(99);
  readonly background = new BakedLayer();
  atlas: { image: ImageBitmap; columns: number };
  particleImage = bakeParticles();

  // Enemies and dwarves share the sprite arrays; dwarves come first.
  count = 0;
  readonly x = new Float32Array(MAX_ENEMIES + DWARVES);
  readonly y = new Float32Array(MAX_ENEMIES + DWARVES);
  readonly vx = new Float32Array(MAX_ENEMIES + DWARVES);
  readonly vy = new Float32Array(MAX_ENEMIES + DWARVES);
  readonly kind = new Uint8Array(MAX_ENEMIES + DWARVES);
  readonly phase = new Float32Array(MAX_ENEMIES + DWARVES);
  readonly flash = new Float32Array(MAX_ENEMIES + DWARVES);

  particles = 0;
  readonly px = new Float32Array(MAX_PARTICLES);
  readonly py = new Float32Array(MAX_PARTICLES);
  readonly pvx = new Float32Array(MAX_PARTICLES);
  readonly pvy = new Float32Array(MAX_PARTICLES);
  readonly plife = new Float32Array(MAX_PARTICLES);

  // Y-sort buckets (one linked list per screen row).
  bucketHead = new Int32Array(1);
  readonly bucketNext = new Int32Array(MAX_ENEMIES + DWARVES);

  // Dwarves wander to random open spots with their torches.
  readonly goalX = new Float32Array(DWARVES);
  readonly goalY = new Float32Array(DWARVES);

  cave: Cave | undefined;
  caveKey = "";
  ores: { x: number; y: number }[] = [];
  readonly lighting = new Lighting();
  lightMode: LightMode;
  time = 0;
  // Short lights at hits (ring buffer).
  readonly hitX = new Float32Array(64);
  readonly hitY = new Float32Array(64);
  readonly hitLife = new Float32Array(64);
  hitNext = 0;

  target: number;
  shadows: boolean;
  fx: boolean;
  lighter: boolean;
  hitAccumulator = 0;
  lastTime = -1;

  // Ramp search for the highest smooth count.
  ramping: boolean;
  rampResult = "";
  rampIntervals: number[] = [];
  rampBaseline = 0;
  rampFails = 0;
  rampBest = 0;
  rampWindowStart = -1;

  constructor(display: Display, params: URLSearchParams) {
    this.display = display;
    this.perf = globalPerf ?? new PerfMonitor();
    this.target = Math.min(MAX_ENEMIES, Number(params.get("n") ?? 300) || 300);
    this.shadows = !params.has("noshadow");
    this.fx = !params.has("nofx");
    this.lighter = params.has("lighter");
    this.ramping = params.has("ramp");
    const light = params.get("light");
    this.lightMode = LIGHT_MODES.find((m) => m === light) ?? "off";
    if (this.ramping) this.target = 100;
    this.atlas = bakeAtlas(this.shadows);
    for (let i = 0; i < DWARVES; i++) {
      this.spawn(DWARF_KIND, true);
      this.goalX[i] = this.x[i] ?? 0;
      this.goalY[i] = this.y[i] ?? 0;
    }
    this.buildControls();
    (window as unknown as { __stress: Stress }).__stress = this;
    const frame = (now: number): void => {
      this.frame(now);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  get campX(): number {
    return Math.floor(this.display.width / 2);
  }

  get campY(): number {
    return Math.floor(this.display.height / 2);
  }

  /** The cave for the current screen size, rebuilt on resize. */
  currentCave(): Cave {
    const { width, height } = this.display;
    const key = `${width}x${height}`;
    if (!this.cave || key !== this.caveKey) {
      const cave = makeCave(width, height, this.campX, this.campY);
      this.cave = cave;
      this.caveKey = key;
      // Glowing ore in rock faces that border open tiles.
      const rng = new Rng(77);
      this.ores = [];
      for (let tries = 0; tries < 4000 && this.ores.length < 14; tries++) {
        const tx = rng.int(cave.cols);
        const ty = rng.int(cave.rows - 1);
        if (!cave.open[ty * cave.cols + tx] && cave.open[(ty + 1) * cave.cols + tx]) {
          this.ores.push({ x: tx * TILE + 4, y: ty * TILE + 6 });
        }
      }
    }
    return this.cave;
  }

  /** A random open spot for a dwarf to walk to. */
  pickGoal(i: number): void {
    const cave = this.currentCave();
    for (let tries = 0; tries < 50; tries++) {
      const tx = this.rng.int(cave.cols);
      const ty = this.rng.int(cave.rows);
      if (cave.open[ty * cave.cols + tx]) {
        this.goalX[i] = tx * TILE + TILE / 2;
        this.goalY[i] = ty * TILE + TILE / 2;
        return;
      }
    }
  }

  spawn(kind: number, nearCamp: boolean): void {
    const i = this.count++;
    const { width, height } = this.display;
    if (nearCamp) {
      const a = this.rng.range(0, Math.PI * 2);
      this.x[i] = this.campX + Math.cos(a) * 18;
      this.y[i] = this.campY + Math.sin(a) * 14;
    } else {
      // Come in from a random screen edge.
      const side = this.rng.int(4);
      this.x[i] = side === 0 ? -6 : side === 1 ? width + 6 : this.rng.range(0, width);
      this.y[i] = side === 2 ? -6 : side === 3 ? height + 12 : this.rng.range(0, height);
    }
    this.kind[i] = kind;
    this.phase[i] = this.rng.range(0, 1);
    this.flash[i] = 0;
    this.vx[i] = 0;
    this.vy[i] = 0;
  }

  removeEnemy(i: number): void {
    const last = --this.count;
    if (i !== last) {
      this.x[i] = this.x[last] ?? 0;
      this.y[i] = this.y[last] ?? 0;
      this.vx[i] = this.vx[last] ?? 0;
      this.vy[i] = this.vy[last] ?? 0;
      this.kind[i] = this.kind[last] ?? 0;
      this.phase[i] = this.phase[last] ?? 0;
      this.flash[i] = this.flash[last] ?? 0;
    }
  }

  burst(x: number, y: number, n: number): void {
    for (let k = 0; k < n && this.particles < MAX_PARTICLES; k++) {
      const p = this.particles++;
      const a = this.rng.range(0, Math.PI * 2);
      const speed = this.rng.range(15, 60);
      this.px[p] = x;
      this.py[p] = y - 5;
      this.pvx[p] = Math.cos(a) * speed;
      this.pvy[p] = Math.sin(a) * speed - 25;
      this.plife[p] = this.rng.range(0.3, 0.7);
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (let h = 0; h < this.hitLife.length; h++) this.hitLife[h] = Math.max(0, (this.hitLife[h] ?? 0) - dt);
    const enemies = this.count - DWARVES;
    // Grow or shrink towards the target count.
    for (let k = 0; k < 50 && this.count - DWARVES < this.target; k++) this.spawn(this.rng.int(ENEMY_KINDS), false);
    while (this.count - DWARVES > this.target) this.removeEnemy(this.count - 1);

    const cx = this.campX;
    const cy = this.campY;
    for (let i = 0; i < this.count; i++) {
      const isDwarf = i < DWARVES;
      let dx = (isDwarf ? (this.goalX[i] ?? 0) : cx) - (this.x[i] ?? 0);
      let dy = (isDwarf ? (this.goalY[i] ?? 0) : cy) - (this.y[i] ?? 0);
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      if (isDwarf && d < 3) this.pickGoal(i);
      const speed = isDwarf ? 12 : this.kind[i] === 1 ? 14 : 20;
      // Enemies swirl around the palisade instead of piling into the centre.
      const swirl = isDwarf ? 0 : d < 34 ? 1 : 0.25;
      const tx = (dx * (1 - swirl) - dy * swirl) * speed;
      const ty = (dy * (1 - swirl) + dx * swirl) * speed;
      const vx = ((this.vx[i] ?? 0) + (tx - (this.vx[i] ?? 0)) * Math.min(1, dt * 3));
      const vy = ((this.vy[i] ?? 0) + (ty - (this.vy[i] ?? 0)) * Math.min(1, dt * 3));
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.x[i] = (this.x[i] ?? 0) + vx * dt;
      this.y[i] = (this.y[i] ?? 0) + vy * dt;
      this.phase[i] = ((this.phase[i] ?? 0) + dt * (isDwarf ? 2 : 5)) % 1;
      this.flash[i] = Math.max(0, (this.flash[i] ?? 0) - dt);
    }

    // Hits: roughly one per twenty enemies per second, each with a burst.
    if (this.fx && enemies > 0) {
      this.hitAccumulator += (dt * enemies) / 20;
      while (this.hitAccumulator >= 1) {
        this.hitAccumulator--;
        const i = DWARVES + this.rng.int(enemies);
        this.flash[i] = 0.12;
        this.burst(this.x[i] ?? 0, this.y[i] ?? 0, 10);
        const h = this.hitNext;
        this.hitNext = (h + 1) % this.hitLife.length;
        this.hitX[h] = this.x[i] ?? 0;
        this.hitY[h] = (this.y[i] ?? 0) - 5;
        this.hitLife[h] = 0.15;
      }
    }

    for (let p = 0; p < this.particles; ) {
      const life = (this.plife[p] ?? 0) - dt;
      if (life <= 0) {
        const last = --this.particles;
        this.px[p] = this.px[last] ?? 0;
        this.py[p] = this.py[last] ?? 0;
        this.pvx[p] = this.pvx[last] ?? 0;
        this.pvy[p] = this.pvy[last] ?? 0;
        this.plife[p] = this.plife[last] ?? 0;
        continue;
      }
      this.plife[p] = life;
      this.pvy[p] = (this.pvy[p] ?? 0) + 120 * dt;
      this.px[p] = (this.px[p] ?? 0) + (this.pvx[p] ?? 0) * dt;
      this.py[p] = (this.py[p] ?? 0) + (this.pvy[p] ?? 0) * dt;
      p++;
    }
  }

  draw(): void {
    const { ctx, width, height } = this.display;
    const cave = this.currentCave();
    const bg = this.background.get(`${width}x${height}`, width, height, (c) =>
      paintCave(c, cave, this.campX, this.campY),
    );
    ctx.drawImage(bg, 0, 0);

    // Bucket sort by screen row: draw back to front.
    const rows = height + 32;
    if (this.bucketHead.length < rows) this.bucketHead = new Int32Array(rows);
    const head = this.bucketHead;
    head.fill(-1, 0, rows);
    for (let i = 0; i < this.count; i++) {
      const row = Math.min(rows - 1, Math.max(0, Math.floor(this.y[i] ?? 0) + 16));
      this.bucketNext[i] = head[row] ?? -1;
      head[row] = i;
    }
    const { image, columns } = this.atlas;
    for (let row = 0; row < rows; row++) {
      for (let i = head[row] ?? -1; i >= 0; i = this.bucketNext[i] ?? -1) {
        const kind = this.kind[i] ?? 0;
        const frame = (this.phase[i] ?? 0) < 0.5 ? 0 : 1;
        const flip = (this.vx[i] ?? 0) < 0 ? 1 : 0;
        const variant = ((this.flash[i] ?? 0) > 0 ? 2 : 0) + flip;
        const cell = cellIndex(kind, frame, variant);
        ctx.drawImage(
          image,
          (cell % columns) * CW,
          Math.floor(cell / columns) * CH,
          CW,
          CH,
          Math.round(this.x[i] ?? 0) - FOOT_X,
          Math.round(this.y[i] ?? 0) - FOOT_Y,
          CW,
          CH,
        );
      }
    }

    if (this.lightMode !== "off") this.perf.measure("light", () => this.drawLight(cave));

    if (this.particles > 0) {
      if (this.lighter) ctx.globalCompositeOperation = "lighter";
      const pimg = this.particleImage;
      for (let p = 0; p < this.particles; p++) {
        const f = Math.min(PARTICLE_FRAMES - 1, Math.floor((1 - (this.plife[p] ?? 0) / 0.7) * PARTICLE_FRAMES));
        ctx.drawImage(pimg, f * 4, 0, 4, 4, Math.round(this.px[p] ?? 0) - 2, Math.round(this.py[p] ?? 0) - 2, 4, 4);
      }
      if (this.lighter) ctx.globalCompositeOperation = "source-over";
    }
  }

  drawLight(cave: Cave): void {
    const { lighting, time } = this;
    lighting.clear();
    const flicker = 0.9 + 0.1 * Math.sin(time * 13) * Math.sin(time * 7.3);
    lighting.add(this.campX, this.campY, 72 * flicker, 1);
    for (let i = 0; i < DWARVES; i++) lighting.add(this.x[i] ?? 0, (this.y[i] ?? 0) - 6, 36, 0.9);
    for (const ore of this.ores) lighting.add(ore.x, ore.y, 18, 0.5 + 0.1 * Math.sin(time * 2 + ore.x));
    for (let h = 0; h < this.hitLife.length; h++) {
      const life = this.hitLife[h] ?? 0;
      if (life > 0) lighting.add(this.hitX[h] ?? 0, this.hitY[h] ?? 0, 22, life / 0.15);
    }
    const { width, height } = this.display;
    lighting.draw(this.display.ctx, this.lightMode, cave, TILE, width, height);
    this.perf.set("lights", lighting.count);
  }

  frame(now: number): void {
    const dt = this.lastTime < 0 ? 0 : Math.min(0.1, (now - this.lastTime) / 1000);
    if (this.ramping && this.lastTime >= 0) this.ramp(now, now - this.lastTime);
    this.lastTime = now;
    this.perf.measure("update", () => this.update(dt));
    this.perf.measure("draw", () => this.draw());
    this.perf.set("enemies", this.count - DWARVES);
    this.perf.set("particles", this.particles);
    this.perf.set(
      "mode",
      `${this.shadows ? "shadows" : "no shadows"}, ${this.fx ? "fx" : "no fx"}${this.lighter ? ", lighter" : ""}, light ${this.lightMode}`,
    );
    if (this.ramping || this.rampResult) this.perf.set("ramp", this.rampResult || `testing ${this.target}…`);
    this.countLabel.textContent = String(this.target);
  }

  /**
   * Raises the count step by step. A step passes if its average frame
   * interval stays within 10% of the screen's refresh interval; two failed
   * tries in a row end the search at the last passing count.
   */
  ramp(now: number, interval: number): void {
    if (this.rampWindowStart < 0) this.rampWindowStart = now;
    this.rampIntervals.push(interval);
    if (now - this.rampWindowStart < 2000) return;
    const sorted = this.rampIntervals.slice().sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 16.7;
    const average = this.rampIntervals.reduce((a, b) => a + b, 0) / this.rampIntervals.length;
    this.rampIntervals = [];
    this.rampWindowStart = now;
    if (this.rampBaseline === 0) {
      this.rampBaseline = median; // the first window, at 100 enemies, sets the refresh interval
    }
    if (average <= this.rampBaseline * 1.1) {
      this.rampBest = this.target;
      this.rampFails = 0;
      this.target = Math.min(MAX_ENEMIES, Math.round(this.target * 1.25 / 50) * 50 || 150);
    } else if (++this.rampFails >= 2) {
      this.ramping = false;
      this.target = this.rampBest;
      this.rampResult = `smooth up to ${this.rampBest} (${(1000 / this.rampBaseline).toFixed(0)} Hz)`;
    }
  }

  countLabel = document.createElement("span");

  buildControls(): void {
    const bar = document.createElement("div");
    Object.assign(bar.style, {
      position: "fixed",
      left: "0",
      right: "0",
      bottom: "0",
      display: "flex",
      flexWrap: "wrap",
      gap: "6px",
      justifyContent: "center",
      padding: "6px",
      font: "14px sans-serif",
      color: "#fff",
      background: "rgba(0, 0, 0, 0.5)",
      zIndex: "11",
    });
    const button = (label: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement("button");
      b.textContent = label;
      Object.assign(b.style, { font: "inherit", padding: "8px 10px", minWidth: "44px" });
      b.addEventListener("click", onClick);
      bar.append(b);
      return b;
    };
    const change = (factor: number): void => {
      this.ramping = false;
      this.target = Math.max(0, Math.min(MAX_ENEMIES, Math.round((this.target * factor) / 50) * 50));
    };
    button("−", () => change(0.8));
    this.countLabel.style.alignSelf = "center";
    bar.append(this.countLabel);
    button("+", () => change(1.25));
    button("shadow", () => {
      this.shadows = !this.shadows;
      release(this.atlas.image);
      this.atlas = bakeAtlas(this.shadows);
    });
    button("fx", () => {
      this.fx = !this.fx;
    });
    button("add", () => {
      this.lighter = !this.lighter;
    });
    const lightButton = button(`light: ${this.lightMode}`, () => {
      const next = (LIGHT_MODES.indexOf(this.lightMode) + 1) % LIGHT_MODES.length;
      this.lightMode = LIGHT_MODES[next] ?? "off";
      lightButton.textContent = `light: ${this.lightMode}`;
    });
    button("ramp", () => {
      this.ramping = true;
      this.rampResult = "";
      this.rampBaseline = 0;
      this.rampBest = 0;
      this.rampFails = 0;
      this.rampIntervals = [];
      this.rampWindowStart = -1;
      this.target = 100;
    });
    document.body.append(bar);
  }
}

export function runStress(display: Display, params: URLSearchParams): void {
  new Stress(display, params);
}
