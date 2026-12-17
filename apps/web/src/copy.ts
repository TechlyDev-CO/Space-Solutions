import { formatInches, formatMeasure } from "@cabinet-studio/shop";
import type { InstallationMethod, Settings } from "@cabinet-studio/settings";

export const MODE_LABEL = {
  panel_saw: "Panel saw",
  cnc: "CNC",
  subcontract: "Subcontract",
} as const;

export const METHOD_LABEL = {
  per_box: "Per box",
  per_linear_ft: "Per linear foot",
  per_hour: "Per hour",
  flat: "Flat amount",
} as const;

export const MODE_HINT = {
  panel_saw: "Straight cuts across the sheet",
  cnc: "Parts nested on the sheet",
  subcontract: "Material count, no layout",
} as const;

export const METHOD_HINT: Record<InstallationMethod, string> = {
  per_box: "Dollars for each cabinet box",
  per_linear_ft: "Dollars for each foot of cabinet run",
  per_hour: "Dollars for each hour on site",
  flat: "One dollar amount for the whole job",
};

export function rateLabel(method: InstallationMethod): string {
  if (method === "per_box") return "Dollars per cabinet box";
  if (method === "per_linear_ft") return "Dollars per linear foot";
  if (method === "per_hour") return "Dollars per hour";
  return "Dollars for the whole job";
}

export function inches(value: number, denom = 16): string {
  return `${formatInches(value, denom)} in`;
}

export function displaySize(value: number, units: Settings["units"]): string {
  if (units.display === "mm") return formatMeasure(value, "mm", units.fraction);
  return inches(value, units.fraction);
}

export function money(value: number | null): string {
  if (value === null) return "No price";
  return `$${value.toFixed(2)}`;
}

export function installLine(settings: Settings): string {
  if (!settings.installation.enabled) return "No installation";
  const how = METHOD_LABEL[settings.installation.method].toLowerCase();
  if (settings.installation.rate === null) return `Installation, ${how}`;
  return `${money(settings.installation.rate)} ${how}`;
}

export function jobLine(settings: Settings): string {
  return `${MODE_LABEL[settings.cutting.mode]} · ${displaySize(settings.stock.thicknessIn, settings.units)} · ${installLine(settings)}`;
}

export function sheetLine(settings: Settings): string {
  const stock = settings.stock;
  return `${displaySize(stock.thicknessIn, settings.units)} thick, ${displaySize(stock.sheetLengthIn, settings.units)} × ${displaySize(stock.sheetWidthIn, settings.units)}`;
}
