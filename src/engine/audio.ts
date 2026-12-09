// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Plays the game's sounds through Web Audio. Sounds are rendered by our own
// synthesizer the first time they are needed (in idle moments right after
// the audio starts) and played from buffers.
//
// Busy moments stay listenable: a voice table caps how many sounds play at
// once, lets important sounds take the place of minor ones, and throttles
// each sound (fifty hits in one step play as a few). Big moments duck the
// ambience, and the effects get quieter the more of them play at once.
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
  /** How far the ambience ducks while this plays (0..1). */
  readonly duck?: number;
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

export interface PlayOptions {
  /** -1 (left) to 1 (right). */
  readonly pan?: number;
  /** Extra gain for this play (distance, size). */
  readonly volume?: number;
  /** Playback rate (pitch), on top of the sound's random pitch. */
  readonly rate?: number;
}

const VOICE_LIMIT = 20;
/** Effects get quieter once more than this many play at once. */
const BUSY_VOICES = 6;
/** How long ambience takes to fade in or out, in seconds. */
const AMBIENCE_FADE = 1.2;

type AudioContextClass = typeof AudioContext;

export class AudioEngine {
  private readonly specs: Readonly<Record<string, SoundSpec>>;
  private ctx: AudioContext | undefined;
  private effects: GainNode | undefined;
  private bed: GainNode | undefined;
  private music: GainNode | undefined;
  private readonly buffers = new Map<string, AudioBuffer[]>();
  private readonly table = new VoiceTable(VOICE_LIMIT);
  private soundsOn = true;
  private musicOn = true;
  private ambienceId: string | undefined;
  private ambienceNode: { source: AudioBufferSourceNode; gain: GainNode } | undefined;
  private rendering = false;
  private duckUntil = 0;
  private duckDepth = 0;
  /** Sounds started so far (for the smoke test). */
  played = 0;

  constructor(specs: Readonly<Record<string, SoundSpec>>) {
    this.specs = specs;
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
    this.music?.gain.setTargetAtTime(music ? 1 : 0, now, 0.05);
    if (sounds && this.ctx) {
      this.startAmbience();
      this.prerender();
    }
    this.updateRunning();
  }

  get state(): string {
    return this.ctx?.state ?? "locked";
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
      this.music = bus(this.musicOn);
      this.prerender();
      this.startAmbience();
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

  /** Renders every sound ahead of need, one per idle moment, while sound is on. */
  private prerender(): void {
    if (this.rendering) return;
    this.rendering = true;
    const next = (): void => {
      const id = Object.keys(this.specs).find((key) => !this.buffers.has(key));
      if (id === undefined || !this.soundsOn) {
        this.rendering = false;
        return;
      }
      this.load(id);
      setTimeout(next, 16);
    };
    setTimeout(next, 100);
  }

  private load(id: string): AudioBuffer[] | undefined {
    const ctx = this.ctx;
    const spec = this.specs[id];
    if (!ctx || !spec) return undefined;
    let list = this.buffers.get(id);
    if (list) return list;
    list = [];
    for (let v = 0; v < (spec.variants ?? 1); v++) {
      // Seeded by name and variant: the same sound on every load.
      let seed = 0x9e3779b9 ^ v;
      for (let k = 0; k < id.length; k++) seed = Math.imul(seed ^ id.charCodeAt(k), 0x01000193);
      const samples = spec.render(new Synth(ctx.sampleRate, seed >>> 0), v);
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.getChannelData(0).set(samples);
      list.push(buffer);
    }
    this.buffers.set(id, list);
    return list;
  }

  /** Plays a sound once, if the voice table lets it. */
  play(id: string, options: PlayOptions = {}): void {
    const ctx = this.ctx;
    const spec = this.specs[id];
    if (!ctx || !spec || !this.effects || !this.soundsOn || ctx.state !== "running") return;
    const volume = (spec.volume ?? 1) * (options.volume ?? 1);
    if (volume < 0.01) return;
    const list = this.load(id);
    const buffer = list?.[Math.floor(Math.random() * list.length)];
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
    if (!ctx || !this.bed) return;
    const now = ctx.currentTime;
    if (now < this.duckUntil && depth <= this.duckDepth) {
      this.duckUntil = Math.max(this.duckUntil, now + seconds);
    } else {
      this.duckDepth = depth;
      this.duckUntil = now + seconds;
    }
    const level = this.soundsOn ? 1 - this.duckDepth : 0;
    this.bed.gain.cancelScheduledValues(now);
    this.bed.gain.setTargetAtTime(level, now, 0.05);
    this.bed.gain.setTargetAtTime(this.soundsOn ? 1 : 0, this.duckUntil, 0.4);
  }

  /** Loops a sound as the background of the scene (undefined: silence), fading over. */
  ambience(id: string | undefined): void {
    if (id === this.ambienceId) return;
    this.ambienceId = id;
    this.stopAmbience();
    this.startAmbience();
  }

  private stopAmbience(): void {
    const ctx = this.ctx;
    const node = this.ambienceNode;
    if (!ctx || !node) return;
    node.gain.gain.setTargetAtTime(0, ctx.currentTime, AMBIENCE_FADE / 4);
    node.source.stop(ctx.currentTime + AMBIENCE_FADE * 2);
    this.ambienceNode = undefined;
  }

  private startAmbience(): void {
    const ctx = this.ctx;
    const id = this.ambienceId;
    if (!ctx || !this.bed || !this.soundsOn || id === undefined || this.ambienceNode) return;
    const buffer = this.load(id)?.[0];
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(this.specs[id]?.volume ?? 1, ctx.currentTime, AMBIENCE_FADE / 4);
    source.connect(gain).connect(this.bed);
    source.start();
    this.ambienceNode = { source, gain };
  }
}
