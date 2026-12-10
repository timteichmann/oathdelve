// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { opaqueBox } from "./layers.ts";

describe("opaqueBox", () => {
  it("finds the box round every pixel that is not clear", () => {
    const w = 6;
    const data = new Uint8ClampedArray(w * 5 * 4);
    data[(1 * w + 4) * 4 + 3] = 255;
    data[(3 * w + 2) * 4 + 3] = 1;
    expect(opaqueBox(data, w, 5)).toEqual([2, 1, 3, 3]);
  });

  it("has none for a clear picture", () => {
    expect(opaqueBox(new Uint8ClampedArray(16), 2, 2)).toBeUndefined();
  });
});
