// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { MARKER_ROWS, MARKER_SIZE } from "./markers.ts";

describe("role markers", () => {
  it("fill their cells and differ in shape, not only colour", () => {
    for (const rows of MARKER_ROWS) {
      expect(rows).toHaveLength(MARKER_SIZE);
      for (const row of rows) expect(row).toHaveLength(MARKER_SIZE);
    }
    const silhouette = (rows: readonly string[]): string => rows.map((r) => r.replace(/[^.]/g, "#")).join("/");
    const shapes = MARKER_ROWS.map(silhouette);
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});
