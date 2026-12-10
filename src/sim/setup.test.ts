// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { canDecide } from "./incidents.ts";
import { RUNES, runeStrength } from "./runes.ts";
import { HALL_HP, type MissionSetup, SMELTER_BALLISTAS, SMELTER_BOLTS, SMITHY_GUARD, SMITHY_MINING, startMission } from "./setup.ts";
import { CAMP_HP, STEPS_PER_SECOND } from "./world.ts";

const plain: MissionSetup = { seed: 3, depth: 1, dwarves: 5, hall: 1, smithy: 0, smelter: 0, runes: [] };

describe("startMission", () => {
  it("applies the town's gear and the runes", () => {
    const { world } = startMission({ ...plain, hall: 3, smithy: 2, smelter: 5, runes: [{ id: "algiz", rank: 1 }, { id: "berkano", rank: 1 }, { id: "nonsense", rank: 1 }] });
    expect(world.campMaxHp).toBe(CAMP_HP + 2 * HALL_HP + 40);
    expect(world.campHp).toBe(world.campMaxHp);
    expect(world.dwarves.count).toBe(6);
    expect(world.mods.minePower).toBeCloseTo(1 + 2 * SMITHY_MINING);
    expect(world.mods.guardDamage).toBe(2 * SMITHY_GUARD);
    expect(world.mods.ballistaDamage).toBe(5 * SMELTER_BOLTS);
    expect(world.mods.ballistas).toBe(1 + SMELTER_BALLISTAS.length);
    expect(world.runes).toEqual(["algiz", "berkano"]);
  });

  it("makes runes stronger with their rank", () => {
    const one = startMission({ ...plain, runes: [{ id: "uruz", rank: 1 }] }).world;
    const five = startMission({ ...plain, runes: [{ id: "uruz", rank: 5 }] }).world;
    expect(one.mods.minePower).toBeCloseTo(1.3);
    expect(five.mods.minePower).toBeCloseTo(1 + 0.3 * runeStrength(5));
    expect(startMission({ ...plain, runes: [{ id: "uruz", rank: 0 }] }).world.runes).toEqual([]);
  });

  it("gives every rune an effect", () => {
    const base = JSON.stringify(startMission(plain).world.mods);
    for (const rune of RUNES) {
      const { world } = startMission({ ...plain, runes: [{ id: rune.id, rank: 1 }] });
      const changed =
        JSON.stringify(world.mods) !== base || world.campMaxHp !== CAMP_HP || world.dwarves.count !== 5 || world.pendingLevelUps > 0;
      expect(changed, rune.id).toBe(true);
    }
  });

  it("replays from the setup and the log, cards and incidents too", () => {
    const setup: MissionSetup = { seed: 8, depth: 1, dwarves: 6, hall: 2, smithy: 1, smelter: 3, runes: [{ id: "jera", rank: 2 }, { id: "thurisaz", rank: 1 }] };
    const live = startMission(setup).world;
    for (let s = 0; s < 3 * 60 * STEPS_PER_SECOND && live.status === "running"; s++) {
      if (live.offer.length > 0) live.enqueue({ kind: "choose", option: live.step % live.offer.length });
      if (live.incident >= 0) live.enqueue({ kind: "decide", option: live.step % 2 === 0 && canDecide(live, 0) ? 0 : 1 });
      live.update();
    }
    const replay = startMission(setup).world;
    for (const entry of live.log) replay.schedule(entry.step, entry.command);
    // Paused steps differ in number (a replay applies a pause's choices at
    // once), so compare at the same simulation step.
    while (replay.step < live.step && replay.status === "running") replay.update();
    expect(live.decisions.length).toBeGreaterThan(0);
    expect(replay.hash()).toBe(live.hash());
  });
});
