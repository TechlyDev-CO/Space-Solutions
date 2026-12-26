import type { SheetBlockId, SheetNote } from "@cabinet-studio/shop";
import type { PieceNote } from "../book";
import { PIECE_SECTIONS } from "./catalog";

/** The piece type of each calculator sheet. */
export const SHEET_TYPE: Record<SheetBlockId, string> = {
  H: "horizontals",
  V: "verticals",
  F: "doors",
  D: "drawers",
  C: "corners",
  N: "corners",
};

const TYPES = new Set<string>(PIECE_SECTIONS.map(({ id }) => id));

/** Fixed shelves share a calculator sheet with the other horizontals and have a type of their own. */
export function columnType({ block, column }: Pick<SheetNote, "block" | "column">): string {
  return column === "fixed_shelf" ? "fixed" : SHEET_TYPE[block];
}

/** The calculator place of a piece, unless its type was changed to something else since. */
export function placeOf(note: PieceNote | undefined): SheetNote | undefined {
  const place = note?.sheet;
  if (!place) return;
  const section = note.section || "other";
  // A section name of the shop's own is not a type, so it says nothing against the place.
  return !TYPES.has(section) || section === place.notes || section === SHEET_TYPE[place.block] || section === columnType(place)
    ? place
    : undefined;
}

/** What kind of piece it is. Settings such as the cam rule go by this. */
export function pieceType(note: PieceNote | undefined): string {
  const place = placeOf(note);
  if (place) return columnType(place);
  const section = note?.section ?? "";
  return TYPES.has(section) ? section : "other";
}

/** What a view shows as the type. Imported cabinet names and the shop's own section names stay as they are. */
export function shownType(note: PieceNote | undefined): string {
  const section = note?.section || "other";
  return TYPES.has(section) ? pieceType(note) : section;
}

/** The note after its type is set in the list. A shelf keeps its calculator row when it becomes fixed, or stops being so. */
export function withType(note: PieceNote | undefined, section: string): PieceNote {
  const next = { ...note, section };
  if (note?.sheet?.block !== "H" || (section !== "fixed" && section !== "horizontals")) return next;
  const { column } = note.sheet;
  const fixed = column === "fixed_shelf";
  if (fixed === (section === "fixed")) return next;
  return { ...next, sheet: { ...note.sheet, column: fixed ? "adj_shelf" : "fixed_shelf" } };
}
