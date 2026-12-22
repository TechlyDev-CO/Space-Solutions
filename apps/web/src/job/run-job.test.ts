import { expect, test } from "vitest";
import { APP_DEFAULTS } from "@cabinet-studio/settings";
import { emptyDetails, type JobDetails } from "../book";
import { sampleMaterials } from "./catalog";
import { grainOf, runJob } from "./run-job";

const materials = sampleMaterials();
const plain = materials.find((m) => !m.grain)!;
const wood = materials.find((m) => m.grain)!;
const parts = [
  { id: "p", label: "Panel", lengthIn: 31, widthIn: 47, qty: 3, grain: false, bandLong: 0, bandShort: 0 },
  { id: "q", label: "Shelf", lengthIn: 14, widthIn: 40, qty: 4, grain: false, bandLong: 0, bandShort: 0 },
];
function turned(material = plain, more: Partial<JobDetails> = {}, pieces = parts) {
  const details = { ...emptyDetails(), boxMaterialId: material.id, boxColorId: material.colors[0].id, ...more };
  const [group] = runJob(pieces, details, materials, APP_DEFAULTS).groups;
  expect(group.unplaced).toEqual([]);
  return group.result.sheets.flatMap((s) => s.placements.filter((p) => p.rotated).map((p) => p.label));
}

test("a project can lock or release the grain of one material without changing the shop catalog", () => {
  const key = (m: typeof plain) => m.id + ":" + m.colors[0].id;
  expect(turned(plain).length).toBeGreaterThan(0);
  expect(turned(plain, { grain: { [key(plain)]: true } })).toEqual([]);
  expect(turned(wood)).toEqual([]);
  expect(turned(wood, { grain: { [key(wood)]: false } }).length).toBeGreaterThan(0);
  // A choice for one finish says nothing about another.
  expect(grainOf({ ...emptyDetails(), grain: { [key(wood)]: false } }, key(plain), plain)).toBe(false);
  expect(grainOf({ ...emptyDetails(), grain: { [key(plain)]: true } }, key(wood), wood)).toBe(true);
  expect(plain.grain).toBe(false);
});

test("a single piece keeps its direction on a sheet without grain", () => {
  const labels = turned(plain, {}, [{ ...parts[0], grain: true }, parts[1]]);
  expect(labels).not.toContain("Panel");
  expect(labels).toContain("Shelf");
});

test("outsourced estimates count source parts, banding and yield without a drawing", async () => {
  const { metricsFor } = await import("../cutting/metrics");
  const source = [{ ...parts[0], bandLong: 1 }];
  const job = runJob(source, { ...emptyDetails(), boxMaterialId: plain.id, boxColorId: plain.colors[0].id }, materials,
    { ...APP_DEFAULTS, cutting: { ...APP_DEFAULTS.cutting, mode: "subcontract" } });
  expect(job.groups[0].result.sheets).toEqual([]);
  const metrics = metricsFor(job.groups, source);
  expect(metrics.parts).toBe(3);
  expect(metrics.bandIn).toBe(93);
  expect(metrics.yieldPct).toBeGreaterThan(0);
});
