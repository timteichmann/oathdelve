// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town on the surface, in the same 3/4 view as the mine: the stores at
// the top, the buildings on a small map that pans and zooms, a stone menu
// for the tapped building, and the button to descend into the next mine.

import type { SoundId } from "../../art/sounds.ts";
import { HOUSE_STYLES, paintGrass, paintHouse, paintLevel, paintPath, paintPlot, paintRuneStone, paintShaft, paintTree } from "../../art/town.ts";
import type { AudioEngine } from "../../engine/audio.ts";
import { BakedLayer } from "../../engine/bake.ts";
import { Camera } from "../../engine/camera.ts";
import type { PixelFont } from "../../engine/font.ts";
import type { Scene } from "../../engine/scenes.ts";
import { type BuildingId, GOODS, type Progress } from "../../core/progress.ts";
import {
  buildingDef,
  inscribe,
  loadoutSlots,
  SMELT_COAL,
  SMELT_IRON,
  smelt,
  steelPerBatch,
  toggleLoadout,
  upgradeBlock,
  upgradeBuilding,
} from "../../core/town.ts";
import { type StringKey, t } from "../../lang/index.ts";
import { RUNES } from "../../sim/runes.ts";
import { type GameMenu, MENU_RESERVE } from "../ui/menu.ts";
import { type Panels, THEMES } from "../ui/panels.ts";

// Narrow and tall, so the whole town fits a portrait screen.
const WORLD_W = 192;
const WORLD_H = 448;
const LINE = 11;
const STONE = THEMES.stone;

