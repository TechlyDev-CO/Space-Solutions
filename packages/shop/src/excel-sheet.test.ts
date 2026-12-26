import { describe, expect, it } from "vitest";
import { commitMeasure, copyForExcel, formatInches, formatMeasure, measureAside, parseInches, parseMeasure, partsFromRows, pasteSheet, rowsFromParts, emptySheetRow } from "./excel-sheet.js";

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

  it("turns a horizontal row into a cut part and back", () => {
    const row = { ...emptySheetRow(), depth: 14, width: 36, adj_shelf: 6, notes: "Closet" };
    const made = partsFromRows("H", [row]);
    expect(made).toHaveLength(1);
    expect(made[0].part).toMatchObject({ lengthIn: 36, widthIn: 14, qty: 6, bandLong: 1, bandShort: 0, label: "Adjustable (Standard)" });
    const back = rowsFromParts(made.map((item) => ({ part: item.part, note: item.note })));
    expect(back.H[0]).toMatchObject({ depth: 14, width: 36, adj_shelf: 6, notes: "Closet" });
  });

  it("uses the catalog width for a nailer", () => {
    const row = { ...emptySheetRow(), width: 36, nailer: 2 };
    const made = partsFromRows("H", [row]);
    expect(made[0].part).toMatchObject({ lengthIn: 36, widthIn: 4.875, qty: 2, bandLong: 2 });
  });

  it("keeps a drawer height on the note", () => {
    const row = { ...emptySheetRow(), qty: 1, width: 18, depth: 21, height: 6 };
    const made = partsFromRows("D", [row]);
    expect(made[0].part).toMatchObject({ lengthIn: 18, widthIn: 21 });
    expect(made[0].note.heightIn).toBe(6);
    expect(rowsFromParts([{ part: made[0].part, note: made[0].note }]).D[0]).toMatchObject({ height: 6, width: 18, depth: 21 });
  });

  it("pastes visible cells and copies calculator columns", () => {
    const pasted = pasteSheet("H", [emptySheetRow()], 0, "depth", "14\t36\t2");
    expect(pasted.rows[0]).toMatchObject({ depth: 14, width: 36, fixed_shelf: 2 });
    const text = copyForExcel("H", pasted.rows);
    expect(text.startsWith("\t14\t36\t2")).toBe(true);
  });
});

it("retains distinct list edits and source ids when spreadsheet rows move", () => {
  const row = { ...emptySheetRow(), width: 36, depth: 14, adj_shelf: 2 };
  const made = partsFromRows("H", [row, row]);
  Object.assign(made[1].part, { label: "Oak", grain: true, bandLong: 2, bandShort: 1 });
  const loaded = rowsFromParts(made).H;
  expect(loaded).toHaveLength(2);
  const updated = partsFromRows("H", [{...loaded[1], adj_shelf: 4}, row]);
  expect(updated[0].part).toEqual({ ...made[1].part, qty: 4 });
  expect(updated[1].part.id).not.toBe(made[1].part.id);
  expect(updated[1].part.grain).toBe(false);
});

it("never restores stale left/center/right totals over edited quantities", () => {
  const [partition] = partsFromRows("V", [{...emptySheetRow(), depth: 14, height: 72, fl: 1, fr: 1}]);
  partition.part.qty = 5;
  expect(partsFromRows("V", rowsFromParts([partition]).V)[0].part.qty).toBe(5);
});
