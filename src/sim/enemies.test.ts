// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Enemies } from "./enemies.ts";

describe("Enemies", () => {
  it("keeps each enemy's serial number through swap-removal", () => {
    const enemies = new Enemies(4);
    for (let k = 0; k < 3; k++) enemies.spawn(k, 0, 0);
    enemies.remove(0);
    expect(enemies.count).toBe(2);
    expect(enemies.serial[0]).toBe(2);
    expect(enemies.x[0]).toBe(2);
    expect(enemies.serial[1]).toBe(1);
    enemies.spawn(9, 0, 0);
    expect(enemies.serial[2]).toBe(3);
  });
});
