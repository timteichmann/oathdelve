// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The mission scene: shows the simulation of a dig mission through a
// pannable, zoomable camera. The simulation runs at a fixed step; the
// scene draws terrain, cracks, the camp, dwarves and enemies (depth
// sorted and interpolated), bolts, then the light, and last whatever must
// stay visible in the dark.
//
// The HUD sits on stone tablets on top; its speed button runs several
// simulation steps per fixed step (the simulation itself is unchanged).
// With ?dig in the URL, a tap that misses it digs the tapped rock open (a
// debug aid).

import type { SoundId } from "../../art/sounds.ts";
import type { AudioEngine } from "../../engine/audio.ts";
import { bake } from "../../engine/bake.ts";
import { Camera } from "../../engine/camera.ts";
import type { PixelFont } from "../../engine/font.ts";
import { measure, perf } from "../../engine/perf.ts";
import type { Scene } from "../../engine/scenes.ts";
import { FLASH, FLIP, SpriteSheet } from "../../engine/sprites.ts";
import { ATTACK_FRAME, BEETLE_LOOKS, beetleName, CREATURES, GLOW_CENTRE, GOBLIN_LOOKS, goblinName } from "../../art/creatures.ts";
import { dwarfSheet, randomLook } from "../../art/dwarves.ts";
import { Rng } from "../../engine/rng.ts";
import { TerrainCell, TILE_PX } from "../../art/terrain.ts";
import { DwarfState } from "../../sim/dwarves.ts";
import { offerOaths } from "../../sim/oaths.ts";
import { hitPoints, Tile } from "../../sim/tilemap.ts";
import { MAP_HEIGHT, MAP_WIDTH, type MissionSetup, startMission } from "../../sim/setup.ts";
import type { GameMenu } from "../ui/menu.ts";
import type { Panels } from "../ui/panels.ts";
import { Hud, nextSpeed, SPEEDS } from "./hud.ts";
import { Lighting } from "./lighting.ts";
import { MissionSounds, STRIKE, SWING } from "./sounds.ts";
import { TerrainRenderer } from "./terrain.ts";

/** Tapping rock digs it open (?dig in the URL): a debug aid. */
const DEBUG_DIG = typeof location !== "undefined" && new URLSearchParams(location.search).has("dig");
/** Steps a bolt takes to fly, and a hit flash lasts. */
const BOLT_STEPS = 8;
const FLASH_STEPS = 6;
/** Most simulation steps per drawn frame: twice the fastest speed. */
const MAX_STEPS_PER_FRAME = 2 * Math.max(...SPEEDS);

/** The shaft with the ballista over it. */
function bakeCamp(): ImageBitmap {
  return bake(28, 28, (ctx) => {
    const r = (x: number, y: number, w: number, h: number, c: string): void => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    // Shaft in a wooden frame.
    r(0, 6, 28, 20, "#5e4524");
    r(1, 7, 26, 18, "#8a6a3a");
    r(4, 10, 20, 13, "#0b0810");
    r(4, 10, 20, 2, "#1a1418");
    // Ballista: a post, a bow and a loaded bolt.
    r(12, 4, 4, 12, "#5e4524");
    r(13, 4, 2, 11, "#8a6a3a");
    r(4, 2, 20, 2, "#5e4524");
    r(5, 1, 18, 1, "#b08850");
    r(3, 3, 2, 3, "#5e4524");
    r(23, 3, 2, 3, "#5e4524");
    r(13, 0, 2, 6, "#c9ccd4");
  });
}

function bakeBolt(): ImageBitmap {
  return bake(3, 3, (ctx) => {
    ctx.fillStyle = "#fff1a8";
    ctx.fillRect(1, 0, 1, 3);
    ctx.fillRect(0, 1, 3, 1);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(1, 1, 1, 1);
  });
}

/** What a mission brings back to the town. */
export interface MissionResult {
  readonly succeeded: boolean;
  readonly payout: Int32Array;
  readonly scrolls: number;
}

