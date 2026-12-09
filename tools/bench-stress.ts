// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Runs the stress scene's ramp in headless Chromium and prints the highest
// enemy count that stays smooth. Start a server first (npm run build &&
// npx vite preview), then:
//
//   node tools/bench-stress.ts [url] [--size 390x844] [--dpr 3] [--gpu] [--flags lighter]
//
// Headless Chromium renders in software unless --gpu works, so the numbers
// compare configurations; real phones need the deployed build.

import { Browser, launchOptions, parseOptions } from "./browser.ts";

const { positional, options } = parseOptions(process.argv.slice(2));
const base = positional[0] ?? "http://localhost:4173/";
const flags = (options.get("flags") ?? "").split(",").filter(Boolean);
const url = `${base}?stress&ramp&perf${flags.map((f) => `&${f}`).join("")}`;

const browser = await Browser.launch(launchOptions(options));
try {
  await browser.goto(url);
  let result = "";
  for (let seconds = 0; seconds < 600 && !result; seconds += 2) {
    await browser.wait(2000);
    result = await browser.evaluate<string>("window.__stress?.rampResult ?? ''");
  }
  const overlay = await browser.evaluate<string>("document.querySelector('pre')?.textContent ?? ''");
  process.stdout.write(`${url}\n${result || "no result within 10 minutes"}\n\n${overlay}\n`);
  for (const error of browser.errors) process.stderr.write(`console error: ${error}\n`);
} finally {
  await browser.close();
}
