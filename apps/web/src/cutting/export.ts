import { PHASE_LABEL, cutLength, phaseOf, type MetricSheet } from "./metrics";

export interface ExportSheet extends MetricSheet {
  index: number;
  placements: Array<{
    id: string;
    label: string;
    xIn: number;
    yIn: number;
    lengthIn: number;
    widthIn: number;
    rotated?: boolean;
  }>;
}

export interface DxfOptions {
  /** Write millimeters instead of inches. */
  metric?: boolean;
  trimIn?: number;
  /** Draw just this sheet. Default draws all, side by side. */
  only?: number;
  /** Draw saw lines on a CUTS layer. */
  cuts?: boolean;
}

const LAYERS: Array<[name: string, color: number]> = [
  ["SHEET", 8],
  ["TRIM", 253],
  ["PARTS", 7],
  ["LABELS", 3],
  ["CUTS", 1],
];

const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
const num = (value: number) => String(Math.round(value * 10000) / 10000);

/**
 * ASCII DXF (R12) of the nested sheets. Y points up, so the sheet's top edge stays on top.
 * Sheets sit side by side with a gap of one sheet width / 10.
 */
export function layoutDxf(allSheets: ExportSheet[], options: DxfOptions = {}): string {
  const k = options.metric ? 25.4 : 1;
  const sheets = options.only == null ? allSheets : allSheets.filter((sheet) => sheet.index === options.only);
  const out: string[] = [];
  const pair = (code: number, value: string | number) => out.push(String(code), String(value));
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    pair(0, "LINE");
    pair(8, layer);
    pair(10, num(x1));
    pair(20, num(y1));
    pair(30, 0);
    pair(11, num(x2));
    pair(21, num(y2));
    pair(31, 0);
  };
  const box = (layer: string, x: number, y: number, w: number, h: number) => {
    line(layer, x, y, x + w, y);
    line(layer, x + w, y, x + w, y + h);
    line(layer, x + w, y + h, x, y + h);
    line(layer, x, y + h, x, y);
  };

  pair(0, "SECTION");
  pair(2, "HEADER");
  pair(9, "$ACADVER");
  pair(1, "AC1009");
  pair(9, "$INSUNITS");
  pair(70, options.metric ? 4 : 1);
  pair(9, "$MEASUREMENT");
  pair(70, options.metric ? 1 : 0);
  pair(0, "ENDSEC");
  pair(0, "SECTION");
  pair(2, "TABLES");
  pair(0, "TABLE");
  pair(2, "LAYER");
  pair(70, LAYERS.length);
  for (const [name, color] of LAYERS) {
    pair(0, "LAYER");
    pair(2, name);
    pair(70, 0);
    pair(62, color);
    pair(6, "CONTINUOUS");
  }
  pair(0, "ENDTAB");
  pair(0, "ENDSEC");
  pair(0, "SECTION");
  pair(2, "ENTITIES");

  let shift = 0;
  for (const sheet of sheets) {
    const L = sheet.lengthIn * k;
    const W = sheet.widthIn * k;
    const trim = (options.trimIn ?? 0) * k;
    const flip = (y: number) => W - y;
    box("SHEET", shift, 0, L, W);
    if (trim > 0 && 2 * trim < Math.min(L, W)) box("TRIM", shift + trim, trim, L - 2 * trim, W - 2 * trim);
    for (const p of sheet.placements) {
      const w = p.lengthIn * k;
      const h = p.widthIn * k;
      const x = shift + p.xIn * k;
      const y = flip(p.yIn * k + h);
      box("PARTS", x, y, w, h);
      const text = clean(p.label);
      if (text) {
        pair(0, "TEXT");
        pair(8, "LABELS");
        pair(10, num(x + w / 2));
        pair(20, num(y + h / 2));
        pair(30, 0);
        pair(40, num(Math.max(Math.min(w, h) / 8, 0.05)));
        pair(1, text);
        pair(72, 1);
        pair(11, num(x + w / 2));
        pair(21, num(y + h / 2));
        pair(31, 0);
        pair(73, 2);
      }
    }
    if (options.cuts) {
      for (const c of sheet.cuts) {
        if (c.kind === "part") box("CUTS", shift + c.x1 * k, flip(c.y2 * k), (c.x2 - c.x1) * k, (c.y2 - c.y1) * k);
        else line("CUTS", shift + c.x1 * k, flip(c.y1 * k), shift + c.x2 * k, flip(c.y2 * k));
      }
    }
    shift += L + Math.max(L, W) / 10;
  }
  pair(0, "ENDSEC");
  pair(0, "EOF");
  return out.join("\n") + "\n";
}

function cell(value: string | number): string {
  const text = String(value);
  // A leading = + - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? "'" + text : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** One row per saw cut, in the order the saw makes them. Coordinates are from the sheet's top left, in inches. */
export function cutQueueCsv(sheets: ExportSheet[], trimIn = 0): string {
  const rows = ["sheet,step,phase,cut,from_x_in,from_y_in,to_x_in,to_y_in,length_in"];
  for (const sheet of sheets) {
    sheet.cuts.forEach((c, i) => {
      rows.push(
        [
          sheet.index,
          i + 1,
          PHASE_LABEL[phaseOf(c, { lengthIn: sheet.lengthIn, widthIn: sheet.widthIn, trimIn })],
          cell(c.label),
          num(c.x1),
          num(c.y1),
          num(c.x2),
          num(c.y2),
          c.kind === "part" ? "" : num(cutLength(c)),
        ].join(","),
      );
    });
  }
  return rows.join("\n") + "\n";
}
