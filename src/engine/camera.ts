// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A 2D camera over a world measured in art pixels. Zoom is a whole number
// (1 = one art pixel per logical pixel), so pixel art stays crisp. The view
// offset is snapped to whole screen pixels when drawing, so everything
// aligned to art pixels lands on whole logical pixels.

export class Camera {
  /** World position (art pixels) of the view's top-left corner. */
  x = 0;
  y = 0;
  zoom = 1;
  readonly minZoom: number;
  readonly maxZoom: number;
  worldWidth: number;
  worldHeight: number;
  viewWidth: number;
  viewHeight: number;

  /** Whether the zoom may lie between whole numbers (else it snaps to them, for crisp pixels). */
  readonly free: boolean;

  constructor(worldWidth: number, worldHeight: number, viewWidth: number, viewHeight: number, minZoom = 1, maxZoom = 4, free = false) {
    this.free = free;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.viewWidth = viewWidth;
    this.viewHeight = viewHeight;
    this.minZoom = minZoom;
    this.maxZoom = maxZoom;
  }

  /** The view's top-left in screen pixels, snapped: screen = world * zoom - offset. */
  get offsetX(): number {
    return Math.round(this.x * this.zoom);
  }

  get offsetY(): number {
    return Math.round(this.y * this.zoom);
  }

  /** Screen (logical) position of a world point, in whole pixels for art-aligned points. */
  screenX(worldX: number): number {
    return Math.round(worldX * this.zoom) - this.offsetX;
  }

  screenY(worldY: number): number {
    return Math.round(worldY * this.zoom) - this.offsetY;
  }

  worldX(screenX: number): number {
    return (screenX + this.offsetX) / this.zoom;
  }

  worldY(screenY: number): number {
    return (screenY + this.offsetY) / this.zoom;
  }

  /** Centres the view on a world point. */
  centreOn(worldX: number, worldY: number): void {
    this.x = worldX - this.viewWidth / this.zoom / 2;
    this.y = worldY - this.viewHeight / this.zoom / 2;
    this.clamp();
  }

  /** Moves the view by a screen distance (e.g. a finger drag). */
  panBy(screenDx: number, screenDy: number): void {
    this.x -= screenDx / this.zoom;
    this.y -= screenDy / this.zoom;
    this.clamp();
  }

  /** Changes zoom, keeping the world point under screen (sx, sy) in place. */
  zoomAt(zoom: number, sx: number, sy: number): void {
    const z = Math.min(this.maxZoom, Math.max(this.minZoom, this.free ? zoom : Math.round(zoom)));
    if (Math.abs(z - this.zoom) < 1e-6) return;
    const wx = this.x + sx / this.zoom;
    const wy = this.y + sy / this.zoom;
    this.zoom = z;
    this.x = wx - sx / z;
    this.y = wy - sy / z;
    this.clamp();
  }

  resize(viewWidth: number, viewHeight: number): void {
    this.viewWidth = viewWidth;
    this.viewHeight = viewHeight;
    this.clamp();
  }

  /** Keeps the view inside the world, or centres the world if it is smaller. */
  clamp(): void {
    const w = this.viewWidth / this.zoom;
    const h = this.viewHeight / this.zoom;
    this.x = w >= this.worldWidth ? (this.worldWidth - w) / 2 : Math.min(Math.max(this.x, 0), this.worldWidth - w);
    this.y = h >= this.worldHeight ? (this.worldHeight - h) / 2 : Math.min(Math.max(this.y, 0), this.worldHeight - h);
  }
}
