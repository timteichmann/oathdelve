// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Turns pointer events into taps, one-finger pans, strokes (hold a finger
// still, then drag) and two-finger pinches (which also pan with the
// fingers' midpoint), plus mouse-wheel and keyboard zoom and pan on
// desktop. All positions are logical pixels.

export interface GestureHandlers {
  /** A short touch or click that did not move. */
  tap?(x: number, y: number): void;
  /**
   * A finger held still for a moment, then dragged: "start" where it was
   * held, "move" as it goes, "end" when it lifts or a second finger comes.
   * Without this handler, holding then dragging pans like any drag.
   */
  stroke?(phase: "start" | "move" | "end", x: number, y: number): void;
  /** Whether strokes are wanted right now (default: whenever `stroke` is there). */
  strokes?(): boolean;
  /** The view should move by (dx, dy) screen pixels. */
  pan?(dx: number, dy: number): void;
  /** Pinch: the zoom should become `zoom` (unrounded) around (x, y). */
  pinch?(zoom: number, x: number, y: number): void;
  /** Mouse wheel or keys: zoom one step in (+1) or out (-1) around (x, y). */
  zoomStep?(direction: 1 | -1, x: number, y: number): void;
  /** The current zoom, read when a pinch starts. */
  zoom(): number;
}

/** Movement (logical px) before a touch stops being a tap. */
const TAP_SLOP = 2;
const TAP_MAX_MS = 400;
/** How long a finger must rest before dragging it strokes instead of panning. */
export const HOLD_MS = 250;

interface Pointer {
  x: number;
  y: number;
}

/** The gesture logic, without the DOM, so it can be tested. */
export class GestureTracker {
  private readonly handlers: GestureHandlers;
  private readonly pointers = new Map<number, Pointer>();
  private startX = 0;
  private startY = 0;
  private startTime = 0;
  /** The current touch sequence can still become a tap. */
  private tapCandidate = false;
  /** The current touch is a stroke (held, then dragged). */
  private stroking = false;
  private pinchDistance = 0;
  private pinchZoom = 1;
  private midX = 0;
  private midY = 0;

  constructor(handlers: GestureHandlers) {
    this.handlers = handlers;
  }

  down(id: number, x: number, y: number, time: number): void {
    this.pointers.set(id, { x, y });
    if (this.pointers.size === 1) {
      this.startX = x;
      this.startY = y;
      this.startTime = time;
      this.tapCandidate = true;
    } else {
      this.tapCandidate = false;
      const [first] = this.firstTwo();
      this.endStroke(first?.x ?? x, first?.y ?? y);
      this.beginPinch();
    }
  }

  move(id: number, x: number, y: number, time = 0): void {
    const p = this.pointers.get(id);
    if (!p) return;
    if (this.pointers.size === 1) {
      if (this.stroking) {
        p.x = x;
        p.y = y;
        this.handlers.stroke?.("move", x, y);
        return;
      }
      if (this.tapCandidate && Math.abs(x - this.startX) <= TAP_SLOP && Math.abs(y - this.startY) <= TAP_SLOP) {
        p.x = x;
        p.y = y;
        return;
      }
      if (this.tapCandidate && this.handlers.stroke && (this.handlers.strokes?.() ?? true) && time - this.startTime >= HOLD_MS) {
        // Held still long enough, now dragged: a stroke from where it was held.
        this.tapCandidate = false;
        this.stroking = true;
        p.x = x;
        p.y = y;
        this.handlers.stroke("start", this.startX, this.startY);
        this.handlers.stroke("move", x, y);
        return;
      }
      // Moved beyond the slop: pan, starting from where the touch began.
      const fromX = this.tapCandidate ? this.startX : p.x;
      const fromY = this.tapCandidate ? this.startY : p.y;
      this.tapCandidate = false;
      p.x = x;
      p.y = y;
      this.handlers.pan?.(x - fromX, y - fromY);
      return;
    }
    p.x = x;
    p.y = y;
    const [a, b] = this.firstTwo();
    if (!a || !b) return;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    this.handlers.pan?.(mx - this.midX, my - this.midY);
    this.midX = mx;
    this.midY = my;
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (this.pinchDistance > 0) this.handlers.pinch?.((this.pinchZoom * distance) / this.pinchDistance, mx, my);
  }

