export interface JobPart {
  id: string;
  label: string;
  lengthIn: number;
  widthIn: number;
  qty: number;
  grain: boolean;
  /** Banded long edges, 0 to 2. */
  bandLong: number;
  /** Banded short edges, 0 to 2. */
  bandShort: number;
}

/**
 * One typed piece: "6 shelves 14 x 36" or "rail 18 x 12".
 * The leading number is the quantity when it is followed by words.
 */
export function parseShorthand(line: string):
  | { label: string; qty: number; lengthIn: number; widthIn: number }
  | { error: string } {
  const text = line.trim();
  const sized = text.match(/^(?:(\d+)\s+)?(.+?)\s+(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i);
  if (!sized) return { error: "Use a size, for example 6 shelves 14 x 36." };
  const qty = sized[1] ? Number(sized[1]) : 1;
  const label = sized[2].trim();
  const lengthIn = Number(sized[3]);
  const widthIn = Number(sized[4]);
  if (!label || qty < 1 || lengthIn <= 0 || widthIn <= 0) {
    return { error: "Quantity and both sizes must be above zero." };
  }
  return { label, qty, lengthIn, widthIn };
}

/** SYNTH-01. Synthetic benchmark parts, not a measured shop job. */
export function synthParts(): JobPart[] {
  return [
    { id: "side", label: "side", lengthIn: 80, widthIn: 24, qty: 2, grain: false, bandLong: 0, bandShort: 0 },
    { id: "shelf", label: "shelf", lengthIn: 30, widthIn: 23.25, qty: 4, grain: false, bandLong: 0, bandShort: 0 },
    { id: "rail", label: "rail", lengthIn: 18, widthIn: 12, qty: 6, grain: false, bandLong: 0, bandShort: 0 },
  ];
}

export interface ColumnMap {
  label: string;
  length: string;
  width: string;
  qty: string;
  grain: string;
  bandLong: string;
  bandShort: string;
}

export const DEFAULT_COLUMNS: ColumnMap = {
  label: "part",
  length: "length",
  width: "width",
  qty: "qty",
  grain: "grain",
  bandLong: "band long",
  bandShort: "band short",
};

export interface ParseResult {
  parts: JobPart[];
  errors: string[];
}

function splitCsvLine(line: string): string[] {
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

function headerIndex(headers: string[], name: string): number {
  const wanted = name.trim().toLowerCase();
  return headers.findIndex((header) => header.trim().toLowerCase() === wanted);
}

function cell(row: string[], index: number): string {
  if (index < 0) return "";
  return row[index] ?? "";
}

/**
 * Map a CSV once. Headers are the import profile. Missing banding columns mean no edge band.
 * Rows that are not numbers are listed and left out.
 */
export function parseParts(csv: string, columns: ColumnMap = DEFAULT_COLUMNS): ParseResult {
  const lines = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return { parts: [], errors: ["The file is empty."] };
  const headers = splitCsvLine(lines[0] ?? "");
  const labelAt = headerIndex(headers, columns.label);
  const lengthAt = headerIndex(headers, columns.length);
  const widthAt = headerIndex(headers, columns.width);
  const qtyAt = headerIndex(headers, columns.qty);
  if (labelAt < 0 || lengthAt < 0 || widthAt < 0 || qtyAt < 0) {
    return { parts: [], errors: ["The file needs columns for part, length, width, and qty."] };
  }
  const grainAt = headerIndex(headers, columns.grain);
  const longAt = headerIndex(headers, columns.bandLong);
  const shortAt = headerIndex(headers, columns.bandShort);
  const parts: JobPart[] = [];
  const errors: string[] = [];
  lines.slice(1).forEach((line, index) => {
    const row = splitCsvLine(line);
    const rowNo = index + 2;
    const label = cell(row, labelAt);
    const lengthIn = Number(cell(row, lengthAt));
    const widthIn = Number(cell(row, widthAt));
    const qty = Number(cell(row, qtyAt));
    if (!label || !Number.isFinite(lengthIn) || !Number.isFinite(widthIn) || !Number.isInteger(qty)) {
      errors.push(`Row ${rowNo} is not a part.`);
      return;
    }
    if (lengthIn <= 0 || widthIn <= 0 || qty <= 0) {
      errors.push(`Row ${rowNo} needs a positive size and quantity.`);
      return;
    }
    const grainText = cell(row, grainAt).toLowerCase();
    const grain = grainText === "yes" || grainText === "true" || grainText === "locked";
    const bandLong = longAt < 0 ? 0 : clampBand(Number(cell(row, longAt) || 0));
    const bandShort = shortAt < 0 ? 0 : clampBand(Number(cell(row, shortAt) || 0));
    parts.push({
      id: `row-${rowNo}`,
      label,
      lengthIn,
      widthIn,
      qty,
      grain,
      bandLong,
      bandShort,
    });
  });
  if (parts.length === 0 && errors.length === 0) errors.push("The file has no parts.");
  return { parts, errors };
}

function clampBand(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(2, Math.round(value)));
}
