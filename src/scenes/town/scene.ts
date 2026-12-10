// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town on the surface, in the same 3/4 view as the mine: the stores at
// the top, the buildings on a small map that pans and zooms, a stone menu
// for the tapped building, and the button to descend into the next mine.

import type { SoundId } from "../../art/sounds.ts";
import { type LightKind, BOXES, POND, TOWN_H, TOWN_W, townChimneys, townFolk, townLights, townStage, WATERFALL } from "../../art/town.ts";
import type { AudioEngine } from "../../engine/audio.ts";
import { bake, BakedLayer } from "../../engine/bake.ts";
import { Camera } from "../../engine/camera.ts";
import type { PixelFont } from "../../engine/font.ts";
import type { Scene } from "../../engine/scenes.ts";
import { type BuildingId, GOODS, type Progress } from "../../core/progress.ts";
import {
  buildingDef,
  chooseDive,
  inscribe,
  loadoutSlots,
  nextRankCost,
  runeRank,
  SMELT_COAL,
  SMELT_IRON,
  smelt,
  SMELT_TRANCHES,
  smeltable,
  steelPerBatch,
  toggleLoadout,
  upgradeBlock,
  upgradeBuilding,
} from "../../core/town.ts";
import { type StringKey, t } from "../../lang/index.ts";
import { canDaily, dailyModifier, dayNumber } from "../../core/daily.ts";
import { unlockName } from "../../core/ledger.ts";
import { bandOf, fillRoster, rankOf, toggleBand, troopSize } from "../../core/roster.ts";
import { bandLimit } from "../../sim/setup.ts";
import { newlyOpen, openedBy, snapshot } from "../../core/unlocks.ts";
import { newsOf } from "./news.ts";
import { BIOMES, biomeOf } from "../../sim/biomes.ts";
import { MAX_RANK, RUNES, runeStrength } from "../../sim/runes.ts";
import { roman } from "../mission/hud.ts";
import { type GameMenu, MENU_RESERVE } from "../ui/menu.ts";
import { type Panels, THEMES } from "../ui/panels.ts";
import { Mode, Particles } from "../../fx/particles.ts";
import { Villagers } from "./villagers.ts";
import { TownLayers } from "./layers.ts";
import { TownCritters } from "./critters.ts";
import { DepthOrder } from "../../engine/depth.ts";

