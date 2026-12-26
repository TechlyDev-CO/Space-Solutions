import type { JobPart } from "./parts.js";

/** Parts List grid from the Cabinet Quote artifact (`sheetView` in static/app.js). */
export type SheetBlockId = "H" | "V" | "F" | "D" | "C" | "N";

export type SheetCellKind = "chk" | "dim" | "int" | "color" | "kind" | "text";

export interface SheetColumn {
  key: string;
  label: string;
  kind: SheetCellKind;
}

export interface SheetBlock {
  id: SheetBlockId;
  title: string;
  note: string;
  columns: SheetColumn[];
  /** Price column titles. This app does not invent a per-row sell price, so the cells stay blank. */
  prices: Array<[string, string]>;
}

export interface SheetNote {
  block: SheetBlockId;
  column: string;
  color: string;
  notes: string;
  eng: boolean;
  shaped: boolean;
  hinge: boolean;
  kind: string;
  heightIn: number | null;
  leftDepthIn: number | null;
  rightDepthIn: number | null;
  lcr: [number, number, number] | null;
}

// Source properties travel with the row through edits and pastes, never into spreadsheet cells.
const sources = Symbol("source pieces");
export interface SheetRow {
  [sources]?: Record<string, JobPart>;
  depth: number | null;
  width: number | null;
  height: number | null;
  length: number | null;
  left: number | null;
  right: number | null;
  dl: number | null;
  dr: number | null;
  qty: number;
  fixed_shelf: number;
  top: number;
  deck: number;
  hamper_deck: number;
  adj_shelf: number;
  shoe_shelf: number;
  nailer: number;
  toekick: number;
  nosing: number;
  fl: number;
  fc: number;
  fr: number;
  wl: number;
  wc: number;
  wr: number;
  filler: number;
  shaped: boolean;
  eng: boolean;
  hinge: boolean;
  kind: string;
  color: string;
  notes: string;
}

const H_TYPES = ["fixed_shelf", "top", "deck", "hamper_deck", "adj_shelf", "shoe_shelf", "nailer", "toekick", "nosing"] as const;
const STRIPS = new Set(["nailer", "toekick", "nosing", "filler"]);

/**
 * Strip widths and default edge bands for the standard part types.
 * Toekick width 4 is marked ASSUMED in that file.
 */
const STRIP_WIDTH: Record<string, number> = { nailer: 4.875, toekick: 4, nosing: 4.155, filler: 3.5 };
const BAND: Record<string, [number, number]> = {
  fixed_shelf: [1, 0],
  adj_shelf: [1, 0],
  top: [1, 0],
  deck: [1, 0],
  hamper_deck: [1, 0],
  shoe_shelf: [1, 0],
  nailer: [2, 0],
  toekick: [1, 0],
  nosing: [1, 0],
  filler: [1, 0],
  partition_floor: [1, 2],
  partition_wall: [1, 1],
  door: [2, 2],
  drawer_front: [2, 2],
  panel_4s: [2, 2],
  drawer_box: [1, 0],
  corner_shelf: [1, 0],
};

const LABELS: Record<string, string> = {
  fixed_shelf: "Fixed (Rafix)",
  top: "Fixed (Top)",
  deck: "Decks",
  hamper_deck: "Hamper (Decks)",
  adj_shelf: "Adjustable (Standard)",
  shoe_shelf: "Shoe shelf",
  nailer: "Nailers",
  toekick: "Toekicks",
  nosing: "Shelf nosing",
  partition_floor: "Floor partition",
  partition_wall: "Wall partition",
  filler: "Fillers",
  door: "Door",
  drawer_front: "Drawer front",
  panel_4s: "Panel / top",
  drawer_box: "Drawer box",
  corner_shelf: "Corner shelf",
};

