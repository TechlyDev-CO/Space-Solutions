import { describe, expect, it } from "vitest";
import { commitMeasure, formatInches, formatMeasure, measureAside, parseClipTable, parseInches, parseMeasure } from "./excel-sheet.js";

describe("excel sheet", () => {
  it("reads a fraction the way the calculator does", () => {
    expect(parseInches("36 3/8")).toBe(36.375);
    expect(formatInches(36.375)).toBe("36 3/8");
    expect(parseInches("")).toBeNull();
    expect(formatInches(2.24)).toBe("2 1/4");
    expect(commitMeasure(2.24, "in", 16)).toBe(2.25);
    expect(formatMeasure(2.24, "in", 16)).toBe("2 1/4");
    expect(measureAside(2.24, 16)).toBe("2 1/4 in · 57.2 mm");
    expect(parseMeasure("2.24", "mm")).toBeCloseTo(2.24 / 25.4);
    expect(parseMeasure("57 mm", "in")).toBeCloseTo(57 / 25.4);
    expect(parseMeasure("2 1/4", "mm")).toBe(2.25);
    expect(formatMeasure(2.25, "mm")).toBe("57.2 mm");
  });

  it("reads copied cells with quoted line breaks", () => {
    expect(parseClipTable('a\t"b ""1""\nc"\r\n2\t3\r\n')).toEqual([["a", 'b "1"\nc'], ["2", "3"]]);
  });
});
