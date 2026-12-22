import type { GroupInput, GroupResult } from "@cabinet-studio/cutlist";
import type { SavedGuide } from "../book";
import { makePlan, type Snapshot } from "./plan";

/** A bound workbook is a candidate layout, never a source of missing parts.
 * Replay every cut and account for every placement against the current rows. */
export function workbookGroup(
  guide: SavedGuide,
  snapshot: Snapshot,
  group: GroupInput,
  kerf: number,
): GroupResult | undefined {
  const [size] = group.sizes;
  if (
    !size ||
    group.sizes.length !== 1 ||
    guide.materialKey !== group.key ||
    group.grain ||
    snapshot.kerf !== kerf ||
    snapshot.trim !== size.trimIn ||
    snapshot.sheets.length !== guide.sheets ||
    !group.parts.length ||
    group.parts.some((p) => p.grain)
  )
    return;
  const rows = new Map(group.parts.map((p) => [p.id, { ...p }]));
  if (rows.size !== group.parts.length) return;
  let panels = 0,
    cutCount = 0,
    length = 0;
  for (const [i, sheet] of snapshot.sheets.entries()) {
    if (sheet.lengthIn !== size.lengthIn || sheet.widthIn !== size.widthIn || !sheet.placements.length) return;
    for (const [j, p] of sheet.placements.entries()) {
      const code = snapshot.codes?.[i]?.[j];
      const row = rows.get("workbook-" + code);
      if (
        !code ||
        !row ||
        row.qty <= 0 ||
        row.label !== (code + " " + p.label).trim() ||
        row.lengthIn !== (p.rotated ? p.widthIn : p.lengthIn) ||
        row.widthIn !== (p.rotated ? p.lengthIn : p.widthIn)
      )
        return;
      row.qty--;
      panels++;
    }
    cutCount += sheet.cuts.length;
    for (const c of sheet.cuts) length += Math.hypot(c.x2 - c.x1, c.y2 - c.y1);
  }
  if (panels !== guide.panels || cutCount !== guide.cuts || [...rows.values()].some((p) => p.qty !== 0)) return;
  const replay = makePlan(snapshot);
  const sheets = snapshot.sheets.map((sheet, i) => {
    const partSqIn = sheet.placements.reduce((n, p) => n + p.lengthIn * p.widthIn, 0);
    return {
      ...sheet,
      index: i + 1,
      partSqIn,
      offcutSqIn: Math.max(0, sheet.lengthIn * sheet.widthIn - partSqIn),
      placements: sheet.placements.map((p, j) => ({
        ...p,
        id: replay.sheets[i].parts[j].id,
        label: (snapshot.codes![i][j] + " " + p.label).trim(),
      })),
      cuts: replay.sheets[i].sourceOrder.map((k) => ({
        ...sheet.cuts[k],
        sheet: i + 1,
        label: sheet.cuts[k].label || "Through cut",
      })),
    };
  });
  const sheetCount = sheets.length;
  const cost = size.cost == null ? null : Math.round(size.cost * sheetCount * 100) / 100;
  return {
    key: group.key,
    label: group.label,
    chosenSizeId: size.id,
    sheetCount,
    cost,
    priceNeeded: cost == null,
    alternatives: [],
    unplaced: [],
    result: {
      mode: "panel_saw",
      sheets,
      sheetCount,
      cutCount,
      cutLengthIn: Math.round(length * 1000) / 1000,
      largestOffcutSqIn: Math.max(...sheets.map((s) => s.offcutSqIn)),
      unplaced: [],
      estimateOnly: false,
    },
  };
}
