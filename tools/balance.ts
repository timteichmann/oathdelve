// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Headless balance runs: plays many missions with simple automatic
// players and prints how they went, to tune the numbers against.
//
//   node tools/balance.ts [--seeds 20] [--depth 1] [--town 0] [--runes uruz:2,algiz] [--crew rank]
//                         [--strategies rush,fortress] [--guards best,none,fixed,adaptive]
//                         [--prospect share]   (of the non-guards; default per strategy)
//                         [--actions 1]        (also blast, rally and buy like a player)
//
// --town n stands for a town n tenths of the way to its fullest (see townAt).
// --crew r sends a named troop of rank r (recruits' traits) instead of plain dwarves.

import { BLAST_COAL, blastCost, canBlast, canBuy, rallyWait } from "../src/sim/actions.ts";
import { Foreboding, Omen } from "../src/sim/forecast.ts";
import { canDecide, INCIDENTS } from "../src/sim/incidents.ts";
import { living } from "../src/sim/dwarves.ts";
import { Resource } from "../src/sim/resources.ts";
import { Tile } from "../src/sim/tilemap.ts";
import { type CrewMember, startMission, type MissionSetup } from "../src/sim/setup.ts";
import { newProgress } from "../src/core/progress.ts";
import { fillRoster } from "../src/core/roster.ts";
import { UPGRADES } from "../src/sim/upgrades.ts";
import { STEPS_PER_SECOND, type World } from "../src/sim/world.ts";

/** Cards each strategy wants, best first; anything else is taken only if nothing wanted is offered. */
export const STRATEGIES: Readonly<Record<string, readonly string[]>> = {
  rush: ["heartCompass", "tunnelVision", "lightLoads", "shoulders", "stillness", "echoPicks", "newRecruit", "sharpPicks", "blastingPowder", "sturdyBoots", "overtime", "roadSong", "bigSacks", "scholars", "quietPicks", "alarmBell", "palisade"],
  fortress: ["anotherBallista", "fortressMind", "boomBolts", "ricochet", "lastStand", "meltedAxes", "barbedBolts", "crankedWinches", "secondWind", "stoneskin", "shieldBearers", "runicBolts", "longerBows", "spikedWalls", "mending", "palisade", "tarPits", "quietFeet", "alarmBell", "quietPicks"],
  warband: ["berserkers", "warHorn", "shieldWall", "militia", "trophyWalls", "lastStand", "veterans", "longSpears", "newRecruit", "warPaint", "trophyHunters", "goldenBolts", "bloodOath", "spikedWalls", "palisade", "mending", "alarmBell"],
  greed: ["goldFever", "gemCutter", "anotherBallista", "guild", "gildedBolts", "deepDelvers", "treasureMap", "sturdyBoots", "meltedAxes", "prospector", "barbedBolts", "palisade", "ironRations", "luckyStrike", "chainMining", "dowsingRod", "mending", "crankedWinches", "oreBreakers", "alarmBell"],
  blitz: ["bloodOath", "blastingPowder", "lightLoads", "echoPicks", "shoulders", "heartCompass", "meltedAxes", "overdrawnWinches", "anotherBallista", "quickLearner", "scholars", "barbedBolts", "sharpPicks", "sturdyBoots", "palisade", "mending"],
  random: [],
};

