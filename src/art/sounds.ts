// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Every sound of the game as a recipe for our synthesizer: struck stone and
// metal, wood, horns, bells, noise for grit and air, and a cave reverb.
// Times are in seconds, frequencies in Hz. Each sound is finished to the
// same peak; `volume` sets how loud it plays in the mix.

import type { SoundSpec } from "../engine/audio.ts";
import { note, type Synth } from "../engine/synth.ts";
import { renderMusic } from "./music.ts";

type Partials = readonly (readonly [number, number, number])[];

/** Hard wood: a few low partials that die fast. */
const WOOD: Partials = [[1, 1, 0.035], [2.31, 0.5, 0.02], [4.12, 0.25, 0.012]];
/** Stone: dull and short. */
const STONE: Partials = [[1, 1, 0.02], [1.73, 0.6, 0.015], [2.9, 0.35, 0.01], [4.6, 0.2, 0.006]];

/** Metal bar (free-free beam ratios), ringing `ring` seconds. */
function metal(ring: number): Partials {
  return [[1, 1, ring], [2.76, 0.6, ring * 0.7], [5.4, 0.35, ring * 0.45], [8.93, 0.2, ring * 0.3]];
}

/** A small bell or chime. */
function chime(ring: number): Partials {
  return [[1, 1, ring], [2.01, 0.35, ring * 0.6], [3.03, 0.15, ring * 0.4], [4.17, 0.08, ring * 0.25]];
}

/** A big bell: hum, prime, minor third, fifth and nominal. */
function bell(ring: number): Partials {
  return [[0.5, 0.6, ring * 1.4], [1, 1, ring], [1.19, 0.45, ring * 0.8], [1.5, 0.3, ring * 0.6], [2, 0.45, ring * 0.5], [2.52, 0.2, ring * 0.35], [3, 0.15, ring * 0.3]];
}

/** Filtered noise as one part, mixed in at `at`. */
function noise(
  s: Synth,
  out: Float32Array,
  at: number,
  dur: number,
  shape: { type?: "lowpass" | "highpass" | "bandpass"; freq: number; q?: number; to?: number; gain?: number; attack?: number; decay?: number; color?: "white" | "pink" | "brown" },
): void {
  const part = s.noise(s.buffer(dur), { dur, attack: shape.attack ?? 0.001, color: shape.color ?? "white", ...(shape.decay !== undefined ? { decay: shape.decay } : {}) });
  s.filter(part, shape.type ?? "bandpass", shape.freq, shape.q ?? 1, shape.to);
  s.mix(out, part, shape.gain ?? 1, at);
}

/** Struck object, with a little noise for the moment of the strike. */
function strike(s: Synth, out: Float32Array, at: number, freq: number, partials: Partials, gain = 1, dur = 0.4): void {
  s.modal(out, { at, dur, freq, partials, gain });
  noise(s, out, at, 0.012, { freq: Math.min(freq * 3, 9000), q: 0.8, gain: gain * 0.6, decay: 0.003 });
}

/** A dull thud: a sine dropping in pitch. */
function thud(s: Synth, out: Float32Array, at: number, freq: number, gain = 1, decay = 0.06): void {
  s.tone(out, { at, dur: decay * 6, freq, to: freq * 0.5, decay, gain });
}

/** A horn: two slightly detuned saws through a lowpass that opens as it is blown. */
function horn(s: Synth, out: Float32Array, at: number, dur: number, freq: number, gain = 1, to?: number): void {
  const part = s.buffer(dur);
  const voice = { dur, attack: 0.06, release: Math.min(0.2, dur / 3), wave: "saw" as const, vibrato: [5, 0.006] as const, ...(to ? { to } : {}) };
  s.tone(part, { ...voice, freq, gain: 0.5 });
  s.tone(part, { ...voice, freq: freq * 1.006, gain: 0.5, ...(to ? { to: to * 1.006 } : {}) });
  s.filter(part, "lowpass", freq * 2, 1.2, freq * 7);
  s.drive(part, 1.5);
  s.mix(out, part, gain, at);
}

/** A war drum: a deep pitch drop and a slap of noise. */
function drum(s: Synth, out: Float32Array, at: number, gain = 1): void {
  // Driven, so its overtones carry on small phone speakers too.
  const body = s.tone(s.buffer(0.5), { dur: 0.5, freq: 85, to: 45, decay: 0.12 });
  s.mix(out, s.drive(body, 3), gain, at);
  noise(s, out, at, 0.1, { type: "lowpass", freq: 600, gain: gain * 0.7, decay: 0.03 });
}

/**
 * A creak: friction makes a stick-slip train of tiny clicks (rope on a
 * pulley, a beam, rock under load), sounded through the body's resonances.
 * `rate` is clicks per second at the start and `to` at the end.
 */
