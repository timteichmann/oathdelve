// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Headless balance runs: plays many missions with simple automatic
// players and prints how they went, to tune the numbers against.
//
//   node tools/balance.ts [--seeds 20] [--depth 1] [--town 0] [--runes uruz:2,algiz]
//                         [--strategies rush,fortress] [--guards best,none,fixed,adaptive]
//                         [--prospect share]   (of the non-guards; default per strategy)
//
// --town n stands for a town n tenths of the way to its fullest (see townAt).

import { startMission, type MissionSetup } from "../src/sim/setup.ts";
import { UPGRADES } from "../src/sim/upgrades.ts";
import { STEPS_PER_SECOND, type World } from "../src/sim/world.ts";

/** Cards each strategy wants, best first; anything else is taken only if nothing wanted is offered. */
export const STRATEGIES: Readonly<Record<string, readonly string[]>> = {
  rush: ["heartCompass", "newRecruit", "sharpPicks", "sturdyBoots", "bigSacks", "overtime", "roadSong", "scholars", "quietPicks", "alarmBell", "palisade"],
  fortress: ["anotherBallista", "boomBolts", "barbedBolts", "crankedWinches", "secondWind", "stoneskin", "runicBolts", "longerBows", "spikedWalls", "mending", "palisade", "tarPits", "alarmBell", "quietPicks"],
  warband: ["warHorn", "shieldWall", "longSpears", "newRecruit", "veterans", "trophyHunters", "goldenBolts", "spikedWalls", "palisade", "mending", "alarmBell"],
  greed: ["goldFever", "gemCutter", "prospector", "deepDelvers", "treasureMap", "luckyStrike", "chainMining", "dowsingRod", "loudAndProud", "oreBreakers", "palisade", "mending"],
  random: [],
};

/** A town `n` tenths of the way from new (0) to fully built (10), in mission setup terms. */
export function townAt(n: number): { dwarves: number; hall: number; smithy: number; smelter: number } {
  const f = Math.max(0, Math.min(10, n)) / 10;
  return {
    dwarves: 5 + Math.round(5 * f),
    hall: 1 + Math.round(9 * f),
    smithy: Math.round(10 * f),
    smelter: Math.round(5 * f),
  };
}

export type GuardPolicy = "none" | "fixed" | "adaptive";
/** The guard policy that suits each strategy best (measured): what "best" stands for. */
export const BEST_GUARDS: Readonly<Record<string, GuardPolicy>> = {
  rush: "fixed",
  fortress: "none",
  warband: "fixed",
  greed: "fixed",
  random: "fixed",
};

export interface Outcome {
  readonly status: string;
  readonly seconds: number;
  readonly waves: number;
  readonly tier: number;
  readonly level: number;
  /** Payout in rough "stone units" (the dwarves' own values), and scrolls earned (Heartstone, Oath and vaults). */
  readonly value: number;
  readonly scrolls: number;
  readonly payout: Int32Array;
}

function pickCard(world: World, strategy: string, rng: () => number): number {
  const wanted = STRATEGIES[strategy] ?? [];
  let best = -1;
  let bestRank = Number.POSITIVE_INFINITY;
  world.offer.forEach((index, k) => {
    const rank = wanted.indexOf(UPGRADES[index]?.id ?? "");
    if (rank >= 0 && rank < bestRank) {
      bestRank = rank;
      best = k;
    }
  });
  if (best >= 0) return best;
  return Math.floor(rng() * world.offer.length);
}

function guardsWanted(world: World, policy: GuardPolicy): number {
  const n = world.dwarves.count;
  if (policy === "none") return 0;
  if (policy === "fixed") return Math.floor(n / 3);
  // Adaptive: stand guard while enemies are about, one per few of them, but always keep a miner.
  const threat = world.enemies.count + world.emerging;
  return threat === 0 ? 0 : Math.min(n - 1, Math.ceil(threat / 5));
}

/** Share of the dwarves that are not guards each strategy sends prospecting. */
export const PROSPECT_SHARE: Readonly<Record<string, number>> = { greed: 0.5 };

/** Optional hooks into a played mission: watch every step, and act like a player every second. */
export interface PlayHooks {
  readonly observe?: (world: World) => void;
  /** Called once a second while running, after the bot's own choices; may enqueue commands. */
  readonly act?: (world: World) => void;
}

