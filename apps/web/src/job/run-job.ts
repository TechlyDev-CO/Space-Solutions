import { optimizeGroups, type GroupResult, type GroupSize } from "@cabinet-studio/cutlist";
import { sheetPrice, type Material, type Settings } from "@cabinet-studio/settings";
import { round2, estimateMaterials, type JobPart, type MaterialEstimate } from "@cabinet-studio/shop";
import { workbookGroup } from "../cutting/workbook";
import type { Snapshot } from "../cutting/plan";
import { CAMS_LABEL, camTotal } from "./cams";
import { cutParts } from "./design";
import type { JobDetails } from "../book";

export interface PieceAssignment {
  material: Material;
  colorId: string;
  section: string;
}

export interface JobRun {
  workbook?: Snapshot;
  /** Only set if removing the indicated grain constraints would reproduce the saved guide exactly. */
  grainConflict?: "sheet" | "pieces" | "both";
  layoutChanged: boolean;
  missingStock: boolean;
  pieceCosts: { id: string; label: string; qty: number; cost: number | null }[];
  groups: GroupResult[];
  estimate: MaterialEstimate;
  /** Cams for the whole job. */
  cams: number;
  /** Sheet the optimizer used, per group key. */
  chosen: Record<string, GroupSize | null>;
}

function assignment(partId: string, details: JobDetails, materials: Material[]): PieceAssignment | null {
  const note = details.pieces[partId];
  const section = note?.section || "other";
  const fronts = !details.frontsSame && section === "doors";
  const materialId = note?.materialId || (fronts ? details.frontMaterialId : details.boxMaterialId);
  const colorId = note?.colorId || (fronts ? details.frontColorId : details.boxColorId);
  const material = materialId ? materials.find((item) => item.id === materialId) : materials[0];
  const color = colorId ? material?.colors.find((item) => item.id === colorId) : material?.colors[0];
  if (!material || !color) return null;
  return { material, colorId: color?.id ?? "", section };
}

function groupKey(materialId: string, colorId: string): string {
  return `${materialId}:${colorId}`;
}

/** With a grain, no piece turns: its length stays along the length of the sheet. */
export function grainOf(details: JobDetails, key: string, material: Material | undefined): boolean {
  return details.grain?.[key] ?? material?.grain ?? false;
}

function sizesFor(
  material: Material,
  colorId: string,
  pick: string | undefined,
  custom: JobDetails["customSheets"][string] | undefined,
  settings: Settings,
): GroupSize[] {
  const listed: GroupSize[] = material.sheets.map((size) => ({
    id: size.id,
    lengthIn: size.lengthIn,
    widthIn: size.widthIn,
    trimIn: size.trimIn,
    cost: sheetPrice(material, colorId, size.id),
    quantity: "unlimited",
  }));
  if (custom) {
    listed.push({
      id: "custom",
      lengthIn: custom.lengthIn,
      widthIn: custom.widthIn,
      trimIn: custom.trimIn,
      cost: custom.cost,
      quantity: "unlimited",
    });
  }
  if (listed.length === 0) {
    listed.push({
      id: "stock",
      lengthIn: settings.stock.sheetLengthIn,
      widthIn: settings.stock.sheetWidthIn,
      trimIn: settings.stock.trimIn,
      cost: settings.stock.sheetCost,
      quantity: settings.stock.quantity,
    });
  }
  if (!pick) return listed;
  const chosen = listed.find((size) => size.id === pick);
  return chosen ? [chosen] : listed;
}

function bandFeet(part: JobPart): number {
  return ((part.bandLong * part.lengthIn + part.bandShort * part.widthIn) * part.qty) / 12;
}

