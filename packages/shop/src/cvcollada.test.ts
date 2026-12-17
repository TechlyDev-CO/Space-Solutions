import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { callCommand, emptySession } from "./commands.js";
import {
  colladaMaterialKey,
  colladaToJobParts,
  parseCollada,
  prepareCollada,
  priceColladaHardware,
} from "./cvcollada.js";
import { parseCvCustomCsv } from "./cvcustom.js";
import { cvRowsToJobParts } from "./cvmap.js";
import { parseInchFraction, parseReportCsv, parseWidthByLength } from "./cvreport.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function mesh(code: string, shape: string, kind: string, num: string, sub: string, material: string): string {
  const id = `N_Sh${shape}_${kind}_${num}${sub}`;
  const name = `N_${code}-Sh${shape}_${kind}_${num}${sub}`;
  return `<node id="${id}" name="${name}">
    <instance_geometry url="#Sh${shape}_${kind}_${num}${sub}">
      <bind_material><technique_common>
        <instance_material symbol="M" target="#${material}" />
      </technique_common></bind_material>
    </instance_geometry>
  </node>`;
}

function box(id: string, floats: string): string {
  return `<geometry id="${id}"><mesh><source><float_array>${floats}</float_array></source></mesh></geometry>`;
}

function dae(nodes: string, scene: string, geometries: string, unit = "inch"): string {
  return `<?xml version="1.0"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema">
<asset><unit meter="0.0254" name="${unit}"/></asset>
<library_nodes>${nodes}</library_nodes>
<library_visual_scenes><visual_scene id="CVSc">${scene}</visual_scene></library_visual_scenes>
<library_geometries>${geometries}</library_geometries>
</COLLADA>`;
}

const closet = dae(
  [
    mesh("PT", "aa", "Closet_Cabinet_Assembly", "1", "a", "CVMaterial-1"),
    mesh("PT", "aa", "Closet_Cabinet_Assembly", "1", "b", "CVMaterial-2"),
    mesh("BNDEX", "bb", "Closet_Cabinet_Assembly", "2", "a", "CVMaterial-1"),
    mesh("FS", "cc", "Closet_Cabinet_Assembly", "3", "a", "CVMaterial-1"),
    mesh("_PLGRIP", "dd", "Closet_Cabinet_Widget_Pull", "4", "a", "CVMaterial-3"),
    mesh("_DGAMEM", "ee", "Closet_Cabinet_Widget_Guide", "5", "a", "CVMaterial-3"),
    mesh("_DGBMEM", "ff", "Closet_Cabinet_Widget_Guide", "6", "a", "CVMaterial-3"),
    mesh("BBT", "a7", "Closet_Cabinet_DrawerBox", "7", "a", "CVMaterial-1"),
    mesh("FT", "a8", "Closet_Cabinet_Assembly", "8", "a", "CVMaterial-1"),
  ].join(""),
  `<node id="PA_0"><node id="PA_1"><node id="PA_2">
    <node id="PA_secP"><node id="PA_part">
      <node id="VN1"><instance_node url="#N_Shaa_Closet_Cabinet_Assembly_1a" /></node>
      <node id="VN2"><instance_node url="#N_Shaa_Closet_Cabinet_Assembly_1b" /></node>
      <node id="PA_band"><node id="VN3"><instance_node url="#N_Shbb_Closet_Cabinet_Assembly_2a" /></node></node>
    </node></node>
    <node id="PA_secC">
      <node id="PA_shelf"><node id="VN4"><instance_node url="#N_Shcc_Closet_Cabinet_Assembly_3a" /></node></node>
      <node id="PA_pull"><node id="VN5"><instance_node url="#N_Shdd_Closet_Cabinet_Widget_Pull_4a" /></node></node>
      <node id="PA_g1"><node id="VN6"><instance_node url="#N_Shee_Closet_Cabinet_Widget_Guide_5a" /></node></node>
      <node id="PA_g2"><node id="VN7"><instance_node url="#N_Shff_Closet_Cabinet_Widget_Guide_6a" /></node></node>
      <node id="PA_bot"><node id="VN8"><instance_node url="#N_Sha7_Closet_Cabinet_DrawerBox_7a" /></node></node>
      <node id="PA_toe"><node id="VN9"><instance_node url="#N_Sha8_Closet_Cabinet_Assembly_8a" /></node></node>
    </node>
  </node></node></node>`,
  [
    box("Shaa_Closet_Cabinet_Assembly_1a", "-3.09 -5 -0.375 3.09 5 0.375"),
    box("Shaa_Closet_Cabinet_Assembly_1b", "-3.09 -5 -0.375 3.09 5 0.375"),
    box("Shbb_Closet_Cabinet_Assembly_2a", "0 -5 0 0.03 5 0.03"),
    box("Shcc_Closet_Cabinet_Assembly_3a", "-6 -2 -0.375 6 2 0.375"),
    box("Shdd_Closet_Cabinet_Widget_Pull_4a", "0 0 0 1 1 1"),
    box("Shee_Closet_Cabinet_Widget_Guide_5a", "0 0 0 1 1 1"),
    box("Shff_Closet_Cabinet_Widget_Guide_6a", "0 0 0 1 1 1"),
    box("Sha7_Closet_Cabinet_DrawerBox_7a", "-4 -2 -0.125 4 2 0.125"),
    box("Sha8_Closet_Cabinet_Assembly_8a", "0 0 0 2.52 4 0.75"),
  ].join(""),
);

