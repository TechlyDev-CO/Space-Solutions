import type { Settings } from "./types.js";

/** Shipped starting values. A shop replaces these; they are not measured facts. */
export const APP_DEFAULTS: Settings = {
  stock: {
    thicknessIn: 0.75,
    sheetLengthIn: 96,
    sheetWidthIn: 48,
    sheetCost: null,
    quantity: "unlimited",
    kerfIn: 0.125,
    trimIn: 0,
  },
  cutting: {
    mode: "panel_saw",
    goalOrder: ["fewest_sheets", "cheapest_mix", "largest_offcut", "fewest_cuts"],
  },
  installation: {
    enabled: false,
    method: "per_box",
    rate: null,
  },
  labor: { ratePerHour: null, minutesPerCut: null, minutesPerPart: null },
  pricing: { markup: null, minMarginPct: null, chargeMaterialBy: "sheets", areaWastePct: null },
  band: { pricePerFt: null, defaultEdges: "front" },
  cams: { types: [], perPiece: 4, price: null },
  buy: { perSheet: null },
  quote: { validDays: 30, depositPct: null, showLinePrices: true, taxPct: null, discountPct: null, terms: "" },
  units: { display: "in", fraction: 16 },
  import: { cvUnits: "in", cvSizeIs: "finished", matchMaterialsBy: "name" },
  ai: { writes: "ask", sendQuotes: "ask" },
  look: { motion: "full" },
};
