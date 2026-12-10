// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { DepthOrder } from "./depth.ts";

describe("DepthOrder", () => {
  it("orders back to front and keeps ties in the order added", () => {
    const d = new DepthOrder();
    d.add(5, 0, 0);
    d.add(2, 1, 7);
    d.add(5, 1, 3);
    d.add(-1, 0, 1);
    d.sort();
    const got = Array.from({ length: d.count }, (_, k) => [d.footAt(k), d.groupAt(k), d.indexAt(k)]);
    expect(got).toEqual([[-1, 0, 1], [2, 1, 7], [5, 0, 0], [5, 1, 3]]);
  });

  it("grows past its first size and starts over when cleared", () => {
    const d = new DepthOrder();
    for (let k = 0; k < 200; k++) d.add(200 - k, 0, k);
    d.sort();
    expect(d.indexAt(0)).toBe(199);
    expect(d.indexAt(199)).toBe(0);
    d.clear();
    d.add(1, 2, 3);
    d.sort();
    expect([d.count, d.groupAt(0), d.indexAt(0)]).toEqual([1, 2, 3]);
  });
});