describe("parseCollada", () => {
  const model = parseCollada(closet);

  it("merges meshes, snaps to 1/32 in, and reads banding from the child strip", () => {
    expect(model.errors).toEqual([]);
    const partition = model.pieces.find((piece) => piece.code === "PT");
    expect(partition).toMatchObject({
      label: "Partition",
      qty: 1,
      lengthIn: 10,
      widthIn: 6.1875,
      thicknessIn: 0.75,
      bandLong: 1,
      bandShort: 0,
      exact: true,
      section: "Section 1",
      renderMaterials: ["CVMaterial-1", "CVMaterial-2"],
    });
    const toe = model.pieces.find((piece) => piece.code === "FT");
    expect(toe).toMatchObject({ widthIn: 2.52, exact: false });
    expect(model.inexact).toBe(1);
  });

  it("counts one guide pair per drawer bottom and prices the book", () => {
    expect(model.hardware.map((line) => line.code).sort()).toEqual(["_DGAMEM", "_DGBMEM", "_PLGRIP"]);
    expect(model.drawerBottoms[model.pieces.find((piece) => piece.code === "BBT")?.sectionId ?? ""]).toBe(1);
    const priced = priceColladaHardware(model, [
      { match: "pull", unitPrice: 3.25 },
      { match: "guide", unitPrice: 8 },
    ]);
    expect(priced.find((line) => line.kind === "pull")).toMatchObject({ qty: 1, unitPrice: 3.25 });
    expect(priced.find((line) => line.kind === "guide")).toMatchObject({ label: "Drawer guide pair", qty: 1, unitPrice: 8 });
    expect(priced.some((line) => line.label.includes("member"))).toBe(false);
    expect(priced.find((line) => line.kind === "other" || line.label === "Rafix connector")).toBeUndefined();
    const rod = priceColladaHardware(
      { ...model, hardware: [...model.hardware, { sectionId: "x", section: "Section 2", item: "Hanging Rod", code: "_HRROD", qty: 2 }] },
      [],
    ).find((line) => line.kind === "rod");
    expect(rod).toMatchObject({ qty: 2, unitPrice: null });
  });

  it("renames sections, folds partitions, and locks grain without swapping length", () => {
    const named = prepareCollada(model, { sectionNames: { PA_secC: "Closet A" } });
    expect(named.pieces.find((piece) => piece.code === "FS")?.section).toBe("Closet A");
    expect(named.pieces.find((piece) => piece.code === "PT")?.section).toBe("Section 1");

    const folded = prepareCollada(model, { partitions: "neighbor" });
    expect(folded.pieces.find((piece) => piece.code === "PT")?.section).toBe("Section 2");
    expect(folded.pieces.find((piece) => piece.code === "FS")?.sectionId).toBe(folded.pieces.find((piece) => piece.code === "PT")?.sectionId);

    const grouped = prepareCollada(model, { partitions: "group" });
    expect(grouped.pieces.find((piece) => piece.code === "PT")?.section).toBe("Partitions");
    expect(grouped.pieces.find((piece) => piece.code === "FS")?.section).toBe("Section 2");

    const key = colladaMaterialKey(model.pieces.find((piece) => piece.code === "PT")!);
    expect(key).toBe("PT@0.75");
    const converted = colladaToJobParts(model, { "PT@0.75": { materialId: "ply", colorId: "oak" } }, [
      { id: "ply", name: "Oak ply", grain: true, colors: [{ id: "oak", name: "Oak" }] },
    ]);
    expect(converted.unmapped).not.toContain("PT@0.75");
    const part = converted.parts.find((item) => item.label === "Partition");
    expect(part).toMatchObject({ lengthIn: 10, widthIn: 6.1875, grain: true, materialId: "ply", colorId: "oak" });
  });

  it("borrows a report material name when the width and length match", () => {
    const report = parseReportCsv("material,part,size,qty\n3/4 2s Oak Ply,,,\n,Partition,6 3/16 x 10,1\n").rows;
    const prepared = prepareCollada(model, { reportRows: report });
    const partition = prepared.pieces.find((piece) => piece.code === "PT");
    expect(partition?.reportMaterial).toBe("3/4 2s Oak Ply");
    expect(colladaMaterialKey(partition!)).toBe("3/4 2s Oak Ply");
    const missed = prepareCollada(model, {
      reportRows: [{ part: "Partition", widthIn: 10, lengthIn: 6.1875, materialName: "Swapped", qty: 1 }],
    });
    expect(missed.pieces.find((piece) => piece.code === "PT")?.reportMaterial).toBeUndefined();
  });

  it("warns when the file is not in inches", () => {
    const mm = dae(mesh("FS", "cc", "Closet_Cabinet_Assembly", "3", "a", "CVMaterial-1"),
      `<node id="PA_0"><node id="PA_1"><node id="PA_2"><node id="PA_secC"><node id="PA_shelf">
        <node id="VN4"><instance_node url="#N_Shcc_Closet_Cabinet_Assembly_3a" /></node>
      </node></node></node></node></node>`,
      box("Shcc_Closet_Cabinet_Assembly_3a", "-6 -2 -0.375 6 2 0.375"),
      "meter");
    expect(parseCollada(mm).errors[0]).toMatch(/meter/);
  });
});

