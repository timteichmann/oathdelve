// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Runs the simulation at a fixed step and renders in between. The same seed
// and inputs then always give the same game, whatever the frame rate.
// Rendering interpolates between the last two simulation states with
// `alpha` (0..1). After a hitch (e.g. a hidden tab) the catch-up is capped
// and the rest of the lost time is dropped.

export const STEP_HZ = 60;
export const STEP_MS = 1000 / STEP_HZ;

export interface FixedStepOptions {
  readonly stepMs?: number;
  /** Most simulation steps per frame before time is dropped. */
  readonly maxSteps?: number;
}

/** The time keeping of the loop, without the browser, so it can be tested. */
export class FixedStep {
  readonly stepMs: number;
  readonly maxSteps: number;
  /** Simulation steps run so far. */
  step = 0;
  /** Milliseconds dropped after hitches, for the perf overlay. */
  dropped = 0;
  private accumulator = 0;
  private last = -1;

  constructor(options: FixedStepOptions = {}) {
    this.stepMs = options.stepMs ?? STEP_MS;
    this.maxSteps = options.maxSteps ?? 5;
  }

  /**
   * Advances to time `now` (ms), calling `update` once per due step, and
   * returns the interpolation factor between the last two states.
   */
  advance(now: number, update: (step: number) => void): number {
    if (this.last < 0) this.last = now;
    this.accumulator += Math.max(0, now - this.last);
    this.last = now;
    let steps = 0;
    while (this.accumulator >= this.stepMs) {
      if (steps === this.maxSteps) {
        this.dropped += this.accumulator - (this.accumulator % this.stepMs);
        this.accumulator %= this.stepMs;
        break;
      }
      update(this.step++);
      this.accumulator -= this.stepMs;
      steps++;
    }
    return this.accumulator / this.stepMs;
  }

  /** Forgets the time since the last frame, e.g. after pausing. */
  resetClock(): void {
    this.last = -1;
    this.accumulator = 0;
  }
}

/**
 * Drives a FixedStep from requestAnimationFrame. `render` gets the
 * interpolation factor and runs every frame while the loop is running.
 */
export class Loop {
  readonly time: FixedStep;
  private running = false;
  private handle = 0;
  private readonly update: (step: number) => void;
  private readonly render: (alpha: number) => void;

  constructor(update: (step: number) => void, render: (alpha: number) => void, options?: FixedStepOptions) {
    this.time = new FixedStep(options);
    this.update = update;
    this.render = render;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.time.resetClock();
    const frame = (now: number): void => {
      if (!this.running) return;
      const alpha = this.time.advance(now, this.update);
      this.render(alpha);
      this.handle = requestAnimationFrame(frame);
    };
    this.handle = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.handle);
  }
}