function creak(s: Synth, out: Float32Array, at: number, dur: number, rate: number, to: number, body: readonly number[], gain = 1): void {
  const part = s.buffer(dur);
  let t = 0;
  while (t < dur) {
    const k = Math.floor(t * s.rate);
    const swell = Math.sin((Math.PI * t) / dur);
    part[k] = (part[k] ?? 0) + swell * (0.6 + s.rng.next() * 0.4);
    t += 1 / (rate * Math.pow(to / rate, t / dur)) * (0.85 + s.rng.next() * 0.3);
  }
  const voiced = s.buffer(dur);
  for (const freq of body) s.mix(voiced, s.filter(part.slice(), "bandpass", freq, 6));
  s.mix(out, voiced, gain * 4, at);
}

/** A creature's cry: a saw voice shaped into a vowel that glides from "ee" to "ah". */
function cry(s: Synth, out: Float32Array, at: number, dur: number, freq: number, to: number, gain = 1): void {
  const voice = s.tone(s.buffer(dur), { dur, freq, to, wave: "saw", vibrato: [7, 0.03], attack: 0.015, decay: dur * 0.5, release: 0.05 });
  const high = s.filter(voice.slice(), "bandpass", 2600, 4, 1300);
  s.filter(voice, "bandpass", 380, 3, 850);
  s.mix(voice, high, 0.9);
  s.mix(out, s.drive(s.finish(voice, 1, true), 1.8), gain, at);
}

function make(seconds: number, s: Synth, draw: (out: Float32Array) => void, peak = 0.9): Float32Array {
  const out = s.buffer(seconds);
  draw(out);
  return s.finish(out, peak);
}