/** Top-left of each building's 40 x 40 box, and of the shaft's 48 x 48 box. */
const SPOTS: Readonly<Record<BuildingId, readonly [number, number]>> = {
  hall: [76, 64],
  tavern: [14, 140],
  smithy: [138, 140],
  smelter: [14, 230],
  runestone: [138, 230],
};
const SHAFT: readonly [number, number] = [72, 316];
const TREES: readonly (readonly [number, number])[] = [
  [16, 60], [44, 90], [170, 56], [150, 100], [10, 330], [182, 340], [40, 402], [160, 412], [20, 440], [120, 438],
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const inside = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

type Tone = "text" | "faded" | "accent" | "danger";

export function townScene(
  progress: Progress,
  view: { readonly width: number; readonly height: number },
  ui: { readonly font: PixelFont; readonly panels: Panels; readonly menu: GameMenu; readonly audio: AudioEngine<SoundId> },
  actions: { readonly save: () => void; readonly descend: () => void },
): Scene {
  const { font, panels, audio } = ui;
  audio.ambience("amb.town");
  const descend = (): void => {
    audio.play("town.descend");
    actions.descend();
  };
  /** Plays `sound` if `done`, or the knock for "not possible". */
  const result = (done: boolean, sound: SoundId): void => audio.play(done ? sound : "ui.denied");
  const camera = new Camera(WORLD_W, WORLD_H, view.width, view.height, 1, 3);
  camera.centreOn(WORLD_W / 2, WORLD_H / 2 - 20);
  const ground = new BakedLayer();
  let open: BuildingId | undefined;
  /** The rune picked in the rune stone's list, to read about before acting. */
  let selectedRune: string | undefined;
  /** Tap targets of the current frame, checked in order. */
  let targets: { rect: Rect; action: () => void }[] = [];

  const text = (ctx: CanvasRenderingContext2D, s: string, x: number, y: number, tone: Tone = "text", align: "left" | "center" | "right" = "left"): void => {
    font.draw(ctx, s, x, y, { color: STONE[tone], align, ...(STONE.shadow ? { shadow: STONE.shadow } : {}) });
  };

  const button = (ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number, tone: Tone, action: (() => void) | undefined): void => {
    panels.draw(ctx, "stone", x, y, w, 22);
    text(ctx, label, x + (w >> 1), y + 7, action ? tone : "faded", "center");
    // A disabled button answers with a dull knock.
    targets.push({ rect: { x, y, w, h: 22 }, action: action ?? (() => audio.play("ui.denied")) });
  };

  const changed = (): void => actions.save();

  const paintTown = (ctx: Parameters<typeof paintGrass>[0]): void => {
    paintGrass(ctx, WORLD_W, WORLD_H, 7);
    const centre: [number, number] = [96, 214];
    for (const id of Object.keys(SPOTS) as BuildingId[]) {
      const [x, y] = SPOTS[id];
      paintPath(ctx, x + 20, y + 38, centre[0], centre[1]);
    }
    paintPath(ctx, centre[0], centre[1], SHAFT[0] + 24, SHAFT[1] + 30);
    for (const [x, y] of TREES) paintTree(ctx, x, y);
    for (const id of Object.keys(SPOTS) as BuildingId[]) {
      const [x, y] = SPOTS[id];
      const level = progress.buildings[id];
      if (level === 0) paintPlot(ctx, x, y);
      else if (id === "runestone") paintRuneStone(ctx, x, y);
      else paintHouse(ctx, x, y, HOUSE_STYLES[id] ?? HOUSE_STYLES["hall"]!);
      paintLevel(ctx, x + 20, y + 44, level);
    }
    paintShaft(ctx, SHAFT[0], SHAFT[1]);
  };

  const drawStores = (ctx: CanvasRenderingContext2D, width: number): number => {
    const items = GOODS.filter((g) => progress.goods[g] > 0 || g === "stone").map((g) => `${t(`good.${g}` as StringKey)} ${progress.goods[g]}`);
    items.push(t("town.scrolls", { scrolls: progress.scrolls }));
    const w = width - 4 - MENU_RESERVE;
    const inner = STONE.interior(w, 100);
    const lines: string[] = [];
    for (const item of items) {
      const last = lines[lines.length - 1];
      if (last !== undefined && font.measure(`${last}  ${item}`) <= inner.w) lines[lines.length - 1] = `${last}  ${item}`;
      else lines.push(item);
    }
    const h = lines.length * LINE + 2 * inner.y - 1;
    panels.draw(ctx, "stone", 2, 2, w, h);
    lines.forEach((line, k) => text(ctx, line, 2 + inner.x, 2 + inner.y + k * LINE, k === lines.length - 1 ? "accent" : "text"));
    return h + 2;
  };

  const drawBottom = (ctx: CanvasRenderingContext2D, width: number, height: number): void => {
    const h = 32;
    const y = height - h - 2;
    const bw = 64;
    const info = { x: 2, y, w: width - 6 - bw, h };
    panels.draw(ctx, "stone", info.x, info.y, info.w, info.h);
    const inner = STONE.interior(info.w, h);
    const names = progress.loadout.map((id) => t(`rune.${id}.name` as StringKey).split(",")[0] ?? id);
    const loadout = t("town.loadout", { runes: names.length > 0 ? names.join(", ") : t("town.noRunes") });
    font.wrap(loadout, inner.w).slice(0, 2).forEach((line, k) => text(ctx, line, info.x + inner.x, info.y + inner.y + k * LINE, k === 0 ? "text" : "faded"));
    panels.draw(ctx, "stone", width - 2 - bw, y, bw, h);
    text(ctx, t("town.descend"), width - 2 - (bw >> 1), y + 12, "accent", "center");
    targets.push({ rect: { x: width - 2 - bw, y, w: bw, h }, action: descend });
  };

  const drawMenu = (ctx: CanvasRenderingContext2D, id: BuildingId, width: number, height: number): void => {
    ctx.fillStyle = "rgba(8, 5, 12, 0.6)";
    ctx.fillRect(0, 0, width, height);
    const w = Math.min(width - 10, 180);
    const inner = STONE.interior(w, 100);
    const def = buildingDef(id);
    const level = progress.buildings[id];
    const block = upgradeBlock(progress, id);
    const body: { s: string; tone: Tone }[] = [];
    const add = (s: string, tone: Tone = "text"): void => {
      for (const line of font.wrap(s, inner.w)) body.push({ s: line, tone });
    };
    add(t(`building.${id}.name` as StringKey), "accent");
    add(level > 0 ? t("town.level", { level, max: def.maxLevel }) : t("town.notBuilt"), "faded");
    add(t(`building.${id}.text` as StringKey), "faded");
    if (block === "max") add(t("town.maxed"));
    else {
      body.push({ s: "", tone: "text" });
      add(t("town.cost"));
      for (const [good, need] of Object.entries(def.cost(level + 1))) {
        if (!need) continue;
        const have = progress.goods[good as keyof Progress["goods"]] ?? 0;
        add(`  ${t(`good.${good}` as StringKey)} ${Math.min(have, need)}/${need}`, have >= need ? "text" : "danger");
      }
      if (block === "hall") add(t("town.needHall"), "danger");
    }
    if (id === "smelter" && level > 0) {
      body.push({ s: "", tone: "text" });
      add(t("town.smeltText", { iron: SMELT_IRON, coal: SMELT_COAL, steel: steelPerBatch(level) }), "faded");
    }
    const runeRows = id === "runestone" && level > 0 ? RUNES.length : 0;
    const selected = runeRows > 0 ? RUNES.find((r) => r.id === selectedRune) : undefined;
    const runeText = selected ? font.wrap(t(`rune.${selected.id}.text` as StringKey), inner.w) : [];
    const buttonsH = 26 + (id === "smelter" && level > 0 ? 26 : 0) + (selected ? 26 : 0);
    const runesH = runeRows > 0 ? (runeRows + 1) * LINE + 4 + (runeText.length > 0 ? runeText.length * LINE + 4 : 0) : 0;
    const h = body.length * LINE + runesH + buttonsH + 2 * inner.y + 22;
    const x = Math.floor((width - w) / 2);
    const y = Math.max(4, Math.floor((height - h) / 2));
    panels.draw(ctx, "stone", x, y, w, h);
    let ty = y + inner.y;
    for (const line of body) {
      text(ctx, line.s, x + inner.x, ty, line.tone);
      ty += LINE;
    }
    if (runeRows > 0) {
      ty += 4;
      text(ctx, t("town.runes", { slots: loadoutSlots(progress) }), x + inner.x, ty, "accent");
      ty += LINE;
      for (const rune of RUNES) {
        const owned = progress.runes.includes(rune.id);
        const taken = progress.loadout.includes(rune.id);
        const name = t(`rune.${rune.id}.name` as StringKey);
        const state = owned ? t(taken ? "town.taken" : "town.take") : rune.cost === 1 ? t("town.inscribe1") : t("town.inscribe", { cost: rune.cost });
        const affordable = owned || progress.scrolls >= rune.cost;
        const isSelected = rune.id === selectedRune;
        if (isSelected) {
          ctx.fillStyle = "rgba(240, 200, 96, 0.18)";
          ctx.fillRect(x + inner.x - 2, ty - 2, inner.w + 4, LINE);
        }
        text(ctx, name, x + inner.x, ty, isSelected ? "accent" : owned ? "text" : "faded");
        text(ctx, state, x + inner.x + inner.w, ty, taken ? "accent" : affordable ? "text" : "danger", "right");
        const row = { x: x + inner.x, y: ty - 1, w: inner.w, h: LINE };
        targets.push({
          rect: row,
          action: () => {
            selectedRune = rune.id;
            audio.play("ui.tap");
          },
        });
        ty += LINE;
      }
      if (runeText.length > 0) {
        ty += 4;
        for (const line of runeText) {
          text(ctx, line, x + inner.x, ty, "faded");
          ty += LINE;
        }
      }
    }
    ty += 4;
    const bw = w - 2 * inner.x;
    if (selected) {
      const owned = progress.runes.includes(selected.id);
      const taken = progress.loadout.includes(selected.id);
      const label = !owned
        ? selected.cost === 1
          ? t("town.inscribeRune1")
          : t("town.inscribeRune", { cost: selected.cost })
        : taken
          ? t("town.leaveRune")
          : t("town.takeRune");
      const possible = owned
        ? taken || progress.loadout.length < loadoutSlots(progress)
        : progress.scrolls >= selected.cost;
      button(ctx, label, x + inner.x, ty, bw, "accent", possible
        ? () => {
            const done = owned ? toggleLoadout(progress, selected.id) : inscribe(progress, selected.id);
            result(done, owned ? "town.rune" : "town.inscribe");
            if (done) changed();
          }
        : undefined);
      ty += 26;
    }
    if (id === "smelter" && level > 0) {
      button(ctx, t("town.smelt"), x + inner.x, ty, bw, "accent", () => {
        const done = smelt(progress) > 0;
        result(done, "town.smelt");
        if (done) changed();
      });
      ty += 26;
    }
    const label = level === 0 ? t("town.build") : t("town.upgrade", { level: level + 1 });
    if (block !== "max") {
      button(ctx, label, x + inner.x, ty, bw, "accent", block === undefined
        ? () => {
            const done = upgradeBuilding(progress, id);
            result(done, "town.build");
            if (done) changed();
          }
        : undefined);
    }
    ty += 26;
    button(ctx, t("town.close"), x + inner.x, ty, bw, "text", () => {
      audio.play("ui.close");
      open = undefined;
      selectedRune = undefined;
    });
  };

  const render = (ctx: CanvasRenderingContext2D, width: number, height: number): void => {
    targets = [];
    ctx.fillStyle = "#2f4a2a";
    ctx.fillRect(0, 0, width, height);
    const key = Object.values(progress.buildings).join(",");
    const image = ground.get(key, WORLD_W, WORLD_H, paintTown);
    ctx.drawImage(image, camera.screenX(0), camera.screenY(0), WORLD_W * camera.zoom, WORLD_H * camera.zoom);
    drawStores(ctx, width);
    if (open) drawMenu(ctx, open, width, height);
    else drawBottom(ctx, width, height);
    ui.menu.draw(ctx, width, height);
  };

  const tap = (x: number, y: number): void => {
    if (ui.menu.tap(x, y)) return;
    for (const target of targets) {
      if (inside(target.rect, x, y)) {
        target.action();
        return;
      }
    }
    if (open) return;
    const wx = camera.worldX(x);
    const wy = camera.worldY(y);
    for (const id of Object.keys(SPOTS) as BuildingId[]) {
      const [bx, by] = SPOTS[id];
      if (wx >= bx && wy >= by && wx < bx + 40 && wy < by + 48) {
        open = id;
        audio.play("ui.open");
      }
    }
    if (wx >= SHAFT[0] && wy >= SHAFT[1] && wx < SHAFT[0] + 48 && wy < SHAFT[1] + 48) descend();
  };

  (window as unknown as { __town: unknown }).__town = { progress, camera, open: (id: BuildingId) => (open = id) };
  return {
    render,
    tap,
    pan: (dx, dy) => camera.panBy(dx, dy),
    pinch: (zoom, x, y) => camera.zoomAt(zoom, x, y),
    zoomStep: (direction, x, y) => camera.zoomAt(camera.zoom + direction, x, y),
    zoom: () => camera.zoom,
    resize: (width, height) => camera.resize(width, height),
  };
}
