// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Controls, keysDirection, padDirection, Stick, STICK_RADIUS, strongest } from "./controls.ts";

describe("controls", () => {
  it("a stick points from where the thumb came down, full at its rim, nothing in the dead zone", () => {
    const stick = new Stick();
    expect(stick.direction()).toEqual({ x: 0, y: 0 });
    stick.start(100, 100);
    stick.move(101, 100);
    expect(stick.direction()).toEqual({ x: 0, y: 0 });
    stick.move(100 + STICK_RADIUS / 2, 100);
    expect(stick.direction().x).toBeCloseTo(0.5);
    stick.move(100, 100 + STICK_RADIUS * 3);
    expect(stick.direction().y).toBeCloseTo(1);
    // The spot followed the thumb: a little back up already points up.
    stick.move(100, 100 + STICK_RADIUS * 3 - STICK_RADIUS);
    expect(stick.direction().y).toBeCloseTo(0, 0);
    stick.end();
    expect(stick.direction()).toEqual({ x: 0, y: 0 });
  });

  it("keys point their way, diagonals no faster", () => {
    expect(keysDirection(new Set(["d"]))).toEqual({ x: 1, y: 0 });
    const d = keysDirection(new Set(["ArrowUp", "ArrowLeft"]));
    expect(Math.sqrt(d.x * d.x + d.y * d.y)).toBeCloseTo(1);
    expect(keysDirection(new Set(["a", "d"]))).toEqual({ x: 0, y: 0 });
  });

  it("a gamepad's stick has a dead zone and its d-pad wins", () => {
    expect(padDirection([0.1, 0.1], [])).toEqual({ x: 0, y: 0 });
    expect(padDirection([0.6, 0], []).x).toBeCloseTo(0.6);
    const pressed: boolean[] = [];
    pressed[12] = true;
    expect(padDirection([0.6, 0], pressed)).toEqual({ x: 0, y: -1 });
  });

  it("the strongest direction wins", () => {
    expect(strongest({ x: 0.2, y: 0 }, { x: 0, y: -1 })).toEqual({ x: 0, y: -1 });
    const controls = new Controls(() => [{ axes: [0, 0.9], buttons: [] }]);
    controls.held.add("a");
    expect(controls.direction()).toEqual({ x: -1, y: 0 });
  });
});
