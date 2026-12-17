import { describe, expect, it } from "vitest";
import {
  estimateMaterials,
  type MaterialEstimateInput,
  type MaterialEstimateSettings,
  type MaterialGroupInput,
} from "./index.js";

const settings: MaterialEstimateSettings = {
  laborRatePerHour: 60,
  minutesPerCut: 2,
  minutesPerPart: 1,
  markup: 50,
  chargeMaterialBy: "sheets",
  areaWastePct: 10,
  buyPerSheet: null,
  installation: { enabled: false, method: "per_box", rate: null, quantity: null },
  discountPct: 0,
  taxPct: 0,
};

const groupA: MaterialGroupInput = {
  key: "a",
  label: "Birch plywood, Clear, 96 x 48",
  sheetCount: 2,
  sheetPrice: 40,
  partAreaSqIn: 2304,
  sheetAreaSqIn: 4608,
  partCount: 20,
  cutCount: 30,
  bandFt: 10,
  bandPricePerFt: 0.2,
};

function job(over: Partial<MaterialEstimateInput> & { s?: Partial<MaterialEstimateSettings> } = {}) {
  const { s, ...rest } = over;
  return estimateMaterials({
    groups: [groupA],
    hardware: [{ label: "Hinge", qty: 4, unitPrice: 1.25 }],
    boxes: 5,
    settings: { ...settings, ...s },
    ...rest,
  });
}

const amount = (r: ReturnType<typeof job>, id: string) => r.lines.find((l) => l.id === id)?.amount;

