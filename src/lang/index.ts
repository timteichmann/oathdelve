// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Text lookup with {placeholders}. Only English exists so far; every
// player-facing string goes through t() so that more languages can follow.

import { EN, type StringKey } from "./en.ts";

export type { StringKey };

/** The string for `key` with {name} placeholders replaced from `values`. */
export function t(key: StringKey, values: Readonly<Record<string, string | number>> = {}): string {
  return EN[key].replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}
