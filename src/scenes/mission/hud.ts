// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The mission's HUD and end screen, on parchment scrolls: camp, wave and
// level with the danger meter at the top; the banked stock and the recall
// button at the bottom; and a big scroll with the result when it is over.
// All positions are logical pixels.

import { INK, INK_FADED, INK_RED, scrollInterior } from "../../art/scroll.ts";
import type { PixelFont } from "../../engine/font.ts";
import { t } from "../../lang/index.ts";
import { RESOURCE_COUNT } from "../../sim/resources.ts";
import { type Oath, oathKept, oathProgress } from "../../sim/oaths.ts";
import { Rarity, UPGRADES } from "../../sim/upgrades.ts";
import { DANGER_TIERS, payoutMultiplier, type World } from "../../sim/world.ts";
import type { StringKey } from "../../lang/index.ts";
import type { Scrolls } from "../ui/scroll.ts";

export type HudAction = "recall" | "again" | { readonly choose: number } | { readonly swear: number };

interface Card {
  readonly name: string;
  readonly nameColor: string;
  readonly tag: string;
  readonly lines: readonly string[];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ARM_MS = 3000;
const LINE = 11;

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

export class Hud {
  private readonly font: PixelFont;
  private readonly scrolls: Scrolls;
  private recallButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private againButton: Rect | undefined;
  private cards: Rect[] = [];
  /** Time until which a tap on Recall confirms it. */
  private armedUntil = 0;

  constructor(font: PixelFont, scrolls: Scrolls) {
    this.font = font;
    this.scrolls = scrolls;
  }

  /** Handles a tap; returns the action it triggers, or undefined if it missed the HUD. */
  tap(world: World, x: number, y: number, now: number): HudAction | "handled" | undefined {
    if (this.againButton) return inside(this.againButton, x, y) ? "again" : "handled";
    if (world.oathOffer.length > 0) {
      const k = this.cards.findIndex((card) => inside(card, x, y));
      return k >= 0 && k < world.oathOffer.length ? { swear: k } : "handled";
    }
    if (world.offer.length > 0) {
      const k = this.cards.findIndex((card) => inside(card, x, y));
      return k >= 0 && k < world.offer.length ? { choose: k } : "handled";
    }
    if (!inside(this.recallButton, x, y)) return undefined;
    if (world.status !== "running") return "handled";
    if (now < this.armedUntil) {
      this.armedUntil = 0;
      return "recall";
    }
    this.armedUntil = now + ARM_MS;
    return "handled";
  }

  draw(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    this.drawTop(ctx, world, width);
    this.drawBottom(ctx, world, width, height, now);
    if (world.status === "succeeded" || world.status === "failed") this.drawEnd(ctx, world, width, height);
    else this.againButton = undefined;
    if (world.oathOffer.length > 0) this.drawOaths(ctx, world, width, height);
    else if (world.offer.length > 0 && !this.againButton) this.drawOffer(ctx, world, width, height);
    else this.cards = [];
  }

  private text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color = INK, align: "left" | "center" | "right" = "left"): void {
    this.font.draw(ctx, s, x, y, { color, align });
  }

