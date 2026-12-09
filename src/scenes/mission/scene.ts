// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The mission scene: shows the simulation of a dig mission through a
// pannable, zoomable camera. The simulation runs at a fixed step; the
// scene draws terrain, the camp and interpolated enemies, then the light.
//
// For now a tap on rock digs it open (a debug command, the dwarves will do
// the digging), and enemies trickle in from the tunnel ends.

import { bake } from "../../engine/bake.ts";
import { Camera } from "../../engine/camera.ts";
import type { Display } from "../../engine/display.ts";
import { attachGestures } from "../../engine/gestures.ts";
import { Loop } from "../../engine/loop.ts";
import { measure, perf } from "../../engine/perf.ts";
import { FLIP, SpriteSheet } from "../../engine/sprites.ts";
import { CREATURES } from "../../art/creatures.ts";
import { TILE_PX } from "../../art/terrain.ts";
import { generateMine } from "../../sim/generate.ts";
import { World } from "../../sim/world.ts";
import { Lighting } from "./lighting.ts";
import { TerrainRenderer } from "./terrain.ts";

const MAP_WIDTH = 64;
const MAP_HEIGHT = 96;

/** The shaft in the middle of the camp: a dark hole in a wooden frame. */
function bakeShaft(): ImageBitmap {
  return bake(28, 24, (ctx) => {
    ctx.fillStyle = "#5e4524";
    ctx.fillRect(0, 2, 28, 20);
    ctx.fillStyle = "#8a6a3a";
    ctx.fillRect(1, 3, 26, 18);
    ctx.fillStyle = "#0b0810";
    ctx.fillRect(4, 6, 20, 13);
    ctx.fillStyle = "#1a1418";
    ctx.fillRect(4, 6, 20, 2);
    // Winch posts.
    ctx.fillStyle = "#5e4524";
    ctx.fillRect(2, 0, 3, 8);
    ctx.fillRect(23, 0, 3, 8);
    ctx.fillStyle = "#b08850";
    ctx.fillRect(2, 1, 24, 2);
  });
}

export function runMission(display: Display, params: URLSearchParams): void {
  const seed = Number(params.get("seed") ?? 1) || 1;
  const world = new World({ width: MAP_WIDTH, height: MAP_HEIGHT, seed });
  const layout = generateMine(world);
  world.spawnDwarves(6);

  const camera = new Camera(MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, display.width, display.height, 1, 4);
  camera.centreOn((layout.campX + 0.5) * TILE_PX, (layout.campY + 0.5) * TILE_PX);
  display.onResize(({ width, height }) => camera.resize(width, height));

  const terrain = new TerrainRenderer(world.map);
  const lighting = new Lighting(world.map);
  const sprites = new SpriteSheet(CREATURES);
  const kinds = [sprites.id("goblin"), sprites.id("beetle")];
  const dwarf = sprites.id("dwarf");
  const shaft = bakeShaft();
  const campDwarves = [
    [-1.6, -0.6],
    [1.7, 0.2],
    [-0.4, 1.6],
  ] as const;

  attachGestures(display.canvas, (x, y) => display.toLogical(x, y), () => display, {
    zoom: () => camera.zoom,
    pan: (dx, dy) => camera.panBy(dx, dy),
    pinch: (zoom, x, y) => camera.zoomAt(zoom, x, y),
    zoomStep: (direction, x, y) => camera.zoomAt(camera.zoom + direction, x, y),
    tap: (x, y) => {
      const tx = Math.floor(camera.worldX(x) / TILE_PX);
      const ty = Math.floor(camera.worldY(y) / TILE_PX);
      world.enqueue({ kind: "dig", x: tx, y: ty });
    },
  });

  // Y-sort buckets per screen row, reused every frame.
  let bucketHead = new Int32Array(0);
  const bucketNext = new Int32Array(world.enemies.capacity);

  const render = (alpha: number): void => {
    const { ctx, width, height } = display;
    const zoom = camera.zoom;
    ctx.fillStyle = "#0b0810";
    ctx.fillRect(0, 0, width, height);
    terrain.update();
    const rebakes = terrain.draw(ctx, camera);

    const campPx = (layout.campX + 0.5) * TILE_PX;
    const campPy = (layout.campY + 0.5) * TILE_PX;
    ctx.drawImage(shaft, camera.screenX(campPx - 14), camera.screenY(campPy - 12), 28 * zoom, 24 * zoom);

    // Enemies, interpolated between the last two steps, back to front.
    const { enemies } = world;
    const rows = height + 64;
    if (bucketHead.length < rows) bucketHead = new Int32Array(rows);
    bucketHead.fill(-1, 0, rows);
    for (let i = 0; i < enemies.count; i++) {
      const y = (enemies.prevY[i] ?? 0) + ((enemies.y[i] ?? 0) - (enemies.prevY[i] ?? 0)) * alpha;
      const row = camera.screenY(y * TILE_PX) + 32;
      if (row < 0 || row >= rows) continue;
      bucketNext[i] = bucketHead[row] ?? -1;
      bucketHead[row] = i;
    }
    for (let row = 0; row < rows; row++) {
      for (let i = bucketHead[row] ?? -1; i >= 0; i = bucketNext[i] ?? -1) {
        const x = (enemies.prevX[i] ?? 0) + ((enemies.x[i] ?? 0) - (enemies.prevX[i] ?? 0)) * alpha;
        const frame = ((world.step + i * 7) >> 3) & 1;
        const variant = (enemies.vx[i] ?? 0) < 0 ? FLIP : 0;
        sprites.draw(ctx, kinds[enemies.kind[i] ?? 0] ?? 0, frame, variant, camera.screenX(x * TILE_PX), row - 32, zoom);
      }
    }
    campDwarves.forEach(([dx, dy], k) => {
      const frame = ((world.step >> 5) + k) & 1;
      sprites.draw(ctx, dwarf, frame, k === 1 ? FLIP : 0, camera.screenX(campPx + dx * TILE_PX), camera.screenY(campPy + dy * TILE_PX), zoom);
    });

    // Light: the camp fire and the camp dwarves' torches.
    measure("light", () => {
      lighting.clear();
      lighting.add(layout.campX + 0.5, layout.campY + 0.5, 7, 1, false);
      lighting.add(layout.campX + 0.5, layout.campY + 0.2, 2, 0.5);
      for (const [dx, dy] of campDwarves) lighting.add(layout.campX + 0.5 + dx, layout.campY + dy - 0.2, 4, 0.8);
      lighting.draw(ctx, camera);
    });

    perf?.set("enemies", enemies.count);
    perf?.set("camp", `${world.campHp}/${world.campMaxHp} ${world.status}`);
    perf?.set("wave", `${world.wave} (next at threat ${world.nextWaveThreat})`);
    perf?.set("threat", world.threat.toFixed(0));
    perf?.set("zoom", `${zoom}x`);
    if (rebakes > 0) perf?.set("chunk rebakes", rebakes);
  };

  const loop = new Loop(
    () => measure("sim", () => world.update()),
    (alpha) => measure("draw", () => render(alpha)),
  );
  loop.start();
  (window as unknown as { __mission: unknown }).__mission = { world, camera, loop };
}
