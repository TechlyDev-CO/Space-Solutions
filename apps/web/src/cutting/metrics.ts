import type { GroupResult } from "@cabinet-studio/cutlist";

/** The part of a cut sheet the metrics and queue need. A `CutSheet` satisfies it. */
export interface MetricSheet {
  lengthIn: number;
  widthIn: number;
  placements: Array<{ id: string; lengthIn: number; widthIn: number }>;
  cuts: Array<{ kind: "through" | "part"; x1: number; y1: number; x2: number; y2: number; label: string }>;
  partSqIn: number;
}

export interface BandedPart {
  id: string;
  qty: number;
  lengthIn: number;
  widthIn: number;
  bandLong: number;
  bandShort: number;
  grain: boolean;
}

export interface Metrics {
  sheets: number;
  parts: number;
  cuts: number;
  /** Share of the bought sheet area covered by parts, 0 to 100. */
  yieldPct: number;
  /** Share of the bought sheet area left over, 0 to 100. */
  offcutPct: number;
  offcutSqIn: number;
  largestOffcutSqIn: number;
  /** Edge band in inches. Null when the pieces are not known. */
  bandIn: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Piece id behind a placed copy such as `p-1#2`. */
export function sourceId(placementId: string): string {
  const at = placementId.indexOf("#");
  return at < 0 ? placementId : placementId.slice(0, at);
}

/** Ids of every piece that belongs to a group, placed or not. */
export function groupPartIds(group: GroupResult & { partIds?: string[] }): Set<string> {
  if (group.partIds) return new Set(group.partIds);
  const ids = new Set<string>();
  for (const sheet of group.result.sheets) for (const p of sheet.placements) ids.add(sourceId(p.id));
  for (const item of group.unplaced) ids.add(item.id);
  return ids;
}

export function bandInches(parts: BandedPart[]): number {
  return parts.reduce((sum, part) => sum + (part.bandLong * part.lengthIn + part.bandShort * part.widthIn) * part.qty, 0);
}

/** Real numbers for a group or a set of groups. Yield compares part area with the sheets that would be bought. */
export function metricsFor(groups: (GroupResult & { partIds?: string[]; sheetArea?: number })[], parts?: BandedPart[]): Metrics {
  let sheetArea = 0;
  let partArea = 0;
  let placed = 0;
  let cuts = 0;
  let largest = 0;
  const ids = new Set<string>();
  for (const group of groups) {
    cuts += group.result.cutCount;
    largest = Math.max(largest, group.result.largestOffcutSqIn);
    for (const sheet of group.result.sheets) {
      sheetArea += sheet.lengthIn * sheet.widthIn;
      partArea += sheet.partSqIn;
      placed += sheet.placements.length;
    }
    const members = groupPartIds(group);
    for (const id of members) ids.add(id);
    if (group.result.estimateOnly && parts && group.sheetArea) {
      sheetArea += group.sheetCount * group.sheetArea;
      for (const p of parts) {
        if (!members.has(p.id)) continue;
        const qty = Math.max(0, p.qty - group.unplaced.filter(u => sourceId(u.id) === p.id).length);
        partArea += p.lengthIn * p.widthIn * qty;
        placed += qty;
      }
    }
  }
  const yieldPct = sheetArea > 0 ? round1((100 * partArea) / sheetArea) : 0;
  const used = parts?.filter((part) => ids.has(part.id));
  return {
    sheets: groups.reduce((n, group) => n + group.sheetCount, 0),
    parts: placed,
    cuts,
    yieldPct,
    offcutPct: sheetArea > 0 ? round1(100 - yieldPct) : 0,
    offcutSqIn: Math.max(0, sheetArea - partArea),
    largestOffcutSqIn: largest,
    bandIn: used ? bandInches(used) : null,
  };
}

export type Phase = "big" | "branch" | "cnc";

/** Full-width rips and trims are the big cuts. Every shorter cut branches off them. */
export function phaseOf(cut: MetricSheet["cuts"][number], sheet: Pick<MetricSheet, "lengthIn" | "widthIn"> & { trimIn?: number }): Phase {
  if (cut.kind === "part") return "cnc";
  const length = cutLength(cut);
  const span = cut.x1 === cut.x2 ? sheet.widthIn : sheet.lengthIn;
  return Math.abs(length - (span - 2 * (sheet.trimIn ?? 0))) < 0.00001 ? "big" : "branch";
}

export const PHASE_LABEL: Record<Phase, string> = { big: "Big cut", branch: "Branch", cnc: "CNC outline" };

export function cutLength(cut: MetricSheet["cuts"][number]): number {
  return Math.hypot(cut.x2 - cut.x1, cut.y2 - cut.y1);
}

/** True when every piece of the group locks grain; null when the pieces are not known. */
export function grainLocked(group: GroupResult, parts: BandedPart[] | undefined): boolean | null {
  if (!parts) return null;
  const ids = groupPartIds(group);
  const mine = parts.filter((part) => ids.has(part.id));
  if (!mine.length) return null;
  return mine.every((part) => part.grain);
}
