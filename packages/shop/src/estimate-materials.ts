/**
 * Estimate for a job cut from several materials. Money is in dollars rounded to
 * the cent (round2). A null price or rate is never treated as zero: the line
 * becomes null, the gap is listed in `missing`, and `total` stays null.
 * Percent settings (markup, waste, discount, tax) are percents: 100 = +100%.
 */

export interface MaterialGroupInput {
  key: string;
  label: string;
  sheetCount: number;
  sheetPrice: number | null;
  partAreaSqIn: number;
  sheetAreaSqIn: number;
  partCount: number;
  cutCount: number;
  bandFt: number;
  bandPricePerFt: number | null;
}

export interface MaterialHardwareInput {
  label: string;
  qty: number;
  unitPrice: number | null;
}

export interface MaterialEstimateSettings {
  laborRatePerHour: number | null;
  minutesPerCut: number | null;
  minutesPerPart: number | null;
  markup: number | null;
  chargeMaterialBy: "sheets" | "area";
  areaWastePct: number | null;
  buyPerSheet: number | null;
  outsourceOnly?: boolean;
  installation: {
    enabled: boolean;
    method: "per_box" | "per_linear_ft" | "per_hour" | "flat";
    rate: number | null;
    quantity: number | null;
  };
  discountPct: number | null;
  taxPct: number | null;
}

export interface MaterialEstimateInput {
  groups: MaterialGroupInput[];
  hardware: MaterialHardwareInput[];
  boxes: number;
  settings: MaterialEstimateSettings;
  /** Optional text per line id or setting name, shown as the line's source. */
  sources?: Record<string, string>;
}

export interface EstimateLine {
  id: string;
  label: string;
  amount: number | null;
  source: string;
}

export interface MissingItem {
  what: string;
  where: string;
}

export interface MaterialEstimate {
  lines: EstimateLine[];
  missing: MissingItem[];
  complete: boolean;
  /** Null when anything the total needs is missing. */
  total: number | null;
  /** Sum of the known lines only. Not a price: use it as "so far". */
  partialTotal: number;
  partialTotalLabel: string;
  makeCost: number | null;
  buyCost: number | null;
  cheaper: "make" | "buy" | null;
  cost: number | null;
  sell: number | null;
}

