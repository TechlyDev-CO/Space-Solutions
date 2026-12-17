/**
 * Report Center cut lists (Export D). Sizes are fraction strings such as "22 1/2".
 * The first number in "Width x Length" is width. It is not sorted against length.
 */
import type { ColladaPiece } from "./cvcollada.js";

const SIZE_TOL = 1 / 64;

export interface ReportRow {
  part: string;
  widthIn: number;
  lengthIn: number;
  materialName: string;
  qty: number;
}

export interface ReportParse {
  rows: ReportRow[];
  errors: string[];
}

/** "22 1/2", "22-1/2\"", "7 5/8", "25", "382.012". */
export function parseInchFraction(text: string): number | null {
  const cleaned = text.trim().replace(/["”]/g, "").replace(/\s+/g, " ");
  if (!cleaned) return null;
  const mixed = cleaned.match(/^(-?\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return fraction(Number(mixed[1]), Number(mixed[2]), Number(mixed[3]));
  const dashed = cleaned.match(/^(-?\d+)\s*-\s*(\d+)\s*\/\s*(\d+)$/);
  if (dashed) return fraction(Number(dashed[1]), Number(dashed[2]), Number(dashed[3]));
  const only = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (only) return fraction(0, Number(only[1]), Number(only[2]));
  const decimal = Number(cleaned);
  return Number.isFinite(decimal) ? decimal : null;
}

/** "25 x 7 5/8" → width 25, length 7.625. The order is CV's, not smaller-then-larger. */
export function parseWidthByLength(text: string): { widthIn: number; lengthIn: number } | null {
  const parts = text.split(/\s*[x×]\s*/i);
  if (parts.length !== 2) return null;
  const widthIn = parseInchFraction(parts[0] ?? "");
  const lengthIn = parseInchFraction(parts[1] ?? "");
  if (widthIn == null || lengthIn == null || widthIn <= 0 || lengthIn <= 0) return null;
  return { widthIn, lengthIn };
}

/**
 * CSV from a cut list. A row with a material and no part is a heading for the rows under it.
 * Columns: part, width, length, material, qty — or part, size ("W x L"), material, qty.
 */
export function parseReportCsv(csv: string): ReportParse {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length === 0) return { rows: [], errors: ["The file is empty."] };
  const headers = splitCsv(lines[0] ?? "").map((cell) => cell.toLowerCase());
  const partAt = findHeader(headers, ["part", "description", "name"]);
  const widthAt = findHeader(headers, ["width"]);
  const lengthAt = findHeader(headers, ["length"]);
  const sizeAt = findHeader(headers, ["size", "width x length", "width x height"]);
  const materialAt = findHeader(headers, ["material"]);
  const qtyAt = findHeader(headers, ["qty", "quantity"]);
  if (partAt < 0 || (sizeAt < 0 && (widthAt < 0 || lengthAt < 0))) {
    return { rows: [], errors: ["The report needs a part column and sizes (width and length, or one size column)."] };
  }
  const rows: ReportRow[] = [];
  const errors: string[] = [];
  let heading = "";
  lines.slice(1).forEach((line, index) => {
    const cells = splitCsv(line);
    const rowNo = index + 2;
    const part = cell(cells, partAt);
    const materialCell = cell(cells, materialAt);
    if (!part) {
      if (materialCell) heading = materialCell;
      return;
    }
    const sized = sizeAt >= 0 ? parseWidthByLength(cell(cells, sizeAt)) : null;
    const widthIn = sized ? sized.widthIn : parseInchFraction(cell(cells, widthAt));
    const lengthIn = sized ? sized.lengthIn : parseInchFraction(cell(cells, lengthAt));
    if (widthIn == null || lengthIn == null || widthIn <= 0 || lengthIn <= 0) {
      errors.push(`Row ${rowNo} has no size.`);
      return;
    }
    const qtyText = cell(cells, qtyAt);
    const qty = qtyText ? Number(qtyText) : 1;
    if (!Number.isInteger(qty) || qty <= 0) {
      errors.push(`Row ${rowNo} has no quantity.`);
      return;
    }
    rows.push({
      part,
      widthIn,
      lengthIn,
      materialName: materialCell || heading,
      qty,
    });
  });
  if (rows.length === 0 && errors.length === 0) errors.push("The report has no parts.");
  return { rows, errors };
}

/** Copy a report material onto a piece when the name and both sizes match. Length is not swapped. */
export function attachReportMaterials<T extends ColladaPiece>(pieces: T[], rows: ReportRow[]): T[] {
  return pieces.map((piece) => {
    const hit = rows.find((row) =>
      row.materialName
      && row.part.trim().toLowerCase() === piece.label.trim().toLowerCase()
      && Math.abs(row.widthIn - piece.widthIn) <= SIZE_TOL
      && Math.abs(row.lengthIn - piece.lengthIn) <= SIZE_TOL,
    );
    return hit ? { ...piece, reportMaterial: hit.materialName } : piece;
  });
}

function fraction(whole: number, numerator: number, denominator: number): number | null {
  if (!Number.isFinite(whole) || !Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  const sign = whole < 0 ? -1 : 1;
  return whole + sign * (numerator / denominator);
}

function findHeader(headers: string[], names: string[]): number {
  return headers.findIndex((header) => names.includes(header.trim().toLowerCase()));
}

function cell(row: string[], index: number): string {
  if (index < 0) return "";
  return row[index] ?? "";
}

function splitCsv(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else current += char;
  }
  cells.push(current.trim());
  return cells;
}
