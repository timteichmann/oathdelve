// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The game's music, written out note by note and rendered by our own
// synthesizer into one seamless loop: a dwarven work song in D minor.
// War drums and a driven bass carry it (bass heavy, with overtones so it
// still comes through phone speakers), a choir of dwarves hums, anvils
// ring on the off-beats, horns take up the tune, and a lute plays by the
// hearth before it all starts again.
//
// Four parts of eight bars: the march, the choir's song, the horns, and
// the hearth. Pitches are semitones from A4 (440 Hz), times in beats.

import { note, type Synth } from "../engine/synth.ts";

const BPM = 80;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
const BARS_PER_PART = 8;
const PARTS = 4;
/** The loop's length in seconds. */
export const MUSIC_LENGTH = PARTS * BARS_PER_PART * BAR;
/** Long enough for the reverb and the last notes to die away. */
const TAIL = 5;

// Notes of the tune (around the octave of middle C).
const C = -9;
const D = -7;
const E = -5;
const F = -4;
const G = -2;
const A = 0;
const Bb = 1;
const C2 = 3;
const D2 = 5;

interface Chord {
  /** The root, in the bass octave. */
  readonly root: number;
  /** Chord tones above the root. */
  readonly tones: readonly number[];
}

const minor = (root: number): Chord => ({ root, tones: [0, 3, 7] });
const major = (root: number): Chord => ({ root, tones: [0, 4, 7] });

/** One bar each: Dm Dm Bb C | Dm Dm Gm A, rooted low (D2 is -31). */
const CHORDS: readonly Chord[] = [minor(-31), minor(-31), major(-35), major(-33), minor(-31), minor(-31), minor(-38), major(-36)];

/** The song, as [pitch, beats]: eight bars. */
const TUNE: readonly (readonly [number, number])[] = [
  [D, 2], [E, 1], [F, 1],
  [A, 3], [G, 1],
  [F, 2], [D, 2],
  [E, 2], [C, 2],
  [D, 2], [F, 1], [A, 1],
  [D2, 3], [C2, 1],
  [Bb, 2], [A, 1], [G, 1],
  [A, 4],
];

/** The horns' answer: the first half of the song, then it climbs. */
const ANSWER: readonly (readonly [number, number])[] = [
  ...TUNE.slice(0, 9),
  [F, 2], [A, 2],
  [C2, 2], [Bb, 1], [A, 1],
  [G, 2], [Bb, 2],
  [A, 3], [E, 1],
];

/** Drum strength on each eighth of a bar, per part (bar 8 has a fill). */
const DRUMS = {
  march: [1, 0, 0, 0.45, 0.85, 0, 0.35, 0.35],
  full: [1, 0, 0.35, 0.5, 0.9, 0, 0.55, 0.55],
  hearth: [0.55, 0, 0, 0, 0, 0, 0, 0],
} as const;

/** The bass's rhythm: [eighth, length in eighths, octave up]. */
const RIFF: readonly (readonly [number, number, boolean])[] = [[0, 2, false], [2, 1, false], [3, 1, false], [4, 2, false], [6, 1, true], [7, 1, false]];

/** Time of eighth `e` in bar `bar` (bars count through the whole loop). */
function at(bar: number, eighth = 0): number {
  return bar * BAR + (eighth * BEAT) / 2;
}

/** War drum: a deep falling body, driven so its overtones carry, and a slap of skin. */
function drum(s: Synth, out: Float32Array, time: number, gain: number, high = false): void {
  const dur = high ? 0.35 : 0.6;
  const body = s.tone(s.buffer(dur), { dur, freq: high ? 130 : 78, to: high ? 85 : 40, decay: high ? 0.08 : 0.16 });
  s.mix(out, s.drive(body, 2.5), gain, time);
  const skin = s.noise(s.buffer(0.08), { dur: 0.08, decay: 0.02, color: "pink" });
  s.filter(skin, "lowpass", high ? 1400 : 700);
  s.mix(out, skin, gain * 0.5, time);
}

/** An anvil struck in the forge, far off. */
function anvil(s: Synth, out: Float32Array, time: number, gain: number, freq: number): void {
  s.modal(out, { at: time, dur: 1, freq, gain, partials: [[1, 1, 0.3], [2.76, 0.5, 0.15], [5.4, 0.25, 0.08]] });
}

/** Saw voices for a choir or a bass, slightly detuned against each other. */
function voices(s: Synth, out: Float32Array, time: number, dur: number, pitch: number, gain: number, count: number, attack: number): void {
  const freq = note(pitch);
  for (let k = 0; k < count; k++) {
    const detune = 1 + (k - (count - 1) / 2) * 0.004;
    s.tone(out, {
      at: time,
      dur,
      freq: freq * detune,
      wave: "saw",
      attack,
      release: Math.min(0.5, dur / 2),
      gain: gain / count,
      vibrato: [4.5 + k * 0.7, 0.004],
    });
  }
}

/** Shapes a buffer of saw voices into a hummed vowel (two formants). */
function vowel(s: Synth, buf: Float32Array, f1: number, f2: number): Float32Array {
  const second = s.filter(buf.slice(), "bandpass", f2, 5);
  s.filter(buf, "bandpass", f1, 3);
  for (let k = 0; k < buf.length; k++) buf[k] = (buf[k] ?? 0) * 2 + (second[k] ?? 0);
  return buf;
}

/** Plays a tune given as [pitch, beats] from bar `bar` on. */
function tune(melody: readonly (readonly [number, number])[], bar: number, play: (time: number, dur: number, pitch: number) => void): void {
  let time = at(bar);
  for (const [pitch, beats] of melody) {
    play(time, beats * BEAT, pitch);
    time += beats * BEAT;
  }
}

