// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The ledger: what the troop has met so far (creatures, incidents, cards
// taken), what the town has opened, and what comes next. Kept as plain
// ids in Progress.met; this module adds a dive's finds and lays the ledger
// out as lines for the menu.

import { type StringKey, t } from "../lang/index.ts";
import { ENEMY_KINDS } from "../sim/enemies.ts";
import { INCIDENTS } from "../sim/incidents.ts";
import { UPGRADES } from "../sim/upgrades.ts";
import type { Progress } from "./progress.ts";
import { needMet, type Unlock, UNLOCKS } from "./unlocks.ts";

/** What a dive met: enemy kinds (one bit each), incidents (indices) and cards taken (indices). */
export interface DiveFinds {
  readonly kinds: number;
  readonly incidents: readonly number[];
  readonly cards: readonly number[];
}

/** Adds a dive's finds to the ledger. */
export function recordFinds(progress: Progress, finds: DiveFinds): void {
  const add = (list: string[], id: string | undefined): void => {
    if (id !== undefined && !list.includes(id)) list.push(id);
  };
  ENEMY_KINDS.forEach((kind, k) => {
    if (finds.kinds & (1 << k)) add(progress.met.enemies, kind.name);
  });
  for (const i of finds.incidents) add(progress.met.incidents, INCIDENTS[i]?.id);
  for (const i of finds.cards) add(progress.met.cards, UPGRADES[i]?.id);
}

/** The name of an unlockable thing, in the player's language. */
export function unlockName(u: Pick<Unlock, "kind" | "id">): string {
  if (u.kind === "card") return t(`upgrade.${u.id}.name` as StringKey);
  if (u.kind === "incident") return t(`incident.${u.id}.title` as StringKey);
  return t(`trait.${u.id}.name` as StringKey);
}

/** What an unlock needs, in words: "Smelter II" or "Depth 4". */
export function needText(u: Unlock, roman: (n: number) => string): string {
  return "depth" in u.need ? t("ledger.needDepth", { depth: u.need.depth }) : `${t(`building.${u.need.building}.name` as StringKey)} ${roman(u.need.level)}`;
}

export interface LedgerLine {
  readonly left: string;
  readonly right?: string;
  readonly tone: "text" | "faded" | "accent";
}

/** The ledger as lines (a line without `right` may wrap): counts of what was met, the creatures met, then the next things to open. */
export function ledgerLines(progress: Progress, roman: (n: number) => string, coming = 5): LedgerLine[] {
  const lines: LedgerLine[] = [];
  const cards = UPGRADES.filter((u) => u.rune === undefined).length;
  lines.push({ left: t("ledger.cards"), right: `${progress.met.cards.length}/${cards}`, tone: "text" });
  lines.push({ left: t("ledger.creatures"), right: `${progress.met.enemies.length}/${ENEMY_KINDS.length}`, tone: "text" });
  lines.push({ left: t("ledger.incidents"), right: `${progress.met.incidents.length}/${INCIDENTS.length}`, tone: "text" });
  const open = UNLOCKS.filter((u) => needMet(progress, u.need)).length;
  lines.push({ left: t("ledger.opened"), right: `${open}/${UNLOCKS.length}`, tone: "text" });
  lines.push({ left: t("ledger.fallen"), right: String(progress.fallen.length), tone: "text" });
  if (progress.met.enemies.length > 0) {
    lines.push({ left: t("ledger.met"), tone: "accent" });
    lines.push({ left: progress.met.enemies.map((name) => t(`enemy.${name}` as StringKey)).join(", "), tone: "faded" });
  }
  // The nearest first: fewest levels (or depths) still to go.
  const away = (u: Unlock): number => ("depth" in u.need ? u.need.depth - progress.depth : u.need.level - progress.buildings[u.need.building]);
  const next = UNLOCKS.filter((u) => !needMet(progress, u.need))
    .map((u, k) => ({ u, k }))
    .sort((a, b) => away(a.u) - away(b.u) || a.k - b.k)
    .slice(0, coming)
    .map(({ u }) => u);
  if (next.length > 0) {
    lines.push({ left: t("ledger.coming"), tone: "accent" });
    for (const u of next) lines.push({ left: `  ${unlockName(u)}`, right: needText(u, roman), tone: "faded" });
  }
  return lines;
}
