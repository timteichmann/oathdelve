// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// The town in layers for drawing in depth order: the ground (everything
// flat, baked whole) and the things standing up from it (houses, trees,
// lamps, the well, the gate, the headframe, ruins), each baked on its own,
// cropped to what it covers, with its foot line. Folk and animals walking
// among them are drawn between the props whose feet are behind and in
// front of theirs.

import { bake, release } from "../../engine/bake.ts";
import type { BuildingId } from "../../core/progress.ts";
import { Painter } from "../../art/paint.ts";
import { paintTown, TOWN_H, TOWN_W } from "../../art/town.ts";

export interface TownProp {
  readonly image: ImageBitmap;
  /** Top-left corner in town pixels. */
  readonly x: number;
  readonly y: number;
  /** Where it meets the ground (larger is nearer). */
  readonly foot: number;
}

export interface TownPicture {
  readonly ground: ImageBitmap;
  /** Sorted by foot, back to front. */
  readonly props: readonly TownProp[];
}

/** Bakes the town's layers for the building levels; rebuilt only when they change. */
export class TownLayers {
  private picture: TownPicture | undefined;
  private key = "";

  get(levels: Readonly<Record<BuildingId, number>>): TownPicture {
    const key = Object.values(levels).join(",");
    if (this.picture && key === this.key) return this.picture;
    this.clear();
    const scratch = new OffscreenCanvas(TOWN_W, TOWN_H);
    const sctx = scratch.getContext("2d", { willReadFrequently: true });
    if (!sctx) throw new Error("OffscreenCanvas 2D is not available");
    const props: TownProp[] = [];
    const ground = bake(TOWN_W, TOWN_H, (ctx) =>
      paintTown(ctx, levels, undefined, (foot, paint) => {
        sctx.clearRect(0, 0, TOWN_W, TOWN_H);
        paint(new Painter(sctx));
        const box = opaqueBox(sctx.getImageData(0, 0, TOWN_W, TOWN_H).data, TOWN_W, TOWN_H);
        if (!box) return;
        const [x, y, w, h] = box;
        props.push({ image: bake(w, h, (c) => c.drawImage(scratch, x, y, w, h, 0, 0, w, h)), x, y, foot });
      }),
    );
    // Stable: things on the same line keep their painting order.
    props.sort((a, b) => a.foot - b.foot);
    this.picture = { ground, props };
    this.key = key;
    return this.picture;
  }

  clear(): void {
    if (!this.picture) return;
    release(this.picture.ground);
    for (const prop of this.picture.props) release(prop.image);
    this.picture = undefined;
  }
}

/** The smallest box [x, y, w, h] holding every pixel that is not fully transparent, if any. */
export function opaqueBox(data: Uint8ClampedArray, width: number, height: number): [number, number, number, number] | undefined {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if ((data[row + x * 4 + 3] ?? 0) === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? undefined : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}