export const SHEET_BLOCKS: SheetBlock[] = [
  {
    id: "H",
    title: "HORIZONTALS",
    note: "One row per size: depth x width, then how many of each part. Nailers, toekicks and nosing take the row's width as their length.",
    columns: [
      ["eng", "$$", "chk"],
      ["depth", "Depth", "dim"],
      ["width", "Width", "dim"],
      ["fixed_shelf", "Fixed (Rafix)", "int"],
      ["top", "Fixed (Top)", "int"],
      ["deck", "Decks", "int"],
      ["hamper_deck", "Hamper (Decks)", "int"],
      ["adj_shelf", "Adjustable (Standard)", "int"],
      ["shoe_shelf", "Shoe **", "int"],
      ["nailer", "Nailers", "int"],
      ["toekick", "Toekicks", "int"],
      ["nosing", "Shelf Nosing", "int"],
      ["color", "Color", "color"],
      ["notes", "Notes / section", "text"],
    ].map(column),
    prices: [["shelves", "$$ shelves"], ["strips", "$$ strips"]],
  },
  {
    id: "V",
    title: "VERTICALS",
    note: "One row per size: depth x height. Floor-mount and wall-hung partitions (left / center / right), shaped fronts and fillers.",
    columns: [
      ["eng", "$$", "chk"],
      ["depth", "Depth", "dim"],
      ["height", "Height", "dim"],
      ["fl", "Floor L", "int"],
      ["fc", "Floor Ctr", "int"],
      ["fr", "Floor R", "int"],
      ["wl", "Wall L", "int"],
      ["wc", "Wall Ctr", "int"],
      ["wr", "Wall R", "int"],
      ["shaped", "Shaped?", "chk"],
      ["filler", "Fillers", "int"],
      ["color", "Color", "color"],
      ["notes", "Notes / section", "text"],
    ].map(column),
    prices: [["all", "$$"]],
  },
  {
    id: "F",
    title: "DOORS / FRONTS / TOPS - edgebanded 4 sides",
    note: "One row per size. Door? = hinge bored.",
    columns: [
      ["qty", "Qty", "int"],
      ["width", "Width", "dim"],
      ["length", "Length", "dim"],
      ["kind", "Kind", "kind"],
      ["hinge", "Door?", "chk"],
      ["eng", "$$", "chk"],
      ["color", "Color", "color"],
      ["notes", "Notes / section", "text"],
    ].map(column),
    prices: [["all", "$$"]],
  },
  {
    id: "D",
    title: "DRAWER BOXES",
    note: "",
    columns: [
      ["qty", "Qty", "int"],
      ["width", "Width", "dim"],
      ["depth", "Depth", "dim"],
      ["height", "Height", "dim"],
      ["notes", "Notes / section", "text"],
    ].map(column),
    prices: [["all", "$$"]],
  },
  {
    id: "C",
    title: "CORNER SHELVES",
    note: "Lengths along the left and right walls, and the depth of each side.",
    columns: [
      ["qty", "Qty", "int"],
      ["left", "Left", "dim"],
      ["right", "Right", "dim"],
      ["dl", "Left depth", "dim"],
      ["dr", "Right depth", "dim"],
      ["eng", "$$", "chk"],
      ["notes", "Notes / section", "text"],
    ].map(column),
    prices: [["all", "$$"]],
  },
  {
    id: "N",
    title: "CORNER NAILERS",
    note: "",
    columns: [
      ["qty", "Qty", "int"],
      ["length", "Length", "dim"],
    ].map(column),
    prices: [["all", "$$"]],
  },
];

/** Calculator columns C..U. null is a spacer the grid does not use. */
const CALCULATOR: Partial<Record<SheetBlockId, Array<string | null>>> = {
  H: ["notes", null, "eng", "depth", "width", "fixed_shelf", null, null, "top", "deck", null, "hamper_deck", "adj_shelf", "shoe_shelf", null, "nailer", "toekick", null, "nosing"],
  V: ["notes", null, "eng", "depth", "height", "fl", "fc", "fr", "wl", "wc", "wr", "shaped", "filler", "F:qty", "F:width", "F:length", "F:hinge", "F:eng", "F:notes"],
  F: ["qty", "width", "length", "hinge", "eng", "notes"],
};

export const CALCULATOR_PASTE_AT: Partial<Record<SheetBlockId, string>> = { H: "E12", V: "E29", F: "P29" };

function column(entry: string[]): SheetColumn {
  return { key: entry[0] ?? "", label: entry[1] ?? "", kind: (entry[2] ?? "text") as SheetCellKind };
}

export function emptySheetRow(): SheetRow {
  return {
    depth: null,
    width: null,
    height: null,
    length: null,
    left: null,
    right: null,
    dl: null,
    dr: null,
    qty: 0,
    fixed_shelf: 0,
    top: 0,
    deck: 0,
    hamper_deck: 0,
    adj_shelf: 0,
    shoe_shelf: 0,
    nailer: 0,
    toekick: 0,
    nosing: 0,
    fl: 0,
    fc: 0,
    fr: 0,
    wl: 0,
    wc: 0,
    wr: 0,
    filler: 0,
    shaped: false,
    eng: false,
    hinge: false,
    kind: "door",
    color: "",
    notes: "",
  };
}