/** Cards whose drawback hurts a strategy: it takes them only when nothing else is offered. */
export const AVOID: Readonly<Record<string, readonly string[]>> = {
  rush: ["packMules", "quietFeet", "ironRations", "fortressMind", "hoarders", "deepGreed"],
  fortress: ["hoarders", "berserkers", "ironRations", "lightLoads", "overtime", "blastingPowder", "warPaint", "deepGreed", "loudAndProud", "bloodOath"],
  warband: ["shieldBearers", "meltedAxes", "overdrawnWinches", "fortressMind", "quietFeet"],
  greed: ["tunnelVision", "lightLoads", "berserkers", "blastingPowder", "warPaint", "bloodOath", "deepGreed", "hoarders", "loudAndProud", "packMules"],
  blitz: ["quietFeet", "ironRations", "packMules", "fortressMind", "hoarders", "shieldBearers", "deepGreed"],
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

/** A named troop of `size` recruits, all of rank `rank` (traits as the roster deals them). */
export function crewOf(size: number, rank: number): CrewMember[] {
  const progress = newProgress();
  fillRoster(progress, size);
  return progress.roster.map((d) => ({ trait: d.trait, rank }));
}

export type GuardPolicy = "none" | "light" | "fixed" | "heavy" | "adaptive";
/** The guard policy that suits each strategy best (measured): what "best" stands for. */
export const BEST_GUARDS: Readonly<Record<string, GuardPolicy>> = {
  rush: "fixed",
  fortress: "light",
  warband: "fixed",
  greed: "fixed",
  blitz: "fixed",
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
  readonly kills: number;
  /** Dwarves on guard, on average over the dive. */
  readonly guards: number;
  /** The player's decisions during the dive (commands other than cards and the Oath). */
  readonly decisions: number;
  /** Dwarves that fell. */
  readonly fallen: number;
  /** Incidents decided, and keystones taken. */
  readonly incidents: number;
  readonly keystones: number;
  /** Which dwarves fell (indices), and what each dwarf mined and killed. */
  readonly fallenIdx: readonly number[];
  readonly units: readonly number[];
  readonly dwarfKills: readonly number[];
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
  // Nothing wanted: a card without a drawback, else one whose drawback does not hurt, else any.
  const avoid = AVOID[strategy] ?? [];
  const plain = world.offer.map((_, k) => k).filter((k) => !UPGRADES[world.offer[k] ?? 0]?.drawback);
  const harmless = world.offer.map((_, k) => k).filter((k) => !avoid.includes(UPGRADES[world.offer[k] ?? 0]?.id ?? ""));
  const pool = strategy === "random" ? [] : plain.length > 0 ? plain : harmless;
  if (pool.length > 0) return pool[Math.floor(rng() * pool.length)] ?? 0;
  return Math.floor(rng() * world.offer.length);
}

/** Options each build takes at incidents when it can (else the other): the bold ones, or the careful. */
const BOLD: Readonly<Record<string, string>> = {
  merchant: "rob", stranger: "free", vein: "blast", mushrooms: "eat", shrine: "pry", echo: "shout", ale: "drink",
  parley: "insult", armoury: "bolts", ceiling: "ignore", ghost: "treasure", pony: "load", rivals: "raid", geode: "crack",
};
const CAREFUL: Readonly<Record<string, string>> = {
  merchant: "trade", stranger: "map", vein: "shore", mushrooms: "burn", shrine: "offer", echo: "tiptoe", ale: "keep",
  parley: "pay", armoury: "bolts", ceiling: "prop", ghost: "listen", pony: "stew", rivals: "trade", geode: "listen",
};
export const INCIDENT_PICKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  rush: { ...CAREFUL, stranger: "free", ale: "drink", ghost: "listen", pony: "load" },
  fortress: CAREFUL,
  warband: { ...CAREFUL, armoury: "shields", stranger: "free" },
  greed: BOLD,
  blitz: { ...BOLD, ceiling: "prop" },
  random: {},
};

/** The option a build takes at the current incident. */
function pickIncident(world: World, strategy: string, rng: () => number): number {
  const incident = INCIDENTS[world.incident];
  if (!incident) return 0;
  const wanted = INCIDENT_PICKS[strategy]?.[incident.id];
  const preferred = wanted === undefined ? Math.floor(rng() * 2) : Math.max(0, incident.options.findIndex((o) => o.id === wanted));
  return canDecide(world, preferred) ? preferred : 1 - preferred;
}

function guardsWanted(world: World, policy: GuardPolicy): number {
  const n = living(world);
  if (policy === "none") return 0;
  if (policy === "fixed") return Math.floor(n / 3);
  if (policy === "light") return 1;
  if (policy === "heavy") return Math.floor(n / 2);
  // Adaptive: stand guard while enemies are about, one per few of them, but always keep a miner.
  const threat = world.enemies.count + world.emerging;
  return threat === 0 ? 0 : Math.min(n - 1, Math.ceil(threat / 5));
}

/** Strategies that heed the foreboding: while it is grim they stop prospecting and guard with at least half. */
export const HEEDS: ReadonlySet<string> = new Set(["rush", "fortress", "warband", "greed", "blitz"]);

