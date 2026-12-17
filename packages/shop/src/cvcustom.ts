/**
 * Cabinet Vision custom CSV (Output Data File → Custom).
 * Columns: part, length, width, qty, room, cabinet, material, thickness, banding, type, buyout, job, grain.
 * Sizes may be decimals or fraction strings. Banding uses the same 4-digit rule as CUT field 45.
 */
import type { CvHardwareRow, CvRow } from "./cvparse.js";
import { parseInchFraction } from "./cvreport.js";

export interface CustomParse {
  rows: CvRow[];
  hardware: CvHardwareRow[];
  errors: string[];
}

const HARDWARE_TYPES = new Set([4, 5, 6, 7]);
const SKIP_TYPES = new Set([3, 8, 9]);

export function isCvCustomCsv(text: string): boolean {
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim().length > 0) ?? "";
  const headers = splitCsv(first).map((cell) => cell.trim().toLowerCase());
  return headers.includes("part") && headers.includes("material") && headers.includes("thickness");
}

export function parseCvCustomCsv(text: string): CustomParse {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length === 0) return { rows: [], hardware: [], errors: ["The file is empty."] };
  const headers = splitCsv(lines[0] ?? "").map((cell) => cell.trim().toLowerCase());
  const at = (name: string): number => headers.indexOf(name);
  const partAt = at("part");
  const lengthAt = at("length");
  const widthAt = at("width");
  const qtyAt = at("qty");
  const materialAt = at("material");
  const thicknessAt = at("thickness");
  if (partAt < 0 || lengthAt < 0 || widthAt < 0 || qtyAt < 0 || materialAt < 0 || thicknessAt < 0) {
    return { rows: [], hardware: [], errors: ["The custom file needs part, length, width, qty, material, and thickness."] };
  }
  const rows: CvRow[] = [];
  const hardware: CvHardwareRow[] = [];
  const errors: string[] = [];
  lines.slice(1).forEach((line, index) => {
    const cells = splitCsv(line);
    const lineNo = index + 2;
    const qty = Number(cell(cells, qtyAt));
    if (!Number.isInteger(qty) || qty <= 0) {
      errors.push(`Line ${lineNo}: quantity must be a whole number above zero.`);
      return;
    }
    const type = Number(cell(cells, at("type")) || "0");
    const buyout = /^(yes|y|true)$/i.test(cell(cells, at("buyout")));
    const name = cell(cells, partAt) || cell(cells, materialAt);
    if (HARDWARE_TYPES.has(type)) {
      hardware.push({
        line: lineNo,
        name,
        qty,
        cabinet: cell(cells, at("cabinet")),
        room: cell(cells, at("room")),
        materialType: type,
      });
      return;
    }
    if (buyout || SKIP_TYPES.has(type)) {
      errors.push(`Line ${lineNo}: ${buyout ? "buy-out" : `type ${type}`} is not a sheet part.`);
      return;
    }
    const lengthIn = parseInchFraction(cell(cells, lengthAt));
    const widthIn = parseInchFraction(cell(cells, widthAt));
    const thicknessIn = parseInchFraction(cell(cells, thicknessAt));
    if (lengthIn == null || widthIn == null || thicknessIn == null || lengthIn <= 0 || widthIn <= 0 || thicknessIn <= 0) {
      errors.push(`Line ${lineNo}: length, width, and thickness must be positive.`);
      return;
    }
    const materialName = cell(cells, materialAt);
    if (!materialName) {
      errors.push(`Line ${lineNo}: material name is empty.`);
      return;
    }
    const grainText = cell(cells, at("grain")).toLowerCase();
    const banding = cell(cells, at("banding"));
    rows.push({
      line: lineNo,
      jobNumber: cell(cells, at("job")),
      wallNumber: "",
      roomNumber: "",
      cabinetNumber: "",
      qty,
      widthIn,
      lengthIn,
      thicknessIn,
      partId: "",
      partName: cell(cells, partAt),
      materialId: "",
      materialName,
      materialList: 0,
      materialGrainDefault: grainText === "1" || grainText === "yes" || grainText === "true" || grainText === "locked",
      optimize: true,
      stockPart: false,
      materialType: Number.isFinite(type) ? type : 0,
      cabinetName: cell(cells, at("cabinet")),
      comment: "",
      bandingCode: banding,
      roomName: cell(cells, at("room")),
      bandingCodeField: banding,
      sizeIs: "finished",
    });
  });
  if (rows.length === 0 && hardware.length === 0 && errors.length === 0) errors.push("The file has no parts.");
  return { rows, hardware, errors };
}

function cell(row: string[], index: number): string {
  if (index < 0) return "";
  return (row[index] ?? "").trim();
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
