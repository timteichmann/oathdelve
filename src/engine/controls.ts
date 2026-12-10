// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Where the player points: a floating on-screen stick (put a thumb down
// anywhere, push away from that spot), the keyboard (WASD or the arrow
// keys) and a gamepad (left stick or d-pad). The strongest wins. The
// result is a direction of length 0..1. The logic is DOM-free for tests;
// attachControls() listens on the page.

/** How far (logical px) the thumb moves for full speed, and the dead zone round its spot (share). */
export const STICK_RADIUS = 22;
const DEAD_ZONE = 0.15;
/** A gamepad stick's own dead zone. */
const PAD_DEAD_ZONE = 0.2;

export interface Direction {
  x: number;
  y: number;
}

/** The on-screen stick: where the thumb came down, and where it is. */
export class Stick {
  active = false;
  originX = 0;
  originY = 0;
  x = 0;
  y = 0;

  start(x: number, y: number): void {
    this.active = true;
    this.originX = this.x = x;
    this.originY = this.y = y;
  }

  move(x: number, y: number): void {
    if (!this.active) return;
    this.x = x;
    this.y = y;
    // The spot follows a thumb pushed beyond the rim, so turning back is quick.
    const dx = x - this.originX;
    const dy = y - this.originY;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > STICK_RADIUS) {
      this.originX = x - (dx / len) * STICK_RADIUS;
      this.originY = y - (dy / len) * STICK_RADIUS;
    }
  }

  end(): void {
    this.active = false;
  }

  /** The direction it points, length 0..1 (0 inside the dead zone). */
  direction(): Direction {
    if (!this.active) return { x: 0, y: 0 };
    const dx = (this.x - this.originX) / STICK_RADIUS;
    const dy = (this.y - this.originY) / STICK_RADIUS;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < DEAD_ZONE) return { x: 0, y: 0 };
    const k = Math.min(1, len) / len;
    return { x: dx * k, y: dy * k };
  }
}

/** Keys held down that steer. */
const KEYS: Readonly<Record<string, Direction>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
  w: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  A: { x: -1, y: 0 },
  D: { x: 1, y: 0 },
  W: { x: 0, y: -1 },
  S: { x: 0, y: 1 },
};

/** Whether a key steers (so the page does not scroll with it). */
export function steers(key: string): boolean {
  return key in KEYS;
}

/** The direction the held keys point, length 0..1. */
export function keysDirection(held: ReadonlySet<string>): Direction {
  let x = 0;
  let y = 0;
  for (const key of held) {
    const d = KEYS[key];
    if (!d) continue;
    x += d.x;
    y += d.y;
  }
  x = Math.max(-1, Math.min(1, x));
  y = Math.max(-1, Math.min(1, y));
  const len = Math.sqrt(x * x + y * y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}

/** A gamepad's direction from its left stick or d-pad, length 0..1. */
export function padDirection(axes: readonly number[], buttons: readonly boolean[]): Direction {
  let x = axes[0] ?? 0;
  let y = axes[1] ?? 0;
  const len = Math.sqrt(x * x + y * y);
  if (len < PAD_DEAD_ZONE) {
    x = 0;
    y = 0;
  } else if (len > 1) {
    x /= len;
    y /= len;
  }
  // The d-pad (standard mapping: 12 up, 13 down, 14 left, 15 right) wins when pressed.
  const dx = (buttons[15] ? 1 : 0) - (buttons[14] ? 1 : 0);
  const dy = (buttons[13] ? 1 : 0) - (buttons[12] ? 1 : 0);
  if (dx !== 0 || dy !== 0) return keysDirection(new Set([...(dx < 0 ? ["a"] : dx > 0 ? ["d"] : []), ...(dy < 0 ? ["w"] : dy > 0 ? ["s"] : [])]));
  return { x, y };
}

/** The strongest of several directions. */
export function strongest(...directions: Direction[]): Direction {
  let best: Direction = { x: 0, y: 0 };
  let bestLen = 0;
  for (const d of directions) {
    const len = d.x * d.x + d.y * d.y;
    if (len > bestLen) {
      bestLen = len;
      best = d;
    }
  }
  return best;
}

export class Controls {
  readonly stick = new Stick();
  readonly held = new Set<string>();
  /** Reads the gamepads (injected so tests can do without a browser). */
  private readonly pads: () => readonly ({ readonly axes: readonly number[]; readonly buttons: readonly { readonly pressed: boolean }[] } | null)[];

  constructor(pads: Controls["pads"] = () => []) {
    this.pads = pads;
  }

  /** Where the player points now, length 0..1. */
  direction(): Direction {
    const pads = this.pads()
      .filter((p) => p !== null)
      .map((p) => padDirection(p.axes, p.buttons.map((b) => b.pressed)));
    return strongest(this.stick.direction(), keysDirection(this.held), ...pads);
  }
}

/** Listens for steering keys on the page; returns a function that stops listening. */
export function attachControls(controls: Controls): () => void {
  const down = (e: KeyboardEvent): void => {
    if (!steers(e.key)) return;
    controls.held.add(e.key);
    e.preventDefault();
  };
  const up = (e: KeyboardEvent): void => {
    controls.held.delete(e.key);
    // Shift changes the key's name ("w" vs "W"): let go of both.
    controls.held.delete(e.key.toLowerCase());
    controls.held.delete(e.key.toUpperCase());
  };
  const blur = (): void => controls.held.clear();
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", blur);
  };
}

/** The page's gamepads, if the browser has any. */
export function browserPads(): () => readonly (Gamepad | null)[] {
  return () => (typeof navigator !== "undefined" && navigator.getGamepads ? Array.from(navigator.getGamepads()) : []);
}
