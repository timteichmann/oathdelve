// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Plays the game's sounds through Web Audio. Sounds are rendered by our own
// synthesizer, one after another right after the audio starts (in a worker
// if the game provides one, so the frame rate never suffers), and played
// from buffers. A sound asked for before it is ready is skipped.
//
// Busy moments stay listenable: a voice table caps how many sounds play at
// once, lets important sounds take the place of minor ones, and throttles
// each sound (fifty hits in one step play as a few). Big moments duck the
// ambience and the music, and the effects get quieter the more of them
// play at once. Music renders only when it is wanted, as it is long.
//
// Browsers only allow audio after a user gesture, so nothing plays until
// the first tap or key press. Hidden pages and switched-off sound suspend
// the audio context, which saves battery.

import { Synth } from "./synth.ts";

export interface SoundSpec {
  /** Renders one variant of the sound (mono samples, -1..1). */
  readonly render: (synth: Synth, variant: number) => Float32Array;
  /** Differently seeded renderings to pick from at random (default 1). */
  readonly variants?: number;
  /** 0 (minor) to 3 (must be heard); higher ones may take minor ones' voices. */
  readonly priority?: number;
  /** Shortest time between two starts of this sound, in ms. */
  readonly cooldown?: number;
  /** Most copies of this sound playing at once. */
  readonly max?: number;
  readonly volume?: number;
  /** Random pitch change per play, as a ratio (0.05 = up to 5 % up or down). */
  readonly pitch?: number;
  /** How far the ambience (and half as far the music) ducks while this plays (0..1). */
  readonly duck?: number;
  /**
   * Most samples per second to render at (default: the device's rate).
   * Long sounds without high notes save memory and time this way; the
   * browser resamples them as they play.
   */
  readonly rate?: number;
  /**
   * Music: rendered only once asked for while music is on (not ahead with
   * the effects), and looped on the music bus.
   */
  readonly music?: boolean;
}

export interface VoiceRules {
  readonly priority: number;
  readonly cooldown: number;
  readonly max: number;
}

export interface Voice {
  readonly sound: string;
  readonly priority: number;
  readonly start: number;
  readonly end: number;
  /** Stops the voice early (set by whoever plays it). */
  stop?: () => void;
}

/**
 * Decides which sounds may play: no Web Audio in here, so it can be
 * tested. Times are in ms.
 */
export class VoiceTable {
  readonly limit: number;
  readonly voices: Voice[] = [];
  private readonly lastStart = new Map<string, number>();

  constructor(limit: number) {
    this.limit = limit;
  }

  /** Forgets voices that have ended by `now`. */
  expire(now: number): void {
    for (let k = this.voices.length - 1; k >= 0; k--) {
      if ((this.voices[k]?.end ?? 0) <= now) this.voices.splice(k, 1);
    }
  }

  /**
   * Admits a sound lasting `duration` ms, or returns undefined if it must
   * not play now. To make room it may stop another voice: the oldest copy
   * of the same sound if that has too many copies, otherwise the oldest of
   * the least important voices, if none is more important than the new one.
   */
  admit(sound: string, rules: VoiceRules, now: number, duration: number): Voice | undefined {
    this.expire(now);
    const last = this.lastStart.get(sound);
    if (last !== undefined && now - last < rules.cooldown) return undefined;
    let victim: Voice | undefined;
    let copies = 0;
    for (const voice of this.voices) {
      if (voice.sound !== sound) continue;
      copies++;
      if (!victim) victim = voice;
    }
    if (copies < rules.max) {
      victim = undefined;
      if (this.voices.length >= this.limit) {
        for (const voice of this.voices) {
          if (voice.priority > rules.priority) continue;
          if (!victim || voice.priority < victim.priority) victim = voice;
        }
        if (!victim) return undefined;
      }
    }
    if (victim) {
      victim.stop?.();
      this.voices.splice(this.voices.indexOf(victim), 1);
    }
    const voice: Voice = { sound, priority: rules.priority, start: now, end: now + duration };
    this.voices.push(voice);
    this.lastStart.set(sound, now);
    return voice;
  }
}

/** Renders variant `variant` of sound `id` at `rate` samples per second. */
export type Renderer<Id extends string> = (id: Id, variant: number, rate: number) => Promise<Float32Array>;

/** The seed for a sound's variant: by name, so it is the same on every load. */
export function soundSeed(id: string, variant: number): number {
  let seed = 0x9e3779b9 ^ variant;
  for (let k = 0; k < id.length; k++) seed = Math.imul(seed ^ id.charCodeAt(k), 0x01000193);
  return seed >>> 0;
}

