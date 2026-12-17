import { callCommand, emptySession } from "./commands.js";
import { describe, expect, it } from "vitest";
import { bandsFromCode, createImportSource, cvRowsToJobParts, matchMaterials, parseCutFile } from "./cvimport.js";

// SYNTHETIC fixture: invented values, no client data. Built by field number from the CUT export layout.
function row(fields: Record<number, string | number>, count = 46): string {
  const cells: string[] = Array.from({ length: count }, () => "0");
  for (const [n, v] of Object.entries(fields)) {
    const text = String(v);
    cells[Number(n) - 1] = /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }
  return cells.slice(0, count).join(",");
}

const side = {
  1: "J100", 2: 1, 3: 2, 4: 7, 5: 2, 6: 23.25, 8: 30, 10: 0.75, 12: "P1", 13: "Side",
  14: "M1", 15: "Melamine White", 16: 1, 17: 2, 18: 1, 19: 0, 24: 0, 28: "Base 30", 29: "note",
  31: "A1B", 32: "Kitchen", 39: "PVC White", 40: "W1", 45: "A1", 46: "F",
};
const hinge = { ...side, 5: 4, 13: "Hinge 110", 15: "Hinge", 24: 4, 6: 0, 8: 0, 10: 0 };

describe("parseCutFile", () => {
  it("allocates separate keys for repeated CUT imports into the same project", () => {
    let session = callCommand(emptySession(), "jobs.create", { id: "k" }, "you").session;
    const args = { jobId: "k", filename: "sample.cut", text: row(side),
      map: { "Melamine White": { materialId: "mel", colorId: "white" } } };
    for (let i=0; i<2; i++) session = callCommand(session, "import.cabinet_vision", args, "you").session;
    expect(new Set(session.jobs[0].parts.map(part => part.id)).size).toBe(2);
  });

  it("maps a full 46-field row by field number", () => {
    const r = parseCutFile(row(side), { units: "in" });
    expect(r.errors).toEqual([]);
    expect(r.fieldCount).toBe(46);
    expect(r.shortFile).toBe(false);
    expect(r.rows[0]).toMatchObject({
      line: 1, jobNumber: "J100", roomNumber: "2", cabinetNumber: "7", qty: 2, widthIn: 23.25,
      lengthIn: 30, thicknessIn: 0.75, partName: "Side", materialName: "Melamine White",
      materialGrainDefault: false, optimize: true, stockPart: false, cabinetName: "Base 30",
      bandingCode: "A1B", roomName: "Kitchen", interiorBandMaterial: "PVC White",
      bandingCodeField: "A1", bandingFlagsField: "F", sizeIs: "finished",
    });
  });

  it("parses a 32-field short file with later fields undefined", () => {
    const r = parseCutFile(row(side, 32), { units: "in", sizeIs: "cut" });
    expect(r.errors).toEqual([]);
    expect(r.shortFile).toBe(true);
    expect(r.rows[0]?.interiorBandMaterial).toBeUndefined();
    expect(r.rows[0]?.bandingCodeField).toBeUndefined();
    expect(r.rows[0]?.sizeIs).toBe("cut");
  });

  it("respects quoted names with commas and a custom delimiter", () => {
    const r = parseCutFile(row({ ...side, 28: "Base, 30" }), { units: "in" });
    expect(r.rows[0]?.cabinetName).toBe("Base, 30");
    const semi = row(side).replace(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g, ";");
    expect(parseCutFile(semi, { units: "in", delimiter: ";" }).rows[0]?.partName).toBe("Side");
  });

  it("converts mm to inches exactly", () => {
    const r = parseCutFile(row({ ...side, 6: 254, 8: 762, 10: 19.05 }), { units: "mm" });
    expect(r.rows[0]?.widthIn).toBeCloseTo(10, 10);
    expect(r.rows[0]?.lengthIn).toBeCloseTo(30, 10);
    expect(r.rows[0]?.thicknessIn).toBeCloseTo(0.75, 10);
  });

  it("sends hardware types to the hardware list", () => {
    const r = parseCutFile([row(side), row(hinge)].join("\n"), { units: "in" });
    expect(r.rows).toHaveLength(1);
    expect(r.hardware).toEqual([
      { line: 2, name: "Hinge 110", qty: 4, cabinet: "Base 30", room: "Kitchen", materialType: 4 },
    ]);
  });

  it("skips a bad quantity line with a plain error and keeps going", () => {
    const text = [row(side), row({ ...side, 5: "two" }), row(side)].join("\n");
    const r = parseCutFile(text, { units: "in" });
    expect(r.rows).toHaveLength(2);
    expect(r.errors).toEqual(["Line 2: quantity is not a number."]);
  });

  it("rejects rows with too few fields", () => {
    const r = parseCutFile("1,2,3", { units: "in" });
    expect(r.errors[0]).toMatch(/^Line 1: has 3 fields/);
  });
});

