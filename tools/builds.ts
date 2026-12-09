// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Whether the builds feel distinct and the trade-off cards are real
// trade-offs, measured with the balance bots:
//
//   profiles   win rate and what a dive looks like per build (time, kills,
//              loot by resource, guards); flags builds more than 20 points
//              behind the best (or below 85 % of the best expected loot),
//              and pairs that differ by less than 25 % in fewer than two of
//              time / kills / loot (amount or value mix) / guards
//   drawbacks  every trade-off card handed to every build at the start:
//              who gains and who loses (5 points of win rate or 5 % loot)
//   dominance  every card handed to the random bot: none may move its win
//              rate by more than 15 points
//
//   node tools/builds.ts [profiles|drawbacks|dominance] [--seeds 20] [--cells 5:4,10:10]

import { upgradeIndex, UPGRADES } from "../src/sim/upgrades.ts";
import type { World } from "../src/sim/world.ts";
import { BEST_GUARDS, type Outcome, play, PROSPECT_SHARE, townAt } from "./balance.ts";

const BUILDS = (process.env["BUILDS"] ?? "rush,fortress,warband,greed").split(",");
/** What a unit of each resource is worth (as in balance.ts's value). */
const WORTH = [1, 3, 5, 12, 20, 2];
const RESOURCES = ["stone", "coal", "iron", "gold", "gems", "trophies"];

const median = (xs: readonly number[]): number => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

function runs(cell: readonly [number, number], strategy: string, seeds: number, card?: string): Outcome[] {
  const [town, depth] = cell;
  const prepare = card === undefined ? undefined : (world: World): void => {
    const index = upgradeIndex(card);
    UPGRADES[index]?.apply(world);
    world.stacks[index] = (world.stacks[index] ?? 0) + 1;
  };
  const outs: Outcome[] = [];
  for (let s = 1; s <= seeds; s++) {
    outs.push(play({ ...townAt(town), depth, runes: [], seed: 1000 + s }, strategy, BEST_GUARDS[strategy] ?? "fixed", 0.25, PROSPECT_SHARE[strategy] ?? 0, prepare ? { prepare } : {}));
  }
  return outs;
}

const winRate = (outs: readonly Outcome[]): number => (100 * outs.filter((o) => o.status === "won").length) / outs.length;
/** Average payout value over all dives (failures count as nothing). */
const loot = (outs: readonly Outcome[]): number => mean(outs.map((o) => o.value));

interface Profile {
  readonly win: number;
  /** Expected loot of a dive, failures and retreats included. */
  readonly ev: number;
  readonly time: number;
  readonly kills: number;
  readonly loot: number;
  readonly guards: number;
  readonly mix: readonly number[];
}

function profile(outs: readonly Outcome[]): Profile {
  const won = outs.filter((o) => o.status === "won");
  const base = won.length > 0 ? won : outs;
  return {
    win: winRate(outs),
    ev: loot(outs),
    time: median(base.map((o) => o.seconds)),
    kills: median(base.map((o) => o.kills)),
    loot: median(base.map((o) => o.value)),
    guards: mean(base.map((o) => o.guards)),
    mix: RESOURCES.map((_, r) => mean(base.map((o) => (o.payout[r] ?? 0) * (WORTH[r] ?? 1)))),
  };
}

/** Relative difference of two numbers (0 when both are 0). */
const differ = (a: number, b: number): number => (Math.max(a, b) === 0 ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)));

function profiles(cells: readonly (readonly [number, number])[], seeds: number): void {
  for (const cell of cells) {
    console.log(`town ${cell[0]} depth ${cell[1]}`);
    const ps = new Map<string, Profile>();
    for (const b of BUILDS) {
      const p = profile(runs(cell, b, seeds));
      ps.set(b, p);
      const total = p.mix.reduce((a, c) => a + c, 0) || 1;
      const mix = p.mix.map((v, r) => `${RESOURCES[r]} ${Math.round((100 * v) / total)}%`).join(" ");
      console.log(`  ${b.padEnd(8)} won ${p.win.toFixed(0).padStart(3)}%  ev ${p.ev.toFixed(0).padStart(5)}  time ${p.time}s  kills ${p.kills}  loot ${p.loot}  guards ${p.guards.toFixed(1)}  [${mix}]`);
    }
    // Viable: within 20 points of the best win rate, or within 15 % of the best expected loot.
    const best = Math.max(...[...ps.values()].map((p) => p.win));
    const bestEv = Math.max(...[...ps.values()].map((p) => p.ev));
    for (const [b, p] of ps) {
      if (best - p.win <= 20) continue;
      const evOk = p.ev >= 0.85 * bestEv;
      console.log(`  ${evOk ? "~" : "!"} ${b} is ${(best - p.win).toFixed(0)} points behind the best win rate${evOk ? `, but its expected loot is ${Math.round((100 * p.ev) / bestEv)}% of the best` : ""}`);
    }
    for (let i = 0; i < BUILDS.length; i++) {
      for (let j = i + 1; j < BUILDS.length; j++) {
        const a = ps.get(BUILDS[i] ?? "");
        const c = ps.get(BUILDS[j] ?? "");
        if (!a || !c) continue;
        // Loot differs by amount or by mix: the largest relative change in the
        // value share of a resource that makes up at least a tenth of either.
        const ta = a.mix.reduce((x, y) => x + y, 0) || 1;
        const tc = c.mix.reduce((x, y) => x + y, 0) || 1;
        const mixShift = Math.max(
          ...a.mix.map((v, r) => {
            const sa = v / ta;
            const sc = (c.mix[r] ?? 0) / tc;
            return Math.max(sa, sc) >= 0.1 ? differ(sa, sc) : 0;
          }),
        );
        const lootDiff = Math.max(differ(a.loot, c.loot), mixShift);
        const diffs = { time: differ(a.time, c.time), kills: differ(a.kills, c.kills), loot: lootDiff, guards: differ(a.guards, c.guards) };
        const big = Object.entries(diffs).filter(([, d]) => d >= 0.25).map(([k]) => k);
        console.log(`  ${(BUILDS[i] ?? "").padEnd(8)} vs ${(BUILDS[j] ?? "").padEnd(8)} differ in ${big.join(", ") || "-"}${big.length < 2 ? "   ! too alike" : ""}`);
      }
    }
  }
}

