export type MaterialKind =
  | "melamine" | "plywood" | "mdf" | "veneer" | "solid_wood" | "laminate" | "high_gloss" | "other";

export interface MaterialColor {
  id: string;
  name: string;
  /** Hex color or image url. */
  swatch: string;
  supplierCode?: string;
}

export interface MaterialSheet {
  id: string;
  lengthIn: number;
  widthIn: number;
  trimIn: number;
}

export interface Material {
  id: string;
  name: string;
  /** One of MaterialKind, or the user's own free text. */
  kind: MaterialKind | (string & {});
  thicknessIn: number;
  grain: boolean;
  band: { name: string; pricePerFt: number | null };
  supplier?: string;
  notes?: string;
  colors: MaterialColor[];
  sheets: MaterialSheet[];
  /** Keyed by priceKey(colorId, sheetId). A missing or null cell is PRICE NEEDED. */
  prices: Record<string, number | null>;
}

export function priceKey(colorId: string, sheetId: string): string {
  return `${colorId}:${sheetId}`;
}

export function sheetPrice(material: Material, colorId: string, sheetId: string): number | null {
  const value = material.prices[priceKey(colorId, sheetId)];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function missingPrices(material: Material): Array<{ colorId: string; sheetId: string }> {
  const out: Array<{ colorId: string; sheetId: string }> = [];
  for (const color of material.colors) {
    for (const sheet of material.sheets) {
      if (sheetPrice(material, color.id, sheet.id) === null) out.push({ colorId: color.id, sheetId: sheet.id });
    }
  }
  return out;
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/** Plain-English problems; an empty list means the material is usable. */
export function validateMaterial(material: Material): string[] {
  const problems: string[] = [];
  const name = material.name || "This material";
  if (material.colors.length === 0) problems.push(`${name} has no colors yet. Add at least one.`);
  if (material.sheets.length === 0) problems.push(`${name} has no sheet sizes yet. Add at least one.`);
  for (const sheet of material.sheets) {
    const label = `${sheet.lengthIn} x ${sheet.widthIn} in`;
    if (sheet.lengthIn <= 2 * sheet.trimIn || sheet.widthIn <= 2 * sheet.trimIn) {
      problems.push(`Sheet ${label} is too small for its trim of ${sheet.trimIn} in per side: nothing would be left to cut.`);
    }
  }
  for (const id of duplicates(material.colors.map((c) => c.id))) problems.push(`Two colors share the id "${id}".`);
  for (const id of duplicates(material.sheets.map((s) => s.id))) problems.push(`Two sheet sizes share the id "${id}".`);
  for (const [key, price] of Object.entries(material.prices)) {
    if (typeof price === "number" && price < 0) problems.push(`The price for ${key} is negative.`);
  }
  if (material.band.pricePerFt !== null && material.band.pricePerFt < 0) problems.push("The edge band price is negative.");
  return problems;
}

export function addSheetSize(
  material: Material,
  size: { lengthIn: number; widthIn: number; trimIn: number },
): Material {
  const taken = new Set(material.sheets.map((s) => s.id));
  const base = `sheet-${size.lengthIn}x${size.widthIn}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return { ...material, sheets: [...material.sheets, { id, ...size }] };
}

/** One "Melamine 3/4" material from an old Cabinet Quote backup. */
export function legacyMelamine(colors: Array<{ id: string; name: string; hex: string; price?: number | null }>): Material {
  const sheet: MaterialSheet = { id: "sheet-96x48", lengthIn: 96, widthIn: 48, trimIn: 0 };
  const prices: Record<string, number | null> = {};
  for (const c of colors) prices[priceKey(c.id, sheet.id)] = typeof c.price === "number" ? c.price : null;
  return {
    id: "melamine-3-4",
    name: "Melamine 3/4",
    kind: "melamine",
    thicknessIn: 0.75,
    grain: false,
    band: { name: "Matching edge band", pricePerFt: null },
    colors: colors.map((c) => ({ id: c.id, name: c.name, swatch: c.hex })),
    sheets: [sheet],
    prices,
  };
}
