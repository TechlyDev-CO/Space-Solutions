import { expect, test } from "vitest";
import type { JobPart } from "@cabinet-studio/shop";
import { sampleMaterials } from "./catalog";
import {
  cellValue,
  copyCells,
  draftToPiece,
  duplicateRows,
  newDraft,
  pasteCells,
  removeRows,
  writeCell,
  type PieceContext,
  type PieceTable,
} from "./piece-table";

const context: PieceContext = { units: { display: "in", fraction: 16 }, materials: sampleMaterials(), cams: { types: ["fixed"], perPiece: 4, price: null } };
const metric: PieceContext = { ...context, units: { display: "mm", fraction: 16 } };
const part = (id: string, change: Partial<JobPart> = {}): JobPart => ({
  id, label: id, lengthIn: 24.25, widthIn: 14, qty: 2, grain: false, bandLong: 0, bandShort: 0, ...change,
});
// Imported pieces have no note at all. That is what hid them from the old grid.
const table: PieceTable = { parts: [part("P01"), part("P02", { lengthIn: 33.38 })], pieces: { P02: { section: "Tall unit", sourceFile: "job.csv" } } };

test("every saved piece has a row, with or without a note", () => {
  const rows = copyCells(table, new Set(["P01", "P02"]), context).split("\r\n");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatch(/^Name\tLength \(in\)\tWidth \(in\)\tQty\tType/);
  expect(rows[1]).toBe("P01\t24.25\t14\t2\tOther\tJob material\t\t0\t0\t0");
  expect(rows[2]).toContain("P02\t33.38\t14\t2\tTall unit");
});

test("copying and pasting back changes nothing, including sizes between fractions", () => {
  for (const units of [context, metric]) {
    const back = pasteCells(table, 0, "label", copyCells(table, new Set(["P01", "P02"]), units), units);
    expect(back).toMatchObject({ added: 0, changed: 0, problems: [] });
    expect(back.parts).toEqual(table.parts);
    expect(back.pieces).toEqual(table.pieces);
  }
});

test("a typed size reads like the list reads it", () => {
  expect(writeCell(table.parts[0], undefined, "lengthIn", "2.24", context)).toMatchObject({ part: { lengthIn: 2.25 } });
  expect(writeCell(table.parts[0], undefined, "widthIn", "610", metric)).toMatchObject({ part: { widthIn: 610 / 25.4 } });
  expect(cellValue(part("x", { lengthIn: 36.375 }), undefined, "lengthIn", context)).toBe("36 3/8");
  for (const bad of ["", "0", "-4", "wide"])
    expect(writeCell(table.parts[0], undefined, "lengthIn", bad, context)).toHaveProperty("error");
});

test("quantity, edges, grain and material refuse what they cannot store", () => {
  const [first] = table.parts;
  expect(writeCell(first, undefined, "qty", "1,200", context)).toMatchObject({ part: { qty: 1200 } });
  for (const [key, bad] of [["qty", "0"], ["qty", "1.5"], ["bandLong", "3"], ["grain", "maybe"], ["material", "Teak"]] as const)
    expect(writeCell(first, undefined, key, bad, context)).toHaveProperty("error");
  const maple = writeCell(first, { section: "doors", sourceFile: "a" }, "material", "melamine 3/4 — maple", context);
  expect(maple).toMatchObject({ note: { section: "doors", sourceFile: "a", materialId: "melamine-34", colorId: "maple" } });
  if ("error" in maple) throw new Error();
  expect(writeCell(first, maple.note, "material", "", context)).toMatchObject({ note: { materialId: undefined } });
});

test("a table with its own headings and order is added under the last piece", () => {
  const result = pasteCells(table, 2, "label", "Qty\tPart\tDepth\tRoom\tLength (in)\r\n6\tShelf A\t14\tDen\t36 3/8\r\n1\tBad\t\tDen\t20\r\n", context);
  expect(result).toMatchObject({ added: 1, changed: 0 });
  expect(result.problems).toEqual(["Line 2: needs a length and a width."]);
  expect(result.parts.slice(0, 2)).toEqual(table.parts);
  expect(result.parts[2]).toMatchObject({ label: "Shelf A", qty: 6, widthIn: 14, lengthIn: 36.375 });
});

test("a pasted block without headings starts at the chosen cell and reports bad cells", () => {
  const result = pasteCells(table, 1, "lengthIn", "40\t20\t3\n30\t12\tfew", context);
  expect(result.parts[0]).toBe(table.parts[0]);
  expect(result.parts[1]).toMatchObject({ id: "P02", label: "P02", lengthIn: 40, widthIn: 20, qty: 3 });
  expect(result.pieces.P02).toEqual(table.pieces.P02);
  expect(result.problems).toHaveLength(1);
  expect(result.parts).toHaveLength(2);
});

test("the blank row becomes a piece once it has both sizes", () => {
  expect(draftToPiece(newDraft({ label: "Top", lengthIn: "30" }), context)).toBeNull();
  const draft = newDraft({ section: "doors", lengthIn: "30", widthIn: "15 1/2" });
  expect(draftToPiece(draft, context)).toMatchObject({
    part: { id: draft.id, label: "Door", lengthIn: 30, widthIn: 15.5, qty: 1 },
    note: { section: "doors" },
  });
});

test("rows are duplicated and removed together with their notes", () => {
  const twice = duplicateRows(table, new Set(["P02"]));
  expect(twice.parts.map((p) => p.label)).toEqual(["P01", "P02", "P02"]);
  expect(twice.pieces[twice.parts[2].id]).toEqual(table.pieces.P02);
  expect(twice.parts[2].lengthIn).toBe(33.38);
  const left = removeRows(twice, new Set(["P02"]));
  expect(left.parts).toHaveLength(2);
  expect(left.pieces).not.toHaveProperty("P02");
});
