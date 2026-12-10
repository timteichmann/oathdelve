// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The mission's HUD and its screens on stone tablets: camp, wave, level,
// danger meter, Oath and omen at the top (and the alarm when it turns grim);
// the actions (horn, blasting, the camp's shop) above the stock; the banked stock and the recall button
// at the bottom; the speed button under the menu button; level-up cards;
// and the result when it is over. The Oaths
// to swear are shown on parchment, since Oath scrolls are scrolls. All
// positions are logical pixels.

import type { PixelFont } from "../../engine/font.ts";
import { type StringKey, t } from "../../lang/index.ts";
import type { Motion } from "../../core/settings.ts";
import { blastCost, canBuy, type PlacedItem, price, rallying, rallyWait, SHOP_ITEMS, type ShopItem } from "../../sim/actions.ts";
import { BIOMES } from "../../sim/biomes.ts";
import { Omen } from "../../sim/forecast.ts";
import { canDecide, INCIDENTS } from "../../sim/incidents.ts";
import { type Oath, oathKept, oathProgress } from "../../sim/oaths.ts";
import { Resource, RESOURCE_COUNT } from "../../sim/resources.ts";
import { ENEMY_KINDS } from "../../sim/enemies.ts";
import { Rarity, UPGRADE_TAGS, UPGRADES } from "../../sim/upgrades.ts";
import { DANGER_TIERS, payoutMultiplier, type World } from "../../sim/world.ts";
import { MENU_BUTTON, MENU_RESERVE } from "../ui/menu.ts";
import { type Material, type Panels, THEMES } from "../ui/panels.ts";

export type HudAction =
  | "recall"
  | "arm"
  | "again"
  | "speed"
  | "fewerGuards"
  | "moreGuards"
  | "fewerProspectors"
  | "moreProspectors"
  | "rally"
  | "aim"
  | "shop"
  | "stopPlacing"
  | "closeShop"
  | "armBuy"
  | "denied"
  | { readonly choose: number }
  | { readonly decide: number }
  | { readonly swear: number }
  | { readonly buy: ShopItem };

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

const ARM_MS = 3000;
/** How long a banner shows (ms), and how long it takes to slide in. */
const BANNER_MS = 2600;
const BANNER_IN_MS = 250;
/** Seconds of the dive the biome's notice shows for, once the Oath is sworn. */
const BIOME_NOTICE_SECONDS = 6;
/** How long the alarm's tablet shows. */
const ALARM_MS = 4000;

/** Game speeds the speed button cycles through. */
export const SPEEDS = [1, 2, 4, 8] as const;

/** The speed after `speed` when the button is tapped (back to 1 after the fastest). */
export function nextSpeed(speed: number): number {
  return SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;
}
const LINE = 11;
const STONE = THEMES.stone;

