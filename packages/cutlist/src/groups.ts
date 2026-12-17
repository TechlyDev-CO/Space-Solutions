import { optimize } from "./optimize.js";
import type { CutMode, CutPart, CutResult } from "./types.js";

const GOALS = ["fewest_sheets", "cheapest_mix", "largest_offcut", "fewest_cuts"] as const;
type Goal = (typeof GOALS)[number];

export interface GroupSize {
  id: string;
  lengthIn: number;
  widthIn: number;
  trimIn: number;
  cost: number | null;
  quantity?: number | "unlimited";
}

export interface GroupInput {
  key: string;
  label: string;
  /** When true, no part of the group may rotate. */
  grain: boolean;
  parts: CutPart[];
  sizes: GroupSize[];
}

export interface GroupsRequest {
  groups: GroupInput[];
  kerfIn: number;
  mode: CutMode;
}

export interface GroupAlternative {
  sizeId: string;
  sheetCount: number;
  cost: number | null;
}

export interface GroupResult {
  key: string;
  label: string;
  /** Null only when the group has no sizes at all. */
  chosenSizeId: string | null;
  result: CutResult;
  sheetCount: number;
  cost: number | null;
  priceNeeded: boolean;
  alternatives: GroupAlternative[];
  unplaced: CutResult["unplaced"];
}

export interface GroupsResult {
  groups: GroupResult[];
  totals: {
    sheetCount: number;
    cost: number | null;
    partCount: number;
    cutCount: number;
    cutLengthIn: number;
  };
}

// TODO: mixed sizes inside one group (e.g. 2 full sheets + 1 half sheet) are not
// supported yet. Each group is cut from exactly one size.

export function optimizeGroups(request: GroupsRequest, goalOrder: readonly string[] = GOALS): GroupsResult {
  const goals = normalizeGoals(goalOrder);
  const groups = request.groups.map((group) => solveGroup(request, group, goals));
  const costs = groups.map((group) => group.cost);
  return {
    groups,
    totals: {
      sheetCount: groups.reduce((sum, group) => sum + group.sheetCount, 0),
      cost: costs.some((cost) => cost === null) ? null : round2(costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0)),
      partCount: groups.reduce((sum, group, i) => sum + countParts(request.groups[i]) - group.unplaced.length, 0),
      cutCount: groups.reduce((sum, group) => sum + group.result.cutCount, 0),
      cutLengthIn: round3(groups.reduce((sum, group) => sum + group.result.cutLengthIn, 0)),
    },
  };
}

interface Candidate {
  size: GroupSize;
  result: CutResult;
  cost: number | null;
}

function solveGroup(request: GroupsRequest, group: GroupInput, goals: Goal[]): GroupResult {
  const candidates: Candidate[] = group.sizes.map((size) => {
    const result = optimize(
      {
        parts: group.parts,
        stock: {
          lengthIn: size.lengthIn,
          widthIn: size.widthIn,
          quantity: size.quantity ?? "unlimited",
          cost: size.cost,
        },
        kerfIn: request.kerfIn,
        trimIn: size.trimIn,
        mode: request.mode,
        grain: group.grain,
      },
      goals,
    );
    return { size, result, cost: size.cost === null ? null : round2(result.sheetCount * size.cost) };
  });

  if (candidates.length === 0) {
    return {
      key: group.key,
      label: group.label,
      chosenSizeId: null,
      result: emptyResult(request.mode),
      sheetCount: 0,
      cost: null,
      priceNeeded: true,
      alternatives: [],
      unplaced: expandUnplaced(group, "no sheet size defined for this group"),
    };
  }

  let best = candidates[0];
  for (const candidate of candidates.slice(1)) if (beats(candidate, best, goals)) best = candidate;

  const unplaced = best.result.unplaced.map((item) => ({
    ...item,
    reason: reasonFor(item, best, candidates, group.grain || isGrain(group, item.id)),
  }));
  const hasUnknownCost = best.cost === null;
  return {
    key: group.key,
    label: group.label,
    chosenSizeId: best.size.id,
    result: { ...best.result, unplaced },
    sheetCount: best.result.sheetCount,
    cost: best.cost,
    priceNeeded: hasUnknownCost,
    alternatives: candidates.map((c) => ({ sizeId: c.size.id, sheetCount: c.result.sheetCount, cost: c.cost })),
    unplaced,
  };
}

