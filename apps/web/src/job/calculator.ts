import {
  commitMeasure,
  formatMeasure,
  looseRow,
  parseClipTable,
  parseMeasure,
  partsFromRows,
  pasteSheet,
  rowPieces,
  rowsFromParts,
  type JobPart,
  type SheetBlockId,
  type SheetColumn,
  type SheetNote,
  type SheetRow,
} from "@cabinet-studio/shop";
import type { PieceNote } from "../book";
import { MAX_QTY, SAME_SIZE, type PieceContext, type PieceTable } from "./piece-table";

/**
 * The shop calculator's sheets, one per part family. They are another way to look at the saved pieces and to change
 * them. Only a row without a finished piece lives outside the saved pieces, until it has its sizes and a quantity.
 */

const SECTION: Record<SheetBlockId, string> = {
  H: "horizontals",
  V: "verticals",
  F: "doors",
  D: "drawers",
  C: "corners",
  N: "corners",
};
const TYPES = new Set([...Object.values(SECTION), "other"]);

const NAMES: [SheetBlockId, RegExp, string][] = [
  ["H", /hamper/i, "hamper_deck"],
  ["H", /shoe/i, "shoe_shelf"],
  ["H", /nailer/i, "nailer"],
  ["H", /toe\s?kick/i, "toekick"],
  ["H", /nosing/i, "nosing"],
  ["H", /\bdeck|\bbottom/i, "deck"],
  ["H", /\btop\b/i, "top"],
  ["H", /\bfixed|rafix/i, "fixed_shelf"],
  ["V", /filler/i, "filler"],
  ["V", /\bwall/i, "partition_wall"],
  ["F", /drawer/i, "drawer_front"],
  ["F", /panel|\btop\b/i, "panel_4s"],
  ["C", /nailer/i, "nailer"],
];
const USUAL: Record<SheetBlockId, string> = {
  H: "adj_shelf",
  V: "partition_floor",
  F: "door",
  D: "drawer_box",
  C: "corner_shelf",
  N: "nailer",
};

/** Where a saved piece goes in the calculator. A piece typed in the list or imported is placed by its type and name. */
export function sheetNote(part: JobPart, note: PieceNote | undefined): SheetNote | null {
  const section = note?.section || "other";
  const color = note?.materialId ? `${note.materialId}:${note.colorId ?? ""}` : "";
  const kept = note?.sheet;
  // The type may have changed in the list since. A section name of the shop's own is not a type.
  if (kept && (section === kept.notes || section === SECTION[kept.block] || !TYPES.has(section))) return { ...kept, color };
  let block = (Object.keys(SECTION) as SheetBlockId[]).find((id) => SECTION[id] === section);
  if (!block) return null;
  const column = NAMES.find(([id, name]) => id === block && name.test(part.label))?.[2] ?? USUAL[block];
  if (block === "C" && column === "nailer") block = "N";
  return {
    block,
    column,
    color,
    notes: "",
    eng: false,
    shaped: false,
    hinge: column === "door",
    kind: block === "F" ? column : "door",
    heightIn: null,
    leftDepthIn: null,
    rightDepthIn: null,
    lcr: null,
  };
}

export function calculatorRows({ parts, pieces }: PieceTable): Record<SheetBlockId, SheetRow[]> {
  return rowsFromParts(parts.map((part) => ({ part, note: sheetNote(part, pieces[part.id]) })));
}

export function sheetValue(row: SheetRow, column: SheetColumn, { units }: PieceContext): string {
  const value = (row as unknown as Record<string, string | number | boolean | null>)[column.key];
  if (column.kind === "dim")
    return typeof value === "number" ? formatMeasure(value, units.display, units.fraction).replace(/ mm$/, "") : "";
  if (column.kind === "chk") return value ? "yes" : "";
  return value ? String(value) : "";
}

const OPTIONAL = new Set(["dl", "dr"]);