/** Whether the next blasting charge is paid for (coal banked) while the dive is on. */
const canAfford = (world: World): boolean => world.status === "running" && (world.stock[Resource.Coal] ?? 0) >= blastCost(world);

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
  private readonly panels: Panels;
  private recallButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private speedButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private guardsButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private prospectButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private againButton: Rect | undefined;
  private cards: Rect[] = [];
  /** Time until which a tap on Recall confirms it. */
  private armedUntil = 0;
  /** The action tablets above the stock: the horn, blasting and the camp's shop. */
  private hornButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private blastButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private shopButton: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** Waiting for a tap on the rock to blast (set by the scene through aim()). */
  aiming = false;
  /** A ballista or spikes bought and waiting for a spot: the next tap on the mine places it. */
  placing: PlacedItem | undefined = undefined;
  /** The shop is open (the dive waits), its rows, its close button, and the item armed to buy until when (ms). */
  shopOpen = false;
  private shopRows: Rect[] = [];
  private shopClose: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private shopArmed: ShopItem | undefined;
  private shopArmedUntil = 0;

  /** Banners for big moments, shown one after another: text, tone, and when each started (ms; 0 = waiting). */
  private banners: { text: string; tone: Tone; at: number }[] = [];
  /** The dive's modifier, if any (the daily dive's; set by the scene). */
  modifier: string | undefined;
  /** The crew's names, by dwarf index (set by the scene; hired hands have none). */
  names: readonly string[] = [];

  /** The camp's foreboding (set by the scene), when the alarm last sounded (ms), and how much may move. */
  omen: Omen = Omen.Calm;
  alarmAt = Number.NEGATIVE_INFINITY;
  motion: Motion = "full";

  constructor(font: PixelFont, panels: Panels) {
    this.font = font;
    this.panels = panels;
  }

  /** Whether (x, y) lies on the HUD (a button, or anything while a choice, the shop or the end tablet is up). */
  covers(world: World, x: number, y: number): boolean {
    if (this.againButton || world.oathOffer.length > 0 || world.offer.length > 0 || world.incident >= 0 || this.shopOpen || this.placing) return true;
    const buttons = [this.speedButton, this.hornButton, this.blastButton, this.shopButton, this.guardsButton, this.prospectButton, this.recallButton];
    return buttons.some((b) => inside(b, x, y));
  }

  /** Handles a tap; returns the action it triggers, "handled", or undefined if it missed the HUD. */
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
    if (world.incident >= 0) {
      const k = this.cards.findIndex((card) => inside(card, x, y));
      if (k < 0) return "handled";
      return canDecide(world, k) ? { decide: k } : "denied";
    }
    if (this.shopOpen) return this.tapShop(world, x, y, now);
    if (inside(this.speedButton, x, y)) return "speed";
    if (inside(this.hornButton, x, y)) return world.status === "running" && rallyWait(world) === 0 ? "rally" : "denied";
    if (inside(this.blastButton, x, y)) return this.aiming || canAfford(world) ? "aim" : "denied";
    if (inside(this.shopButton, x, y)) {
      if (this.placing) return "stopPlacing";
      return world.status === "running" ? "shop" : "denied";
    }
    // On the role tablets, the left half takes one off, the right half adds one.
    if (inside(this.guardsButton, x, y)) {
      if (world.status !== "running") return "handled";
      return x < this.guardsButton.x + this.guardsButton.w / 2 ? "fewerGuards" : "moreGuards";
    }
    if (inside(this.prospectButton, x, y)) {
      if (world.status !== "running") return "handled";
      return x < this.prospectButton.x + this.prospectButton.w / 2 ? "fewerProspectors" : "moreProspectors";
    }
    if (!inside(this.recallButton, x, y)) return undefined;
    if (world.status !== "running") return "handled";
    if (now < this.armedUntil) {
      this.armedUntil = 0;
      return "recall";
    }
    this.armedUntil = now + ARM_MS;
    return "arm";
  }

  /** A tap while the shop is open: a row arms its item, a second tap on it buys, Close closes. */
  private tapShop(world: World, x: number, y: number, now: number): HudAction | "handled" {
    if (inside(this.shopClose, x, y)) return "closeShop";
    const k = this.shopRows.findIndex((r) => inside(r, x, y));
    const item = SHOP_ITEMS[k];
    if (item === undefined) return "handled";
    if (!canBuy(world, item)) return "denied";
    if (this.shopArmed === item && now < this.shopArmedUntil) {
      this.shopArmed = undefined;
      return { buy: item };
    }
    this.shopArmed = item;
    this.shopArmedUntil = now + ARM_MS;
    return "armBuy";
  }

  /** Queues a banner for a big moment. */
  banner(text: string, tone: Tone = "accent"): void {
    if (this.banners.length < 4) this.banners.push({ text, tone, at: 0 });
  }

  /** The current banner, unless something waits for the player (it then waits too). */
  private drawBanner(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    if (world.over || world.offer.length > 0 || world.incident >= 0 || world.oathOffer.length > 0 || this.shopOpen) return;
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
    const y = Math.floor(height * 0.22);
    this.panels.draw(ctx, "stone", x, y, w, h);
    this.text(ctx, first.text, x + (w >> 1), y + 7, first.tone, "center");
  }

  draw(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number, speed: number): void {
    this.drawTop(ctx, world, width, now);
    this.drawBanner(ctx, world, width, height, now);
    this.drawSpeed(ctx, width, speed);
    this.drawBottom(ctx, world, width, height, now);
    const biome = BIOMES[world.biome];
    if (!world.over && now - this.alarmAt < ALARM_MS) this.drawAlarm(ctx, width, height, t("hud.alarm"), t("hud.alarmHint"));
    else if (this.modifier && world.oathOffer.length === 0 && world.offer.length === 0 && world.step < BIOME_NOTICE_SECONDS * 60 && !world.over) {
      this.drawAlarm(ctx, width, height, t("daily.notice", { name: t(`modifier.${this.modifier}.name` as StringKey) }), t(`modifier.${this.modifier}.text` as StringKey), "accent");
    } else if (biome && world.biome > 0 && world.oathOffer.length === 0 && world.offer.length === 0 && world.step < BIOME_NOTICE_SECONDS * 60 && !world.over) {
      const name = t(`biome.${biome.id}.name` as StringKey);
      this.drawAlarm(ctx, width, height, t("biome.depth", { depth: roman(world.depth), name }), t(`biome.${biome.id}.text` as StringKey), "accent");
    }
    else if (this.aiming && !world.over) this.drawAlarm(ctx, width, height, t("hud.blastAim"), t("hud.blastHint", { coal: blastCost(world) }));
    else if (this.placing && !world.over) this.drawAlarm(ctx, width, height, t(`hud.place.${this.placing}` as StringKey), t("hud.placeHint"), "accent", 0.62);
    else if (world.orders && world.minedTiles === 0 && !world.over && world.oathOffer.length === 0 && !world.marked.includes(1)) {
      // Nothing ordered dug yet: say how (low on the screen, clear of the camp).
      this.drawAlarm(ctx, width, height, t("hud.ordersTitle"), t("hud.ordersHint"), "accent", 0.55);
    }
    if (this.shopOpen && !world.over) this.drawShop(ctx, world, width, height, now);
    if (world.over) this.drawEnd(ctx, world, width, height);
    else this.againButton = undefined;
    if (world.oathOffer.length > 0) this.drawOaths(ctx, world, width, height);
    else if (world.offer.length > 0 && !this.againButton) this.drawOffer(ctx, world, width, height);
    else if (world.incident >= 0 && !this.againButton) this.drawIncident(ctx, world, width, height);
    else this.cards = [];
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

  private drawTop(ctx: CanvasRenderingContext2D, world: World, width: number, now: number): void {
    const carried = world.heartCarrier >= 0 && !world.over;
    // The omen gets its own line (words, not only colour), unless the Heartstone's run home says it all.
    const omen = carried || world.over ? Omen.Calm : this.omen;
    const box = { x: 2, y: 2, w: width - 4 - MENU_RESERVE, h: 32 + (world.oath ? LINE : 0) + (carried ? LINE : 0) + (omen !== Omen.Calm ? LINE : 0) };
    this.panels.draw(ctx, "stone", box.x, box.y, box.w, box.h);
    const inner = STONE.interior(box.w, box.h);
    const x0 = box.x + inner.x;
    const y0 = box.y + inner.y;
    const low = world.campHp <= world.campMaxHp / 3;
    const campText = t("hud.camp", { hp: world.campHp, max: world.campMaxHp });
    const levelText = t("hud.level", { level: world.level });
    this.text(ctx, campText, x0, y0, low ? "danger" : "text");
    // The wave sits in the middle of the gap between the two, whatever their widths.
    const gapFrom = x0 + this.font.measure(campText);
    const gapTo = x0 + inner.w - this.font.measure(levelText);
    // Under dig orders no waves come: the lairs open now say how bad it is.
    const middle = world.orders ? t("hud.lairs", { open: world.lairs.filter((l) => l.open).length }) : t("hud.wave", { wave: world.wave });
    this.text(ctx, middle, Math.floor((gapFrom + gapTo) / 2), y0, "text", "center");
    this.text(ctx, levelText, x0 + inner.w, y0, "text", "right");

    // Danger meter: progress toward the next tier, with the tier and its bonus.
    const tier = world.tier;
    const y1 = y0 + LINE;
    const label = t("hud.danger");
    this.text(ctx, label, x0, y1, "faded");
    const tierText = tier > 0 ? `${roman(tier)} x${payoutMultiplier(tier)}` : `x${payoutMultiplier(tier)}`;
    this.text(ctx, tierText, x0 + inner.w, y1, tier > 0 ? "accent" : "faded", "right");
    const bx = x0 + this.font.measure(label) + 4;
    const bw = inner.w - this.font.measure(label) - this.font.measure(tierText) - 8;
    const from = DANGER_TIERS[tier - 1] ?? 0;
    const to = DANGER_TIERS[tier] ?? from;
    const fill = to > from ? Math.min(1, (world.threat - from) / (to - from)) : 1;
    ctx.fillStyle = "#120e16";
    ctx.fillRect(bx, y1 + 1, bw, 6);
    ctx.fillStyle = "#221c2a";
    ctx.fillRect(bx + 1, y1 + 2, bw - 2, 4);
    ctx.fillStyle = "#c0402e";
    ctx.fillRect(bx + 1, y1 + 2, Math.round((bw - 2) * fill), 4);
    ctx.fillStyle = "#e86a4a";
    ctx.fillRect(bx + 1, y1 + 2, Math.round((bw - 2) * fill), 1);
    if (omen === Omen.Grim) this.drawCracks(ctx, bx, y1 + 1, bw, now);

    const oath = world.oath;
    if (oath) {
      const goal = t(`oath.short.${oath.goal}` as StringKey);
      const kept = oathKept(world);
      const line = kept
        ? t("hud.oathKept", { goal })
        : t("hud.oath", { goal, progress: Math.min(oathProgress(world, oath), oath.target), target: oath.target });
      this.text(ctx, line, x0, y1 + LINE, kept ? "accent" : "text");
    }
    if (carried) this.text(ctx, t("hud.heartCarried"), x0, y1 + LINE * (oath ? 2 : 1), "danger");
    if (omen === Omen.Grim) this.text(ctx, t("hud.omenGrim"), x0, y1 + LINE * (oath ? 2 : 1), "danger");
    else if (omen === Omen.Uneasy) this.text(ctx, t("hud.omenUneasy"), x0, y1 + LINE * (oath ? 2 : 1), "faded");
  }

  /**
   * A grim omen cracks the danger meter: jagged dark rifts through the bar
   * and a red rim, which pulses only when motion is at full.
   */
  private drawCracks(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, now: number): void {
    const bright = this.motion !== "full" || Math.floor(now / 400) % 2 === 0;
    ctx.fillStyle = bright ? "#ff7a50" : "#8a2a1e";
    ctx.fillRect(x - 1, y - 1, w + 2, 1);
    ctx.fillRect(x - 1, y + 6, w + 2, 1);
    ctx.fillRect(x - 1, y, 1, 6);
    ctx.fillRect(x + w, y, 1, 6);
    ctx.fillStyle = "#0b0810";
    for (let cx = x + 5; cx < x + w - 3; cx += 11) {
      // A little zig-zag rift, top to bottom.
      ctx.fillRect(cx, y + 1, 1, 2);
      ctx.fillRect(cx + 1, y + 3, 1, 1);
      ctx.fillRect(cx, y + 4, 1, 1);
      ctx.fillRect(cx - 1, y + 5, 1, 1);
    }
  }

  /** A notice tablet (the alarm, or how to aim a charge): a title and what it means. */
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
    const label = t("hud.speed", { speed });
    this.text(ctx, label, x + (size >> 1), y + ((size - 8) >> 1), speed > 1 ? "accent" : "faded", "center");
  }

  private drawBottom(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    const buttonW = 58;
    const h = 32;
    const y = height - h - 2;
    const stock = { x: 2, y, w: width - 4 - buttonW - 2, h };
    this.panels.draw(ctx, "stone", stock.x, stock.y, stock.w, stock.h);
    const inner = STONE.interior(stock.w, stock.h);
    const items: string[] = [];
    for (let r = 0; r < RESOURCE_COUNT; r++) {
      const units = world.stock[r] ?? 0;
      if (units > 0 || r === Resource.Stone) items.push(`${t(`resource.${r}` as StringKey)} ${units}`);
    }
    // Wrap between items only, so a name never parts from its number.
    const lines: string[] = [];
    for (const item of items) {
      const last = lines[lines.length - 1];
      if (last !== undefined && this.font.measure(`${last}  ${item}`) <= inner.w) lines[lines.length - 1] = `${last}  ${item}`;
      else lines.push(item);
    }
    lines.slice(0, 2).forEach((line, k) => this.text(ctx, line, stock.x + inner.x, stock.y + inner.y + k * LINE));

    // The actions, on three tablets above the stock: the horn, a charge, the camp's shop.
    const running = world.status === "running";
    const aw = Math.floor((stock.w - 4) / 3);
    const ay = y - h - 2;
    this.hornButton = { x: stock.x, y: ay, w: aw, h };
    this.blastButton = { x: stock.x + aw + 2, y: ay, w: aw, h };
    this.shopButton = { x: stock.x + 2 * (aw + 2), y: ay, w: stock.w - 2 * (aw + 2), h };
    const wait = rallyWait(world);
    const hornState = rallying(world) ? t("hud.hornOn") : wait > 0 ? t("hud.hornWait", { s: Math.ceil(wait / 60) }) : t("hud.hornReady");
    this.drawAction(ctx, this.hornButton, t("hud.horn"), hornState, running && wait === 0);
    const coal = blastCost(world);
    const costText = t("hud.blastCost", { coal });
    const blastState = this.aiming ? t("hud.blastArmed") : this.font.measure(costText) <= aw - 6 ? costText : String(coal);
    this.drawAction(ctx, this.blastButton, t("hud.blast"), blastState, running && (this.aiming || canAfford(world)), this.aiming);
    this.drawAction(ctx, this.shopButton, t("hud.shop"), this.placing ? t("hud.placing") : t("hud.shopOpen"), running, this.placing !== undefined);

    // The dwarves' roles, on tablets above Retreat: guards, then prospectors
    // (from those not on guard); tap a tablet's halves for fewer or more.
    this.guardsButton = { x: width - 2 - buttonW, y: y - h - 2, w: buttonW, h };
    // Prospecting means nothing when the player says where to dig.
    this.prospectButton = world.orders ? { x: 0, y: 0, w: 0, h: 0 } : { x: width - 2 - buttonW, y: y - 2 * (h + 2), w: buttonW, h };
    const free = world.dwarves.count - world.guards;
    this.drawRole(ctx, world, this.guardsButton, t("hud.guards"), world.guards, world.dwarves.count);
    if (!world.orders) this.drawRole(ctx, world, this.prospectButton, t("hud.prospectors"), Math.min(world.prospectors, free), free);

    this.recallButton = { x: width - 2 - buttonW, y, w: buttonW, h };
    this.panels.draw(ctx, "stone", this.recallButton.x, y, buttonW, h);
    const armed = now < this.armedUntil && world.status === "running";
    const label = world.status === "running" ? t(armed ? "hud.recallSure" : "hud.recall") : t("hud.recalling");
    const tone: Tone = world.status !== "running" ? "faded" : armed ? "danger" : "accent";
    this.text(ctx, label, this.recallButton.x + Math.floor(buttonW / 2), y + Math.floor((h - 8) / 2), tone, "center");
  }

  /** An action tablet: its name over its state; lit when it can be used, red while it waits for its target. */
  private drawAction(ctx: CanvasRenderingContext2D, r: Rect, label: string, state: string, usable: boolean, armed = false): void {
    this.panels.draw(ctx, "stone", r.x, r.y, r.w, r.h);
    const inner = STONE.interior(r.w, r.h);
    const cx = r.x + Math.floor(r.w / 2);
    this.text(ctx, label, cx, r.y + inner.y, armed ? "danger" : usable ? "accent" : "faded", "center");
    this.text(ctx, state, cx, r.y + inner.y + LINE, usable ? "text" : "faded", "center");
  }

  /** The shop: what the camp can buy with this dive's loot. Tap a row to arm it, again to buy. */
  private drawShop(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, now: number): void {
    ctx.fillStyle = "rgba(8, 5, 12, 0.6)";
    ctx.fillRect(0, 0, width, height);
    const w = Math.min(width - 10, 180);
    const inner = STONE.interior(w, 100);
    const rowH = 2 * LINE + 6;
    const h = 2 * inner.y + 2 * LINE + 4 + SHOP_ITEMS.length * (rowH + 2) + 26;
    const x = Math.floor((width - w) / 2);
    const y = Math.max(4, Math.floor((height - h) / 2));
    this.panels.draw(ctx, "stone", x, y, w, h);
    const ix = x + inner.x;
    let ty = y + inner.y;
    this.text(ctx, t("shop.title"), x + (w >> 1), ty, "accent", "center");
    this.text(ctx, t("shop.subtitle"), x + (w >> 1), ty + LINE, "faded", "center");
    ty += 2 * LINE + 4;
    this.shopRows = [];
    for (const item of SHOP_ITEMS) {
      const ok = canBuy(world, item);
      const armed = this.shopArmed === item && now < this.shopArmedUntil;
      const r = { x: ix - 2, y: ty, w: inner.w + 4, h: rowH };
      this.shopRows.push(r);
      ctx.fillStyle = armed ? "rgba(192, 64, 46, 0.25)" : "rgba(0, 0, 0, 0.2)";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      const what = t(`shop.${item}` as StringKey, { n: Math.min(world.mods.ballistas, 4) });
      this.text(ctx, what, ix, ty + 2, ok ? "text" : "faded");
      const cost = Object.entries(price(world, item))
        .map(([res, units]) => `${units} ${t(`resource.${res}` as StringKey)}`)
        .join(", ");
      this.text(ctx, armed ? t("shop.sure", { cost }) : cost, ix, ty + 2 + LINE, armed ? "danger" : ok ? "faded" : "faded");
      ty += rowH + 2;
    }
    const bw = 60;
    this.shopClose = { x: x + Math.floor((w - bw) / 2), y: ty + 2, w: bw, h: 22 };
    this.panels.draw(ctx, "stone", this.shopClose.x, this.shopClose.y, bw, 22);
    this.text(ctx, t("shop.close"), this.shopClose.x + (bw >> 1), this.shopClose.y + 7, "accent", "center");
  }

  /** A role tablet: its name, and "- n/max +" with the signs lit while they can be used. */
  private drawRole(ctx: CanvasRenderingContext2D, world: World, r: Rect, label: string, n: number, max: number): void {
    this.panels.draw(ctx, "stone", r.x, r.y, r.w, r.h);
    const inner = STONE.interior(r.w, r.h);
    const running = world.status === "running";
    this.text(ctx, label, r.x + Math.floor(r.w / 2), r.y + inner.y, "faded", "center");
    const ly = r.y + inner.y + LINE;
    this.text(ctx, "-", r.x + 9, ly, running && n > 0 ? "accent" : "faded", "center");
    this.text(ctx, `${n}/${max}`, r.x + Math.floor(r.w / 2), ly, "text", "center");
    this.text(ctx, "+", r.x + r.w - 9, ly, running && n < max ? "accent" : "faded", "center");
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

  /** An incident: what the troop came upon, and two options on cards (one greyed when it cannot be paid). */
  private drawIncident(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const incident = INCIDENTS[world.incident];
    if (!incident) return;
    const textWidth = STONE.interior(this.cardWidth(width), 100).w;
    const cards = incident.options.map((option, k): Card => {
      const ok = canDecide(world, k);
      const label = t(`incident.${incident.id}.${option.id}` as StringKey, option.values?.(world) ?? {});
      return {
        name: ok ? `${k + 1}.` : `${k + 1}. ${t("incident.cannot")}`,
        nameTone: ok ? "accent" : "faded",
        tag: "",
        lines: this.font.wrap(label, textWidth).slice(0, 3),
      };
    });
    const intro = this.font.wrap(t(`incident.${incident.id}.text` as StringKey), this.cardWidth(width));
    this.drawCards(ctx, width, height, t(`incident.${incident.id}.title` as StringKey), intro.join(" "), cards, "stone", intro);
  }

  private drawOaths(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
    const textWidth = THEMES.parchment.interior(this.cardWidth(width), 100).w;
    const cards = world.oathOffer.map((oath: Oath): Card => {
      const vow = t(`oath.${oath.goal}` as StringKey, { target: oath.target });
      const reward = oath.scrolls === 1 ? t("oath.reward.1") : t("oath.reward.n", { scrolls: oath.scrolls });
      return {
        name: t(`oath.difficulty.${oath.difficulty}` as StringKey),
        nameTone: oath.difficulty >= 2 ? "danger" : "text",
        tag: "",
        lines: [...this.font.wrap(vow, textWidth).slice(0, 2), reward],
      };
    });
    this.drawCards(ctx, width, height, t("oath.title"), t("oath.subtitle"), cards, "parchment");
  }

  private cardWidth(width: number): number {
    return Math.min(width - 10, 180);
  }

  /** Dims the screen and stacks cards under a title; remembers where they are for taps. */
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
  ): void {
    ctx.fillStyle = "rgba(8, 5, 12, 0.65)";
    ctx.fillRect(0, 0, width, height);
    const w = this.cardWidth(width);
    const x = Math.floor((width - w) / 2);
    const inner = THEMES[material].interior(w, 100);
    const gap = 4;
    const sub = subtitleLines ?? [subtitle];
    const titleH = (1 + sub.length) * LINE + 6;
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
    // The dive's tale: the closest shave, the kills, who did the damage, its hero and its fallen.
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

/** The dive's tale for the end tablet, as lines with their tones. */
export function tale(world: World, names: readonly string[]): { text: string; tone: Tone }[] {
  const lines: { text: string; tone: Tone }[] = [];
  const shave = Math.round(100 * world.lowestCamp);
  lines.push(shave >= 100 ? { text: t("end.untouched"), tone: "text" } : { text: t("end.closest", { pct: shave }), tone: shave < 25 ? "danger" : "text" });
  if (world.kills > 0) {
    const kinds = ENEMY_KINDS.map((kind, k) => ({ name: kind.name, n: world.killsByKind[k] ?? 0 }))
      .filter((k) => k.n > 0)
      .map((k) => `${t(`enemy.${k.name}` as StringKey)} ${k.n}`);
    lines.push({ text: t("end.kills", { kills: world.kills, list: kinds.join(", ") }), tone: "text" });
    const sources = (["bolts", "guards", "picks", "spikes"] as const)
      .map((name, s) => ({ name, n: Math.round(world.damageBy[s] ?? 0) }))
      .filter((d) => d.n > 0)
      .map((d) => `${t(`end.by.${d.name}` as StringKey)} ${d.n}`);
    if (sources.length > 0) lines.push({ text: t("end.damage", { list: sources.join(", ") }), tone: "faded" });
  }
  // The hero, as the roster will judge it: most mined, a kill worth three, among those who lived.
  const { dwarves } = world;
  let hero = -1;
  let best = 0;
  for (let i = 0; i < Math.min(dwarves.count, names.length); i++) {
    if (world.fallen.includes(i)) continue;
    const deeds = (dwarves.units[i] ?? 0) + 3 * (dwarves.kills[i] ?? 0);
    if (deeds > best) {
      best = deeds;
      hero = i;
    }
  }
  if (hero >= 0) lines.push({ text: t("end.hero", { name: names[hero] ?? "" }), tone: "accent" });
  const fallen = world.fallen.map((i) => names[i]).filter((n): n is string => n !== undefined);
  if (fallen.length > 0) lines.push({ text: t("end.fallen", { names: fallen.join(", ") }), tone: "danger" });
  else if (world.fallen.length > 0) lines.push({ text: t("end.fallenHands", { n: world.fallen.length }), tone: "danger" });
  return lines;
}
