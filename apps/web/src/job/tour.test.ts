import { describe, expect, it } from "vitest";
import type { RunDesign } from "./design";
import { freePose, heading, mixCam, resolveCam, resolveFov, tourStops } from "./tour";

const run: RunDesign = { width: 90, height: 84, depth: 14, roomDepth: 96, count: 3, shelves: 4, doors: false, thickness: 0.75 };

describe("guided tour", () => {
  it("makes a stop for the run, each cabinet, an angle and the overhead view", () => {
    const stops = tourStops(run);
    expect(stops.map((s) => s.title)).toEqual(["Whole run", "Cabinet C1", "Cabinet C2", "Cabinet C3", "Angle from the right", "From above"]);
    expect(stops[1].detail).toContain("30″ wide");
    expect(stops[1].detail).toContain("4 shelves");
  });
  it("samples first, middle and last cabinet in a long run", () => {
    const stops = tourStops({ ...run, width: 240, count: 10 });
    expect(stops.filter((s) => s.id.startsWith("bay-")).map((s) => s.title)).toEqual(["Cabinet C1", "Cabinet C5", "Cabinet C10"]);
  });
  it("returns no stops for an invalid layout", () => {
    expect(tourStops({ ...run, width: -3 })).toEqual([]);
    expect(tourStops({ ...run, count: Number.NaN })).toEqual([]);
  });
  it("keeps every camera finite and in front of the wall", () => {
    for (const stop of tourStops(run)) {
      expect([...stop.pose.eye, ...stop.pose.look].every(Number.isFinite)).toBe(true);
      expect(resolveFov(stop.pose, 16 / 9)).toBeGreaterThanOrEqual(30);
      expect(resolveFov(stop.pose, 16 / 9)).toBeLessThanOrEqual(80);
    }
  });
  it("frames a cabinet more tightly than the whole run", () => {
    const [overview, bay] = tourStops(run);
    expect(bay.pose.fit![0]).toBeLessThan(overview.pose.fit![0]);
  });
  it("blends cameras and reports where they point", () => {
    const a = resolveCam(freePose(run, 0, 0), 1.5);
    const b = resolveCam(freePose(run, 100, 100), 1.5);
    expect(mixCam(a, b, 0.5).eye[0]).toBeCloseTo(45);
    expect(heading({ eye: [0, 0, 10], look: [0, 0, 0] })).toBe(0);
    expect(heading({ eye: [0, 0, 0], look: [5, 0, 0] })).toBe(90);
  });
});