  private drawTop(ctx: CanvasRenderingContext2D, world: World, width: number): void {
    const box = { x: 2, y: 2, w: width - 4, h: world.oath ? 47 : 36 };
    this.scrolls.draw(ctx, box.x, box.y, box.w, box.h);
    const inner = scrollInterior(box.w, box.h);
    const x0 = box.x + inner.x;
    const y0 = box.y + inner.y;
    const low = world.campHp <= world.campMaxHp / 3;
    this.text(ctx, t("hud.camp", { hp: world.campHp, max: world.campMaxHp }), x0, y0, low ? INK_RED : INK);
    this.text(ctx, t("hud.wave", { wave: world.wave }), x0 + Math.floor(inner.w / 2) + 8, y0, INK, "center");
    this.text(ctx, t("hud.level", { level: world.level }), x0 + inner.w, y0, INK, "right");

    // Danger meter: progress toward the next tier, with the tier and its bonus.
    const tier = world.tier;
    const y1 = y0 + LINE + 1;
    const label = t("hud.danger");
    this.text(ctx, label, x0, y1, INK_FADED);
    const tierText = tier > 0 ? `${roman(tier)} x${payoutMultiplier(tier)}` : `x${payoutMultiplier(tier)}`;
    this.text(ctx, tierText, x0 + inner.w, y1, tier > 0 ? INK_RED : INK_FADED, "right");
    const bx = x0 + this.font.measure(label) + 4;
    const bw = inner.w - this.font.measure(label) - this.font.measure(tierText) - 8;
    const from = DANGER_TIERS[tier - 1] ?? 0;
    const to = DANGER_TIERS[tier] ?? from;
    const fill = to > from ? Math.min(1, (world.threat - from) / (to - from)) : 1;
    ctx.fillStyle = INK;
    ctx.fillRect(bx, y1 + 1, bw, 6);
    ctx.fillStyle = "#d9c08a";
    ctx.fillRect(bx + 1, y1 + 2, bw - 2, 4);
    ctx.fillStyle = INK_RED;
    ctx.fillRect(bx + 1, y1 + 2, Math.round((bw - 2) * fill), 4);

    const oath = world.oath;
    if (oath) {
      const goal = t(`oath.short.${oath.goal}` as StringKey);
      const kept = oathKept(world);
      const line = kept
        ? t("hud.oathKept", { goal })
        : t("hud.oath", { goal, progress: Math.min(oathProgress(world, oath), oath.target), target: oath.target });
      this.text(ctx, line, x0, y1 + LINE, kept ? INK_RED : INK);
    }
  }

  private drawBottom(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    const buttonW = 58;
    const h = 36;
    const y = height - h - 2;
    const stock = { x: 2, y, w: width - 4 - buttonW - 2, h };
    this.scrolls.draw(ctx, stock.x, stock.y, stock.w, stock.h);
    const inner = scrollInterior(stock.w, stock.h);
    const items: string[] = [];
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      const units = world.stock[r] ?? 0;
      if (units > 0 || r === 0) items.push(`${t(`resource.${r}` as "resource.0")} ${units}`);
    }
    // Wrap between items only, so a name never parts from its number.
    const lines: string[] = [];
    for (const item of items) {
      const last = lines[lines.length - 1];
      if (last !== undefined && this.font.measure(`${last}  ${item}`) <= inner.w) lines[lines.length - 1] = `${last}  ${item}`;
      else lines.push(item);
    }
    lines.splice(2);
    this.font.drawLines(ctx, lines, stock.x + inner.x, stock.y + inner.y, { color: INK });

