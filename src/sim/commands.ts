// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Everything from outside that changes the simulation arrives as a command
// for a particular step. The applied commands form a log; replaying the
// log from the same seed reproduces the dive exactly.

export type Command =
  /** Where the player points the band now: -64..64 each way (0, 0 = stand still). Only changes are logged. */
  | { readonly kind: "move"; readonly x: number; readonly y: number }
  /** Debug: break the tile at (x, y) open. */
  | { readonly kind: "dig"; readonly x: number; readonly y: number }
  /** Climb out at the shaft without the Heartstone (keeps half the loot). */
  | { readonly kind: "leave" }
  /** Take card `option` of the current level-up offer. */
  | { readonly kind: "choose"; readonly option: number }
  /** Take option `option` (0 or 1) of the incident waiting for a decision. */
  | { readonly kind: "decide"; readonly option: number }
  /** Swear Oath `option` of the offered three. */
  | { readonly kind: "swear"; readonly option: number }
  /** Before the dive: take boon `boon` of the offered ones and arm the leader with `weapon`. */
  | { readonly kind: "muster"; readonly boon: number; readonly weapon: string };

export interface LoggedCommand {
  readonly step: number;
  readonly command: Command;
}
