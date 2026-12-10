// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { joinBand } from "../../sim/band.ts";
import { Enemy } from "../../sim/enemies.ts";
import { Tile } from "../../sim/tilemap.ts";
import { damageEnemy } from "../../sim/weapons.ts";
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

  it("cycles the speed through 1x, 2x, 4x and back", () => {
    expect([1, 2, 4].map(nextSpeed)).toEqual([2, 4, 1]);
  });
});

describe("the dive's tale", () => {
  it("tells the closest shave, the kills by kind, the damage, the rescued, the hero and the fallen", () => {
    const world = new World({ width: 30, height: 20, seed: 1, offers: false });
    for (let y = 1; y < 19; y++) for (let x = 1; x < 29; x++) world.map.set(x, y, Tile.Floor);
    world.bandMax = 3;
    for (let k = 0; k < 3; k++) joinBand(world, 10.5, 10.5);
    world.lowestBand = 0.18;
    for (let k = 0; k < 3; k++) damageEnemy(world, world.enemies.spawn(12.5, 10.5, Enemy.Goblin, 5), 9);
    damageEnemy(world, world.enemies.spawn(12.5, 10.5, Enemy.Lurker, 5), 9);
    world.damageTaken = 12;
    world.rescued = 2;
    world.band.units[1] = 40;
    world.fallen.push(2);
    const lines = tale(world, ["Gimra", "Borin", "Orla"]).map((l) => l.text);
    expect(lines[0]).toContain("18%");
    expect(lines.some((l) => l.includes("Goblins 3") && l.includes("Lurkers 1"))).toBe(true);
    expect(lines.some((l) => l.includes("dealt 20") && l.includes("taken 12"))).toBe(true);
    expect(lines.some((l) => l.includes("freed: 2"))).toBe(true);
    expect(lines.some((l) => l.includes("Borin"))).toBe(true);
    expect(lines.some((l) => l.includes("Fallen: Orla"))).toBe(true);
  });
});