function beats(next: Candidate, current: Candidate, goals: Goal[]): boolean {
  // Parts that fit nowhere are the worst outcome: place as many as possible first.
  if (next.result.unplaced.length !== current.result.unplaced.length) {
    return next.result.unplaced.length < current.result.unplaced.length;
  }
  for (const goal of goals) {
    if (goal === "cheapest_mix") {
      if (next.cost === current.cost) continue;
      if (next.cost === null) return false; // unknown price loses to a known price
      if (current.cost === null) return true;
      if (next.cost === current.cost) continue;
      return next.cost < current.cost;
    }
    const left = metric(next.result, goal);
    const right = metric(current.result, goal);
    if (left === right) continue;
    return goal === "largest_offcut" ? left > right : left < right;
  }
  return false;
}

function metric(result: CutResult, goal: Goal): number {
  if (goal === "fewest_sheets") return result.sheetCount;
  if (goal === "fewest_cuts") return result.cutCount;
  return result.largestOffcutSqIn;
}

function reasonFor(
  item: CutResult["unplaced"][number],
  chosen: Candidate,
  candidates: Candidate[],
  noRotate: boolean,
): string {
  if (item.reason !== "larger than the sheet") return item.reason;
  const usable = (size: GroupSize) => ({
    l: size.lengthIn - 2 * size.trimIn,
    w: size.widthIn - 2 * size.trimIn,
  });
  const fits = (size: GroupSize) => {
    const { l, w } = usable(size);
    return (item.lengthIn <= l && item.widthIn <= w) || (!noRotate && item.widthIn <= l && item.lengthIn <= w);
  };
  const largest = candidates
    .map((c) => ({ size: c.size, area: usable(c.size).l * usable(c.size).w }))
    .sort((a, b) => b.area - a.area)[0].size;
  const dims = usable(largest);
  let text = `larger than every sheet size; largest usable size is ${largest.id} (${fmt(dims.l)} x ${fmt(dims.w)} in after trim)`;
  const others = candidates.filter((c) => fits(c.size)).map((c) => c.size.id);
  if (others.length > 0) text = `does not fit ${chosen.size.id}; would fit ${others.join(", ")}`;
  return text;
}

function isGrain(group: GroupInput, sourceId: string): boolean {
  return group.parts.some((part) => part.id === sourceId && part.grain === true);
}

function expandUnplaced(group: GroupInput, reason: string): CutResult["unplaced"] {
  const list: CutResult["unplaced"] = [];
  for (const part of group.parts) {
    for (let copy = 0; copy < Math.trunc(part.qty); copy++) {
      list.push({ id: part.id, label: part.label, lengthIn: part.lengthIn, widthIn: part.widthIn, reason });
    }
  }
  return list;
}

function emptyResult(mode: CutMode): CutResult {
  return {
    mode,
    sheets: [],
    sheetCount: 0,
    cutCount: 0,
    cutLengthIn: 0,
    largestOffcutSqIn: 0,
    unplaced: [],
    estimateOnly: mode === "subcontract",
  };
}

function countParts(group: GroupInput): number {
  return group.parts.reduce((sum, part) => sum + (part.lengthIn > 0 && part.widthIn > 0 ? Math.trunc(part.qty) : 0), 0);
}

function normalizeGoals(order: readonly string[]): Goal[] {
  const known = order.filter((goal, i): goal is Goal => (GOALS as readonly string[]).includes(goal) && order.indexOf(goal) === i);
  return [...known, ...GOALS.filter((goal) => !known.includes(goal))];
}

function fmt(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
