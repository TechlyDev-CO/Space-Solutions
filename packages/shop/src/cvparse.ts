/**
 * Cabinet Vision CUT-file parser. Fields are mapped strictly by the
 * 1-based field numbers from the Cabinet Vision CUT export documentation. Nothing here is guessed:
 * grain is a material default, banding stays a raw code, a bad row is skipped with a reason.
 */

export interface CutOptions {
  /** Unit of fields 6, 8 and 10. The format does not state it, so the caller must say. */
  units: "in" | "mm";
  /** Default ",". */
  delimiter?: string;
  /** Whether sizes are finished or cut size. The format does not say; default "finished" and echoed on every row. */
  sizeIs?: "finished" | "cut";
}

export interface CvRow {
  /** 1-based physical line in the file. */
  line: number;
  jobNumber: string; // 1
  wallNumber: string; // 2
  roomNumber: string; // 3
  cabinetNumber: string; // 4
  qty: number; // 5
  widthIn: number; // 6
  lengthIn: number; // 8
  thicknessIn: number; // 10
  partId: string; // 12
  partName: string; // 13
  materialId: string; // 14
  materialName: string; // 15
  materialList: number; // 16 (1 Panel Stock .. 5 Drawers)
  /** 17: 1 yes, 2 no. A MATERIAL default, not a per-part grain direction. */
  materialGrainDefault: boolean | undefined;
  optimize: boolean | undefined; // 18
  stockPart: boolean | undefined; // 19
  materialType: number; // 24
  cabinetName: string; // 28
  comment: string; // 29
  /** 31, raw. Never split into sides: the format does not define the characters. */
  bandingCode: string;
  roomName: string; // 32
  interiorBandMaterial?: string; // 39
  interiorBandColor?: string; // 40
  exteriorBandMaterial?: string; // 41
  exteriorBandColor?: string; // 42
  doorBandMaterial?: string; // 43
  doorBandColor?: string; // 44
  /** 45, raw. */
  bandingCodeField?: string;
  /** 46, raw. */
  bandingFlagsField?: string;
  sizeIs: "finished" | "cut";
}

export interface CvHardwareRow {
  line: number;
  name: string;
  qty: number;
  cabinet: string;
  room: string;
  /** 4 hinges, 5 drawer guides, 6 pulls, 7 other. */
  materialType: number;
}

export interface CutParse {
  rows: CvRow[];
  hardware: CvHardwareRow[];
  errors: string[];
  /** Widest line seen, in fields. */
  fieldCount: number;
  /** True when the file has fewer than the full 46 fields (for example "limit to 32 fields"). */
  shortFile: boolean;
}

const MIN_FIELDS = 32;
const FULL_FIELDS = 46;
const MM_PER_IN = 25.4;
const HARDWARE_TYPES = new Set([4, 5, 6, 7]);

export function splitDelimited(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] as string;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (!quoted && line.startsWith(delimiter, i)) {
      cells.push(current.trim());
      current = "";
      i += delimiter.length - 1;
    } else current += char;
  }
  cells.push(current.trim());
  return cells;
}

function num(text: string | undefined): number | undefined {
  if (text === undefined || text.trim() === "") return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

function flag(text: string | undefined, yes: string, no: string): boolean | undefined {
  if (text === undefined) return undefined;
  if (text.trim() === yes) return true;
  if (text.trim() === no) return false;
  return undefined;
}

export function parseCutFile(text: string, opts: CutOptions): CutParse {
  const delimiter = opts.delimiter ?? ",";
  const sizeIs = opts.sizeIs ?? "finished";
  const toIn = (value: number): number => (opts.units === "mm" ? value / MM_PER_IN : value);
  const out: CutParse = { rows: [], hardware: [], errors: [], fieldCount: 0, shortFile: false };
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((raw, index) => {
    if (raw.trim() === "") return;
    const lineNo = index + 1;
    const f = splitDelimited(raw, delimiter);
    out.fieldCount = Math.max(out.fieldCount, f.length);
    if (f.length < MIN_FIELDS) {
      out.errors.push(`Line ${lineNo}: has ${f.length} fields, a CUT file row needs at least ${MIN_FIELDS}.`);
      return;
    }
    // f(n) is the 1-based field number in the CUT export.
    const at = (n: number): string | undefined => f[n - 1];
    const text1 = (n: number): string => at(n) ?? "";
    const qty = num(at(5));
    if (qty === undefined || !Number.isInteger(qty)) {
      out.errors.push(`Line ${lineNo}: quantity is not a number.`);
      return;
    }
    if (qty <= 0) {
      out.errors.push(`Line ${lineNo}: quantity must be more than zero.`);
      return;
    }
    const materialType = num(at(24));
    if (materialType === undefined) {
      out.errors.push(`Line ${lineNo}: material type is not a number.`);
      return;
    }
    if (HARDWARE_TYPES.has(materialType)) {
      out.hardware.push({
        line: lineNo,
        name: text1(13) || text1(15),
        qty,
        cabinet: text1(28) || text1(4),
        room: text1(32) || text1(3),
        materialType,
      });
      return;
    }
    const width = num(at(6));
    const length = num(at(8));
    const thickness = num(at(10));
    if (width === undefined || width <= 0) {
      out.errors.push(`Line ${lineNo}: width is not a positive number.`);
      return;
    }
    if (length === undefined || length <= 0) {
      out.errors.push(`Line ${lineNo}: length is not a positive number.`);
      return;
    }
    if (thickness === undefined || thickness <= 0) {
      out.errors.push(`Line ${lineNo}: thickness is not a positive number.`);
      return;
    }
    const materialList = num(at(16));
    if (!text1(15)) {
      out.errors.push(`Line ${lineNo}: material name is empty.`);
      return;
    }
    const opt = (n: number): string | undefined => (f.length >= n ? text1(n) : undefined);
    out.rows.push({
      line: lineNo,
      jobNumber: text1(1),
      wallNumber: text1(2),
      roomNumber: text1(3),
      cabinetNumber: text1(4),
      qty,
      widthIn: toIn(width),
      lengthIn: toIn(length),
      thicknessIn: toIn(thickness),
      partId: text1(12),
      partName: text1(13),
      materialId: text1(14),
      materialName: text1(15),
      materialList: materialList ?? 0,
      materialGrainDefault: flag(at(17), "1", "2"),
      optimize: flag(at(18), "1", "0"),
      stockPart: flag(at(19), "1", "0"),
      materialType,
      cabinetName: text1(28),
      comment: text1(29),
      bandingCode: text1(31),
      roomName: text1(32),
      interiorBandMaterial: opt(39),
      interiorBandColor: opt(40),
      exteriorBandMaterial: opt(41),
      exteriorBandColor: opt(42),
      doorBandMaterial: opt(43),
      doorBandColor: opt(44),
      bandingCodeField: opt(45),
      bandingFlagsField: opt(46),
      sizeIs,
    });
  });
  out.shortFile = out.fieldCount > 0 && out.fieldCount < FULL_FIELDS;
  if (out.rows.length === 0 && out.hardware.length === 0 && out.errors.length === 0) {
    out.errors.push("The file has no rows.");
  }
  return out;
}
