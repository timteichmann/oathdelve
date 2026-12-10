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
import type { DiveFinds } from "../../core/ledger.ts";
import type { AudioEngine } from "../../engine/audio.ts";
import { bake, BakedLayer } from "../../engine/bake.ts";
import { Camera } from "../../engine/camera.ts";
import type { PixelFont } from "../../engine/font.ts";
import { measure, perf } from "../../engine/perf.ts";
import type { Scene } from "../../engine/scenes.ts";
import { FLASH, FLIP, SpriteSheet } from "../../engine/sprites.ts";
import { BALLISTA_DIRECTIONS, BALLISTA_SIZE, bakeBallista, bakeCamp, bakeFire, bakePlatform, FIRE_AT, FIRE_FRAMES } from "../../art/camp.ts";
import { ATTACK_FRAME, CREATURES, ENEMY_ART, enemyName, GLOW_CENTRE } from "../../art/creatures.ts";
import { dwarfSheet, HATS, randomLook } from "../../art/dwarves.ts";
import { bakeMarkers, Marker, MARKER_SIZE } from "../../art/markers.ts";
import { Rng } from "../../engine/rng.ts";
import { TerrainCell, TILE_PX } from "../../art/terrain.ts";
import { ballistaAt, ballistaCount, MAX_BALLISTAS, MAX_TOWERS } from "../../sim/defense.ts";
import { atPost, DwarfState, GUARD_RELOAD, WALL_STONE } from "../../sim/dwarves.ts";
import { Enemy } from "../../sim/enemies.ts";
import { SimEvent } from "../../sim/events.ts";
import { canBlast, canPlace, isPlaced } from "../../sim/actions.ts";
import { awake } from "../../sim/lairs.ts";
import { Foreboding } from "../../sim/forecast.ts";
import { CAMP_CLEAR, payoutMultiplier, STEPS_PER_SECOND } from "../../sim/world.ts";
import { offerOaths } from "../../sim/oaths.ts";
import { hitPoints, Tile } from "../../sim/tilemap.ts";
import { Resource } from "../../sim/resources.ts";
import { MAP_HEIGHT, MAP_WIDTH, type MissionSetup, startMission } from "../../sim/setup.ts";
import type { GameMenu } from "../ui/menu.ts";
import type { Panels } from "../ui/panels.ts";
import { Hud, nextSpeed, roman, SPEEDS } from "./hud.ts";
import { type StringKey, t } from "../../lang/index.ts";
import { UPGRADES } from "../../sim/upgrades.ts";
import { Lighting, LightTint } from "./lighting.ts";
import { Particles } from "../../fx/particles.ts";
import { MissionEffects } from "./effects.ts";
import { MissionSounds, STRIKE, SWING } from "./sounds.ts";
import { TerrainRenderer } from "./terrain.ts";
import { MineCritters } from "./critters.ts";

/** Tapping rock digs it open (?dig in the URL): a debug aid. */
const DEBUG_DIG = typeof location !== "undefined" && new URLSearchParams(location.search).has("dig");
/** Steps a bolt takes to fly, and a hit flash lasts. */
const BOLT_STEPS = 8;
const FLASH_STEPS = 6;
/** How far above a dwarf's feet its role marker floats (pixels): just over the tallest hat. */
const MARKER_ABOVE = 31;
/** Half the width of a dwarf and of an enemy as drawn (pixels), for rock standing in front of them. */
const DWARF_HALF = 11;
const ENEMY_HALF = 9;
/** Most simulation steps per drawn frame: twice the fastest speed. */
const MAX_STEPS_PER_FRAME = 2 * Math.max(...SPEEDS);

/** Marks a rock tile ordered dug, its top-left corner at (sx, sy) on screen: corner brackets and a little pick. */
function drawOrder(ctx: CanvasRenderingContext2D, sx: number, sy: number, zoom: number): void {
  const z = zoom;
  const t = TILE_PX;
  const arm = 4;
  const bracket = (colour: string, o: number): void => {
    ctx.fillStyle = colour;
    // Four corners, each an L of `arm` pixels.
    ctx.fillRect(sx + (1 + o) * z, sy + (1 + o) * z, arm * z, z);
    ctx.fillRect(sx + (1 + o) * z, sy + (1 + o) * z, z, arm * z);
    ctx.fillRect(sx + (t - 1 - arm + o) * z, sy + (1 + o) * z, arm * z, z);
    ctx.fillRect(sx + (t - 2 + o) * z, sy + (1 + o) * z, z, arm * z);
    ctx.fillRect(sx + (1 + o) * z, sy + (t - 2 + o) * z, arm * z, z);
    ctx.fillRect(sx + (1 + o) * z, sy + (t - 1 - arm + o) * z, z, arm * z);
    ctx.fillRect(sx + (t - 1 - arm + o) * z, sy + (t - 2 + o) * z, arm * z, z);
    ctx.fillRect(sx + (t - 2 + o) * z, sy + (t - 1 - arm + o) * z, z, arm * z);
  };
  // A dark shadow under light strokes, so it reads on bright ore and dark rock alike.
  bracket("#1a1018", 1);
  bracket("#ffd27a", 0);
  // The pick: a diagonal haft and a curved head.
  const px = sx + 5 * z;
  const py = sy + 5 * z;
  ctx.fillStyle = "#1a1018";
  for (let k = 0; k < 5; k++) ctx.fillRect(px + (k + 1) * z, py + (5 - k) * z, z, z);
  ctx.fillStyle = "#c8a070";
  for (let k = 0; k < 5; k++) ctx.fillRect(px + k * z, py + (4 - k) * z, z, z);
  ctx.fillStyle = "#e8eef4";
  ctx.fillRect(px + 1 * z, py, 4 * z, z);
  ctx.fillRect(px, py + z, z, z);
  ctx.fillRect(px + 5 * z, py + z, z, z);
}

