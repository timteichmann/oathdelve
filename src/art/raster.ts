// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A tiny stand-in for a canvas context that only knows fillStyle and
// fillRect (all the painters use), drawing into an RGBA buffer with
// source-over blending. It lets tests and tools paint art in Node, where
// there is no canvas.

export class Raster {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  private colour: readonly [number, number, number, number] = [0, 0, 0, 1];
  private style = "#000000";

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8Array(width * height * 4);
  }

  get fillStyle(): string {
    return this.style;
  }

  set fillStyle(value: string) {
    this.style = value;
    this.colour = parseColour(value);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const [r, g, b, a] = this.colour;
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w));
    const y1 = Math.min(this.height, Math.round(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const i = (py * this.width + px) * 4;
        const da = (this.rgba[i + 3] ?? 0) / 255;
        const oa = a + da * (1 - a);
        const blend = (s: number, d: number): number => (oa === 0 ? 0 : Math.round((s * a + d * da * (1 - a)) / oa));
        this.rgba[i] = blend(r, this.rgba[i] ?? 0);
        this.rgba[i + 1] = blend(g, this.rgba[i + 1] ?? 0);
        this.rgba[i + 2] = blend(b, this.rgba[i + 2] ?? 0);
        this.rgba[i + 3] = Math.round(oa * 255);
      }
    }
  }

  /** FNV-1a over the pixels: equal pictures, equal hashes. */
  hash(): number {
    let h = 0x811c9dc5;
    for (let k = 0; k < this.rgba.length; k++) h = Math.imul(h ^ (this.rgba[k] ?? 0), 0x01000193);
    return h >>> 0;
  }
}

/** "#rgb", "#rrggbb" or "rgba(r, g, b, a)" to [r, g, b, a] with a in 0..1. */
export function parseColour(value: string): [number, number, number, number] {
  if (value.startsWith("#")) {
    const hex = value.length === 4 ? value.replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3") : value;
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 1];
  }
  const m = /rgba?\(([^)]*)\)/.exec(value);
  if (!m) return [0, 0, 0, 1];
  const parts = (m[1] ?? "").split(",").map((s) => Number(s.trim()));
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}
