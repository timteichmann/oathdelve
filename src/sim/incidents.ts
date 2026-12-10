// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Incidents: now and then during a dive the troop stumbles on something
// (a lost merchant, a strange shrine, a cask of ale) and the player
// decides what to make of it: one of two options, each a trade between
// loot, safety and speed. The dive waits meanwhile, as for cards.
//
// Incidents come from their own random stream (world.incidentRng), so
// they never change the rest of the simulation's dice. The first comes a
// minute in, the next ones every 70 to 90 seconds; none while the
// Heartstone is carried home, and none twice in one dive. Names and texts
// live in the language files under incident.<id>.title/.text and
// incident.<id>.<option>.

import { alive, healBand, living, toughen } from "./band.ts";
import { Resource } from "./resources.ts";
import { STEPS_PER_SECOND, type World } from "./world.ts";

export interface IncidentOption {
  /** Key of its label (incident.<incident>.<id>). */
  readonly id: string;
  /** Whether it can be taken now (e.g. the stock covers its price); always, if absent. */
  readonly can?: (world: World) => boolean;
  readonly apply: (world: World) => void;
  /** Numbers its label shows (prices and gifts grow with depth). */
  readonly values?: (world: World) => Readonly<Record<string, number>>;
}

export interface Incident {
  readonly id: string;
  /** Whether it may come up now; always, if absent. */
  readonly when?: (world: World) => boolean;
  readonly options: readonly [IncidentOption, IncidentOption];
}

/** Seconds into the dive of the first incident, and the least and most between two. */
export const FIRST_INCIDENT = 60;
export const INCIDENT_GAP = 70;
export const INCIDENT_SPREAD = 20;

const has = (r: number, units: number) => (w: World): boolean => (w.stock[r] ?? 0) >= units;
const pay = (w: World, r: number, units: number): void => void (w.stock[r] = (w.stock[r] ?? 0) - units);
const gain = (w: World, r: number, units: number): void => void (w.stock[r] = (w.stock[r] ?? 0) + units);
/** Hurts every dwarf of the band, never below 1 hit point. */
const bruise = (w: World, hp: number): void => {
  for (let i = 0; i < w.band.count; i++) if (alive(w, i)) w.band.hp[i] = Math.max(1, (w.band.hp[i] ?? 0) - hp);
};
/** Prices and gifts grow with depth, as loot does. */
const deep = (w: World, units: number): number => Math.round(units * (1 + 0.25 * (w.depth - 1)));

