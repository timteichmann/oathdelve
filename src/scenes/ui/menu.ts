// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The game menu, opened from a small stone button in the top right corner
// of every scene: music and sound switches, a reset of the game (asked
// twice), and the About page with the license and a button to the source
// code.

import type { SoundId } from "../../art/sounds.ts";
import { COPYRIGHT, GAME_NAME, openSource, SOURCE_URL } from "../../core/about.ts";
import { nextMotion, type Settings } from "../../core/settings.ts";
import type { PixelFont } from "../../engine/font.ts";
import { t } from "../../lang/index.ts";
import { type Panels, THEMES } from "./panels.ts";

interface Target {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly action: () => void;
}

type Tone = "text" | "faded" | "accent" | "danger";

const LINE = 11;
const STONE = THEMES.stone;
/** Size of the menu button, and the room scenes leave for it on the right. */
export const MENU_BUTTON = 20;
export const MENU_RESERVE = MENU_BUTTON + 4;

export class GameMenu {
  isOpen = false;
  private page: Page = "main";
  /** The ledger's lines, when there is a town to keep one (set by the game). */
  ledger: (() => readonly { readonly left: string; readonly right?: string; readonly tone: Tone }[]) | undefined;
  /** Starts the game over from a fresh town (set by the game). */
  reset: (() => void) | undefined;
  private targets: Target[] = [];
  private readonly font: PixelFont;
  private readonly panels: Panels;
  /** The player's settings (shared: scenes read motion from here). */
  readonly settings: Settings;
  private readonly saveSettings: () => void;
  private readonly play: (sound: SoundId) => void;

  /** `saveSettings` runs after every change of the settings; `play` plays the menu's sounds. */
  constructor(font: PixelFont, panels: Panels, settings: Settings, saveSettings: () => void, play: (sound: SoundId) => void = () => {}) {
    this.font = font;
    this.panels = panels;
    this.settings = settings;
    this.saveSettings = saveSettings;
    this.play = play;
  }

  open(page: Page = "main"): void {
    this.isOpen = true;
    this.page = page;
  }

  close(): void {
    this.isOpen = false;
    this.page = "main";
  }

  /** Labels of the buttons on screen (for the smoke test). */
  labels(): string[] {
    return this.targets.map((target) => target.label);
  }

  /** Handles a tap; returns true if the menu (or its button) took it. */
  tap(x: number, y: number): boolean {
    for (const target of this.targets) {
      if (x >= target.x && y >= target.y && x < target.x + target.w && y < target.y + target.h) {
        target.action();
        return true;
      }
    }
    // While open, the menu takes every tap.
    return this.isOpen;
  }

  /** Draws the menu button, and the menu over everything when it is open. */
  draw(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    this.targets = [];
    if (!this.isOpen) {
      this.drawMenuButton(ctx, width);
      return;
    }
    ctx.fillStyle = "rgba(8, 5, 12, 0.7)";
    ctx.fillRect(0, 0, width, height);
    if (this.page === "about") this.drawAbout(ctx, width, height);
    else if (this.page === "ledger") this.drawLedger(ctx, width, height);
    else if (this.page === "reset") this.drawReset(ctx, width, height);
    else this.drawMain(ctx, width, height);
  }

