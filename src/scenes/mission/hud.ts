// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The dive's HUD and its screens on stone tablets: level and experience,
// the band's health, the danger meter, the Oath and the run home at the
// top; the loot at the bottom, with the button to climb out while the
// band stands at the shaft; the speed button under the menu button; the
// muster before the dive (weapon and boon), level-up cards, incidents,
// and the result when it is over. The Oaths to swear are shown on
// parchment, since Oath scrolls are scrolls. All positions are logical
// pixels.

import type { PixelFont } from "../../engine/font.ts";
import { type StringKey, t } from "../../lang/index.ts";
import type { Motion } from "../../core/settings.ts";
import { alive, atShaft } from "../../sim/band.ts";
import { BIOMES } from "../../sim/biomes.ts";
import { BOONS } from "../../sim/boons.ts";
import { ENEMY_KINDS } from "../../sim/enemies.ts";
import { canDecide, INCIDENTS } from "../../sim/incidents.ts";
import { type Oath, oathKept, oathProgress } from "../../sim/oaths.ts";
import { Resource, RESOURCE_COUNT } from "../../sim/resources.ts";
import { Rarity, UPGRADE_TAGS, UPGRADES } from "../../sim/upgrades.ts";
import { DANGER_TIERS, payoutMultiplier, type World, xpForLevel } from "../../sim/world.ts";
import { MENU_BUTTON, MENU_RESERVE } from "../ui/menu.ts";
import { type Material, type Panels, THEMES } from "../ui/panels.ts";

export type HudAction =
  | "leave"
  | "arm"
  | "again"
  | "speed"
  | "handled"
  | "denied"
  | { readonly choose: number }
  | { readonly decide: number }
  | { readonly swear: number }
  | { readonly muster: number }
  | { readonly weapon: string };

type Tone = "text" | "faded" | "accent" | "danger";

