// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Player settings, saved apart from the game's progress.

export interface Settings {
  music: boolean;
  sounds: boolean;
}

export function defaultSettings(): Settings {
  return { music: true, sounds: true };
}

/** Any saved JSON (or nothing) to valid settings, field by field. */
export function parseSettings(raw: unknown): Settings {
  const base = defaultSettings();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return base;
  const data = raw as Record<string, unknown>;
  return {
    music: typeof data["music"] === "boolean" ? data["music"] : base.music,
    sounds: typeof data["sounds"] === "boolean" ? data["sounds"] : base.sounds,
  };
}
