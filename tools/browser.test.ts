// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { launchOptions, parseOptions } from "./browser.ts";

describe("parseOptions", () => {
  it("separates positional arguments, valued options and flags", () => {
    const { positional, options } = parseOptions(["shot", "http://x/", "--size", "412x915", "out.png", "--gpu"]);
    expect(positional).toEqual(["shot", "http://x/", "out.png"]);
    expect(options.get("size")).toBe("412x915");
    expect(options.has("gpu")).toBe(true);
  });
});

describe("launchOptions", () => {
  it("defaults to a portrait phone at 3x", () => {
    expect(launchOptions(new Map())).toEqual({ width: 390, height: 844, dpr: 3, gpu: false });
  });

  it("reads size, dpr and gpu", () => {
    const options = new Map([["size", "1280x720"], ["dpr", "1"], ["gpu", ""]]);
    expect(launchOptions(options)).toEqual({ width: 1280, height: 720, dpr: 1, gpu: true });
  });
});
