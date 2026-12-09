// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Renders at a low logical resolution and lets the browser scale the canvas
// up by a whole number of device pixels, so pixel art stays crisp. The
// logical size grows to fill the screen; the designed area is centred in it.

/** The area every screen is designed for, in logical pixels (portrait). */
export const DESIGN_WIDTH = 180;
export const DESIGN_HEIGHT = 320;

export interface Layout {
  /** Device pixels per logical pixel (a whole number, at least 1). */
  readonly scale: number;
  /** Logical size of the canvas. */
  readonly width: number;
  readonly height: number;
  /** Top-left of the designed area inside the canvas, in logical pixels. */
  readonly designX: number;
  readonly designY: number;
  /** Placement of the canvas on the page, in CSS pixels. */
  readonly cssLeft: number;
  readonly cssTop: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
}

/**
 * Picks the largest whole-number scale at which the designed area still fits
 * into the viewport, then grows the logical size to cover the viewport.
 */
export function computeLayout(
  viewportCssWidth: number,
  viewportCssHeight: number,
  devicePixelRatio: number,
  designWidth = DESIGN_WIDTH,
  designHeight = DESIGN_HEIGHT,
): Layout {
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const deviceWidth = Math.max(1, Math.floor(viewportCssWidth * dpr));
  const deviceHeight = Math.max(1, Math.floor(viewportCssHeight * dpr));
  const scale = Math.max(
    1,
    Math.floor(Math.min(deviceWidth / designWidth, deviceHeight / designHeight)),
  );
  const width = Math.max(1, Math.floor(deviceWidth / scale));
  const height = Math.max(1, Math.floor(deviceHeight / scale));
  // Centre the canvas; the few leftover device pixels become a thin border.
  const left = Math.floor((deviceWidth - width * scale) / 2);
  const top = Math.floor((deviceHeight - height * scale) / 2);
  return {
    scale,
    width,
    height,
    designX: Math.floor((width - designWidth) / 2),
    designY: Math.floor((height - designHeight) / 2),
    cssLeft: left / dpr,
    cssTop: top / dpr,
    cssWidth: (width * scale) / dpr,
    cssHeight: (height * scale) / dpr,
  };
}

export class Display {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  layout: Layout;
  private readonly listeners: ((layout: Layout) => void)[] = [];

  constructor(parent: HTMLElement = document.body) {
    this.canvas = document.createElement("canvas");
    parent.append(this.canvas);
    const ctx = this.canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
    this.layout = this.measure();
    this.apply();
    const update = (): void => this.update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    this.watchDevicePixelRatio();
  }

  get width(): number {
    return this.layout.width;
  }

  get height(): number {
    return this.layout.height;
  }

  /** Called after every change of the logical size or scale. */
  onResize(listener: (layout: Layout) => void): void {
    this.listeners.push(listener);
  }

  /** Converts client (CSS) coordinates, e.g. from a pointer event, to logical pixels. */
  toLogical(clientX: number, clientY: number): { x: number; y: number } {
    const { cssLeft, cssTop, cssWidth, cssHeight, width, height } = this.layout;
    return {
      x: ((clientX - cssLeft) * width) / cssWidth,
      y: ((clientY - cssTop) * height) / cssHeight,
    };
  }

  private measure(): Layout {
    const viewport = window.visualViewport;
    const w = viewport?.width ?? window.innerWidth;
    const h = viewport?.height ?? window.innerHeight;
    return computeLayout(w, h, window.devicePixelRatio);
  }

  private update(): void {
    const next = this.measure();
    const prev = this.layout;
    if (
      next.width === prev.width &&
      next.height === prev.height &&
      next.scale === prev.scale &&
      next.cssLeft === prev.cssLeft &&
      next.cssTop === prev.cssTop &&
      next.cssWidth === prev.cssWidth
    ) {
      return;
    }
    this.layout = next;
    this.apply();
    for (const listener of this.listeners) listener(next);
  }

  private apply(): void {
    const { canvas, layout } = this;
    // Resizing clears the canvas and resets its state, so only do it on change.
    if (canvas.width !== layout.width) canvas.width = layout.width;
    if (canvas.height !== layout.height) canvas.height = layout.height;
    canvas.style.left = `${layout.cssLeft}px`;
    canvas.style.top = `${layout.cssTop}px`;
    canvas.style.width = `${layout.cssWidth}px`;
    canvas.style.height = `${layout.cssHeight}px`;
    this.ctx.imageSmoothingEnabled = false;
  }

  /** Zooming the page or moving to another screen changes devicePixelRatio. */
  private watchDevicePixelRatio(): void {
    const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener(
      "change",
      () => {
        this.update();
        this.watchDevicePixelRatio();
      },
      { once: true },
    );
  }
}
