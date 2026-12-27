import { expect, test } from "vitest";
import { optimize } from "@cabinet-studio/cutlist";
import { planNotice, restoreChecks, sizes, storeChecks, Work } from "./checklist";
import { makePlan } from "./plan";

const request = {
  parts: [{ id: "a", label: "Door", qty: 24, lengthIn: 14, widthIn: 24 }],
  stock: { lengthIn: 97, widthIn: 49, quantity: "unlimited" as const, cost: null },
  kerfIn: 0.125,
  trimIn: 0,
  mode: "panel_saw" as const,
};
const plan = makePlan({ version: 1, title: "", metric: false, kerf: 0.125, trim: 0, sheets: optimize(request).sheets });
const none = new Work(plan, new Set());

test("checks are kept against the source sequence and come back on the same cuts", () => {
  const work = none.mark(0, 0).mark(0, 1);
  const text = storeChecks(plan, { done: work.done, sheet: 0, step: 2 });
  expect(JSON.parse(text)).toEqual({
    done: plan.sheets[0].sourceOrder.slice(0, 2).map((n) => "0-" + n),
    sheet: 0,
    step: plan.sheets[0].sourceOrder[2],
  });
  expect(restoreChecks(plan, text)).toEqual({ done: work.done, sheet: 0, step: 2 });
  for (const bad of [null, "not json", "{}", '{"done":[],"sheet":99,"step":0}']) expect(restoreChecks(plan, bad)).toBeNull();
});

test("a cut waits for the one that makes its piece, and undo takes back what came after", () => {
  expect(none.state(0, 0)).toBe("Ready");
  expect(none.state(0, 1)).toBe("Waiting");
  expect(none.depends(0, 1)).toBe(0);
  const both = none.mark(0, 0).mark(0, 1);
  expect(both.count(0)).toBe(2);
  expect(both.undo(0, 0).count(0)).toBe(0);
  expect(both.undo(0, 1).count(0)).toBe(1);
  expect(both.clear(0).done.size).toBe(0);
  expect(none.done.size).toBe(0);
});

test("working through the plan makes every cut once, and only when its piece exists", () => {
  let work = none;
  let at: [number, number] | null = [0, 0];
  let cuts = 0;
  while (at) {
    expect(work.state(...at)).toBe("Ready");
    work = work.mark(...at);
    at = work.upcoming(at, "", true);
    cuts++;
  }
  expect(cuts).toBe(work.total);
  expect(work.nextJob(0)).toBeNull();
});

test("a picked piece is finished before the cuts it skipped, and Back returns the way Next came", () => {
  const piece = plan.sheets[0].pieces.filter((p) => p.big).at(-1)!;
  const steps = piece.cuts.map((n) => n - 1);
  const path = [steps[0]];
  while (path.length < steps.length) path.push(none.upcoming([0, path.at(-1)!], piece.ref)![1]);
  expect(path).toEqual(steps);
  for (let n = steps.length - 1; n > 0; n--) expect(none.previous([0, steps[n]], piece.ref)).toEqual([0, steps[n - 1]]);
  expect(steps).not.toContain(none.upcoming([0, steps.at(-1)!], piece.ref)![1]);
});

test("sizes keep every digit in inches and millimeters", () => {
  expect(sizes({ metric: false }).dim([0, 0, 2425, 1387.5])).toBe("24.25 × 13.875");
  expect(sizes({ metric: true }).compact([0, 0, 1000, 25])).toBe("254×6.35");
  expect(planNotice(plan)).toMatch(/^Inches · Kerf 0\.125\. .*Confirm units, material and thickness before cutting\.$/);
});

test("a picked piece is let go when the guide turns to another piece or sheet", () => {
  const piece = plan.sheets[0].pieces.find((p) => p.big)!;
  const other = plan.sheets[0].cuts.findIndex((_, j) => !piece.cuts.includes(j + 1));
  expect(none.keeps(piece.ref, 0, [0, piece.cuts[0] - 1])).toBe(piece.ref);
  expect(none.keeps(piece.ref, 0, [0, other])).toBe("");
  expect(none.keeps(piece.ref, 0, [1, 0])).toBe("");
  expect(none.keeps("", 0, [0, 0])).toBe("");
});