/** Seconds after which prospectors are called to delve (beat the deep's fury home). */
export const PROSPECT_UNTIL = Number(process.env["PROSPECT_UNTIL"] ?? 90);

/**
 * A player who uses the dive's actions with simple rules, checked once a
 * second: repair the camp when it is low, buy a ballista or barricade and
 * sound the horn when the omen is grim and a fight is on, and blast toward
 * the Heartstone while all is calm and there is coal to spare.
 */
export function actionBot(use: ReadonlySet<string> = new Set((process.env["ACTIONS"] ?? "blast,rally,buy").split(","))): (world: World) => void {
  const foreboding = new Foreboding();
  let lastBlast = -Infinity;
  const spam = process.env["SPAM"];
  return (world) => {
    foreboding.update(world);
    // A careless player: one action whenever it can be done at all.
    if (spam === "blast") {
      const target = blastTarget(world);
      if (target >= 0) world.enqueue({ kind: "blast", x: target % world.map.width, y: Math.floor(target / world.map.width) });
      return;
    }
    if (spam === "rally") {
      if (rallyWait(world) === 0) world.enqueue({ kind: "rally" });
      return;
    }
    if (spam === "buy") {
      for (const item of ["ballista", "barricade", "repair"] as const) if (canBuy(world, item)) world.enqueue({ kind: "buy", item });
      return;
    }
    const grim = foreboding.omen === Omen.Grim;
    const fighting = world.enemies.count > 0 || world.emerging > 0;
    if (use.has("buy") && world.campHp < 0.6 * world.campMaxHp && canBuy(world, "repair")) world.enqueue({ kind: "buy", item: "repair" });
    if (grim) {
      if (use.has("buy") && canBuy(world, "ballista")) world.enqueue({ kind: "buy", item: "ballista" });
      else if (use.has("buy") && canBuy(world, "barricade")) world.enqueue({ kind: "buy", item: "barricade" });
    }
    // The horn when the camp is being hit hard right now (the walk back takes a while).
    if (use.has("rally") && fighting && world.campHp < 0.5 * world.campMaxHp && enemiesAtCamp(world) >= 4 && rallyWait(world) === 0 && world.heartCarrier < 0) {
      world.enqueue({ kind: "rally" });
    }
    const seconds = world.step / STEPS_PER_SECOND;
    if (use.has("blast") && foreboding.omen === Omen.Calm && seconds - lastBlast >= 20 && (world.stock[Resource.Coal] ?? 0) >= blastCost(world) + BLAST_COAL) {
      const target = blastTarget(world);
      if (target >= 0) {
        world.enqueue({ kind: "blast", x: target % world.map.width, y: Math.floor(target / world.map.width) });
        lastBlast = seconds;
      }
    }
  };
}

/** Enemies within 6 tiles of the shaft. */
function enemiesAtCamp(world: World): number {
  let n = 0;
  for (let i = 0; i < world.enemies.count; i++) {
    const dx = (world.enemies.x[i] ?? 0) - world.campX - 0.5;
    const dy = (world.enemies.y[i] ?? 0) - world.campY - 0.5;
    if (dx * dx + dy * dy < 36) n++;
  }
  return n;
}

/** The rock tile at a face of the mine closest to the Heartstone (-1 if none or no Heartstone). */
function blastTarget(world: World): number {
  const { map } = world;
  if (world.heart < 0 || map.kind[world.heart] !== Tile.Heartstone) return -1;
  const hx = world.heart % map.width;
  const hy = Math.floor(world.heart / map.width);
  let best = -1;
  let bestD = Infinity;
  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      const i = y * map.width + x;
      if (map.kind[i] !== Tile.Rock) continue;
      const d = (x - hx) * (x - hx) + (y - hy) * (y - hy);
      if (d < bestD && d > 4 && canBlast(world, x, y)) {
        bestD = d;
        best = i;
      }
    }
  }
  return best;
}

/** Share of the dwarves that are not guards each strategy sends prospecting. */
export const PROSPECT_SHARE: Readonly<Record<string, number>> = { greed: 0.5 };

