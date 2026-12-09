// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// A small offline synthesizer: sounds are rendered once into plain sample
// arrays (mono, -1..1) and then played as buffers. Nothing here touches the
// DOM or Web Audio, so sounds render the same in tests, in tools (to write
// WAV files) and in the browser. Noise comes from a seeded generator, so a
// sound is the same on every load.

import { Rng } from "./rng.ts";

export type Wave = "sine" | "triangle" | "square" | "saw";
export type FilterType = "lowpass" | "highpass" | "bandpass" | "peak";

/** How a part starts and fades: all times in seconds. */
export interface Envelope {
  /** Start time within the sound. */
  readonly at?: number;
  readonly dur: number;
  readonly gain?: number;
  /** Linear fade in. */
  readonly attack?: number;
  /** Exponential decay time constant after the attack (none: held). */
  readonly decay?: number;
  /** Linear fade out at the end, so nothing clicks. */
  readonly release?: number;
}

export interface Tone extends Envelope {
  readonly freq: number;
  /** Frequency at the end (exponential glide), if it moves. */
  readonly to?: number;
  readonly wave?: Wave;
  /** Vibrato: rate in Hz and depth as a frequency ratio (0.02 = 2 %). */
  readonly vibrato?: readonly [number, number];
}

export interface Noise extends Envelope {
  /** White is hiss; brown is rumble; pink is in between. */
  readonly color?: "white" | "pink" | "brown";
}

/** Struck objects: inharmonic partials, each with its own decay. */
export interface Modal extends Envelope {
  readonly freq: number;
  /** Partials as [ratio to freq, gain, decay time constant]. */
  readonly partials: readonly (readonly [number, number, number])[];
}

const TAU = Math.PI * 2;

/** Envelope value at time t (seconds since the part started). */
function envelope(e: Envelope, t: number): number {
  const attack = e.attack ?? 0.002;
  const release = e.release ?? 0.005;
  let v = t < attack ? t / attack : 1;
  if (e.decay !== undefined && t >= attack) v *= Math.exp(-(t - attack) / e.decay);
  const left = e.dur - t;
  if (left < release) v *= Math.max(0, left / release);
  return v * (e.gain ?? 1);
}

/** PolyBLEP: rounds off the steps of square and saw waves (less aliasing). */
function blep(phase: number, inc: number): number {
  if (phase < inc) {
    const t = phase / inc;
    return t + t - t * t - 1;
  }
  if (phase > 1 - inc) {
    const t = (phase - 1) / inc;
    return t * t + t + t + 1;
  }
  return 0;
}

export class Synth {
  readonly rate: number;
  readonly rng: Rng;

  constructor(rate: number, seed = 1) {
    this.rate = rate;
    this.rng = new Rng(seed);
  }

  /** A silent buffer of the given length. */
  buffer(seconds: number): Float32Array {
    return new Float32Array(Math.max(1, Math.ceil(seconds * this.rate)));
  }