/** Renders sounds right here, on the calling thread. */
export function mainThreadRenderer<Id extends string>(specs: Readonly<Record<Id, SoundSpec>>): Renderer<Id> {
  return (id, variant, rate) => Promise.resolve(specs[id].render(new Synth(rate, soundSeed(id, variant)), variant));
}

export interface PlayOptions {
  /** -1 (left) to 1 (right). */
  readonly pan?: number;
  /** Extra gain for this play (distance, size). */
  readonly volume?: number;
  /** Playback rate (pitch), on top of the sound's random pitch. */
  readonly rate?: number;
}

const VOICE_LIMIT = 20;
/** How long a sound may wait to be rendered or for the audio to start, in ms. */
const MAX_WAIT = 250;
/** Effects get quieter once more than this many play at once. */
const BUSY_VOICES = 6;
/** How long ambience and music take to fade in or out, in seconds. */
const LOOP_FADE = 1.2;
/** How much of a sound's ducking applies to the music. */
const MUSIC_DUCK = 0.5;

/** A looping sound on a bus: the ambience or the music. */
interface LoopSlot<Id> {
  id: Id | undefined;
  node: { source: AudioBufferSourceNode; gain: GainNode } | undefined;
}

type AudioContextClass = typeof AudioContext;

export class AudioEngine<Id extends string = string> {
  private readonly specs: Readonly<Record<Id, SoundSpec>>;
  private ctx: AudioContext | undefined;
  private effects: GainNode | undefined;
  private bed: GainNode | undefined;
  private musicBus: GainNode | undefined;
  private readonly buffers = new Map<Id, AudioBuffer[]>();
  private readonly renderer: Renderer<Id>;
  private readonly table = new VoiceTable(VOICE_LIMIT);
  private soundsOn = true;
  private musicOn = true;
  private readonly ambienceSlot: LoopSlot<Id> = { id: undefined, node: undefined };
  private readonly musicSlot: LoopSlot<Id> = { id: undefined, node: undefined };
  private rendering = false;
  private readonly loading = new Map<Id, Promise<void>>();
  /** Sounds asked for before they could play, and when. */
  private readonly waiting = new Map<Id, { options: PlayOptions; since: number }>();
  private duckUntil = 0;
  private duckDepth = 0;
  /** Sounds started so far (for the smoke test). */
  played = 0;

  /** Without a `renderer`, sounds render on the main thread. */
  constructor(specs: Readonly<Record<Id, SoundSpec>>, renderer?: Renderer<Id>) {
    this.specs = specs;
    this.renderer = renderer ?? mainThreadRenderer(specs);
  }

  /** Starts the audio on the first user gesture, and pauses it with the page. */
  attach(): void {
    const start = (): void => this.start();
    for (const type of ["pointerdown", "touchend", "keydown"]) window.addEventListener(type, start, { capture: true });
    document.addEventListener("visibilitychange", () => this.updateRunning());
  }

  /** Switches effects (with ambience) and music on or off. */
  setEnabled(sounds: boolean, music: boolean): void {
    this.soundsOn = sounds;
    this.musicOn = music;
    const now = this.ctx?.currentTime ?? 0;
    this.effects?.gain.setTargetAtTime(sounds ? 1 : 0, now, 0.02);
    this.bed?.gain.setTargetAtTime(sounds ? 1 : 0, now, 0.05);
    this.musicBus?.gain.setTargetAtTime(music ? 1 : 0, now, 0.05);
    if (sounds && this.ctx) {
      this.startLoop(this.ambienceSlot);
      this.prerender();
    }
    if (music && this.ctx) this.startLoop(this.musicSlot);
    this.updateRunning();
  }

  get state(): string {
    return this.ctx?.state ?? "locked";
  }

  /** The music playing now, if any (for the smoke test). */
  get musicPlaying(): Id | undefined {
    return this.musicSlot.node ? this.musicSlot.id : undefined;
  }

  get voices(): number {
    this.table.expire(performance.now());
    return this.table.voices.length;
  }

