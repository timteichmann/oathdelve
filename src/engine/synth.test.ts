// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { levels, note, Synth } from "./synth.ts";

const RATE = 48000;

/** Upward zero crossings per second. */
function frequency(buf: Float32Array, from = 0, to = buf.length): number {
  let crossings = 0;
  for (let k = from + 1; k < to; k++) if ((buf[k - 1] ?? 0) < 0 && (buf[k] ?? 0) >= 0) crossings++;
  return (crossings * RATE) / (to - from);
}

describe("synth", () => {
  it("plays tones at their pitch, for every wave", () => {
    for (const wave of ["sine", "triangle", "square", "saw"] as const) {
      const s = new Synth(RATE);
      const buf = s.tone(s.buffer(0.5), { dur: 0.5, freq: 220, wave });
      expect(Math.abs(frequency(buf) - 220)).toBeLessThan(5);
      expect(levels(buf).peak).toBeLessThan(1.2);
    }
  });

  it("glides from one pitch to another", () => {
    const s = new Synth(RATE);
    const buf = s.tone(s.buffer(1), { dur: 1, freq: 200, to: 800 });
    expect(frequency(buf, 0, RATE / 10)).toBeLessThan(260);
    expect(frequency(buf, (RATE * 9) / 10)).toBeGreaterThan(700);
  });

  it("shapes notes with attack, decay and release", () => {
    const s = new Synth(RATE);
    const buf = s.tone(s.buffer(1), { dur: 1, freq: 440, attack: 0.1, decay: 0.1 });
    const at = (t: number): number => levels(buf.subarray(Math.floor(t * RATE), Math.floor(t * RATE) + 480)).peak;
    expect(at(0)).toBeLessThan(0.1);
    expect(at(0.1)).toBeGreaterThan(0.9);
    expect(at(0.3)).toBeLessThan(0.2);
    expect(Math.abs(buf[buf.length - 1] ?? 1)).toBeLessThan(0.001);
  });

  it("filters: a lowpass quiets high notes, a highpass low ones", () => {
    const s = new Synth(RATE);
    const high = s.filter(s.tone(s.buffer(0.2), { dur: 0.2, freq: 8000 }), "lowpass", 500);
    const low = s.filter(s.tone(s.buffer(0.2), { dur: 0.2, freq: 60 }), "highpass", 2000);
    const pass = s.filter(s.tone(s.buffer(0.2), { dur: 0.2, freq: 200 }), "lowpass", 2000);
    expect(levels(high).rms).toBeLessThan(0.02);
    expect(levels(low).rms).toBeLessThan(0.02);
    expect(levels(pass).rms).toBeGreaterThan(0.6);
  });

  it("renders the same noise for the same seed", () => {
    const a = new Synth(RATE, 7);
    const b = new Synth(RATE, 7);
    for (const color of ["white", "pink", "brown"] as const) {
      const x = a.noise(a.buffer(0.1), { dur: 0.1, color });
      expect(x).toEqual(b.noise(b.buffer(0.1), { dur: 0.1, color }));
      expect(levels(x).rms).toBeGreaterThan(0.01);
      expect(levels(x).peak).toBeLessThan(1.5);
    }
  });

  it("finishes sounds at the asked peak without an offset or a click", () => {
    const s = new Synth(RATE);
    const buf = s.buffer(0.2).fill(0.3);
    s.noise(buf, { dur: 0.2 });
    s.finish(buf, 0.5);
    expect(levels(buf).peak).toBeCloseTo(0.5, 5);
    expect(Math.abs(buf.reduce((a, b) => a + b, 0) / buf.length)).toBeLessThan(0.01);
    expect(buf[buf.length - 1]).toBe(0);
  });

  it("rings struck objects and lets reverb trail on", () => {
    const s = new Synth(RATE);
    const hit = s.modal(s.buffer(1), { dur: 1, freq: 800, partials: [[1, 1, 0.1], [2.7, 0.5, 0.05]] });
    expect(levels(hit.subarray(0, 4800)).peak).toBeGreaterThan(0.5);
    expect(levels(hit.subarray(RATE * 0.8)).peak).toBeLessThan(0.01);
    const dry = s.buffer(1);
    s.noise(dry, { dur: 0.05 });
    s.reverb(dry, 0.5, 1);
    expect(levels(dry.subarray(RATE * 0.3, RATE * 0.4)).rms).toBeGreaterThan(0.001);
  });

  it("makes loops whose end runs smoothly into their start", () => {
    const s = new Synth(RATE);
    const buf = s.noise(s.buffer(2), { dur: 2, color: "brown", release: 0 });
    s.filter(buf, "lowpass", 200);
    const loop = s.loop(buf, 0.5);
    expect(loop.length).toBe(RATE * 1.5);
    const jump = Math.abs((loop[0] ?? 0) - (loop[loop.length - 1] ?? 0));
    expect(jump).toBeLessThan(0.02);
  });

  it("names notes from A4", () => {
    expect(note(0)).toBe(440);
    expect(note(12)).toBe(880);
    expect(note(-12)).toBe(220);
  });
});
