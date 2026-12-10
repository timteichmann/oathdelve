// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Everything from outside that changes the simulation arrives as a command
// for a particular step. The applied commands form a log; replaying the
// log from the same seed reproduces the mission exactly.

import type { PlacedItem, ShopItem } from "./actions.ts";

export type Command =
  /** Debug: break the tile at (x, y) open. */
  | { readonly kind: "dig"; readonly x: number; readonly y: number }
  /** Order rock tile (x, y) dug (`on`) or take the order back: dwarves only dig ordered rock. */
  | { readonly kind: "mark"; readonly x: number; readonly y: number; readonly on: boolean }
  /** Order a stone wall built on open tile (x, y) (`on`), or take the order back. */
  | { readonly kind: "wall"; readonly x: number; readonly y: number; readonly on: boolean }
  /** Call the dwarves back up the shaft: the mission ends once all are back. */
  | { readonly kind: "recall" }
  /** Take card `option` of the current level-up offer. */
  | { readonly kind: "choose"; readonly option: number }
  /** Take option `option` (0 or 1) of the incident waiting for a decision. */
  | { readonly kind: "decide"; readonly option: number }
  /** Swear Oath `option` of the offered three. */
  | { readonly kind: "swear"; readonly option: number }
  /** Have `count` dwarves stand guard at the camp; the rest mine. */
  | { readonly kind: "guards"; readonly count: number }
  /** Have `count` of the dwarves that are not guards prospect for ore and vaults instead of delving. */
  | { readonly kind: "prospectors"; readonly count: number }
  /** Set off a blasting charge (banked coal) at rock tile (x, y). */
  | { readonly kind: "blast"; readonly x: number; readonly y: number }
  /** Sound the rally horn: every dwarf to the camp for a while. */
  | { readonly kind: "rally" }
  /** Buy something for the camp with banked loot. */
  | { readonly kind: "buy"; readonly item: ShopItem }
  /** Buy a ballista or spikes for open tile (x, y) out in the mine. */
  | { readonly kind: "place"; readonly item: PlacedItem; readonly x: number; readonly y: number };

export interface LoggedCommand {
  readonly step: number;
  readonly command: Command;
}
