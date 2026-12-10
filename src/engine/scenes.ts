// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// One loop and one set of gestures for the whole game, handed to the
// current scene. Switching scenes fades to black and back.

import type { Display } from "./display.ts";
import { attachGestures } from "./gestures.ts";
import { Loop } from "./loop.ts";
import { measure } from "./perf.ts";

export interface Scene {
  /** One fixed simulation step. */
  update?(): void;
  /** Draws the scene; alpha interpolates between the last two steps. */
  render(ctx: CanvasRenderingContext2D, width: number, height: number, alpha: number): void;
  tap?(x: number, y: number): void;
  pan?(dx: number, dy: number): void;
  /** A thumb stick (see GestureHandlers.stick), for fingers put down where `sticks` says. */
  stick?(phase: "start" | "move" | "end", x: number, y: number): void;
  sticks?(x: number, y: number): boolean;
  pinch?(zoom: number, x: number, y: number): void;
  zoomStep?(direction: 1 | -1, x: number, y: number): void;
  zoom?(): number;
  resize?(width: number, height: number): void;
  exit?(): void;
}

const FADE_MS = 180;

export class SceneManager {
  private readonly display: Display;
  private scene: Scene | undefined;
  private next: Scene | undefined;
  /** Fade: start time and direction (out to black, then in). */
  private fadeStart = -1;
  private fadingOut = false;

  constructor(display: Display) {
    this.display = display;
    attachGestures(display.canvas, (x, y) => display.toLogical(x, y), () => display, {
      zoom: () => this.scene?.zoom?.() ?? 1,
      tap: (x, y) => {
        if (this.fadeStart < 0) this.scene?.tap?.(x, y);
      },
      pan: (dx, dy) => this.scene?.pan?.(dx, dy),
      stick: (phase, x, y) => this.scene?.stick?.(phase, x, y),
      sticks: (x, y) => this.fadeStart < 0 && (this.scene?.sticks?.(x, y) ?? false),
      pinch: (zoom, x, y) => this.scene?.pinch?.(zoom, x, y),
      zoomStep: (direction, x, y) => this.scene?.zoomStep?.(direction, x, y),
    });
    display.onResize(({ width, height }) => this.scene?.resize?.(width, height));
    new Loop(
      () => measure("sim", () => this.scene?.update?.()),
      (alpha) => measure("draw", () => this.render(alpha)),
    ).start();
  }

  /** Shows `scene`, fading over from the current one (if any). */
  show(scene: Scene): void {
    if (!this.scene) {
      this.scene = scene;
      scene.resize?.(this.display.width, this.display.height);
      return;
    }
    this.next = scene;
    this.fadeStart = performance.now();
    this.fadingOut = true;
  }

  private render(alpha: number): void {
    const { ctx, width, height } = this.display;
    this.scene?.render(ctx, width, height, alpha);
    if (this.fadeStart < 0) return;
    const t = Math.min(1, (performance.now() - this.fadeStart) / FADE_MS);
    if (this.fadingOut && t >= 1 && this.next) {
      this.scene?.exit?.();
      this.scene = this.next;
      this.next = undefined;
      this.scene.resize?.(width, height);
      this.fadingOut = false;
      this.fadeStart = performance.now();
    } else if (!this.fadingOut && t >= 1) {
      this.fadeStart = -1;
      return;
    }
    const darkness = this.fadingOut ? t : 1 - t;
    ctx.fillStyle = `rgba(0, 0, 0, ${darkness.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}
