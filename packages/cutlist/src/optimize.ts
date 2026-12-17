import { packGuillotine } from "./guillotine.js";
import { packMaxRects } from "./maxrects.js";
import type { CutRequest, CutResult, CutSheet, CutStep, Placement } from "./types.js";
import { toInches, toUnits } from "./units.js";

const GOALS = ["fewest_sheets", "cheapest_mix", "largest_offcut", "fewest_cuts"] as const;
type Goal = (typeof GOALS)[number];

interface Piece {
  id: string;
  label: string;
  w: number;
  h: number;
  canRotate: boolean;
  lengthIn: number;
  widthIn: number;
  sourceId: string;
}

interface RawSheet {
  placements: Placement[];
  cuts: CutStep[];
}

export function optimize(request: CutRequest, goalOrder: readonly string[] = GOALS): CutResult {
  const pieces = expand(request);
  const binW = toUnits(request.stock.lengthIn - 2 * request.trimIn + request.kerfIn);
  const binH = toUnits(request.stock.widthIn - 2 * request.trimIn + request.kerfIn);
  const limit = request.stock.quantity === "unlimited" ? Number.POSITIVE_INFINITY : request.stock.quantity;
  const goals = goalOrder.filter((goal): goal is Goal => (GOALS as readonly string[]).includes(goal));
  const order = goals.length === GOALS.length ? goals : [...GOALS];

  if (request.mode === "subcontract") {
    const estimate = finish(request, "cnc", pieces, binW, binH, limit, order);
    return {
      ...estimate,
      mode: "subcontract",
      sheets: [],
      cutCount: 0,
      cutLengthIn: 0,
      estimateOnly: true,
    };
  }

  return finish(request, request.mode, pieces, binW, binH, limit, order);
}

function finish(
  request: CutRequest,
  mode: "panel_saw" | "cnc",
  pieces: Piece[],
  binW: number,
  binH: number,
  limit: number,
  goals: Goal[],
): CutResult {
  const fitting: Piece[] = [];
  const unplaced: CutResult["unplaced"] = [];
  for (const piece of pieces) {
    const upright = piece.w <= binW && piece.h <= binH;
    const turned = piece.canRotate && piece.h <= binW && piece.w <= binH;
    if (upright || turned) fitting.push(piece);
    else {
      unplaced.push({
        id: piece.sourceId,
        label: piece.label,
        lengthIn: piece.lengthIn,
        widthIn: piece.widthIn,
        reason: "larger than the sheet",
      });
    }
  }

  const candidates =
    mode === "cnc"
      ? [runMaxRects(request, fitting, binW, binH, limit)]
      : runSaws(request, fitting, binW, binH, limit);
  const sheetSqIn = request.stock.lengthIn * request.stock.widthIn;
  let best = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (better(candidate, best, goals, request.stock.cost, sheetSqIn)) best = candidate;
  }
  for (const id of best.unplacedIds) {
    const piece = fitting.find((item) => item.id === id);
    if (!piece) continue;
    unplaced.push({
      id: piece.sourceId,
      label: piece.label,
      lengthIn: piece.lengthIn,
      widthIn: piece.widthIn,
      reason: "not enough sheets",
    });
  }

  const sheets = best.raw.map((raw, index) => decorate(raw, index + 1, request));
  const cutLengthIn = round3(sheets.reduce((sum, sheet) => sum + sheet.cuts.reduce((cutSum, cut) => cutSum + lengthOf(cut), 0), 0));
  return {
    mode,
    sheets,
    sheetCount: sheets.length,
    cutCount: sheets.reduce((sum, sheet) => sum + sheet.cuts.length, 0),
    cutLengthIn,
    largestOffcutSqIn: sheets.reduce((max, sheet) => Math.max(max, sheet.offcutSqIn), 0),
    unplaced,
    estimateOnly: false,
  };
}

function runMaxRects(request: CutRequest, pieces: Piece[], binW: number, binH: number, limit: number) {
  const packed = packMaxRects(
    pieces.map((piece) => ({ id: piece.id, w: piece.w, h: piece.h, canRotate: piece.canRotate })),
    binW,
    binH,
    limit,
  );
  const raw = packed.sheets.map((sheet) => ({
    placements: sheet.map((rect) => toPlacement(rect, pieces, request)),
    cuts: sheet
      .slice()
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((rect) => {
        const placement = toPlacement(rect, pieces, request);
        return {
          sheet: 0,
          kind: "part" as const,
          x1: placement.xIn,
          y1: placement.yIn,
          x2: precise(placement.xIn + placement.lengthIn),
          y2: precise(placement.yIn + placement.widthIn),
          label: placement.label,
        };
      }),
  }));
  return { raw, unplacedIds: packed.unplaced };
}