/** The one rounding rule: nearest cent. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function sumOrNull(values: Array<number | null>): number | null {
  let sum = 0;
  for (const v of values) {
    if (v == null) return null;
    sum += v;
  }
  return round2(sum);
}

export function estimateMaterials(input: MaterialEstimateInput): MaterialEstimate {
  const s = input.settings;
  const src = (id: string, fallback: string) => input.sources?.[id] ?? fallback;
  const missing: MissingItem[] = [];
  const seen = new Set<string>();
  const miss = (what: string, where: string) => {
    const k = `${what}|${where}`;
    if (seen.has(k)) return;
    seen.add(k);
    missing.push({ what, where });
  };
  const lines: EstimateLine[] = [];
  const push = (id: string, label: string, amount: number | null, source: string) =>
    lines.push({ id, label, amount, source });

  // Material per group.
  const byArea = s.chargeMaterialBy === "area";
  const materialAmounts: Array<number | null> = [];
  let totalSheets = 0;
  let totalParts = 0;
  let totalCuts = 0;
  for (const g of input.groups) {
    totalSheets += g.sheetCount;
    totalParts += g.partCount;
    totalCuts += g.cutCount;
    let amount: number | null = null;
    if (g.sheetPrice == null) {
      miss("Sheet price", g.label);
    } else if (!byArea) {
      amount = round2(g.sheetCount * g.sheetPrice);
    } else if (s.areaWastePct == null) {
      miss("Area waste percent", "Pricing settings");
    } else if (!(g.sheetAreaSqIn > 0)) {
      miss("Sheet area", g.label);
    } else {
      amount = round2((g.partAreaSqIn / g.sheetAreaSqIn) * (1 + s.areaWastePct / 100) * g.sheetPrice);
    }
    materialAmounts.push(amount);
    const how = byArea
      ? src("pricing.chargeMaterialBy", "Charged by area of parts plus waste")
      : src("pricing.chargeMaterialBy", "Charged by whole sheets used");
    push(`sheets:${g.key}`, `Sheets: ${g.label}`, amount, how);
  }

  // Edge band, all groups together.
  const bandAmounts: Array<number | null> = [];
  for (const g of input.groups) {
    if (g.bandFt <= 0) bandAmounts.push(0);
    else if (g.bandPricePerFt == null) {
      miss("Edge band price", g.label);
      bandAmounts.push(null);
    } else bandAmounts.push(round2(g.bandFt * g.bandPricePerFt));
  }
  const band = sumOrNull(bandAmounts);
  push("band", "Edge band", band, src("band.pricePerFt", "Edge band price per foot"));

  // Hardware.
  const hwAmounts = input.hardware.map((h) => {
    if (h.qty <= 0) return 0;
    if (h.unitPrice == null) {
      miss("Hardware price", h.label);
      return null;
    }
    return round2(h.qty * h.unitPrice);
  });
  const hardware = sumOrNull(hwAmounts);
  push("hardware", "Hardware", hardware, src("hardware", "Hardware catalog prices"));

  // Shop labor and the handling-only labor of buying the cutting.
  const laborNeeded = totalCuts > 0 || totalParts > 0;
  let rateOk = true;
  if (laborNeeded && s.laborRatePerHour == null) {
    miss("Shop labor rate", "Labor settings");
    rateOk = false;
  }
  if (totalCuts > 0 && s.minutesPerCut == null) {
    miss("Minutes per saw cut", "Labor settings");
    rateOk = false;
  }
  if (totalParts > 0 && s.minutesPerPart == null) {
    miss("Minutes to handle each part", "Labor settings");
    rateOk = false;
  }
  const rate = s.laborRatePerHour ?? 0;
  const labor = !rateOk
    ? null
    : round2((((totalCuts * (s.minutesPerCut ?? 0) + totalParts * (s.minutesPerPart ?? 0)) / 60) * rate));
  const handling = totalParts > 0 && (s.laborRatePerHour == null || s.minutesPerPart == null)
    ? null
    : round2(((totalParts * (s.minutesPerPart ?? 0)) / 60) * rate);
  push("labor", "Shop labor", labor, src("labor.ratePerHour", "Shop labor rate, minutes per cut and per part"));

  // Make or buy.
  const material = sumOrNull(materialAmounts);
  const makeCost = s.outsourceOnly ? null : sumOrNull([material, band, hardware, labor]);
  if(s.outsourceOnly && s.buyPerSheet==null) miss("Outsourced sheet price","Buying the cutting");
  const buySheets = s.buyPerSheet == null ? null : round2(totalSheets * s.buyPerSheet);
  const buyCost = sumOrNull([buySheets, band, hardware, handling]);
  let cheaper: "make" | "buy" | null = null;
  if (makeCost != null && buyCost != null) cheaper = buyCost < makeCost ? "buy" : "make";
  else if (makeCost != null) cheaper = "make";
  else if (buyCost != null) cheaper = "buy";
  const cost = cheaper === "buy" ? buyCost : cheaper === "make" ? makeCost : null;
  const knownMake = round2(lines.reduce((sum,line)=>sum+(line.amount ?? 0),0));
  const diff = cost == null || cheaper === "make" ? (cost == null ? null : 0) : round2(cost - knownMake);
  push(
    "buy-diff",
    "Buying the cutting difference",
    diff,
    src("pricing.buyPerSheet", "Subcontractor price per sheet instead of cutting in the shop"),
  );

  // Markup (percent on cost).
  let sell: number | null = null;
  if (s.markup == null) miss("Markup", "Pricing settings");
  else if (cost != null) sell = round2(cost * (1 + s.markup / 100));
  push("markup", "Markup", sell == null || cost == null ? null : round2(sell - cost), src("pricing.markup", "Markup on cost"));

  // Installation.
  const inst = s.installation;
  let installation: number | null = 0;
  if (inst.enabled) {
    installation = null;
    if (inst.rate == null) miss("Installation rate", "Installation settings");
    else if (inst.method !== "flat" && inst.quantity == null) {
      miss("Installation quantity", "Installation settings");
    } else installation = round2(inst.rate * (inst.method === "flat" ? 1 : (inst.quantity ?? 0)));
  }
  push("installation", "Installation", installation, src("installation.rate", `Installation ${inst.method.replace("_", " ")}`));

  // Discount on sell + installation, then tax on the discounted amount.
  const base = sell == null || installation == null ? null : round2(sell + installation);
  let discount: number | null = null;
  if (s.discountPct == null) miss("Discount percent", "Quote settings");
  else if (base != null) discount = -round2((base * s.discountPct) / 100);
  push("discount", "Discount", discount, src("quote.discountPct", "Discount percent on price plus installation"));
  const discounted = base == null || discount == null ? null : round2(base + discount);
  let tax: number | null = null;
  if (s.taxPct == null) miss("Sales tax percent", "Quote settings");
  else if (discounted != null) tax = round2((discounted * s.taxPct) / 100);
  push("tax", "Sales tax", tax, src("quote.taxPct", "Sales tax on the discounted amount"));

  const all = lines.map((l) => l.amount);
  const partialTotal = round2(all.reduce<number>((a, v) => a + (v ?? 0), 0));
  if (cheaper === "buy" && makeCost == null) {
    // The buy route priced the job: gaps that only the make route needs do not block the total.
    const makeOnly = new Set(["Sheet price", "Area waste percent", "Sheet area", "Minutes per saw cut"]);
    for (let i = missing.length - 1; i >= 0; i--) if (makeOnly.has(missing[i].what)) missing.splice(i, 1);
  }
  const complete = missing.length === 0;
  const total = complete && discounted != null && tax != null ? round2(discounted + tax) : null;
  return {
    lines,
    missing,
    complete,
    total,
    partialTotal,
    partialTotalLabel: complete ? "Total" : "Partial total (prices still missing, not a quote)",
    makeCost,
    buyCost,
    cheaper,
    cost,
    sell,
  };
}
