// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Headless long game: one automatic player dives again and again from a
// new town, banks every mission and spends greedily in the town, until
// everything is built and inscribed (or a run limit). Prints milestones,
// to tune the town's costs against the "hundreds of runs" goal.
//
//   node tools/progression.ts [--runs 400] [--seed 1] [--every 25] [--strategies rush,greed]
//
// --strategies plays only those (in turn), e.g. one alone to see how fast
// a build alone completes the town.

import { freshProgress, type Progress, BUILDINGS } from "../src/core/progress.ts";
import { afterDive, rankOf, troopSize } from "../src/core/roster.ts";
import { newlyOpen, snapshot, UNLOCKS } from "../src/core/unlocks.ts";
import { bankMission, buildingDef, chooseDive, inscribe, loadoutSlots, missionSetup, smelt, smeltable, nextRankCost, runeRank, toggleLoadout, upgradeBuilding } from "../src/core/town.ts";
import { MAX_DEPTH } from "../src/sim/depths.ts";
import { MAX_RANK, RUNES } from "../src/sim/runes.ts";
import { BEST_GUARDS, play } from "./balance.ts";

/** Runes the player likes to take along, best first. */
const FAVOURITE_RUNES = ["uruz", "algiz", "thurisaz", "berkano", "jera", "othala", "isa", "raido", "fehu", "kenaz"];
const STRATEGY_CYCLE = ["rush", "fortress", "warband", "greed"];

/** Whether everything in the town is built to the top and every rune at its highest rank. */
export function complete(progress: Progress): boolean {
  return BUILDINGS.every((id) => progress.buildings[id] >= buildingDef(id).maxLevel) && RUNES.every((r) => runeRank(progress, r.id) >= MAX_RANK);
}

/** Smelts only the steel the next smithy level still lacks, keeping iron for building. */
function smeltForSmithy(progress: Progress): void {
  const def = buildingDef("smithy");
  const next = progress.buildings.smithy + 1;
  if (next > def.maxLevel || progress.buildings.smelter === 0) return;
  const cost = def.cost(next);
  const steelShort = (cost.steel ?? 0) - progress.goods.steel;
  const ironSpare = progress.goods.iron - (cost.iron ?? 0);
  if (steelShort <= 0 || ironSpare < 2) return;
  smelt(progress, Math.min(Math.ceil(steelShort / progress.buildings.smelter), Math.floor(ironSpare / 2), smeltable(progress)));
}

/** Spends like an eager player: raise whatever is furthest behind, smelting as needed, inscribe, fill the loadout. */
export function spend(progress: Progress): void {
  for (;;) {
    smeltForSmithy(progress);
    // Raise the building furthest behind its maximum first; the hall when it blocks.
    const order = BUILDINGS.slice().sort((a, b) => progress.buildings[a] / buildingDef(a).maxLevel - progress.buildings[b] / buildingDef(b).maxLevel);
    if (!order.some((id) => upgradeBuilding(progress, id))) break;
  }
  // Inscribe or deepen the favourites, cheapest step first, while scrolls last.
  for (;;) {
    let best: string | undefined;
    for (const id of FAVOURITE_RUNES) {
      const cost = nextRankCost(progress, id);
      if (cost !== undefined && cost <= progress.scrolls && (best === undefined || cost < (nextRankCost(progress, best) ?? Infinity))) best = id;
    }
    if (best === undefined || !inscribe(progress, best)) break;
  }
  progress.loadout = [];
  for (const id of FAVOURITE_RUNES) if (progress.loadout.length < loadoutSlots(progress)) toggleLoadout(progress, id);
}

if (process.argv[1]?.endsWith("progression.ts")) {
  const opts = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let k = 0; k < argv.length; k += 2) opts.set((argv[k] ?? "").replace(/^--/, ""), argv[k + 1] ?? "");
  const limit = Number(opts.get("runs") ?? 400);
  const cycle = opts.has("strategies") ? (opts.get("strategies") ?? "").split(",") : STRATEGY_CYCLE;
  const every = Number(opts.get("every") ?? 25);
  const progress = freshProgress();
  progress.nextSeed = Number(opts.get("seed") ?? 1);
  let failsInARow = 0;
  let winsInARow = 0;
  /** The depth the player dives at: down after two failures, deeper only after two wins in a row. */
  let diveAt = 1;
  let seconds = 0;
  let fallen = 0;
  /** Runs after which something new was opened, and how many things in all. */
  const openedAt: number[] = [];
  let openedCount = 0;
  const milestones: string[] = [];
  let lastDepth = 1;
  for (let run = 1; run <= limit; run++) {
    // Back off a depth after two failures in a row; go a depth deeper (up to
    // the deepest open) only after two wins in a row.
    if (failsInARow >= 2) {
      diveAt = Math.max(1, diveAt - 1);
      failsInARow = 0;
    } else if (winsInARow >= 2) {
      diveAt = Math.min(progress.depth, diveAt + 1);
      winsInARow = 0;
    }
    chooseDive(progress, Math.min(diveAt, progress.depth));
    const before = snapshot(progress);
    const strategy = cycle[run % cycle.length] ?? "rush";
    const setup = missionSetup(progress);
    const out = play(setup, strategy, BEST_GUARDS[strategy] ?? "fixed");
    seconds += out.seconds;
    const news = afterDive(progress, setup.crew?.length ?? 0, { won: out.status === "won", depth: progress.dive, fallen: out.fallenIdx, units: out.units, kills: out.dwarfKills }, troopSize(progress));
    fallen += news.fallen.length;
    bankMission(progress, out.payout, out.status === "won" ? out.scrolls : 0, out.status === "won");
    failsInARow = out.status === "won" ? 0 : failsInARow + 1;
    winsInARow = out.status === "won" ? winsInARow + 1 : 0;
    spend(progress);
    const opened = newlyOpen(before, progress);
    if (opened.length > 0) {
      openedAt.push(run);
      openedCount += opened.length;
    }
    if (progress.depth > lastDepth) {
      milestones.push(`run ${run}: depth ${progress.depth} opened`);
      lastDepth = progress.depth;
    }
    if (run % every === 0 || complete(progress)) {
      const b = BUILDINGS.map((id) => `${id} ${progress.buildings[id]}`).join(", ");
      console.log(
        `run ${String(run).padStart(3)} (${(seconds / 3600).toFixed(1)} h below): depth ${progress.depth}/${MAX_DEPTH}, wins ${progress.successes}, ${b}, rune ranks ${RUNES.reduce((n, r) => n + runeRank(progress, r.id), 0)}/${RUNES.length * MAX_RANK}, scrolls ${progress.scrolls}`,
      );
      const g = progress.goods;
      const ranks = progress.roster.slice(0, troopSize(progress)).map((d) => rankOf(d.renown));
      console.log(`         troop ranks ${ranks.join(",")}, fallen so far ${fallen}`);
      console.log(`         stores: stone ${g.stone} coal ${g.coal} iron ${g.iron} gold ${g.gold} gems ${g.gems} trophies ${g.trophies} steel ${g.steel}`);
    }
    if (complete(progress)) {
      console.log(`complete after ${run} runs`);
      break;
    }
  }
  for (const m of milestones) console.log(m);
  const gaps = openedAt.map((r, k) => r - (openedAt[k - 1] ?? 0));
  console.log(`opened ${openedCount}/${UNLOCKS.length} things after ${openedAt.length} runs; longest wait ${Math.max(0, ...gaps)} runs; last at run ${openedAt[openedAt.length - 1] ?? 0}`);
  console.log(`  at runs ${openedAt.join(", ")}`);
}