/** Put one typed value in a row. */
export function writeSheet(row: SheetRow, column: SheetColumn, raw: string, context: PieceContext): SheetRow | { error: string } {
  const text = raw.trim();
  if (text === sheetValue(row, column, context)) return row;
  const next = { ...row } as SheetRow & Record<string, string | number | boolean | null>;
  const { key, kind } = column;
  if (kind === "dim") {
    const { display, fraction } = context.units;
    const inches = text ? parseMeasure(text, display) : null;
    if (text && !(inches != null && inches > 0)) return { error: display === "mm" ? "Type a size, such as 610." : "Type a size, such as 24 1/4." };
    if (!text && !OPTIONAL.has(key) && Object.keys(rowPieces(row)).length)
      return { error: "This piece needs its size. Clear the quantity to remove the piece." };
    const now = next[key];
    if (inches != null && typeof now === "number" && Math.abs(inches - now) < SAME_SIZE) return row;
    next[key] = inches == null ? null : commitMeasure(inches, display, fraction);
  } else if (kind === "int") {
    const qty = Number(text.replace(/,/g, "") || 0);
    if (!Number.isInteger(qty) || qty < 0 || qty > MAX_QTY) return { error: `Type a whole number up to ${MAX_QTY}.` };
    next[key] = qty;
  } else if (kind === "chk") next[key] = text === "yes";
  else next[key] = text;
  return next;
}

/**
 * Save changed rows. Pieces of every other row stay exactly as they are, and a piece keeps its id, name and place in
 * the list. Rows that do not make a piece yet come back as `loose`.
 */
export function saveRows(
  table: PieceTable,
  block: SheetBlockId,
  rows: SheetRow[],
): PieceTable & { loose: SheetRow[]; added: number; removed: number } {
  const pieces = { ...table.pieces };
  const made = new Map<string, JobPart>();
  const gone = new Set<string>();
  const loose: SheetRow[] = [];
  for (const row of rows) {
    const before = rowPieces(row);
    const items = partsFromRows(block, [row]);
    const ids = Object.values(before).map((part) => part.id);
    for (const id of ids) gone.add(id);
    if (!items.length && filled(row)) loose.push(looseRow(row));
    for (const { part, note } of items) {
      // A front that becomes another kind of front is still the same piece.
      const only = block !== "H" && block !== "V" ? ids[0] : undefined;
      const id = before[note.column]?.id ?? only ?? `p-${crypto.randomUUID()}`;
      const [materialId, colorId] = note.color.split(":");
      gone.delete(id);
      made.set(id, { ...part, id });
      pieces[id] = {
        ...table.pieces[id],
        section: note.notes || SECTION[block],
        materialId: materialId || undefined,
        colorId: colorId || undefined,
        sheet: note,
      };
    }
  }
  for (const id of gone) delete pieces[id];
  const known = new Set(table.parts.map((part) => part.id));
  const added = [...made.values()].filter((part) => !known.has(part.id));
  const parts = table.parts.filter((part) => !gone.has(part.id)).map((part) => made.get(part.id) ?? part);
  return { parts: [...parts, ...added], pieces, loose, added: added.length, removed: gone.size };
}

export function filled(row: SheetRow): boolean {
  return Object.entries(row).some(([key, value]) => value && key !== "kind" && key !== "hinge");
}

/** Paste copied calculator cells on one cell. Door columns copied beside verticals become door rows. */
export function pasteRows(table: PieceTable, block: SheetBlockId, rows: SheetRow[], index: number, key: string, text: string) {
  const pasted = pasteSheet(block, rows, index, key, text);
  const lines = parseClipTable(text).length;
  const saved = saveRows(table, block, pasted.rows.slice(index, index + lines));
  if (!pasted.doors.length) return { ...saved, doors: 0 };
  const doors = saveRows(saved, "F", pasted.doors);
  return { ...doors, loose: saved.loose, added: saved.added + doors.added, removed: saved.removed, doors: pasted.doors.length };
}

/** How many pieces a sheet holds. */
export function countOf(block: SheetBlockId, rows: SheetRow[]): number {
  return rows.reduce((sum, row) => sum + partsFromRows(block, [row]).reduce((n, { part }) => n + part.qty, 0), 0);
}
