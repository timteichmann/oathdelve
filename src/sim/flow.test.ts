// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { timed } from "../../tools/warn-if-slow.ts";
import { Rng } from "../engine/rng.ts";
import { FLOW_DX, FLOW_DY, FlowField, UNREACHABLE } from "./flow.ts";
import { Tile, TileMap } from "./tilemap.ts";

/** Builds a map from rows of '.' (floor) and '#' (rock); 'G' is a floor goal. */
function parse(rows: readonly string[]): { map: TileMap; goals: number[] } {
  const map = new TileMap(rows[0]?.length ?? 0, rows.length);
  const goals: number[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== "#") map.set(x, y, Tile.Floor);
      if (row[x] === "G") goals.push(map.index(x, y));
    }
  });
  return { map, goals };
}

describe("FlowField", () => {
  it("measures walking distance with straight and diagonal steps", () => {
    const { map, goals } = parse(["G....", ".....", "....."]);
    const flow = new FlowField(map);
    flow.setGoals(goals);
    expect(flow.at(0, 0)).toBe(0);
    expect(flow.at(4, 0)).toBe(40);
    expect(flow.at(2, 2)).toBe(28);
    expect(flow.at(4, 2)).toBe(48);
  });

  it("goes around rock and never cuts its corners", () => {
    const { map, goals } = parse([
      "G.#..", //
      "..#..",
      ".....",
    ]);
    const flow = new FlowField(map);
    flow.setGoals(goals);
    // (3, 0) is reached around the bottom of the wall: one diagonal, then
    // straight steps, because both diagonals past the wall's end would cut it.
    expect(flow.at(3, 0)).toBe(14 + 10 + 10 + 10 + 10 + 10);
    expect(flow.at(2, 0)).toBe(UNREACHABLE);
    // Corner of the wall: (3, 1) → (2, 2) is diagonal past rock at (2, 1): not allowed.
    expect(flow.direction(3, 1)).not.toBe(5);
  });

  it("points every reachable tile downhill to the goal", () => {
    const { map, goals } = parse(["....#....", "..#.#.#..", "..#...#.G", "..######."]);
    const flow = new FlowField(map);
    flow.setGoals(goals);
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const here = flow.at(x, y);
        if (here === UNREACHABLE || here === 0) continue;
        const d = flow.direction(x, y);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(flow.at(x + (FLOW_DX[d] ?? 0), y + (FLOW_DY[d] ?? 0))).toBeLessThan(here);
      }
    }
  });

  it("updates incrementally to the same result as a full rebuild while mining", () => {
    const rng = new Rng(11);
    const map = new TileMap(40, 30);
    for (let x = 18; x < 22; x++) for (let y = 13; y < 17; y++) map.set(x, y, Tile.Floor);
    const flow = new FlowField(map);
    flow.setGoals([map.index(20, 15)]);
    for (let round = 0; round < 60; round++) {
      // Dig a few random tiles, some next to existing tunnels.
      for (let k = 0; k < 8; k++) map.mine(rng.int(40), rng.int(30), 1000);
      flow.update();
      const fresh = new FlowField(map);
      fresh.setGoals([map.index(20, 15)]);
      expect(Array.from(flow.distance)).toEqual(Array.from(fresh.distance));
    }
  });

  it("rebuilds when a tile closes", () => {
    const { map, goals } = parse(["G...."]);
    const flow = new FlowField(map);
    flow.setGoals(goals);
    map.set(2, 0, Tile.Rock);
    flow.update();
    expect(flow.at(1, 0)).toBe(10);
    expect(flow.at(3, 0)).toBe(UNREACHABLE);
  });

  it("rebuilds a large map within budget (warns only)", () => {
    const map = new TileMap(256, 256, Tile.Floor);
    const rng = new Rng(2);
    for (let k = 0; k < 15000; k++) map.set(rng.int(256), rng.int(256), Tile.Rock);
    const flow = new FlowField(map);
    map.set(128, 128, Tile.Floor);
    timed("flow field rebuild 256x256", 30, () => flow.setGoals([map.index(128, 128)]));
    expect(flow.at(128, 128)).toBe(0);
  });
});