/**
 * Marks an open tile ordered walled, its top-left corner at (sx, sy): a
 * dashed outline of blocks, filling up as the wall is built. Struck
 * through while the stone for it is short.
 */
function drawWallOrder(ctx: CanvasRenderingContext2D, sx: number, sy: number, zoom: number, done: number, short: boolean): void {
  const z = zoom;
  const t = TILE_PX;
  // How far it is built: blocks rising from the ground up.
  const h = Math.round((t - 4) * done);
  if (h > 0) {
    ctx.fillStyle = "rgba(122, 116, 136, 0.85)";
    ctx.fillRect(sx + 2 * z, sy + (t - 2 - h) * z, (t - 4) * z, h * z);
  }
  // Dashes round the edge: two-pixel strokes with gaps, light on a dark shadow.
  for (const [colour, o] of [["#1a1018", 1], [short ? "#c87060" : "#a8d8ff", 0]] as const) {
    ctx.fillStyle = colour;
    for (let k = 2; k < t - 2; k += 4) {
      ctx.fillRect(sx + (k + o) * z, sy + (2 + o) * z, 2 * z, z);
      ctx.fillRect(sx + (k + o) * z, sy + (t - 3 + o) * z, 2 * z, z);
      ctx.fillRect(sx + (2 + o) * z, sy + (k + o) * z, z, 2 * z);
      ctx.fillRect(sx + (t - 3 + o) * z, sy + (k + o) * z, z, 2 * z);
    }
    // A block in the middle: the wall to come.
    ctx.fillRect(sx + (5 + o) * z, sy + (6 + o) * z, 6 * z, z);
    ctx.fillRect(sx + (5 + o) * z, sy + (9 + o) * z, 6 * z, z);
    ctx.fillRect(sx + (5 + o) * z, sy + (6 + o) * z, z, 4 * z);
    ctx.fillRect(sx + (10 + o) * z, sy + (6 + o) * z, z, 4 * z);
    // No stone for it: struck through, so it reads without colour.
    if (short) for (let k = 0; k < t - 6; k++) ctx.fillRect(sx + (3 + k + o) * z, sy + (3 + k + o) * z, z, z);
  }
}

/** What a mission brings back to the town. */
export interface MissionResult {
  readonly outcome: "won" | "retreated" | "failed";
  readonly payout: Int32Array;
  readonly scrolls: number;
  /** Dwarves (by index, the crew first) that fell, and what each mined and killed. */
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
  const { world, layout } = startMission({ ...setup, orders: true });
  offerOaths(world);

  const camera = new Camera(MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, view.width, view.height, 1, 4);
  camera.centreOn((layout.campX + 0.5) * TILE_PX, (layout.campY + 0.5) * TILE_PX);