    this.recallButton = { x: width - 2 - buttonW, y, w: buttonW, h };
    this.scrolls.draw(ctx, this.recallButton.x, y, buttonW, h);
    const armed = now < this.armedUntil && world.status === "running";
    const label = world.status === "running" ? t(armed ? "hud.recallSure" : "hud.recall") : t("hud.recalling");
    const color = world.status !== "running" ? INK_FADED : armed ? INK_RED : INK;
    this.text(ctx, label, this.recallButton.x + Math.floor(buttonW / 2), y + Math.floor((h - 7) / 2), color, "center");
  }

  private drawOffer(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const textWidth = scrollInterior(this.cardWidth(width), 100).w;
    const cards = world.offer.map((index): Card => {
      const upgrade = UPGRADES[index];
      const id = upgrade?.id ?? "";
      const rarity = upgrade?.rarity ?? Rarity.Common;
      return {
        name: t(`upgrade.${id}.name` as StringKey),
        nameColor: rarity >= Rarity.Rare ? INK_RED : INK,
        tag: t(`rarity.${rarity}` as StringKey),
        lines: this.font.wrap(t(`upgrade.${id}.text` as StringKey), textWidth).slice(0, 3),
      };
    });
    const level = world.level - world.pendingLevelUps + 1;
    this.drawCards(ctx, width, height, t("levelUp.title", { level }), t("levelUp.subtitle"), cards);
  }

  private drawOaths(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const textWidth = scrollInterior(this.cardWidth(width), 100).w;
    const cards = world.oathOffer.map((oath: Oath): Card => {
      const vow = t(`oath.${oath.goal}` as StringKey, { target: oath.target });
      const reward = oath.scrolls === 1 ? t("oath.reward.1") : t("oath.reward.n", { scrolls: oath.scrolls });
      return {
        name: t(`oath.difficulty.${oath.difficulty}` as StringKey),
        nameColor: oath.difficulty >= 2 ? INK_RED : INK,
        tag: "",
        lines: [...this.font.wrap(vow, textWidth).slice(0, 2), reward],
      };
    });
    this.drawCards(ctx, width, height, t("oath.title"), t("oath.subtitle"), cards);
  }

  private cardWidth(width: number): number {
    return Math.min(width - 10, 180);
  }

  /** Dims the screen and stacks cards on scrolls under a title; remembers where they are for taps. */
  private drawCards(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    title: string,
    subtitle: string,
    cards: readonly Card[],
  ): void {
    ctx.fillStyle = "rgba(8, 5, 12, 0.65)";
    ctx.fillRect(0, 0, width, height);
    const w = this.cardWidth(width);
    const x = Math.floor((width - w) / 2);
    const inner = scrollInterior(w, 100);
    const heights = cards.map((card) => (card.lines.length + 1) * LINE + 2 * inner.y + 1);
    const gap = 4;
    const titleH = 2 * LINE + 6;
    const total = titleH + heights.reduce((n, h) => n + h + gap, 0);
    let y = Math.max(42, Math.floor((height - total) / 2));
    const shadow = "#000000";
    this.font.draw(ctx, title, width >> 1, y, { color: "#ffe9a8", shadow, align: "center" });
    this.font.draw(ctx, subtitle, width >> 1, y + LINE, { color: "#d9c08a", shadow, align: "center" });
    y += titleH;
    this.cards = [];
    cards.forEach((card, k) => {
      const h = heights[k] ?? 0;
      this.scrolls.draw(ctx, x, y, w, h);
      const ix = x + inner.x;
      const iy = y + inner.y;
      this.text(ctx, card.name, ix, iy, card.nameColor);
      if (card.tag) this.text(ctx, card.tag, ix + inner.w, iy, INK_FADED, "right");
      this.font.drawLines(ctx, card.lines, ix, iy + LINE, { color: INK_FADED });
      this.cards.push({ x, y, w, h });
      y += h + gap;
    });
  }

  private drawEnd(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    ctx.fillStyle = "rgba(8, 5, 12, 0.6)";
    ctx.fillRect(0, 0, width, height);
    const won = world.status === "succeeded";
    const w = Math.min(width - 12, 176);
    const inner = scrollInterior(w, 100).w;
    const body: { text: string; color: string }[] = [];
    const add = (text: string, color = INK): void => {
      for (const line of this.font.wrap(text, inner)) body.push({ text: line, color });
    };
    add(t(won ? "end.wonTitle" : "end.lostTitle"), INK_RED);
    add(t(won ? "end.wonText" : "end.lostText"), INK_FADED);
    body.push({ text: "", color: INK });
    add(t("end.time", { time: clock(world.step) }));
    if (won) add(t("end.tier", { tier: roman(world.tier), bonus: payoutMultiplier(world.tier) }));
    else add(t("end.kept"), INK_RED);
    if (world.oath) {
      if (won && oathKept(world)) add(t("end.oathKept", { scrolls: world.oath.scrolls }), INK_RED);
      else add(t("end.oathBroken"), INK_FADED);
    }
    const vaultScrolls = won ? (world.stock[6] ?? 0) : 0;
    if (vaultScrolls > 0) add(t("end.vaultScrolls", { scrolls: vaultScrolls }), INK_RED);
    body.push({ text: "", color: INK });
    add(t("end.loot"), INK_FADED);
    const pay = world.payout();
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      if ((pay[r] ?? 0) > 0) add(`${t(`resource.${r}` as "resource.0")} ${pay[r]}`);
    }
    const h = body.length * LINE + 2 * (scrollInterior(w, 100).y) + 2;
    const x = Math.floor((width - w) / 2);
    const y = Math.max(44, Math.floor((height - h - 34) / 2));
    this.scrolls.draw(ctx, x, y, w, h);
    const ix = x + scrollInterior(w, h).x;
    let ty = y + scrollInterior(w, h).y;
    for (const line of body) {
      this.text(ctx, line.text, ix, ty, line.color);
      ty += LINE;
    }
    const bw = 70;
    this.againButton = { x: Math.floor((width - bw) / 2), y: y + h + 4, w: bw, h: 26 };
    this.scrolls.draw(ctx, this.againButton.x, this.againButton.y, bw, 26);
    this.text(ctx, t("end.again"), this.againButton.x + Math.floor(bw / 2), this.againButton.y + 9, INK, "center");
  }
}