describe("report fractions and custom csv", () => {
  it("parses fraction strings without sorting width and length", () => {
    expect(parseInchFraction("22 1/2")).toBe(22.5);
    expect(parseInchFraction('22-1/2"')).toBe(22.5);
    expect(parseInchFraction("7 5/8")).toBe(7.625);
    expect(parseInchFraction("6 3/16")).toBe(6.1875);
    expect(parseInchFraction("382.012")).toBeCloseTo(382.012, 5);
    expect(parseWidthByLength("22 1/2 x 9 1/2")).toEqual({ widthIn: 22.5, lengthIn: 9.5 });
  });

  it("reads a custom CSV through the material map and the banding code", () => {
    const text = [
      "part,length,width,qty,room,cabinet,material,thickness,banding,type,buyout,job,grain",
      "Side,30,23 1/4,2,Kitchen,Base 30,Melamine White,3/4,0100,0,No,J100,2",
      "Hinge,0,0,4,Kitchen,Base 30,Hinge,0,,4,No,J100,",
      "Crown,10,2,1,Kitchen,Base 30,Maple,3/4,,8,No,J100,",
      "Filler,4,1,1,Kitchen,Base 30,Maple,3/4,,0,Yes,J100,",
    ].join("\n");
    const parsed = parseCvCustomCsv(text);
    expect(parsed.hardware).toEqual([
      { line: 3, name: "Hinge", qty: 4, cabinet: "Base 30", room: "Kitchen", materialType: 4 },
    ]);
    expect(parsed.errors).toEqual([
      "Line 4: type 8 is not a sheet part.",
      "Line 5: buy-out is not a sheet part.",
    ]);
    const out = cvRowsToJobParts(parsed.rows, { "Melamine White": { materialId: "mel", colorId: "wht" } });
    expect(out.parts[0]).toMatchObject({
      label: "Side", lengthIn: 30, widthIn: 23.25, thicknessIn: 0.75,
      bandLong: 1, bandShort: 0, section: "Kitchen / Base 30", grain: false,
    });
  });
});

describe("import.cabinet_vision command", () => {
  it("adds mapped Collada pieces and refuses a cvj", () => {
    let session = emptySession();
    session = callCommand(session, "jobs.create", { id: "k", name: "Closet" }, "you").session;
    const blocked = callCommand(session, "import.cabinet_vision", { jobId: "k", filename: "job.dae", text: closet }, "you");
    expect(blocked.ok).toBe(true);
    expect(blocked.session.jobs[0]?.parts).toHaveLength(0);
    expect((blocked.result as { unmapped: string[] }).unmapped).toContain("PT@0.75");
    const args = {
      jobId: "k",
      filename: "job.dae",
      text: closet,
      map: {
        "PT@0.75": { materialId: "ply", colorId: "oak" },
        "FS@0.75": { materialId: "ply", colorId: "oak" },
        "BBT@0.25": { materialId: "mel", colorId: "wht" },
        "FT@0.75": { materialId: "ply", colorId: "oak" },
      },
    };
    const added = callCommand(session, "import.cabinet_vision", args, "you");
    expect(added.session.jobs[0]?.parts).toHaveLength(4);
    const repeated = callCommand(added.session, "import.cabinet_vision", args, "you");
    expect(new Set(repeated.session.jobs[0].parts.map(part => part.id)).size).toBe(8);
    const refused = callCommand(session, "import.cabinet_vision", { jobId: "k", filename: "job.cvj", text: "" }, "you");
    expect(refused.ok).toBe(false);
    expect(String((refused.result as { error: string }).error)).toMatch(/not the parts/);
  });
});
