import type { Material, Settings } from "@cabinet-studio/settings";
import { commitMeasure, formatMeasure, parseClipTable, parseMeasure, type JobPart } from "@cabinet-studio/shop";
import type { PieceNote } from "../book";
import { MAX_CAMS, camsOn, type CamRule } from "./cams";
import { PIECE_SECTIONS } from "./catalog";
import { shownType, withType } from "./piece-type";

/**
 * The pieces of a job, exactly as they are saved. The list and the Excel view both draw this and both change it
 * through the same save. Neither keeps a second copy.
 */
export interface PieceTable {
  parts: JobPart[];
  pieces: Record<string, PieceNote>;
}

export interface PieceContext {
  units: Settings["units"];
  materials: Material[];
  cams: CamRule;
}

export type PieceKey =
  | "label"
  | "section"
  | "lengthIn"
  | "widthIn"
  | "qty"
  | "material"
  | "grain"
  | "bandLong"
  | "bandShort"
  | "cams";

export interface PieceColumn {
  key: PieceKey;
  label: string;
  kind: "text" | "size" | "count" | "choice" | "check";
  /** Other headings people use for this column in their own spreadsheets. */
  aliases: string[];
}

export const PIECE_COLUMNS: PieceColumn[] = [
  { key: "label", label: "Name", kind: "text", aliases: ["part", "part name", "piece", "label", "description", "item"] },
  { key: "lengthIn", label: "Length", kind: "size", aliases: ["l", "len", "height"] },
  { key: "widthIn", label: "Width", kind: "size", aliases: ["w", "wid", "depth"] },
  { key: "qty", label: "Qty", kind: "count", aliases: ["quantity", "count", "pcs", "pieces"] },
  { key: "section", label: "Type", kind: "choice", aliases: ["section", "category", "kind"] },
  { key: "material", label: "Material", kind: "choice", aliases: ["color", "finish", "material color"] },
  { key: "grain", label: "Follows grain", kind: "check", aliases: ["grain"] },
  { key: "bandLong", label: "Long edges banded", kind: "count", aliases: ["band long", "long edges", "long band"] },
  { key: "bandShort", label: "Short edges banded", kind: "count", aliases: ["band short", "short edges", "short band"] },
  { key: "cams", label: "Cams", kind: "count", aliases: ["cams each", "cams per piece"] },
];

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const MAX_QTY = 5000;

/** Inches. A copied decimal this close to the saved size is the same size. */
export const SAME_SIZE = 5e-5;

/** What a piece is called when the name is left blank. */
export const DEFAULT_NAME: Record<string, string> = {
  horizontals: "Shelf",
  fixed: "Fixed shelf",
  verticals: "Side",
  doors: "Door",
  drawers: "Drawer front",
  corners: "Corner shelf",
  other: "Piece",
};

const EMPTY_NOTE: PieceNote = { section: "other" };
const JOB_MATERIAL = "Job material";

export interface Choice {
  value: string;
  label: string;
}

export function materialChoices(materials: Material[]): Choice[] {
  return [
    { value: "", label: JOB_MATERIAL },
    ...materials.flatMap((material) =>
      material.colors.map((color) => ({ value: `${material.id}:${color.id}`, label: `${material.name} — ${color.name}` })),
    ),
  ];
}

export const SECTION_CHOICES: Choice[] = PIECE_SECTIONS.map(({ id, label }) => ({ value: id, label }));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function findChoice(choices: Choice[], raw: string): string | undefined {
  return choices.find((choice) => choice.value === raw || same(choice.label, raw))?.value;
}

/** The value a cell holds. Choices return their id, checks return "yes" or "". */
export function cellValue(part: JobPart, note: PieceNote | undefined, key: PieceKey, { units, cams }: PieceContext): string {
  if (key === "label") return part.label;
  if (key === "section") return shownType(note);
  // The heading already names the unit.
  if (key === "lengthIn" || key === "widthIn")
    return formatMeasure(part[key], units.display, units.fraction).replace(/ mm$/, "");
  if (key === "material") return note?.materialId ? `${note.materialId}:${note.colorId ?? ""}` : "";
  if (key === "grain") return part.grain ? "yes" : "";
  if (key === "cams") return String(camsOn(note, cams));
  return String(part[key]);
}

/** A new quantity keeps the left and right partitions that still fit. The rest go in the center. */
export function noteForQty(note: PieceNote | undefined, qty: number): PieceNote | undefined {
  if (!note?.sheet?.lcr) return note;
  const [left, , right] = note.sheet.lcr;
  const l = Math.min(left, qty);
  const r = Math.min(right, qty - l);
  return { ...note, sheet: { ...note.sheet, lcr: [l, qty - l - r, r] } };
}

