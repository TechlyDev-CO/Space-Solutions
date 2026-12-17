import { priceKey, type Material } from "@cabinet-studio/settings";
import { SAMPLE_RATES } from "@cabinet-studio/shop";

function sheet(id: string, lengthIn: number, widthIn: number, trimIn = 0) {
  return { id, lengthIn, widthIn, trimIn };
}

/**
 * Sample catalog for a shop that has not saved one yet.
 * The one priced cell is the sample white sheet. Every other cell stays blank.
 */
export function sampleMaterials(): Material[] {
  const melamineSheets = [sheet("96x48", 96, 48), sheet("97x49", 97, 49)];
  const white = "white";
  const prices: Record<string, number | null> = {};
  for (const color of [white, "maple", "folkstone", "black"]) {
    for (const size of melamineSheets) prices[priceKey(color, size.id)] = null;
  }
  prices[priceKey(white, "96x48")] = SAMPLE_RATES.whiteSheetUsd;
  return [
    {
      id: "melamine-34",
      name: "Melamine 3/4",
      kind: "melamine",
      thicknessIn: 0.75,
      grain: false,
      band: { name: "Matching edge band", pricePerFt: SAMPLE_RATES.edgeBandPerLf },
      colors: [
        { id: white, name: "White", swatch: "#f4f1ea" },
        { id: "maple", name: "Maple", swatch: "#c4894a" },
        { id: "folkstone", name: "Folkstone grey", swatch: "#8d8a84" },
        { id: "black", name: "Matte black", swatch: "#1c1c1c" },
      ],
      sheets: melamineSheets,
      prices,
    },
    {
      id: "birch-34",
      name: "Birch plywood 3/4",
      kind: "plywood",
      thicknessIn: 0.75,
      grain: true,
      band: { name: "Birch edge band", pricePerFt: null },
      colors: [{ id: "clear", name: "Clear", swatch: "#e6c48a" }],
      sheets: [sheet("96x48", 96, 48)],
      prices: { [priceKey("clear", "96x48")]: null },
    },
    {
      id: "mdf-34",
      name: "Paint-grade MDF 3/4",
      kind: "mdf",
      thicknessIn: 0.75,
      grain: false,
      band: { name: "Paint-grade edge", pricePerFt: null },
      colors: [{ id: "raw", name: "Raw", swatch: "#c4a574" }],
      sheets: [sheet("96x48", 96, 48), sheet("120x60", 120, 60)],
      prices: { [priceKey("raw", "96x48")]: null, [priceKey("raw", "120x60")]: null },
    },
    {
      id: "oak-34",
      name: "Oak veneer plywood 3/4",
      kind: "veneer",
      thicknessIn: 0.75,
      grain: true,
      band: { name: "Oak edge band", pricePerFt: null },
      colors: [{ id: "natural", name: "Natural", swatch: "#b5814a" }],
      sheets: [sheet("96x48", 96, 48)],
      prices: { [priceKey("natural", "96x48")]: null },
    },
    {
      id: "melamine-14",
      name: "Melamine back 1/4",
      kind: "melamine",
      thicknessIn: 0.25,
      grain: false,
      band: { name: "None", pricePerFt: null },
      colors: [{ id: "white", name: "White", swatch: "#f7f4ee" }],
      sheets: [sheet("96x48", 96, 48)],
      prices: { [priceKey("white", "96x48")]: null },
    },
  ];
}

export const PIECE_SECTIONS = [
  { id: "horizontals", label: "Horizontals" },
  { id: "verticals", label: "Verticals" },
  { id: "doors", label: "Doors and fronts" },
  { id: "drawers", label: "Drawer boxes" },
  { id: "corners", label: "Corner shelves" },
  { id: "other", label: "Other" },
] as const;

export function sectionLabel(id: string): string {
  return PIECE_SECTIONS.find((section) => section.id === id)?.label ?? id;
}
