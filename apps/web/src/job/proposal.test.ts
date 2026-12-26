import { describe, it, expect } from "vitest";
import { proposalTerms } from "./proposal";
import { stageFor } from "./pipeline";
import { emptyDetails } from "../book";
import { cadScript } from "./cad";

describe("proposal terms", () => {
  it("calculates deposits from final cents and leaves the total unchanged", () => {
    expect(proposalTerms(153.57, 50, "  3 weeks ")).toEqual(["Deposit (50%): $76.79", "Lead time: 3 weeks"]);
    expect(proposalTerms(153.57, 0)).toEqual([]);
    expect(proposalTerms(null, 50, "3 weeks")).toEqual([]);
  });
  it("ignores out-of-range deposits", () => {
    for (const n of [-1, 101, NaN, Infinity]) expect(proposalTerms(200, n)).toEqual([]);
  });
});
it("routes projects by the latest quote and installation", () => {
  expect(stageFor(undefined, "sent")).toBe("review");
  expect(stageFor(undefined, "declined")).toBe("design");
  expect(stageFor(undefined, "accepted")).toBe("install");
  expect(stageFor({ ...emptyDetails(), site: { complete: true } }, "accepted")).toBe("install");
  const checked = ["pack", "studs", "base", "upper", "scribe", "reveal"];
  expect(stageFor({ ...emptyDetails(), site: { complete: true, checked } }, "accepted")).toBe("done");
  expect(stageFor({ ...emptyDetails(), site: { complete: true, checked } }, "accepted", false)).toBe("install");
});
it("exports cabinet center coordinates and dimensions in mm or meters, Z up", () => {
  const run = { width: 48, height: 60, depth: 16, thickness: 0.75, count: 2, shelves: 1, roomDepth: 96, doors: false };
  const boxes = (format: "freecad" | "blender") => JSON.parse(cadScript(run, format).split("\n")[1].slice(8));
  expect(boxes("freecad")[0]).toEqual(["C1 · Back", 304.8, -9.525, 762, 609.6, 19.05, 1524]);
  expect(boxes("blender")[0]).toEqual(["C1 · Back", 0.3048, -0.009525, 0.762, 0.6096, 0.01905, 1.524]);
});
