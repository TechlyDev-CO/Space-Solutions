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

/** Cells copied from a spreadsheet: tabs between columns, quotes around cells that hold tabs or line breaks. */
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
