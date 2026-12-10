// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The camp's foreboding: a rough estimate of how much of the camp the
// coming fight will cost, so the player hears about a deadly wave before it
// arrives instead of when the camp is already in pieces. The estimate
// only reads the world; it never changes the simulation.
//
// The fight is modelled as a queue: enemies emerge from the mine's stone
// faces (spread over their distances), come into the defence's reach one
// after another, and the ballistas and guards work through them in order,
// bolt by bolt and blow by blow. Every enemy that reaches the camp before
// it dies strikes it once a second. The estimate leans to the dark side on
// purpose (GRIM_AT is calibrated with tools/foreboding.ts).

import { BALLISTA_RELOAD, ballistaRange, boltDamage, MAX_BALLISTAS } from "./defense.ts";
import { GUARD_RANGE, GUARD_RELOAD, guardBlow } from "./dwarves.ts";
import { ENEMY_KINDS } from "./enemies.ts";
import { Tile } from "./tilemap.ts";
import { UNREACHABLE } from "./flow.ts";
import { campBlow, EMERGE_MIN_DISTANCE, FURY, FURY_AFTER, STEPS_PER_SECOND, type World } from "./world.ts";

/** The four straight steps from an open tile to the stone it borders. */
const FACE_DX = [1, -1, 0, 0] as const;
const FACE_DY = [0, 0, 1, -1] as const;

/** How the coming fight looks: fine, worrying, or likely to break the camp. */
export const Omen = { Calm: 0, Uneasy: 1, Grim: 2 } as const;
export type Omen = (typeof Omen)[keyof typeof Omen];

/** Share of the camp's hit points the coming fight is expected to cost, from which it is uneasy / grim. */
export const UNEASY_AT = 0.8;
export const GRIM_AT = 2.5;

/** Seconds between two enemies of a wave emerging (EMERGE_INTERVAL steps). */
const EMERGE_SECONDS = 15 / STEPS_PER_SECOND;
/** Tiles from the shaft within which enemies strike the camp (ATTACK_DISTANCE / 10). */
const ATTACK_REACH = 2.5;
/** Flow distance within which tar slows enemies (TAR_DISTANCE / 10), in tiles. */
const TAR_REACH = 4;
/** Seconds lost per kill to turning and aiming, as a factor on the ideal time. */
const EFFICIENCY = 1.2;
/** Share of their time guards have enemies in their short reach. */
const GUARD_SHARE = 0.6;
/** Longest an enemy is assumed to live: no defence at all is not an endless fight. */
const FIGHT_CAP = 120;
/** At most this many enemies are modelled (more are left out). */
const MAX_MODELLED = 512;

const enterAt = new Float64Array(MAX_MODELLED);
const strikeAt = new Float64Array(MAX_MODELLED);
const hpOf = new Float64Array(MAX_MODELLED);
const damageOf = new Float64Array(MAX_MODELLED);

/** Damage per second the camp's ballistas and guards deal together, on paper. */
export function defenceDps(world: World): number {
  const d = defence(world);
  return (d.ballistas * d.bolt) / d.reload + (d.guards * d.blow) / d.guardReload;
}

interface DefenceStats {
  ballistas: number;
  bolt: number;
  reload: number;
  guards: number;
  blow: number;
  guardReload: number;
  splash: number;
}
const stats: DefenceStats = { ballistas: 0, bolt: 0, reload: 1, guards: 0, blow: 0, guardReload: 1, splash: 0 };

function defence(world: World): DefenceStats {
  const { mods } = world;
  stats.ballistas = Math.min(MAX_BALLISTAS, mods.ballistas);
  stats.bolt = boltDamage(mods);
  stats.reload = Math.max(1, Math.round(BALLISTA_RELOAD * mods.ballistaReload)) / STEPS_PER_SECOND;
  stats.guards = world.guardsNow();
  stats.blow = guardBlow(mods);
  stats.guardReload = Math.max(1, Math.round(GUARD_RELOAD * mods.guardReload)) / STEPS_PER_SECOND;
  stats.splash = mods.splash;
  return stats;
}

/**
 * Seconds of the whole defence it takes to kill an enemy with `hp`: every
 * bolt or blow is whole (what goes beyond the last hit point is lost), and
 * splash spares a share of the shots for the enemies behind.
 */
function killSeconds(d: DefenceStats, hp: number): number {
  const shots = Math.ceil(hp / Math.max(1, d.bolt)) / (1 + 0.5 * d.splash);
  const blows = Math.ceil(hp / Math.max(1, d.blow));
  // Kills per second from both, as if each worked on its own share of the queue.
  const rate = d.ballistas / (shots * d.reload) + (GUARD_SHARE * d.guards) / (blows * d.guardReload);
  return rate > 0 ? Math.min(FIGHT_CAP, EFFICIENCY / rate) : FIGHT_CAP;
}

/** Seconds ahead the next wave is assumed to come (for the deep's fury). */
const LOOK_AHEAD = 25;

/** The fury multiplier on the hit points of enemies emerging `ahead` seconds from now. */
function furyAt(world: World, ahead: number): number {
  const minutes = (world.step / STEPS_PER_SECOND + ahead) / 60;
  return 1 + FURY * Math.max(0, minutes - FURY_AFTER);
}