  /** Adds an oscillator note to `out`. */
  tone(out: Float32Array, o: Tone): Float32Array {
    const { rate } = this;
    const start = Math.floor((o.at ?? 0) * rate);
    const n = Math.min(out.length - start, Math.floor(o.dur * rate));
    const wave = o.wave ?? "sine";
    const glide = o.to !== undefined ? Math.log(o.to / o.freq) / o.dur : 0;
    let phase = 0;
    for (let k = 0; k < n; k++) {
      const t = k / rate;
      let f = glide !== 0 ? o.freq * Math.exp(glide * t) : o.freq;
      if (o.vibrato) f *= 1 + o.vibrato[1] * Math.sin(TAU * o.vibrato[0] * t);
      const inc = Math.min(0.5, f / rate);
      let v: number;
      if (wave === "sine") v = Math.sin(TAU * phase);
      else if (wave === "saw") v = 2 * phase - 1 - blep(phase, inc);
      // A triangle's overtones fall off fast enough to draw it plainly.
      else if (wave === "triangle") v = 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5);
      else v = (phase < 0.5 ? 1 : -1) + blep(phase, inc) - blep((phase + 0.5) % 1, inc);
      out[start + k] = (out[start + k] ?? 0) + v * envelope(o, t);
      phase += inc;
      if (phase >= 1) phase -= 1;
    }
    return out;
  }

  /** Adds noise to `out`. */
  noise(out: Float32Array, o: Noise): Float32Array {
    const { rate, rng } = this;
    const start = Math.floor((o.at ?? 0) * rate);
    const n = Math.min(out.length - start, Math.floor(o.dur * rate));
    const color = o.color ?? "white";
    let brown = 0;
    let p0 = 0;
    let p1 = 0;
    let p2 = 0;
    for (let k = 0; k < n; k++) {
      const white = rng.next() * 2 - 1;
      let v = white;
      if (color === "brown") {
        brown = (brown + 0.02 * white) / 1.02;
        v = brown * 3.5;
      } else if (color === "pink") {
        // Paul Kellet's economy pink filter.
        p0 = 0.99765 * p0 + white * 0.099046;
        p1 = 0.963 * p1 + white * 0.2965164;
        p2 = 0.57 * p2 + white * 1.0526913;
        v = (p0 + p1 + p2 + white * 0.1848) * 0.25;
      }
      out[start + k] = (out[start + k] ?? 0) + v * envelope(o, k / rate);
    }
    return out;
  }

  /** Adds a struck object (stone, metal, a bell) to `out`. */
  modal(out: Float32Array, o: Modal): Float32Array {
    const { rate } = this;
    const start = Math.floor((o.at ?? 0) * rate);
    const n = Math.min(out.length - start, Math.floor(o.dur * rate));
    for (const [ratio, gain, decay] of o.partials) {
      const f = o.freq * ratio;
      if (f >= rate / 2) continue;
      const w = TAU * f / rate;
      const fall = Math.exp(-1 / (decay * rate));
      let amp = gain;
      for (let k = 0; k < n; k++) {
        out[start + k] = (out[start + k] ?? 0) + Math.sin(w * k) * amp * envelope(o, k / rate);
        amp *= fall;
      }
    }
    return out;
  }

  /**
   * Filters `buf` in place with a biquad (RBJ cookbook). With `to`, the
   * cutoff glides exponentially from `cutoff` to `to` over the buffer.
   */
  filter(buf: Float32Array, type: FilterType, cutoff: number, q = 0.707, to?: number, gainDb = 6): Float32Array {
    const { rate } = this;
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let a1 = 0;
    let a2 = 0;
    const glide = to !== undefined ? Math.log(to / cutoff) / buf.length : 0;
    const coefficients = (f: number): void => {
      const w = (TAU * Math.min(f, rate * 0.49)) / rate;
      const cos = Math.cos(w);
      const alpha = Math.sin(w) / (2 * q);
      let a0 = 1 + alpha;
      if (type === "lowpass") {
        b0 = (1 - cos) / 2;
        b1 = 1 - cos;
        b2 = b0;
      } else if (type === "highpass") {
        b0 = (1 + cos) / 2;
        b1 = -(1 + cos);
        b2 = b0;
      } else if (type === "bandpass") {
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
      } else {
        const a = Math.pow(10, gainDb / 40);
        b0 = 1 + alpha * a;
        b1 = -2 * cos;
        b2 = 1 - alpha * a;
        a0 = 1 + alpha / a;
        a1 = -2 * cos / a0;
        a2 = (1 - alpha / a) / a0;
        b0 /= a0;
        b1 /= a0;
        b2 /= a0;
        return;
      }
      a1 = (-2 * cos) / a0;
      a2 = (1 - alpha) / a0;
      b0 /= a0;
      b1 /= a0;
      b2 /= a0;
    };
    coefficients(cutoff);
    for (let k = 0; k < buf.length; k++) {
      if (glide !== 0 && (k & 31) === 0) coefficients(cutoff * Math.exp(glide * k));
      const x = buf[k] ?? 0;
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      buf[k] = y;
    }
    return buf;
  }

  /** Soft saturation: grit for wood, growls and drums. */
  drive(buf: Float32Array, amount: number): Float32Array {
    const norm = Math.tanh(amount);
    for (let k = 0; k < buf.length; k++) buf[k] = Math.tanh((buf[k] ?? 0) * amount) / norm;
    return buf;
  }

  /**
   * A cave-like reverb (Schroeder: four combs, two all-passes), mixed into
   * `buf` in place. `size` scales the delays, `decay` is the RT60 in seconds.
   */
  reverb(buf: Float32Array, mix: number, decay = 1.2, size = 1): Float32Array {
    const { rate } = this;
    const scale = (rate / 44100) * size;
    const combs = [1557, 1617, 1491, 1422].map((d) => Math.max(1, Math.round(d * scale)));
    const wet = new Float32Array(buf.length);
    for (const d of combs) {
      const line = new Float32Array(d);
      const g = Math.pow(10, (-3 * d) / (decay * rate));
      let pos = 0;
      let damp = 0;
      for (let k = 0; k < buf.length; k++) {
        const y = line[pos] ?? 0;
        damp = y * 0.6 + damp * 0.4;
        line[pos] = (buf[k] ?? 0) + damp * g;
        wet[k] = (wet[k] ?? 0) + y * 0.25;
        pos = pos + 1 === d ? 0 : pos + 1;
      }
    }
    for (const d0 of [225, 556]) {
      const d = Math.max(1, Math.round(d0 * scale));
      const line = new Float32Array(d);
      let pos = 0;
      for (let k = 0; k < buf.length; k++) {
        const delayed = line[pos] ?? 0;
        const x = wet[k] ?? 0;
        line[pos] = x + delayed * 0.5;
        wet[k] = delayed - x * 0.5;
        pos = pos + 1 === d ? 0 : pos + 1;
      }
    }
    for (let k = 0; k < buf.length; k++) buf[k] = (buf[k] ?? 0) * (1 - mix * 0.5) + (wet[k] ?? 0) * mix;
    return buf;
  }

  /** Adds `src` (scaled) into `out` at a time offset. */
  mix(out: Float32Array, src: Float32Array, gain = 1, at = 0): Float32Array {
    const start = Math.floor(at * this.rate);
    const n = Math.min(src.length, out.length - start);
    for (let k = 0; k < n; k++) out[start + k] = (out[start + k] ?? 0) + (src[k] ?? 0) * gain;
    return out;
  }

  /**
   * Finishes a sound: removes any DC offset, scales the peak to `peak`, and
   * fades the last few milliseconds so it never ends with a click (not for
   * loops, which run on into their start).
   */
  finish(buf: Float32Array, peak = 0.9, fadeEnd = true): Float32Array {
    let mean = 0;
    for (let k = 0; k < buf.length; k++) mean += buf[k] ?? 0;
    mean /= buf.length;
    let max = 0;
    for (let k = 0; k < buf.length; k++) {
      const v = (buf[k] ?? 0) - mean;
      buf[k] = v;
      max = Math.max(max, Math.abs(v));
    }
    const fade = fadeEnd ? Math.min(buf.length, Math.round(this.rate * 0.01)) : 0;
    const scale = max > 0 ? peak / max : 0;
    for (let k = 0; k < buf.length; k++) {
      const left = buf.length - 1 - k;
      buf[k] = (buf[k] ?? 0) * scale * (left < fade ? left / fade : 1);
    }
    return buf;
  }

  /**
   * Adds a plucked string (Karplus-Strong): a burst of noise circling a
   * delay line one period long, softened a little on every pass. `damp`
   * (0..1) is how fast the high overtones die; `bright` (0..1) how hard
   * the string is plucked. The envelope sets how long it sounds.
   */
  pluck(out: Float32Array, o: Envelope & { readonly freq: number; readonly damp?: number; readonly bright?: number }): Float32Array {
    const { rate, rng } = this;
    const start = Math.floor((o.at ?? 0) * rate);
    const n = Math.min(out.length - start, Math.floor(o.dur * rate));
    const damp = o.damp ?? 0.5;
    // The softening below delays by up to half a sample; the line is that much shorter.
    const period = rate / o.freq - damp * 0.5;
    const size = Math.max(2, Math.floor(period));
    // The line is one longer than `size`; reading `frac` of the way to the
    // next tap makes the delay `size` plus the missing fraction.
    const frac = 1 - (period - size);
    const line = new Float32Array(size + 1);
    const bright = o.bright ?? 0.6;
    let soft = 0;
    for (let k = 0; k < line.length; k++) {
      const white = rng.next() * 2 - 1;
      soft += (white - soft) * bright;
      line[k] = soft;
    }
    let pos = 0;
    let last = 0;
    for (let k = 0; k < n; k++) {
      // Linear interpolation between two taps gives the fraction of a sample.
      const next = pos + 1 === line.length ? 0 : pos + 1;
      const v = (line[pos] ?? 0) * (1 - frac) + (line[next] ?? 0) * frac;
      line[pos] = v + damp * 0.5 * (last - v);
      last = v;
      pos = next;
      out[start + k] = (out[start + k] ?? 0) + v * envelope(o, k / rate);
    }
    return out;
  }

  /**
   * Turns a buffer rendered `length` seconds plus a tail into an exact loop
   * of `length` seconds: the tail (reverb, ringing notes) is added onto the
   * start, which is what the start sounds like while the loop repeats.
   * Unlike `loop`, nothing is crossfaded, so the beat stays in time.
   */
  wrap(buf: Float32Array, length: number): Float32Array {
    const n = Math.round(length * this.rate);
    const out = buf.slice(0, n);
    for (let k = n; k < buf.length; k++) out[k % n] = (out[k % n] ?? 0) + (buf[k] ?? 0);
    return out;
  }

  /**
   * Makes a buffer loop without a seam: its last `overlap` seconds fade
   * into its start, and the buffer gets that much shorter.
   */
  loop(buf: Float32Array, overlap: number): Float32Array {
    const n = Math.min(Math.floor(overlap * this.rate), buf.length >> 1);
    const length = buf.length - n;
    const out = buf.slice(0, length);
    for (let k = 0; k < n; k++) {
      // Equal-power crossfade of the tail into the head.
      const t = k / n;
      out[k] = (buf[k] ?? 0) * Math.sin((t * Math.PI) / 2) + (buf[length + k] ?? 0) * Math.cos((t * Math.PI) / 2);
    }
    return out;
  }
}

/** Frequency of a note given in semitones from A4 (440 Hz). */
export function note(semitones: number): number {
  return 440 * Math.pow(2, semitones / 12);
}

/** Peak and RMS of a buffer (for tests and tools). */
export function levels(buf: Float32Array): { peak: number; rms: number } {
  let peak = 0;
  let sum = 0;
  for (let k = 0; k < buf.length; k++) {
    const v = buf[k] ?? 0;
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  return { peak, rms: Math.sqrt(sum / buf.length) };
}