  private start(): void {
    if (!this.ctx) {
      const Context = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext) as
        | AudioContextClass
        | undefined;
      if (!Context) return;
      const ctx = new Context({ latencyHint: "interactive" });
      this.ctx = ctx;
      ctx.addEventListener("statechange", () => this.playWaiting());
      // A gentle limiter keeps loud moments from clipping.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 6;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      limiter.connect(ctx.destination);
      const bus = (on: boolean): GainNode => {
        const gain = ctx.createGain();
        gain.gain.value = on ? 1 : 0;
        gain.connect(limiter);
        return gain;
      };
      this.effects = bus(this.soundsOn);
      this.bed = bus(this.soundsOn);
      this.musicBus = bus(this.musicOn);
      this.prerender();
      this.startLoop(this.ambienceSlot);
      this.startLoop(this.musicSlot);
    }
    this.updateRunning();
  }

  /** Runs the context only while something can be heard. */
  private updateRunning(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const audible = (this.soundsOn || this.musicOn) && document.visibilityState !== "hidden";
    if (audible && ctx.state === "suspended") void ctx.resume();
    if (!audible && ctx.state === "running") void ctx.suspend();
  }

  /** Renders every sound ahead of need, one after another, while sound is on; then the music. */
  private prerender(): void {
    if (this.rendering) return;
    this.rendering = true;
    const next = (): void => {
      const id = (Object.keys(this.specs) as Id[]).find((key) => !this.buffers.has(key) && !this.specs[key].music);
      if (id === undefined || !this.soundsOn) {
        this.rendering = false;
        this.startLoop(this.musicSlot);
        return;
      }
      void this.load(id).then(() => setTimeout(next, 0));
    };
    next();
  }

  /** Renders a sound's variants into buffers, once (later calls share the first). */
  private load(id: Id): Promise<void> {
    let loading = this.loading.get(id);
    if (loading) return loading;
    const ctx = this.ctx;
    const spec = this.specs[id];
    if (!ctx) return Promise.resolve();
    const rate = Math.min(spec.rate ?? ctx.sampleRate, ctx.sampleRate);
    const variants = Array.from({ length: spec.variants ?? 1 }, (_, v) => this.renderer(id, v, rate));
    loading = Promise.all(variants).then(
      (rendered) => {
        this.buffers.set(
          id,
          rendered.map((samples) => {
            const buffer = ctx.createBuffer(1, samples.length, rate);
            buffer.getChannelData(0).set(samples);
            return buffer;
          }),
        );
        if (id === this.ambienceSlot.id) this.startLoop(this.ambienceSlot);
        if (id === this.musicSlot.id) this.startLoop(this.musicSlot);
        this.playWaiting();
      },
      (error: unknown) => console.warn(`sound ${id}:`, error),
    );
    this.loading.set(id, loading);
    return loading;
  }


  /** Plays a sound once, if the voice table lets it. */
  play(id: Id, options: PlayOptions = {}): void {
    const ctx = this.ctx;
    const spec = this.specs[id];
    if (!ctx || !spec || !this.effects || !this.soundsOn) return;
    const volume = (spec.volume ?? 1) * (options.volume ?? 1);
    if (volume < 0.01) return;
    const list = this.buffers.get(id);
    if (!list || ctx.state !== "running") {
      // Not ready yet (just started, or still rendering): it may wait a moment.
      this.waiting.set(id, { options, since: performance.now() });
      if (!list) void this.load(id);
      return;
    }
    const buffer = list[Math.floor(Math.random() * list.length)];
    if (!buffer) return;
    const rate = (options.rate ?? 1) * (1 + (spec.pitch ?? 0) * (Math.random() * 2 - 1));
    const now = performance.now();
    const rules = { priority: spec.priority ?? 1, cooldown: spec.cooldown ?? 30, max: spec.max ?? 3 };
    const voice = this.table.admit(id, rules, now, (buffer.duration / rate) * 1000);
    if (!voice) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    let last: AudioNode = gain;
    if (options.pan !== undefined && options.pan !== 0 && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, options.pan));
      gain.connect(panner);
      last = panner;
    }
    last.connect(this.effects);
    source.start();
    voice.stop = () => {
      // A short fade instead of a hard cut, which would click.
      const t = ctx.currentTime;
      gain.gain.setTargetAtTime(0, t, 0.01);
      source.stop(t + 0.05);
    };
    this.played++;
    if (spec.duck) this.duck(spec.duck, buffer.duration / rate);
    this.balance();
  }

  /** Plays the sounds that waited, unless they waited too long to still fit. */
  private playWaiting(): void {
    if (this.ctx?.state !== "running") return;
    const now = performance.now();
    for (const [id, wish] of [...this.waiting]) {
      if (now - wish.since > MAX_WAIT) this.waiting.delete(id);
      else if (this.buffers.has(id)) {
        this.waiting.delete(id);
        this.play(id, wish.options);
      }
    }
  }

  /** Lowers the effects a little when many play at once. */
  private balance(): void {
    const ctx = this.ctx;
    if (!ctx || !this.effects || !this.soundsOn) return;
    const busy = this.table.voices.length;
    const level = busy > BUSY_VOICES ? Math.sqrt(BUSY_VOICES / busy) : 1;
    this.effects.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
  }

  private duck(depth: number, seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.bed || !this.musicBus) return;
    const now = ctx.currentTime;
    if (now < this.duckUntil && depth <= this.duckDepth) {
      this.duckUntil = Math.max(this.duckUntil, now + seconds);
    } else {
      this.duckDepth = depth;
      this.duckUntil = now + seconds;
    }
    const ducks: [GainNode, boolean, number][] = [[this.bed, this.soundsOn, this.duckDepth], [this.musicBus, this.musicOn, this.duckDepth * MUSIC_DUCK]];
    for (const [bus, on, depth] of ducks) {
      bus.gain.cancelScheduledValues(now);
      bus.gain.setTargetAtTime(on ? 1 - depth : 0, now, 0.05);
      bus.gain.setTargetAtTime(on ? 1 : 0, this.duckUntil, 0.4);
    }
  }

  /** Loops a sound as the background of the scene (undefined: silence), fading over. */
  ambience(id: Id | undefined): void {
    this.switchLoop(this.ambienceSlot, id);
  }

  /** Loops a piece of music (undefined: none), fading over. */
  music(id: Id | undefined): void {
    this.switchLoop(this.musicSlot, id);
  }

  private switchLoop(slot: LoopSlot<Id>, id: Id | undefined): void {
    if (id === slot.id) return;
    slot.id = id;
    const ctx = this.ctx;
    const node = slot.node;
    if (ctx && node) {
      node.gain.gain.setTargetAtTime(0, ctx.currentTime, LOOP_FADE / 4);
      node.source.stop(ctx.currentTime + LOOP_FADE * 2);
    }
    slot.node = undefined;
    this.startLoop(slot);
  }

  private startLoop(slot: LoopSlot<Id>): void {
    const ctx = this.ctx;
    const id = slot.id;
    const isMusic = slot === this.musicSlot;
    const bus = isMusic ? this.musicBus : this.bed;
    if (!ctx || !bus || !(isMusic ? this.musicOn : this.soundsOn) || id === undefined || slot.node) return;
    const buffer = this.buffers.get(id)?.[0];
    if (!buffer) {
      // Music takes long to render: the effects go first, so none must wait.
      if (!isMusic || !this.rendering) void this.load(id);
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(this.specs[id]?.volume ?? 1, ctx.currentTime, LOOP_FADE / 4);
    source.connect(gain).connect(bus);
    source.start();
    slot.node = { source, gain };
  }
}

