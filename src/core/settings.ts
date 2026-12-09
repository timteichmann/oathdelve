// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Player settings, saved apart from the game's progress.

/** How much the screen may move and flash: all of it, gentler, or nothing at all. */
export const MOTIONS = ["full", "reduced", "off"] as const;
export type Motion = (typeof MOTIONS)[number];

export interface Settings {
  music: boolean;
  sounds: boolean;
  motion: Motion;
}

export function defaultSettings(): Settings {
  return { music: true, sounds: true, motion: "full" };
}

/** The motion setting after `motion` in the menu's cycle. */
export function nextMotion(motion: Motion): Motion {
  return MOTIONS[(MOTIONS.indexOf(motion) + 1) % MOTIONS.length] ?? "full";
}

/** Any saved JSON (or nothing) to valid settings, field by field. */
export function parseSettings(raw: unknown): Settings {
  const base = defaultSettings();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return base;
  const data = raw as Record<string, unknown>;
  return {
    music: typeof data["music"] === "boolean" ? data["music"] : base.music,
    sounds: typeof data["sounds"] === "boolean" ? data["sounds"] : base.sounds,
    motion: MOTIONS.find((m) => m === data["motion"]) ?? base.motion,
  };
}
