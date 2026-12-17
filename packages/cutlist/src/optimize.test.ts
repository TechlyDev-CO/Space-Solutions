import { describe, expect, it } from "vitest";
import { optimize } from "./optimize.js";
import type { CutPart, CutRequest } from "./types.js";

/**
 * Sheet ceilings are a reference MaxRects packer (rectpack MaxRects-BSSF,
 * area sort, same kerf and trim) measured on 2026-12-10. CNC may use fewer sheets.
 * It may not use more. Panel saw is not scored against these ceilings.
 */
const TODAY: Record<string, number> = {
  "synth-trim0": 2,
  "synth-trim05": 3,
  "one-shelf": 1,
  "seven-partitions": 4,
  "generated-closet": 8,
  "grain-sides": 4,
};

const SYNTH: CutPart[] = [
  { id: "side", label: "side", lengthIn: 80, widthIn: 24, qty: 2 },
  { id: "shelf", label: "shelf", lengthIn: 30, widthIn: 23.25, qty: 4 },
  { id: "rail", label: "rail", lengthIn: 18, widthIn: 12, qty: 6 },
];

function job(name: keyof typeof TODAY, extra: Partial<CutRequest> = {}): CutRequest {
  const common = {
    kerfIn: 0.125,
    trimIn: 0,
    mode: "cnc" as const,
    stock: { lengthIn: 96, widthIn: 48, quantity: "unlimited" as const, cost: null },
  };
  if (name === "synth-trim0") return { ...common, parts: SYNTH, ...extra };
  if (name === "synth-trim05") return { ...common, parts: SYNTH, trimIn: 0.5, ...extra };
  if (name === "one-shelf") {
    return {
      ...common,
      trimIn: 0.5,
      stock: { lengthIn: 97, widthIn: 49, quantity: "unlimited", cost: null },
      parts: [{ id: "s", label: "shelf", lengthIn: 36, widthIn: 14, qty: 1 }],
      ...extra,
    };
  }
  if (name === "seven-partitions") {
    return {
      ...common,
      trimIn: 0.5,
      stock: { lengthIn: 97, widthIn: 49, quantity: "unlimited", cost: null },
      parts: [{ id: "p", label: "part", lengthIn: 84, widthIn: 23.5, qty: 7 }],
      ...extra,
    };
  }
  if (name === "generated-closet") {
    return {
      ...common,
      trimIn: 0.5,
      parts: [
        { id: "side", label: "side", lengthIn: 84, widthIn: 23.5, qty: 4 },
        { id: "shelf", label: "shelf", lengthIn: 36, widthIn: 23.5, qty: 8 },
        { id: "top", label: "top", lengthIn: 72, widthIn: 23.5, qty: 2 },
        { id: "rail", label: "rail", lengthIn: 30, widthIn: 3.5, qty: 6 },
      ],
      ...extra,
    };
  }
  return {
    ...common,
    grain: true,
    parts: [
      { id: "side", label: "side", lengthIn: 80, widthIn: 24, qty: 4 },
      { id: "shelf", label: "shelf", lengthIn: 30, widthIn: 23, qty: 6 },
    ],
    ...extra,
  };
}

function overlaps(a: { xIn: number; yIn: number; lengthIn: number; widthIn: number }, b: typeof a): boolean {
  return a.xIn < b.xIn + b.lengthIn - 0.01 && b.xIn < a.xIn + a.lengthIn - 0.01 && a.yIn < b.yIn + b.widthIn - 0.01 && b.yIn < a.yIn + a.widthIn - 0.01;
}