export function missionScene(
  setup: MissionSetup,
  view: { readonly width: number; readonly height: number },
  ui: { readonly font: PixelFont; readonly panels: Panels; readonly menu: GameMenu; readonly audio: AudioEngine<SoundId> },
  onEnd: (result: MissionResult) => void,
): Scene {
  const { world, layout } = startMission(setup);
  offerOaths(world);

  const camera = new Camera(MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, view.width, view.height, 1, 4);
  camera.centreOn((layout.campX + 0.5) * TILE_PX, (layout.campY + 0.5) * TILE_PX);

  // The camp's ground is swept clean.
  const terrain = new TerrainRenderer(world.map, (x, y) => Math.abs(x - world.campX) <= 2 && Math.abs(y - world.campY) <= 2);
  const lighting = new Lighting(world.map);
  const sprites = new SpriteSheet(CREATURES);
  // Sprite ids of each kind's looks, picked by an enemy's serial number.
  const enemyLooks = [
    Array.from({ length: GOBLIN_LOOKS }, (_, k) => sprites.id(goblinName(k))),
    Array.from({ length: BEETLE_LOOKS }, (_, k) => sprites.id(beetleName(k))),
  ];
  const enemyGlow = [sprites.id("goblinGlow"), sprites.id("beetleGlow")];
  // A soft halo around glowing eyes, warm for goblins, cold for beetles.
  const halo = (colour: string): ImageBitmap =>
    bake(11, 7, (ctx) => {
      const g = ctx.createRadialGradient(5.5, 3.5, 0, 5.5, 3.5, 5.5);
      g.addColorStop(0, colour);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.setTransform(1, 0, 0, 7 / 11, 0, 0);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 11, 11);
    });
  const halos = [halo("rgba(255, 170, 60, 0.45)"), halo("rgba(90, 240, 200, 0.4)")];
  /** Frame and facing of enemy i: walking, or attacking the camp. */
  const enemyFrame = (i: number): number => {
    const attack = enemies.attack[i] ?? 0;
    if (attack > 0) return ATTACK_FRAME + (attack < 10 ? 1 : 0);
    return ((world.step + (enemies.serial[i] ?? 0) * 7) >> 3) & 3;
  };
  const enemyFlip = (i: number, x: number): number => {
    if ((enemies.attack[i] ?? 0) > 0) return world.campX + 0.5 < x ? FLIP : 0;
    return (enemies.vx[i] ?? 0) < 0 ? FLIP : 0;
  };
  // Every dwarf looks different; looks follow from the mission's seed.
  const dwarfSheets: SpriteSheet[] = [];
  const dwarfLook = (i: number): SpriteSheet => {
    let sheet = dwarfSheets[i];
    if (!sheet) {
      const look = randomLook(new Rng(Math.imul(setup.seed + 1, 2654435761) ^ Math.imul(i + 1, 40503)));
      sheet = new SpriteSheet(dwarfSheet(look));
      dwarfSheets[i] = sheet;
    }
    return sheet;
  };
  const anim = { idle: 0, walk: 0, carry: 0, mine: 0 };
  {
    const sample = dwarfLook(0);
    for (const name of Object.keys(anim) as (keyof typeof anim)[]) anim[name] = sample.id(name);
  }
  const hud = new Hud(ui.font, ui.panels);
  const camp = bakeCamp();
  const bolt = bakeBolt();
  const { audio } = ui;
  audio.ambience("amb.mine");
  const sounds = new MissionSounds(world, camera, audio);

  let ended = false;
  /** Simulation steps per fixed step of the loop (the speed button). */
  let speed = 1;
  /** Steps run since the last frame, capped so a slow frame can't snowball. */
  let stepsThisFrame = 0;
  const tap = (x: number, y: number): void => {
    if (ui.menu.tap(x, y)) return;
    const action = hud.tap(world, x, y, performance.now());
    if (action === "recall") world.enqueue({ kind: "recall" });
    if (action === "arm") audio.play("mission.recallArm");
    if (action === "speed") {
      speed = nextSpeed(speed);
      audio.play("ui.tap");
    }
    if (typeof action === "object" && "choose" in action) {
      world.enqueue({ kind: "choose", option: action.choose });
      audio.play("mission.choose");
    }
    if (typeof action === "object" && "swear" in action) {
      world.enqueue({ kind: "swear", option: action.swear });
      audio.play("mission.swear");
    }
    if (action === "again" && !ended) {
      ended = true;
      audio.play("ui.tap");
      onEnd({ succeeded: world.status === "succeeded", payout: world.payout(), scrolls: world.scrollsEarned() });
    }
    if (action !== undefined) return;
    // Debug aid: dig open the tapped rock.
    if (DEBUG_DIG) {
      const tx = Math.floor(camera.worldX(x) / TILE_PX);
      const ty = Math.floor(camera.worldY(y) / TILE_PX);
      world.enqueue({ kind: "dig", x: tx, y: ty });
    }
  };

  // Depth sort: one bucket per screen row, entries are enemies (0..) and
  // dwarves (offset by the enemy capacity). Reused every frame.
  const { enemies, dwarves } = world;
  const DWARF_OFFSET = enemies.capacity;
  let bucketHead = new Int32Array(0);
  const bucketNext = new Int32Array(enemies.capacity + dwarves.capacity);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

  const render = (ctx: CanvasRenderingContext2D, width: number, height: number, alpha: number): void => {
    stepsThisFrame = 0;
    const zoom = camera.zoom;
    const step = world.step;
    ctx.fillStyle = "#0b0810";
    ctx.fillRect(0, 0, width, height);
    terrain.update();
    const rebakes = terrain.draw(ctx, camera);

    // Cracks in the rock the dwarves are working on.
    for (let i = 0; i < dwarves.count; i++) {
      const target = dwarves.target[i] ?? -1;
      if (dwarves.state[i] !== DwarfState.Mine || target < 0) continue;
      const full = hitPoints(world.map.kind[target] ?? 0);
      const left = (world.map.hp[target] ?? 0) / (full || 1);
      if (left > 0.75) continue;
      const stage = left > 0.5 ? 0 : left > 0.25 ? 1 : 2;
      const tx = target % world.map.width;
      terrain.drawCell(ctx, camera, TerrainCell.Crack + stage, tx, (target - tx) / world.map.width);
    }

    const campPx = (world.campX + 0.5) * TILE_PX;
    const campPy = (world.campY + 0.5) * TILE_PX;
    ctx.drawImage(camp, camera.screenX(campPx - 14), camera.screenY(campPy - 16), 28 * zoom, 28 * zoom);

    const rows = height + 64;
    if (bucketHead.length < rows) bucketHead = new Int32Array(rows);
    bucketHead.fill(-1, 0, rows);
    const bucket = (entry: number, worldY: number): void => {
      const row = camera.screenY(worldY * TILE_PX) + 32;
      if (row < 0 || row >= rows) return;
      bucketNext[entry] = bucketHead[row] ?? -1;
      bucketHead[row] = entry;
    };
    for (let i = 0; i < enemies.count; i++) bucket(i, lerp(enemies.prevY[i] ?? 0, enemies.y[i] ?? 0, alpha));
    for (let i = 0; i < dwarves.count; i++) bucket(DWARF_OFFSET + i, lerp(dwarves.prevY[i] ?? 0, dwarves.y[i] ?? 0, alpha));
    for (let row = 0; row < rows; row++) {
      for (let e = bucketHead[row] ?? -1; e >= 0; e = bucketNext[e] ?? -1) {
        const sy = row - 32;
        if (e < DWARF_OFFSET) {
          const x = lerp(enemies.prevX[e] ?? 0, enemies.x[e] ?? 0, alpha);
          const flash = step - (enemies.hitStep[e] ?? -100) < FLASH_STEPS ? FLASH : 0;
          const looks = enemyLooks[enemies.kind[e] ?? 0] ?? [];
          const look = looks[((Math.imul(enemies.serial[e] ?? 0, 2654435761) >>> 8) % looks.length)] ?? 0;
          sprites.draw(ctx, look, enemyFrame(e), enemyFlip(e, x) | flash, camera.screenX(x * TILE_PX), sy, zoom);
        } else {
          const i = e - DWARF_OFFSET;
          const x = lerp(dwarves.prevX[i] ?? 0, dwarves.x[i] ?? 0, alpha);
          const sx = camera.screenX(x * TILE_PX);
          const sheet = dwarfLook(i);
          const moving = dwarves.x[i] !== dwarves.prevX[i] || dwarves.y[i] !== dwarves.prevY[i];
          const target = dwarves.target[i] ?? -1;
          if (dwarves.state[i] === DwarfState.Mine && target >= 0) {
            // Face the rock and swing in time with the pick's sound.
            const tx = (target % world.map.width) + 0.5;
            const flip = Math.abs(tx - x) > 0.3 ? (tx < x ? FLIP : 0) : (dwarves.vx[i] ?? 0) < 0 ? FLIP : 0;
            const phase = (step + i * 5) % SWING;
            const frame = phase >= STRIKE && phase < STRIKE + 6 ? 2 : phase >= STRIKE - 2 && phase < STRIKE ? 1 : 0;
            sheet.draw(ctx, anim.mine, frame, flip, sx, sy, zoom);
          } else {
            const flip = (dwarves.vx[i] ?? 0) < 0 ? FLIP : 0;
            const carrying = (dwarves.bagCount[i] ?? 0) > 0;
            if (moving) sheet.draw(ctx, carrying ? anim.carry : anim.walk, ((step + i * 5) >> 3) & 3, flip, sx, sy, zoom);
            else sheet.draw(ctx, anim.idle, (step + i * 37) % 200 < 7 ? 1 : 0, flip, sx, sy, zoom);
          }
        }
      }
    }

    // Bolts in flight from the ballista to their targets.
    const { defense } = world;
    for (let s = 0; s < defense.shotStep.length; s++) {
      const age = step - (defense.shotStep[s] ?? -1000) + alpha;
      if (age < 0 || age > BOLT_STEPS) continue;
      const t = age / BOLT_STEPS;
      const bx = lerp((defense.shotFromX[s] ?? 0) * TILE_PX, (defense.shotX[s] ?? 0) * TILE_PX, t);
      const by = lerp((defense.shotFromY[s] ?? 0) * TILE_PX - 12, (defense.shotY[s] ?? 0) * TILE_PX - 5, t);
      ctx.drawImage(bolt, camera.screenX(bx) - zoom, camera.screenY(by) - zoom, 3 * zoom, 3 * zoom);
    }

    // Light: the camp fire and every dwarf's torch.
    measure("light", () => {
      lighting.clear();
      lighting.add(world.campX + 0.5, world.campY + 0.5, 7, 1, false);
      lighting.add(world.campX + 0.5, world.campY - 0.3, 2, 0.5);
      // Sealed vaults glow faintly through the dark: something to dig for.
      for (const v of world.vaults) {
        if (world.map.kind[v] !== Tile.Vault) continue;
        const vx = v % world.map.width;
        lighting.add(vx + 0.5, (v - vx) / world.map.width + 0.4, 2.5, 0.7);
      }
      for (let i = 0; i < dwarves.count; i++) {
        const x = lerp(dwarves.prevX[i] ?? 0, dwarves.x[i] ?? 0, alpha);
        const y = lerp(dwarves.prevY[i] ?? 0, dwarves.y[i] ?? 0, alpha);
        lighting.add(x, y - 0.3, 4, 0.8, false);
      }
      // Glowing mushrooms and crystals light a little round themselves.
      terrain.glowsInView(camera, (tx, ty) => lighting.add(tx + 0.5, ty + 0.6, 2, 0.4, false));
      lighting.draw(ctx, camera);
    });

    // Glowing clutter and vault runes shine through the dark, pulsing gently.
    ctx.globalCompositeOperation = "lighter";
    const now = performance.now() / 1000;
    terrain.glowsInView(camera, (tx, ty, kind) => {
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(now * 1.7 + tx * 1.3 + ty * 0.7);
      terrain.drawCell(ctx, camera, TerrainCell.DecorGlow + kind, tx, ty);
    });
    for (const v of world.vaults) {
      if (world.map.kind[v] !== Tile.Vault) continue;
      const vx = v % world.map.width;
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(now * 2.3 + vx);
      terrain.drawCell(ctx, camera, TerrainCell.VaultGlow, vx, (v - vx) / world.map.width);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // Eyes and shell spots glow, so enemies can be seen in the dark.
    // Goblins blink now and then.
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < enemies.count; i++) {
      const kind = enemies.kind[i] ?? 0;
      if (kind === 0 && (step + (enemies.serial[i] ?? 0) * 53) % 240 < 6) continue;
      const x = lerp(enemies.prevX[i] ?? 0, enemies.x[i] ?? 0, alpha);
      const y = lerp(enemies.prevY[i] ?? 0, enemies.y[i] ?? 0, alpha);
      const flip = enemyFlip(i, x);
      const sx = camera.screenX(x * TILE_PX);
      const sy = camera.screenY(y * TILE_PX);
      const [gx, gy] = GLOW_CENTRE[kind] ?? [0, 0];
      const image = halos[kind] ?? halos[0];
      if (image) ctx.drawImage(image, sx + (flip ? -gx : gx) * zoom - 5.5 * zoom, sy + gy * zoom - 3.5 * zoom, 11 * zoom, 7 * zoom);
      sprites.draw(ctx, enemyGlow[kind] ?? 0, enemyFrame(i), flip, sx, sy, zoom);
    }
    ctx.globalCompositeOperation = "source-over";

    hud.draw(ctx, world, width, height, performance.now(), speed);
    ui.menu.draw(ctx, width, height);

    if (perf) {
      const s = world.stock;
      perf.set("mission", `${world.status}, camp ${world.campHp}/${world.campMaxHp}, ${(step / 60).toFixed(0)} s`);
      perf.set("threat", `${world.threat.toFixed(0)}, wave ${world.wave}, next at ${world.nextWaveThreat}`);
      perf.set("level", `${world.level} (xp ${world.xp}, ${world.pendingLevelUps} choices pending)`);
      perf.set("stock", `stone ${s[0]} coal ${s[1]} iron ${s[2]} gold ${s[3]} gems ${s[4]} trophies ${s[5]}`);
      perf.set("units", `enemies ${enemies.count}, kills ${world.kills}, mined ${world.minedTiles}`);
      perf.set("zoom", `${zoom}x`);
      if (rebakes > 0) perf.set("chunk rebakes", rebakes);
    }
  };

  (window as unknown as { __mission: unknown }).__mission = { world, camera, speed: () => speed };
  return {
    // The mission waits while the menu is open.
    update: () => {
      if (ui.menu.isOpen) return;
      for (let k = 0; k < speed && stepsThisFrame < MAX_STEPS_PER_FRAME; k++, stepsThisFrame++) {
        world.update();
        sounds.afterStep();
      }
    },
    render,
    tap,
    pan: (dx, dy) => camera.panBy(dx, dy),
    pinch: (zoom, x, y) => camera.zoomAt(zoom, x, y),
    zoomStep: (direction, x, y) => camera.zoomAt(camera.zoom + direction, x, y),
    zoom: () => camera.zoom,
    resize: (width, height) => camera.resize(width, height),
  };
}