function drawbacks(cells: readonly (readonly [number, number])[], seeds: number): void {
  const plain = new Map<string, Outcome[]>();
  for (const cell of cells) for (const b of BUILDS) plain.set(`${cell}:${b}`, runs(cell, b, seeds));
  let ok = 0;
  const only = process.env["CARDS"]?.split(",");
  const trades = UPGRADES.filter((u) => u.drawback && !u.rune && (!only || only.includes(u.id)));
  for (const u of trades) {
    const gains: string[] = [];
    const losses: string[] = [];
    for (const cell of cells) {
      for (const b of BUILDS) {
        const before = plain.get(`${cell}:${b}`) ?? [];
        const after = runs(cell, b, seeds, u.id);
        const dw = winRate(after) - winRate(before);
        const dl = (loot(after) - loot(before)) / Math.max(1, loot(before));
        const tag = `${b}@${cell[1]} (${dw >= 0 ? "+" : ""}${dw.toFixed(0)}pt, ${dl >= 0 ? "+" : ""}${(100 * dl).toFixed(0)}% loot)`;
        if (dw >= 5 || dl >= 0.05) gains.push(tag);
        if (dw <= -5 || dl <= -0.05) losses.push(tag);
      }
    }
    const good = gains.length > 0 && losses.length > 0;
    if (good) ok++;
    console.log(`${good ? "ok " : "!! "} ${u.id.padEnd(17)} gains: ${gains.slice(0, 3).join(", ") || "-"} | losses: ${losses.slice(0, 3).join(", ") || "-"}`);
  }
  console.log(`${ok}/${trades.length} trade-offs help one build and hurt another`);
}

function dominance(cells: readonly (readonly [number, number])[], seeds: number): void {
  for (const cell of cells) {
    const base = winRate(runs(cell, "random", seeds));
    let worst = 0;
    let worstCard = "";
    const swings: { id: string; d: number }[] = [];
    const only = process.env["CARDS"]?.split(",");
    for (const u of UPGRADES) {
      if (u.rune || u.requires || (only && !only.includes(u.id))) continue;
      const d = winRate(runs(cell, "random", seeds, u.id)) - base;
      swings.push({ id: u.id, d });
      if (Math.abs(d) > Math.abs(worst)) {
        worst = d;
        worstCard = u.id;
      }
      if (Math.abs(d) > 15) console.log(`  ! ${u.id} moves the random bot by ${d.toFixed(0)} points at depth ${cell[1]}`);
    }
    console.log(`town ${cell[0]} depth ${cell[1]}: random wins ${base.toFixed(0)}%, largest single-card swing ${worst.toFixed(0)} points (${worstCard})`);
    // How far the best card stands above the typical one: a dominant card stands alone.
    swings.sort((a, b) => b.d - a.d);
    const mid = swings[Math.floor(swings.length / 2)]?.d ?? 0;
    console.log(`  swings: ${swings.map((x) => `${x.id} ${x.d >= 0 ? "+" : ""}${x.d.toFixed(0)}`).join(", ")}`);
    console.log(`  best ${swings[0]?.id} stands ${((swings[0]?.d ?? 0) - mid).toFixed(0)} points above the median card (${mid.toFixed(0)}), ${((swings[0]?.d ?? 0) - (swings[1]?.d ?? 0)).toFixed(0)} above the next best`);
  }
}

if (process.argv[1]?.endsWith("builds.ts")) {
  const argv = process.argv.slice(2);
  const mode = argv[0] && !argv[0].startsWith("--") ? argv[0] : "profiles";
  const opts = new Map<string, string>();
  for (let k = 0; k < argv.length; k++) if (argv[k]?.startsWith("--")) opts.set(argv[k]?.slice(2) ?? "", argv[k + 1] ?? "");
  const seeds = Number(opts.get("seeds") ?? 20);
  const cells = (opts.get("cells") ?? "5:4,10:10").split(",").map((c) => c.split(":").map(Number) as [number, number]);
  if (mode === "profiles") profiles(cells, seeds);
  else if (mode === "drawbacks") drawbacks(cells, seeds);
  else if (mode === "dominance") dominance(cells, seeds);
}
