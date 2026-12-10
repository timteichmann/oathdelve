// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { GestureTracker } from "./gestures.ts";

function recorder(zoom = 2) {
  const events: string[] = [];
  const tracker = new GestureTracker({
    tap: (x, y) => events.push(`tap ${x},${y}`),
    pan: (dx, dy) => events.push(`pan ${dx},${dy}`),
    pinch: (z, x, y) => events.push(`pinch ${z.toFixed(2)} @${x},${y}`),
    zoom: () => zoom,
  });
  return { events, tracker };
}

describe("GestureTracker", () => {
  it("reports a short touch without movement as a tap", () => {
    const { events, tracker } = recorder();
    tracker.down(1, 10, 10, 0);
    tracker.move(1, 11, 10);
    tracker.up(1, 11, 10, 100);
    expect(events).toEqual(["tap 11,10"]);
  });

  it("does not tap after a long press", () => {
    const { events, tracker } = recorder();
    tracker.down(1, 10, 10, 0);
    tracker.up(1, 10, 10, 1000);
    expect(events).toEqual([]);
  });

  it("pans by the full distance once the finger leaves the slop", () => {
    const { events, tracker } = recorder();
    tracker.down(1, 10, 10, 0);
    tracker.move(1, 15, 10);
    tracker.move(1, 20, 12);
    tracker.up(1, 20, 12, 100);
    expect(events).toEqual(["pan 5,0", "pan 5,2"]);
  });

  it("pinches relative to the zoom at the start and pans with the midpoint", () => {
    const { events, tracker } = recorder(2);
    tracker.down(1, 40, 50, 0);
    tracker.down(2, 60, 50, 10);
    tracker.move(2, 80, 50);
    expect(events).toEqual(["pan 10,0", "pinch 4.00 @60,50"]);
    tracker.up(2, 80, 50, 200);
    tracker.up(1, 40, 50, 210);
    expect(events).not.toContain("tap 40,50");
  });

  it("continues panning with the remaining finger after a pinch", () => {
    const { events, tracker } = recorder();
    tracker.down(1, 40, 50, 0);
    tracker.down(2, 60, 50, 10);
    tracker.up(2, 60, 50, 50);
    tracker.move(1, 45, 50);
    expect(events).toEqual(["pan 5,0"]);
  });
});

describe("GestureTracker stick", () => {
  function sticky(where: (x: number, y: number) => boolean) {
    const events: string[] = [];
    const tracker = new GestureTracker({
      tap: (x, y) => events.push(`tap ${x},${y}`),
      pan: (dx, dy) => events.push(`pan ${dx},${dy}`),
      stick: (phase, x, y) => events.push(`${phase} ${x},${y}`),
      sticks: where,
      zoom: () => 1,
    });
    return { events, tracker };
  }

  it("steers from where the finger came down, without taps or pans", () => {
    const { events, tracker } = sticky(() => true);
    tracker.down(1, 10, 10, 0);
    tracker.move(1, 20, 10);
    tracker.up(1, 20, 10, 50);
    expect(events).toEqual(["start 10,10", "move 20,10", "end 20,10"]);
  });

  it("leaves fingers elsewhere to tap and pan", () => {
    const { events, tracker } = sticky((_, y) => y > 50);
    tracker.down(1, 10, 10, 0);
    tracker.up(1, 10, 10, 50);
    expect(events).toEqual(["tap 10,10"]);
  });

  it("ends the stick when a second finger comes", () => {
    const { events, tracker } = sticky(() => true);
    tracker.down(1, 10, 10, 0);
    tracker.move(1, 20, 10);
    tracker.down(2, 50, 50, 30);
    expect(events).toEqual(["start 10,10", "move 20,10", "end 20,10"]);
  });
});