export function blankRows(block: SheetBlockId, filled: number): number {
  return Math.max(2, (block === "H" ? 4 : 2) - filled + 1);
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** Inches as a shop fraction, matching the artifact's fmtIn. Denominator defaults to sixteenths. */
export function formatInches(value: number | null, denom = 16): string {
  if (value == null || Number.isNaN(value)) return "";
  const den = denom > 0 ? denom : 16;
  const n = Math.round(Math.abs(value) * den);
  const whole = Math.floor(n / den);
  const rem = n % den;
  let text = String(whole);
  if (rem) {
    const g = gcd(rem, den);
    text = (whole ? `${whole} ` : "") + `${rem / g}/${den / g}`;
  }
  return (value < 0 ? "-" : "") + text;
}

/** Inches from a cell. Fractions ("36 3/8") and mm/cm/m are accepted. Blank is null. */
export function parseInches(value: string): number | null {
  let text = value.trim().replace(/[”"]|in(ch(es)?)?$/i, "").trim();
  if (!text) return null;
  const metric = text.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)$/i);
  if (metric) {
    const scale: Record<string, number> = { mm: 25.4, cm: 2.54, m: 0.0254 };
    return Number(metric[1]) / scale[metric[2].toLowerCase()];
  }
  const fraction = text.match(/^(?:(\d+(?:\.\d+)?)(?:\s*-\s*|\s+))?(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const den = Number(fraction[3]);
    if (!den) return null;
    return (fraction[1] ? Number(fraction[1]) : 0) + Number(fraction[2]) / den;
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return null;
}

export type MeasureDisplay = "in" | "mm";

/** Inches from typed text. A bare number uses `display`. A suffix (in, mm, cm, m) or a fraction always wins. */
export function parseMeasure(value: string, display: MeasureDisplay = "in"): number | null {
  const text = value.trim();
  if (!text) return null;
  if (/(mm|cm|m)$/i.test(text) || /["”]/.test(text) || /in(ch(es)?)?$/i.test(text) || text.includes("/")) {
    return parseInches(text);
  }
  if (!/^\d+(?:\.\d+)?$/.test(text)) return parseInches(text);
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return display === "mm" ? n / 25.4 : n;
}

/** Shop rounding: nearest fraction in inches, or 0.1 mm when that is the display unit. */
export function commitMeasure(inches: number, display: MeasureDisplay, denom = 16): number {
  if (!Number.isFinite(inches)) return inches;
  if (display === "mm") return Math.round(inches * 25.4 * 10) / 10 / 25.4;
  const den = denom > 0 ? denom : 16;
  return Math.round(inches * den) / den;
}

/** What the field shows after the size is read. Inches stay a fraction, such as 2.24 → 2 1/4. */
export function formatMeasure(inches: number | null, display: MeasureDisplay, denom = 16): string {
  if (inches == null || Number.isNaN(inches)) return "";
  const committed = commitMeasure(inches, display, denom);
  if (display === "mm") {
    const mm = Math.round(committed * 25.4 * 10) / 10;
    return `${mm.toFixed(1).replace(/\.0$/, "")} mm`;
  }
  return formatInches(committed, denom);
}

/** Both systems, after the inch fraction is applied. 2.24 at 1/16 is "2 1/4 in · 57.2 mm". */
export function measureAside(inches: number, denom = 16): string {
  const snapped = commitMeasure(inches, "in", denom);
  const mm = Math.round(snapped * 25.4 * 10) / 10;
  return `${formatInches(snapped, denom)} in · ${mm.toFixed(1).replace(/\.0$/, "")} mm`;
}

function close(a: number | null, b: number | null): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Math.abs(a - b) < 1e-6;
}

function noteBase(block: SheetBlockId, row: SheetRow, columnKey: string, extra: Partial<SheetNote> = {}): SheetNote {
  return {
    block,
    column: columnKey,
    color: row.color,
    notes: block === "N" ? "Corner nailers" : row.notes,
    eng: !!row.eng,
    shaped: !!row.shaped,
    hinge: !!row.hinge,
    kind: row.kind || "door",
    heightIn: null,
    leftDepthIn: null,
    rightDepthIn: null,
    lcr: null,
    ...extra,
  };
}

function makePart(id: string, label: string, lengthIn: number, widthIn: number, qty: number, typeId: string): JobPart {
  const [bandLong, bandShort] = BAND[typeId] ?? [0, 0];
  return { id, label, lengthIn, widthIn, qty, grain: false, bandLong, bandShort };
}

export interface SheetPiece {
  part: JobPart;
  note: SheetNote;
}

/** One grid block becomes cut-list parts. Empty rows produce nothing. */
export function partsFromRows(block: SheetBlockId, rows: SheetRow[]): SheetPiece[] {
  const out: SheetPiece[] = [];
  const reserved = new Set(rows.flatMap(row => Object.values(row[sources] ?? {}).map(part => part.id)));
  rows.forEach((row, index) => {
    const start = out.length;
    const id = (typeId: string) => {
      const base = `sh-${block}-${index}-${typeId}`;
      let candidate = base;
      for (let n = 1; reserved.has(candidate); n++) candidate = base + "-" + n;
      return candidate;
    };
    if (block === "H") {
      for (const typeId of H_TYPES) {
        const qty = row[typeId];
        if (!qty || !row.width) continue;
        if (STRIPS.has(typeId)) {
          out.push({
            part: makePart(id(typeId), LABELS[typeId], row.width, STRIP_WIDTH[typeId], qty, typeId),
            note: noteBase(block, row, typeId),
          });
        } else if (row.depth) {
          out.push({
            part: makePart(id(typeId), LABELS[typeId], row.width, row.depth, qty, typeId),
            note: noteBase(block, row, typeId),
          });
        }
      }
    } else if (block === "V" && row.height) {
      ([["f", "partition_floor"], ["w", "partition_wall"]] as const).forEach(([prefix, typeId]) => {
        const lcr: [number, number, number] = [row[`${prefix}l`], row[`${prefix}c`], row[`${prefix}r`]];
        const qty = lcr[0] + lcr[1] + lcr[2];
        if (!qty || !row.depth) return;
        out.push({
          part: makePart(id(typeId), LABELS[typeId], row.height as number, row.depth, qty, typeId),
          note: noteBase(block, row, typeId, { lcr, shaped: !!row.shaped }),
        });
      });
      if (row.filler) {
        out.push({
          part: makePart(id("filler"), LABELS.filler, row.height, STRIP_WIDTH.filler, row.filler, "filler"),
          note: noteBase(block, row, "filler", { eng: false }),
        });
      }
    } else if (block === "F" && row.qty && row.width && row.length) {
      const kind = row.kind || "door";
      out.push({
        part: makePart(id(kind), LABELS[kind] ?? kind, row.length, row.width, row.qty, kind),
        note: noteBase(block, row, kind, { kind, hinge: kind === "door" ? !!row.hinge : false }),
      });
    } else if (block === "D" && row.qty && row.width && row.depth && (row.height || row[sources])) {
      out.push({
        part: makePart(id("drawer_box"), LABELS.drawer_box, row.width, row.depth, row.qty, "drawer_box"),
        note: noteBase(block, row, "drawer_box", { heightIn: row.height, eng: false, color: "" }),
      });
    } else if (block === "C" && row.qty && row.left && row.right) {
      out.push({
        part: makePart(id("corner_shelf"), LABELS.corner_shelf, row.left, row.right, row.qty, "corner_shelf"),
        note: noteBase(block, row, "corner_shelf", { leftDepthIn: row.dl, rightDepthIn: row.dr || row.dl }),
      });
    } else if (block === "N" && row.qty && row.length) {
      out.push({
        part: makePart(id("nailer"), LABELS.nailer, row.length, STRIP_WIDTH.nailer, row.qty, "nailer"),
        note: noteBase(block, row, "nailer", { eng: false, color: "" }),
      });
    }
    for (const { part, note } of out.slice(start)) {
      const saved = row[sources]?.[note.column];
      if (!saved) continue;
      const { id, label, grain, bandLong, bandShort } = saved;
      Object.assign(part, { id, label, grain, bandLong, bandShort });
      if (STRIP_WIDTH[note.column] !== undefined) part.widthIn = saved.widthIn;
    }
  });
  return out;
}

/** The saved pieces a row was read from, by column. */
export function rowPieces(row: SheetRow): Record<string, JobPart> {
  return row[sources] ?? {};
}

/** The same row with no saved piece behind it. */
export function looseRow(row: SheetRow): SheetRow {
  return { ...row, [sources]: undefined };
}

function findRow(rows: SheetRow[], match: (row: SheetRow) => boolean): SheetRow {
  const found = rows.find(match);
  if (found) return found;
  const row = emptySheetRow();
  rows.push(row);
  return row;
}

/** Pieces written by the grid, grouped back into calculator rows. Parts with no note stay out. */
export function rowsFromParts(pieces: Array<{ part: JobPart; note: SheetNote | null }>): Record<SheetBlockId, SheetRow[]> {
  const rows: Record<SheetBlockId, SheetRow[]> = { H: [], V: [], F: [], D: [], C: [], N: [] };
  for (const { part, note } of pieces) {
    if (!note) continue;
    const color = note.color;
    const notes = note.block === "N" ? "" : note.notes;
    if (note.block === "H") {
      const strip = STRIPS.has(note.column);
      const row = findRow(rows.H, (item) => !item[sources]?.[note.column] && close(item.width, part.lengthIn) && item.color === color && item.notes === notes && item.eng === note.eng && (strip || close(item.depth, part.widthIn) || item.depth == null));
      (row[sources] ??= {})[note.column] = part;
      row.width = part.lengthIn;
      if (!strip) row.depth = part.widthIn;
      row.color = color;
      row.notes = notes;
      row.eng = note.eng;
      row[note.column as "adj_shelf"] = (row[note.column as "adj_shelf"] || 0) + part.qty;
    } else if (note.block === "V") {
      const filler = note.column === "filler";
      const row = findRow(rows.V, (item) => !item[sources]?.[note.column] && close(item.height, part.lengthIn) && item.color === color && item.notes === notes && (filler || (close(item.depth, part.widthIn) && item.eng === note.eng && item.shaped === note.shaped) || item.depth == null));
      (row[sources] ??= {})[note.column] = part;
      row.height = part.lengthIn;
      row.color = color;
      row.notes = notes;
      if (!filler) {
        row.depth = part.widthIn;
        row.eng = note.eng;
        row.shaped = note.shaped;
        const lcr = note.lcr && note.lcr.reduce((a, b) => a + b, 0) === part.qty
          ? note.lcr : [0, part.qty, 0];
        const prefix = note.column === "partition_wall" ? "w" : "f";
        row[`${prefix}l` as "fl"] += lcr[0];
        row[`${prefix}c` as "fc"] += lcr[1];
        row[`${prefix}r` as "fr"] += lcr[2];
      } else row.filler += part.qty;
    } else if (note.block === "F") {
      rows.F.push({ ...emptySheetRow(), [sources]: { [note.column]: part }, qty: part.qty, width: part.widthIn, length: part.lengthIn, kind: note.kind || note.column, hinge: note.hinge, eng: note.eng, color, notes });
    } else if (note.block === "D") {
      rows.D.push({ ...emptySheetRow(), [sources]: { [note.column]: part }, qty: part.qty, width: part.lengthIn, depth: part.widthIn, height: note.heightIn, notes });
    } else if (note.block === "C") {
      rows.C.push({ ...emptySheetRow(), [sources]: { [note.column]: part }, qty: part.qty, left: part.lengthIn, right: part.widthIn, dl: note.leftDepthIn, dr: note.rightDepthIn, eng: note.eng, notes });
    } else if (note.block === "N") {
      rows.N.push({ ...emptySheetRow(), [sources]: { [note.column]: part }, qty: part.qty, length: part.lengthIn });
    }
  }
  return rows;
}

export function parseClipTable(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      rows[rows.length - 1].push(cell);
      cell = "";
    } else if (ch === "\n") {
      rows[rows.length - 1].push(cell);
      rows.push([]);
      cell = "";
    } else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

function setCell(row: SheetRow, key: string, kind: SheetCellKind | undefined, raw: string) {
  const value = raw.trim();
  if (kind === "chk") {
    const on = /^(x|1|yes|y|true|si|sí|✓|✔)$/i.test(value);
    if (key === "eng" || key === "shaped" || key === "hinge") row[key] = on;
    return;
  }
  if (kind === "dim") {
    const inches = value ? parseInches(value) : null;
    if (key === "depth" || key === "width" || key === "height" || key === "length" || key === "left" || key === "right" || key === "dl" || key === "dr") {
      row[key] = inches;
    }
    return;
  }
  if (kind === "int") {
    const n = Number(value.replace(/,/g, ""));
    const qty = Number.isNaN(n) ? 0 : Math.max(0, Math.round(n));
    if (key === "qty" || key in row) (row as unknown as Record<string, number>)[key] = qty;
    return;
  }
  if (key === "kind" || key === "color" || key === "notes") row[key] = value || (key === "kind" ? "door" : "");
}

/**
 * Paste a copied spreadsheet onto the grid, starting at one cell.
 * A paste that lines up with the calculator's spacer columns uses those columns.
 * Door columns copied beside verticals come back as door rows.
 */
export function pasteSheet(block: SheetBlockId, rows: SheetRow[], rowIndex: number, columnKey: string, text: string): { rows: SheetRow[]; doors: SheetRow[] } {
  const grid = parseClipTable(text);
  const next = rows.map((row) => ({ ...row }));
  const doors: SheetRow[] = [];
  const spec = SHEET_BLOCKS.find((item) => item.id === block);
  const visible = spec?.columns ?? [];
  const calculator = CALCULATOR[block];
  const start = calculator ? calculator.indexOf(columnKey) : -1;
  const width = Math.max(...grid.map((line) => line.length));
  const span = start >= 0 && calculator ? calculator.slice(start, start + width) : [];
  const skipAt = span.map((key, index) => (key == null ? index : -1)).filter((index) => index >= 0);
  const blankSkip = skipAt.length > 0 && grid.every((line) => skipAt.every((index) => !(line[index] || "").trim()));
  const useCalculator = span.length > 1 && blankSkip;
  grid.forEach((line, lineIndex) => {
    while (next.length <= rowIndex + lineIndex) next.push(emptySheetRow());
    const row = next[rowIndex + lineIndex];
    if (!useCalculator) {
      const from = visible.findIndex((item) => item.key === columnKey);
      line.forEach((value, cellIndex) => {
        const col = visible[from + cellIndex];
        if (col) setCell(row, col.key, col.kind, value);
      });
      return;
    }
    const door: Record<string, string> = {};
    line.forEach((value, cellIndex) => {
      const key = span[cellIndex];
      if (!key) return;
      if (key.startsWith("F:")) {
        door[key.slice(2)] = value;
        return;
      }
      const col = visible.find((item) => item.key === key);
      setCell(row, key, col?.kind, value);
    });
    if (Object.values(door).some((value) => value.trim())) {
      const doorRow = emptySheetRow();
      const doorBlock = SHEET_BLOCKS.find((item) => item.id === "F");
      Object.entries(door).forEach(([key, value]) => {
        const col = doorBlock?.columns.find((item) => item.key === key);
        setCell(doorRow, key, col?.kind, value);
      });
      if (/front/i.test(doorRow.notes) && doorRow.kind === "door") {
        doorRow.kind = "drawer_front";
        doorRow.hinge = false;
      }
      doors.push(doorRow);
    }
  });
  return { rows: next, doors };
}

function copyValue(block: SheetBlockId, key: string, row: SheetRow): string {
  const spec = SHEET_BLOCKS.find((item) => item.id === block);
  const kind = spec?.columns.find((item) => item.key === key)?.kind;
  const value = (row as unknown as Record<string, string | number | boolean | null>)[key];
  if (kind === "chk") return value ? "Yes" : "";
  if (kind === "dim") return typeof value === "number" ? String(Math.round(value * 10000) / 10000) : "";
  if (kind === "int") return value ? String(value) : "";
  return String(value ?? "").replace(/[\t\n]/g, " ");
}

/** Tab-separated rows in the calculator's column order, for a paste back into Excel. */
export function copyForExcel(block: SheetBlockId, rows: SheetRow[]): string {
  const calculator = CALCULATOR[block];
  const keys = calculator ? calculator.slice(block === "F" ? 0 : 2) : (SHEET_BLOCKS.find((item) => item.id === block)?.columns.map((item) => item.key) ?? []);
  const filled = rows.filter((row) => Object.entries(row).some(([key, value]) => value && key !== "kind" && key !== "color"));
  return filled.map((row) => keys.map((key) => (key ? copyValue(block, key, row) : "")).join("\t")).join("\r\n");
}
