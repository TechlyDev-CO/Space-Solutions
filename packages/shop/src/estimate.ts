import type { JobPart } from "./parts.js";

/**
 * Sample rates so a new shop sees a complete estimate. They are round placeholder numbers, not any
 * shop's prices: each shop enters its own in settings. White sheet $50. Edge band $0.25 per linear
 * foot, plus 4 in and 10% waste. Sheet handling $10. Cutting $0.01 per inch. Markups: materials 50%,
 * labor and machining 50%.
 */
export const SAMPLE_RATES = {
  whiteSheetUsd: 50,
  edgeBandPerLf: 0.25,
  edgeOverageIn: 4,
  edgeWaste: 1.1,
  sheetHandlingUsd: 10,
  cutPerInchUsd: 0.01,
  materialsMarkupPct: 50,
  laborMarkupPct: 50,
} as const;

export interface EstimateInput {
  parts: JobPart[];
  sheetCount: number;
  cutLengthIn: number;
  /** Null means the sheet price is not set. */
  sheetCostUsd: number | null;
  installation: {
    enabled: boolean;
    method: "per_box" | "per_linear_ft" | "per_hour" | "flat";
    rate: number | null;
  };
  boxes: number;
  linearFt: number;
  hours: number;
  /** Subcontractor price for one sheet. Null when the rate card is blank. */
  buyPerSheetUsd: number | null;
  /** One typed price for the cutting. When set, it replaces the per-sheet rate. */
  buyTypedUsd: number | null;
}

export interface EstimateResult {
  materialCents: number | null;
  edgeCents: number;
  handlingCents: number;
  cuttingCents: number;
  makeSellCents: number | null;
  buySellCents: number | null;
  cabinetSellCents: number | null;
  cheaper: "make" | "buy" | "unset";
  installationCents: number | null;
  customerCents: number | null;
  notes: string[];
}

export interface CustomerLine {
  label: string;
  cents: number;
}

export interface CustomerQuote {
  projectName: string;
  lines: CustomerLine[];
  totalCents: number | null;
  notes: string[];
}

function markup(cents: number, percent: number): number {
  return Math.round((cents * (100 + percent)) / 100);
}

export function edgeBandInches(parts: JobPart[]): number {
  return parts.reduce((sum, part) => {
    const edges = part.bandLong + part.bandShort;
    const length = part.bandLong * part.lengthIn + part.bandShort * part.widthIn;
    return sum + (length + edges * SAMPLE_RATES.edgeOverageIn) * part.qty;
  }, 0);
}

export function estimateJob(input: EstimateInput): EstimateResult {
  const notes: string[] = [];
  const materialCents =
    input.sheetCostUsd == null ? null : Math.round(input.sheetCount * input.sheetCostUsd * 100);
  if (materialCents == null) notes.push("PRICE NEEDED for the sheet.");
  const edgeCents = Math.round(
    (edgeBandInches(input.parts) / 12) * SAMPLE_RATES.edgeWaste * SAMPLE_RATES.edgeBandPerLf * 100,
  );
  const handlingCents = Math.round(input.sheetCount * SAMPLE_RATES.sheetHandlingUsd * 100);
  const cuttingCents = Math.round(input.cutLengthIn * SAMPLE_RATES.cutPerInchUsd * 100);
  const makeSellCents =
    materialCents == null
      ? null
      : markup(materialCents + edgeCents, SAMPLE_RATES.materialsMarkupPct) +
        markup(handlingCents + cuttingCents, SAMPLE_RATES.laborMarkupPct);
  let buyCost: number | null = null;
  if (input.buyTypedUsd != null) buyCost = Math.round(input.buyTypedUsd * 100);
  else if (input.buyPerSheetUsd != null) buyCost = Math.round(input.sheetCount * input.buyPerSheetUsd * 100);
  const buySellCents = buyCost == null ? null : markup(buyCost, SAMPLE_RATES.laborMarkupPct);
  let cheaper: EstimateResult["cheaper"] = "unset";
  let cabinetSellCents: number | null = makeSellCents;
  if (makeSellCents != null && buySellCents != null) {
    if (buySellCents < makeSellCents) {
      cheaper = "buy";
      cabinetSellCents = buySellCents;
    } else {
      cheaper = "make";
      cabinetSellCents = makeSellCents;
    }
  } else if (makeSellCents != null) cheaper = "make";
  else if (buySellCents != null) {
    cheaper = "buy";
    cabinetSellCents = buySellCents;
  }
  const installationCents = installationOf(input, notes);
  const customerCents =
    cabinetSellCents == null || installationCents == null ? null : cabinetSellCents + installationCents;
  return {
    materialCents,
    edgeCents,
    handlingCents,
    cuttingCents,
    makeSellCents,
    buySellCents,
    cabinetSellCents,
    cheaper,
    installationCents,
    customerCents,
    notes,
  };
}

function installationOf(input: EstimateInput, notes: string[]): number | null {
  if (!input.installation.enabled) return 0;
  if (input.installation.rate == null) {
    notes.push("PRICE NEEDED for installation.");
    return null;
  }
  const rate = input.installation.rate;
  if (input.installation.method === "flat") return Math.round(rate * 100);
  if (input.installation.method === "per_box") return Math.round(rate * input.boxes * 100);
  if (input.installation.method === "per_linear_ft") return Math.round(rate * input.linearFt * 100);
  return Math.round(rate * input.hours * 100);
}

/** Sell prices only. Costs and margins stay off this object. */
export function customerQuote(
  projectName: string,
  result: EstimateResult,
): CustomerQuote {
  const lines: CustomerLine[] = [];
  if (result.cabinetSellCents != null) lines.push({ label: "Cabinets", cents: result.cabinetSellCents });
  if (result.installationCents != null && result.installationCents > 0) {
    lines.push({ label: "Installation", cents: result.installationCents });
  }
  return {
    projectName,
    lines,
    totalCents: result.customerCents,
    notes: result.notes.filter((note) => note.startsWith("PRICE NEEDED")),
  };
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars.toLocaleString("en-US")}.${remainder}`;
}
