import { expect, test } from "vitest";
import { SHEET_BLOCKS, copyForExcel, emptySheetRow, rowPieces, type JobPart, type SheetBlockId, type SheetRow } from "@cabinet-studio/shop";
import { calculatorRows, countOf, pasteRows, saveRows, writeSheet } from "./calculator";
import { sampleMaterials } from "./catalog";
import { writeCell, type PieceContext, type PieceTable } from "./piece-table";

const context: PieceContext = { units: { display: "in", fraction: 16 }, materials: sampleMaterials(), cams: { types: ["fixed"], perPiece: 4, price: null } };
const part = (id: string, change: Partial<JobPart> = {}): JobPart => ({
  id, label: id, lengthIn: 33.38, widthIn: 14, qty: 2, grain: true, bandLong: 1, bandShort: 0, ...change,
});
const table: PieceTable = {
  parts: [part("a", { label: "Pantry shelf" }), part("b"), part("c", { label: "Drawer" }), part("d", { label: "Left side" })],
  pieces: { a: { section: "horizontals", sourceFile: "x.csv", materialId: "melamine-34", colorId: "maple" }, c: { section: "drawers" }, d: { section: "verticals" } },
};
const type = (row: SheetRow, block: SheetBlockId, key: string, raw: string) =>
  writeSheet(row, SHEET_BLOCKS.find((item) => item.id === block)!.columns.find((item) => item.key === key)!, raw, context);
const edit = (from: PieceTable, block: SheetBlockId, index: number, key: string, raw: string) => {
  const row = type(calculatorRows(from)[block][index], block, key, raw);
  if ("error" in row) throw new Error(String(row.error));
  return saveRows(from, block, [row as SheetRow]);
};

test("pieces typed in the list or imported show on the sheet of their type", () => {
  const rows = calculatorRows(table);
  expect(rows.H).toMatchObject([{ width: 33.38, depth: 14, adj_shelf: 2, color: "melamine-34:maple" }]);
  expect(rows.V).toMatchObject([{ height: 33.38, depth: 14, fc: 2 }]);
  expect(rows.D).toMatchObject([{ qty: 2, height: null }]);
  expect(countOf("H", rows.H)).toBe(2);
  // A piece with no type is only on the All pieces sheet.
  expect(Object.values(rows).flat().flatMap((row) => Object.keys(rowPieces(row)))).toHaveLength(3);
});

test("an edit changes that piece and leaves everything else as it was", () => {
  const next = edit(table, "H", 0, "adj_shelf", "5");
  expect(next.parts.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
  expect(next.parts[0]).toEqual({ ...table.parts[0], qty: 5 });
  for (const n of [1, 2, 3]) expect(next.parts[n]).toBe(table.parts[n]);
  expect(next.pieces.a).toMatchObject({ section: "horizontals", sourceFile: "x.csv", materialId: "melamine-34", colorId: "maple" });
  expect(next.pieces.c).toBe(table.pieces.c);
  // A drawer from the list has no height yet. Editing it must not drop it.
  expect(edit(table, "D", 0, "qty", "3").parts[2]).toEqual({ ...table.parts[2], qty: 3 });
});

test("one row makes several parts, and clearing a quantity removes only that part", () => {
  let row = emptySheetRow();
  for (const [key, raw] of [["depth", "14"], ["width", "36 1/2"]]) row = type(row, "H", key, raw) as SheetRow;
  expect(saveRows(table, "H", [row])).toMatchObject({ added: 0, loose: [{ depth: 14, width: 36.5 }] });
  row = type(type(row, "H", "fixed_shelf", "3") as SheetRow, "H", "toekick", "1") as SheetRow;
  const made = saveRows(table, "H", [row]);
  expect(made.parts.slice(4)).toMatchObject([
    { label: "Fixed (Rafix)", lengthIn: 36.5, widthIn: 14, qty: 3 },
    { label: "Toekicks", lengthIn: 36.5, widthIn: 4, qty: 1 },
  ]);
  const cleared = edit(made, "H", 1, "toekick", "");
  expect(cleared.removed).toBe(1);
  expect(cleared.parts.map((item) => item.label)).toEqual(["Pantry shelf", "b", "Drawer", "Left side", "Fixed (Rafix)"]);
  expect(type(calculatorRows(made).H[1], "H", "depth", "")).toHaveProperty("error");
});

test("partitions keep their sides through a quantity change in the other views", () => {
  const sides = edit(edit(table, "V", 0, "fl", "1"), "V", 0, "fr", "1");
  expect(sides.parts[3].qty).toBe(4);
  const written = writeCell(sides.parts[3], sides.pieces.d, "qty", "6", context);
  if ("error" in written) throw new Error();
  const back = calculatorRows({ parts: [written.part], pieces: { d: written.note } });
  expect(back.V).toMatchObject([{ fl: 1, fc: 4, fr: 1 }]);
});

test("a new type or material in the other views moves the piece here too", () => {
  const typed = edit(table, "H", 0, "notes", "Pantry");
  expect(typed.pieces.a.section).toBe("Pantry");
  expect(calculatorRows(typed).H).toMatchObject([{ notes: "Pantry" }]);
  const doors = calculatorRows({ ...typed, pieces: { ...typed.pieces, a: { ...typed.pieces.a, section: "doors", colorId: "white" } } });
  expect(doors.H).toHaveLength(0);
  expect(doors.F).toMatchObject([{ qty: 2, kind: "door", color: "melamine-34:white" }]);
  // A door that becomes a drawer front is still the same piece.
  const front = edit({ ...typed, pieces: { a: { section: "doors" } } }, "F", 0, "kind", "drawer_front");
  expect(front.parts[0].id).toBe("a");
});

test("calculator columns paste and copy back, with doors beside verticals", () => {
  const empty: PieceTable = { parts: [], pieces: {} };
  const line = "Hall\t\t\t14\t84\t1\t2\t1\t\t\t\t\t\t2\t15\t30\tYes\t\tFronts";
  const pasted = pasteRows(empty, "V", [emptySheetRow()], 0, "notes", line);
  expect(pasted.doors).toBe(1);
  const rows = calculatorRows(pasted);
  expect(rows.V).toMatchObject([{ depth: 14, height: 84, fl: 1, fc: 2, fr: 1, notes: "Hall" }]);
  expect(rows.F).toMatchObject([{ qty: 2, width: 15, length: 30, kind: "drawer_front" }]);
  expect(copyForExcel("V", rows.V)).toContain("14\t84\t1\t2\t1");
});
