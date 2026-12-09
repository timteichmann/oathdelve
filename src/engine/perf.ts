// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The ?perf overlay: frame timing, timed sections and counters, shown as
// a small text box over the canvas. Without ?perf in the URL, perf is
// undefined and costs nothing.

import { bakeStats } from "./bake.ts";

export interface FrameSummary {
  readonly fps: number;
  readonly avg: number;
  readonly p95: number;
  readonly max: number;
  /** Frames that took more than 1.5 times the median interval. */
  readonly long: number;
}

/** Summarises frame intervals (in ms). Sorts the given array in place. */
export function summarize(intervals: number[]): FrameSummary {
  const n = intervals.length;
  if (n === 0) return { fps: 0, avg: 0, p95: 0, max: 0, long: 0 };
  let sum = 0;
  for (const v of intervals) sum += v;
  intervals.sort((a, b) => a - b);
  const median = intervals[Math.floor((n - 1) / 2)] ?? 0;
  let long = 0;
  for (const v of intervals) if (v > median * 1.5) long++;
  return {
    fps: (n * 1000) / sum,
    avg: sum / n,
    p95: intervals[Math.min(n - 1, Math.ceil(n * 0.95) - 1)] ?? 0,
    max: intervals[n - 1] ?? 0,
    long,
  };
}

const WINDOW_MS = 1000;

export class PerfMonitor {
  private readonly box: HTMLPreElement;
  private intervals: number[] = [];
  private lastFrame = -1;
  private windowStart = -1;
  private readonly sections = new Map<string, { total: number; count: number; max: number }>();
  private readonly counters = new Map<string, number | string>();

  constructor(parent: HTMLElement = document.body) {
    this.box = document.createElement("pre");
    this.box.setAttribute("aria-hidden", "true");
    Object.assign(this.box.style, {
      position: "fixed",
      left: "0",
      top: "0",
      margin: "0",
      padding: "2px 4px",
      font: "11px/1.25 ui-monospace, monospace",
      color: "#cfc",
      background: "rgba(0, 0, 0, 0.6)",
      pointerEvents: "none",
      zIndex: "10",
      whiteSpace: "pre",
    });
    parent.append(this.box);
    const tick = (now: number): void => {
      this.frame(now);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Runs fn and adds its duration to the section `label`. */
  measure<T>(label: string, fn: () => T): T {
    const start = performance.now();
    try {
      return fn();
    } finally {
      this.add(label, performance.now() - start);
    }
  }

  /** Adds a duration (ms) measured elsewhere to the section `label`. */
  add(label: string, ms: number): void {
    let s = this.sections.get(label);
    if (!s) {
      s = { total: 0, count: 0, max: 0 };
      this.sections.set(label, s);
    }
    s.total += ms;
    s.count++;
    if (ms > s.max) s.max = ms;
  }

  /** Shows a value such as an entity count until it is set again. */
  set(label: string, value: number | string): void {
    this.counters.set(label, value);
  }

  private frame(now: number): void {
    if (this.lastFrame >= 0) this.intervals.push(now - this.lastFrame);
    this.lastFrame = now;
    if (this.windowStart < 0) this.windowStart = now;
    if (now - this.windowStart >= WINDOW_MS) {
      this.render();
      this.intervals = [];
      this.sections.clear();
      this.windowStart = now;
    }
  }

  private render(): void {
    const f = summarize(this.intervals);
    const lines = [
      `${f.fps.toFixed(1)} fps  avg ${f.avg.toFixed(1)}  p95 ${f.p95.toFixed(1)}  max ${f.max.toFixed(1)} ms  long ${f.long}`,
    ];
    for (const [label, s] of this.sections) {
      lines.push(`${label}: ${(s.total / s.count).toFixed(2)} avg  ${s.max.toFixed(2)} max ms  ×${s.count}`);
    }
    for (const [label, value] of this.counters) lines.push(`${label}: ${value}`);
    const megapixels = (bakeStats.pixels / 1e6).toFixed(2);
    lines.push(`baked: ${bakeStats.bitmaps} bitmaps, ${megapixels} Mpx (${bakeStats.baked} total)`);
    const memory = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    if (memory) lines.push(`heap: ${(memory.usedJSHeapSize / 1048576).toFixed(1)} MB`);
    this.box.textContent = lines.join("\n");
  }
}

/** The overlay when the URL contains ?perf, otherwise undefined. */
export const perf: PerfMonitor | undefined =
  typeof location !== "undefined" && new URLSearchParams(location.search).has("perf")
    ? new PerfMonitor()
    : undefined;

/** Runs fn, timing it as `label` when the overlay is on. */
export function measure<T>(label: string, fn: () => T): T {
  return perf ? perf.measure(label, fn) : fn();
}
