import { describe, expect, it } from "vitest";
import { optimizeGroups } from "./groups.js";
import type { GroupInput, GroupSize } from "./groups.js";
import { optimize } from "./optimize.js";
import type { CutPart } from "./types.js";

const FULL: GroupSize = { id: "4x8", lengthIn: 96, widthIn: 48, trimIn: 0.5, cost: 50 };
const BIG: GroupSize = { id: "5x10", lengthIn: 120, widthIn: 60, trimIn: 0.5, cost: 90 };

function group(parts: CutPart[], sizes: GroupSize[], extra: Partial<GroupInput> = {}): GroupInput {
  return { key: "g", label: "Group", grain: false, parts, sizes, ...extra };
}
function run(g: GroupInput, goals?: readonly string[], mode: "cnc" | "panel_saw" = "cnc") {
  return optimizeGroups({ groups: [g], kerfIn: 0.125, mode }, goals);
}

describe("optimizeGroups", () => {
  it("one group with one size equals optimize()", () => {
    const parts: CutPart[] = [
      { id: "side", label: "side", lengthIn: 80, widthIn: 24, qty: 2 },
      { id: "shelf", label: "shelf", lengthIn: 30, widthIn: 23.25, qty: 4 },
    ];
    const out = run(group(parts, [FULL]));
    const direct = optimize({
      parts,
      stock: { lengthIn: 96, widthIn: 48, quantity: "unlimited", cost: 50 },
      kerfIn: 0.125,
      trimIn: 0.5,
      mode: "cnc",
      grain: false,
    });
    expect(out.groups[0].result).toEqual(direct);
    expect(out.groups[0].chosenSizeId).toBe("4x8");
    expect(out.groups[0].cost).toBe(direct.sheetCount * 50);
    expect(out.totals.partCount).toBe(6);
    expect(out.totals.cost).toBe(out.groups[0].cost);
  });

  it("picks the bigger sheet when it needs fewer sheets", () => {
    const parts: CutPart[] = [{ id: "p", label: "panel", lengthIn: 58, widthIn: 40, qty: 3 }];
    const out = run(group(parts, [FULL, BIG]));
    const alt = Object.fromEntries(out.groups[0].alternatives.map((a) => [a.sizeId, a.sheetCount]));
    expect(alt["5x10"]).toBeLessThan(alt["4x8"]);
    expect(out.groups[0].chosenSizeId).toBe("5x10");
  });

  it("decides equal sheet counts by cost", () => {
    const parts: CutPart[] = [{ id: "p", label: "panel", lengthIn: 30, widthIn: 20, qty: 2 }];
    const cheap: GroupSize = { ...BIG, id: "cheap", cost: 20 };
    const out = run(group(parts, [{ ...FULL, id: "dear", cost: 80 }, cheap]));
    const [a, b] = out.groups[0].alternatives;
    expect(a.sheetCount).toBe(b.sheetCount);
    expect(out.groups[0].chosenSizeId).toBe("cheap");
    expect(out.groups[0].priceNeeded).toBe(false);
  });

  it("flags priceNeeded on a null cost and nulls the total", () => {
    const parts: CutPart[] = [{ id: "p", label: "panel", lengthIn: 30, widthIn: 20, qty: 2 }];
    const known = optimizeGroups({
      groups: [group(parts, [{ ...FULL, cost: null }]), { ...group(parts, [FULL]), key: "h" }],
      kerfIn: 0.125,
      mode: "cnc",
    });
    expect(known.groups[0].priceNeeded).toBe(true);
    expect(known.groups[0].cost).toBeNull();
    expect(known.groups[1].priceNeeded).toBe(false);
    expect(known.totals.cost).toBeNull();
    // A known cost wins the tie against an unknown one.
    const tie = run(group(parts, [{ ...FULL, id: "unknown", cost: null }, { ...BIG, id: "known", cost: 99 }]));
    expect(tie.groups[0].chosenSizeId).toBe("known");
    expect(tie.groups[0].priceNeeded).toBe(false);
  });

  it("never rotates parts in a grain group", () => {
    // 55 wide only fits a 48-wide sheet if turned.
    const parts: CutPart[] = [{ id: "p", label: "panel", lengthIn: 20, widthIn: 55, qty: 1 }];
    const free = run(group(parts, [FULL]));
    expect(free.groups[0].unplaced).toHaveLength(0);
    expect(free.groups[0].result.sheets[0].placements[0].rotated).toBe(true);
    const grain = run(group(parts, [FULL], { grain: true }));
    expect(grain.groups[0].unplaced).toHaveLength(1);
    expect(grain.totals.partCount).toBe(0);
    const ok = run(group(parts, [FULL, BIG], { grain: true }));
    expect(ok.groups[0].chosenSizeId).toBe("5x10");
    for (const sheet of ok.groups[0].result.sheets) for (const p of sheet.placements) expect(p.rotated).toBe(false);
  });

  it("uses another size when a part is too big for one", () => {
    const parts: CutPart[] = [{ id: "top", label: "top", lengthIn: 110, widthIn: 30, qty: 1 }];
    const out = run(group(parts, [FULL, BIG]));
    expect(out.groups[0].chosenSizeId).toBe("5x10");
    expect(out.groups[0].unplaced).toHaveLength(0);
    expect(out.groups[0].alternatives.find((a) => a.sizeId === "4x8")).toBeDefined();
  });

  it("reports parts that fit no size with the largest usable size", () => {
    const parts: CutPart[] = [
      { id: "top", label: "top", lengthIn: 130, widthIn: 30, qty: 1 },
      { id: "ok", label: "ok", lengthIn: 20, widthIn: 20, qty: 1 },
    ];
    const out = run(group(parts, [FULL, BIG]));
    const g = out.groups[0];
    expect(g.unplaced).toHaveLength(1);
    expect(g.unplaced[0].id).toBe("top");
    expect(g.unplaced[0].reason).toContain("5x10");
    expect(g.unplaced[0].reason).toContain("119 x 59");
    expect(out.totals.partCount).toBe(1);
  });

  it("names the size that would fit when only the chosen one cannot", () => {
    const parts: CutPart[] = [{ id: "top", label: "top", lengthIn: 110, widthIn: 30, qty: 1 }];
    const out = run(group(parts, [FULL]));
    expect(out.groups[0].unplaced[0].reason).toContain("4x8");
    const mixed = run(group(parts, [FULL, { ...BIG, quantity: 0 }]));
    expect(mixed.groups[0].unplaced).toHaveLength(1);
  });

  it("goal order with fewest_cuts first changes the choice", () => {
    const parts: CutPart[] = [
      { id: "a", label: "a", lengthIn: 40, widthIn: 20, qty: 5 },
      { id: "b", label: "b", lengthIn: 24, widthIn: 18, qty: 7 },
    ];
    const s1: GroupSize = { id: "s1", lengthIn: 96, widthIn: 48, trimIn: 0.5, cost: 50 };
    const s2: GroupSize = { id: "s2", lengthIn: 100, widthIn: 50, trimIn: 0.5, cost: 40 };
    // Panel saw: s2 needs 2 sheets (but 21 cuts), s1 needs 3 sheets (19 cuts).
    const byDefault = run(group(parts, [s1, s2]), undefined, "panel_saw");
    expect(byDefault.groups[0].chosenSizeId).toBe("s2");
    const cutsFirst = run(group(parts, [s1, s2]), ["fewest_cuts"], "panel_saw");
    expect(cutsFirst.groups[0].chosenSizeId).toBe("s1");
    expect(cutsFirst.groups[0].result.cutCount).toBeLessThan(byDefault.groups[0].result.cutCount);
  });
});
