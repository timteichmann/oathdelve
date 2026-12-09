// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="vitest/config" />

import { defineConfig } from "vite";

const banner =
  "/*! @license oathdelve (C) 2026 Tim Teichmann | AGPL-3.0-only | " +
  "Source: https://github.com/timteichmann/oathdelve */";

export default defineConfig({
  base: "./",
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
