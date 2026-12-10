// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { Camera } from "./camera.ts";

describe("Camera", () => {
  it("maps art pixels to whole screen pixels at every zoom", () => {
    const cam = new Camera(1000, 1000, 195, 422);
    cam.x = 10.37;
    cam.y = 20.81;
    for (const z of [1, 2, 3, 4]) {
      cam.zoom = z;
      for (let wx = 0; wx < 50; wx++) {
        const sx = cam.screenX(wx);
        expect(Number.isInteger(sx)).toBe(true);
        expect(cam.screenX(wx + 1) - sx).toBe(z);
      }
    }
  });

  it("keeps the point under the fingers in place when zooming", () => {
    const cam = new Camera(2000, 2000, 200, 400);
    cam.centreOn(1000, 1000);
    const wx = cam.worldX(50);
    const wy = cam.worldY(300);
    cam.zoomAt(3, 50, 300);
    expect(cam.zoom).toBe(3);
    expect(cam.worldX(50)).toBeCloseTo(wx, 0);
    expect(cam.worldY(300)).toBeCloseTo(wy, 0);
  });

  it("snaps zoom to whole steps within its limits", () => {
    const cam = new Camera(2000, 2000, 200, 400, 1, 4);
    cam.zoomAt(2.4, 0, 0);
    expect(cam.zoom).toBe(2);
    cam.zoomAt(9, 0, 0);
    expect(cam.zoom).toBe(4);
    cam.zoomAt(0.2, 0, 0);
    expect(cam.zoom).toBe(1);
  });

  it("zooms freely between its limits when asked to", () => {
    const cam = new Camera(2000, 2000, 200, 400, 1, 4, true);
    cam.zoomAt(1.5, 100, 100);
    expect(cam.zoom).toBe(1.5);
    cam.zoomAt(9, 0, 0);
    expect(cam.zoom).toBe(4);
  });

  it("stays inside the world, and centres a world smaller than the view", () => {
    const cam = new Camera(768, 1280, 195, 422);
    cam.panBy(1000, 1000);
    expect(cam.x).toBe(0);
    expect(cam.y).toBe(0);
    cam.panBy(-5000, -5000);
    expect(cam.x).toBe(768 - 195);
    expect(cam.y).toBe(1280 - 422);
    const small = new Camera(100, 100, 195, 422);
    small.clamp();
    expect(small.x).toBe(-47.5);
    expect(small.y).toBe(-161);
  });
});
