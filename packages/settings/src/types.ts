export const GOAL_KEYS = [
  "fewest_sheets",
  "cheapest_mix",
  "largest_offcut",
  "fewest_cuts",
] as const;

export type GoalKey = (typeof GOAL_KEYS)[number];

export type CuttingMode = "panel_saw" | "cnc" | "subcontract";

/** What kind of piece it is. Projects, the piece list and the cam rule all use these ids. */
export const PIECE_TYPES = [
  { id: "horizontals", label: "Horizontals" },
  { id: "fixed", label: "Fixed shelves" },
  { id: "verticals", label: "Verticals" },
  { id: "doors", label: "Doors and fronts" },
  { id: "drawers", label: "Drawer boxes" },
  { id: "corners", label: "Corner shelves" },
  { id: "other", label: "Other" },
] as const;

export type PieceType = (typeof PIECE_TYPES)[number]["id"];

export type InstallationMethod = "per_box" | "per_linear_ft" | "per_hour" | "flat";

export interface Settings {
  stock: {
    thicknessIn: number;
    sheetLengthIn: number;
    sheetWidthIn: number;
    sheetCost: number | null;
    quantity: number | "unlimited";
    kerfIn: number;
    trimIn: number;
  };
  cutting: {
    mode: CuttingMode;
    goalOrder: GoalKey[];
  };
  installation: {
    enabled: boolean;
    method: InstallationMethod;
    rate: number | null;
  };
  labor: {
    ratePerHour: number | null;
    minutesPerCut: number | null;
    minutesPerPart: number | null;
  };
  pricing: {
    markup: number | null;
    minMarginPct: number | null;
    chargeMaterialBy: "sheets" | "area";
    areaWastePct: number | null;
  };
  band: {
    pricePerFt: number | null;
    defaultEdges: "front" | "all" | "none";
  };
  cams: {
    /** Piece types joined with cams. Empty means this shop, client or project uses none. */
    types: PieceType[];
    perPiece: number;
    price: number | null;
  };
  buy: {
    perSheet: number | null;
  };
  quote: {
    validDays: number;
    depositPct: number | null;
    showLinePrices: boolean;
    taxPct: number | null;
    /** Percent off the sell price plus installation. Null is not zero: the shop types 0 when there is no discount. */
    discountPct: number | null;
    terms: string;
  };
  units: {
    display: "in" | "mm";
    fraction: 8 | 16 | 32;
  };
  import: {
    cvUnits: "in" | "mm";
    cvSizeIs: "finished" | "cut";
    matchMaterialsBy: "name" | "id";
  };
  ai: {
    writes: "ask" | "allow" | "off";
    sendQuotes: "ask" | "off";
  };
  look: {
    motion: "full" | "less" | "off";
  };
}

export type SettingPath =
  | "stock.thicknessIn"
  | "stock.sheetLengthIn"
  | "stock.sheetWidthIn"
  | "stock.sheetCost"
  | "stock.quantity"
  | "stock.kerfIn"
  | "stock.trimIn"
  | "cutting.mode"
  | "cutting.goalOrder"
  | "installation.enabled"
  | "installation.method"
  | "installation.rate"
  | "labor.ratePerHour"
  | "labor.minutesPerCut"
  | "labor.minutesPerPart"
  | "pricing.markup"
  | "pricing.minMarginPct"
  | "pricing.chargeMaterialBy"
  | "pricing.areaWastePct"
  | "band.pricePerFt"
  | "band.defaultEdges"
  | "cams.types"
  | "cams.perPiece"
  | "cams.price"
  | "buy.perSheet"
  | "quote.validDays"
  | "quote.depositPct"
  | "quote.showLinePrices"
  | "quote.taxPct"
  | "quote.discountPct"
  | "quote.terms"
  | "units.display"
  | "units.fraction"
  | "import.cvUnits"
  | "import.cvSizeIs"
  | "import.matchMaterialsBy"
  | "ai.writes"
  | "ai.sendQuotes"
  | "look.motion";

export type SettingLeaf = {
  [Group in keyof Settings]: Settings[Group][keyof Settings[Group]];
}[keyof Settings];

export type SourceName = "default" | "global" | "client" | "project";

export interface ResolvedField {
  value: SettingLeaf;
  source: SourceName;
  locked: boolean;
  lockedAt?: "global" | "client";
}

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface SettingsLayer {
  values: DeepPartial<Settings>;
  locks?: SettingPath[];
}

export const SETTING_PATHS: SettingPath[] = [
  "stock.thicknessIn",
  "stock.sheetLengthIn",
  "stock.sheetWidthIn",
  "stock.sheetCost",
  "stock.quantity",
  "stock.kerfIn",
  "stock.trimIn",
  "cutting.mode",
  "cutting.goalOrder",
  "installation.enabled",
  "installation.method",
  "installation.rate",
  "labor.ratePerHour",
  "labor.minutesPerCut",
  "labor.minutesPerPart",
  "pricing.markup",
  "pricing.minMarginPct",
  "pricing.chargeMaterialBy",
  "pricing.areaWastePct",
  "band.pricePerFt",
  "band.defaultEdges",
  "cams.types",
  "cams.perPiece",
  "cams.price",
  "buy.perSheet",
  "quote.validDays",
  "quote.depositPct",
  "quote.showLinePrices",
  "quote.taxPct",
  "quote.discountPct",
  "quote.terms",
  "units.display",
  "units.fraction",
  "import.cvUnits",
  "import.cvSizeIs",
  "import.matchMaterialsBy",
  "ai.writes",
  "ai.sendQuotes",
  "look.motion",
];
