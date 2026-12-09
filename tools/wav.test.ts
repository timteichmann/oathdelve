// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { encodeWav } from "./wav.ts";

describe("encodeWav", () => {
  it("writes a mono 16-bit PCM header and clamped samples", () => {
    const bytes = encodeWav(new Float32Array([0, 1, -1, 2]), 48000);
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...bytes.subarray(8, 16))).toBe("WAVEfmt ");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(40, true)).toBe(8);
    expect([0, 1, 2, 3].map((k) => view.getInt16(44 + k * 2, true))).toEqual([0, 32767, -32767, 32767]);
  });
});