type Written = { part: JobPart; note: PieceNote } | { error: string };

/** Put one typed or pasted value in a piece. The same piece comes back when nothing changes. */
export function writeCell(
  part: JobPart,
  note: PieceNote | undefined,
  key: PieceKey,
  raw: string,
  context: PieceContext,
): Written {
  const kept = note ?? EMPTY_NOTE;
  const text = raw.trim();
  const { units, materials } = context;
  if (key !== "material" && text === cellValue(part, note, key, context)) return { part, note: kept };
  if (key === "label") return text ? { part: { ...part, label: text }, note: kept } : { error: "Type a name." };
  if (key === "lengthIn" || key === "widthIn") {
    const inches = parseMeasure(text, units.display);
    if (inches == null || !(inches > 0)) return { error: units.display === "mm" ? "Type a size, such as 610." : "Type a size, such as 24 1/4." };
    // A copied decimal of the size already here must not nudge it to the nearest fraction.
    if (Math.abs(inches - part[key]) < SAME_SIZE) return { part, note: kept };
    const size = commitMeasure(inches, units.display, units.fraction);
    return size > 0 ? { part: { ...part, [key]: size }, note: kept } : { error: "That size is too small." };
  }
  if (key === "qty") {
    const qty = Number(text.replace(/,/g, ""));
    if (!text || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY)
      return { error: `Type a whole number from 1 to ${MAX_QTY}.` };
    return { part: { ...part, qty }, note: noteForQty(note, qty) ?? kept };
  }
  if (key === "bandLong" || key === "bandShort") {
    const edges = Number(text || 0);
    if (![0, 1, 2].includes(edges)) return { error: "Type 0, 1 or 2 edges." };
    return { part: { ...part, [key]: edges }, note: kept };
  }
  if (key === "cams") {
    // Clearing the cell goes back to the cam rule.
    if (!text) {
      if (kept.cams === undefined) return { part, note: kept };
      const { cams: _typed, ...rest } = kept;
      return { part, note: rest };
    }
    const cams = Number(text);
    if (!Number.isInteger(cams) || cams < 0 || cams > MAX_CAMS) return { error: `Type a whole number from 0 to ${MAX_CAMS}.` };
    return { part, note: { ...kept, cams } };
  }
  if (key === "grain") {
    if (/^(yes|y|x|1|true|locked|✓|✔)$/i.test(text)) return { part: { ...part, grain: true }, note: kept };
    if (/^(no|n|0|false|)$/i.test(text)) return { part: { ...part, grain: false }, note: kept };
    return { error: "Type yes or no." };
  }
  if (key === "section") {
    // Imported cabinet names are kept as they are.
    const section = findChoice(SECTION_CHOICES, text) ?? (text || "other");
    return { part, note: section === shownType(note) ? kept : withType(kept, section) };
  }
  const value = findChoice(materialChoices(materials), text);
  if (value === undefined) return { error: `“${text}” is not in your materials.` };
  const [materialId, colorId] = value.split(":");
  if ((kept.materialId ?? "") === (materialId ?? "") && (kept.colorId ?? "") === (colorId ?? "")) return { part, note: kept };
  return { part, note: { ...kept, materialId: materialId || undefined, colorId: colorId || undefined } };
}

/** What has been typed in the blank row so far. It becomes a piece once it has both sizes. */
export interface DraftRow {
  id: string;
  cells: Partial<Record<PieceKey, string>>;
}

export function newDraft(cells: DraftRow["cells"] = {}): DraftRow {
  return { id: `p-${crypto.randomUUID()}`, cells };
}

export function draftToPiece(draft: DraftRow, context: PieceContext): Written | null {
  const { cells } = draft;
  if (!cells.lengthIn?.trim() || !cells.widthIn?.trim()) return null;
  let written: Written = {
    part: { id: draft.id, label: "", lengthIn: 0, widthIn: 0, qty: 1, grain: false, bandLong: 0, bandShort: 0 },
    note: EMPTY_NOTE,
  };
  for (const { key } of PIECE_COLUMNS) {
    const raw = cells[key];
    if (!raw?.trim()) continue;
    written = writeCell(written.part, written.note, key, raw, context);
    if ("error" in written) return written;
  }
  if (!written.part.label)
    written.part = { ...written.part, label: DEFAULT_NAME[written.note.section] ?? DEFAULT_NAME.other };
  return written;
}

/** A copied table that starts with headings keeps its own column order. */
function headings(line: string[]): Array<PieceKey | null> | null {
  const keys = line.map((cell) => {
    // "Length (in)" is still Length.
    const name = cell.replace(/\(.*?\)/g, "").trim();
    return PIECE_COLUMNS.find((column) => same(column.label, name) || column.aliases.some((alias) => same(alias, name)))?.key ?? null;
  });
  return keys.filter(Boolean).length >= 2 ? keys : null;
}

