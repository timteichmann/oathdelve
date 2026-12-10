// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { damageEnemy, Source } from "../../sim/defense.ts";
import { Enemy } from "../../sim/enemies.ts";
import { generateMine } from "../../sim/generate.ts";
import { World } from "../../sim/world.ts";
import { clock, nextSpeed, roman, tale } from "./hud.ts";

describe("hud helpers", () => {
  it("writes tiers as roman numerals", () => {
    expect([0, 1, 2, 3, 4, 5, 9, 10, 14].map(roman)).toEqual(["-", "I", "II", "III", "IV", "V", "IX", "X", "XIV"]);
  });

  it("formats steps as minutes and seconds", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(60 * 75)).toBe("1:15");
  });

  it("cycles the speed through 1x, 2x, 4x, 8x and back", () => {
    expect([1, 2, 4, 8].map(nextSpeed)).toEqual([2, 4, 8, 1]);
  });
});

describe("the dive's tale", () => {
  it("tells the closest shave, the kills by kind, who dealt the damage, the hero and the fallen", () => {
    const world = new World({ width: 64, height: 96, seed: 1, offers: false });
    generateMine(world);
    world.spawnDwarves(3);
    world.lowestCamp = 0.18;
    for (let k = 0; k < 3; k++) damageEnemy(world, world.enemies.spawn(world.campX + 0.5, world.campY + 2.5, Enemy.Goblin, 5), 9, Source.Guard);
    damageEnemy(world, world.enemies.spawn(world.campX + 0.5, world.campY + 2.5, Enemy.Lurker, 5), 9);
    world.dwarves.units[1] = 40;
    world.fallen.push(2);
    const lines = tale(world, ["Gimra", "Borin", "Orla"]).map((l) => l.text);
    expect(lines[0]).toContain("18%");
    expect(lines.some((l) => l.includes("Goblins 3") && l.includes("Lurkers 1"))).toBe(true);
    expect(lines.some((l) => l.includes("bolts 5") && l.includes("guards 15"))).toBe(true);
    expect(lines.some((l) => l.includes("Borin"))).toBe(true);
    expect(lines.some((l) => l.includes("Fallen: Orla"))).toBe(true);
  });
});
