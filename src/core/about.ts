// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// What the About page shows: the game is free software under the GNU AGPL
// v3, and players must be able to find its source (AGPL sections 5, 6 and
// 13). The texts themselves are in the language files.

export const GAME_NAME = "oathdelve";
export const SOURCE_URL = "https://github.com/timteichmann/oathdelve";
export const COPYRIGHT = "Copyright (c) 2026 Tim Teichmann";

/** Opens the source code in a new tab. */
export function openSource(): void {
  window.open(SOURCE_URL, "_blank", "noopener");
}