/** Renders the whole loop (mono, -1..1). */
export function renderMusic(s: Synth): Float32Array {
  const length = MUSIC_LENGTH + TAIL;
  const drums = s.buffer(length);
  const bass = s.buffer(length);
  const choir = s.buffer(length);
  const song = s.buffer(length);
  const bright = s.buffer(length);
  const parts = ["march", "song", "horns", "hearth"] as const;

  parts.forEach((part, p) => {
    for (let b = 0; b < BARS_PER_PART; b++) {
      const bar = p * BARS_PER_PART + b;
      const chord = CHORDS[b] ?? minor(-31);
      const last = b === BARS_PER_PART - 1;
      const loud = part === "horns" ? 1 : part === "hearth" ? 0.55 : 0.85;

      // Drums, with a rolling fill at the end of each part.
      const pattern = part === "hearth" ? DRUMS.hearth : part === "horns" ? DRUMS.full : DRUMS.march;
      for (let e = 0; e < 8; e++) {
        const fill = last && e >= 4;
        const v = fill ? 0.45 + (e - 4) * 0.15 : (pattern[e] ?? 0);
        if (v > 0) drum(s, drums, at(bar, e), v * (0.92 + s.rng.next() * 0.08), fill || (e % 2 === 1 && part === "horns"));
      }

      // The bass: a driving riff, or long notes by the hearth.
      if (part === "hearth") {
        voices(s, bass, at(bar), BAR, chord.root, 0.8, 2, 0.3);
        s.tone(bass, { at: at(bar), dur: BAR, freq: note(chord.root), attack: 0.3, release: 0.5, gain: 0.7 });
      } else {
        for (const [e, eighths, up] of RIFF) {
          const pitch = chord.root + (up ? 12 : 0);
          const dur = (eighths * BEAT) / 2;
          voices(s, bass, at(bar, e), dur, pitch, 1, 2, 0.008);
          s.tone(bass, { at: at(bar, e), dur, freq: note(pitch), attack: 0.008, release: 0.04, decay: dur * 1.5, gain: 0.9 });
        }
      }

      // The choir hums the chords: "oh" in three voices.
      const hum = part === "march" ? (b < 4 ? 0 : 0.5) : part === "song" ? 0.55 : part === "horns" ? 0.75 : 0.6;
      if (hum > 0) for (const tone of chord.tones) voices(s, choir, at(bar), BAR + 0.3, chord.root + 24 + tone, hum, 3, 0.6);

      // The forge keeps time on the off-beats.
      if (part !== "hearth") {
        const ring = 1350 + (b % 2) * 90;
        anvil(s, bright, at(bar, 2), 0.16 * loud, ring);
        anvil(s, bright, at(bar, 6), 0.2 * loud, ring);
        if (part === "horns") anvil(s, bright, at(bar, 7), 0.1, ring * 1.5);
      }

      // By the hearth, a lute picks out the chords.
      if (part === "hearth") {
        const steps = [0, 7, 12, 15, 19, 15, 12, 7];
        steps.forEach((step, e) => {
          const pitch = chord.root + 24 + (step === 15 ? chord.tones[1] ?? 3 : step === 19 ? 7 + 12 : step);
          s.pluck(bright, { at: at(bar, e), dur: 1.4, freq: note(pitch), damp: 0.55, bright: 0.5, decay: 0.45, release: 0.2, gain: 0.32 });
        });
      }
    }
  });

  // The song: the choir sings it ("ah"), then the horns answer an octave up.
  const sing = s.buffer(length);
  tune(TUNE, BARS_PER_PART, (time, dur, pitch) => voices(s, sing, time, dur + 0.1, pitch - 12, 1, 4, 0.12));
  s.mix(song, vowel(s, sing, 650, 1080), 0.9);
  tune(ANSWER, 2 * BARS_PER_PART, (time, dur, pitch) => {
    const part = s.buffer(dur + 0.3);
    s.tone(part, { dur: dur + 0.3, freq: note(pitch), wave: "saw", attack: 0.07, release: 0.2, gain: 0.5, vibrato: [5, 0.005] });
    s.tone(part, { dur: dur + 0.3, freq: note(pitch) * 1.005, wave: "saw", attack: 0.07, release: 0.2, gain: 0.5, vibrato: [5.4, 0.005] });
    // A fifth below, quieter, as dwarven horns are played in pairs.
    s.tone(part, { dur: dur + 0.3, freq: note(pitch - 7), wave: "saw", attack: 0.09, release: 0.2, gain: 0.3 });
    s.filter(part, "lowpass", note(pitch) * 2, 1.1, note(pitch) * 5);
    s.mix(song, s.drive(part, 1.6), 0.55, time);
  });

  // Mixing: the bass stays dry and close, the rest sounds through a cave.
  s.filter(bass, "lowpass", 420, 0.9);
  s.drive(s.finish(bass, 1, false), 1.8);
  vowel(s, choir, 420, 800);
  const room = s.buffer(length);
  s.mix(room, drums, 0.9);
  s.mix(room, choir, 0.5);
  s.mix(room, song, 0.7);
  s.mix(room, bright, 1);
  s.reverb(room, 0.35, 2.4, 1.4);
  const out = s.buffer(length);
  s.mix(out, room);
  s.mix(out, bass, 0.5);
  // Gently glue the mix, so the drums' peaks don't make the rest quiet.
  const loop = s.wrap(out, MUSIC_LENGTH);
  s.drive(s.finish(loop, 1, false), 1.3);
  return s.finish(loop, 0.9, false);
}
