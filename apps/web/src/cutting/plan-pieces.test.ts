import { describe, expect, it } from "vitest";
import { piecesFromPlan } from "./plan-pieces";
import type { Snapshot } from "./plan";

const place = (label: string, lengthIn: number, widthIn: number, rotated = false) => ({ id: label, label, xIn: 0, yIn: 0, lengthIn, widthIn, rotated });
const sheet = (placements: ReturnType<typeof place>[]) => ({ index: 1, lengthIn: 97, widthIn: 49, placements, cuts: [], partSqIn: 0, offcutSqIn: 0 });
const plan = (...sheets: ReturnType<typeof sheet>[]): Snapshot => ({ version: 1, title: "T", kerf: 0.125, trim: 0, metric: false, sheets });

describe("piecesFromPlan", () => {
  it("counts identical panels across sheets as one piece with a quantity", () => {
    const parts = piecesFromPlan(plan(sheet([place("Side", 30, 23), place("Side", 30, 23)]), sheet([place("Side", 30, 23), place("Shelf", 34, 22)])));
    expect(parts.map(({ label, lengthIn, widthIn, qty }) => ({ label, lengthIn, widthIn, qty }))).toEqual([
      { label: "Side", lengthIn: 30, widthIn: 23, qty: 3 },
      { label: "Shelf", lengthIn: 34, widthIn: 22, qty: 1 },
    ]);
  });

  it("restores the size of a panel the plan turned", () => {
    const parts = piecesFromPlan(plan(sheet([place("Side", 23, 30, true), place("Side", 30, 23)])));
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ lengthIn: 30, widthIn: 23, qty: 2 });
  });

  it("names unlabeled panels, skips empty sizes and gives each piece its own id without banding or grain lock", () => {
    const parts = piecesFromPlan(plan(sheet([place(" ", 10, 5), place("Gap", 0, 5), place("Back", 20, 10)])));
    expect(parts.map((p) => p.label)).toEqual(["Panel", "Back"]);
    expect(new Set(parts.map((p) => p.id)).size).toBe(2);
    expect(parts.every((p) => !p.grain && p.bandLong === 0 && p.bandShort === 0)).toBe(true);
  });
});