const SOUNDS = {
  // ---- Menus and buttons ----

  /** A button pressed: a small stone tap. */
  "ui.tap": {
    volume: 0.45,
    priority: 3,
    cooldown: 40,
    pitch: 0.03,
    render: (s) => make(0.12, s, (out) => strike(s, out, 0, 1100, STONE, 1, 0.12)),
  },
  /** A stone tablet slides open. */
  "ui.open": {
    volume: 0.4,
    priority: 3,
    cooldown: 80,
    render: (s) =>
      make(0.32, s, (out) => {
        noise(s, out, 0, 0.26, { freq: 500, to: 900, q: 1.5, attack: 0.08, decay: 0.12, color: "pink", gain: 1.5 });
        strike(s, out, 0.22, 240, STONE, 0.8, 0.1);
      }),
  },
  /** ...and slides shut. */
  "ui.close": {
    volume: 0.35,
    priority: 3,
    cooldown: 80,
    render: (s) =>
      make(0.26, s, (out) => {
        noise(s, out, 0, 0.18, { freq: 800, to: 450, q: 1.5, attack: 0.04, decay: 0.08, color: "pink", gain: 1.5 });
        strike(s, out, 0.15, 200, STONE, 0.9, 0.1);
      }),
  },
  /** A switch turned on: two notes up. */
  "ui.on": {
    volume: 0.35,
    priority: 3,
    render: (s) =>
      make(0.25, s, (out) => {
        strike(s, out, 0, note(3), chime(0.06), 0.8, 0.12);
        strike(s, out, 0.07, note(10), chime(0.08), 1, 0.15);
      }),
  },
  /** ...and off: two notes down. */
  "ui.off": {
    volume: 0.35,
    priority: 3,
    render: (s) =>
      make(0.25, s, (out) => {
        strike(s, out, 0, note(10), chime(0.06), 0.8, 0.12);
        strike(s, out, 0.07, note(3), chime(0.08), 1, 0.15);
      }),
  },
  /** Not possible (yet): a dull double knock. */
  "ui.denied": {
    volume: 0.45,
    priority: 3,
    cooldown: 150,
    render: (s) =>
      make(0.3, s, (out) => {
        thud(s, out, 0, 140, 1, 0.03);
        thud(s, out, 0.1, 120, 1, 0.04);
        noise(s, out, 0, 0.03, { type: "lowpass", freq: 900, gain: 0.4, decay: 0.008 });
        noise(s, out, 0.1, 0.03, { type: "lowpass", freq: 800, gain: 0.4, decay: 0.008 });
      }),
  },

  // ---- The town ----

  /** Building or upgrading: hammer blows on timber, then a beam settles. */
  "town.build": {
    volume: 0.6,
    priority: 3,
    duck: 0.3,
    render: (s) =>
      make(1.0, s, (out) => {
        for (const [k, at] of [0, 0.2, 0.4].entries()) {
          strike(s, out, at, 310 - k * 10, WOOD, 1, 0.2);
          strike(s, out, at, 2400, metal(0.02), 0.25, 0.08);
        }
        noise(s, out, 0.62, 0.3, { freq: 300, q: 2, attack: 0.05, decay: 0.1, color: "brown", gain: 2 });
        thud(s, out, 0.7, 110, 1, 0.08);
        s.reverb(out, 0.15, 0.6, 0.6);
      }),
  },
  /** Smelting: the furnace roars, glowing steel hisses in water, and rings on the anvil. */
  "town.smelt": {
    volume: 0.55,
    priority: 3,
    duck: 0.3,
    render: (s) =>
      make(1.9, s, (out) => {
        noise(s, out, 0, 0.6, { freq: 250, to: 1200, q: 0.7, attack: 0.15, decay: 0.25, color: "pink", gain: 1.6 });
        noise(s, out, 0.45, 0.6, { type: "highpass", freq: 3500, attack: 0.01, decay: 0.2, gain: 0.5 });
        strike(s, out, 0.75, 820, metal(0.35), 0.9, 0.65);
        s.reverb(out, 0.12, 0.6, 0.6);
      }),
  },
  /** A rune is carved: rising chimes and a glimmer. */
  "town.inscribe": {
    volume: 0.5,
    priority: 3,
    duck: 0.5,
    render: (s) =>
      make(2.0, s, (out) => {
        strike(s, out, 0, 260, STONE, 0.6, 0.1);
        [0, 3, 7, 10, 15].forEach((semitones, k) => s.modal(out, { at: 0.1 + k * 0.11, dur: 1.2, freq: note(semitones), partials: chime(0.4), gain: 0.6 }));
        noise(s, out, 0.1, 1.2, { type: "highpass", freq: 6000, attack: 0.4, decay: 0.3, gain: 0.15 });
        s.reverb(out, 0.45, 1.8, 1.2);
      }),
  },
  /** A rune taken along or left behind: a stone set down, and a faint ring. */
  "town.rune": {
    volume: 0.45,
    priority: 3,
    render: (s) =>
      make(0.7, s, (out) => {
        strike(s, out, 0, 300, STONE, 1, 0.1);
        s.modal(out, { at: 0.03, dur: 0.6, freq: note(7), partials: chime(0.25), gain: 0.35 });
        s.reverb(out, 0.3, 1, 1);
      }),
  },
  /** Into the mine: the lift's rope creaks and the air rushes up. */
  "town.descend": {
    volume: 0.55,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(1.3, s, (out) => {
        creak(s, out, 0, 0.4, 70, 40, [520, 1150, 2300], 0.5);
        noise(s, out, 0.1, 1.1, { freq: 1400, to: 180, q: 1.4, attack: 0.25, decay: 0.35, color: "pink", gain: 1.6 });
        thud(s, out, 0.95, 80, 0.6, 0.1);
        s.reverb(out, 0.35, 1.2, 1);
      }),
  },

  // ---- Mining ----

  /** A pickaxe strikes rock: a tink of iron and a crunch. */
  "mine.pick": {
    volume: 0.22,
    priority: 0,
    cooldown: 45,
    max: 4,
    pitch: 0.06,
    variants: 4,
    render: (s, v) =>
      make(0.18, s, (out) => {
        s.modal(out, { dur: 0.15, freq: 2100 + v * 170, partials: metal(0.025), gain: 0.7 });
        noise(s, out, 0, 0.06, { freq: 1600 + v * 200, q: 0.9, decay: 0.018, gain: 1.4 });
        thud(s, out, 0, 180, 0.4, 0.015);
      }),
  },
  /** A rock gives way and crumbles. */
  "mine.break": {
    volume: 0.4,
    priority: 1,
    cooldown: 60,
    max: 3,
    pitch: 0.05,
    variants: 3,
    render: (s) =>
      make(0.5, s, (out) => {
        thud(s, out, 0, 95, 1, 0.07);
        for (let k = 0; k < 11; k++) {
          const at = 0.01 + s.rng.next() * 0.33 * (k / 11);
          noise(s, out, at, 0.04, { freq: 500 + s.rng.next() * 1800, q: 2, decay: 0.008, gain: 0.9 - k * 0.05 });
        }
        s.reverb(out, 0.15, 0.6, 0.6);
      }),
  },
  /** Gold or gems come loose: a glint. */
  "mine.glint": {
    volume: 0.3,
    priority: 1,
    cooldown: 120,
    max: 2,
    pitch: 0.04,
    variants: 2,
    render: (s, v) =>
      make(0.9, s, (out) => {
        const scale = v === 0 ? [19, 24, 31] : [22, 26, 34];
        scale.forEach((semitones, k) => s.modal(out, { at: k * 0.06, dur: 0.6, freq: note(semitones), partials: chime(0.15), gain: 0.6 }));
        s.reverb(out, 0.4, 1.2, 0.8);
      }),
  },
  /** A sealed vault breaks open: stone grinds, and old magic swells out. */
  "mine.vault": {
    volume: 0.65,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(3.3, s, (out) => {
        noise(s, out, 0, 0.6, { freq: 220, q: 2, attack: 0.05, decay: 0.3, color: "brown", gain: 3 });
        thud(s, out, 0.5, 70, 1, 0.12);
        for (const semitones of [-9, -2, 3, 7]) s.tone(out, { at: 0.5, dur: 2, freq: note(semitones), attack: 0.5, decay: 0.8, gain: 0.25, vibrato: [4, 0.004] });
        noise(s, out, 0.5, 1.6, { type: "highpass", freq: 5000, attack: 0.5, decay: 0.5, gain: 0.15 });
        s.reverb(out, 0.5, 2.2, 1.3);
      }),
  },
  /** A dwarf drops a full sack at the camp: a thump and a clink of coin. */
  "camp.deposit": {
    volume: 0.4,
    priority: 1,
    cooldown: 90,
    max: 2,
    pitch: 0.05,
    variants: 2,
    render: (s, v) =>
      make(0.45, s, (out) => {
        thud(s, out, 0, 130, 1, 0.05);
        noise(s, out, 0, 0.12, { type: "lowpass", freq: 500, decay: 0.03, color: "pink", gain: 1.2 });
        strike(s, out, 0.07, 2900 + v * 300, metal(0.05), 0.35, 0.2);
        strike(s, out, 0.13, 3300 - v * 200, metal(0.05), 0.25, 0.2);
      }),
  },

  // ---- Fighting ----

  /** The ballista: a heavy string twangs, wood knocks, the bolt hisses off. */
  "def.shot": {
    volume: 0.4,
    priority: 1,
    cooldown: 40,
    max: 3,
    pitch: 0.04,
    variants: 2,
    render: (s) =>
      make(0.4, s, (out) => {
        // The heavy bowstring, plucked hard and damped fast.
        const string = s.pluck(s.buffer(0.35), { dur: 0.35, freq: 98, damp: 1, bright: 0.5, decay: 0.08 });
        s.mix(out, s.filter(string, "lowpass", 1100, 1.2, 500), 2.2);
        strike(s, out, 0, 260, WOOD, 0.8, 0.15);
        noise(s, out, 0.02, 0.18, { freq: 3000, to: 1500, q: 1, attack: 0.02, decay: 0.05, gain: 0.5 });
      }),
  },
  /** A bolt strikes home. */
  "def.hit": {
    volume: 0.35,
    priority: 1,
    cooldown: 50,
    max: 3,
    pitch: 0.08,
    variants: 2,
    render: (s) =>
      make(0.2, s, (out) => {
        thud(s, out, 0, 170, 1, 0.025);
        noise(s, out, 0, 0.06, { type: "lowpass", freq: 1100, decay: 0.012, gain: 1 });
      }),
  },
  /** A goblin falls with a squeal. */
  "enemy.goblin": {
    volume: 0.35,
    priority: 2,
    cooldown: 70,
    max: 3,
    pitch: 0.1,
    variants: 3,
    render: (s, v) =>
      make(0.4, s, (out) => {
        cry(s, out, 0, 0.3, 560 + v * 70, 260 + v * 20);
        thud(s, out, 0.16, 140, 0.5, 0.03);
      }),
  },
  /** A beetle's shell cracks. */
  "enemy.beetle": {
    volume: 0.4,
    priority: 2,
    cooldown: 70,
    max: 3,
    pitch: 0.08,
    variants: 2,
    render: (s) =>
      make(0.35, s, (out) => {
        for (let k = 0; k < 6; k++) {
          const at = k * 0.018 + s.rng.next() * 0.01;
          noise(s, out, at, 0.02, { type: "highpass", freq: 1800 + s.rng.next() * 2500, decay: 0.004, gain: 1 - k * 0.1 });
        }
        strike(s, out, 0, 620, STONE, 0.6, 0.1);
        noise(s, out, 0.08, 0.22, { type: "highpass", freq: 4000, attack: 0.01, decay: 0.06, gain: 0.25 });
      }),
  },
  /** Something comes out of the dark: a low growl or a skitter. */
  "enemy.emerge": {
    volume: 0.22,
    priority: 0,
    cooldown: 350,
    max: 2,
    pitch: 0.12,
    variants: 3,
    render: (s, v) =>
      make(1.3, s, (out) => {
        const growl = s.tone(s.buffer(0.5), { dur: 0.5, freq: 62 + v * 9, to: 52, wave: "saw", vibrato: [17, 0.06], attack: 0.08, decay: 0.25, gain: 1 });
        s.filter(growl, "lowpass", 500, 3);
        s.drive(growl, 2.5);
        s.mix(out, growl);
        s.reverb(out, 0.4, 1.2, 1.1);
      }),
  },
  /** A lurker dies: a dry, rattling hiss. */
  "enemy.lurker": {
    volume: 0.35,
    priority: 2,
    cooldown: 70,
    max: 3,
    pitch: 0.1,
    variants: 2,
    render: (s) =>
      make(0.45, s, (out) => {
        noise(s, out, 0, 0.3, { type: "highpass", freq: 3200, attack: 0.005, decay: 0.1, gain: 0.8 });
        for (let k = 0; k < 8; k++) noise(s, out, 0.02 + k * 0.03, 0.015, { type: "bandpass", freq: 2200 + s.rng.next() * 1800, q: 4, decay: 0.004, gain: 0.7 });
        thud(s, out, 0.2, 160, 0.3, 0.02);
      }),
  },
  /** A sapper's keg goes off against the camp. */
  "enemy.sapper": {
    volume: 0.7,
    priority: 3,
    cooldown: 150,
    max: 2,
    pitch: 0.08,
    variants: 2,
    render: (s) =>
      make(1.4, s, (out) => {
        const boom = s.tone(s.buffer(0.8), { dur: 0.8, freq: 90, to: 35, decay: 0.22 });
        s.mix(out, s.drive(boom, 5), 1, 0);
        noise(s, out, 0, 0.9, { type: "lowpass", freq: 2400, to: 300, attack: 0.002, decay: 0.25, color: "brown", gain: 3 });
        for (let k = 0; k < 5; k++) strike(s, out, 0.15 + s.rng.next() * 0.5, 180 + s.rng.next() * 120, WOOD, 0.4, 0.15);
        s.reverb(out, 0.35, 1.5, 1.2);
      }),
  },
  /** A cutpurse snatches a bag: coins spilling and a snicker. */
  "enemy.stolen": {
    volume: 0.5,
    priority: 3,
    cooldown: 200,
    max: 2,
    pitch: 0.06,
    variants: 2,
    render: (s, v) =>
      make(0.9, s, (out) => {
        for (let k = 0; k < 6; k++) strike(s, out, k * 0.05 + s.rng.next() * 0.02, 2400 + s.rng.next() * 900, chime(0.12), 0.35, 0.25);
        cry(s, out, 0.3, 0.12, 820 + v * 60, 700, 0.6);
        cry(s, out, 0.45, 0.12, 860 + v * 60, 720, 0.5);
      }),
  },
  /** A dwarf is hurt: a gruff grunt. */
  "dwarf.hurt": {
    volume: 0.4,
    priority: 2,
    cooldown: 180,
    max: 2,
    pitch: 0.1,
    variants: 3,
    render: (s, v) =>
      make(0.35, s, (out) => {
        cry(s, out, 0, 0.18, 190 + v * 20, 140, 1);
        thud(s, out, 0, 120, 0.4, 0.03);
      }),
  },
  /** A dwarf falls for good: a low horn sinking, and the deep's silence after. */
  "dwarf.fell": {
    volume: 0.7,
    priority: 4,
    duck: 0.5,
    cooldown: 400,
    max: 1,
    render: (s) =>
      make(3.2, s, (out) => {
        horn(s, out, 0, 1.6, note(-22), 0.7, note(-26));
        horn(s, out, 0, 1.6, note(-34), 0.4, note(-38));
        drum(s, out, 0, 0.6);
        s.reverb(out, 0.5, 2.2, 1.6);
      }),
  },
  /** A spore pocket bursts: a wet pop and a long hiss of spores. */
  "hazard.spore": {
    volume: 0.55,
    priority: 3,
    cooldown: 200,
    max: 2,
    pitch: 0.08,
    variants: 2,
    render: (s) =>
      make(1.4, s, (out) => {
        thud(s, out, 0, 220, 1, 0.03);
        noise(s, out, 0, 0.05, { type: "lowpass", freq: 900, decay: 0.015, gain: 1.2 });
        noise(s, out, 0.03, 1.2, { type: "bandpass", freq: 5200, q: 0.8, to: 2600, attack: 0.05, decay: 0.4, color: "pink", gain: 0.9 });
        s.reverb(out, 0.3, 1.2, 1.1);
      }),
  },
  /** A spring breaks: a gush, then water running. */
  "hazard.flood": {
    volume: 0.5,
    priority: 3,
    cooldown: 300,
    max: 1,
    render: (s) =>
      make(2.6, s, (out) => {
        noise(s, out, 0, 2.4, { type: "lowpass", freq: 700, to: 1800, attack: 0.08, decay: 0.9, color: "pink", gain: 2 });
        noise(s, out, 0, 2.2, { type: "bandpass", freq: 2400, q: 1.5, attack: 0.3, decay: 0.8, gain: 0.5 });
        for (let k = 0; k < 10; k++) strike(s, out, 0.3 + s.rng.next() * 1.9, 900 + s.rng.next() * 900, chime(0.05), 0.25, 0.12);
        s.reverb(out, 0.4, 1.6, 1.3);
      }),
  },
  /** A tunnel caves in: a long rumble and falling stones. */
  "hazard.caveIn": {
    volume: 0.7,
    priority: 3,
    duck: 0.5,
    cooldown: 400,
    max: 1,
    render: (s) =>
      make(3, s, (out) => {
        noise(s, out, 0, 2.4, { type: "lowpass", freq: 260, to: 120, attack: 0.2, decay: 0.9, color: "brown", gain: 4 });
        for (let k = 0; k < 16; k++) thud(s, out, 0.1 + s.rng.next() * 2, 90 + s.rng.next() * 160, 0.4 + s.rng.next() * 0.4, 0.05);
        for (let k = 0; k < 8; k++) strike(s, out, 0.4 + s.rng.next() * 2, 500 + s.rng.next() * 400, STONE, 0.35, 0.1);
        s.reverb(out, 0.45, 2, 1.5);
      }),
  },
  /** An enemy batters the camp's timbers. */
  "camp.hit": {
    volume: 0.45,
    priority: 2,
    cooldown: 140,
    max: 2,
    pitch: 0.08,
    variants: 3,
    render: (s, v) =>
      make(0.35, s, (out) => {
        strike(s, out, 0, 170 + v * 15, WOOD, 1, 0.25);
        noise(s, out, 0, 0.1, { freq: 1100, q: 1.2, decay: 0.02, gain: 1.2 });
        s.drive(out, 1.8);
      }),
  },
  /** The camp rises again: a horn blast through a gust of wind. */
  "camp.secondWind": {
    volume: 0.6,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(2.3, s, (out) => {
        noise(s, out, 0, 1.2, { freq: 300, to: 2000, q: 0.8, attack: 0.3, decay: 0.4, color: "pink", gain: 1.2 });
        horn(s, out, 0.2, 1.2, note(-21), 0.8, note(-14));
        s.reverb(out, 0.35, 1.6, 1.2);
      }),
  },

  // ---- The player's actions in the dive ----

  /** A blasting charge: a hiss of fuse, a deep boom and rubble raining down. */
  "act.blast": {
    volume: 0.8,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(2.4, s, (out) => {
        noise(s, out, 0, 0.35, { type: "bandpass", freq: 3500, q: 2, attack: 0.02, decay: 0.3, color: "white", gain: 0.25 });
        const boom = s.tone(s.buffer(1.2), { dur: 1.2, freq: 70, to: 28, decay: 0.35 });
        s.mix(out, s.drive(boom, 4), 1, 0.35);
        noise(s, out, 0.35, 1.6, { type: "lowpass", freq: 1800, to: 200, attack: 0.003, decay: 0.5, color: "brown", gain: 3 });
        for (let k = 0; k < 9; k++) thud(s, out, 0.55 + s.rng.next() * 1.2, 120 + s.rng.next() * 140, 0.5, 0.04);
        s.reverb(out, 0.4, 2, 1.4);
      }),
  },
  /** The rally horn: a great dwarven horn, two long calls, a fifth apart. */
  "act.rally": {
    volume: 0.75,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(3.9, s, (out) => {
        horn(s, out, 0, 1.1, note(-17), 0.8);
        horn(s, out, 0, 1.1, note(-29), 0.45);
        horn(s, out, 1.2, 1.4, note(-10), 0.8, note(-11));
        horn(s, out, 1.2, 1.4, note(-22), 0.45, note(-23));
        s.reverb(out, 0.45, 2, 1.5);
      }),
  },
  /** Something bought for the camp: coins counted out and a hammer on timber. */
  "act.buy": {
    volume: 0.55,
    priority: 2,
    cooldown: 300,
    render: (s) =>
      make(1.2, s, (out) => {
        for (let k = 0; k < 5; k++) strike(s, out, k * 0.07, 2800 + s.rng.next() * 900, metal(0.05), 0.3, 0.2);
        strike(s, out, 0.45, 160, WOOD, 1, 0.3);
        strike(s, out, 0.7, 170, WOOD, 0.9, 0.3);
        s.reverb(out, 0.25, 1, 1.2);
      }),
  },

  // ---- The mission's big moments ----

  /** A wave comes: war drums and a goblin horn. */
  "mission.wave": {
    volume: 0.7,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(2.9, s, (out) => {
        drum(s, out, 0, 1);
        drum(s, out, 0.3, 0.8);
        drum(s, out, 0.6, 1);
        horn(s, out, 0.85, 0.5, note(-22), 0.55, note(-23));
        horn(s, out, 1.3, 0.8, note(-23), 0.55, note(-26));
        s.reverb(out, 0.35, 1.8, 1.4);
      }),
  },
  /**
   * A grim omen: the camp will not hold what is coming. Slow heartbeats
   * deep below, the rock groaning, and a low horn swelling a tritone apart:
   * unlike the wave's quick drums, it means "too much".
   */
  "mission.omen": {
    volume: 0.75,
    priority: 3,
    cooldown: 20000,
    duck: 0.7,
    render: (s) =>
      make(3.6, s, (out) => {
        noise(s, out, 0, 2.6, { type: "lowpass", freq: 90, to: 220, q: 0.9, attack: 0.6, decay: 0.8, color: "brown", gain: 2.2 });
        for (const at of [0, 0.32, 1.1, 1.42]) {
          const beat = s.tone(s.buffer(0.45), { dur: 0.45, freq: 62, to: 38, decay: 0.14 });
          s.mix(out, s.drive(beat, 2.5), at % 1.1 === 0 ? 1 : 0.7, at);
        }
        horn(s, out, 0.5, 1.9, note(-26), 0.5, note(-27));
        horn(s, out, 0.7, 1.7, note(-20), 0.35, note(-21));
        s.reverb(out, 0.4, 2.2, 1.5);
      }),
  },
  /** The danger meter reaches a new tier: a deep bell tolls. */
  "mission.tier": {
    volume: 0.55,
    priority: 3,
    duck: 0.4,
    render: (s) =>
      make(2.5, s, (out) => {
        strike(s, out, 0, 196, bell(0.8), 1, 2.4);
        noise(s, out, 0, 1.2, { type: "lowpass", freq: 120, attack: 0.1, decay: 0.4, color: "brown", gain: 1.5 });
        s.reverb(out, 0.4, 2.2, 1.4);
      }),
  },
  /** A level-up: bright chimes climb. */
  "mission.levelUp": {
    volume: 0.5,
    priority: 3,
    duck: 0.4,
    render: (s) =>
      make(1.4, s, (out) => {
        [3, 7, 10, 15, 19].forEach((semitones, k) => s.modal(out, { at: k * 0.07, dur: 1, freq: note(semitones), partials: chime(0.3), gain: 0.55 }));
        s.reverb(out, 0.35, 1.3, 1);
      }),
  },
  /** A card is chosen: a stone set down, and one chime. */
  "mission.choose": {
    volume: 0.45,
    priority: 3,
    render: (s) =>
      make(0.8, s, (out) => {
        strike(s, out, 0, 280, STONE, 1, 0.1);
        s.modal(out, { at: 0.02, dur: 0.7, freq: note(15), partials: chime(0.25), gain: 0.5 });
        s.reverb(out, 0.3, 1, 1);
      }),
  },
  /** The Oath scrolls unroll. */
  /** Something turns up in the dark: a soft drum and a questioning two-note chime. */
  "mission.incident": {
    volume: 0.5,
    priority: 3,
    cooldown: 500,
    max: 1,
    render: (s) =>
      make(1.6, s, (out) => {
        drum(s, out, 0, 0.5);
        strike(s, out, 0.12, note(7), chime(0.5), 0.6, 0.9);
        strike(s, out, 0.38, note(10), chime(0.6), 0.6, 1);
        s.reverb(out, 0.35, 1.4, 1.2);
      }),
  },
  /** A wave held: a short, proud call on the horn. */
  "mission.held": {
    volume: 0.55,
    priority: 3,
    cooldown: 800,
    max: 1,
    render: (s) =>
      make(2, s, (out) => {
        horn(s, out, 0, 0.22, note(-5), 0.7);
        horn(s, out, 0.25, 0.22, note(-1), 0.7);
        horn(s, out, 0.5, 0.7, note(2), 0.8);
        s.reverb(out, 0.4, 1.6, 1.3);
      }),
  },
  "mission.oaths": {
    volume: 0.4,
    priority: 3,
    render: (s) =>
      make(0.5, s, (out) => {
        noise(s, out, 0, 0.4, { freq: 3200, q: 0.8, attack: 0.08, decay: 0.15, gain: 0.8 });
        for (let k = 0; k < 9; k++) noise(s, out, k * 0.04 + s.rng.next() * 0.02, 0.015, { type: "highpass", freq: 2500, decay: 0.004, gain: 0.5 });
      }),
  },
  /** An Oath is sworn: a low horn in fifths and a bell. */
  "mission.swear": {
    volume: 0.55,
    priority: 3,
    duck: 0.5,
    render: (s) =>
      make(2.2, s, (out) => {
        horn(s, out, 0, 1.4, note(-26), 0.5);
        horn(s, out, 0, 1.4, note(-19), 0.35);
        strike(s, out, 0.05, 392, bell(0.5), 0.5, 1.8);
        s.reverb(out, 0.4, 2, 1.3);
      }),
  },
  /** The Oath is kept: two chimes and a glimmer. */
  "mission.oathKept": {
    volume: 0.5,
    priority: 3,
    duck: 0.4,
    render: (s) =>
      make(1.6, s, (out) => {
        s.modal(out, { dur: 1.2, freq: note(10), partials: chime(0.4), gain: 0.6 });
        s.modal(out, { at: 0.15, dur: 1.2, freq: note(17), partials: chime(0.45), gain: 0.6 });
        noise(s, out, 0.15, 1, { type: "highpass", freq: 6500, attack: 0.3, decay: 0.3, gain: 0.12 });
        s.reverb(out, 0.4, 1.5, 1);
      }),
  },
  /** "Sure?": a short, low warning note. */
  "mission.recallArm": {
    volume: 0.45,
    priority: 3,
    render: (s) =>
      make(0.4, s, (out) => {
        strike(s, out, 0, 900, STONE, 0.6, 0.08);
        horn(s, out, 0.02, 0.25, note(-23), 0.6);
      }),
  },
  /** Recall: the dwarven horn calls everyone home. */
  "mission.recall": {
    volume: 0.6,
    priority: 3,
    duck: 0.6,
    render: (s) =>
      make(3.0, s, (out) => {
        horn(s, out, 0, 0.45, note(-26), 0.7);
        horn(s, out, 0.5, 1.1, note(-21), 0.8);
        s.reverb(out, 0.45, 2.2, 1.5);
      }),
  },
  /** Everyone is home: a fanfare of horns and a drum. */
  "mission.won": {
    volume: 0.65,
    priority: 3,
    duck: 0.8,
    render: (s) =>
      make(3.2, s, (out) => {
        drum(s, out, 0, 0.8);
        horn(s, out, 0, 0.3, note(-19), 0.55);
        horn(s, out, 0.3, 0.3, note(-15), 0.55);
        horn(s, out, 0.6, 0.3, note(-12), 0.55);
        drum(s, out, 0.9, 1);
        horn(s, out, 0.9, 1.5, note(-7), 0.6);
        horn(s, out, 0.9, 1.5, note(-19), 0.4);
        strike(s, out, 0.9, note(5), bell(0.5), 0.3, 2);
        s.reverb(out, 0.35, 2, 1.4);
      }),
  },
  /** The camp falls: timbers collapse and a low horn sinks. */
  "mission.lost": {
    volume: 0.65,
    priority: 3,
    duck: 0.8,
    render: (s) =>
      make(3.4, s, (out) => {
        strike(s, out, 0, 150, WOOD, 1, 0.3);
        noise(s, out, 0.05, 1.3, { type: "lowpass", freq: 900, to: 150, attack: 0.02, decay: 0.45, color: "brown", gain: 3 });
        for (let k = 0; k < 6; k++) strike(s, out, 0.1 + s.rng.next() * 0.7, 140 + s.rng.next() * 160, WOOD, 0.6, 0.2);
        horn(s, out, 0.9, 2.2, note(-24), 0.6, note(-29));
        horn(s, out, 0.9, 2.2, note(-21), 0.35, note(-26));
        s.reverb(out, 0.4, 2.5, 1.5);
      }),
  },

  // ---- Ambience (looped) ----

  /** The mine: a low rumble, far-off drips and rock settling now and then. */
  "amb.mine": {
    volume: 0.5,
    render: (s) => {
      const length = 16;
      const out = s.buffer(length + 2);
      noise(s, out, 0, length + 2, { type: "lowpass", freq: 140, q: 0.7, color: "brown", attack: 0.001, gain: 1.4 });
      // Air moving through the tunnels, for speakers too small for the rumble.
      noise(s, out, 0, length + 2, { freq: 320, q: 0.8, color: "pink", attack: 0.001, gain: 0.25 });
      for (let k = 0; k < 14; k++) {
        const at = s.rng.next() * length;
        const f = 900 + s.rng.next() * 1300;
        s.tone(out, { at, dur: 0.07, freq: f, to: f * 1.9, decay: 0.015, gain: 0.25 + s.rng.next() * 0.3 });
      }
      // Rock settling: a groan under load, and a trickle of grit.
      for (let k = 0; k < 3; k++) {
        const at = 1 + s.rng.next() * (length - 3);
        creak(s, out, at, 0.9, 22 + s.rng.next() * 10, 14, [190, 420], 0.25);
        for (let g = 0; g < 7; g++) noise(s, out, at + 0.5 + g * 0.06 + s.rng.next() * 0.05, 0.02, { freq: 1500 + s.rng.next() * 2000, q: 2, decay: 0.005, gain: 0.08 });
      }
      s.reverb(out, 0.6, 2.4, 1.6);
      return s.finish(s.loop(out, 2), 0.5, false);
    },
  },

  /** The town at dusk: a soft wind, crickets in the grass and crackling hearths. */
  "amb.town": {
    volume: 0.35,
    render: (s) => {
      const length = 16;
      const out = s.buffer(length + 2);
      const wind = s.noise(s.buffer(length + 2), { dur: length + 2, color: "pink", attack: 0.001, release: 0.001 });
      // Gusts: the wind's level wanders slowly.
      const gusts = [0.5, 0.8, 0.55, 0.9, 0.5, 0.7, 0.45, 0.65, 0.5];
      for (let k = 0; k < wind.length; k++) {
        const pos = (k / wind.length) * (gusts.length - 1);
        const i = Math.floor(pos);
        const t = (1 - Math.cos((pos - i) * Math.PI)) / 2;
        wind[k] = (wind[k] ?? 0) * ((gusts[i] ?? 0) * (1 - t) + (gusts[i + 1] ?? 0) * t);
      }
      s.filter(wind, "bandpass", 380, 0.6);
      s.mix(out, wind, 1);
      // Crickets, each with its own pitch and pace: chirps of three or four pulses.
      for (const [freq, every, gain] of [[4400, 0.72, 0.05], [4950, 0.93, 0.035], [4100, 1.31, 0.03]] as const) {
        for (let at = s.rng.next() * every; at < length + 1.5; at += every * (0.95 + s.rng.next() * 0.1)) {
          const pulses = 3 + Math.floor(s.rng.next() * 2);
          for (let p = 0; p < pulses; p++) s.tone(out, { at: at + p * 0.026, dur: 0.016, freq, attack: 0.003, release: 0.006, gain });
        }
      }
      // The hearths: a low roar and the odd crackle of a log.
      noise(s, out, 0, length + 2, { type: "lowpass", freq: 180, color: "brown", attack: 0.001, gain: 0.5 });
      for (let k = 0; k < 40; k++) {
        noise(s, out, s.rng.next() * length, 0.012, { type: "highpass", freq: 1800 + s.rng.next() * 2500, decay: 0.002 + s.rng.next() * 0.003, gain: 0.08 + s.rng.next() * 0.15 });
      }
      return s.finish(s.loop(out, 2), 0.5, false);
    },
  },

  // ---- Music (looped) ----

  /** A dwarven work song (see music.ts). Rendered at a lower rate: it has no high notes, and is long. */
  "music.delve": {
    volume: 0.4,
    rate: 24000,
    music: true,
    render: (s) => renderMusic(s),
  },
} satisfies Record<string, SoundSpec>;

export type SoundId = keyof typeof SOUNDS;
export const SOUND_SPECS: Readonly<Record<SoundId, SoundSpec>> = SOUNDS;