/** Pack each material and color, then price the job. A missing rate stays null. */
export function runJob(parts: JobPart[], details: JobDetails, materials: Material[], settings: Settings, workbook?: Snapshot): JobRun {
  const buckets = new Map<string, { material: Material; colorId: string; parts: JobPart[] }>();
  const issues: string[] = [];
  for (const part of parts) {
    const placed = assignment(part.id, details, materials);
    if (!placed) {
      issues.push("Choose an available material and finish for " + part.label);
      continue;
    }
    const key = groupKey(placed.material.id, placed.colorId);
    const bucket = buckets.get(key) ?? { material: placed.material, colorId: placed.colorId, parts: [] };
    bucket.parts.push(part);
    buckets.set(key, bucket);
  }
  const missingStock = issues.length > 0;
  const requestGroups = [...buckets.entries()].map(([key, bucket]) => ({
    key,
    label: `${bucket.material.name}, ${bucket.material.colors.find((color) => color.id === bucket.colorId)?.name ?? "Color"}`,
    grain: grainOf(details, key, bucket.material),
    parts: bucket.parts.map((part) => ({
      id: part.id,
      label: part.label,
      lengthIn: part.lengthIn,
      widthIn: part.widthIn,
      qty: part.qty,
      grain: part.grain || grainOf(details, key, bucket.material),
    })),
    sizes: sizesFor(bucket.material, bucket.colorId, details.sheetPick[key], details.customSheets[key], settings).map(
      (size) => ({ ...size, cost: details.prices?.[key + ":" + size.id] ?? size.cost }),
    ),
  }));
  let original: GroupResult | undefined;
  let grainConflict: JobRun["grainConflict"];
  if (
    workbook && details.savedGuide && !missingStock && requestGroups.length === 1 &&
    settings.cutting.mode === "panel_saw" && parts.every((p) => !p.bandLong && !p.bandShort)
  ) {
    const group = requestGroups[0];
    const pieceLocks = parts.some((p) => p.grain);
    if (group.grain || pieceLocks) {
      // Diagnose only. Never use a layout that ignores the actual stock or piece locks.
      const unlocked = { ...group, grain: false, parts: group.parts.map((p) => ({ ...p, grain: false })) };
      if (workbookGroup(details.savedGuide, workbook, unlocked, settings.stock.kerfIn)) {
        grainConflict = group.grain ? (pieceLocks ? "both" : "sheet") : "pieces";
      }
    } else {
      original = workbookGroup(details.savedGuide, workbook, group, settings.stock.kerfIn);
    }
  }
  const packed = original ? { groups: [original] } : optimizeGroups(
    { groups: requestGroups, kerfIn: settings.stock.kerfIn, mode: settings.cutting.mode },
    settings.cutting.goalOrder,
  );
  const chosen: Record<string, GroupSize | null> = {};
  const groups = packed.groups.map((group, index) => {
    const source = requestGroups[index];
    const size = source.sizes.find((item) => item.id === group.chosenSizeId) ?? source.sizes[0] ?? null;

    chosen[group.key] = size;
    const partArea = source.parts.reduce((sum, part) => sum + part.lengthIn * part.widthIn * part.qty, 0);
    const sheetArea = size ? size.lengthIn * size.widthIn : 0;
    const bandFt = buckets.get(group.key)?.parts.reduce((sum, part) => sum + bandFeet(part), 0) ?? 0;
    return {
      key: group.key,
      label: group.label,
      sheetCount: group.sheetCount,
      sheetPrice: size?.cost ?? null,
      partAreaSqIn: partArea,
      sheetAreaSqIn: sheetArea,
      partCount: source.parts.reduce((sum, part) => sum + part.qty, 0),
      cutCount: group.result.cutCount,
      bandFt,
      bandPricePerFt: details.prices?.[group.key + ":edge"] ?? buckets.get(group.key)?.material.band.pricePerFt ?? null,
      packed: { ...group, partIds: source.parts.map(p => p.id), sheetArea },
    };
  });
  const boxes = details.generated ? (details.run?.count ?? 0) : 0;
  const method = settings.installation.method;
  const quantity = details.installationQty ?? (method === "per_box" && boxes ? boxes : null);
  const cams = camTotal(parts, details.pieces, settings.cams);
  const estimate = estimateMaterials({
    groups: groups.map(({ packed: _packed, ...group }) => group),
    hardware: [
      ...details.hardware.map((line) => ({ label: line.label, qty: line.qty, unitPrice: line.unitPrice })),
      ...(cams ? [{ label: CAMS_LABEL, qty: cams, unitPrice: settings.cams.price }] : []),
    ],
    boxes,
    settings: {
      laborRatePerHour: settings.labor.ratePerHour,
      minutesPerCut: settings.labor.minutesPerCut,
      minutesPerPart: settings.labor.minutesPerPart,
      markup: settings.pricing.markup,
      chargeMaterialBy: settings.pricing.chargeMaterialBy,
      areaWastePct: settings.pricing.areaWastePct,
      buyPerSheet: settings.buy.perSheet,
      outsourceOnly: settings.cutting.mode === "subcontract",
      installation: {
        enabled: settings.installation.enabled,
        method,
        rate: settings.installation.rate,
        quantity,
      },
      discountPct: settings.quote.discountPct,
      taxPct: settings.quote.taxPct,
    },
  });
  if (materials.some(material => material.band.name === "Sealed and painted edges")) {
    const edges = estimate.lines.find(line => line.id === "band");
    if (edges) {
      edges.label = "Edge finishing";
      edges.source = "Finishing cost per linear foot";
    }
  }
  if (!parts.length) issues.push("Add pieces");
  if (parts.some((p) => !(p.lengthIn > 0 && p.widthIn > 0 && Number.isInteger(p.qty) && p.qty > 0)))
    issues.push("Check part dimensions and quantities");
  if (groups.some((g) => g.packed.unplaced.length)) issues.push("Fit every piece on a sheet");

  let layoutChanged = false;
  if (details.generated && details.run) {
    const actual = new Map(parts.map((part) => [part.id, part]));
    layoutChanged = cutParts(details.run).some((expected) => {
      const part = actual.get(expected.id);
      return !part || expected.lengthIn !== part.lengthIn || expected.widthIn !== part.widthIn || expected.qty !== part.qty;
    });
    const thickness = (id: string) => materials.find((m) => m.id === id)?.thicknessIn;
    if (
      details.run.thickness !== thickness(details.boxMaterialId) ||
      (details.run.doors && !details.frontsSame && details.run.thickness !== thickness(details.frontMaterialId))
    )
      layoutChanged = true;
    if (layoutChanged) issues.push("Review the cabinet layout after changing pieces or thickness");
  }
  if (issues.length) {
    estimate.missing.push(...issues.map((what) => ({ what, where: "Project" })));
    estimate.complete = false;
    estimate.total = estimate.sell = estimate.cost = estimate.makeCost = estimate.buyCost = null;
    estimate.cheaper = null;
    estimate.partialTotalLabel = "Incomplete project";
  }
  // Allocate sheet waste by area and a group's saw time equally across its pieces.
  const pieceCosts = groups.flatMap((g) => {
    const material = estimate.lines.find((l) => l.id === "sheets:" + g.key)?.amount;
    const labor = settings.labor;
    return buckets.get(g.key)!.parts.map((part) => {
      const area = part.lengthIn * part.widthIn;
      const minutes = (labor.minutesPerPart ?? 0) + (g.cutCount * (labor.minutesPerCut ?? 0)) / g.partCount;
      const edge = bandFeet(part) / part.qty;
      const cost =
        issues.length ||
        settings.cutting.mode === "subcontract" ||
        material == null ||
        labor.ratePerHour == null ||
        labor.minutesPerPart == null ||
        (g.cutCount && labor.minutesPerCut == null) ||
        (edge && g.bandPricePerFt == null)
          ? null
          : round2((material * area) / g.partAreaSqIn + (minutes * labor.ratePerHour) / 60 + edge * (g.bandPricePerFt ?? 0));
      return { id: part.id, label: part.label, qty: part.qty, cost };
    });
  });
  return { workbook: original ? workbook : undefined, grainConflict, layoutChanged, missingStock, pieceCosts, groups: groups.map((group) => group.packed), estimate, cams, chosen };
}

export type { JobPart, MaterialEstimate };