  // The camp's ground is swept clean.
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
  /** Whether each dwarf wears a helmet with a candle. */
  const candles: boolean[] = [];
  const dwarfLook = (i: number): SpriteSheet => {
    let sheet = dwarfSheets[i];
    if (!sheet) {
      // A named dwarf of the roster always looks the same; hired hands by the mine's seed.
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
  /** Big moments become banners: waves held (closely or not), the fallen, the Heartstone, danger tiers, keystones. */
  let fighting = false;
  let fightLowest = 1;
  let tier = 0;
  let picks = 0;
  const moments = (): void => {
    const { events } = world;
    for (let k = 0; k < events.count; k++) {
      const kind = events.kind[k];
      if (kind === SimEvent.DwarfFell) {
        const name = hud.names[events.arg[k] ?? -1];
        hud.banner(name ? t("banner.fell", { name }) : t("banner.handFell"), "danger");
      } else if (kind === SimEvent.DeepWakes) hud.banner(t("banner.heart"));
      else if (kind === SimEvent.LairBreached) {
        hud.banner(t("banner.lair"), "danger");
        audio.play("mission.omen");
      } else if (kind === SimEvent.LairCleared) hud.banner(t("banner.cleared"));
      else if (kind === SimEvent.WallBuilt) hud.banner(t("banner.wall"), "text");
    }
    const now = awake(world) > 0 || world.emerging > 0;
    if (now) fightLowest = Math.min(fightLowest, world.campHp / Math.max(1, world.campMaxHp));
    if (fighting && !now && world.status === "running" && (world.wave > 0 || world.orders)) {
      const key = world.orders ? (fightLowest < 0.25 ? "banner.shaveFight" : "banner.heldFight") : fightLowest < 0.25 ? "banner.shave" : "banner.held";
      hud.banner(t(key, { wave: world.wave }));
      audio.play("mission.held");
    }
    if (!fighting && now) fightLowest = world.campHp / Math.max(1, world.campMaxHp);
    fighting = now;
    if (world.tier > tier) hud.banner(t("banner.tier", { tier: roman(world.tier), bonus: payoutMultiplier(world.tier) }), "text");
    tier = world.tier;
    for (; picks < world.picks.length; picks++) {
      const card = UPGRADES[world.picks[picks] ?? 0];
      if (card?.keystone) hud.banner(t("banner.keystone", { name: t(`upgrade.${card.id}.name` as StringKey) }));
    }
  };
  const camp = bakeCamp();
  // Spikes: rows of iron points with a lit tip and a shadow, on a dark plank.
  const spikes = bake(TILE_PX, TILE_PX, (c) => {
    c.fillStyle = "rgba(20, 14, 22, 0.55)";
    c.fillRect(2, 3, 12, 11);
    for (const [x, y] of [[3, 6], [7, 4], [11, 6], [5, 10], [9, 10], [13, 10]] as const) {
      c.fillStyle = "#1a1018";
      c.fillRect(x, y + 3, 3, 1);
      c.fillStyle = "#6a6a78";
      c.fillRect(x, y + 1, 3, 2);
      c.fillStyle = "#a8acb8";
      c.fillRect(x + 1, y, 1, 2);
      c.fillStyle = "#e8eef4";
      c.fillRect(x + 1, y, 1, 1);
    }
  });
  const platform = bakePlatform();
  const ballista = bakeBallista();
  const fire = bakeFire();
  const markers = bakeMarkers();
  /** Each ballista's aim in radians (0 = right, clockwise), turning toward its shots. */
  const aims = new Float64Array(MAX_BALLISTAS + MAX_TOWERS).fill(Math.PI / 2);
  const { audio } = ui;
  audio.ambience("amb.mine");
  const sounds = new MissionSounds(world, camera, audio);
  // The camp's foreboding, checked once a second of mission time.
  const foreboding = new Foreboding();
  const forebode = (): void => {
    if (world.over || world.step % STEPS_PER_SECOND !== 0) return;
    const said = foreboding.update(world);
    hud.omen = foreboding.omen;
    if (!said) return;
    audio.play("mission.omen");
    if (said === "grim") hud.alarmAt = performance.now();
  };
  const particles = new Particles();
  const effects = new MissionEffects(world, particles);
  const critters = new MineCritters(world);
  const vignette = new BakedLayer();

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
    if (action === "fewerGuards" || action === "moreGuards") {
      const count = world.guards + (action === "moreGuards" ? 1 : -1);
      if (count >= 0 && count <= world.dwarves.count) {
        world.enqueue({ kind: "guards", count });
        audio.play("ui.tap");
      } else audio.play("ui.denied");
    }
    if (action === "fewerProspectors" || action === "moreProspectors") {
      // Count from what the tablet shows: no more prospectors than dwarves off guard.
      const free = world.dwarves.count - world.guards;
      const count = Math.min(world.prospectors, free) + (action === "moreProspectors" ? 1 : -1);
      if (count >= 0 && count <= free) {
        world.enqueue({ kind: "prospectors", count });
        audio.play("ui.tap");
      } else audio.play("ui.denied");
    }
    if (action === "rally") world.enqueue({ kind: "rally" });
    if (action === "aim") {
      hud.aiming = !hud.aiming;
      audio.play(hud.aiming ? "ui.on" : "ui.off");
    }
    if (action === "shop") {
      hud.shopOpen = true;
      hud.aiming = false;
      audio.play("ui.open");
    }
    if (action === "closeShop") {
      hud.shopOpen = false;
      audio.play("ui.close");
    }
    if (action === "armBuy") audio.play("mission.recallArm");
    if (action === "denied") audio.play("ui.denied");
    if (typeof action === "object" && "buy" in action) {
      // A ballista or spikes for the mine: paid once it has its spot.
      if (isPlaced(action.buy)) {
        hud.placing = action.buy;
        hud.shopOpen = false;
        audio.play("ui.on");
      } else world.enqueue({ kind: "buy", item: action.buy });
    }
    if (action === "stopPlacing") {
      hud.placing = undefined;
      audio.play("ui.off");
    }
    if (action === "speed") {
      speed = nextSpeed(speed);
      audio.play("ui.tap");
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
      const n = world.dwarves.count;
      onEnd({
        outcome,
        payout: world.payout(),
        scrolls: world.scrollsEarned(),
        fallen: world.fallen.slice(),
        units: Array.from(world.dwarves.units.subarray(0, n)),
        kills: Array.from(world.dwarves.kills.subarray(0, n)),
        finds: { kinds: world.metKinds, incidents: world.seen.slice(), cards: [...new Set(world.picks)] },
      });
    }
    if (action !== undefined) return;
    // Aiming a charge: the tapped rock, if a charge may go there.
    if (hud.aiming) {
      const tx = Math.floor(camera.worldX(x) / TILE_PX);
      const ty = Math.floor(camera.worldY(y) / TILE_PX);
      if (canBlast(world, tx, ty)) {
        world.enqueue({ kind: "blast", x: tx, y: ty });
        hud.aiming = false;
      } else audio.play("ui.denied");
      return;
    }
    const tx = Math.floor(camera.worldX(x) / TILE_PX);
    const ty = Math.floor(camera.worldY(y) / TILE_PX);
    // Placing what was bought: the tapped open ground, if it may go there.
    if (hud.placing) {
      if (canPlace(world, hud.placing, tx, ty)) {
        world.enqueue({ kind: "place", item: hud.placing, x: tx, y: ty });
        hud.placing = undefined;
        audio.play("ui.tap");
      } else audio.play("ui.denied");
      return;
    }
    // Debug aid: dig open the tapped rock.
    if (DEBUG_DIG) {
      world.enqueue({ kind: "dig", x: tx, y: ty });
      return;
    }
    // Rock: order it dug (or take the order back). Open ground: order a wall there.
    if (!world.map.inside(tx, ty) || world.over) return;
    const i = world.map.index(tx, ty);
    if (world.map.isOpen(tx, ty)) {
      const on = world.walls[i] !== 1;
      if (on && !canWall(tx, ty)) return audio.play("ui.denied");
      world.enqueue({ kind: "wall", x: tx, y: ty, on });
      audio.play(on ? "ui.on" : "ui.off");
      return;
    }
    const on = world.marked[i] !== 1;
    if (on && !world.map.isMineable(i)) return;
    world.enqueue({ kind: "mark", x: tx, y: ty, on });
    audio.play(on ? "ui.on" : "ui.off");
  };
  /** Whether a wall may be ordered on open tile (tx, ty): not in the camp itself. */
  const canWall = (tx: number, ty: number): boolean => Math.abs(tx - world.campX) > CAMP_CLEAR || Math.abs(ty - world.campY) > CAMP_CLEAR;

  /**
   * Hold, then drag: paints dig orders along the way, or takes them back
   * when the stroke began on rock already ordered.
   */
  let strokeOn = true;
  /** Whether the stroke orders walls (it began on open ground) rather than digging. */
  let strokeWalls = false;
  let strokeLive = false;
  let strokeX = 0;
  let strokeY = 0;
  const strokeTouched = new Set<number>();
  const paintTile = (tx: number, ty: number): void => {
    const { map } = world;
    if (!map.inside(tx, ty)) return;
    const i = map.index(tx, ty);
    if (strokeTouched.has(i)) return;
    strokeTouched.add(i);
    if (strokeWalls) {
      if ((world.walls[i] === 1) === strokeOn || (strokeOn && (!map.isOpen(tx, ty) || !canWall(tx, ty)))) return;
      world.enqueue({ kind: "wall", x: tx, y: ty, on: strokeOn });
      return;
    }
    if ((world.marked[i] === 1) === strokeOn || (strokeOn && !map.isMineable(i))) return;
    world.enqueue({ kind: "mark", x: tx, y: ty, on: strokeOn });
  };
  const stroke = (phase: "start" | "move" | "end", x: number, y: number): void => {
    if (phase === "end") {
      strokeLive = false;
      strokeTouched.clear();
      return;
    }
    const tx = Math.floor(camera.worldX(x) / TILE_PX);
    const ty = Math.floor(camera.worldY(y) / TILE_PX);
    if (phase === "start") {
      if (ui.menu.isOpen || hud.aiming || hud.covers(world, x, y) || world.over) return;
      const { map } = world;
      strokeWalls = map.isOpen(tx, ty);
      const orders = strokeWalls ? world.walls : world.marked;
      strokeOn = !(map.inside(tx, ty) && orders[map.index(tx, ty)] === 1);
      strokeLive = true;
      strokeX = tx;
      strokeY = ty;
      paintTile(tx, ty);
      audio.play(strokeOn ? "ui.on" : "ui.off");
      return;
    }
    if (!strokeLive) return;
    // Every tile on the way from the last one, so a quick swipe leaves no gaps.
    let cx = strokeX;
    let cy = strokeY;
    while (cx !== tx || cy !== ty) {
      const dx = tx - cx;
      const dy = ty - cy;
      if (Math.abs(dx) >= Math.abs(dy)) cx += Math.sign(dx);
      else cy += Math.sign(dy);
      paintTile(cx, cy);
    }
    strokeX = tx;
    strokeY = ty;
  };

  // Depth sort: one bucket per screen row, entries are enemies (0..) and
  // dwarves (offset by the enemy capacity). Reused every frame.
  const { enemies, dwarves } = world;
  const DWARF_OFFSET = enemies.capacity;
  let bucketHead = new Int32Array(0);
  // Camp props after the dwarves: its parts, the ballistas, the fire.
  const PROP_OFFSET = enemies.capacity + dwarves.capacity;
  const PROP_FIRE = camp.parts.length + MAX_BALLISTAS + MAX_TOWERS;
  const bucketNext = new Int32Array(PROP_OFFSET + PROP_FIRE + 1);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  /** Glowing hazards in view this frame: tile x, tile y and glow cell, three numbers each. */
  const GLOW_MAX = 256;
  const glows = new Int32Array(GLOW_MAX * 3);
  let glowCount = 0;

  /** Whether a dwarf is mining tile index `target` (so it shows cracks). */
  const miningAt = (target: number): boolean => {
    for (let i = 0; i < dwarves.count; i++) if (dwarves.state[i] === DwarfState.Mine && dwarves.target[i] === target) return true;
    return false;
  };

  /**
   * Whether enemy i's glowing eyes, at (ex, ey) pixels, are hidden behind
   * rock or someone standing in front of it (its feet at row y, in tiles).
   */
  const eyesHidden = (i: number, ex: number, ey: number, y: number): boolean => {
    const { map } = world;
    const tx = Math.floor(ex / TILE_PX);
    const ty = Math.floor(ey / TILE_PX);
    if (ty >= Math.floor(y) && map.inside(tx, ty) && !map.isOpen(tx, ty)) return true;
    for (let j = 0; j < dwarves.count; j++) {
      if (dwarves.state[j] === DwarfState.Dead || dwarves.state[j] === DwarfState.Home) continue;
      const dy = (dwarves.y[j] ?? 0) - y;
      if (dy <= 0 || dy > 1.3) continue;
      const foot = (dwarves.y[j] ?? 0) * TILE_PX;
      if (Math.abs((dwarves.x[j] ?? 0) * TILE_PX - ex) < 6 && ey > foot - 20 && ey < foot) return true;
    }
    // Others of the horde in front (skipped in a very big crowd, where it hardly shows).
    if (enemies.count > 300) return false;
    for (let j = 0; j < enemies.count; j++) {
      const dy = (enemies.y[j] ?? 0) - y;
      if (j === i || dy <= 0 || dy > 1) continue;
      const foot = (enemies.y[j] ?? 0) * TILE_PX;
      if (Math.abs((enemies.x[j] ?? 0) * TILE_PX - ex) < 5 && ey > foot - 13 && ey < foot) return true;
    }
    return false;
  };

  /** Ring index of ballista b's latest shot, or -1. */
  const latestShot = (b: number): number => {
    const { defense } = world;
    const [bx, by] = ballistaAt(world, b);
    let latest = -1;
    let found = -1;
    for (let s = 0; s < defense.shotStep.length; s++) {
      const at = defense.shotStep[s] ?? -1;
      if (at <= latest) continue;
      if (Math.abs((defense.shotFromX[s] ?? 0) - bx) > 0.01) continue;
      if (Math.abs((defense.shotFromY[s] ?? 0) - by) > 0.01) continue;
      latest = at;
      found = s;
    }
    return found;
  };
  /** Turns each ballista toward its latest shot's target. */
  const aimBallistas = (count: number): void => {
    const { defense } = world;
    for (let b = 0; b < count; b++) {
      const s = latestShot(b);
      if (s < 0) continue;
      const want = Math.atan2(((defense.shotY[s] ?? 0) - (defense.shotFromY[s] ?? 0)) * 0.75, (defense.shotX[s] ?? 0) - (defense.shotFromX[s] ?? 0));
      const current = aims[b] ?? 0;
      // Turn the short way round, quickly but not in a snap.
      const diff = Math.atan2(Math.sin(want - current), Math.cos(want - current));
      aims[b] = current + diff * 0.35;
    }
  };

  /** Cracks over rock tile (tx, ty) if a dwarf has worn it down. */
  let drawCrack = (_tx: number, _ty: number): void => {};
  /** The glow of a hazard, vault or the Heartstone at rock tile (tx, ty), additively; nothing for other tiles. */
  let drawGlow = (_tx: number, _ty: number, _now: number): void => {};

  const render = (ctx: CanvasRenderingContext2D, width: number, height: number, alpha: number): void => {
    stepsThisFrame = 0;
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
        // A slow heartbeat: two quick pulses, then rest.
        const beat = (now * 1.1) % 1;
        ctx.globalAlpha = 0.45 + 0.55 * Math.max(0, 1 - Math.abs(beat - 0.1) * 8, 1 - Math.abs(beat - 0.3) * 8);
        terrain.drawCell(ctx, camera, TerrainCell.HeartGlow, tx, ty);
      }
    };
    /** Draws the rock again in front of a walker standing at (x, y) tiles, half `half` pixels wide: rock of its own row, and of the next if its feet reach it. */
    const rockInFront = (x: number, y: number, half: number): void => {
      const footPx = y * TILE_PX;
      const row = Math.floor(y);
      const last = Math.floor((footPx + 2) / TILE_PX);
      const x0 = Math.floor((x * TILE_PX - half) / TILE_PX);
      const x1 = Math.floor((x * TILE_PX + half) / TILE_PX);
      for (let ty = row; ty <= last; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (!terrain.redrawRock(ctx, camera, tx, ty)) continue;
          if (miningAt(world.map.index(tx, ty))) drawCrack(tx, ty);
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
    ctx.fillStyle = "#0b0810";
    ctx.fillRect(0, 0, width, height);
    terrain.update();
    const rebakes = terrain.draw(ctx, camera);

    // Cracks in the rock the dwarves are working on.
    for (let i = 0; i < dwarves.count; i++) {
      const target = dwarves.target[i] ?? -1;
      if (dwarves.state[i] !== DwarfState.Mine || target < 0) continue;
      const tx = target % world.map.width;
      drawCrack(tx, (target - tx) / world.map.width);
    }

    // Spikes set in the floor.
    {
      const { map } = world;
      const x0 = Math.max(0, Math.floor(camera.worldX(0) / TILE_PX));
      const y0 = Math.max(0, Math.floor(camera.worldY(0) / TILE_PX));
      const x1 = Math.min(map.width - 1, Math.floor(camera.worldX(width) / TILE_PX));
      const y1 = Math.min(map.height - 1, Math.floor(camera.worldY(height) / TILE_PX));
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (world.traps[ty * map.width + tx] !== 1) continue;
          ctx.drawImage(spikes, camera.screenX(tx * TILE_PX), camera.screenY(ty * TILE_PX), TILE_PX * zoom, TILE_PX * zoom);
        }
      }
    }