function runSaws(request: CutRequest, pieces: Piece[], binW: number, binH: number, limit: number) {
  const mapped = pieces.map((piece) => ({ id: piece.id, w: piece.w, h: piece.h, canRotate: piece.canRotate }));
  const runs = [];
  for (const stages of [2, 3] as const) {
    for (const sort of ["area", "long", "short"] as const) {
      const packed = packGuillotine(mapped, binW, binH, limit, stages, sort);
      runs.push({
        unplacedIds: packed.unplaced,
        raw: packed.sheets.map((sheet, sheetIndex) => ({
          placements: sheet.map((rect) => toPlacement(rect, pieces, request)),
          cuts: (packed.cuts[sheetIndex] ?? []).map((cut) => ({
            sheet: sheetIndex + 1,
            kind: "through" as const,
            // The packer includes kerf after each part and an extra kerf at
            // the sheet boundary. Draw the finished edge, never the far side of the blade.
            x1: precise(request.trimIn + toInches(cut.x1) - (cut.x1===cut.x2 ? request.kerfIn : 0)),
            y1: precise(request.trimIn + toInches(cut.y1) - (cut.y1===cut.y2 ? request.kerfIn : 0)),
            x2: precise(request.trimIn + toInches(cut.x2) - request.kerfIn),
            y2: precise(request.trimIn + toInches(cut.y2) - request.kerfIn),
            label: cut.label,
          })),
        })),
      });
    }
  }
  return runs;
}

function toPlacement(
  rect: { id: string; x: number; y: number; w: number; h: number; rotated: boolean },
  pieces: Piece[],
  request: CutRequest,
): Placement {
  const piece = pieces.find((item) => item.id === rect.id);
  return {
    id: rect.id,
    label: piece?.label ?? rect.id,
    xIn: precise(request.trimIn + toInches(rect.x)),
    yIn: precise(request.trimIn + toInches(rect.y)),
    lengthIn: precise(toInches(rect.w) - request.kerfIn),
    widthIn: precise(toInches(rect.h) - request.kerfIn),
    rotated: rect.rotated,
  };
}

function decorate(raw: RawSheet, index: number, request: CutRequest): CutSheet {
  const partSqIn = raw.placements.reduce((sum, part) => sum + part.lengthIn * part.widthIn, 0);
  const sheetSqIn = request.stock.lengthIn * request.stock.widthIn;
  return {
    index,
    lengthIn: request.stock.lengthIn,
    widthIn: request.stock.widthIn,
    placements: raw.placements,
    cuts: raw.cuts.map((cut) => ({ ...cut, sheet: index })),
    partSqIn: round3(partSqIn),
    offcutSqIn: round3(Math.max(0, sheetSqIn - partSqIn)),
  };
}

function better(
  next: { raw: RawSheet[]; unplacedIds: string[] },
  current: { raw: RawSheet[]; unplacedIds: string[] },
  goals: Goal[],
  cost: number | null,
  sheetSqIn: number,
): boolean {
  if (next.unplacedIds.length !== current.unplacedIds.length) {
    return next.unplacedIds.length < current.unplacedIds.length;
  }
  for (const goal of goals) {
    const left = metric(next, goal, cost, sheetSqIn);
    const right = metric(current, goal, cost, sheetSqIn);
    if (left === right) continue;
    return goal === "largest_offcut" ? left > right : left < right;
  }
  return false;
}

function metric(
  candidate: { raw: RawSheet[] },
  goal: Goal,
  cost: number | null,
  sheetSqIn: number,
): number {
  if (goal === "fewest_sheets") return candidate.raw.length;
  if (goal === "cheapest_mix") return candidate.raw.length * (cost ?? 0);
  if (goal === "fewest_cuts") return candidate.raw.reduce((sum, sheet) => sum + sheet.cuts.length, 0);
  const leftovers = candidate.raw.map((sheet) => {
    const used = sheet.placements.reduce((sum, part) => sum + part.lengthIn * part.widthIn, 0);
    return sheetSqIn - used;
  });
  return leftovers.length ? Math.max(...leftovers) : 0;
}

function expand(request: CutRequest): Piece[] {
  const pieces: Piece[] = [];
  for (const part of request.parts) {
    for (let copy = 1; copy <= Math.trunc(part.qty); copy++) {
      if (part.lengthIn <= 0 || part.widthIn <= 0) continue;
      pieces.push({
        id: `${part.id}#${copy}`,
        sourceId: part.id,
        label: part.label,
        w: toUnits(part.lengthIn + request.kerfIn),
        h: toUnits(part.widthIn + request.kerfIn),
        canRotate: !part.grain && !request.grain,
        lengthIn: part.lengthIn,
        widthIn: part.widthIn,
      });
    }
  }
  return pieces;
}

function lengthOf(cut: CutStep): number {
  const spanX = Math.abs(cut.x2 - cut.x1);
  const spanY = Math.abs(cut.y2 - cut.y1);
  if (cut.kind === "part") return 2 * (spanX + spanY);
  return Math.hypot(spanX, spanY);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function precise(value:number) { return Math.round(value*1_000_000)/1_000_000; }