  private text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, tone: Tone = "text", align: "left" | "center" = "left"): void {
    this.font.draw(ctx, s, x, y, { color: STONE[tone], align, ...(STONE.shadow ? { shadow: STONE.shadow } : {}) });
  }

  private button(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number, tone: Tone, action: () => void): void {
    this.panels.draw(ctx, "stone", x, y, w, 22);
    this.text(ctx, label, x + (w >> 1), y + 7, tone, "center");
    this.targets.push({ x, y, w, h: 22, label, action });
  }

  private drawMenuButton(ctx: CanvasRenderingContext2D, width: number): void {
    const x = width - 2 - MENU_BUTTON;
    const y = 2;
    this.panels.draw(ctx, "stone", x, y, MENU_BUTTON, MENU_BUTTON);
    // Three carved bars.
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = STONE.shadow ?? "#000";
      ctx.fillRect(x + 5, y + 6 + k * 4, 10, 2);
      ctx.fillStyle = STONE.text;
      ctx.fillRect(x + 5, y + 5 + k * 4, 10, 2);
    }
    this.targets.push({
      x,
      y,
      w: MENU_BUTTON,
      h: MENU_BUTTON,
      label: t("menu.title"),
      action: () => {
        this.play("ui.open");
        this.open();
      },
    });
  }

  private panel(ctx: CanvasRenderingContext2D, width: number, height: number, lines: number, buttons: number): { x: number; y: number; w: number; inner: ReturnType<PanelInterior> } {
    const w = Math.min(width - 10, 180);
    const inner = STONE.interior(w, 100);
    const h = lines * LINE + buttons * 26 + 2 * inner.y + 4;
    const x = Math.floor((width - w) / 2);
    const y = Math.max(4, Math.floor((height - h) / 2));
    this.panels.draw(ctx, "stone", x, y, w, h);
    return { x, y, w, inner };
  }

  /** The ledger: what was met and what comes next, and Back. */
  private drawLedger(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const w = Math.min(width - 10, 180);
    const innerW = STONE.interior(w, 100).w;
    const rows: { left: string; right?: string; tone: Tone }[] = [];
    for (const line of this.ledger?.() ?? []) {
      if (line.right !== undefined) rows.push({ left: line.left, right: line.right, tone: line.tone });
      else for (const part of this.font.wrap(line.left, innerW)) rows.push({ left: part, tone: line.tone });
    }
    const { x, y, inner } = this.panel(ctx, width, height, rows.length + 2, 1);
    let ty = y + inner.y;
    this.text(ctx, t("ledger.title"), x + (w >> 1), ty, "accent", "center");
    ty += LINE + 4;
    for (const row of rows) {
      // A name too long for its row is cut short before the right-hand text.
      let left = row.left;
      const room = inner.w - (row.right !== undefined ? this.font.measure(row.right) + 6 : 0);
      if (this.font.measure(left) > room) {
        while (left.length > 1 && this.font.measure(`${left}..`) > room) left = left.slice(0, -1);
        left = `${left.trimEnd()}..`;
      }
      this.text(ctx, left, x + inner.x, ty, row.tone);
      if (row.right !== undefined) this.font.draw(ctx, row.right, x + inner.x + inner.w, ty, { color: STONE[row.tone], align: "right", ...(STONE.shadow ? { shadow: STONE.shadow } : {}) });
      ty += LINE;
    }
    ty += LINE - 4;
    this.button(ctx, t("menu.back"), x + inner.x, ty, w - 2 * inner.x, "text", () => {
      this.play("ui.close");
      this.page = "main";
    });
  }

  private drawMain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const { x, y, w, inner } = this.panel(ctx, width, height, 2, 5 + (this.ledger ? 1 : 0) + (this.reset ? 1 : 0));
    let ty = y + inner.y;
    this.text(ctx, t("menu.title"), x + (w >> 1), ty, "accent", "center");
    ty += LINE + 4;
    const bw = w - 2 * inner.x;
    const bx = x + inner.x;
    const state = (on: boolean): string => t(on ? "menu.on" : "menu.off");
    this.button(ctx, t("menu.music", { state: state(this.settings.music) }), bx, ty, bw, this.settings.music ? "text" : "faded", () => {
      this.settings.music = !this.settings.music;
      this.saveSettings();
      this.play(this.settings.music ? "ui.on" : "ui.off");
    });
    ty += 26;
    this.button(ctx, t("menu.sounds", { state: state(this.settings.sounds) }), bx, ty, bw, this.settings.sounds ? "text" : "faded", () => {
      this.settings.sounds = !this.settings.sounds;
      this.saveSettings();
      this.play(this.settings.sounds ? "ui.on" : "ui.off");
    });
    ty += 26;
    const motion = this.settings.motion;
    this.button(ctx, t("menu.motion", { state: t(`menu.motion.${motion}`) }), bx, ty, bw, motion === "full" ? "text" : "faded", () => {
      this.settings.motion = nextMotion(motion);
      this.saveSettings();
      this.play("ui.tap");
    });
    ty += 26 + LINE - 4;
    if (this.ledger) {
      this.button(ctx, t("ledger.title"), bx, ty, bw, "text", () => {
        this.play("ui.tap");
        this.page = "ledger";
      });
      ty += 26;
    }
    this.button(ctx, t("menu.about"), bx, ty, bw, "text", () => {
      this.play("ui.tap");
      this.page = "about";
    });
    ty += 26;
    if (this.reset) {
      this.button(ctx, t("menu.reset"), bx, ty, bw, "danger", () => {
        this.play("ui.tap");
        this.page = "reset";
      });
      ty += 26;
    }
    this.button(ctx, t("menu.close"), bx, ty, bw, "accent", () => {
      this.play("ui.close");
      this.close();
    });
  }

  /** Asks before the game starts over: Reset, or Back. */
  private drawReset(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const w = Math.min(width - 10, 180);
    const lines = this.font.wrap(t("menu.reset.ask"), STONE.interior(w, 100).w);
    const { x, y, inner } = this.panel(ctx, width, height, lines.length + 2, 2);
    let ty = y + inner.y;
    this.text(ctx, t("menu.reset"), x + (w >> 1), ty, "danger", "center");
    ty += LINE + 4;
    for (const line of lines) {
      this.text(ctx, line, x + inner.x, ty);
      ty += LINE;
    }
    ty += LINE - 4;
    const bw = w - 2 * inner.x;
    this.button(ctx, t("menu.reset.confirm"), x + inner.x, ty, bw, "danger", () => {
      this.play("ui.close");
      this.close();
      this.reset?.();
    });
    ty += 26;
    this.button(ctx, t("menu.back"), x + inner.x, ty, bw, "text", () => {
      this.play("ui.tap");
      this.page = "main";
    });
  }

  private drawAbout(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const textWidth = Math.min(width - 10, 180) - 10;
    const body: { s: string; tone: Tone }[] = [];
    const add = (s: string, tone: Tone = "text"): void => {
      for (const line of this.font.wrap(s, textWidth)) body.push({ s: line, tone });
    };
    add(GAME_NAME, "accent");
    add(t("about.version", { version: __APP_VERSION__ }), "faded");
    add(t("about.build", { build: __APP_BUILD__ }), "faded");
    add(COPYRIGHT);
    body.push({ s: "", tone: "text" });
    add(t("about.license"));
    body.push({ s: "", tone: "text" });
    add(t("about.brand"), "faded");
    body.push({ s: "", tone: "text" });
    // The address breaks after its last slash if it does not fit on one line.
    const address = SOURCE_URL.replace("https://", "");
    if (this.font.measure(address) <= textWidth) add(address, "accent");
    else {
      const cut = address.lastIndexOf("/") + 1;
      add(address.slice(0, cut), "accent");
      add(address.slice(cut), "accent");
    }
    const { x, y, w, inner } = this.panel(ctx, width, height, body.length, 2);
    let ty = y + inner.y;
    for (const line of body) {
      this.text(ctx, line.s, x + inner.x, ty, line.tone);
      ty += LINE;
    }
    ty += 4;
    const bw = w - 2 * inner.x;
    this.button(ctx, t("about.source"), x + inner.x, ty, bw, "accent", () => {
      this.play("ui.tap");
      openSource();
    });
    ty += 26;
    this.button(ctx, t("menu.back"), x + inner.x, ty, bw, "text", () => {
      this.play("ui.tap");
      this.page = "main";
    });
  }
}

type PanelInterior = typeof STONE.interior;
type Page = "main" | "about" | "ledger" | "reset";