const WORLD_W = TOWN_W;
const WORLD_H = TOWN_H;
const LINE = 11;
const STONE = THEMES.stone;
/** How long the word of a new town stage shows (ms). */
const STAGE_UP_MS = 4500;
/** Dusk over the town, lifted where lights burn. */
const DUSK = "rgba(36, 24, 72, 0.32)";
/** Glow colours by kind of light. */
const GLOW: Readonly<Record<LightKind, string>> = {
  window: "rgba(255, 160, 80, 0.3)",
  fire: "rgba(255, 150, 60, 0.45)",
  forge: "rgba(255, 120, 40, 0.45)",
  rune: "rgba(110, 240, 230, 0.35)",
  lamp: "rgba(255, 150, 70, 0.28)",
};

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
  actions: { readonly save: () => void; readonly descend: () => void; readonly daily?: () => void; readonly news?: readonly string[] },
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
  const layers = new TownLayers();
  /** Folk (and animals) in depth order, each frame. */
  const depth = new DepthOrder();
  const dusk = new BakedLayer();
  const glows = Object.fromEntries(
    Object.entries(GLOW).map(([kind, colour]) => [
      kind,
      bake(32, 32, (ctx) => {
        const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, colour);
        g.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 32, 32);
      }),
    ]),
  ) as Record<LightKind, ImageBitmap>;
  let villagers = new Villagers(townFolk(progress.buildings));
  let critters = new TownCritters(townStage(progress.buildings));
  /** The town grew a stage: what it became, and until when (ms) to say so. */
  let stageUp: { stage: number; until: number } | undefined;
  /** News from below (after a dive, or a building's new level), until tapped away. */
  let news: string[] = [...(actions.news ?? [])];
  const particles = new Particles(256);
  let ticks = 0;
  let open: BuildingId | undefined;
  /** The rune picked in the rune stone's list, to read about before acting. */
  let selectedRune: string | undefined;
  /** The daily tablet, baked. */
  const dailyTablet = new BakedLayer();
  /** Until when a tap on the daily tablet starts the daily dive (ms). */
  let dailyArmedUntil = 0;
  /** The dwarf whose trait the tavern shows. */
  let selectedDwarf: number | undefined;
  /** How far the open building's menu is scrolled (screen px), and how far it can be. */
  let menuScroll = 0;
  let menuScrollMax = 0;
  /** Tap targets of the current frame, checked in order. */
  let targets: { rect: Rect; action: () => void }[] = [];

  const text = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, s: string, x: number, y: number, tone: Tone = "text", align: "left" | "center" | "right" = "left"): void => {
    font.draw(ctx, s, x, y, { color: STONE[tone], align, ...(STONE.shadow ? { shadow: STONE.shadow } : {}) });
  };

  const button = (ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number, tone: Tone, action: (() => void) | undefined): void => {
    panels.draw(ctx, "stone", x, y, w, 22);
    text(ctx, label, x + (w >> 1), y + 7, action ? tone : "faded", "center");
    // A disabled button answers with a dull knock.
    targets.push({ rect: { x, y, w, h: 22 }, action: action ?? (() => audio.play("ui.denied")) });
  };

  const changed = (): void => actions.save();

  /** Word that the town grew a stage, on a tablet under the stores. */
  const drawStageUp = (ctx: CanvasRenderingContext2D, width: number, y: number, stage: number): void => {
    const lines = [t(`town.stage.${stage}` as StringKey), t("town.stageUp")];
    const w = Math.min(width - 16, 170);
    const inner = STONE.interior(w, 40);
    const h = lines.length * LINE + 2 * inner.y;
    const x = Math.floor((width - w) / 2);
    panels.draw(ctx, "stone", x, y, w, h);
    lines.forEach((line, k) => text(ctx, line, x + (w >> 1), y + inner.y + k * LINE, k === 0 ? "accent" : "faded", "center"));
  };

  /** The news tablet, under the stores: a few lines; a tap puts it away. */
  const drawNews = (ctx: CanvasRenderingContext2D, width: number, y: number): void => {
    const w = Math.min(width - 16, 176);
    const inner = STONE.interior(w, 40);
    const lines = [t("news.title"), ...news.slice(0, 6).flatMap((line) => font.wrap(line, inner.w))];
    const h = lines.length * LINE + 2 * inner.y;
    const x = Math.floor((width - w) / 2);
    panels.draw(ctx, "stone", x, y, w, h);
    lines.forEach((line, k) => text(ctx, line, x + (k === 0 ? w >> 1 : inner.x), y + inner.y + k * LINE, k === 0 ? "accent" : "text", k === 0 ? "center" : "left"));
    targets.push({
      rect: { x, y, w, h },
      action: () => {
        news = [];
        audio.play("ui.close");
      },
    });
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
    const biome = BIOMES[biomeOf(progress.dive)];
    text(ctx, t("town.biome", { name: t(`biome.${biome?.id ?? "halls"}.short` as StringKey) }), info.x + inner.x, info.y + inner.y, "text");
    const shown = font.wrap(loadout, inner.w);
    text(ctx, (shown[0] ?? "") + (shown.length > 1 ? "..." : ""), info.x + inner.x, info.y + inner.y + LINE, "faded");
    panels.draw(ctx, "stone", width - 2 - bw, y, bw, h);
    text(ctx, t("town.descend"), width - 2 - (bw >> 1), y + 12, "accent", "center");
    targets.push({ rect: { x: width - 2 - bw, y, w: bw, h }, action: descend });

    // The daily dive, on a tablet above the info: once a day, armed by a first tap.
    const dy = y - h - 2;
    if (actions.daily) {
      const day = dayNumber(Date.now());
      const open = canDaily(progress, day);
      const modifier = dailyModifier(day);
      const armed = open && performance.now() < dailyArmedUntil;
      // Baked, and baked again only when it changes: its text would cost every frame.
      const key = `${open}|${armed}|${modifier}|${progress.daily.score}|${progress.daily.best}|${info.w}`;
      const tablet = dailyTablet.get(key, info.w, h, (c) => {
        panels.draw(c, "stone", 0, 0, info.w, h);
        text(c, t("daily.title", { name: t(`modifier.${modifier}.name` as StringKey) }), inner.x, inner.y, open ? "accent" : "faded");
        const second = !open
          ? t("daily.done", { score: progress.daily.score, best: progress.daily.best })
          : armed
            ? t("daily.sure")
            : t(`modifier.${modifier}.text` as StringKey);
        const fitted = font.wrap(second, inner.w);
        text(c, (fitted[0] ?? "") + (fitted.length > 1 ? ".." : ""), inner.x, inner.y + LINE, armed ? "danger" : "faded");
      });
      ctx.drawImage(tablet, info.x, dy);
      targets.push({
        rect: { x: info.x, y: dy, w: info.w, h },
        action: () => {
          if (!open) {
            audio.play("ui.denied");
            return;
          }
          if (armed) {
            dailyArmedUntil = 0;
            audio.play("town.descend");
            actions.daily?.();
            return;
          }
          dailyArmedUntil = performance.now() + 3000;
          audio.play("mission.recallArm");
        },
      });
    }

    // The depth of the next dive, on a tablet above: its halves go shallower or deeper.
    const dx = width - 2 - bw;
    panels.draw(ctx, "stone", dx, dy, bw, h);
    text(ctx, t("town.depth"), dx + (bw >> 1), dy + inner.y, "faded", "center");
    const ly = dy + inner.y + LINE;
    text(ctx, "-", dx + 9, ly, progress.dive > 1 ? "accent" : "faded", "center");
    text(ctx, t("town.depthOf", { dive: progress.dive, depth: progress.depth }), dx + (bw >> 1), ly, "text", "center");
    text(ctx, "+", dx + bw - 9, ly, progress.dive < progress.depth ? "accent" : "faded", "center");
    const dive = (step: number) => (): void => {
      const done = chooseDive(progress, progress.dive + step);
      result(done, "ui.tap");
      if (done) changed();
    };
    targets.push({ rect: { x: dx, y: dy, w: bw >> 1, h }, action: dive(-1) });
    targets.push({ rect: { x: dx + (bw >> 1), y: dy, w: bw - (bw >> 1), h }, action: dive(1) });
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
      const brings = openedBy(id, level + 1);
      if (brings.length > 0) add(t("town.brings", { things: brings.map(unlockName).join(", ") }), "faded");
    }
    if (id === "smelter" && level > 0) {
      body.push({ s: "", tone: "text" });
      add(t("town.smeltText", { iron: SMELT_IRON, coal: SMELT_COAL, steel: steelPerBatch(level) }), "faded");
      add(t("town.smeltable", { batches: smeltable(progress) }), "faded");
    }
    const runeRows = id === "runestone" && level > 0 ? RUNES.length : 0;
    const selected = runeRows > 0 ? RUNES.find((r) => r.id === selectedRune) : undefined;
    const selectedRank = selected ? runeRank(progress, selected.id) : 0;
    const deepenCost = selected ? nextRankCost(progress, selected.id) : undefined;
    const runeText = selected
      ? [
          ...font.wrap(t(`rune.${selected.id}.text` as StringKey), inner.w),
          ...(selectedRank > 0 ? font.wrap(t("town.runeRank", { rank: roman(selectedRank), max: roman(MAX_RANK), strength: runeStrength(selectedRank) }), inner.w) : []),
        ]
      : [];
    const deepenButton = selectedRank > 0 && deepenCost !== undefined;
    // The tavern lists the roster (two lines a dwarf, the band marked) and what the last tapped dwarf's trait and weapon do.
    const troop = id === "tavern" ? progress.roster : [];
    const inBand = new Set(bandOf(progress).map((d) => d.id));
    const chosen = troop.find((d) => d.id === selectedDwarf);
    const traitText = chosen ? [...font.wrap(t(`weapon.${chosen.weapon}.text` as StringKey), inner.w), ...font.wrap(t(`trait.${chosen.trait}.text` as StringKey), inner.w)] : [];
    const rosterH = troop.length > 0 ? (1 + font.wrap(t("roster.hint"), inner.w).length + 2 * troop.length + traitText.length) * LINE + 12 : 0;
    const buttonsH = 26 + (id === "smelter" && level > 0 ? 26 : 0) + (selected ? 26 : 0) + (deepenButton ? 26 : 0);
    const runesH = runeRows > 0 ? (runeRows + 1) * LINE + 4 + (runeText.length > 0 ? runeText.length * LINE + 4 : 0) : 0;
    const h = body.length * LINE + runesH + rosterH + buttonsH + 2 * inner.y + 22;
    const x = Math.floor((width - w) / 2);
    // Too tall for the screen: it scrolls (drag), from its top edge down to its bottom edge.
    const room = height - 8;
    menuScrollMax = Math.max(0, h - room);
    menuScroll = Math.max(0, Math.min(menuScrollMax, menuScroll));
    const y = menuScrollMax > 0 ? 4 - Math.round(menuScroll) : Math.floor((height - h) / 2);
    panels.draw(ctx, "stone", x, y, w, h);
    let ty = y + inner.y;
    for (const line of body) {
      text(ctx, line.s, x + inner.x, ty, line.tone);
      ty += LINE;
    }
    if (troop.length > 0) {
      ty += 4;
      text(ctx, t("roster.title", { n: inBand.size, max: bandLimit(progress.buildings.tavern) }), x + inner.x, ty, "accent");
      ty += LINE;
      for (const line of font.wrap(t("roster.hint"), inner.w)) {
        text(ctx, line, x + inner.x, ty, "faded");
        ty += LINE;
      }
      for (const dwarf of troop) {
        const rank = rankOf(dwarf.renown);
        const going = inBand.has(dwarf.id);
        if (going) {
          ctx.fillStyle = "rgba(240, 200, 96, 0.18)";
          ctx.fillRect(x + inner.x - 2, ty - 2, inner.w + 4, 2 * LINE);
        }
        // In the band: a mark before the name too, not only the light behind it.
        text(ctx, `${going ? "> " : "  "}${dwarf.name}`, x + inner.x, ty, going ? "accent" : "faded");
        text(ctx, rank > 0 ? t("roster.rank", { rank: roman(rank) }) : t("roster.recruit"), x + inner.x + inner.w, ty, rank > 0 ? "text" : "faded", "right");
        text(ctx, `${t(`weapon.${dwarf.weapon}.name` as StringKey)}, ${t(`trait.${dwarf.trait}.name` as StringKey)}`, x + inner.x + 10, ty + LINE, going ? "text" : "faded");
        text(ctx, t("roster.dives", { dives: dwarf.dives, wins: dwarf.wins }), x + inner.x + inner.w, ty + LINE, "faded", "right");
        targets.push({
          rect: { x: x + inner.x, y: ty - 1, w: inner.w, h: 2 * LINE },
          action: () => {
            selectedDwarf = dwarf.id;
            const changed = toggleBand(progress, dwarf.id);
            if (changed) actions.save();
            audio.play(changed ? (inBand.has(dwarf.id) ? "ui.off" : "ui.on") : "ui.denied");
          },
        });
        ty += 2 * LINE;
      }
      for (const line of traitText) {
        text(ctx, line, x + inner.x, ty, "text");
        ty += LINE;
      }
      ty += 4;
    }
    if (runeRows > 0) {
      ty += 4;
      text(ctx, t("town.runes", { slots: loadoutSlots(progress) }), x + inner.x, ty, "accent");
      ty += LINE;
      for (const rune of RUNES) {
        const rank = runeRank(progress, rune.id);
        const owned = rank > 0;
        const taken = progress.loadout.includes(rune.id);
        const name = t(`rune.${rune.id}.name` as StringKey);
        const state = owned
          ? `${roman(rank)} ${t(taken ? "town.taken" : "town.take")}`
          : rune.cost === 1
            ? t("town.inscribe1")
            : t("town.inscribe", { cost: rune.cost });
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
      const owned = selectedRank > 0;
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
      if (deepenButton) {
        const label = t("town.deepenRune", { rank: roman(selectedRank + 1), cost: deepenCost });
        button(ctx, label, x + inner.x, ty, bw, "accent", progress.scrolls >= deepenCost
          ? () => {
              const done = inscribe(progress, selected.id);
              result(done, "town.inscribe");
              if (done) changed();
            }
          : undefined);
        ty += 26;
      }
    }
    if (id === "smelter" && level > 0) {
      // One button per tranche of batches, side by side.
      const gap = 3;
      const tw = Math.floor((bw - gap * (SMELT_TRANCHES.length - 1)) / SMELT_TRANCHES.length);
      const can = smeltable(progress);
      SMELT_TRANCHES.forEach((batches, k) => {
        const bx = x + inner.x + k * (tw + gap);
        button(ctx, t("town.smeltBatches", { batches }), bx, ty, k === SMELT_TRANCHES.length - 1 ? bw - k * (tw + gap) : tw, "accent", can >= batches
          ? () => {
              const done = smelt(progress, batches) > 0;
              result(done, "town.smelt");
              if (done) changed();
            }
          : undefined);
      });
      ty += 26;
    }
    const label = level === 0 ? t("town.build") : t("town.upgrade", { level: level + 1 });
    if (block !== "max") {
      button(ctx, label, x + inner.x, ty, bw, "accent", block === undefined
        ? () => {
            const before = townStage(progress.buildings);
            const was = snapshot(progress);
            const done = upgradeBuilding(progress, id);
            result(done, "town.build");
            if (!done) return;
            // A bigger tavern feeds more dwarves: recruits come at once.
            fillRoster(progress, troopSize(progress));
            news = newsOf(undefined, newlyOpen(was, progress));
            changed();
            const after = townStage(progress.buildings);
            villagers = new Villagers(townFolk(progress.buildings));
            if (after > before) critters = new TownCritters(after);
            if (after > before) {
              // A new stage: a fanfare, a cloud of dust over the town, and word of it.
              audio.play("mission.won");
              stageUp = { stage: after, until: performance.now() + STAGE_UP_MS };
              for (let k = 0; k < 40; k++) {
                particles.add(Mode.Puff, "#c8b8a8", Math.random() * WORLD_W, 110 + Math.random() * 300, 0, 0.1 + Math.random() * 0.1, 0, 0.12 + Math.random() * 0.1, 160, 4);
              }
            }
          }
        : undefined);
    }
    ty += 26;
    button(ctx, t("town.close"), x + inner.x, ty, bw, "text", () => {
      audio.play("ui.close");
      open = undefined;
      selectedRune = undefined;
      selectedDwarf = undefined;
    });
  };

  const update = (): void => {
    ticks++;
    villagers.update();
    critters.update(villagers, particles);
    // Spray where the falls meet the pool, and glints on the water.
    if (Math.random() < 0.35) {
      particles.add(Mode.Puff, "#e0f0ff", WATERFALL.x + 1 + Math.random() * (WATERFALL.w - 2), WATERFALL.bottom - 1, 1, (Math.random() - 0.5) * 0.3, Math.random() * 0.12, 0.08 + Math.random() * 0.08, 30 + Math.random() * 30, 2);
    }
    if (Math.random() < 0.04) {
      const a = Math.random() * Math.PI * 2;
      particles.add(Mode.Glow, "#5a7a9a", POND.x + Math.cos(a) * POND.rx * 0.7 * Math.random(), POND.y + 2 + Math.sin(a) * POND.ry * 0.5, 0, 0, 0, 0, 40);
    }
    const levels = progress.buildings;
    // Smoke from the chimneys; sparks at the forge; motes round the rune.
    for (const [x, y, dark] of townChimneys(levels)) {
      if (Math.random() < 0.12) particles.add(Mode.Puff, dark ? "#4a4450" : "#c8c0c8", x + 2 + Math.random() * 2, y, 0, 0.12 + Math.random() * 0.08, 0, 0.18 + Math.random() * 0.1, 140, 3);
    }
    if (levels.smithy > 0 && Math.random() < 0.06) {
      const b = BOXES.smithy;
      particles.burst(3, Mode.Glow, ["#ffd060", "#ff9a3a"], b.x + 42, b.y + b.h - 4, 6, 0.6, 0.9, 25);
    }
    if (levels.runestone > 0 && Math.random() < 0.05) {
      const b = BOXES.runestone;
      particles.add(Mode.Glow, "#7ff0e8", b.x + b.w / 2 + (Math.random() - 0.5) * 30, b.y + b.h - 10, 0, 0, 0, 0.15 + Math.random() * 0.1, 120);
    }
    particles.update();
  };

  const render = (ctx: CanvasRenderingContext2D, width: number, height: number): void => {
    targets = [];
    ctx.fillStyle = "#2a2440";
    ctx.fillRect(0, 0, width, height);
    const levels = progress.buildings;
    const key = Object.values(levels).join(",");
    const zoom = camera.zoom;
    const { ground, props } = layers.get(levels);
    ctx.drawImage(ground, camera.screenX(0), camera.screenY(0), WORLD_W * zoom, WORLD_H * zoom);

    // The waterfall's sheen runs down.
    ctx.fillStyle = "rgba(230, 245, 255, 0.55)";
    for (let k = 0; k < 6; k++) {
      const x = WATERFALL.x + 1 + ((k * 5) % (WATERFALL.w - 2));
      const y = WATERFALL.top + ((ticks * 1.5 + k * 23) % (WATERFALL.bottom - WATERFALL.top - 6));
      ctx.fillRect(camera.screenX(x), camera.screenY(y), zoom, 4 * zoom);
    }

    // Props and folk back to front: each walker between the props behind and in front of it.
    depth.clear();
    for (let k = 0; k < villagers.count; k++) depth.add(villagers.foot(k), 0, k);
    for (let k = 0; k < critters.count; k++) depth.add(critters.foot(k), 1, k);
    depth.sort();
    let next = 0;
    const propsTo = (foot: number): void => {
      for (; next < props.length && (props[next]?.foot ?? 0) <= foot; next++) {
        const prop = props[next];
        if (prop) ctx.drawImage(prop.image, camera.screenX(prop.x), camera.screenY(prop.y), prop.image.width * zoom, prop.image.height * zoom);
      }
    };
    for (let k = 0; k < depth.count; k++) {
      propsTo(depth.footAt(k) - 1);
      const i = depth.indexAt(k);
      if (depth.groupAt(k) === 0) villagers.draw(ctx, i, camera.screenX(Math.round(villagers.x(i))), camera.screenY(villagers.foot(i)), zoom);
      else critters.draw(ctx, i, camera.screenX(critters.x(i)), camera.screenY(critters.foot(i)), zoom);
    }
    propsTo(Infinity);
    critters.drawAir(ctx, camera);
    particles.draw(ctx, camera, false);

    // Dusk, lifted round the lights, then the lights' glow, flickering.
    const lights = townLights(levels);
    const shade = dusk.get(key, WORLD_W, WORLD_H, (c) => {
      c.fillStyle = DUSK;
      c.fillRect(0, 0, WORLD_W, WORLD_H);
      // The last of the sun from the west warms that side a little.
      const sun = c.createLinearGradient(0, 0, WORLD_W * 0.7, 0);
      sun.addColorStop(0, "rgba(150, 80, 50, 0.14)");
      sun.addColorStop(1, "rgba(150, 80, 50, 0)");
      c.fillStyle = sun;
      c.fillRect(0, 0, WORLD_W, WORLD_H);
      c.globalCompositeOperation = "destination-out";
      for (const light of lights) {
        const g = c.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
        g.addColorStop(0, "rgba(0, 0, 0, 0.9)");
        g.addColorStop(1, "rgba(0, 0, 0, 0)");
        c.fillStyle = g;
        c.fillRect(light.x - light.radius, light.y - light.radius, light.radius * 2, light.radius * 2);
      }
    });
    ctx.drawImage(shade, camera.screenX(0), camera.screenY(0), WORLD_W * zoom, WORLD_H * zoom);
    ctx.globalCompositeOperation = "lighter";
    const t = performance.now() / 1000;
    lights.forEach((light, k) => {
      const flicker = light.kind === "fire" || light.kind === "forge" ? 0.85 + 0.1 * Math.sin(t * 9 + k) + 0.05 * Math.sin(t * 23 + k * 3) : light.kind === "rune" ? 0.75 + 0.25 * Math.sin(t * 1.6) : 1;
      const size = light.radius * 1.6 * flicker * zoom;
      ctx.drawImage(glows[light.kind], camera.screenX(light.x) - size / 2, camera.screenY(light.y) - size / 2, size, size);
    });
    particles.draw(ctx, camera, true);
    ctx.globalCompositeOperation = "source-over";

    const storesH = drawStores(ctx, width);
    if (stageUp && performance.now() < stageUp.until) drawStageUp(ctx, width, storesH + 4, stageUp.stage);
    else if (news.length > 0 && !open) drawNews(ctx, width, storesH + 4);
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
    for (const [id, box] of Object.entries(BOXES)) {
      if (!inside(box, wx, wy)) continue;
      if (id === "shaft") descend();
      else {
        open = id as BuildingId;
        menuScroll = 0;
        audio.play("ui.open");
      }
      return;
    }
  };

  (window as unknown as { __town: unknown }).__town = {
    progress,
    camera,
    open: (id: BuildingId) => {
      open = id;
      menuScroll = 0;
    },
    menuScroll: () => ({ at: menuScroll, max: menuScrollMax }),
  };
  return {
    update,
    render,
    tap,
    // With a menu open, dragging scrolls it (if it is taller than the screen) instead of the town.
    pan: (dx, dy) => {
      if (open) menuScroll = Math.max(0, Math.min(menuScrollMax, menuScroll - dy));
      else camera.panBy(dx, dy);
    },
    pinch: (zoom, x, y) => camera.zoomAt(zoom, x, y),
    zoomStep: (direction, x, y) => camera.zoomAt(camera.zoom + direction, x, y),
    zoom: () => camera.zoom,
    resize: (width, height) => camera.resize(width, height),
  };
}
