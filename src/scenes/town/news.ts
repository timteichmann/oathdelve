// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The news the town hears after a dive or a new building level: the dive's
// hero, who rose in rank, who fell, and what the town has opened up.

import { unlockName } from "../../core/ledger.ts";
import type { RosterNews } from "../../core/roster.ts";
import type { Unlock } from "../../core/unlocks.ts";
import { type StringKey, t } from "../../lang/index.ts";
import { roman } from "../mission/hud.ts";

/** Lines of news, most important first. */
export function newsOf(roster: RosterNews | undefined, opened: readonly Unlock[]): string[] {
  const lines: string[] = [];
  for (const name of roster?.fallen ?? []) lines.push(t("news.fell", { name }));
  if (roster?.hero) lines.push(t("news.hero", { name: roster.hero }));
  for (const up of roster?.rankUps ?? []) lines.push(t("news.rankUp", { name: up.name, rank: roman(up.rank) }));
  for (const u of opened) lines.push(t("news.opened", { kind: t(`news.kind.${u.kind}` as StringKey), name: unlockName(u) }));
  return lines;
}
