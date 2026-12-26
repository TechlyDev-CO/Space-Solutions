import { expect, test } from "vitest";
import { APP_DEFAULTS } from "@cabinet-studio/settings";
import { emptyDetails, type JobDetails } from "../book";
import { sampleMaterials } from "../job/catalog";
import { runJob } from "../job/run-job";
import type { Snapshot } from "./plan";

const group = "melamine-34:white";
const row = {
  id: "workbook-P01",
  label: "P01",
  lengthIn: 12,
  widthIn: 10,
  qty: 2,
  grain: false,
  bandLong: 0,
  bandShort: 0,
};
const size = { lengthIn: 20.125, widthIn: 12, trimIn: 0, cost: 8 };
const details: JobDetails = {
  ...emptyDetails(),
  boxMaterialId: "melamine-34",
  boxColorId: "white",
  sheetPick: { [group]: "custom" },
  customSheets: { [group]: size },
  savedGuide: { materialKey: group, id: "test", key: "test", panels: 2, sheets: 1, cuts: 1, stock: "20.125 × 12" },
};
const plan: Snapshot = {
  version: 1,
  title: "Shelf",
  trim: 0,
  metric: false,
  kerf: 0.125,
  codes: [["P01", "P01"]],
  sheets: [
    {
      index: 1,
      lengthIn: 20.125,
      widthIn: 12,
      partSqIn: 0,
      offcutSqIn: 0,
      placements: [0, 10.125].map((xIn) => ({
        id: String(xIn),
        label: "",
        xIn,
        yIn: 0,
        rotated: true,
        lengthIn: 10,
        widthIn: 12,
      })),
      cuts: [{ kind: "through", sheet: 1, label: "", x1: 10, x2: 10, y1: 0, y2: 12 }],
    },
  ],
};
const run = (parts = [row], d = details, settings = APP_DEFAULTS) =>
  runJob(parts, d, sampleMaterials(), settings, plan);

test("replay uses unrotated quantities and the original sheet costs and cut lengths", () => {
  const job = run();
  expect(job.workbook).toBe(plan);
  expect(job.groups[0]).toMatchObject({
    sheetCount: 1,
    cost: 8,
    result: { cutCount: 1, cutLengthIn: 12, sheets: [{ partSqIn: 240 }] },
  });
});
test("a stale or incomplete workbook cannot replace the current calculation", () => {
  for (const edit of [
    { qty: 1 },
    { qty: 3 },
    { grain: true },
    { label: "New" },
    { id: "replacement" },
    { widthIn: 12, lengthIn: 10 },
    { bandLong: 1 },
  ]) {
    expect(run([{ ...row, ...edit }]).workbook).toBeUndefined();
  }
  expect(run([]).groups).toHaveLength(0);
  expect(run([row], { ...details, sheetPick: {} }).workbook).toBeUndefined();
  expect(run([row], { ...details, boxColorId: "maple" }).workbook).toBeUndefined();
  expect(
    run([row], details, { ...APP_DEFAULTS, stock: { ...APP_DEFAULTS.stock, kerfIn: 0.14 } }).workbook,
  ).toBeUndefined();
  expect(
    run([row], details, { ...APP_DEFAULTS, cutting: { ...APP_DEFAULTS.cutting, mode: "cnc" } }).workbook,
  ).toBeUndefined();
});

test("grain recovery is offered only for an otherwise exact saved guide", () => {
  const withGrain = { ...details, grain: { [group]: true } };
  const locked = { ...row, grain: true };
  expect(run([row], withGrain)).toMatchObject({ workbook: undefined, grainConflict: "sheet" });
  expect(run([locked])).toMatchObject({ workbook: undefined, grainConflict: "pieces" });
  expect(run([locked], withGrain)).toMatchObject({ workbook: undefined, grainConflict: "both" });
  expect(run([{ ...row, qty: 1 }], withGrain).grainConflict).toBeUndefined();
  expect(run([row], { ...withGrain, sheetPick: {} }).grainConflict).toBeUndefined();
  expect(run([row], { ...withGrain, grain: { [group]: false } }).workbook).toBe(plan);
});