describe("optimize", () => {
  it("keeps CNC at or under today's sheet count on the synthetic set", () => {
    for (const name of Object.keys(TODAY)) {
      const result = optimize(job(name as keyof typeof TODAY));
      expect(result.unplaced, name).toEqual([]);
      expect(result.sheetCount, name).toBeLessThanOrEqual(TODAY[name]);
    }
  });

  it("does not fail panel saw for using more sheets than MaxRects", () => {
    const cnc = optimize(job("synth-trim0"));
    const saw = optimize(job("synth-trim0", { mode: "panel_saw" }));
    expect(cnc.cutLengthIn).toBeCloseTo(1202, 0);
    expect(saw.unplaced).toEqual([]);
    expect(saw.sheetCount).toBeGreaterThan(0);
    expect(saw.cutCount).toBeGreaterThan(0);
    // The assertion that matters: this test never compares saw.sheetCount with cnc.sheetCount.
    expect(cnc.mode).toBe("cnc");
    expect(saw.mode).toBe("panel_saw");
  });

  it("places the synthetic job on a panel saw without overlapping parts", () => {
    for (const name of Object.keys(TODAY)) {
      const result = optimize(job(name as keyof typeof TODAY, { mode: "panel_saw" }));
      expect(result.unplaced, name).toEqual([]);
      for (const sheet of result.sheets) {
        for (const part of sheet.placements) {
          expect(part.xIn).toBeGreaterThanOrEqual(job(name as keyof typeof TODAY).trimIn - 0.001);
          expect(part.yIn).toBeGreaterThanOrEqual(job(name as keyof typeof TODAY).trimIn - 0.001);
          expect(part.xIn + part.lengthIn).toBeLessThanOrEqual(sheet.lengthIn - job(name as keyof typeof TODAY).trimIn + 0.02);
          expect(part.yIn + part.widthIn).toBeLessThanOrEqual(sheet.widthIn - job(name as keyof typeof TODAY).trimIn + 0.02);
        }
        for (let i = 0; i < sheet.placements.length; i++) {
          for (let j = i + 1; j < sheet.placements.length; j++) {
            expect(overlaps(sheet.placements[i], sheet.placements[j]), name).toBe(false);
          }
        }
        for (const cut of sheet.cuts) {
          expect(cut.kind).toBe("through");
          const horizontal = cut.y1 === cut.y2;
          const vertical = cut.x1 === cut.x2;
          expect(horizontal || vertical, name).toBe(true);
          for (const part of sheet.placements) {
            const slices = horizontal
              ? cut.y1 > part.yIn + 0.02 && cut.y1 < part.yIn + part.widthIn - 0.02 && rangesOverlap(cut.x1, cut.x2, part.xIn, part.xIn + part.lengthIn)
              : cut.x1 > part.xIn + 0.02 && cut.x1 < part.xIn + part.lengthIn - 0.02 && rangesOverlap(cut.y1, cut.y2, part.yIn, part.yIn + part.widthIn);
            expect(slices, `${name} ${cut.label}`).toBe(false);
          }
        }
      }
    }
  });

  it("trims a short part off the unused band of a taller shelf", () => {
    const result = optimize({
      mode: "panel_saw",
      kerfIn: 0.125,
      trimIn: 0,
      grain: true,
      stock: { lengthIn: 96, widthIn: 48, quantity: "unlimited", cost: null },
      parts: [
        { id: "tall", label: "tall", lengthIn: 40, widthIn: 20, qty: 1 },
        { id: "short", label: "short", lengthIn: 30, widthIn: 10, qty: 1 },
      ],
    });
    const sheet = result.sheets[0];
    const short = sheet.placements.find((part) => part.label === "short");
    expect(short).toBeTruthy();
    const edge = short!.yIn + short!.widthIn;
    const separates = sheet.cuts.some(
      (cut) =>
        Math.abs(cut.y1 - edge) < 0.2 &&
        Math.abs(cut.y2 - edge) < 0.2 &&
        Math.min(cut.x1, cut.x2) <= short!.xIn + 0.2 &&
        Math.max(cut.x1, cut.x2) >= short!.xIn + short!.lengthIn - 0.2,
    );
    expect(separates).toBe(true);
  });

  it("keeps grain-locked parts in their given orientation on a panel saw", () => {
    const result = optimize(job("grain-sides", { mode: "panel_saw" }));
    expect(result.unplaced).toEqual([]);
    const sides = result.sheets.flatMap((sheet) => sheet.placements).filter((part) => part.label === "side");
    expect(sides).toHaveLength(4);
    for (const side of sides) {
      expect(side.rotated).toBe(false);
      expect(side.lengthIn).toBeCloseTo(80, 1);
      expect(side.widthIn).toBeCloseTo(24, 1);
    }
  });

  it("gives subcontract a sheet estimate and no layout", () => {
    const cnc = optimize(job("synth-trim0"));
    const sub = optimize(job("synth-trim0", { mode: "subcontract" }));
    expect(sub.estimateOnly).toBe(true);
    expect(sub.sheets).toEqual([]);
    expect(sub.cutCount).toBe(0);
    expect(sub.sheetCount).toBe(cnc.sheetCount);
  });

  it("leaves parts off when the sheet count is capped", () => {
    const result = optimize(job("synth-trim0", { stock: { lengthIn: 96, widthIn: 48, quantity: 1, cost: null } }));
    expect(result.sheetCount).toBe(1);
    expect(result.unplaced.length).toBeGreaterThan(0);
  });
});

function rangesOverlap(a1: number, a2: number, b1: number, b2: number): boolean {
  const left = Math.min(a1, a2);
  const right = Math.max(a1, a2);
  return left < b2 - 0.02 && b1 < right - 0.02;
}

it("shows finished edges, excluding kerf, without losing a sixteenth", () => {
  const result=optimize(job("one-shelf", {mode:"panel_saw",grain:true,trimIn:.5,
    parts:[{id:"s",label:"Shelf",lengthIn:36.0625,widthIn:14.125,qty:2}]}));
  const sheet=result.sheets[0];
  expect(sheet.placements[0].lengthIn).toBe(36.0625);
  expect(sheet.placements[1].xIn).toBe(36.6875);
  expect(sheet.cuts[0]).toMatchObject({x1:.5,x2:96.5,y1:14.625,y2:14.625});
  expect(sheet.cuts[1]).toMatchObject({x1:36.5625,x2:36.5625,y1:.5,y2:14.625});
});