export function play(
  setup: MissionSetup,
  strategy: string,
  guards: GuardPolicy,
  retreatHp = 0.25,
  prospect = PROSPECT_SHARE[strategy] ?? 0,
  hooks: PlayHooks = {},
): Outcome {
  const { world } = startMission(setup);
  let r = (setup.seed * 7919) >>> 0;
  const rng = (): number => {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0;
    return r / 4294967296;
  };
  const cap = 20 * 60 * STEPS_PER_SECOND;
  while (!world.over && world.step < cap) {
    while (world.offer.length > 0) {
      world.enqueue({ kind: "choose", option: pickCard(world, strategy, rng) });
      world.update();
    }
    if (world.status === "running") {
      // A player checks now and then, not every step.
      if (world.step % 60 === 0) {
        const want = guardsWanted(world, guards);
        if (want !== world.guards) world.enqueue({ kind: "guards", count: want });
        const prospectors = Math.round(prospect * (world.dwarves.count - want));
        if (prospectors !== world.prospectors) world.enqueue({ kind: "prospectors", count: prospectors });
        hooks.act?.(world);
      }
      if (world.heartCarrier < 0 && world.campHp < world.campMaxHp * retreatHp) world.enqueue({ kind: "recall" });
    }
    world.update();
    hooks.observe?.(world);
  }
  const pay = world.payout();
  const value = (pay[0] ?? 0) + (pay[1] ?? 0) * 3 + (pay[2] ?? 0) * 5 + (pay[3] ?? 0) * 12 + (pay[4] ?? 0) * 20 + (pay[5] ?? 0) * 2;
  return {
    status: world.over ? world.status : "timeout",
    seconds: Math.round(world.step / STEPS_PER_SECOND),
    waves: world.wave,
    tier: world.tier,
    level: world.level,
    value,
    scrolls: world.scrollsEarned(),
    payout: pay,
  };
}

const median = (xs: readonly number[]): number => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

export function summarise(outs: readonly Outcome[]): string {
  const share = (status: string): string => `${Math.round((100 * outs.filter((o) => o.status === status).length) / outs.length)}%`.padStart(4);
  const won = outs.filter((o) => o.status === "won");
  return [
    `won ${share("won")}`,
    `retreat ${share("retreated")}`,
    `fell ${share("failed")}`,
    `time ${String(median(outs.map((o) => o.seconds))).padStart(3)}s (won ${String(median(won.map((o) => o.seconds))).padStart(3)}s)`,
    `waves ${median(outs.map((o) => o.waves))}`,
    `lvl ${median(outs.map((o) => o.level))}`,
    `value ${String(median(outs.map((o) => o.value))).padStart(5)} (won ${String(median(won.map((o) => o.value))).padStart(5)})`,
    `scrolls ${(outs.reduce((n, o) => n + o.scrolls, 0) / outs.length).toFixed(1)}`,
  ].join("  ");
}

if (process.argv[1]?.endsWith("balance.ts")) {
  const opts = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let k = 0; k < argv.length; k += 2) opts.set((argv[k] ?? "").replace(/^--/, ""), argv[k + 1] ?? "");
  const seeds = Number(opts.get("seeds") ?? 20);
  const base = {
    ...townAt(Number(opts.get("town") ?? 0)),
    depth: Number(opts.get("depth") ?? 1),
    // Runes as id or id:rank.
    runes: (opts.get("runes") ?? "")
      .split(",")
      .filter(Boolean)
      .map((r) => ({ id: r.split(":")[0] ?? r, rank: Number(r.split(":")[1] ?? 1) })),
  };
  const strategies = (opts.get("strategies") ?? Object.keys(STRATEGIES).join(",")).split(",");
  const guards = (opts.get("guards") ?? "best").split(",");
  console.log(JSON.stringify(base));
  for (const strategy of strategies) {
    for (const name of guards) {
      const policy = name === "best" ? (BEST_GUARDS[strategy] ?? "fixed") : (name as GuardPolicy);
      const outs: Outcome[] = [];
      const share = opts.has("prospect") ? Number(opts.get("prospect")) : undefined;
      for (let s = 1; s <= seeds; s++) outs.push(play({ ...base, seed: 1000 + s }, strategy, policy, 0.25, share ?? PROSPECT_SHARE[strategy] ?? 0));
      console.log(`${strategy.padEnd(8)} ${policy.padEnd(8)}`, summarise(outs));
    }
  }
}