/** Tiles an emerging enemy walks: the faces enemies may burrow out of, nearest first. */
let faceDistances = new Float64Array(0);
let faceCount = 0;

/**
 * Collects the flow distances (tiles) of the stone faces enemies emerge
 * from, as World.findFaces picks them: at least EMERGE_MIN_DISTANCE, or
 * else the farthest ones.
 */
function collectFaces(world: World): void {
  const { width, height, kind } = world.map;
  const distance = world.flow.distance;
  if (faceDistances.length < width * height) faceDistances = new Float64Array(width * height);
  let count = 0;
  let farthest = -1;
  for (let pass = 0; pass < 2; pass++) {
    const min = pass === 0 ? EMERGE_MIN_DISTANCE : farthest;
    count = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        const di = distance[i] ?? UNREACHABLE;
        if (kind[i] !== Tile.Floor || di === UNREACHABLE) continue;
        for (let d = 0; d < 4; d++) {
          const k = kind[i + (FACE_DX[d] ?? 0) + (FACE_DY[d] ?? 0) * width];
          if (k === Tile.Floor || k === Tile.Bedrock || k === Tile.Vault || k === Tile.Heartstone) continue;
          if (di > farthest) farthest = di;
          if (di >= min) faceDistances[count++] = di / 10;
        }
      }
    }
    if (count > 0 || farthest < 0) break;
  }
  faceCount = count;
  faceDistances.subarray(0, count).sort();
}

/** Where the k-th of a wave's enemies emerges, spread over the faces like the dice would. */
function emergeDistance(k: number): number {
  if (faceCount === 0) return EMERGE_MIN_DISTANCE / 10;
  const f = (k * 0.6180339887 + 0.5) % 1;
  return faceDistances[Math.floor(f * faceCount)] ?? 0;
}

let modelled = 0;

function addEnemy(world: World, reach: number, distance: number, kind: number, hp: number, delay: number): void {
  if (modelled >= MAX_MODELLED) return;
  const { mods } = world;
  const k = ENEMY_KINDS[kind];
  const speed = k?.speed ?? 1;
  const slowed = mods.tarSlow > 0 ? Math.min(distance, TAR_REACH) * (1 / (speed * (1 - mods.tarSlow)) - 1 / speed) : 0;
  const n = modelled++;
  enterAt[n] = delay + Math.max(0, distance - reach) / speed;
  // The first blow lands a second after reaching the camp.
  strikeAt[n] = delay + Math.max(0, distance - ATTACK_REACH) / speed + slowed + 1;
  hpOf[n] = hp;
  const blow = k?.damage ?? 0;
  damageOf[n] = campBlow(blow, mods);
}

/** Adds `count` enemies of wave `wave` emerging from now on with hit points scaled by `hpScale`. */
function addWave(world: World, reach: number, wave: number, count: number, hpScale: number): void {
  const beetles = wave >= 2 ? Math.min(0.5, 0.1 * wave) : 0;
  const goblinHp = Math.round((ENEMY_KINDS[0]?.hp ?? 1) * hpScale);
  const beetleHp = Math.round((ENEMY_KINDS[1]?.hp ?? 1) * hpScale);
  // Beetles spread evenly through the wave, as the dice would on average.
  let beetleDebt = 0.5;
  for (let k = 0; k < count && modelled < MAX_MODELLED; k++) {
    beetleDebt += beetles;
    const beetle = beetleDebt >= 1;
    if (beetle) beetleDebt -= 1;
    addEnemy(world, reach, emergeDistance(k), beetle ? 1 : 0, beetle ? beetleHp : goblinHp, k * EMERGE_SECONDS);
  }
}

/** Plays the queued enemies against the defence; returns the camp damage. */
function fight(world: World): number {
  const n = modelled;
  sortByEntry(n);
  const d = defence(world);
  let free = 0;
  let damage = 0;
  let last = 0;
  for (let k = 0; k < n; k++) {
    const dies = Math.max(free, enterAt[k] ?? 0) + killSeconds(d, hpOf[k] ?? 0);
    free = dies;
    const striking = dies - (strikeAt[k] ?? 0);
    if (striking > 0) damage += (Math.floor(striking) + 1) * (damageOf[k] ?? 0);
    last = Math.max(last, dies);
  }
  // Regeneration works against it over the length of the fight.
  return Math.max(0, damage - world.mods.campRegen * last);
}

/** The expected camp damage of the fight going on now (enemies about and still to emerge), and of the next wave on its own. */
export interface Foresight {
  now: number;
  next: number;
}

/**
 * Camp hit points the fight going on now is expected to cost, and what
 * the next wave would cost on its own. (The deep's wake after the
 * Heartstone is left out: it has its own alarm, and the carrier is on the
 * way home by then.)
 */
