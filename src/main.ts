// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { BakedLayer } from "./engine/bake.ts";
import { DESIGN_HEIGHT, DESIGN_WIDTH, Display } from "./engine/display.ts";
import { perf } from "./engine/perf.ts";

console.info(`oathdelve ${__APP_VERSION__} (${__APP_BUILD__})`);

const display = new Display();
const params = new URLSearchParams(location.search);
const background = new BakedLayer();

function draw(): void {
  const { ctx, layout } = display;
  const image = background.get(`${layout.width}x${layout.height}`, layout.width, layout.height, (bg) => {
    bg.fillStyle = "#1a1420";
    bg.fillRect(0, 0, layout.width, layout.height);
    bg.fillStyle = "#3a2e44";
    bg.fillRect(layout.designX, layout.designY, DESIGN_WIDTH, DESIGN_HEIGHT);
  });
  ctx.drawImage(image, 0, 0);
  perf?.set("display", `${layout.width}x${layout.height} @${layout.scale}x`);
}

if (params.has("stress")) {
  // Loaded on demand, so the stress test never weighs on the normal game.
  void import("./scenes/stress.ts").then(({ runStress }) => runStress(display, params));
} else {
  display.onResize(draw);
  draw();
}
