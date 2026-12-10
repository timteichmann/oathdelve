// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Pixel fonts from text maps. Glyphs are baked once per colour (and
// optional 1-pixel shadow) into a strip bitmap, so drawing text is one
// drawImage per character, scaled by a whole number.

import { bake } from "./bake.ts";

export interface FontSpec {
  /** Rows per glyph, and the baseline row (the last row of capitals). */
  readonly height: number;
  readonly baseline: number;
  /** Pixels between glyphs, and from one line's top to the next. */
  readonly spacing: number;
  readonly lineHeight: number;
  /** Drawn for characters the font lacks. */
  readonly fallback: string;
  readonly glyphs: Readonly<Record<string, readonly string[]>>;
}

export interface TextStyle {
  readonly color: string;
  /** Colour of a shadow one pixel below the text. */
  readonly shadow?: string;
  readonly scale?: number;
  readonly align?: "left" | "center" | "right";
}

interface Strip {
  readonly image: ImageBitmap;
  readonly x: ReadonlyMap<string, number>;
}

/** Checks a font: every glyph `height` rows of equal width, '#' and '.' only. */
export function validateFont(spec: FontSpec): void {
  if (!(spec.fallback in spec.glyphs)) throw new Error(`font: no fallback glyph "${spec.fallback}"`);
  for (const [ch, rows] of Object.entries(spec.glyphs)) {
    if (rows.length !== spec.height) throw new Error(`font: "${ch}" has ${rows.length} rows, expected ${spec.height}`);
    const width = rows[0]?.length ?? 0;
    for (const row of rows) {
      if (row.length !== width) throw new Error(`font: "${ch}" has rows of different widths`);
      if (!/^[#.]*$/.test(row)) throw new Error(`font: "${ch}" has characters other than '#' and '.'`);
    }
  }
}

export class PixelFont {
  readonly spec: FontSpec;
  private readonly widths = new Map<string, number>();
  private readonly strips = new Map<string, Strip>();

  constructor(spec: FontSpec) {
    validateFont(spec);
    this.spec = spec;
    for (const [ch, rows] of Object.entries(spec.glyphs)) this.widths.set(ch, rows[0]?.length ?? 0);
  }

  private glyph(ch: string): string {
    return this.widths.has(ch) ? ch : this.spec.fallback;
  }

  /** Width of a single line in font pixels (unscaled). */
  measure(text: string): number {
    let width = 0;
    let first = true;
    for (const ch of text) {
      if (!first) width += this.spec.spacing;
      width += this.widths.get(this.glyph(ch)) ?? 0;
      first = false;
    }
    return width;
  }

  /**
   * Breaks text into lines of at most maxWidth font pixels, at spaces and
   * explicit newlines. A word longer than a line is split.
   */
  wrap(text: string, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(" ")) {
        const candidate = line === "" ? word : `${line} ${word}`;
        if (this.measure(candidate) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line !== "") lines.push(line);
        line = word;
        while (this.measure(line) > maxWidth && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && this.measure(line.slice(0, cut)) > maxWidth) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /** Draws one line with its top-left (or top-centre/right) at screen (x, y); also into a baked bitmap. */
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, style: TextStyle): void {
    const scale = style.scale ?? 1;
    const strip = this.strip(style.color, style.shadow);
    const height = this.spec.height + (style.shadow ? 1 : 0);
    let cx = x;
    if (style.align === "center") cx -= Math.floor(this.measure(text) / 2) * scale;
    else if (style.align === "right") cx -= this.measure(text) * scale;
    for (const raw of text) {
      const ch = this.glyph(raw);
      const width = this.widths.get(ch) ?? 0;
      const sx = strip.x.get(ch) ?? 0;
      if (width > 0) ctx.drawImage(strip.image, sx, 0, width, height, cx, y, width * scale, height * scale);
      cx += (width + this.spec.spacing) * scale;
    }
  }

  /** Draws wrapped lines one under the other; returns the height used (screen pixels). */
  drawLines(ctx: CanvasRenderingContext2D, lines: readonly string[], x: number, y: number, style: TextStyle): number {
    const step = this.spec.lineHeight * (style.scale ?? 1);
    lines.forEach((line, i) => this.draw(ctx, line, x, y + i * step, style));
    return lines.length * step;
  }

  private strip(color: string, shadow: string | undefined): Strip {
    const key = `${color}|${shadow ?? ""}`;
    const cached = this.strips.get(key);
    if (cached) return cached;
    const x = new Map<string, number>();
    let total = 0;
    for (const [ch, width] of this.widths) {
      x.set(ch, total);
      total += width + 1;
    }
    const { spec } = this;
    const image = bake(Math.max(1, total), spec.height + 1, (ctx) => {
      const paint = (dy: number, fill: string): void => {
        ctx.fillStyle = fill;
        for (const [ch, rows] of Object.entries(spec.glyphs)) {
          const ox = x.get(ch) ?? 0;
          rows.forEach((row, ry) => {
            for (let rx = 0; rx < row.length; rx++) if (row[rx] === "#") ctx.fillRect(ox + rx, ry + dy, 1, 1);
          });
        }
      };
      if (shadow) paint(1, shadow);
      paint(0, color);
    });
    const strip = { image, x };
    this.strips.set(key, strip);
    return strip;
  }
}