export const INCIDENTS: readonly Incident[] = [
  {
    id: "merchant",
    options: [
      {
        id: "trade",
        can: (w) => has(Resource.Stone, deep(w, 30))(w),
        apply: (w) => (pay(w, Resource.Stone, deep(w, 30)), gain(w, Resource.Gem, deep(w, 4))),
        values: (w) => ({ stone: deep(w, 30), gems: deep(w, 4) }),
      },
      { id: "rob", apply: (w) => (gain(w, Resource.Gold, deep(w, 8)), (w.threat += 40 * w.mods.threat)), values: (w) => ({ gold: deep(w, 8) }) },
    ],
  },
  {
    id: "stranger",
    options: [
      { id: "free", apply: (w) => (w.stock[Resource.Gold] = (w.stock[Resource.Gold] ?? 0) + deep(w, 10), (w.threat += 50 * w.mods.threat)), values: (w) => ({ gold: deep(w, 10) }) },
      { id: "map", apply: (w) => w.gainXp(30 * w.mods.xp) },
    ],
  },
  {
    id: "vein",
    options: [
      {
        id: "blast",
        apply: (w) => (gain(w, Resource.Iron, deep(w, 15)), gain(w, Resource.Gold, deep(w, 6)), (w.threat += 60 * w.mods.threat)),
        values: (w) => ({ iron: deep(w, 15), gold: deep(w, 6) }),
      },
      { id: "shore", apply: (w) => toughen(w, 6) },
    ],
  },
  {
    id: "mushrooms",
    options: [
      { id: "eat", apply: (w) => (w.gainXp(40 * w.mods.xp), bruise(w, 6)) },
      { id: "burn", apply: (w) => void (w.threat = Math.max(0, w.threat - 40)) },
    ],
  },
  {
    id: "shrine",
    options: [
      { id: "offer", can: has(Resource.Gold, 10), apply: (w) => (pay(w, Resource.Gold, 10), (w.mods.extraChoices += 2), (w.mods.luck += 0.5)) },
      { id: "pry", apply: (w) => (gain(w, Resource.Gem, deep(w, 5)), (w.mods.broodSpacing *= 0.9)), values: (w) => ({ gems: deep(w, 5) }) },
    ],
  },
  {
    id: "echo",
    options: [
      { id: "shout", apply: (w) => (w.gainXp(30 * w.mods.xp), (w.threat += 60 * w.mods.threat)) },
      { id: "tiptoe", apply: (w) => void (w.mods.threat *= 0.9) },
    ],
  },
  {
    id: "ale",
    options: [
      { id: "drink", apply: (w) => ((w.mods.speed *= 1.15), (w.mods.minePower *= 0.9)) },
      { id: "keep", apply: (w) => void (w.mods.regen += 0.3) },
    ],
  },
  {
    id: "parley",
    when: (w) => w.threat >= 200,
    options: [
      {
        id: "pay",
        can: (w) => has(Resource.Trophy, deep(w, 15))(w),
        apply: (w) => (pay(w, Resource.Trophy, deep(w, 15)), (w.threat = Math.max(0, w.threat - 150))),
        values: (w) => ({ trophies: deep(w, 15) }),
      },
      { id: "insult", apply: (w) => ((w.mods.trophyBonus += 1), (w.spawnScale *= 1.15)) },
    ],
  },
  {
    id: "armoury",
    options: [
      { id: "blades", apply: (w) => void (w.mods.damage *= 1.15) },
      { id: "shields", apply: (w) => void (w.mods.armor += 1) },
    ],
  },
  {
    id: "ceiling",
    options: [
      { id: "prop", can: (w) => has(Resource.Stone, deep(w, 20))(w), apply: (w) => pay(w, Resource.Stone, deep(w, 20)), values: (w) => ({ stone: deep(w, 20) }) },
      { id: "ignore", apply: (w) => hurtOne(w, 10) },
    ],
  },
  {
    id: "ghost",
    options: [
      { id: "listen", apply: (w) => void (w.mods.luck += 0.5) },
      { id: "treasure", apply: (w) => (gain(w, Resource.Gold, deep(w, 12)), (w.threat += 40 * w.mods.threat)), values: (w) => ({ gold: deep(w, 12) }) },
    ],
  },
  {
    id: "pony",
    options: [
      { id: "load", apply: (w) => ((w.mods.yield *= 1.15), (w.mods.speed *= 0.95)) },
      { id: "stew", apply: (w) => healBand(w, 15) },
    ],
  },
  {
    id: "rivals",
    when: (w) => w.biome >= 1,
    options: [
      {
        id: "trade",
        can: (w) => has(Resource.Iron, deep(w, 20))(w),
        apply: (w) => (pay(w, Resource.Iron, deep(w, 20)), gain(w, Resource.Scroll, 1)),
        values: (w) => ({ iron: deep(w, 20) }),
      },
      {
        id: "raid",
        apply: (w) => (gain(w, Resource.Iron, deep(w, 20)), gain(w, Resource.Gold, deep(w, 5)), bruise(w, 8)),
        values: (w) => ({ iron: deep(w, 20), gold: deep(w, 5) }),
      },
    ],
  },
  {
    id: "geode",
    options: [
      { id: "crack", apply: (w) => (gain(w, Resource.Gem, deep(w, 8)), (w.threat += 80 * w.mods.threat)), values: (w) => ({ gems: deep(w, 8) }) },
      { id: "listen", apply: (w) => void (w.mods.luck += 0.5) },
    ],
  },
];

/** A falling stone hurts one dwarf of the band (the incident's own dice pick which); never to death. */
function hurtOne(world: World, damage: number): void {
  const { band } = world;
  const standing: number[] = [];
  for (let i = 0; i < band.count; i++) if (alive(world, i)) standing.push(i);
  const i = standing[world.incidentRng.int(Math.max(1, standing.length))];
  if (i !== undefined) band.hp[i] = Math.max(1, (band.hp[i] ?? 0) - damage);
}

/** Whether option `k` of the current incident can be taken. */
export function canDecide(world: World, k: number): boolean {
  const option = INCIDENTS[world.incident]?.options[k];
  return option !== undefined && (option.can?.(world) ?? true);
}

/** Takes option `k` of the current incident. Returns false if there is no such option or it cannot be taken. */
export function decide(world: World, k: number): boolean {
  const incident = INCIDENTS[world.incident];
  const option = incident?.options[k];
  if (!incident || !option || !(option.can?.(world) ?? true)) return false;
  option.apply(world);
  world.decisions.push(world.incident * 2 + k);
  world.incident = -1;
  return true;
}

/**
 * Brings up an incident when one is due (call at the end of a step, after
 * offers): the dive is on, nothing else waits for the player, the band
 * does not carry the Heartstone, and an incident not yet seen may come.
 */
export function maybeIncident(world: World): void {
  if (!world.incidentsOn || world.incident >= 0 || world.status !== "running") return;
  if (world.step < world.nextIncident || world.waiting || world.heartTaken || living(world) === 0) return;
  const rng = world.incidentRng;
  const open: number[] = [];
  INCIDENTS.forEach((incident, i) => {
    if (world.seen.includes(i) || (incident.when && !incident.when(world)) || world.locked.has(`incident:${incident.id}`)) return;
    open.push(i);
  });
  world.nextIncident = world.step + (INCIDENT_GAP + rng.int(INCIDENT_SPREAD + 1)) * STEPS_PER_SECOND;
  if (open.length === 0) return;
  const pick = open[rng.int(open.length)] ?? 0;
  world.incident = pick;
  world.seen.push(pick);
}