describe("matchMaterials", () => {
  const catalog = [
    { id: "mel", name: "Melamine", colors: [{ id: "wht", name: "White" }, { id: "owt", name: "Off White" }] },
    { id: "ply", name: "Plywood", colors: [{ id: "bir", name: "Birch" }] },
    { id: "mdf", name: "MDF", colors: [{ id: "pr", name: "Primed" }] },
    { id: "mdf2", name: "MDF Primed", colors: [{ id: "pr2", name: "Primed" }] },
  ];
  it("prefers saved, then name, else none", () => {
    const out = matchMaterials(
      ["Special", "3/4 Melamine White", "Off-White Melamine", "Walnut Veneer"],
      catalog,
      { Special: { materialId: "ply", colorId: "bir" } },
    );
    expect(out[0]).toEqual({ cvName: "Special", materialId: "ply", colorId: "bir", how: "saved" });
    expect(out[1]).toEqual({ cvName: "3/4 Melamine White", materialId: "mel", colorId: "wht", how: "name" });
    expect(out[2]).toMatchObject({ materialId: "mel", colorId: "owt", how: "name" });
    expect(out[3]).toEqual({ cvName: "Walnut Veneer", how: "none" });
  });
  it("treats an ambiguous match as none", () => {
    const [m] = matchMaterials(["MDF Primed"], catalog, {});
    expect(m).toEqual({ cvName: "MDF Primed", how: "none" });
  });
});

describe("cvRowsToJobParts", () => {
  it("converts mapped rows with a section and reports unmapped ones", () => {
    const text = [row(side), row({ ...side, 15: "Mystery Board", 13: "Back" })].join("\n");
    const { rows } = parseCutFile(text, { units: "in" });
    const out = cvRowsToJobParts(rows, { "Melamine White": { materialId: "mel", colorId: "wht" } });
    expect(out.parts).toHaveLength(1);
    expect(out.parts[0]).toMatchObject({
      label: "Side", lengthIn: 30, widthIn: 23.25, qty: 2, grain: false, bandLong: 0, bandShort: 0,
      materialId: "mel", colorId: "wht", section: "Kitchen / Base 30", bandingCode: "A1B",
    });
    expect(out.unmappedNames).toEqual(["Mystery Board"]);
    expect(out.unmapped).toHaveLength(1);
  });

  it("decodes a 4-digit banding code and leaves any other code unsplit", () => {
    expect(bandsFromCode("A1", 30, 23.25)).toEqual({ bandLong: 0, bandShort: 0 });
    const oneLength = parseCutFile(row({ ...side, 45: "0100" }), { units: "in" });
    const out = cvRowsToJobParts(oneLength.rows, { "Melamine White": { materialId: "mel", colorId: "wht" } });
    expect(out.parts[0]).toMatchObject({ bandLong: 1, bandShort: 0, lengthIn: 30, widthIn: 23.25 });
    const swapped = parseCutFile(row({ ...side, 6: 30, 8: 10, 45: "0100" }), { units: "in" });
    const wide = cvRowsToJobParts(swapped.rows, { "Melamine White": { materialId: "mel", colorId: "wht" } });
    expect(wide.parts[0]).toMatchObject({ lengthIn: 10, widthIn: 30, bandLong: 0, bandShort: 1 });
  });
});

describe("ImportSource", () => {
  it("wraps cut and csv, and refuses cvj", () => {
    expect(createImportSource("cut", { units: "in" }).parse(row(side)).rows).toHaveLength(1);
    expect(createImportSource("csv").parse("part,length,width,qty\nA,10,5,1\n").parts).toHaveLength(1);
    expect(() => createImportSource("cvj").parse("x")).toThrow(/not the parts/);
  });
});
