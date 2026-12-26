import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import type { RunDesign } from "./design";
import { freePose, heading, markerTransform, mixCam, orbitPose, resolveCam, resolveFov, tourStops } from "./tour";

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

it("frames the full width in portrait and the tops of cabinets from above", () => {
  const stops = tourStops({ ...run, width: 120 });
  for (const [stop, aspect] of [[stops[0], 370 / 480], [stops.at(-1)!, 16 / 9]] as const) {
    const { eye, look, fov } = resolveCam(stop.pose, aspect);
    const camera = new PerspectiveCamera(fov, aspect, 0.05, 6000);
    camera.position.set(...eye);
    camera.up.set(...stop.pose.up);
    camera.lookAt(...look);
    camera.updateMatrixWorld();
    for (const x of [0, 120]) for (const y of [0, run.height]) for (const z of [0, run.depth]) {
      const corner = new Vector3(x, y, z).project(camera);
      expect(Math.abs(corner.x)).toBeLessThan(1);
      expect(Math.abs(corner.y)).toBeLessThan(1);
    }
    if (stop.id === "overhead") {
      expect(look[1]).toBe(run.height);
      expect(Math.abs(new Vector3(0, 0, run.roomDepth).project(camera).y)).toBeLessThan(1);
    }
  }
});

it("keeps off-plan markers on the room edge in both plan views", () => {
  const angle = resolveCam(tourStops(run).find(s => s.id === "angle")!.pose, 16 / 9);
  expect(angle.eye[0]).toBeGreaterThan(run.width);
  expect(angle.eye[2]).toBeGreaterThan(run.roomDepth);
  for (const scale of [1, 3.75]) {
    expect(markerTransform(angle, scale, run)).toBe(
      `translate(${run.width * scale} ${run.roomDepth * scale}) rotate(${heading(angle)})`
    );
  }
});

it("keeps all eight corners in frame at each bay, the angle and steep orbits", () => {
  const design = { ...run, doors: true };
  const views = tourStops(design).filter(s => s.id !== "overhead").map(s => s.pose);
  views.push(orbitPose(design, -75), orbitPose(design, 75));
  for (const pose of views) for (const aspect of [360 / 640, 16 / 9]) {
    const { eye, look, fov } = resolveCam(pose, aspect);
    const camera = new PerspectiveCamera(fov, aspect, 0.05, 6000);
    camera.position.set(...eye);
    camera.lookAt(...look);
    camera.updateMatrixWorld();
    const [width, height, depth] = pose.bounds!;
    const left = pose.left ?? 0;
    for (const x of [left, left + width]) for (const y of [0, height]) for (const z of [0, depth]) {
      const corner = new Vector3(x, y, z).project(camera);
      expect(Math.abs(corner.x)).toBeLessThan(1);
      expect(Math.abs(corner.y)).toBeLessThan(1);
    }
  }
});