  up(id: number, x: number, y: number, time: number): void {
    if (!this.pointers.delete(id)) return;
    this.endStroke(x, y);
    if (this.pointers.size === 0) {
      if (this.tapCandidate && time - this.startTime <= TAP_MAX_MS) this.handlers.tap?.(x, y);
      this.tapCandidate = false;
    } else if (this.pointers.size >= 2) {
      this.beginPinch();
    }
    // With one finger left after a pinch, panning continues from where it is.
  }

  cancel(id: number): void {
    const p = this.pointers.get(id);
    if (p) this.endStroke(p.x, p.y);
    this.pointers.delete(id);
    this.tapCandidate = false;
    if (this.pointers.size >= 2) this.beginPinch();
  }

  private endStroke(x: number, y: number): void {
    if (!this.stroking) return;
    this.stroking = false;
    this.handlers.stroke?.("end", x, y);
  }

  private firstTwo(): (Pointer | undefined)[] {
    const it = this.pointers.values();
    return [it.next().value, it.next().value];
  }

  private beginPinch(): void {
    const [a, b] = this.firstTwo();
    if (!a || !b) return;
    this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    this.pinchZoom = this.handlers.zoom();
    this.midX = (a.x + b.x) / 2;
    this.midY = (a.y + b.y) / 2;
  }
}

/**
 * Listens on `target` and reports gestures in logical pixels.
 * Returns a function that removes the listeners.
 */
export function attachGestures(
  target: HTMLElement,
  toLogical: (clientX: number, clientY: number) => { x: number; y: number },
  view: () => { width: number; height: number },
  handlers: GestureHandlers,
): () => void {
  const tracker = new GestureTracker(handlers);
  const at = (e: PointerEvent | WheelEvent): { x: number; y: number } => toLogical(e.clientX, e.clientY);
  const down = (e: PointerEvent): void => {
    target.setPointerCapture(e.pointerId);
    const p = at(e);
    tracker.down(e.pointerId, p.x, p.y, e.timeStamp);
  };
  const move = (e: PointerEvent): void => {
    const p = at(e);
    tracker.move(e.pointerId, p.x, p.y, e.timeStamp);
  };
  const up = (e: PointerEvent): void => {
    const p = at(e);
    tracker.up(e.pointerId, p.x, p.y, e.timeStamp);
  };
  const cancel = (e: PointerEvent): void => tracker.cancel(e.pointerId);
  const wheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.deltaY === 0) return;
    const p = at(e);
    handlers.zoomStep?.(e.deltaY < 0 ? 1 : -1, p.x, p.y);
  };
  const key = (e: KeyboardEvent): void => {
    const { width, height } = view();
    const step = 24;
    switch (e.key) {
      case "+":
      case "=":
        handlers.zoomStep?.(1, width / 2, height / 2);
        break;
      case "-":
        handlers.zoomStep?.(-1, width / 2, height / 2);
        break;
      case "ArrowLeft":
      case "a":
        handlers.pan?.(step, 0);
        break;
      case "ArrowRight":
      case "d":
        handlers.pan?.(-step, 0);
        break;
      case "ArrowUp":
      case "w":
        handlers.pan?.(0, step);
        break;
      case "ArrowDown":
      case "s":
        handlers.pan?.(0, -step);
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  target.addEventListener("pointerdown", down);
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", cancel);
  target.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("keydown", key);
  return () => {
    target.removeEventListener("pointerdown", down);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", cancel);
    target.removeEventListener("wheel", wheel);
    window.removeEventListener("keydown", key);
  };
}
