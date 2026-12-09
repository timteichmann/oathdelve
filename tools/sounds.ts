// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Renders every sound of the game to WAV files, to listen to them outside
// the game (each variant, at the sound's volume in the mix; ambience twice
// in a row, to hear the loop's seam; music at its own rate):
//
//   node tools/sounds.ts [directory] [name filter]

import { mkdirSync, writeFileSync } from "node:fs";
import { SOUND_SPECS } from "../src/art/sounds.ts";
import type { SoundSpec } from "../src/engine/audio.ts";
import { Synth } from "../src/engine/synth.ts";
import { encodeWav } from "./wav.ts";

const RATE = 48000;
const directory = process.argv[2] ?? "/tmp/oathdelve-sounds";
const filter = process.argv[3] ?? "";
mkdirSync(directory, { recursive: true });
for (const [id, spec] of Object.entries(SOUND_SPECS) as [string, SoundSpec][]) {
  if (!id.includes(filter)) continue;
  const rate = Math.min(spec.rate ?? RATE, RATE);
  for (let v = 0; v < (spec.variants ?? 1); v++) {
    let samples = spec.render(new Synth(rate, 1 + v), v);
    if (id.startsWith("amb.") || spec.music) {
      const twice = new Float32Array(samples.length * 2);
      twice.set(samples);
      twice.set(samples, samples.length);
      samples = twice;
    }
    const volume = spec.volume ?? 1;
    const path = `${directory}/${id}${(spec.variants ?? 1) > 1 ? `.${v + 1}` : ""}.wav`;
    writeFileSync(path, encodeWav(samples.map((x) => x * volume), rate));
    process.stdout.write(`${path}  ${(samples.length / rate).toFixed(2)} s\n`);
  }
}
