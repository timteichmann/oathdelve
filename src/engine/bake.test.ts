// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { BakedLayer, type bake } from "./bake.ts";

function fakeBake(): { fn: typeof bake; made: { width: number; height: number; closed: boolean }[] } {
  const made: { width: number; height: number; closed: boolean }[] = [];
  const fn = ((width: number, height: number) => {
    const bitmap = { width, height, closed: false };
    made.push(bitmap);
    return bitmap as unknown as ImageBitmap;
  }) as typeof bake;
  return { fn, made };
}

describe("BakedLayer", () => {
  it("bakes once per key and releases the old bitmap on change", () => {
    const { fn, made } = fakeBake();
    const layer = new BakedLayer(fn, (b) => {
      (b as unknown as { closed: boolean }).closed = true;
    });
    const draw = (): void => {};
    const a = layer.get("en:195x422", 195, 422, draw);
    expect(layer.get("en:195x422", 195, 422, draw)).toBe(a);
    expect(made).toHaveLength(1);
    const b = layer.get("en:200x400", 200, 400, draw);
    expect(b).not.toBe(a);
    expect(made[0]?.closed).toBe(true);
    expect(made[1]?.closed).toBe(false);
    layer.clear();
    expect(made[1]?.closed).toBe(true);
  });
});
