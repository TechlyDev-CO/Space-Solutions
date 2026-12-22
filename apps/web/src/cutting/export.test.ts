import { describe, expect, it } from "vitest";
import { optimizeGroups } from "@cabinet-studio/cutlist";
import { cutQueueCsv, layoutDxf, type ExportSheet } from "./export";
import { grainLocked, metricsFor, phaseOf, sourceId } from "./metrics";

const sheet: ExportSheet = {
  index: 1,
  lengthIn: 96,
  widthIn: 48,
  partSqIn: 30 * 24 + 20 * 10,
  placements: [
    { id: "a#0", label: "Side", xIn: 0.5, yIn: 0.5, lengthIn: 30, widthIn: 24, rotated: false },
    { id: "b#0", label: '=HYPERLINK("x")', xIn: 31, yIn: 0.5, lengthIn: 20, widthIn: 10, rotated: false },
  ],
  cuts: [
    { kind: "through", x1: 0.5, y1: 24.5, x2: 95.5, y2: 24.5, label: "Rip" },
    { kind: "through", x1: 30.5, y1: 0.5, x2: 30.5, y2: 24.5, label: "Crosscut" },
  ],
};

describe("layoutDxf", () => {
  it("writes a closed R12 file with layers, flipped Y and one box per part", () => {
    const dxf = layoutDxf([sheet], { trimIn: 0.5, cuts: true });
    const lines = dxf.trim().split("\n");
    expect(lines.slice(-2)).toEqual(["0", "EOF"]);
    expect(dxf).toContain("AC1009");
    for (const layer of ["SHEET", "TRIM", "PARTS", "LABELS", "CUTS"]) expect(dxf).toContain("\n" + layer + "\n");
    // 4 sheet + 4 trim + 8 parts + 2 cuts
    expect(dxf.split("\nLINE\n").length - 1).toBe(18);
    // Side sits against the top edge: bottom-left corner at y = 48 - 0.5 - 24 = 23.5
    expect(dxf).toContain("\n10\n0.5\n20\n23.5\n");
  });
  it("converts to millimeters and offsets later sheets", () => {
    const dxf = layoutDxf([sheet, { ...sheet, index: 2 }], { metric: true });
    expect(dxf).toContain("\n70\n4\n");
    expect(dxf).toContain("\n10\n2438.4\n"); // 96 in
    const second = layoutDxf([sheet, { ...sheet, index: 2 }], { metric: true, only: 2 });
    expect(second.split("\nLINE\n").length).toBeLessThan(dxf.split("\nLINE\n").length);
  });
  it("keeps odd labels on one line", () => {
    const dxf = layoutDxf([{ ...sheet, placements: [{ ...sheet.placements[0], label: "a\nb" }] }]);
    expect(dxf).toContain("\n1\na b\n");
  });
});

describe("cutQueueCsv", () => {
  it("lists cuts in saw order and neutralizes formulas", () => {
    const rows = cutQueueCsv([sheet], 0.5).trim().split("\n");
    expect(rows[0]).toBe("sheet,step,phase,cut,from_x_in,from_y_in,to_x_in,to_y_in,length_in");
    expect(rows[1]).toBe("1,1,Big cut,Rip,0.5,24.5,95.5,24.5,95");
    expect(rows[2]).toBe("1,2,Branch,Crosscut,30.5,0.5,30.5,24.5,24");
  });
});

describe("metrics", () => {
  const request = {
    kerfIn: 0.125,
    mode: "panel_saw" as const,
    groups: [
      {
        key: "m:c",
        label: "Melamine",
        grain: false,
        parts: [
          { id: "side", label: "Side", lengthIn: 80, widthIn: 24, qty: 2 },
          { id: "shelf", label: "Shelf", lengthIn: 30, widthIn: 23, qty: 4, grain: true },
        ],
        sizes: [{ id: "96x48", lengthIn: 96, widthIn: 48, trimIn: 0, cost: 50 }],
      },
    ],
  };
  const group = optimizeGroups(request).groups[0];
  it("counts what the optimizer placed", () => {
    const m = metricsFor([group], [
      { id: "side", qty: 2, lengthIn: 80, widthIn: 24, bandLong: 1, bandShort: 0, grain: false },
      { id: "shelf", qty: 4, lengthIn: 30, widthIn: 23, bandLong: 1, bandShort: 1, grain: true },
    ]);
    expect(m.parts).toBe(6);
    expect(m.sheets).toBe(group.sheetCount);
    expect(m.yieldPct).toBeGreaterThan(0);
    expect(m.yieldPct + m.offcutPct).toBeCloseTo(100, 0);
    expect(m.bandIn).toBe(80 * 2 + (30 + 23) * 4);
  });
  it("reads grain lock from the group's pieces", () => {
    expect(grainLocked(group, [{ id: "side", qty: 1, lengthIn: 1, widthIn: 1, bandLong: 0, bandShort: 0, grain: false }])).toBe(false);
    expect(grainLocked(group, undefined)).toBeNull();
  });
  it("splits big cuts from branches and maps placed copies to pieces", () => {
    expect(sourceId("p-1#3")).toBe("p-1");
    expect(phaseOf({ kind: "through", x1: 0, y1: 5, x2: 96, y2: 5, label: "x" }, { lengthIn: 96, widthIn: 48 })).toBe("big");
    expect(phaseOf({ kind: "through", x1: 5, y1: 0, x2: 5, y2: 10, label: "x" }, { lengthIn: 96, widthIn: 48 })).toBe("branch");
  });
});
