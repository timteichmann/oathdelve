// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The dive scene: the player steers the band through the mine while the
// camera follows its leader. The simulation runs at a fixed step; the
// scene draws terrain, cracks, the shaft, the band and the deep's
// creatures (depth sorted and interpolated), swings and bolts, then the
// light, and last whatever must stay visible in the dark: eyes, the
// band's health and the thumb stick.
//
// The HUD sits on stone tablets on top; its speed button runs several
// simulation steps per fixed step (the simulation itself is unchanged).
// With ?dig in the URL, a tap digs the tapped rock open (a debug aid).

import type { SoundId } from "../../art/sounds.ts";
import type { DiveFinds } from "../../core/ledger.ts";
import type { AudioEngine } from "../../engine/audio.ts";
import { bake, BakedLayer } from "../../engine/bake.ts";
import { Camera } from "../../engine/camera.ts";
import { attachControls, browserPads, Controls, STICK_RADIUS } from "../../engine/controls.ts";
import type { PixelFont } from "../../engine/font.ts";
import { measure, perf } from "../../engine/perf.ts";
import type { Scene } from "../../engine/scenes.ts";
import { FLASH, FLIP, SpriteSheet } from "../../engine/sprites.ts";
import { bakeCamp, bakeFire, FIRE_AT, FIRE_FRAMES } from "../../art/camp.ts";
import { ATTACK_FRAME, CREATURES, ENEMY_ART, enemyName, GLOW_CENTRE } from "../../art/creatures.ts";
import { dwarfSheet, HATS, randomLook } from "../../art/dwarves.ts";
import { bakeMarkers, Marker, MARKER_SIZE } from "../../art/markers.ts";
import { Rng } from "../../engine/rng.ts";
import { TerrainCell, TILE_PX } from "../../art/terrain.ts";
import { alive } from "../../sim/band.ts";
import { Enemy } from "../../sim/enemies.ts";
import { SimEvent } from "../../sim/events.ts";
import { offerOaths } from "../../sim/oaths.ts";
import { MAP_HEIGHT, MAP_WIDTH, type MissionSetup, startMission } from "../../sim/setup.ts";
import { hitPoints, Tile } from "../../sim/tilemap.ts";
import { UPGRADES } from "../../sim/upgrades.ts";
import { isMelee, WEAPONS } from "../../sim/weapons.ts";
import { payoutMultiplier } from "../../sim/world.ts";
import { type StringKey, t } from "../../lang/index.ts";
import { Particles } from "../../fx/particles.ts";
import type { GameMenu } from "../ui/menu.ts";
import { MENU_BUTTON, MENU_RESERVE } from "../ui/menu.ts";
import type { Panels } from "../ui/panels.ts";
import { MineCritters } from "./critters.ts";
import { MissionEffects } from "./effects.ts";
import { Hud, nextSpeed, roman, SPEEDS } from "./hud.ts";
import { Lighting, LightTint } from "./lighting.ts";
import { MissionSounds, STRIKE, SWING } from "./sounds.ts";
import { TerrainRenderer } from "./terrain.ts";

/** Tapping rock digs it open (?dig in the URL): a debug aid. */
const DEBUG_DIG = typeof location !== "undefined" && new URLSearchParams(location.search).has("dig");
/** Steps a bolt takes to fly, a hit flash lasts, and a swing's arc shows. */
const BOLT_STEPS = 8;
const FLASH_STEPS = 6;
const SWING_STEPS = 10;
/** How far above a dwarf's feet its marker floats (pixels): just over the tallest hat. */
const MARKER_ABOVE = 31;
/** Half the width of a dwarf and of an enemy as drawn (pixels), for rock standing in front of them. */
const DWARF_HALF = 11;
const ENEMY_HALF = 9;
/** Most simulation steps per drawn frame: twice the fastest speed. */
const MAX_STEPS_PER_FRAME = 2 * Math.max(...SPEEDS);
/** The zoom a dive starts at, and how quickly the camera catches up with the leader (share per frame). */
const START_ZOOM = 1.5;
/** How much one wheel notch or key press zooms (factor). */
const ZOOM_STEP = 1.15;
const FOLLOW = 0.18;

/** What a dive brings back to the town. */
export interface MissionResult {
  readonly outcome: "won" | "retreated" | "failed";
  readonly payout: Int32Array;
  readonly scrolls: number;
  /** How many of the crew were in the band (the leader and those who joined); which of them fell, and what each dug and killed. */
  readonly joined: number;
  readonly fallen: readonly number[];
  readonly units: readonly number[];
  readonly kills: readonly number[];
  /** What the dive met, for the ledger. */
  readonly finds: DiveFinds;
}