describe("estimateMaterials", () => {
  it("prices one group to the cent", () => {
    // Sheets 2 x 40.00 = 80.00. Band 10 ft x 0.20 = 2.00. Hardware 4 x 1.25 = 5.00.
    // Labor (30 cuts x 2 min + 20 parts x 1 min) = 80 min = 1.3333 h x 60 = 80.00.
    // Make = 167.00. Markup 50% -> sell 250.50 (markup line 83.50). No install, discount or tax.
    const r = job();
    expect(amount(r, "sheets:a")).toBe(80);
    expect(amount(r, "band")).toBe(2);
    expect(amount(r, "hardware")).toBe(5);
    expect(amount(r, "labor")).toBe(80);
    expect(r.makeCost).toBe(167);
    expect(amount(r, "markup")).toBe(83.5);
    expect(r.cheaper).toBe("make");
    expect(r.complete).toBe(true);
    expect(r.missing).toEqual([]);
    expect(r.total).toBe(250.5);
    expect(r.partialTotal).toBe(250.5);
  });

  it("lists lines in display order with sources", () => {
    const r = job({ sources: { "pricing.markup": "Markup on cost (client setting)" } });
    expect(r.lines.map((l) => l.id)).toEqual([
      "sheets:a", "band", "hardware", "labor", "buy-diff", "markup", "installation", "discount", "tax",
    ]);
    expect(r.lines.find((l) => l.id === "markup")?.source).toBe("Markup on cost (client setting)");
  });

  it("does not turn a null sheet price into zero", () => {
    const b: MaterialGroupInput = {
      ...groupA, key: "b", label: "MDF, Raw, 96 x 48", sheetCount: 1, sheetPrice: null,
      partCount: 0, cutCount: 0, bandFt: 0,
    };
    const r = job({ groups: [groupA, b] });
    expect(r.complete).toBe(false);
    expect(r.total).toBeNull();
    expect(amount(r, "sheets:b")).toBeNull();
    expect(r.missing).toEqual([{ what: "Sheet price", where: "MDF, Raw, 96 x 48" }]);
    // Known lines: 80 + 2 + 5 + 80 = 167, nothing else is known.
    expect(r.makeCost).toBeNull();
    expect(r.partialTotal).toBe(167);
    expect(r.partialTotalLabel).toMatch(/partial/i);
  });

  it("charges by area with waste", () => {
    // 2304 / 4608 = 0.5 x 1.10 x 40.00 = 22.00 (instead of 2 whole sheets, 80.00).
    const r = job({ s: { chargeMaterialBy: "area" } });
    expect(amount(r, "sheets:a")).toBe(22);
    expect(r.makeCost).toBe(109);
  });

  it("reports missing waste percent when charging by area", () => {
    const r = job({ s: { chargeMaterialBy: "area", areaWastePct: null } });
    expect(r.missing).toContainEqual({ what: "Area waste percent", where: "Pricing settings" });
    expect(r.total).toBeNull();
  });

  it("uses buying when it is cheaper", () => {
    // Buy = 2 x 10.00 + band 2.00 + hardware 5.00 + handling (20 parts x 1 min = 20 min x 1.00/min) 20.00 = 47.00.
    // Make = 167.00. Difference line = -120.00. Markup 50% -> sell 70.50.
    const r = job({ s: { buyPerSheet: 10 } });
    expect(r.buyCost).toBe(47);
    expect(r.cheaper).toBe("buy");
    expect(amount(r, "buy-diff")).toBe(-120);
    expect(r.total).toBe(70.5);
  });

  it("keeps making when buying costs more", () => {
    const r = job({ s: { buyPerSheet: 200 } });
    expect(r.cheaper).toBe("make");
    expect(amount(r, "buy-diff")).toBe(0);
    expect(r.total).toBe(250.5);
  });

  it("prices installation by each method", () => {
    const inst = (method: "per_box" | "per_linear_ft" | "per_hour" | "flat", rate: number, quantity: number | null) =>
      amount(job({ s: { installation: { enabled: true, method, rate, quantity } } }), "installation");
    expect(inst("per_box", 40, 5)).toBe(200);
    expect(inst("per_linear_ft", 8, 12.5)).toBe(100);
    expect(inst("per_hour", 55, 3)).toBe(165);
    expect(inst("flat", 300, null)).toBe(300);
  });

  it("flags missing installation inputs", () => {
    const r = job({ s: { installation: { enabled: true, method: "per_box", rate: 40, quantity: null } } });
    expect(r.missing).toContainEqual({ what: "Installation quantity", where: "Installation settings" });
    expect(r.total).toBeNull();
  });

  it("applies the discount before the tax", () => {
    // Sell 250.50 + install 200.00 = 450.50. Discount 10% = -45.05 -> 405.45.
    // Tax 8% of 405.45 = 32.436 -> 32.44. Total 437.89.
    const r = job({
      s: {
        installation: { enabled: true, method: "per_box", rate: 40, quantity: 5 },
        discountPct: 10,
        taxPct: 8,
      },
    });
    expect(amount(r, "discount")).toBe(-45.05);
    expect(amount(r, "tax")).toBe(32.44);
    expect(r.total).toBe(437.89);
    const sum = r.lines.reduce((a, l) => a + (l.amount ?? 0), 0);
    expect(Math.round(sum * 100) / 100).toBe(r.total);
  });

  it("reports a null markup as missing", () => {
    const r = job({ s: { markup: null } });
    expect(r.missing).toContainEqual({ what: "Markup", where: "Pricing settings" });
    expect(r.total).toBeNull();
    expect(amount(r, "markup")).toBeNull();
    expect(r.makeCost).toBe(167);
  });

  it("flags a missing edge band price and hardware price by name", () => {
    const r = job({
      groups: [{ ...groupA, bandPricePerFt: null }],
      hardware: [{ label: "Drawer slide", qty: 2, unitPrice: null }],
    });
    expect(r.missing).toContainEqual({ what: "Edge band price", where: groupA.label });
    expect(r.missing).toContainEqual({ what: "Hardware price", where: "Drawer slide" });
  });
});

it("uses the vendor rate for outsourced jobs even if uncut material costs less",()=>{
  const r=job({s:{buyPerSheet:200,outsourceOnly:true},groups:[{...groupA,cutCount:0}]});
  expect(r.makeCost).toBeNull();
  expect(r.cost).toBe(427);
  expect(r.sell).toBe(640.5);
  expect(job({s:{outsourceOnly:true}}).total).toBeNull();
});
