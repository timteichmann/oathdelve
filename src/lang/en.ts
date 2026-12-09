// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// English strings. {name} marks a value filled in at runtime.

export const EN = {
  "hud.camp": "Camp {hp}/{max}",
  "hud.wave": "Wave {wave}",
  "hud.level": "Lv {level}",
  "hud.danger": "Danger",
  "hud.tier": "Tier {tier}: x{bonus}",
  "hud.recall": "Recall",
  "hud.recallSure": "Sure?",
  "hud.recalling": "Coming home...",
  "resource.0": "Stone",
  "resource.1": "Coal",
  "resource.2": "Iron",
  "resource.3": "Gold",
  "resource.4": "Gems",
  "resource.5": "Trophies",
  "end.wonTitle": "Home, safe and dusty!",
  "end.wonText": "The dwarves climb out of the shaft, counting their loot twice.",
  "end.lostTitle": "The camp has fallen.",
  "end.lostText": "The dwarves escaped with what fit into their beards.",
  "end.time": "Time below: {time}",
  "end.tier": "Danger tier {tier}, loot x{bonus}",
  "end.kept": "Only {percent}% of the loot was saved",
  "end.loot": "Loot",
  "end.again": "Dig again",
} as const;

export type StringKey = keyof typeof EN;
