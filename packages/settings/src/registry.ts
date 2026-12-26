import { APP_DEFAULTS as D } from "./defaults.js";
import { PIECE_TYPES, type SettingLeaf, type SettingPath } from "./types.js";

export type SettingType = "number" | "text" | "choice" | "bool" | "list" | "set";

export interface SettingOption {
  value: string | number;
  label: string;
}

export interface SettingEntry {
  key: SettingPath;
  label: string;
  group: string;
  type: SettingType;
  unit?: string;
  options?: SettingOption[];
  default: SettingLeaf;
  help?: string;
}

const GOALS: SettingOption[] = [
  { value: "fewest_sheets", label: "Fewest sheets" },
  { value: "cheapest_mix", label: "Cheapest mix of sizes" },
  { value: "largest_offcut", label: "Largest leftover piece" },
  { value: "fewest_cuts", label: "Fewest cuts" },
];

/** Every configurable value. Money and rates are null until the shop types them: the app shows PRICE NEEDED. */
export const SETTING_REGISTRY: SettingEntry[] = [
  { key: "stock.thicknessIn", label: "Board thickness", group: "Materials and stock", type: "number", unit: "in", default: D.stock.thicknessIn },
  { key: "stock.sheetLengthIn", label: "Sheet length", group: "Materials and stock", type: "number", unit: "in", default: D.stock.sheetLengthIn },
  { key: "stock.sheetWidthIn", label: "Sheet width", group: "Materials and stock", type: "number", unit: "in", default: D.stock.sheetWidthIn },
  { key: "stock.sheetCost", label: "Cost per sheet", group: "Materials and stock", type: "number", unit: "$/sheet", default: D.stock.sheetCost, help: "Blank shows PRICE NEEDED." },
  { key: "stock.quantity", label: "Sheets on hand", group: "Materials and stock", type: "number", unit: "sheets", default: D.stock.quantity, help: "A number, or unlimited." },
  { key: "stock.kerfIn", label: "Saw cut width (kerf)", group: "Cutting", type: "number", unit: "in", default: D.stock.kerfIn },
  { key: "stock.trimIn", label: "Trim removed from each sheet edge", group: "Cutting", type: "number", unit: "in", default: D.stock.trimIn },
  {
    key: "cutting.mode", label: "How you cut", group: "Cutting", type: "choice", default: D.cutting.mode,
    options: [
      { value: "panel_saw", label: "Panel saw" },
      { value: "cnc", label: "CNC router" },
      { value: "subcontract", label: "Cut by a subcontractor" },
    ],
  },
  { key: "cutting.goalOrder", label: "What matters most when packing sheets", group: "Cutting", type: "list", options: GOALS, default: D.cutting.goalOrder, help: "First is most important." },
  { key: "installation.enabled", label: "Charge for installation", group: "Installation", type: "bool", default: D.installation.enabled },
  {
    key: "installation.method", label: "Installation charged by", group: "Installation", type: "choice", default: D.installation.method,
    options: [
      { value: "per_box", label: "Per cabinet box" },
      { value: "per_linear_ft", label: "Per linear foot" },
      { value: "per_hour", label: "Per hour" },
      { value: "flat", label: "Flat amount" },
    ],
  },
  { key: "installation.rate", label: "Installation price", group: "Installation", type: "number", unit: "$", default: D.installation.rate },
  { key: "labor.ratePerHour", label: "Shop labor rate", group: "Labor", type: "number", unit: "$/hr", default: D.labor.ratePerHour },
  { key: "labor.minutesPerCut", label: "Minutes per saw cut", group: "Labor", type: "number", unit: "min", default: D.labor.minutesPerCut },
  { key: "labor.minutesPerPart", label: "Minutes to handle each part", group: "Labor", type: "number", unit: "min", default: D.labor.minutesPerPart },
  { key: "pricing.markup", label: "Markup on cost", group: "Pricing", type: "number", unit: "%", default: D.pricing.markup },
  { key: "pricing.minMarginPct", label: "Lowest profit margin allowed", group: "Pricing", type: "number", unit: "%", default: D.pricing.minMarginPct, help: "Warns when a quote falls below it." },
  {
    key: "pricing.chargeMaterialBy", label: "Charge material by", group: "Pricing", type: "choice", default: D.pricing.chargeMaterialBy,
    options: [
      { value: "sheets", label: "Whole sheets used" },
      { value: "area", label: "Area of parts plus waste" },
    ],
  },
  { key: "pricing.areaWastePct", label: "Waste added when charging by area", group: "Pricing", type: "number", unit: "%", default: D.pricing.areaWastePct },
  { key: "band.pricePerFt", label: "Edge band price", group: "Edge band", type: "number", unit: "$/ft", default: D.band.pricePerFt },
  {
    key: "band.defaultEdges", label: "Edges banded by default", group: "Edge band", type: "choice", default: D.band.defaultEdges,
    options: [
      { value: "front", label: "Visible front edges only" },
      { value: "all", label: "All edges" },
      { value: "none", label: "None" },
    ],
  },
  {
    key: "cams.types", label: "Pieces joined with cams", group: "Cams", type: "set", default: D.cams.types,
    options: PIECE_TYPES.map(({ id, label }) => ({ value: id, label })),
    help: "Any piece can have its own number of cams in its project.",
  },
  { key: "cams.perPiece", label: "Cams on each piece", group: "Cams", type: "number", default: D.cams.perPiece },
  { key: "cams.price", label: "Cam price", group: "Cams", type: "number", unit: "$/cam", default: D.cams.price },
  { key: "buy.perSheet", label: "Price to have sheets cut for you", group: "Buying the cutting", type: "number", unit: "$/sheet", default: D.buy.perSheet },
  { key: "quote.validDays", label: "Quote valid for", group: "Quotes and documents", type: "number", unit: "days", default: D.quote.validDays },
  { key: "quote.depositPct", label: "Deposit to start work", group: "Quotes and documents", type: "number", unit: "%", default: D.quote.depositPct },
  { key: "quote.showLinePrices", label: "Show each line price to the customer", group: "Quotes and documents", type: "bool", default: D.quote.showLinePrices },
  { key: "quote.taxPct", label: "Sales tax", group: "Quotes and documents", type: "number", unit: "%", default: D.quote.taxPct, help: "Type 0 for none." },
  { key: "quote.discountPct", label: "Discount", group: "Quotes and documents", type: "number", unit: "%", default: D.quote.discountPct, help: "Type 0 for none." },
  { key: "quote.terms", label: "Terms printed on the quote", group: "Quotes and documents", type: "text", default: D.quote.terms },
  {
    key: "units.display", label: "Show sizes in", group: "Units", type: "choice", default: D.units.display,
    options: [{ value: "in", label: "Inches" }, { value: "mm", label: "Millimeters" }],
  },
  {
    key: "units.fraction", label: "Smallest inch fraction shown", group: "Units", type: "choice", default: D.units.fraction,
    options: [{ value: 8, label: "1/8 in" }, { value: 16, label: "1/16 in" }, { value: 32, label: "1/32 in" }],
  },
  {
    key: "import.cvUnits", label: "Cabinet Vision files use", group: "Import", type: "choice", default: D.import.cvUnits,
    options: [{ value: "in", label: "Inches" }, { value: "mm", label: "Millimeters" }],
  },
  {
    key: "import.cvSizeIs", label: "Part sizes in the file are", group: "Import", type: "choice", default: D.import.cvSizeIs,
    options: [{ value: "finished", label: "Finished size" }, { value: "cut", label: "Cut size" }],
  },
  {
    key: "import.matchMaterialsBy", label: "Match imported materials by", group: "Import", type: "choice", default: D.import.matchMaterialsBy,
    options: [{ value: "name", label: "Name" }, { value: "id", label: "Code or id" }],
  },
  {
    key: "ai.writes", label: "When an assistant wants to change something", group: "AI agents", type: "choice", default: D.ai.writes,
    options: [{ value: "ask", label: "Ask me first" }, { value: "allow", label: "Allow" }, { value: "off", label: "Off" }],
  },
  {
    key: "ai.sendQuotes", label: "When an assistant wants to send a quote", group: "AI agents", type: "choice", default: D.ai.sendQuotes,
    options: [{ value: "ask", label: "Ask me first" }, { value: "off", label: "Off" }],
  },
  {
    key: "look.motion", label: "Animations", group: "Look and motion", type: "choice", default: D.look.motion,
    options: [{ value: "full", label: "Full" }, { value: "less", label: "Less" }, { value: "off", label: "Off" }],
  },
];

export function settingEntry(key: string): SettingEntry | undefined {
  return SETTING_REGISTRY.find((entry) => entry.key === key);
}

/** Money and rates: their default must stay null. */
export function isMoneyEntry(entry: SettingEntry): boolean {
  return entry.unit?.startsWith("$") === true || entry.unit === "%";
}