interface Card {
  readonly name: string;
  readonly nameTone: Tone;
  readonly tag: string;
  readonly lines: readonly string[];
  /** The card's drawback, if it has one: always shown in full, under the text. */
  readonly cost?: readonly string[];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NOWHERE: Rect = { x: 0, y: 0, w: 0, h: 0 };
const ARM_MS = 3000;
/** How long a banner shows (ms), and how long it takes to slide in. */
const BANNER_MS = 2600;
const BANNER_IN_MS = 250;
/** Seconds of the dive the biome's notice shows for. */
const NOTICE_SECONDS = 6;
/** How far (tiles) the leader must walk before the hint on how to steer goes. */
const HINT_WALK = 3;

/** Game speeds the speed button cycles through. */
export const SPEEDS = [1, 2, 4] as const;

/** The speed after `speed` when the button is tapped (back to 1 after the fastest). */
export function nextSpeed(speed: number): number {
  return SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;
}
const LINE = 11;
const STONE = THEMES.stone;

const inside = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

export function roman(n: number): string {
  if (n <= 0) return "-";
  const parts: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  let rest = n;
  for (const [value, numeral] of parts) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

export function clock(steps: number): string {
  const seconds = Math.floor(steps / 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A number shown with its sign, as a percentage if asked ("+5%", "-3"). */
function signed(n: number, percent = false): string {
  const v = percent ? Math.round(n * 100) : n;
  return `${v >= 0 ? "+" : ""}${v}${percent ? "%" : ""}`;
}

export class Hud {
  private readonly font: PixelFont;
  private readonly panels: Panels;
  private leaveButton: Rect = NOWHERE;
  private speedButton: Rect = NOWHERE;
  private againButton: Rect | undefined;
  private cards: Rect[] = [];
  private weaponButtons: { rect: Rect; id: string }[] = [];
  /** Time until which a tap on Climb out confirms it. */
  private armedUntil = 0;
  /** The weapon picked on the muster tablet (the first on offer until one is tapped). */
  weapon: string | undefined;
  /** Banners for big moments, shown one after another: text, tone, and when each started (ms; 0 = waiting). */
  private banners: { text: string; tone: Tone; at: number }[] = [];
  /** The dive's modifier, if any (the daily dive's; set by the scene). */
  modifier: string | undefined;
  /** The crew's names, by band index (set by the scene; hired hands have none). */
  names: readonly string[] = [];
  motion: Motion = "full";
  /** Whether the player has steered the band away from the shaft yet (the hint on how to steer goes then). */
  steered = false;

  constructor(font: PixelFont, panels: Panels) {
    this.font = font;
    this.panels = panels;
  }

  /** Whether (x, y) lies on the HUD: a button, or anything while a screen is up. */
  covers(world: World, x: number, y: number): boolean {
    if (this.againButton || world.waiting) return true;
    return inside(this.speedButton, x, y) || inside(this.leaveButton, x, y);
  }

  /** Handles a tap; returns the action it triggers, or undefined if it missed the HUD. */
  tap(world: World, x: number, y: number, now: number): HudAction | undefined {
    if (this.againButton) return inside(this.againButton, x, y) ? "again" : "handled";
    if (world.boonOffer.length > 0) {
      const weapon = this.weaponButtons.find((b) => inside(b.rect, x, y));
      if (weapon) return { weapon: weapon.id };
      const k = this.cards.findIndex((card) => inside(card, x, y));
      return k >= 0 && k < world.boonOffer.length ? { muster: k } : "handled";
    }
    if (world.oathOffer.length > 0) {
      const k = this.cards.findIndex((card) => inside(card, x, y));
      return k >= 0 && k < world.oathOffer.length ? { swear: k } : "handled";
    }
    if (world.offer.length > 0) {
      const k = this.cards.findIndex((card) => inside(card, x, y));
      return k >= 0 && k < world.offer.length ? { choose: k } : "handled";
    }
    if (world.incident >= 0) {
      const k = this.cards.findIndex((card) => inside(card, x, y));
      if (k < 0) return "handled";
      return canDecide(world, k) ? { decide: k } : "denied";
    }
    if (inside(this.speedButton, x, y)) return "speed";
    if (!inside(this.leaveButton, x, y)) return undefined;
    if (now < this.armedUntil) {
      this.armedUntil = 0;
      return "leave";
    }
    this.armedUntil = now + ARM_MS;
    return "arm";
  }

  /** Queues a banner for a big moment. */
  banner(text: string, tone: Tone = "accent"): void {
    if (this.banners.length < 4) this.banners.push({ text, tone, at: 0 });
  }

  /** The current banner, unless a screen is up (it then waits too). */
  private drawBanner(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    if (world.over || world.waiting) return;
    const first = this.banners[0];
    if (!first) return;
    if (first.at === 0) first.at = now;
    const age = now - first.at;
    if (age > BANNER_MS) {
      this.banners.shift();
      return;
    }
    const w = Math.min(width - 24, Math.max(110, this.font.measure(first.text) + 24));
    const h = 22;
    // Slides in from the left, unless motion is reduced.
    const slide = this.motion === "full" ? Math.max(0, 1 - age / BANNER_IN_MS) : 0;
    const x = Math.floor((width - w) / 2 - slide * (width / 2 + w));
    const y = Math.floor(height * 0.24);
    this.panels.draw(ctx, "stone", x, y, w, h);
    this.text(ctx, first.text, x + (w >> 1), y + 7, first.tone, "center");
  }

  draw(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number, speed: number): void {
    this.drawTop(ctx, world, width);
    this.drawBanner(ctx, world, width, height, now);
    this.drawSpeed(ctx, width, speed);
    this.drawBottom(ctx, world, width, height, now);
    this.drawNotice(ctx, world, width, height);
    if (world.over) this.drawEnd(ctx, world, width, height);
    else this.againButton = undefined;
    this.weaponButtons = [];
    if (world.over) this.cards = [];
    else if (world.boonOffer.length > 0) this.drawMuster(ctx, world, width, height);
    else if (world.oathOffer.length > 0) this.drawOaths(ctx, world, width, height);
    else if (world.offer.length > 0) this.drawOffer(ctx, world, width, height);
    else if (world.incident >= 0) this.drawIncident(ctx, world, width, height);
    else this.cards = [];
  }

  /** One notice at a time, low on the screen: how to steer, the daily modifier, the biome, the way out at the shaft. */
  private drawNotice(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    if (world.over || world.waiting) return;
    const biome = BIOMES[world.biome];
    const early = world.step < NOTICE_SECONDS * 60;
    const lead = world.leader;
    const atShaftNow = lead >= 0 && atShaft(world, world.band.x[lead] ?? 0, world.band.y[lead] ?? 0);
    if (!this.steered && lead >= 0 && world.campDistance(world.band.x[lead] ?? 0, world.band.y[lead] ?? 0) >= HINT_WALK) this.steered = true;
    if (!this.steered) this.drawAlarm(ctx, width, height, t("hud.moveTitle"), t("hud.moveHint"), "accent", 0.6);
    else if (this.modifier && early) {
      this.drawAlarm(ctx, width, height, t("daily.notice", { name: t(`modifier.${this.modifier}.name` as StringKey) }), t(`modifier.${this.modifier}.text` as StringKey), "accent", 0.6);
    } else if (biome && world.biome > 0 && early) {
      const name = t(`biome.${biome.id}.name` as StringKey);
      this.drawAlarm(ctx, width, height, t("biome.depth", { depth: roman(world.depth), name }), t(`biome.${biome.id}.text` as StringKey), "accent", 0.6);
    } else if (atShaftNow && !world.heartTaken && world.step > 10 * 60) this.drawAlarm(ctx, width, height, t("hud.leave"), t("hud.shaftHint"), "text", 0.6);
  }

  /** Draws text in a tone of a material's theme (stone text gets its shadow). */
  private text(
    ctx: CanvasRenderingContext2D,
    s: string,
    x: number,
    y: number,
    tone: Tone = "text",
    align: "left" | "center" | "right" = "left",
    material: Material = "stone",
  ): void {
    const theme = THEMES[material];
    this.font.draw(ctx, s, x, y, { color: theme[tone], align, ...(theme.shadow ? { shadow: theme.shadow } : {}) });
  }

  /** A bar `w` wide at (x, y), 6 high, filled to `fill` (0..1) in `colour` with a lighter top line. */
  private bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, fill: number, colour: string, light: string): void {
    ctx.fillStyle = "#120e16";
    ctx.fillRect(x, y + 1, w, 6);
    ctx.fillStyle = "#221c2a";
    ctx.fillRect(x + 1, y + 2, w - 2, 4);
    const f = Math.round((w - 2) * Math.max(0, Math.min(1, fill)));
    ctx.fillStyle = colour;
    ctx.fillRect(x + 1, y + 2, f, 4);
    ctx.fillStyle = light;
    ctx.fillRect(x + 1, y + 2, f, 1);
  }

  private drawTop(ctx: CanvasRenderingContext2D, world: World, width: number): void {
    const carried = world.heartTaken && !world.over;
    const box = { x: 2, y: 2, w: width - 4 - MENU_RESERVE, h: 43 + (world.oath ? LINE : 0) + (carried ? LINE : 0) };
    this.panels.draw(ctx, "stone", box.x, box.y, box.w, box.h);
    const inner = STONE.interior(box.w, box.h);
    const x0 = box.x + inner.x;
    const y0 = box.y + inner.y;

    // Level and experience toward the next, then how many lairs stand open.
    const levelText = t("hud.level", { level: world.level });
    const lairsText = t("hud.lairs", { open: world.lairs.filter((l) => l.open).length });
    this.text(ctx, levelText, x0, y0, "text");
    this.text(ctx, lairsText, x0 + inner.w, y0, "faded", "right");
    const from = xpForLevel(world.level);
    const to = xpForLevel(world.level + 1);
    const xw = inner.w - this.font.measure(levelText) - this.font.measure(lairsText) - 10;
    if (xw > 10) this.bar(ctx, x0 + this.font.measure(levelText) + 5, y0, xw, (world.xp - from) / Math.max(1, to - from), "#5a8ad0", "#8ab8f0");

    // The band: one bar per dwarf, as long as its hit points (the fallen struck through, room still free shown empty).
    const y1 = y0 + LINE;
    const label = t("hud.band", { n: livingCount(world), max: world.bandMax });
    this.text(ctx, label, x0, y1, "faded");
    const bx = x0 + this.font.measure(label) + 5;
    const slots = Math.max(1, world.bandMax);
    const bw = Math.floor((inner.w - (bx - x0) - (slots - 1) * 2) / slots);
    for (let i = 0; i < slots; i++) {
      const x = bx + i * (bw + 2);
      if (i >= world.band.count) {
        ctx.fillStyle = "#221c2a";
        ctx.fillRect(x, y1 + 2, bw, 4);
        continue;
      }
      const hp = world.band.hp[i] ?? 0;
      const max = world.band.maxHp[i] ?? 1;
      const low = hp < 0.35 * max;
      this.bar(ctx, x, y1, bw, hp / max, low ? "#c0402e" : "#5aa04a", low ? "#e86a4a" : "#8ad070");
      if (!alive(world, i)) {
        ctx.fillStyle = "#e8d8c8";
        ctx.fillRect(x + 1, y1 + 4, bw - 2, 1);
      }
      if (i === world.leader) {
        // The leader's bar wears a little notch on top.
        ctx.fillStyle = "#ffd27a";
        ctx.fillRect(x + (bw >> 1) - 1, y1, 3, 1);
      }
    }

    // Danger meter: progress toward the next tier, with the tier and its bonus.
    const tier = world.tier;
    const y2 = y1 + LINE;
    const danger = t("hud.danger");
    this.text(ctx, danger, x0, y2, "faded");
    const tierText = tier > 0 ? `${roman(tier)} x${payoutMultiplier(tier)}` : `x${payoutMultiplier(tier)}`;
    this.text(ctx, tierText, x0 + inner.w, y2, tier > 0 ? "accent" : "faded", "right");
    const dx = x0 + this.font.measure(danger) + 4;
    const dw = inner.w - this.font.measure(danger) - this.font.measure(tierText) - 8;
    const lo = DANGER_TIERS[tier - 1] ?? 0;
    const hi = DANGER_TIERS[tier] ?? lo;
    this.bar(ctx, dx, y2, dw, hi > lo ? (world.threat - lo) / (hi - lo) : 1, "#c0402e", "#e86a4a");

    let y = y2 + LINE;
    const oath = world.oath;
    if (oath) {
      const goal = t(`oath.short.${oath.goal}` as StringKey);
      const kept = oathKept(world);
      const line = kept ? t("hud.oathKept", { goal }) : t("hud.oath", { goal, progress: Math.min(oathProgress(world, oath), oath.target), target: oath.target });
      this.text(ctx, line, x0, y, kept ? "accent" : "text");
      y += LINE;
    }
    if (carried) this.text(ctx, t("hud.carry"), x0, y, "danger");
  }

  /** A notice tablet: a title and what it means. */
  private drawAlarm(ctx: CanvasRenderingContext2D, width: number, height: number, title: string, text: string, tone: Tone = "danger", at = 0.3): void {
    const w = Math.min(width - 16, 170);
    const lines = [...this.font.wrap(title, w - 12), ...this.font.wrap(text, w - 12)];
    const inner = STONE.interior(w, 40);
    const h = lines.length * LINE + 2 * inner.y;
    const x = Math.floor((width - w) / 2);
    const y = Math.floor(height * at);
    this.panels.draw(ctx, "stone", x, y, w, h);
    const titleLines = this.font.wrap(title, w - 12).length;
    lines.forEach((line, k) => this.text(ctx, line, x + (w >> 1), y + inner.y + k * LINE, k < titleLines ? tone : "text", "center"));
  }

  /** The speed button, in the column the menu button keeps free, right under it. */
  private drawSpeed(ctx: CanvasRenderingContext2D, width: number, speed: number): void {
    const size = MENU_BUTTON;
    this.speedButton = { x: width - 2 - size, y: size + 4, w: size, h: size };
    const { x, y } = this.speedButton;
    this.panels.draw(ctx, "stone", x, y, size, size);
    this.text(ctx, t("hud.speed", { speed }), x + (size >> 1), y + ((size - 8) >> 1), speed > 1 ? "accent" : "faded", "center");
  }

  /** The loot carried at the bottom; beside it, while the band stands at the shaft, the way out. */
  private drawBottom(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    const h = 24;
    const y = height - h - 2;
    const lead = world.leader;
    const canLeave = world.status === "running" && !world.heartTaken && lead >= 0 && atShaft(world, world.band.x[lead] ?? 0, world.band.y[lead] ?? 0) && !world.waiting;
    const buttonW = canLeave ? 70 : 0;
    const stock = { x: 2, y, w: width - 4 - (buttonW > 0 ? buttonW + 2 : 0), h };
    this.panels.draw(ctx, "stone", stock.x, stock.y, stock.w, stock.h);
    const inner = STONE.interior(stock.w, stock.h);
    const items: string[] = [];
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      const units = world.stock[r] ?? 0;
      if (units > 0 || r === Resource.Stone) items.push(`${t(`resource.${r}` as StringKey)} ${units}`);
    }
    // As many items as fit on the line, never splitting a name from its number.
    let line = "";
    for (const item of items) {
      const next = line ? `${line}  ${item}` : item;
      if (this.font.measure(next) > inner.w) break;
      line = next;
    }
    this.text(ctx, line, stock.x + inner.x, stock.y + Math.floor((h - 8) / 2));
    if (!canLeave) {
      this.leaveButton = NOWHERE;
      return;
    }
    this.leaveButton = { x: width - 2 - buttonW, y, w: buttonW, h };
    this.panels.draw(ctx, "stone", this.leaveButton.x, y, buttonW, h);
    const armed = now < this.armedUntil;
    this.text(ctx, t(armed ? "hud.leaveSure" : "hud.leave"), this.leaveButton.x + Math.floor(buttonW / 2), y + Math.floor((h - 8) / 2), armed ? "danger" : "accent", "center");
  }

  /** Before the dive: who leads and what the dice gave them, a weapon to take, and three boons on cards (taking one starts the dive). */
  private drawMuster(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const textWidth = STONE.interior(this.cardWidth(width), 100).w;
    const chosen = this.weapon !== undefined && world.weapons.includes(this.weapon) ? this.weapon : (world.weapons[0] ?? "axe");
    this.weapon = chosen;
    const cards = world.boonOffer.map((b): Card => {
      const id = BOONS[b]?.id ?? "";
      return { name: t(`boon.${id}.name` as StringKey), nameTone: "text", tag: "", lines: this.font.wrap(t(`boon.${id}.text` as StringKey), textWidth).slice(0, 2) };
    });
    const name = this.names[0] || t("muster.leader");
    const { rolls } = world;
    const rollText = t("muster.rolls", { hp: signed(rolls.hp), speed: signed(rolls.speed, true), power: signed(rolls.power, true) });
    const w = this.cardWidth(width);
    const intro = [...this.font.wrap(t("muster.subtitle", { name }), w), ...this.font.wrap(rollText, w)];
    // The weapons, a row of tablets above the boons, the chosen one lit and marked.
    const row = 30;
    this.drawCards(ctx, width, height, t("muster.title"), "", cards, "stone", intro, row, (top) => {
      const x = Math.floor((width - w) / 2);
      const n = world.weapons.length;
      const bw = Math.floor((w - (n - 1) * 4) / n);
      world.weapons.forEach((id, k) => {
        const rect = { x: x + k * (bw + 4), y: top, w: bw, h: row - 4 };
        this.panels.draw(ctx, "stone", rect.x, rect.y, rect.w, rect.h);
        const on = id === chosen;
        const label = t(`weapon.${id}.name` as StringKey);
        this.text(ctx, on ? `> ${label} <` : label, rect.x + (bw >> 1), rect.y + Math.floor((rect.h - 8) / 2), on ? "accent" : "faded", "center");
        this.weaponButtons.push({ rect, id });
      });
    });
  }

  private drawOffer(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const textWidth = STONE.interior(this.cardWidth(width), 100).w;
    const cards = world.offer.map((index): Card => {
      const upgrade = UPGRADES[index];
      const id = upgrade?.id ?? "";
      const rarity = upgrade?.rarity ?? Rarity.Common;
      const cost = upgrade?.drawback ? this.font.wrap(t("levelUp.cost", { cost: t(`upgrade.${id}.cost` as StringKey) }), textWidth) : undefined;
      return {
        name: t(`upgrade.${id}.name` as StringKey),
        nameTone: rarity >= Rarity.Rare ? "accent" : "text",
        // The build it feeds (rarity shows in the name's colour), or that it is a keystone.
        tag: upgrade?.keystone ? t("keystone") : t(`tag.${UPGRADE_TAGS[id] ?? "luck"}` as StringKey),
        lines: this.font.wrap(t(`upgrade.${id}.text` as StringKey), textWidth).slice(0, 3),
        ...(cost ? { cost } : {}),
      };
    });
    const level = world.level - world.pendingLevelUps + 1;
    this.drawCards(ctx, width, height, t("levelUp.title", { level }), t("levelUp.subtitle"), cards, "stone");
  }

  /** An incident: what the band came upon, and two options on cards (one greyed when it cannot be paid). */
  private drawIncident(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const incident = INCIDENTS[world.incident];
    if (!incident) return;
    const textWidth = STONE.interior(this.cardWidth(width), 100).w;
    const cards = incident.options.map((option, k): Card => {
      const ok = canDecide(world, k);
      const label = t(`incident.${incident.id}.${option.id}` as StringKey, option.values?.(world) ?? {});
      return { name: ok ? `${k + 1}.` : `${k + 1}. ${t("incident.cannot")}`, nameTone: ok ? "accent" : "faded", tag: "", lines: this.font.wrap(label, textWidth).slice(0, 3) };
    });
    const intro = this.font.wrap(t(`incident.${incident.id}.text` as StringKey), this.cardWidth(width));
    this.drawCards(ctx, width, height, t(`incident.${incident.id}.title` as StringKey), "", cards, "stone", intro);
  }

  private drawOaths(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const textWidth = THEMES.parchment.interior(this.cardWidth(width), 100).w;
    const cards = world.oathOffer.map((oath: Oath): Card => {
      const vow = t(`oath.${oath.goal}` as StringKey, { target: oath.target });
      const reward = oath.scrolls === 1 ? t("oath.reward.1") : t("oath.reward.n", { scrolls: oath.scrolls });
      return { name: t(`oath.difficulty.${oath.difficulty}` as StringKey), nameTone: oath.difficulty >= 2 ? "danger" : "text", tag: "", lines: [...this.font.wrap(vow, textWidth).slice(0, 2), reward] };
    });
    this.drawCards(ctx, width, height, t("oath.title"), t("oath.subtitle"), cards, "parchment");
  }

  private cardWidth(width: number): number {
    return Math.min(width - 10, 180);
  }

  /** Dims the screen and stacks cards under a title (and an optional block `extra` high); remembers where the cards are for taps. */
  private drawCards(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    title: string,
    subtitle: string,
    cards: readonly Card[],
    material: Material,
    /** A subtitle of several lines (an incident's story), instead of the one line. */
    subtitleLines?: readonly string[],
    extra = 0,
    drawExtra?: (top: number) => void,
  ): void {
    ctx.fillStyle = "rgba(8, 5, 12, 0.65)";
    ctx.fillRect(0, 0, width, height);
    const w = this.cardWidth(width);
    const x = Math.floor((width - w) / 2);
    const inner = THEMES[material].interior(w, 100);
    const gap = 4;
    const sub = subtitleLines ?? [subtitle];
    const titleH = (1 + sub.length) * LINE + 6 + extra;
    // On short screens the cards' text shrinks (never the drawback) until they all fit.
    let shown = 3;
    const heightsFor = (n: number): number[] => cards.map((card) => (Math.min(n, card.lines.length) + (card.cost?.length ?? 0) + 1) * LINE + 2 * inner.y);
    let heights = heightsFor(shown);
    const totalOf = (hs: readonly number[]): number => titleH + hs.reduce((n, h) => n + h + gap, 0);
    while (shown > 1 && totalOf(heights) > height - 4 - 42) heights = heightsFor(--shown);
    const total = totalOf(heights);
    let y = Math.max(Math.min(42, height - 2 - total), Math.floor((height - total) / 2));
    this.text(ctx, title, width >> 1, y, "accent", "center");
    sub.forEach((line, k) => this.text(ctx, line, width >> 1, y + (k + 1) * LINE, "faded", "center"));
    drawExtra?.(y + (1 + sub.length) * LINE + 4);
    y += titleH;
    this.cards = [];
    cards.forEach((card, k) => {
      const h = heights[k] ?? 0;
      this.panels.draw(ctx, material, x, y, w, h);
      const ix = x + inner.x;
      const iy = y + inner.y;
      this.text(ctx, card.name, ix, iy, card.nameTone, "left", material);
      if (card.tag) this.text(ctx, card.tag, ix + inner.w, iy, "faded", "right", material);
      const lines = card.lines.slice(0, shown);
      lines.forEach((line, n) => this.text(ctx, line, ix, iy + (n + 1) * LINE, "faded", "left", material));
      card.cost?.forEach((line, n) => this.text(ctx, line, ix, iy + (lines.length + n + 1) * LINE, "danger", "left", material));
      this.cards.push({ x, y, w, h });
      y += h + gap;
    });
  }

  private drawEnd(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    ctx.fillStyle = "rgba(8, 5, 12, 0.6)";
    ctx.fillRect(0, 0, width, height);
    const won = world.status === "won";
    const retreated = world.status === "retreated";
    const w = Math.min(width - 12, 176);
    const inner = STONE.interior(w, 100);
    let body: { text: string; tone: Tone; flavour?: boolean }[] = [];
    const add = (text: string, tone: Tone = "text", flavour = false): void => {
      for (const line of this.font.wrap(text, inner.w)) body.push({ text: line, tone, ...(flavour ? { flavour } : {}) });
    };
    add(t(won ? "end.wonTitle" : retreated ? "end.retreatTitle" : "end.lostTitle"), won ? "accent" : retreated ? "text" : "danger");
    add(t(won ? "end.wonText" : retreated ? "end.retreatText" : "end.lostText"), "faded", true);
    body.push({ text: "", tone: "text" });
    add(t("end.time", { time: clock(world.step) }));
    if (won && world.tier === 0) add(t("end.noTier"), "faded");
    else if (won) add(t("end.tier", { tier: roman(world.tier), bonus: payoutMultiplier(world.tier) }));
    else if (retreated) add(t("end.retreatKept"), "faded");
    else add(t("end.kept"), "danger");
    if (won) add(world.heartScrolls === 1 ? t("end.heartScroll") : t("end.heartScrolls", { scrolls: world.heartScrolls }), "accent");
    if (world.oath) {
      if (won && oathKept(world)) add(t("end.oathKept", { scrolls: world.oath.scrolls }), "accent");
      else if (retreated && oathKept(world)) add(t("end.oathVoid"), "faded");
      else add(t("end.oathBroken"), "faded");
    }
    const vaultScrolls = won ? (world.stock[Resource.Scroll] ?? 0) : 0;
    if (vaultScrolls > 0) add(t("end.vaultScrolls", { scrolls: vaultScrolls }), "accent");
    body.push({ text: "", tone: "text" });
    add(t("end.loot"), "faded");
    const pay = world.payout();
    // Two to a line, so the tale below still fits a short screen.
    const loot: string[] = [];
    for (let r = 0; r < RESOURCE_COUNT; r++) if ((pay[r] ?? 0) > 0) loot.push(`${t(`resource.${r}` as StringKey)} ${pay[r]}`);
    for (let k = 0; k < loot.length; k += 2) add(loot.slice(k, k + 2).join("  "));
    body.push({ text: "", tone: "text" });
    for (const line of tale(world, this.names)) add(line.text, line.tone);
    // Too tall for the screen: first the story goes, then the gaps, then the top margin.
    const fits = (top: number): boolean => top + body.length * LINE + 2 * inner.y + 30 <= height;
    if (!fits(46)) body = body.filter((line) => !line.flavour);
    if (!fits(46)) body = body.filter((line) => line.text !== "");
    const h = body.length * LINE + 2 * inner.y;
    const x = Math.floor((width - w) / 2);
    const y = Math.max(fits(46) ? 46 : 4, Math.floor((height - h - 34) / 2));
    this.panels.draw(ctx, "stone", x, y, w, h);
    body.forEach((line, k) => this.text(ctx, line.text, x + inner.x, y + inner.y + k * LINE, line.tone));
    const bw = 70;
    this.againButton = { x: Math.floor((width - bw) / 2), y: y + h + 4, w: bw, h: 24 };
    this.panels.draw(ctx, "stone", this.againButton.x, this.againButton.y, bw, 24);
    this.text(ctx, t("end.again"), this.againButton.x + Math.floor(bw / 2), this.againButton.y + 8, "accent", "center");
  }
}

/** Living dwarves in the band. */
function livingCount(world: World): number {
  let n = 0;
  for (let i = 0; i < world.band.count; i++) if (alive(world, i)) n++;
  return n;
}

/** The dive's tale for the end tablet, as lines with their tones. */
export function tale(world: World, names: readonly string[]): { text: string; tone: Tone }[] {
  const lines: { text: string; tone: Tone }[] = [];
  const shave = Math.round(100 * world.lowestBand);
  lines.push(shave >= 100 ? { text: t("end.untouched"), tone: "text" } : { text: t("end.closest", { pct: shave }), tone: shave < 25 ? "danger" : "text" });
  if (world.kills > 0) {
    const kinds = ENEMY_KINDS.map((kind, k) => ({ name: kind.name, n: world.killsByKind[k] ?? 0 }))
      .filter((k) => k.n > 0)
      .map((k) => `${t(`enemy.${k.name}` as StringKey)} ${k.n}`);
    lines.push({ text: t("end.kills", { kills: world.kills, list: kinds.join(", ") }), tone: "text" });
  }
  lines.push({ text: t("end.damage", { dealt: Math.round(world.damageDealt), taken: Math.round(world.damageTaken) }), tone: "faded" });
  if (world.rescued > 0) lines.push({ text: t("end.rescued", { n: world.rescued }), tone: "text" });
  // The hero, as the roster will judge it: most dug, a kill worth three, among those who lived.
  const { band } = world;
  let hero = -1;
  let best = 0;
  for (let i = 0; i < Math.min(band.count, names.length); i++) {
    if (world.fallen.includes(i)) continue;
    const deeds = (band.units[i] ?? 0) + 3 * (band.kills[i] ?? 0);
    if (deeds > best) {
      best = deeds;
      hero = i;
    }
  }
  if (hero >= 0) lines.push({ text: t("end.hero", { name: names[hero] ?? "" }), tone: "accent" });
  const fallen = world.fallen.map((i) => names[i]).filter((n): n is string => n !== undefined && n !== "");
  if (fallen.length > 0) lines.push({ text: t("end.fallen", { names: fallen.join(", ") }), tone: "danger" });
  else if (world.fallen.length > 0) lines.push({ text: t("end.fallenHands", { n: world.fallen.length }), tone: "danger" });
  return lines;
}
