// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildHash, parseIcon, renderIcon, serviceWorker } from "./pwa.ts";

/** Decodes our own unfiltered RGBA PNGs back to pixels (for tests only). */
function decode(png: Uint8Array): { size: number; pixel: (x: number, y: number) => number[] } {
  const view = new DataView(png.buffer, png.byteOffset);
  const size = view.getUint32(16);
  let offset = 8;
  const parts: Uint8Array[] = [];
  while (offset < png.length) {
    const length = view.getUint32(offset);
    if (new TextDecoder().decode(png.subarray(offset + 4, offset + 8)) === "IDAT") parts.push(png.slice(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const raw = inflateSync(parts[0] ?? new Uint8Array(0));
  return { size, pixel: (x, y) => Array.from(raw.subarray(y * (size * 4 + 1) + 1 + x * 4, y * (size * 4 + 1) + 5 + x * 4)) };
}

const ICON = `
# a comment
. #000000
x #ff0000
map:
....
.xx.
.xx.
....
`;

describe("parseIcon", () => {
  it("reads the palette and the square map", () => {
    const icon = parseIcon(ICON);
    expect(icon.size).toBe(4);
    expect(icon.palette.get("x")).toEqual([255, 0, 0]);
  });

  it("parses the real app icon", () => {
    const icon = parseIcon(readFileSync(new URL("../assets/branding/icon.txt", import.meta.url), "utf8"));
    expect(icon.size).toBe(32);
  });

  it("rejects unknown keys and ragged rows", () => {
    expect(() => parseIcon(". #000000\nmap:\n.z\n..")).toThrow('unknown key "z"');
    expect(() => parseIcon(". #000000\nmap:\n..\n.")).toThrow("row 1");
  });
});

describe("renderIcon", () => {
  it("scales by a whole number and centres on the background colour", () => {
    const png = decode(renderIcon(parseIcon(ICON), 10));
    expect(png.size).toBe(10);
    // Scale 2, offset 1: art pixel (1, 1) covers (3..4, 3..4).
    expect(png.pixel(0, 0)).toEqual([0, 0, 0, 255]);
    expect(png.pixel(2, 2)).toEqual([0, 0, 0, 255]);
    expect(png.pixel(3, 3)).toEqual([255, 0, 0, 255]);
    expect(png.pixel(6, 6)).toEqual([255, 0, 0, 255]);
    expect(png.pixel(7, 7)).toEqual([0, 0, 0, 255]);
  });

  it("keeps maskable art inside the safe zone", () => {
    const png = decode(renderIcon(parseIcon(ICON), 100, 0.75));
    // Scale floor(75 / 4) = 18, offset 14: art pixel (1, 1) starts at 32.
    expect(png.pixel(31, 31)).toEqual([0, 0, 0, 255]);
    expect(png.pixel(32, 32)).toEqual([255, 0, 0, 255]);
    expect(png.pixel(67, 67)).toEqual([255, 0, 0, 255]);
    expect(png.pixel(68, 68)).toEqual([0, 0, 0, 255]);
  });
});

describe("buildHash", () => {
  it("depends on content but not on the order of files", () => {
    const a = buildHash([["a.js", "1"], ["b.js", new Uint8Array([2])]]);
    expect(buildHash([["b.js", new Uint8Array([2])], ["a.js", "1"]])).toBe(a);
    expect(buildHash([["a.js", "1!"], ["b.js", new Uint8Array([2])]])).not.toBe(a);
  });
});

describe("serviceWorker", () => {
  it("precaches the start page and every file under the given cache name", () => {
    const source = serviceWorker("oathdelve-abc", ["./index.html", "./assets/index-1.js"], "/*! banner */");
    expect(source.startsWith("/*! banner */")).toBe(true);
    expect(source).toContain('const CACHE = "oathdelve-abc";');
    expect(source).toContain('const FILES = ["./","./index.html","./assets/index-1.js"];');
  });
});
