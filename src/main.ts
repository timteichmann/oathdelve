// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { STORYBOOK } from "./art/font.ts";
import { SOUND_SPECS, type SoundId } from "./art/sounds.ts";
import { freshProgress, parseProgress } from "./core/progress.ts";
import { canDaily, dailySetup, dayNumber, recordDaily, score } from "./core/daily.ts";
import { ledgerLines, recordFinds } from "./core/ledger.ts";
import { afterDive, bandOf, troopSize } from "./core/roster.ts";
import { newlyOpen, snapshot } from "./core/unlocks.ts";
import { newsOf } from "./scenes/town/news.ts";
import { roman } from "./scenes/mission/hud.ts";
import { parseSettings } from "./core/settings.ts";
import { Storage } from "./core/storage.ts";
import { bankMission, missionSetup } from "./core/town.ts";
import { AudioEngine, mainThreadRenderer, type Renderer, workerRenderer } from "./engine/audio.ts";
import { Display } from "./engine/display.ts";
import { PixelFont } from "./engine/font.ts";
import { SceneManager } from "./engine/scenes.ts";
import { missionScene } from "./scenes/mission/scene.ts";
import { townScene } from "./scenes/town/scene.ts";
import { GameMenu } from "./scenes/ui/menu.ts";
import { Panels } from "./scenes/ui/panels.ts";

console.info(`oathdelve ${__APP_VERSION__} (${__APP_BUILD__})`);

const display = new Display();
const params = new URLSearchParams(location.search);

if (params.has("stress")) {
  // Loaded on demand, so the stress test never weighs on the normal game.
  void import("./scenes/stress.ts").then(({ runStress }) => runStress(display, params));
} else {
  void start();
}

async function start(): Promise<void> {
  const storage = new Storage("progress");
  const settingsStorage = new Storage("settings");
  storage.flushOnHide();
  settingsStorage.flushOnHide();
  const progress = parseProgress(await storage.load());
  const settings = parseSettings(await settingsStorage.load());
  const save = (): void => storage.save(progress);
  const font = new PixelFont(STORYBOOK);
  const panels = new Panels();
  const audio = new AudioEngine(SOUND_SPECS, soundRenderer());
  audio.attach();
  audio.setEnabled(settings.sounds, settings.music);
  // One song for the town and the mines alike: it plays on across scenes.
  audio.music("music.delve");
  const menu = new GameMenu(
    font,
    panels,
    settings,
    () => {
      settingsStorage.save(settings);
      audio.setEnabled(settings.sounds, settings.music);
    },
    (sound) => audio.play(sound),
  );
  (window as unknown as { __menu: GameMenu }).__menu = menu;
  (window as unknown as { __audio: unknown }).__audio = audio;
  const ui = { font, panels, menu, audio };
  const scenes = new SceneManager(display);

  const town = (news: readonly string[] = []): void =>
    scenes.show(townScene(progress, display, ui, { save, descend: () => mission(), daily: () => mission(true), news }));
  menu.ledger = () => ledgerLines(progress, roman);
  // Starts over in place, from the town or in the middle of a dive. A dive's
  // result is dropped even if it ends while its scene fades out.
  let era = 0;
  menu.reset = () => {
    era++;
    Object.assign(progress, freshProgress());
    save();
    storage.flush();
    town();
  };
  const mission = (daily = false): void => {
    const day = dayNumber(Date.now());
    if (daily && !canDaily(progress, day)) return;
    const setup = daily ? dailySetup(progress, day) : missionSetup(progress);
    // The band's dwarves by id, for their renown afterwards.
    const band = bandOf(progress).map((d) => d.id);
    const started = era;
    scenes.show(
      missionScene(setup, display, ui, (result) => {
        if (era !== started) return;
        const depth = progress.dive;
        const before = snapshot(progress);
        const roster = afterDive(progress, band, { won: result.outcome === "won", depth, fallen: result.fallen, units: result.units, kills: result.kills }, troopSize(progress));
        bankMission(progress, result.payout, result.scrolls, result.outcome === "won");
        recordFinds(progress, result.finds);
        if (daily) recordDaily(progress, day, score(result.payout, result.scrolls));
        save();
        storage.flush();
        town(newsOf(roster, newlyOpen(before, progress)));
      }),
    );
  };
  town();
}

/** Sounds render in a worker; on the main thread if there can be none. */
function soundRenderer(): Renderer<SoundId> {
  const here = mainThreadRenderer(SOUND_SPECS);
  try {
    return workerRenderer(new Worker(new URL("./sound-worker.ts", import.meta.url), { type: "module" }), here);
  } catch (error) {
    console.warn("no sound worker:", error);
    return here;
  }
}

// Offline play and installation: the service worker is only in builds.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("./sw.js").catch((error: unknown) => console.warn("service worker:", error));
}