export interface PasteResult extends PieceTable {
  added: number;
  changed: number;
  problems: string[];
}

/** Paste copied cells with their top left corner on one cell. Rows past the last piece are added. */
export function pasteCells(
  table: PieceTable,
  rowIndex: number,
  startKey: PieceKey,
  text: string,
  context: PieceContext,
): PasteResult {
  const lines = parseClipTable(text);
  const named = headings(lines[0] ?? []);
  const from = PIECE_COLUMNS.findIndex((column) => column.key === startKey);
  const keyAt = (index: number) => (named ? named[index] : PIECE_COLUMNS[from + index]?.key) ?? null;
  const parts = [...table.parts];
  const pieces = { ...table.pieces };
  const problems: string[] = [];
  let added = 0;
  let changed = 0;
  (named ? lines.slice(1) : lines).forEach((line, offset) => {
    if (!line.some((cell) => cell.trim())) return;
    const at = rowIndex + offset;
    const existing = table.parts[at];
    if (!existing) {
      const cells: DraftRow["cells"] = {};
      line.forEach((cell, index) => {
        const key = keyAt(index);
        if (key) cells[key] = cell;
      });
      const made = draftToPiece(newDraft(cells), context);
      if (!made || "error" in made) {
        problems.push(`Line ${offset + 1}: ${made ? made.error : "needs a length and a width."}`);
        return;
      }
      parts.push(made.part);
      pieces[made.part.id] = made.note;
      added += 1;
      return;
    }
    let part = existing;
    let note = table.pieces[existing.id];
    line.forEach((cell, index) => {
      const key = keyAt(index);
      if (!key) return;
      const written = writeCell(part, note, key, cell, context);
      if ("error" in written) problems.push(`Row ${at + 1}, ${PIECE_COLUMNS.find((c) => c.key === key)!.label}: ${written.error}`);
      else {
        part = written.part;
        if (written.note !== EMPTY_NOTE) note = written.note;
      }
    });
    if (part === existing && note === table.pieces[existing.id]) return;
    parts[at] = part;
    if (note) pieces[part.id] = note;
    changed += 1;
  });
  return { parts, pieces, added, changed, problems };
}

/** Tab-separated rows with headings. Sizes are plain decimals so Excel can add them up. */
export function copyCells(table: PieceTable, ids: Set<string>, context: PieceContext): string {
  const { units, materials } = context;
  const choices = materialChoices(materials);
  const unit = units.display === "mm" ? "mm" : "in";
  const clean = (value: string) => (/["\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const head = PIECE_COLUMNS.map(({ label, kind }) => (kind === "size" ? `${label} (${unit})` : label));
  const rows = table.parts
    .filter((part) => ids.has(part.id))
    .map((part) =>
      PIECE_COLUMNS.map(({ key }) => {
        if (key === "lengthIn" || key === "widthIn")
          return String(Number((part[key] * (unit === "mm" ? 25.4 : 1)).toFixed(unit === "mm" ? 3 : 4)));
        const value = cellValue(part, table.pieces[part.id], key, context);
        if (key === "section") return clean(SECTION_CHOICES.find((choice) => choice.value === value)?.label ?? value);
        if (key === "material") return clean(choices.find((choice) => choice.value === value)?.label ?? "");
        return clean(value);
      }),
    );
  return [head, ...rows].map((row) => row.join("\t")).join("\r\n");
}

export function removeRows({ parts, pieces }: PieceTable, ids: Set<string>): PieceTable {
  return {
    parts: parts.filter((part) => !ids.has(part.id)),
    pieces: Object.fromEntries(Object.entries(pieces).filter(([id]) => !ids.has(id))),
  };
}

export function setSection({ parts, pieces }: PieceTable, ids: Set<string>, section: string): PieceTable {
  const notes = { ...pieces };
  for (const id of ids) notes[id] = withType(notes[id], section);
  return { parts, pieces: notes };
}

/** Copies land right under the last chosen row. */
export function duplicateRows({ parts, pieces }: PieceTable, ids: Set<string>): PieceTable {
  const notes = { ...pieces };
  const copies = parts.filter((part) => ids.has(part.id)).map((part) => {
    const copy = { ...part, id: `p-${crypto.randomUUID()}` };
    if (pieces[part.id]) notes[copy.id] = pieces[part.id];
    return copy;
  });
  const last = parts.reduce((found, part, index) => (ids.has(part.id) ? index : found), -1);
  return { parts: [...parts.slice(0, last + 1), ...copies, ...parts.slice(last + 1)], pieces: notes };
}
