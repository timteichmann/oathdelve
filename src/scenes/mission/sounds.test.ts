// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { SoundId } from "../../art/sounds.ts";
import { TILE_PX } from "../../art/terrain.ts";
import { Camera } from "../../engine/camera.ts";
import { MAP_HEIGHT, MAP_WIDTH, startMission } from "../../sim/setup.ts";
import { Autopilot } from "../../sim/autopilot.ts";
import { STEPS_PER_SECOND } from "../../sim/world.ts";
import { MissionSounds, placement } from "./sounds.ts";

describe("placement", () => {
  it("pans by screen position and fades sounds beyond the edge", () => {
    expect(placement(50, 50, 100, 100)).toEqual({ pan: 0, volume: 1 });
    expect(placement(0, 50, 100, 100).pan).toBeCloseTo(-0.6);
    expect(placement(100, 50, 100, 100).pan).toBeCloseTo(0.6);
    expect(placement(130, 50, 100, 100).volume).toBeCloseTo(0.5);
    expect(placement(50, -60, 100, 100).volume).toBe(0);
  });
});

describe("mission sounds", () => {
  it("make a dive heard: picks, breaks, swings, kills, the Heartstone's wake, the end", () => {
    const { world, layout } = startMission({ seed: 5, depth: 1, dwarves: 1, hall: 1, smithy: 0, smelter: 0, runes: [] }, true, false);
    const camera = new Camera(MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, 1, 4);
    camera.centreOn((layout.campX + 0.5) * TILE_PX, (layout.campY + 0.5) * TILE_PX);
    const played = new Map<SoundId, number>();
    const sounds = new MissionSounds(world, camera, {
      play: (id, options) => {
        expect(options?.volume ?? 1).toBeGreaterThan(0);
        played.set(id, (played.get(id) ?? 0) + 1);
      },
    });
    const pilot = new Autopilot(world, { avoidLairs: true });
    for (let s = 0; s < 10 * 60 * STEPS_PER_SECOND && !world.over; s++) {
      pilot.play();
      world.update();
      sounds.afterStep();
    }
    for (const id of ["mine.pick", "mine.break", "enemy.goblin", "mission.levelUp"] as const) expect(played.get(id) ?? 0, id).toBeGreaterThan(0);
    if (world.heartTaken) expect(played.get("mission.wave")).toBe(1);
    expect((played.get("mission.won") ?? 0) + (played.get("mission.lost") ?? 0)).toBe(1);
  });
});
