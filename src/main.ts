// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { DESIGN_HEIGHT, DESIGN_WIDTH, Display } from "./engine/display.ts";

console.info(`oathdelve ${__APP_VERSION__} (${__APP_BUILD__})`);

const display = new Display();

function draw(): void {
  const { ctx, layout } = display;
  ctx.fillStyle = "#1a1420";
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.fillStyle = "#3a2e44";
  ctx.fillRect(layout.designX, layout.designY, DESIGN_WIDTH, DESIGN_HEIGHT);
}

display.onResize(draw);
draw();
