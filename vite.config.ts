// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="vitest/config" />

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { pwa } from "./tools/pwa.ts";

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/** "<short hash>[+ if dirty] YYYY-MM-DD HH:MM UTC" of the commit, or "unknown". */
function buildInfo(): string {
  try {
    const [hash, seconds] = git("log", "-1", "--format=%h %ct").split(" ");
    const dirty = git("status", "--porcelain") !== "" ? "+" : "";
    const date = new Date(Number(seconds) * 1000).toISOString().slice(0, 16).replace("T", " ");
    return `${hash}${dirty} ${date} UTC`;
  } catch {
    return "unknown";
  }
}

const pkg = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as {
  version: string;
};

const banner =
  "/*! @license oathdelve (C) 2026 Tim Teichmann | AGPL-3.0-only | " +
  "Source: https://github.com/timteichmann/oathdelve */";

export default defineConfig({
  base: "./",
  plugins: [
    pwa({
      name: "oathdelve",
      shortName: "oathdelve",
      description: "Mine, fight, repeat: dwarves dig deep and defend their camp.",
      themeColor: "#0b0810",
      backgroundColor: "#0b0810",
      iconFile: "assets/branding/icon.txt",
      banner,
    }),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(process.env["APP_VERSION"] || pkg.version),
    __APP_BUILD__: JSON.stringify(buildInfo()),
  },
  worker: {
    // The sound worker is shipped code too.
    rolldownOptions: {
      output: { postBanner: banner },
    },
  },
  build: {
    target: "es2023",
    modulePreload: { polyfill: false },
    rolldownOptions: {
      output: { postBanner: banner },
    },
  },
  test: {
    // Never fail on timing: speed budgets only warn.
    testTimeout: 0,
    hookTimeout: 0,
    passWithNoTests: true,
  },
});