    // Glowing clutter, hazards, vault runes and the Heartstone shine, pulsing
    // gently. They are drawn under everyone walking past (the light keeps
    // them bright in the dark).
    const now = performance.now() / 1000;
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
    critters.drawGround(ctx, camera, Math.floor(now * 60));

    const campPx = (world.campX + 0.5) * TILE_PX;
    const campPy = (world.campY + 0.5) * TILE_PX;
    const drawPart = (part: { image: ImageBitmap; x: number; y: number }, x: number, y: number): void => {
      ctx.drawImage(part.image, camera.screenX(x + part.x), camera.screenY(y + part.y), part.image.width * zoom, part.image.height * zoom);
    };
    drawPart(camp.ground, campPx, campPy);
    const { defense } = world;
    const ballistas = ballistaCount(world);
    aimBallistas(ballistas);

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
    for (let i = 0; i < dwarves.count; i++) if (dwarves.state[i] !== DwarfState.Dead) bucket(DWARF_OFFSET + i, lerp(dwarves.prevY[i] ?? 0, dwarves.y[i] ?? 0, alpha));
    camp.parts.forEach((part, k) => bucket(PROP_OFFSET + k, (campPy + part.foot) / TILE_PX));
    for (let b = 0; b < ballistas; b++) {
      const [, by] = ballistaAt(world, b);
      bucket(PROP_OFFSET + camp.parts.length + b, (by * TILE_PX + platform.foot) / TILE_PX);
    }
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
          } else {
            const b = k - camp.parts.length;
            const [tx, ty] = ballistaAt(world, b);
            const bx = tx * TILE_PX;
            const by = ty * TILE_PX;
            drawPart(platform, bx, by);
            const direction = Math.round(((aims[b] ?? 0) / (Math.PI * 2)) * BALLISTA_DIRECTIONS + BALLISTA_DIRECTIONS) % BALLISTA_DIRECTIONS;
            const shot = latestShot(b);
            const loaded = shot < 0 || step - (world.defense.shotStep[shot] ?? 0) > 15 ? 1 : 0;
            const image = ballista[direction * 2 + loaded];
            const half = BALLISTA_SIZE / 2;
            if (image) ctx.drawImage(image, camera.screenX(bx - half), camera.screenY(by - 2 - half), BALLISTA_SIZE * zoom, BALLISTA_SIZE * zoom);
          }
        } else if (e < DWARF_OFFSET) {
          const x = lerp(enemies.prevX[e] ?? 0, enemies.x[e] ?? 0, alpha);
          // With motion off, hits do not flash.
          const flash = motion !== "off" && step - (enemies.hitStep[e] ?? -100) < FLASH_STEPS ? FLASH : 0;
          const looks = enemyLooks[enemies.kind[e] ?? 0] ?? [];
          const look = looks[((Math.imul(enemies.serial[e] ?? 0, 2654435761) >>> 8) % looks.length)] ?? 0;
          sprites.draw(ctx, look, enemyFrame(e), enemyFlip(e, x) | flash, camera.screenX(x * TILE_PX), sy, zoom);
          rockInFront(x, lerp(enemies.prevY[e] ?? 0, enemies.y[e] ?? 0, alpha), ENEMY_HALF);
        } else {
          const i = e - DWARF_OFFSET;
          const x = lerp(dwarves.prevX[i] ?? 0, dwarves.x[i] ?? 0, alpha);
          const sx = camera.screenX(x * TILE_PX);
          const sheet = dwarfLook(i);
          const moving = dwarves.x[i] !== dwarves.prevX[i] || dwarves.y[i] !== dwarves.prevY[i];
          const target = dwarves.target[i] ?? -1;
          if (atPost(world, i)) {
            // A guard: axe raised, swinging right after a blow.
            const since = Math.round(GUARD_RELOAD * world.mods.guardReload) - (dwarves.cooldown[i] ?? 0);
            const frame = (dwarves.cooldown[i] ?? 0) > 0 && since < 6 ? 2 : (dwarves.cooldown[i] ?? 0) > 0 && since < 10 ? 1 : 0;
            sheet.draw(ctx, anim.mine, frame, (dwarves.vx[i] ?? 0) < 0 ? FLIP : 0, sx, sy, zoom);
          } else if (dwarves.state[i] === DwarfState.Mine && target >= 0) {
            // Face the rock and swing in time with the pick's sound.
            const tx = (target % world.map.width) + 0.5;
            const flip = Math.abs(tx - x) > 0.3 ? (tx < x ? FLIP : 0) : (dwarves.vx[i] ?? 0) < 0 ? FLIP : 0;
            const phase = (step + i * 5) % SWING;
            const frame = phase >= STRIKE && phase < STRIKE + 6 ? 2 : phase >= STRIKE - 2 && phase < STRIKE ? 1 : 0;
            sheet.draw(ctx, anim.mine, frame, flip, sx, sy, zoom);
          } else {
            const flip = (dwarves.vx[i] ?? 0) < 0 ? FLIP : 0;
            const carrying = (dwarves.bagCount[i] ?? 0) > 0 || i === world.heartCarrier;
            if (moving) sheet.draw(ctx, carrying ? anim.carry : anim.walk, ((step + i * 5) >> 3) & 3, flip, sx, sy, zoom);
            else sheet.draw(ctx, anim.idle, (step + i * 37) % 200 < 7 ? 1 : 0, flip, sx, sy, zoom);
          }
          rockInFront(x, lerp(dwarves.prevY[i] ?? 0, dwarves.y[i] ?? 0, alpha), DWARF_HALF);
        }
      }
    }

    // Bolts in flight from the ballistas to their targets: a bright head
    // and a fading trail.
    for (let s = 0; s < defense.shotStep.length; s++) {
      const age = step - (defense.shotStep[s] ?? -1000) + alpha;
      if (age < 0 || age > BOLT_STEPS) continue;
      const x0 = (defense.shotFromX[s] ?? 0) * TILE_PX;
      const y0 = (defense.shotFromY[s] ?? 0) * TILE_PX - 4;
      const x1 = (defense.shotX[s] ?? 0) * TILE_PX;
      const y1 = (defense.shotY[s] ?? 0) * TILE_PX - 5;
      for (let k = 3; k >= 0; k--) {
        const t = Math.max(0, (age - k * 0.6) / BOLT_STEPS);
        ctx.fillStyle = k === 0 ? "#ffffff" : k === 1 ? "#fff1a8" : k === 2 ? "rgba(255, 220, 140, 0.6)" : "rgba(255, 200, 120, 0.3)";
        ctx.fillRect(camera.screenX(lerp(x0, x1, t)) - (k === 0 ? zoom : 0), camera.screenY(lerp(y0, y1, t)) - (k === 0 ? zoom : 0), (k === 0 ? 2 : 1) * zoom, (k === 0 ? 2 : 1) * zoom);
      }
    }

    particles.draw(ctx, camera, false);
    critters.drawAir(ctx, camera);

    // Light: the camp fire and every dwarf's torch.
    measure("light", () => {
      lighting.clear();
      // The camp fire flickers.
      const t = performance.now() / 1000;
      const flicker = 0.08 * Math.sin(t * 9.1) + 0.05 * Math.sin(t * 23.7 + 1);
      lighting.add(world.campX + 0.5, world.campY + 0.5, 7, 0.9, false);
      lighting.add(world.campX + 0.5 + FIRE_AT[0] / TILE_PX, world.campY + 0.5 + (FIRE_AT[1] - 3) / TILE_PX, 3.5 + flicker * 4, 0.6 + flicker);
      lighting.add(world.campX + 0.5 - 8 / TILE_PX, world.campY + 0.5 - 30 / TILE_PX, 1.5, 0.4);
      // Sealed vaults glow faintly through the dark: something to dig for.
      for (const v of world.vaults) {
        if (world.map.kind[v] !== Tile.Vault) continue;
        const vx = v % world.map.width;
        lighting.add(vx + 0.5, (v - vx) / world.map.width + 0.4, 2.5, 0.7, LightTint.Cyan);
        lighting.add(vx + 0.5, (v - vx) / world.map.width + 0.5, 1.3, 0.5, false);
      }
      // Nests glow faintly through the dark, so a lair shows before it is opened.
      for (const lair of world.lairs) {
        if (world.map.kind[world.map.index(lair.x, lair.y)] !== Tile.Nest) continue;
        lighting.add(lair.x + 0.5, lair.y + 0.5, 2.2, 0.45, LightTint.Warm);
      }
      // The Heartstone glows warmer and further: the goal of the dive.
      const heart = world.heart;
      if (heart >= 0 && world.map.kind[heart] === Tile.Heartstone) {
        const hx = heart % world.map.width;
        lighting.add(hx + 0.5, (heart - hx) / world.map.width + 0.4, 3.5 + flicker * 2, 0.8, LightTint.Warm);
      }
      // Each dwarf's lamp, flickering a little; candles on helmets show their flame.
      for (let i = 0; i < dwarves.count; i++) {
        if (dwarves.state[i] === DwarfState.Dead) continue;
        const x = lerp(dwarves.prevX[i] ?? 0, dwarves.x[i] ?? 0, alpha);
        const y = lerp(dwarves.prevY[i] ?? 0, dwarves.y[i] ?? 0, alpha);
        const flick = 0.06 * Math.sin(t * 7.3 + i * 2.1) + 0.04 * Math.sin(t * 17.9 + i);
        lighting.add(x, y - 0.3, 4 + flick * 3, 0.8 + flick, false);
        if (candles[i]) lighting.add(x, y - 22 / TILE_PX, 1.6, 0, LightTint.Warm);
        if (i === world.heartCarrier) lighting.add(x, y - 0.6, 3, 0.6, LightTint.Warm);
      }
      // Glowing mushrooms and crystals light a little round themselves, and
      // brightly where they grow, so they shine in the dark.
      terrain.glowsInView(camera, (tx, ty, kind) => {
        lighting.add(tx + 0.5, ty + 0.6, 2, 0.4, kind === 0 ? LightTint.Cyan : LightTint.Violet);
        lighting.add(tx + 0.5, ty + 0.5, 1.3, 0.5, false);
      });
      // Spore pockets and ember veins at the mine's faces glow too (found once a frame).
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

    // Eyes and shell spots glow, so enemies can be seen in the dark.
    // Goblins blink now and then.
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < enemies.count; i++) {
      const kind = enemies.kind[i] ?? 0;
      if (blinks(kind) && (step + (enemies.serial[i] ?? 0) * 53) % 240 < 6) continue;
      const x = lerp(enemies.prevX[i] ?? 0, enemies.x[i] ?? 0, alpha);
      const y = lerp(enemies.prevY[i] ?? 0, enemies.y[i] ?? 0, alpha);
      const flip = enemyFlip(i, x);
      const sx = camera.screenX(x * TILE_PX);
      const sy = camera.screenY(y * TILE_PX);
      const [gx, gy] = GLOW_CENTRE[kind] ?? [0, 0];
      if (eyesHidden(i, x * TILE_PX + (flip ? -gx : gx), y * TILE_PX + gy, y)) continue;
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

    // Dig orders, above the dark so they read anywhere: corner brackets and a pick.
    {
      const { map } = world;
      const x0 = Math.max(0, Math.floor(camera.worldX(0) / TILE_PX));
      const y0 = Math.max(0, Math.floor(camera.worldY(0) / TILE_PX));
      const x1 = Math.min(map.width - 1, Math.floor(camera.worldX(width) / TILE_PX));
      const y1 = Math.min(map.height - 1, Math.floor(camera.worldY(height) / TILE_PX));
      ctx.globalAlpha = 0.6 + 0.25 * Math.sin(now * 3);
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          const i = ty * map.width + tx;
          if (world.walls[i] === 1 && map.kind[i] === Tile.Floor) {
            const short = (world.stock[Resource.Stone] ?? 0) < WALL_STONE;
            drawWallOrder(ctx, camera.screenX(tx * TILE_PX), camera.screenY(ty * TILE_PX), zoom, (world.building[i] ?? 0) / hitPoints(Tile.Wall), short);
          }
          if (world.marked[i] !== 1 || !map.isMineable(i)) continue;
          drawOrder(ctx, camera.screenX(tx * TILE_PX), camera.screenY(ty * TILE_PX), zoom);
        }
      }
      ctx.globalAlpha = 1;
    }

    // Every dwarf's role over its head, above the dark (none once home after a retreat).
    for (let i = 0; i < dwarves.count; i++) {
      const state = dwarves.state[i];
      if (state === DwarfState.Home || state === DwarfState.Dead) continue;
      const marker = state === DwarfState.Guard ? Marker.Guard : dwarves.prospecting[i] ? Marker.Prospector : Marker.Delver;
      const x = lerp(dwarves.prevX[i] ?? 0, dwarves.x[i] ?? 0, alpha);
      const y = lerp(dwarves.prevY[i] ?? 0, dwarves.y[i] ?? 0, alpha);
      const sx = camera.screenX(x * TILE_PX - MARKER_SIZE / 2);
      const sy = camera.screenY(y * TILE_PX - MARKER_ABOVE);
      ctx.drawImage(markers, marker * MARKER_SIZE, 0, MARKER_SIZE, MARKER_SIZE, sx, sy, MARKER_SIZE * zoom, MARKER_SIZE * zoom);
      // A hurt dwarf shows how hurt, in a little bar under its marker (length, not only colour).
      const hp = dwarves.hp[i] ?? 0;
      const max = dwarves.maxHp[i] ?? 1;
      if (hp < max) {
        const bw = 10;
        const bx = camera.screenX(x * TILE_PX - bw / 2);
        const by = sy + (MARKER_SIZE + 1) * zoom;
        ctx.fillStyle = "#120e16";
        ctx.fillRect(bx - zoom, by - zoom, (bw + 2) * zoom, 3 * zoom);
        ctx.fillStyle = hp < 0.4 * max ? "#e0503a" : "#7ac05a";
        ctx.fillRect(bx, by, Math.max(1, Math.round((bw * hp) / max)) * zoom, zoom);
      }
    }

    hud.motion = motion;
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

  (window as unknown as { __mission: unknown }).__mission = { world, camera, hud, speed: () => speed };
  return {
    // The mission waits while the menu is open.
    update: () => {
      if (ui.menu.isOpen || hud.shopOpen) return;
      critters.update(camera, world.over || world.offer.length > 0 || world.oathOffer.length > 0 || world.incident >= 0 ? undefined : particles);
      for (let k = 0; k < speed && stepsThisFrame < MAX_STEPS_PER_FRAME; k++, stepsThisFrame++) {
        const before = world.step;
        world.update();
        if (world.step !== before) forebode();
        sounds.afterStep();
        effects.afterStep();
        moments();
        // A flood changes how the floor looks without changing the map.
        for (let k = 0; k < world.events.count; k++) {
          if (world.events.kind[k] === SimEvent.Flood) terrain.touch(Math.floor(world.events.x[k] ?? 0), Math.floor(world.events.y[k] ?? 0), 6);
        }
      }
    },
    render,
    tap,
    stroke,
    pan: (dx, dy) => camera.panBy(dx, dy),
    pinch: (zoom, x, y) => camera.zoomAt(zoom, x, y),
    zoomStep: (direction, x, y) => camera.zoomAt(camera.zoom + direction, x, y),
    zoom: () => camera.zoom,
    resize: (width, height) => camera.resize(width, height),
  };
}
