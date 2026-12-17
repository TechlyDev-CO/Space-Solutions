import { describe, expect, it } from "vitest";
import {
  addSheetSize, legacyMelamine, missingPrices, priceKey, sheetPrice, validateMaterial, type Material,
} from "./materials.js";

function sample(): Material {
  return {
    id: "m1", name: "Test board", kind: "plywood", thicknessIn: 0.75, grain: true,
    band: { name: "Birch band", pricePerFt: null },
    colors: [{ id: "c1", name: "Birch", swatch: "#d9c7a0" }, { id: "c2", name: "Maple", swatch: "#e8d5b0" }],
    sheets: [{ id: "s1", lengthIn: 96, widthIn: 48, trimIn: 0 }, { id: "s2", lengthIn: 120, widthIn: 60, trimIn: 0.5 }],
    prices: { [priceKey("c1", "s1")]: 50 },
  };
}

describe("materials", () => {
  it("builds price keys", () => expect(priceKey("a", "b")).toBe("a:b"));

  it("returns a price or null (PRICE NEEDED)", () => {
    const m = sample();
    expect(sheetPrice(m, "c1", "s1")).toBe(50);
    expect(sheetPrice(m, "c1", "s2")).toBeNull();
    expect(sheetPrice(m, "nope", "s1")).toBeNull();
  });

  it("lists blank color x sheet cells", () => {
    const missing = missingPrices(sample());
    expect(missing).toHaveLength(3);
    expect(missing).not.toContainEqual({ colorId: "c1", sheetId: "s1" });
  });

  it("accepts a valid material", () => expect(validateMaterial(sample())).toEqual([]));

  it("explains problems in plain English", () => {
    const m = sample();
    m.colors = [];
    m.sheets = [{ id: "s1", lengthIn: 1, widthIn: 48, trimIn: 0.5 }, { id: "s1", lengthIn: 96, widthIn: 48, trimIn: 0 }];
    m.prices = { "x:y": -5 };
    const text = validateMaterial(m).join("\n");
    expect(text).toMatch(/no colors/);
    expect(text).toMatch(/too small/);
    expect(text).toMatch(/share the id "s1"/);
    expect(text).toMatch(/negative/);
    expect(validateMaterial({ ...sample(), sheets: [] }).join()).toMatch(/no sheet sizes/);
    expect(validateMaterial({ ...sample(), colors: [...sample().colors, sample().colors[0]] }).join()).toMatch(/share the id "c1"/);
  });

  it("adds a sheet size without mutating, with unique ids", () => {
    const m = sample();
    const a = addSheetSize(m, { lengthIn: 97, widthIn: 49, trimIn: 0 });
    const b = addSheetSize(a, { lengthIn: 97, widthIn: 49, trimIn: 0 });
    expect(m.sheets).toHaveLength(2);
    expect(a.sheets).toHaveLength(3);
    expect(new Set(b.sheets.map((s) => s.id)).size).toBe(4);
  });

  it("builds a legacy Melamine 3/4 material", () => {
    const m = legacyMelamine([{ id: "w", name: "White", hex: "#fff", price: 40 }, { id: "g", name: "Grey", hex: "#888" }]);
    expect(m.name).toBe("Melamine 3/4");
    expect(m.sheets[0]).toMatchObject({ lengthIn: 96, widthIn: 48, trimIn: 0 });
    expect(sheetPrice(m, "w", m.sheets[0].id)).toBe(40);
    expect(sheetPrice(m, "g", m.sheets[0].id)).toBeNull();
    expect(missingPrices(m)).toHaveLength(1);
    expect(validateMaterial(m)).toEqual([]);
  });
});
