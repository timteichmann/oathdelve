// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// How well the camp's foreboding (src/sim/forecast.ts) warns of the waves
// that break camps: plays many missions with the balance bots, watches the
// omen once a second, and reports hit rate, lead time and false alarms.
// With --react it also plays every mission a second time with a bot that
// heeds the warning, to see whether the warning is actionable.
//
//   node tools/foreboding.ts [--seeds 20] [--cells 0:1,5:4,10:10] [--strategies rush,fortress,warband,greed,random]
//                            [--grim 0.7,1] [--react] [--cells-detail]

import { Foreboding, GRIM_AT, Omen } from "../src/sim/forecast.ts";
import { STEPS_PER_SECOND, type World } from "../src/sim/world.ts";
import { BEST_GUARDS, type GuardPolicy, type Outcome, play, PROSPECT_SHARE, townAt } from "./balance.ts";

/** What one mission did, second by second. */
interface Watch {
  /** Camp hp (absolute) and max hp at every second. */
  readonly hp: number[];
  readonly max: number[];
  /** Seconds at which the grim alarm sounded, and the deep woke (the Heartstone was taken: its own alarm). */
  readonly warnings: number[];
  wake: number;
  /** Per second: since when the omen has been grim without a break (-1 if not grim). */
  readonly grimSince: number[];
  /** Second the camp fell, or -1. */
  fell: number;
}

function watcher(grimAt: number): { watch: Watch; observe: (world: World) => void } {
  const watch: Watch = { hp: [], max: [], warnings: [], wake: -1, grimSince: [], fell: -1 };
  const foreboding = new Foreboding(grimAt);
  const observe = (world: World): void => {
    if (world.status === "failed" && watch.fell < 0) watch.fell = world.step / STEPS_PER_SECOND;
    if (world.step % STEPS_PER_SECOND !== 0 || world.over) return;
    if (world.heartCarrier >= 0 && watch.wake < 0) watch.wake = world.step / STEPS_PER_SECOND;
    watch.hp.push(world.campHp);
    watch.max.push(world.campMaxHp);
    const second = world.step / STEPS_PER_SECOND;
    if (foreboding.update(world) === "grim") watch.warnings.push(second);
    const before = watch.grimSince[watch.grimSince.length - 1] ?? -1;
    watch.grimSince.push(foreboding.omen === Omen.Grim ? (before >= 0 ? before : second) : -1);
  };
  return { watch, observe };
}

/** Seconds after a warning in which real harm must follow, and before a disaster in which a warning must come. */
const HARM_WINDOW = 45;
const WARN_WINDOW = 90;
/** A disaster: the camp loses half of its hit points within this many seconds (or falls). */
const DISASTER_SPAN = 30;

interface Tally {
  disasters: number;
  warned: number;
  warnings: number;
  falseAlarms: number;
  fails: number;
  sudden: number;
  saved: number;
  readonly leads: number[];
}

function tally(watch: Watch, failed: boolean, t: Tally): void {
  const { hp } = watch;
  // Disasters: moments the camp has lost half the hp it had DISASTER_SPAN ago; counted once per span.
  let lastDisaster = Number.NEGATIVE_INFINITY;
  const disasterAt: number[] = [];
  for (let s = 0; s < hp.length; s++) {
    const from = hp[Math.max(0, s - DISASTER_SPAN)] ?? 0;
    if ((hp[s] ?? 0) <= from / 2 && s - lastDisaster > DISASTER_SPAN) {
      disasterAt.push(s);
      lastDisaster = s;
    }
  }
  if (failed && watch.fell - lastDisaster > DISASTER_SPAN) disasterAt.push(watch.fell);
  for (const d of disasterAt) {
    t.disasters++;
    const alarms = watch.wake >= 0 ? [...watch.warnings, watch.wake] : watch.warnings;
    // Warned: an alarm shortly before, or one that started a grim spell lasting until then.
    const since = watch.grimSince[Math.min(Math.floor(d), watch.grimSince.length - 1)] ?? -1;
    const spellAlarmed = since >= 0 && watch.warnings.some((w) => w >= since && w <= d);
    if (spellAlarmed || alarms.some((w) => w <= d && w >= d - WARN_WINDOW)) t.warned++;
  }
  for (const w of watch.warnings) {
    // A dive that ended well soon after cannot tell whether the alarm was right.
    if (!failed && w + HARM_WINDOW > hp.length) continue;
    t.warnings++;
    const at = hp[w] ?? 0;
    let low = at;
    for (let s = w; s <= Math.min(hp.length - 1, w + HARM_WINDOW); s++) low = Math.min(low, hp[s] ?? 0);
    if (failed && watch.fell <= w + HARM_WINDOW) low = 0;
    if (at - low < 0.1 * (watch.max[w] ?? 1)) t.falseAlarms++;
  }
  if (failed) {
    t.fails++;
    const alarms = (watch.wake >= 0 ? [...watch.warnings, watch.wake] : watch.warnings).sort((a, b) => a - b);
    const since = watch.grimSince[watch.grimSince.length - 1] ?? -1;
    const first = alarms.find((w) => w >= (since >= 0 ? since : watch.fell - WARN_WINDOW));
    t.leads.push(first === undefined ? 0 : watch.fell - first);
    const before = hp[Math.floor(watch.fell) - 30];
    if (before !== undefined && before >= 0.8 * (watch.max[Math.floor(watch.fell) - 30] ?? 1)) t.sudden++;
  }
}

