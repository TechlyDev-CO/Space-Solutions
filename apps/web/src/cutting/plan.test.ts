import { expect, test } from "vitest";
import { optimize, type CutRequest } from "@cabinet-studio/cutlist";
import { makePlan, playbackCuts } from "./plan";

const request: CutRequest = {
  parts: [{ id: "a", label: "Door", qty: 12, lengthIn: 14, widthIn: 24 }],
  stock: { lengthIn: 97, widthIn: 49, quantity: "unlimited", cost: null },
  kerfIn: 0.125,
  trimIn: 0.125,
  mode: "panel_saw",
};

test("a recalculated sheet finishes its long cuts before the branches in both players", () => {
  const [sheet] = optimize(request).sheets;
  const source = structuredClone(sheet);
  const kerf = request.kerfIn, trim = request.trimIn;
  const preview = playbackCuts(sheet, kerf, trim)!;
  const snapshot = { version: 1 as const, metric: false, title: "", kerf, trim, sheets: [sheet] };
  const [guide] = makePlan(snapshot).sheets;
  expect(sheet).toEqual(source);
  expect(preview).toEqual(guide.sourceOrder.map((i) => source.cuts[i]));
  expect(preview.slice(0, 2).map((c) => c.x2 - c.x1)).toEqual([96.75, 96.75]);
  expect(preview.slice(2).every((c) => Math.hypot(c.x2 - c.x1, c.y2 - c.y1) < 96.75)).toBe(true);
  expect(guide.cuts.slice(0, 2).map((c) => [c.ref, c.value])).toEqual([["Stock", 2400], ["1B", 2400]]);
  // Replay the preview from stock. Each branch has to exist before it can be cut.
  const [again] = makePlan({ ...snapshot, sheets: [{ ...sheet, cuts: preview }] }).sheets;
  expect(again.sourceOrder).toEqual(preview.map((_, i) => i));
  expect(again.parts).toEqual(guide.parts);
});

test("CNC paths and whole sheets need no saw schedule, and invalid branches cannot play", () => {
  const [cnc] = optimize({ ...request, mode: "cnc" }).sheets;
  expect(playbackCuts(cnc, request.kerfIn, request.trimIn)).toBe(cnc.cuts);
  const [sheet] = optimize(request).sheets;
  expect(playbackCuts({ ...sheet, cuts: [] }, 0, 0)).toEqual([]);
  expect(playbackCuts({ ...sheet, cuts: sheet.cuts.slice(1) }, request.kerfIn, request.trimIn)).toBeNull();
});

test("the big pieces are what the long cuts leave, each with every cut and panel inside it", () => {
  const [sheet] = optimize(request).sheets;
  const [{ cuts, parts, pieces }] = makePlan({
    version: 1,
    metric: false,
    title: "",
    kerf: request.kerfIn,
    trim: request.trimIn,
    sheets: [sheet],
  }).sheets;
  const big = pieces.filter((p) => p.big);
  // The first cut also leaves 1B, but the second long cut uses it up.
  expect(big.map((p) => [p.ref, p.made, p.rect[2], p.rect[3]])).toEqual([
    ["1A", 1, 9675, 2400],
    ["2A", 2, 9675, 2400],
  ]);
  expect(pieces.find((p) => p.ref === "1B")?.big).toBe(false);
  // Together they hold every branch cut and every panel once.
  expect(big.flatMap((p) => p.cuts).sort((a, b) => a - b)).toEqual(cuts.slice(2).map((c) => c.step));
  expect(big.flatMap((p) => p.parts).sort()).toEqual(parts.map((p) => p.id).sort());
  for (const piece of pieces) {
    const [first] = piece.cuts;
    expect(cuts[first - 1].ref).toBe(piece.ref);
    expect(cuts[first - 1].rect).toEqual(piece.rect);
    expect(cuts[piece.made - 1].out.some((o) => o.ref === piece.ref && o.rect === piece.rect)).toBe(true);
  }
});
