// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Renders the game's sounds off the main thread (see workerRenderer in
// engine/audio.ts), so the game keeps its frame rate meanwhile.

import { SOUND_SPECS, type SoundId } from "./art/sounds.ts";
import { soundSeed } from "./engine/audio.ts";
import { Synth } from "./engine/synth.ts";

addEventListener("message", (event: MessageEvent<{ n: number; id: SoundId; variant: number; rate: number }>) => {
  const { n, id, variant, rate } = event.data;
  try {
    const samples = SOUND_SPECS[id].render(new Synth(rate, soundSeed(id, variant)), variant);
    postMessage({ n, samples }, { transfer: [samples.buffer] });
  } catch (error) {
    postMessage({ n, error: String(error) });
  }
});
