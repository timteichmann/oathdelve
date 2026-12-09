// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { VoiceTable } from "./audio.ts";

const rules = (priority: number, max = 3, cooldown = 0): { priority: number; max: number; cooldown: number } => ({ priority, max, cooldown });

describe("voice table", () => {
  it("throttles each sound by its cooldown", () => {
    const table = new VoiceTable(8);
    expect(table.admit("hit", rules(1, 3, 50), 0, 100)).toBeDefined();
    expect(table.admit("hit", rules(1, 3, 50), 20, 100)).toBeUndefined();
    expect(table.admit("shot", rules(1, 3, 50), 20, 100)).toBeDefined();
    expect(table.admit("hit", rules(1, 3, 50), 50, 100)).toBeDefined();
  });

  it("replaces the oldest copy when a sound has too many", () => {
    const table = new VoiceTable(8);
    const stopped: number[] = [];
    for (let k = 0; k < 2; k++) {
      const voice = table.admit("pick", rules(0, 2), k, 1000);
      if (voice) voice.stop = () => stopped.push(k);
    }
    expect(table.admit("pick", rules(0, 2), 5, 1000)).toBeDefined();
    expect(stopped).toEqual([0]);
    expect(table.voices.map((v) => v.start)).toEqual([1, 5]);
  });

  it("lets important sounds take the place of minor ones, never the other way", () => {
    const table = new VoiceTable(3);
    const stopped: string[] = [];
    for (const [sound, priority] of [["a", 2], ["b", 0], ["c", 0]] as const) {
      const voice = table.admit(sound, rules(priority), 0, 1000);
      if (voice) voice.stop = () => stopped.push(sound);
    }
    expect(table.admit("d", rules(3), 1, 1000)).toBeDefined();
    expect(stopped).toEqual(["b"]);
    // Only priority-2 and -3 voices are left besides c (0): a minor sound takes c's place...
    expect(table.admit("e", rules(0), 2, 1000)).toBeDefined();
    expect(stopped).toEqual(["b", "c"]);
    // ...but once only more important ones play, it is dropped.
    table.voices.splice(table.voices.findIndex((v) => v.sound === "e"), 1);
    table.admit("f", rules(2), 3, 1000);
    expect(table.admit("g", rules(1), 4, 1000)).toBeUndefined();
  });

  it("frees the voices of sounds that ended", () => {
    const table = new VoiceTable(1);
    table.admit("a", rules(3), 0, 100);
    expect(table.admit("b", rules(0), 50, 100)).toBeUndefined();
    expect(table.admit("b", rules(0), 100, 100)).toBeDefined();
  });
});
