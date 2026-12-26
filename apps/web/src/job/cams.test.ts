import { expect, test } from "vitest";
import { APP_DEFAULTS, type Settings } from "@cabinet-studio/settings";
import type { JobPart } from "@cabinet-studio/shop";
import { emptyDetails, type JobDetails, type PieceNote } from "../book";
import { calculatorRows, saveRows } from "./calculator";
import { CAMS_LABEL, camTotal, camsOn } from "./cams";
import { sampleMaterials } from "./catalog";
import { cellValue, setSection, writeCell, type PieceContext } from "./piece-table";
import { runJob } from "./run-job";

const part = (id: string, qty: number): JobPart => ({
  id, label: id, lengthIn: 30, widthIn: 12, qty, grain: false, bandLong: 0, bandShort: 0,
});
const parts = [part("fixed", 3), part("loose", 5), part("side", 2)];
const pieces: JobDetails["pieces"] = {
  fixed: { section: "fixed" },
  loose: { section: "horizontals" },
  side: { section: "verticals" },
};
const rule = (types: Settings["cams"]["types"], price: number | null = null) => ({ types, perPiece: 4, price });
const context: PieceContext = { units: { display: "in", fraction: 16 }, materials: sampleMaterials(), cams: rule(["fixed"]) };
const run = (cams: Settings["cams"]) =>
  runJob(parts, { ...emptyDetails(), pieces, boxMaterialId: "melamine-34", boxColorId: "maple", frontsSame: true }, sampleMaterials(), {
    ...APP_DEFAULTS,
    cams,
  });

test("only the chosen piece types get cams, and a piece can differ", () => {
  expect(camTotal(parts, pieces, rule([]))).toBe(0);
  expect(camTotal(parts, pieces, rule(["fixed"]))).toBe(12);
  expect(camTotal(parts, pieces, rule(["fixed", "verticals"]))).toBe(20);
  expect(camTotal(parts, { ...pieces, fixed: { section: "fixed", cams: 0 }, side: { section: "verticals", cams: 2 } }, rule(["fixed"]))).toBe(4);
  // No type, or an imported cabinet name, counts as Other.
  expect(camsOn(undefined, rule(["other"]))).toBe(4);
  expect(camsOn({ section: "Tall unit" }, rule(["other"]))).toBe(4);
  expect(camsOn({ section: "Tall unit" }, rule(["fixed"]))).toBe(0);
});

test("cams are one hardware line, and a job without them prices as before", () => {
  const line = (item: ReturnType<typeof run>) => item.estimate.lines.find(({ id }) => id === "hardware")?.amount;
  const none = run(APP_DEFAULTS.cams);
  expect([none.cams, line(none)]).toEqual([0, 0]);
  const priced = run(rule(["fixed"], 0.5));
  expect([priced.cams, line(priced)]).toEqual([12, 6]);
  const missing = run(rule(["fixed"]));
  expect(missing.estimate.missing).toContainEqual(expect.objectContaining({ what: "Hardware price", where: CAMS_LABEL }));
  expect(none.estimate.missing.some(({ where }) => where === CAMS_LABEL)).toBe(false);
});

test("a cam number is typed, and cleared to follow the rule again", () => {
  const write = (note: PieceNote | undefined, raw: string) => writeCell(parts[0], note, "cams", raw, context);
  expect(cellValue(parts[0], pieces.fixed, "cams", context)).toBe("4");
  expect(write(pieces.fixed, "4")).toMatchObject({ note: { section: "fixed" } });
  expect(write(pieces.fixed, "6")).toMatchObject({ note: { section: "fixed", cams: 6 } });
  expect(write({ section: "fixed", cams: 6 }, "")).toEqual({ part: parts[0], note: { section: "fixed" } });
  expect(write(pieces.fixed, "1.5")).toHaveProperty("error");
});

test("the Fixed column of the calculator and the Fixed shelves type are the same thing", () => {
  const table = { parts, pieces };
  const { H } = calculatorRows(table);
  expect(H).toMatchObject([{ fixed_shelf: 3, adj_shelf: 5 }]);
  // Shelves the calculator saved before there was a type for them, one with a section name of the shop's own.
  const sheet = saveRows(table, "H", [{ ...H[0], fixed_shelf: 4 }]).pieces.fixed.sheet!;
  expect(sheet.column).toBe("fixed_shelf");
  expect(camsOn({ section: "horizontals", sheet }, context.cams)).toBe(4);
  expect(camsOn({ section: "Pantry", sheet: { ...sheet, notes: "Pantry" } }, context.cams)).toBe(4);
  // Its type can still be changed, and the calculator follows.
  const old = { parts, pieces: { ...pieces, fixed: { section: "horizontals", sheet } } };
  const loose = setSection(old, new Set(["fixed"]), "horizontals");
  expect(cellValue(parts[0], old.pieces.fixed, "section", context)).toBe("fixed");
  expect(cellValue(parts[0], loose.pieces.fixed, "section", context)).toBe("horizontals");
  expect(camsOn(loose.pieces.fixed, context.cams)).toBe(0);
  expect(calculatorRows(loose).H.reduce((sum, row) => sum + row.fixed_shelf, 0)).toBe(0);
  expect(camTotal(parts, setSection(old, new Set(["loose", "side"]), "fixed").pieces, context.cams)).toBe(40);
});
