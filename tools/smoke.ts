// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A quick end-to-end check of a built game in headless Chromium: it loads
// without console errors, the menu opens from its button, the About page
// offers the "Source code" button (the AGPL wants the source to be easy to
// find), descending starts a mission, and sounds play in the town and
// the mines. Start a server first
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
  check(await browser.evaluate<boolean>("!!window.__mission && window.__mission.world.dwarves.count > 0"), "descending starts a mission");
  // Swear the first Oath, then let the dwarves dig a while.
  await browser.evaluate("window.__mission.world.enqueue({ kind: 'swear', option: 0 })");
  await browser.wait(4000);
  check(await browser.evaluate<number>("window.__audio.played") > before + 3, "the mission makes itself heard");

  check(browser.errors.length === 0, `no console errors${browser.errors.length ? `: ${browser.errors.join(" | ")}` : ""}`);
} finally {
  await browser.close();
}
if (failures.length > 0) process.exitCode = 1;