/** A bot that heeds the alarm: all hands to guard while grim, and retreats at a second alarm (unless carrying the Heartstone). */
function heeding(grimAt: number): (world: World) => void {
  const foreboding = new Foreboding(grimAt);
  let alarms = 0;
  return (world) => {
    if (foreboding.update(world) === "grim") alarms++;
    if (alarms >= 2 && world.heartCarrier < 0) world.enqueue({ kind: "recall" });
    else if (foreboding.omen === Omen.Grim) world.enqueue({ kind: "guards", count: world.dwarves.count - 1 });
  };
}

const median = (xs: readonly number[]): number => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
const pct = (a: number, b: number): string => (b === 0 ? "  -" : `${Math.round((100 * a) / b)}%`.padStart(4));

if (process.argv[1]?.endsWith("foreboding.ts")) {
  const opts = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let k = 0; k < argv.length; k++) {
    const key = (argv[k] ?? "").replace(/^--/, "");
    const next = argv[k + 1];
    if (next !== undefined && !next.startsWith("--")) {
      opts.set(key, next);
      k++;
    } else opts.set(key, "1");
  }
  const seeds = Number(opts.get("seeds") ?? 20);
  const cells = (opts.get("cells") ?? "0:1,5:4,10:10").split(",").map((c) => c.split(":").map(Number) as [number, number]);
  const strategies = (opts.get("strategies") ?? "rush,fortress,warband,greed,random").split(",");
  const grims = (opts.get("grim") ?? String(GRIM_AT)).split(",").map(Number);
  for (const grimAt of grims) {
    const t: Tally = { disasters: 0, warned: 0, warnings: 0, falseAlarms: 0, fails: 0, sudden: 0, saved: 0, leads: [] };
    for (const [town, depth] of cells) {
      for (const strategy of strategies) {
        const policy: GuardPolicy = BEST_GUARDS[strategy] ?? "fixed";
        let cellFails = 0;
        let cellSaved = 0;
        for (let s = 1; s <= seeds; s++) {
          const setup = { ...townAt(town), depth, runes: [], seed: 1000 + s };
          const { watch, observe } = watcher(grimAt);
          const out: Outcome = play(setup, strategy, policy, 0.25, PROSPECT_SHARE[strategy] ?? 0, { observe, heed: false });
          tally(watch, out.status === "failed", t);
          if (out.status !== "failed") continue;
          cellFails++;
          if (opts.has("react")) {
            const again = play(setup, strategy, policy, 0.25, PROSPECT_SHARE[strategy] ?? 0, { act: heeding(grimAt), heed: false });
            if (again.status !== "failed") {
              t.saved++;
              cellSaved++;
            }
          }
        }
        if (opts.has("cells-detail")) console.log(`town ${town} depth ${depth} ${strategy.padEnd(8)} fell ${cellFails}/${seeds}${opts.has("react") ? ` heeding saves ${cellSaved}` : ""}`);
      }
    }
    const sorted = t.leads.slice().sort((a, b) => a - b);
    console.log(`grim at ${grimAt}:`);
    console.log(`  disasters ${t.disasters}, warned ${pct(t.warned, t.disasters)}`);
    console.log(`  warnings ${t.warnings}, false alarms ${pct(t.falseAlarms, t.warnings)}`);
    console.log(`  failures ${t.fails}, lead median ${median(t.leads).toFixed(1)} s, 10th pct ${(sorted[Math.floor(sorted.length / 10)] ?? NaN).toFixed(1)} s, ≥15 s ${pct(t.leads.filter((l) => l >= 15).length, t.leads.length)}`);
    console.log(`  sudden (≥80% hp 30 s before falling) ${pct(t.sudden, t.fails)}`);
    if (opts.has("react")) console.log(`  heeding bot turns ${pct(t.saved, t.fails)} of failures into survivals/retreats`);
  }
}