export function missionScene(
  setup: MissionSetup,
  view: { readonly width: number; readonly height: number },
  ui: { readonly font: PixelFont; readonly panels: Panels; readonly menu: GameMenu; readonly audio: AudioEngine<SoundId> },
  onEnd: (result: MissionResult) => void,
): Scene {
  const { world, layout } = startMission(setup);
  offerOaths(world);
  const { enemies, band } = world;

  // Free zoom: anywhere between whole and four times.
  const camera = new Camera(MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, view.width, view.height, 1, 4, true);
  camera.zoom = START_ZOOM;
  camera.centreOn((layout.campX + 0.5) * TILE_PX, (layout.campY + 0.5) * TILE_PX);

  // The ground round the shaft is swept clean.
  const terrain = new TerrainRenderer(world.map, (x, y) => Math.abs(x - world.campX) <= 2 && Math.abs(y - world.campY) <= 2, world.biome, world.wet);
  const lighting = new Lighting(world.map);
  const sprites = new SpriteSheet(CREATURES);
  // Sprite ids of each kind's looks, picked by an enemy's serial number.
  const enemyLooks = ENEMY_ART.map((art, kind) => Array.from({ length: art.looks }, (_, k) => sprites.id(enemyName(kind, k))));
  const enemyGlow = ENEMY_ART.map((art) => sprites.id(`${art.prefix}Glow`));
  /** Kinds whose eyes blink now and then (the goblins'). */
  const blinks = (kind: number): boolean => kind === Enemy.Goblin || kind === Enemy.Sapper || kind === Enemy.Cutpurse;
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
  const halos = [
    halo("rgba(255, 170, 60, 0.45)"),
    halo("rgba(90, 240, 200, 0.4)"),
    halo("rgba(255, 70, 60, 0.45)"),
    halo("rgba(90, 240, 200, 0.4)"),
    halo("rgba(255, 140, 40, 0.5)"),
    halo("rgba(255, 170, 60, 0.45)"),
  ];
  /** Frame and facing of enemy i: walking, or striking a dwarf. */
  const enemyFrame = (i: number): number => {
    const attack = enemies.attack[i] ?? 0;
    if (attack > 0) return ATTACK_FRAME + (attack < 10 ? 1 : 0);
    return ((world.step + (enemies.serial[i] ?? 0) * 7) >> 3) & 3;
  };
  const enemyFlip = (i: number): number => ((enemies.vx[i] ?? 0) < 0 ? FLIP : 0);
  // Every dwarf looks different: a named dwarf of the roster always the same, hired hands by the mine's seed.
  const dwarfSheets: SpriteSheet[] = [];
  /** Whether each dwarf wears a helmet with a candle. */
  const candles: boolean[] = [];
  const dwarfLook = (i: number): SpriteSheet => {
    let sheet = dwarfSheets[i];
    if (!sheet) {
      const own = setup.crew?.[i]?.look;
      const look = randomLook(new Rng(own ?? Math.imul(setup.seed + 1, 2654435761) ^ Math.imul(i + 1, 40503)));
      sheet = new SpriteSheet(dwarfSheet(look));
      dwarfSheets[i] = sheet;
      candles[i] = HATS[look.hat] === "candle";
    }
    return sheet;
  };
  const anim = { idle: 0, walk: 0, carry: 0, mine: 0 };
  {
    const sample = dwarfLook(0);
    for (const name of Object.keys(anim) as (keyof typeof anim)[]) anim[name] = sample.id(name);
  }
  const hud = new Hud(ui.font, ui.panels);
  hud.names = (setup.crew ?? []).map((c) => c.name ?? "");
  hud.modifier = setup.modifier;
  const { audio } = ui;

  /** Big moments become banners: the fallen and the joined, lairs, the Heartstone, danger tiers, keystones. */
  let tier = 0;
  let picks = 0;
  const moments = (): void => {
    const { events } = world;
    for (let k = 0; k < events.count; k++) {
      const kind = events.kind[k];
      const name = hud.names[events.arg[k] ?? -1];
      if (kind === SimEvent.DwarfFell) hud.banner(name ? t("banner.fell", { name }) : t("banner.handFell"), "danger");
      else if (kind === SimEvent.Joined) hud.banner(name ? t("banner.joined", { name }) : t("banner.handJoined"));
      else if (kind === SimEvent.DeepWakes) hud.banner(t("banner.heart"));
      else if (kind === SimEvent.LairBreached) {
        hud.banner(t("banner.lair"), "danger");
        audio.play("mission.omen");
      } else if (kind === SimEvent.LairCleared) hud.banner(t("banner.cleared"));
    }
    if (world.tier > tier) hud.banner(t("banner.tier", { tier: roman(world.tier), bonus: payoutMultiplier(world.tier) }), "text");
    tier = world.tier;
    for (; picks < world.picks.length; picks++) {
      const card = UPGRADES[world.picks[picks] ?? 0];
      if (card?.keystone) hud.banner(t("banner.keystone", { name: t(`upgrade.${card.id}.name` as StringKey) }));
    }
  };

  const camp = bakeCamp();
  const fire = bakeFire();
  const markers = bakeMarkers();
  audio.ambience("amb.mine");
  const sounds = new MissionSounds(world, camera, audio);
  const particles = new Particles();
  const effects = new MissionEffects(world, particles);
  const critters = new MineCritters(world);
  const vignette = new BakedLayer();
  const controls = new Controls(browserPads());
  const detach = attachControls(controls);

  let ended = false;
  /** Simulation steps per fixed step of the loop (the speed button). */
  let speed = 1;
  /** Steps run since the last frame, capped so a slow frame can't snowball. */
  let stepsThisFrame = 0;
  /** The direction last sent to the simulation (-64..64 each way). */
  let sentX = 0;
  let sentY = 0;

  const tap = (x: number, y: number): void => {
    if (ui.menu.tap(x, y)) return;
    const action = hud.tap(world, x, y, performance.now());
    if (action === "leave") world.enqueue({ kind: "leave" });
    if (action === "arm") audio.play("mission.recallArm");
    if (action === "denied") audio.play("ui.denied");
    if (action === "speed") {
      speed = nextSpeed(speed);
      audio.play("ui.tap");
    }
    if (typeof action === "object" && "weapon" in action) {
      hud.weapon = action.weapon;
      audio.play("ui.tap");
    }
    if (typeof action === "object" && "muster" in action) {
      world.enqueue({ kind: "muster", boon: action.muster, weapon: hud.weapon ?? world.weapons[0] ?? "axe" });
      audio.play("mission.choose");
    }
    if (typeof action === "object" && "choose" in action) {
      world.enqueue({ kind: "choose", option: action.choose });
      audio.play("mission.choose");
    }
    if (typeof action === "object" && "decide" in action) {
      world.enqueue({ kind: "decide", option: action.decide });
      audio.play("mission.choose");
    }
    if (typeof action === "object" && "swear" in action) {
      world.enqueue({ kind: "swear", option: action.swear });
      audio.play("mission.swear");
    }
    if (action === "again" && !ended) {
      ended = true;
      audio.play("ui.tap");
      const outcome = world.status === "won" || world.status === "retreated" ? world.status : "failed";
      const n = band.count;
      onEnd({
        outcome,
        payout: world.payout(),
        scrolls: world.scrollsEarned(),
        joined: n,
        fallen: world.fallen.slice(),
        units: Array.from(band.units.subarray(0, n)),
        kills: Array.from(band.kills.subarray(0, n)),
        finds: { kinds: world.metKinds, incidents: world.seen.slice(), cards: [...new Set(world.picks)] },
      });
    }
    if (action !== undefined) return;
    if (DEBUG_DIG) world.enqueue({ kind: "dig", x: Math.floor(camera.worldX(x) / TILE_PX), y: Math.floor(camera.worldY(y) / TILE_PX) });
  };

  /** A thumb on the mine steers (not on the HUD, the menu button, or while a screen is up). */
  const sticks = (x: number, y: number): boolean => {
    if (ui.menu.isOpen || world.over || hud.covers(world, x, y)) return false;
    return !(x >= camera.viewWidth - MENU_RESERVE && y <= 2 * MENU_BUTTON + 6);
  };
  const stick = (phase: "start" | "move" | "end", x: number, y: number): void => {
    if (phase === "start") controls.stick.start(x, y);
    else if (phase === "move") controls.stick.move(x, y);
    else controls.stick.end();
  };

  /** Sends where the player points, when it changed. */
  const steer = (): void => {
    const d = ui.menu.isOpen ? { x: 0, y: 0 } : controls.direction();
    const x = Math.round(d.x * 64);
    const y = Math.round(d.y * 64);
    if (x === sentX && y === sentY) return;
    sentX = x;
    sentY = y;
    world.enqueue({ kind: "move", x, y });
  };

  // Depth sort: one bucket per screen row; entries are enemies (0..), the
  // band (offset by the enemy capacity), lost dwarves, the shaft's parts and its fire.
  const DWARF_OFFSET = enemies.capacity;
  const LOST_OFFSET = DWARF_OFFSET + band.capacity;
  const PROP_OFFSET = LOST_OFFSET + 8;
  const PROP_FIRE = camp.parts.length;
  const bucketNext = new Int32Array(PROP_OFFSET + PROP_FIRE + 1);
  let bucketHead = new Int32Array(0);
  const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
  /** Glowing hazards in view this frame: tile x, tile y and glow cell, three numbers each. */
  const GLOW_MAX = 256;
  const glows = new Int32Array(GLOW_MAX * 3);
  let glowCount = 0;

  /** Whether a dwarf is digging tile index `target` (so it shows cracks). */
  const diggingAt = (target: number): boolean => {
    for (let i = 0; i < band.count; i++) if (band.digging[i] === target) return true;
    return false;
  };

  /** Whether enemy i's glowing eyes, at (ex, ey) pixels, are hidden behind rock or someone in front (its feet at row y, tiles). */
  const eyesHidden = (i: number, ex: number, ey: number, y: number): boolean => {
    const { map } = world;
    const tx = Math.floor(ex / TILE_PX);
    const ty = Math.floor(ey / TILE_PX);
    if (ty >= Math.floor(y) && map.inside(tx, ty) && !map.isOpen(tx, ty)) return true;
    for (let j = 0; j < band.count; j++) {
      if (!alive(world, j)) continue;
      const dy = (band.y[j] ?? 0) - y;
      if (dy <= 0 || dy > 1.3) continue;
      const foot = (band.y[j] ?? 0) * TILE_PX;
      if (Math.abs((band.x[j] ?? 0) * TILE_PX - ex) < 6 && ey > foot - 20 && ey < foot) return true;
    }
    // Others of the horde in front (skipped in a very big crowd, where it hardly shows).
    if (enemies.count > 300) return false;
    for (let j = 0; j < enemies.count; j++) {
      const dy = (enemies.y[j] ?? 0) - y;
      if (j === i || dy <= 0 || dy > 1 || enemies.digging[j] === 1) continue;
      const foot = (enemies.y[j] ?? 0) * TILE_PX;
      if (Math.abs((enemies.x[j] ?? 0) * TILE_PX - ex) < 5 && ey > foot - 13 && ey < foot) return true;
    }
    return false;
  };

  /** The camera's aim (world pixels of the view's top-left), eased toward the leader. */
  let followX = camera.x;
  let followY = camera.y;
  let following = false;

  /** Cracks over rock tile (tx, ty) if it has been worn down. */
  let drawCrack = (_tx: number, _ty: number): void => {};
  /** The glow of a hazard, vault, nest or the Heartstone at rock tile (tx, ty), additively; nothing for other tiles. */
  let drawGlow = (_tx: number, _ty: number, _now: number): void => {};

  const render = (ctx: CanvasRenderingContext2D, width: number, height: number, alpha: number): void => {
    stepsThisFrame = 0;
    const lead = world.leader;
    // Follow the leader.
    if (lead >= 0) {
      const lx = lerp(band.prevX[lead] ?? 0, band.x[lead] ?? 0, alpha) * TILE_PX;
      const ly = lerp(band.prevY[lead] ?? 0, band.y[lead] ?? 0, alpha) * TILE_PX - 8;
      const tx = lx - camera.viewWidth / camera.zoom / 2;
      const ty = ly - camera.viewHeight / camera.zoom / 2;
      if (!following) {
        followX = tx;
        followY = ty;
        following = true;
      }
      followX += (tx - followX) * FOLLOW;
      followY += (ty - followY) * FOLLOW;
      camera.x = followX;
      camera.y = followY;
      camera.clamp();
    }
    drawCrack = (tx, ty) => {
      const target = world.map.index(tx, ty);
      const full = hitPoints(world.map.kind[target] ?? 0);
      const left = (world.map.hp[target] ?? 0) / (full || 1);
      if (left > 0.75) return;
      const stage = left > 0.5 ? 0 : left > 0.25 ? 1 : 2;
      terrain.drawCell(ctx, camera, TerrainCell.Crack + stage, tx, ty);
    };
    drawGlow = (tx, ty, now) => {
      const { map } = world;
      const kind = map.kind[map.index(tx, ty)];
      if (kind === Tile.Spore || kind === Tile.Ember) {
        if (!map.isOpen(tx - 1, ty) && !map.isOpen(tx + 1, ty) && !map.isOpen(tx, ty - 1) && !map.isOpen(tx, ty + 1)) return;
        const ember = kind === Tile.Ember;
        ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now * (ember ? 3.1 : 1.3) + tx * 0.9 + ty * 1.7);
        terrain.drawCell(ctx, camera, ember ? TerrainCell.EmberGlow : TerrainCell.SporeGlow, tx, ty);
      } else if (kind === Tile.Vault) {
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(now * 2.3 + tx);
        terrain.drawCell(ctx, camera, TerrainCell.VaultGlow, tx, ty);
      } else if (kind === Tile.Nest) {
        // Eggs glimmer, slowly, out of step with each other's nests.
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(now * 1.6 + tx * 2.3 + ty);
        terrain.drawCell(ctx, camera, TerrainCell.NestGlow, tx, ty);
      } else if (kind === Tile.Heartstone) {
        // A slow heartbeat: two quick pulses, then rest (quicker while it is struck).
        const beat = (now * (world.heartStruck >= 0 && world.step - world.heartStruck < 60 ? 2.5 : 1.1)) % 1;
        ctx.globalAlpha = 0.45 + 0.55 * Math.max(0, 1 - Math.abs(beat - 0.1) * 8, 1 - Math.abs(beat - 0.3) * 8);
        terrain.drawCell(ctx, camera, TerrainCell.HeartGlow, tx, ty);
      }
    };
    /** Draws the rock again in front of a walker standing at (x, y) tiles, half `half` pixels wide. */
    const rockInFront = (x: number, y: number, half: number): void => {
      const footPx = y * TILE_PX;
      const row = Math.floor(y);
      const last = Math.floor((footPx + 2) / TILE_PX);
      const x0 = Math.floor((x * TILE_PX - half) / TILE_PX);
      const x1 = Math.floor((x * TILE_PX + half) / TILE_PX);
      for (let ty = row; ty <= last; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (!terrain.redrawRock(ctx, camera, tx, ty)) continue;
          if (diggingAt(world.map.index(tx, ty))) drawCrack(tx, ty);
          ctx.globalCompositeOperation = "lighter";
          drawGlow(tx, ty, performance.now() / 1000);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = "source-over";
        }
      }
    };
    const zoom = camera.zoom;
    const step = world.step;
    const motion = ui.menu.settings.motion;
    const now = performance.now() / 1000;
    ctx.fillStyle = "#0b0810";
    ctx.fillRect(0, 0, width, height);
    terrain.update();
    const rebakes = terrain.draw(ctx, camera);

    // Cracks in rock being dug or worn (diggers leave none: they break through at once).
    for (let i = 0; i < band.count; i++) {
      const target = band.digging[i] ?? -1;
      if (target < 0) continue;
      const tx = target % world.map.width;
      drawCrack(tx, (target - tx) / world.map.width);
    }

    // Glowing clutter, hazards, vault runes, nests and the Heartstone shine, pulsing gently.
    ctx.globalCompositeOperation = "lighter";
    terrain.glowsInView(camera, (tx, ty, kind) => {
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(now * 1.7 + tx * 1.3 + ty * 0.7);
      terrain.drawCell(ctx, camera, TerrainCell.DecorGlow + kind, tx, ty);
    });
    glowCount = 0;
    terrain.hazardsInView(camera, (tx, ty, cell) => {
      if (glowCount >= GLOW_MAX) return;
      glows[glowCount * 3] = tx;
      glows[glowCount * 3 + 1] = ty;
      glows[glowCount * 3 + 2] = cell;
      glowCount++;
      drawGlow(tx, ty, now);
    });
    for (const v of world.vaults) {
      const vx = v % world.map.width;
      drawGlow(vx, (v - vx) / world.map.width, now);
    }
    if (world.heart >= 0) {
      const hx = world.heart % world.map.width;
      drawGlow(hx, (world.heart - hx) / world.map.width, now);
    }
    for (const lair of world.lairs) drawGlow(lair.x, lair.y, now);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    const campPx = (world.campX + 0.5) * TILE_PX;
    const campPy = (world.campY + 0.5) * TILE_PX;
    const drawPart = (part: { image: ImageBitmap; x: number; y: number }, x: number, y: number): void => {
      ctx.drawImage(part.image, camera.screenX(x + part.x), camera.screenY(y + part.y), part.image.width * zoom, part.image.height * zoom);
    };
    drawPart(camp.ground, campPx, campPy);

    const rows = height + 64;
    if (bucketHead.length < rows) bucketHead = new Int32Array(rows);
    bucketHead.fill(-1, 0, rows);
    const bucket = (entry: number, worldY: number): void => {
      const row = camera.screenY(worldY * TILE_PX) + 32;
      if (row < 0 || row >= rows) return;
      bucketNext[entry] = bucketHead[row] ?? -1;
      bucketHead[row] = entry;
    };
    for (let i = 0; i < enemies.count; i++) if (enemies.digging[i] !== 1) bucket(i, lerp(enemies.prevY[i] ?? 0, enemies.y[i] ?? 0, alpha));
    for (let i = 0; i < band.count; i++) if (alive(world, i)) bucket(DWARF_OFFSET + i, lerp(band.prevY[i] ?? 0, band.y[i] ?? 0, alpha));
    world.lost.slice(0, 8).forEach((tile, k) => bucket(LOST_OFFSET + k, Math.floor(tile / world.map.width) + 0.7));
    camp.parts.forEach((part, k) => bucket(PROP_OFFSET + k, (campPy + part.foot) / TILE_PX));
    bucket(PROP_OFFSET + PROP_FIRE, (campPy + FIRE_AT[1] + 2) / TILE_PX);
    for (let row = 0; row < rows; row++) {
      for (let e = bucketHead[row] ?? -1; e >= 0; e = bucketNext[e] ?? -1) {
        const sy = row - 32;
        if (e >= PROP_OFFSET) {
          const k = e - PROP_OFFSET;
          const part = camp.parts[k];
          if (part) drawPart(part, campPx, campPy);
          else if (k === PROP_FIRE) {
            const frame = Math.floor(performance.now() / 110) % FIRE_FRAMES;
            ctx.drawImage(fire, frame * 10, 0, 10, 12, camera.screenX(campPx + FIRE_AT[0] - 5), camera.screenY(campPy + FIRE_AT[1] - 10), 10 * zoom, 12 * zoom);
          }
        } else if (e >= LOST_OFFSET) {
          // A lost dwarf waits in its hollow, looking out now and then.
          const k = e - LOST_OFFSET;
          const tile = world.lost[k] ?? 0;
          const x = (tile % world.map.width) + 0.5;
          dwarfLook(band.count + k).draw(ctx, anim.idle, (step + k * 61) % 180 < 8 ? 1 : 0, (step >> 7) % 2 === 0 ? FLIP : 0, camera.screenX(x * TILE_PX), sy, zoom);
        } else if (e < DWARF_OFFSET) {
          const x = lerp(enemies.prevX[e] ?? 0, enemies.x[e] ?? 0, alpha);
          // With motion off, hits do not flash.
          const flash = motion !== "off" && step - (enemies.hitStep[e] ?? -100) < FLASH_STEPS ? FLASH : 0;
          const looks = enemyLooks[enemies.kind[e] ?? 0] ?? [];
          const look = looks[(Math.imul(enemies.serial[e] ?? 0, 2654435761) >>> 8) % looks.length] ?? 0;
          sprites.draw(ctx, look, enemyFrame(e), enemyFlip(e) | flash, camera.screenX(x * TILE_PX), sy, zoom);
          rockInFront(x, lerp(enemies.prevY[e] ?? 0, enemies.y[e] ?? 0, alpha), ENEMY_HALF);
        } else {
          const i = e - DWARF_OFFSET;
          const x = lerp(band.prevX[i] ?? 0, band.x[i] ?? 0, alpha);
          const sx = camera.screenX(x * TILE_PX);
          const sheet = dwarfLook(i);
          const flip = (band.facing[i] ?? 1) < 0 ? FLIP : 0;
          const hurt = motion !== "off" && step - (band.hitStep[i] ?? -100) < FLASH_STEPS ? FLASH : 0;
          const moving = band.x[i] !== band.prevX[i] || band.y[i] !== band.prevY[i];
          const target = band.digging[i] ?? -1;
          const weapon = WEAPONS[band.weapon[i] ?? 0];
          const since = Math.round((weapon?.reload ?? 40) * world.mods.reload) - (band.cooldown[i] ?? 0);
          if (target >= 0) {
            // Digging: face the rock and swing in time with the pick's sound.
            const tx = (target % world.map.width) + 0.5;
            const face = Math.abs(tx - x) > 0.3 ? (tx < x ? FLIP : 0) : flip;
            const phase = (step + i * 5) % SWING;
            const frame = phase >= STRIKE && phase < STRIKE + 6 ? 2 : phase >= STRIKE - 2 && phase < STRIKE ? 1 : 0;
            sheet.draw(ctx, anim.mine, frame, face | hurt, sx, sy, zoom);
          } else if (weapon && isMelee(weapon) && (band.cooldown[i] ?? 0) > 0 && since < SWING_STEPS) {
            // Just struck with axe, hammer or spear.
            sheet.draw(ctx, anim.mine, since < 5 ? 2 : 1, flip | hurt, sx, sy, zoom);
          } else if (moving) {
            const carrying = world.heartTaken && i === lead;
            sheet.draw(ctx, carrying ? anim.carry : anim.walk, ((step + i * 5) >> 3) & 3, flip | hurt, sx, sy, zoom);
          } else sheet.draw(ctx, anim.idle, (step + i * 37) % 200 < 7 ? 1 : 0, flip | hurt, sx, sy, zoom);
          rockInFront(x, lerp(band.prevY[i] ?? 0, band.y[i] ?? 0, alpha), DWARF_HALF);
        }
      }
    }

    // Axe swings: a pale arc round the dwarf, fading.
    const { volleys } = world;
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = zoom;
    for (let s = 0; s < volleys.swingStep.length; s++) {
      const age = step - (volleys.swingStep[s] ?? -1000) + alpha;
      if (age < 0 || age > SWING_STEPS) continue;
      ctx.strokeStyle = `rgba(255, 236, 190, ${(0.55 * (1 - age / SWING_STEPS)).toFixed(3)})`;
      const r = (volleys.swingReach[s] ?? 1) * TILE_PX * zoom * (0.6 + 0.4 * (age / SWING_STEPS));
      ctx.beginPath();
      ctx.ellipse(camera.screenX((volleys.swingX[s] ?? 0) * TILE_PX), camera.screenY((volleys.swingY[s] ?? 0) * TILE_PX - 4), r, r * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";

    // Bolts in flight: a bright head and a fading trail.
    for (let s = 0; s < volleys.shotStep.length; s++) {
      const age = step - (volleys.shotStep[s] ?? -1000) + alpha;
      if (age < 0 || age > BOLT_STEPS) continue;
      const x0 = (volleys.shotFromX[s] ?? 0) * TILE_PX;
      const y0 = (volleys.shotFromY[s] ?? 0) * TILE_PX - 8;
      const x1 = (volleys.shotX[s] ?? 0) * TILE_PX;
      const y1 = (volleys.shotY[s] ?? 0) * TILE_PX - 5;
      for (let k = 3; k >= 0; k--) {
        const f = Math.max(0, (age - k * 0.6) / BOLT_STEPS);
        ctx.fillStyle = k === 0 ? "#ffffff" : k === 1 ? "#fff1a8" : k === 2 ? "rgba(255, 220, 140, 0.6)" : "rgba(255, 200, 120, 0.3)";
        ctx.fillRect(camera.screenX(lerp(x0, x1, f)) - (k === 0 ? zoom : 0), camera.screenY(lerp(y0, y1, f)) - (k === 0 ? zoom : 0), (k === 0 ? 2 : 1) * zoom, (k === 0 ? 2 : 1) * zoom);
      }
    }

    particles.draw(ctx, camera, false);
    critters.drawAir(ctx, camera);

    // Light: the fire by the shaft, every dwarf's lamp, the lost dwarves' lamps, and what glows in the rock.
    measure("light", () => {
      lighting.clear();
      const flicker = 0.08 * Math.sin(now * 9.1) + 0.05 * Math.sin(now * 23.7 + 1);
      lighting.add(world.campX + 0.5, world.campY + 0.5, 7, 0.9, false);
      lighting.add(world.campX + 0.5 + FIRE_AT[0] / TILE_PX, world.campY + 0.5 + (FIRE_AT[1] - 3) / TILE_PX, 3.5 + flicker * 4, 0.6 + flicker);
      for (const v of world.vaults) {
        if (world.map.kind[v] !== Tile.Vault) continue;
        const vx = v % world.map.width;
        lighting.add(vx + 0.5, (v - vx) / world.map.width + 0.4, 2.5, 0.7, LightTint.Cyan);
        lighting.add(vx + 0.5, (v - vx) / world.map.width + 0.5, 1.3, 0.5, false);
      }
      for (const lair of world.lairs) {
        if (world.map.kind[world.map.index(lair.x, lair.y)] !== Tile.Nest) continue;
        lighting.add(lair.x + 0.5, lair.y + 0.5, 2.2, 0.45, LightTint.Warm);
      }
      for (const tile of world.lost) {
        const x = tile % world.map.width;
        lighting.add(x + 0.5, (tile - x) / world.map.width + 0.3, 2.4 + flicker * 2, 0.7, LightTint.Warm);
      }
      const heart = world.heart;
      if (heart >= 0 && world.map.kind[heart] === Tile.Heartstone) {
        const hx = heart % world.map.width;
        lighting.add(hx + 0.5, (heart - hx) / world.map.width + 0.4, 3.5 + flicker * 2, 0.8, LightTint.Warm);
      }
      for (let i = 0; i < band.count; i++) {
        if (!alive(world, i)) continue;
        const x = lerp(band.prevX[i] ?? 0, band.x[i] ?? 0, alpha);
        const y = lerp(band.prevY[i] ?? 0, band.y[i] ?? 0, alpha);
        const flick = 0.06 * Math.sin(now * 7.3 + i * 2.1) + 0.04 * Math.sin(now * 17.9 + i);
        // The leader carries the brightest lamp.
        lighting.add(x, y - 0.3, (i === lead ? 5 : 3.5) + flick * 3, 0.8 + flick, false);
        if (candles[i]) lighting.add(x, y - 22 / TILE_PX, 1.6, 0, LightTint.Warm);
        if (i === lead && world.heartTaken) lighting.add(x, y - 0.6, 3, 0.6, LightTint.Warm);
      }
      terrain.glowsInView(camera, (tx, ty, kind) => {
        lighting.add(tx + 0.5, ty + 0.6, 2, 0.4, kind === 0 ? LightTint.Cyan : LightTint.Violet);
        lighting.add(tx + 0.5, ty + 0.5, 1.3, 0.5, false);
      });
      for (let k = 0; k < glowCount; k++) {
        const tx = glows[k * 3] ?? 0;
        const ty = glows[k * 3 + 1] ?? 0;
        const ember = glows[k * 3 + 2] === TerrainCell.EmberGlow;
        lighting.add(tx + 0.5, ty + 0.6, 2, 0.5, ember ? LightTint.Warm : LightTint.Cyan);
        lighting.add(tx + 0.5, ty + 0.5, 1.3, 0.45, false);
      }
      lighting.draw(ctx, camera);
    });

    ctx.globalCompositeOperation = "lighter";
    particles.draw(ctx, camera, true);
    ctx.globalCompositeOperation = "source-over";
    critters.drawLit(ctx, camera, lighting, campPx + FIRE_AT[0], campPy + FIRE_AT[1], now);

    // Eyes glow, so enemies can be seen in the dark; diggers' eyes even through the rock they dig.
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < enemies.count; i++) {
      const kind = enemies.kind[i] ?? 0;
      if (blinks(kind) && (step + (enemies.serial[i] ?? 0) * 53) % 240 < 6) continue;
      const x = lerp(enemies.prevX[i] ?? 0, enemies.x[i] ?? 0, alpha);
      const y = lerp(enemies.prevY[i] ?? 0, enemies.y[i] ?? 0, alpha);
      const flip = enemyFlip(i);
      const sx = camera.screenX(x * TILE_PX);
      const sy = camera.screenY(y * TILE_PX);
      const [gx, gy] = GLOW_CENTRE[kind] ?? [0, 0];
      if (enemies.digging[i] !== 1 && eyesHidden(i, x * TILE_PX + (flip ? -gx : gx), y * TILE_PX + gy, y)) continue;
      const image = halos[kind] ?? halos[0];
      if (image) ctx.drawImage(image, sx + (flip ? -gx : gx) * zoom - 5.5 * zoom, sy + gy * zoom - 3.5 * zoom, 11 * zoom, 7 * zoom);
      sprites.draw(ctx, enemyGlow[kind] ?? 0, enemyFrame(i), flip, sx, sy, zoom);
    }
    ctx.globalCompositeOperation = "source-over";

    // The view darkens a little toward its edges: the mine closes in.
    ctx.drawImage(
      vignette.get(`${width}x${height}`, width, height, (c) => {
        const r = Math.max(width, height) * 0.75;
        const g = c.createRadialGradient(width / 2, height / 2, r * 0.35, width / 2, height / 2, r);
        g.addColorStop(0, "rgba(6, 3, 14, 0)");
        g.addColorStop(1, "rgba(6, 3, 14, 0.55)");
        c.fillStyle = g;
        c.fillRect(0, 0, width, height);
      }),
      0,
      0,
    );

    // The leader's marker, and every hurt dwarf's health, above the dark.
    for (let i = 0; i < band.count; i++) {
      if (!alive(world, i)) continue;
      const x = lerp(band.prevX[i] ?? 0, band.x[i] ?? 0, alpha);
      const y = lerp(band.prevY[i] ?? 0, band.y[i] ?? 0, alpha);
      const my = camera.screenY(y * TILE_PX - MARKER_ABOVE);
      if (i === lead) ctx.drawImage(markers, Marker.Delver * MARKER_SIZE, 0, MARKER_SIZE, MARKER_SIZE, camera.screenX(x * TILE_PX - MARKER_SIZE / 2), my, MARKER_SIZE * zoom, MARKER_SIZE * zoom);
      const hp = band.hp[i] ?? 0;
      const max = band.maxHp[i] ?? 1;
      if (hp >= max) continue;
      // Length, not only colour, says how hurt.
      const bw = 10;
      const bx = camera.screenX(x * TILE_PX - bw / 2);
      const by = my + (MARKER_SIZE + 1) * zoom;
      ctx.fillStyle = "#120e16";
      ctx.fillRect(bx - zoom, by - zoom, (bw + 2) * zoom, 3 * zoom);
      ctx.fillStyle = hp < 0.4 * max ? "#e0503a" : "#7ac05a";
      ctx.fillRect(bx, by, Math.max(1, Math.round((bw * hp) / max)) * zoom, zoom);
    }

    // The thumb stick: a ring where the thumb came down, and a knob under it.
    const { stick: s } = controls;
    if (s.active && !world.waiting && !world.over) {
      ctx.strokeStyle = "rgba(232, 222, 200, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(s.originX, s.originY, STICK_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      const d = s.direction();
      ctx.fillStyle = "rgba(232, 222, 200, 0.45)";
      ctx.beginPath();
      ctx.arc(s.originX + d.x * STICK_RADIUS, s.originY + d.y * STICK_RADIUS, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    hud.motion = motion;
    hud.draw(ctx, world, width, height, performance.now(), speed);
    ui.menu.draw(ctx, width, height);

    if (perf) {
      const st = world.stock;
      perf.set("dive", `${world.status}, band ${band.count}/${world.bandMax}, ${(step / 60).toFixed(0)} s`);
      perf.set("threat", `${world.threat.toFixed(0)}, tier ${world.tier}`);
      perf.set("level", `${world.level} (xp ${world.xp}, ${world.pendingLevelUps} choices pending)`);
      perf.set("stock", `stone ${st[0]} coal ${st[1]} iron ${st[2]} gold ${st[3]} gems ${st[4]} trophies ${st[5]}`);
      perf.set("units", `enemies ${enemies.count}, kills ${world.kills}, mined ${world.minedTiles}`);
      perf.set("zoom", `${zoom}x`);
      if (rebakes > 0) perf.set("chunk rebakes", rebakes);
    }
  };

  (window as unknown as { __mission: unknown }).__mission = { world, camera, hud, controls, speed: () => speed };
  return {
    // The dive waits while the menu is open.
    update: () => {
      if (ui.menu.isOpen) return;
      critters.update(camera, world.over || world.waiting ? undefined : particles);
      steer();
      for (let k = 0; k < speed && stepsThisFrame < MAX_STEPS_PER_FRAME; k++, stepsThisFrame++) {
        world.update();
        sounds.afterStep();
        effects.afterStep();
        moments();
        // A flood changes how the floor looks without changing the map.
        for (let n = 0; n < world.events.count; n++) {
          if (world.events.kind[n] === SimEvent.Flood) terrain.touch(Math.floor(world.events.x[n] ?? 0), Math.floor(world.events.y[n] ?? 0), 6);
        }
      }
    },
    render,
    tap,
    stick,
    sticks,
    pinch: (zoom, x, y) => camera.zoomAt(zoom, x, y),
    zoomStep: (direction, x, y) => camera.zoomAt(camera.zoom * (direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP), x, y),
    zoom: () => camera.zoom,
    resize: (width, height) => camera.resize(width, height),
    exit: () => detach(),
  };
}
