// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A quick end-to-end check of a built game in headless Chromium: it loads
// without console errors, the menu opens from its button, the About page
// offers the "Source code" button (the AGPL wants the source to be easy to
// find), descending starts a dive, the keyboard steers the band, the speed button speeds it up,
// sounds play in the town and the mines, and so does the music. Start a server first
// (npm run build && npx vite preview), then:
//
//   node tools/smoke.ts [url]

import { Browser } from "./browser.ts";

const url = process.argv[2] ?? "http://localhost:4173/";
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  process.stdout.write(`${ok ? "ok  " : "FAIL"} ${what}\n`);
  if (!ok) failures.push(what);
};

const browser = await Browser.launch();
try {
  await browser.goto(url);
  await browser.wait(1500);
  check(await browser.evaluate<boolean>("!!window.__town"), "the town loads");

  const width = await browser.evaluate<number>("document.querySelector('canvas').width");
  await browser.tap(width - 12, 12);
  await browser.wait(200);
  check(await browser.evaluate<boolean>("window.__menu.isOpen"), "the menu button opens the menu");
  const labels = await browser.evaluate<string[]>("window.__menu.labels()");
  check(labels.includes("About"), "the menu offers About");
  check(labels.includes("Reset game"), "the menu offers a reset");
  check(await browser.evaluate<string>("window.__audio.state") === "running", "the first tap starts the audio");
  check(await browser.evaluate<number>("window.__audio.played") > 0, "the menu button plays a sound");

  await browser.evaluate("window.__menu.open('about')");
  await browser.wait(200);
  const about = await browser.evaluate<string[]>("window.__menu.labels()");
  check(about.includes("Source code"), "the About page has a Source code button");

  await browser.evaluate("window.__menu.close()");
  const height = await browser.evaluate<number>("document.querySelector('canvas').height");
  await browser.tap(width - 34, height - 18);
  const before = await browser.evaluate<number>("window.__audio.played");
  await browser.wait(1500);
  check(await browser.evaluate<boolean>("!!window.__mission && window.__mission.world.band.count > 0"), "descending starts a dive");
  // Muster with the first boon, swear the first Oath, then steer the band into the rock with the keyboard.
  await browser.evaluate("window.__mission.world.enqueue({ kind: 'muster', boon: 0 })");
  await browser.evaluate("window.__mission.world.enqueue({ kind: 'swear', option: 0 })");
  await browser.wait(200);
  await browser.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))");
  await browser.wait(1500);
  check(await browser.evaluate<boolean>("window.__mission.world.band.x[0] > window.__mission.world.campX + 2"), "the keyboard steers the band");
  await browser.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', { key: 'd' }))");

  // The speed button under the menu button: 1x -> 2x -> 4x,
  // checked early, before most level-up cards (which pause and cover it) come.
  const rate = async (): Promise<number> => {
    await browser.evaluate("window.__mission.world.offer.length > 0 && window.__mission.world.enqueue({ kind: 'choose', option: 0 })");
    const from = await browser.evaluate<number>("window.__mission.world.step");
    await browser.wait(1000);
    return (await browser.evaluate<number>("window.__mission.world.step")) - from;
  };
  const normal = await rate();
  for (let k = 0; k < 2; k++) await browser.tap(width - 12, 34);
  check(await browser.evaluate<number>("window.__mission.speed()") === 4, "the speed button cycles to 4x");
  const fast = await rate();
  check(fast > 2 * normal, `4x runs the dive faster (${normal} -> ${fast} steps/s)`);
  await browser.evaluate("window.__mission.world.offer.length > 0 && window.__mission.world.enqueue({ kind: 'choose', option: 0 })");
  await browser.wait(100);
  await browser.tap(width - 12, 34);
  check(await browser.evaluate<number>("window.__mission.speed()") === 1, "the speed button cycles back to 1x");

  await browser.wait(4000);
  check(await browser.evaluate<number>("window.__audio.played") > before + 3, "the dive makes itself heard");
  check(await browser.evaluate<string | undefined>("window.__audio.musicPlaying") === "music.delve", "the music plays");

  check(browser.errors.length === 0, `no console errors${browser.errors.length ? `: ${browser.errors.join(" | ")}` : ""}`);
} finally {
  await browser.close();
}
if (failures.length > 0) process.exitCode = 1;