/**
 * Renders sounds in a worker that answers `{ n, id, variant, rate }` with
 * `{ n, samples }` (or `{ n, error }`). If the worker fails, everything
 * still waiting and all later sounds render with `fallback`.
 */
export function workerRenderer<Id extends string>(worker: Worker, fallback: Renderer<Id>): Renderer<Id> {
  let broken = false;
  let next = 0;
  const waiting = new Map<number, { id: Id; variant: number; rate: number; resolve: (samples: Float32Array) => void; reject: (error: unknown) => void }>();
  worker.addEventListener("message", (event: MessageEvent<{ n: number; samples?: Float32Array; error?: string }>) => {
    const job = waiting.get(event.data.n);
    if (!job) return;
    waiting.delete(event.data.n);
    if (event.data.samples) job.resolve(event.data.samples);
    else job.reject(new Error(event.data.error ?? "no samples"));
  });
  worker.addEventListener("error", (event) => {
    console.warn("sound worker failed, rendering on the main thread:", event.message);
    broken = true;
    worker.terminate();
    for (const job of waiting.values()) fallback(job.id, job.variant, job.rate).then(job.resolve, job.reject);
    waiting.clear();
  });
  return (id, variant, rate) => {
    if (broken) return fallback(id, variant, rate);
    return new Promise((resolve, reject) => {
      const n = next++;
      waiting.set(n, { id, variant, rate, resolve, reject });
      worker.postMessage({ n, id, variant, rate });
    });
  };
}
