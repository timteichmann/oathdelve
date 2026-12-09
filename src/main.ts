// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { Display } from "./engine/display.ts";
import { runMission } from "./scenes/mission/scene.ts";

console.info(`oathdelve ${__APP_VERSION__} (${__APP_BUILD__})`);

const display = new Display();
const params = new URLSearchParams(location.search);

if (params.has("stress")) {
  // Loaded on demand, so the stress test never weighs on the normal game.
  void import("./scenes/stress.ts").then(({ runStress }) => runStress(display, params));
} else {
  runMission(display, params);
}

// Offline play and installation: the service worker is only in builds.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("./sw.js").catch((error: unknown) => console.warn("service worker:", error));
}