/** Optional hooks into a played mission: watch every step, and act like a player every second. */
export interface PlayHooks {
  /** Called once before the first step (e.g. to hand out a card). */
  readonly prepare?: (world: World) => void;
  readonly observe?: (world: World) => void;
  /** Whether the bot may heed the foreboding (off to measure the warning itself). */
  readonly heed?: boolean;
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
  const foreboding = HEEDS.has(strategy) && hooks.heed !== false ? new Foreboding() : undefined;
  hooks.prepare?.(world);
  let guardSteps = 0;
  while (!world.over && world.step < cap) {
    while (world.offer.length > 0 || world.incident >= 0) {
      if (world.offer.length > 0) world.enqueue({ kind: "choose", option: pickCard(world, strategy, rng) });
      else world.enqueue({ kind: "decide", option: pickIncident(world, strategy, rng) });
      world.update();
    }
    if (world.status === "running") {
      // A player checks now and then, not every step.
      if (world.step % 60 === 0) {
        foreboding?.update(world);
        const grim = foreboding?.omen === Omen.Grim;
        const policy = guardsWanted(world, guards);
        const alive = living(world);
        const want = grim ? Math.max(0, Math.min(alive - 1, Math.max(policy + 1, Math.floor(alive / 2)))) : policy;
        if (want !== world.guards) world.enqueue({ kind: "guards", count: want });
        const late = world.step > PROSPECT_UNTIL * STEPS_PER_SECOND;
        const prospectors = grim || late ? 0 : Math.round(prospect * (alive - want));
        if (prospectors !== world.prospectors) world.enqueue({ kind: "prospectors", count: prospectors });
        hooks.act?.(world);
      }
      if (world.heartCarrier < 0 && world.campHp < world.campMaxHp * retreatHp) world.enqueue({ kind: "recall" });
    }
    world.update();
    guardSteps += world.guards;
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
    kills: world.kills,
    decisions: world.log.filter((e) => e.command.kind !== "choose" && e.command.kind !== "swear" && e.command.kind !== "decide").length,
    incidents: world.decisions.length,
    keystones: world.picks.filter((i) => UPGRADES[i]?.keystone).length,
    fallenIdx: world.fallen.slice(),
    units: Array.from(world.dwarves.units.subarray(0, world.dwarves.count)),
    dwarfKills: Array.from(world.dwarves.kills.subarray(0, world.dwarves.count)),
    guards: world.step > 0 ? guardSteps / world.step : 0,
    fallen: world.fallen.length,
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
    `keys ${Math.round((100 * outs.filter((o) => o.keystones > 0).length) / outs.length)}%`,
    `incidents ${(outs.reduce((n, o) => n + o.incidents, 0) / outs.length).toFixed(1)}`,
    `fallen ${(outs.reduce((n, o) => n + o.fallen, 0) / outs.length).toFixed(1)}`,
    `decisions/30s ${((30 * outs.reduce((n, o) => n + o.decisions, 0)) / Math.max(1, outs.reduce((n, o) => n + o.seconds, 0))).toFixed(1)}`,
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
  const crewRank = opts.has("crew") ? Number(opts.get("crew")) : undefined;
  const crew = crewRank === undefined ? undefined : crewOf(base.dwarves, crewRank);
  const strategies = (opts.get("strategies") ?? Object.keys(STRATEGIES).join(",")).split(",");
  const guards = (opts.get("guards") ?? "best").split(",");
  console.log(JSON.stringify(base));
  for (const strategy of strategies) {
    for (const name of guards) {
      const policy = name === "best" ? (BEST_GUARDS[strategy] ?? "fixed") : (name as GuardPolicy);
      const outs: Outcome[] = [];
      const share = opts.has("prospect") ? Number(opts.get("prospect")) : undefined;
      for (let s = 1; s <= seeds; s++) {
        const hooks = opts.has("actions") ? { act: actionBot() } : {};
        outs.push(play({ ...base, ...(crew ? { crew } : {}), seed: 1000 + s }, strategy, policy, 0.25, share ?? PROSPECT_SHARE[strategy] ?? 0, hooks));
      }
      console.log(`${strategy.padEnd(8)} ${policy.padEnd(8)}`, summarise(outs));
    }
  }
}
