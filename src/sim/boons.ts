// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Boons: before a dive the player takes one of three, offered at random
// (from the Oath stream, so they never change the rest of the dice). With
// the weapon the leader takes and the rolls on its numbers, they make
// every start a little different. Names and texts live in the language
// files under boon.<id>.name/.text.

import { toughen } from "./band.ts";
import type { World } from "./world.ts";

export interface Boon {
  readonly id: string;
  readonly apply: (world: World) => void;
}

export const BOONS: readonly Boon[] = [
  { id: "tough", apply: (w) => toughen(w, 12) },
  { id: "swift", apply: (w) => void (w.mods.speed *= 1.15) },
  { id: "keen", apply: (w) => void (w.mods.damage *= 1.25) },
  { id: "delver", apply: (w) => void (w.mods.minePower *= 1.3) },
  { id: "lucky", apply: (w) => void ((w.mods.luck += 0.5), (w.mods.extraChoices += 1)) },
  { id: "scholar", apply: (w) => void (w.mods.xp *= 1.25) },
  { id: "armoured", apply: (w) => void (w.mods.armor += 1) },
  { id: "greedy", apply: (w) => void (w.mods.yield *= 1.2) },
];

/** Boons offered at once. */
export const BOON_CHOICES = 3;

/** Offers BOON_CHOICES different boons. */
export function offerBoons(world: World): void {
  const pool = BOONS.map((_, i) => i);
  const offer: number[] = [];
  for (let k = 0; k < BOON_CHOICES && pool.length > 0; k++) offer.push(pool.splice(world.oathRng.int(pool.length), 1)[0] ?? 0);
  world.boonOffer = offer;
}