export function foresee(world: World, out: Foresight = { now: 0, next: 0 }): Foresight {
  const { enemies, flow, mods } = world;
  const reach = Math.max(ballistaRange(mods), world.guardsNow() > 0 ? GUARD_RANGE + mods.guardRange : 0);
  collectFaces(world);
  modelled = 0;
  for (let i = 0; i < enemies.count; i++) {
    const d = flow.at(Math.floor(enemies.x[i] ?? 0), Math.floor(enemies.y[i] ?? 0));
    // Under dig orders, the unreachable sleep in their lairs: not part of any fight yet.
    if (d === UNREACHABLE && world.orders) continue;
    addEnemy(world, reach, d === UNREACHABLE ? emergeDistance(i) : d / 10, enemies.kind[i] ?? 0, enemies.hp[i] ?? 0, 0);
  }
  addWave(world, reach, world.wave, world.emerging, world.enemyHp * furyAt(world, 0));
  out.now = fight(world);
  modelled = 0;
  // No waves come under dig orders.
  if (!world.orders) addWave(world, reach, world.wave + 1, world.scaledWave(world.wave + 1), world.enemyHp * furyAt(world, LOOK_AHEAD));
  out.next = fight(world);
  return out;
}

/** Insertion sort of the modelled enemies by when they come into reach (small n, no allocation). */
function sortByEntry(n: number): void {
  for (let i = 1; i < n; i++) {
    const e = enterAt[i] ?? 0;
    const s = strikeAt[i] ?? 0;
    const h = hpOf[i] ?? 0;
    const d = damageOf[i] ?? 0;
    let j = i - 1;
    while (j >= 0 && (enterAt[j] ?? 0) > e) {
      enterAt[j + 1] = enterAt[j] ?? 0;
      strikeAt[j + 1] = strikeAt[j] ?? 0;
      hpOf[j + 1] = hpOf[j] ?? 0;
      damageOf[j + 1] = damageOf[j] ?? 0;
      j--;
    }
    enterAt[j + 1] = e;
    strikeAt[j + 1] = s;
    hpOf[j + 1] = h;
    damageOf[j + 1] = d;
  }
}

/** The omen for a ratio of expected camp damage to the camp's hit points. */
export function omenOf(ratio: number): Omen {
  return ratio >= GRIM_AT ? Omen.Grim : ratio >= UNEASY_AT ? Omen.Uneasy : Omen.Calm;
}

/** Checks a second apart for which the omen must hold before it counts (no flicker). */
export const OMEN_HOLD = 5;
/** Least seconds between two grim warnings. */
export const WARN_COOLDOWN = 30;

/**
 * Follows the omen once a second, steadied (it only rises when it held
 * for OMEN_HOLD checks) and says when to sound the alarm: when it turns
 * grim, and once more when a wave starts while it is grim.
 */
export class Foreboding {
  omen: Omen = Omen.Calm;
  /** The last OMEN_HOLD ratios seen (a ring). */
  private readonly recent = new Float64Array(OMEN_HOLD);
  private seen = 0;
  private lastWarn = Number.NEGATIVE_INFINITY;
  private lastWave = 0;
  private readonly sight: Foresight = { now: 0, next: 0 };
  /** Expected damage of the fight now and the next wave, as a share of the camp's hit points. */
  ratio = 0;

  readonly grimAt: number;
  readonly uneasyAt: number;

  constructor(grimAt = GRIM_AT, uneasyAt = UNEASY_AT) {
    this.grimAt = grimAt;
    this.uneasyAt = uneasyAt;
  }

  private level(ratio: number): Omen {
    return ratio >= this.grimAt ? Omen.Grim : ratio >= this.uneasyAt ? Omen.Uneasy : Omen.Calm;
  }

  /** Call once a second of mission time; returns "grim" when the alarm should sound, "wave" when a wave starts under a grim omen. */
  update(world: World): "grim" | "wave" | undefined {
    foresee(world, this.sight);
    this.ratio = world.campHp > 0 ? (this.sight.now + this.sight.next) / world.campHp : Number.POSITIVE_INFINITY;
    this.recent[this.seen % OMEN_HOLD] = this.ratio;
    this.seen++;
    let held = Number.POSITIVE_INFINITY;
    for (let k = 0; k < Math.min(this.seen, OMEN_HOLD); k++) held = Math.min(held, this.recent[k] ?? 0);
    const before = this.omen;
    const now = this.level(this.ratio);
    // Rise only on a ratio that held; fall when the latest one is lower,
    // but a grim omen stays until the ratio sinks below uneasy (no flicker).
    if (this.level(held) > before) this.omen = this.level(held);
    else if (now < before && !(before === Omen.Grim && now === Omen.Uneasy)) this.omen = now;
    const seconds = world.step / STEPS_PER_SECOND;
    const waveStarted = world.wave > this.lastWave;
    this.lastWave = world.wave;
    // Once the Heartstone is on its way home, the deep's wake has sounded its own alarm.
    if (world.heartCarrier >= 0) return undefined;
    if (this.omen === Omen.Grim && before !== Omen.Grim && seconds - this.lastWarn >= WARN_COOLDOWN) {
      this.lastWarn = seconds;
      return "grim";
    }
    if (this.omen === Omen.Grim && waveStarted) return "wave";
    return undefined;
  }
}
