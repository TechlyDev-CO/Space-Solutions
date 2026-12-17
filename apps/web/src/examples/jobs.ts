import { importCut, parseParts } from "@cabinet-studio/shop";
import { emptyDetails } from "../book";
import { sampleMaterials } from "../job/catalog";
import { cutParts, panels, type RunDesign } from "../job/design";
import { sceneFor } from "../job/Presentation";
import type { Task, WorkSource } from "../work";
import cut from "./utility-room.cut?raw";
import csv from "./shelving.csv?raw";

export const materials = sampleMaterials();
export const brief =
  "Fit a library along a 90-inch wall. Give me three equal open bays for books and baskets, with four fixed shelves in each. Keep the cases 16 inches deep.";
export const library: RunDesign = {
  width: 90,
  height: 72,
  depth: 16,
  roomDepth: 132,
  count: 3,
  shelves: 4,
  doors: false,
  thickness: 0.75,
};

const white = { materialId: "melamine-34", colorId: "white" };
const maple = { materialId: "melamine-34", colorId: "maple" };

export function exampleJob(id: string) {
  const details = emptyDetails();
  details.boxMaterialId = white.materialId;
  details.boxColorId = white.colorId;
  details.frontMaterialId = white.materialId;
  details.frontColorId = white.colorId;
  details.prices = {
    "melamine-34:white:96x48": 50,
    "melamine-34:white:97x49": 58,
    "melamine-34:maple:96x48": 78,
    "melamine-34:maple:97x49": 86,
  };
  if (id === "design" || id === "render" || id === "client") {
    details.run = { ...library };
    details.generated = true;
    const parts = cutParts(library);
    panels(library).forEach((panel, index) => {
      details.pieces[parts[index].id] = { section: panel.section };
    });
    return { name: "Reading room", details, parts };
  }
  if (id === "cut") {
    const { parts, errors } = parseParts(csv);
    if (errors.length) throw Error("Invalid example CSV");
    return { name: "Workshop shelving", details, parts, source: { name: "shelving.csv", data: csv } };
  }
  const { parsed, converted } = importCut(
    cut,
    { units: "in", sizeIs: "finished" },
    { "White case": white, "Maple fronts": maple },
  );
  if (parsed.errors.length || converted.unmapped.length) throw Error("Invalid example CUT");
  details.installationQty = 2;
  details.frontsSame = false;
  details.frontColorId = maple.colorId;
  for (const { id, section, materialId, colorId } of converted.parts) details.pieces[id] = { section, materialId, colorId };
  details.hardware = parsed.hardware.map((row) => ({
    id: "hardware-" + row.line,
    label: row.name,
    qty: row.qty,
    unitPrice: row.materialType === 4 ? 4.5 : 6,
  }));
  return { name: "Utility room", details, parts: converted.parts, source: { name: "utility-room.cut", data: cut } };
}
export const libraryScene = sceneFor(exampleJob("render").details, materials)!;

export const installProject = { id: "library", name: "Reading room" };
export function practiceWork(): WorkSource {
  const base = {
    shop: "Training shop",
    shopId: "practice",
    projectId: installProject.id,
    project: installProject.name,
    assigned: false,
    member: true,
    forMe: false,
    startedByMe: false,
    hasScene: false,
    ticket: null,
    due: null,
    result: "",
  } as const;
  let tasks: Task[] = [
    {
      ...base,
      id: "survey",
      title: "Confirm site dimensions",
      kind: "design",
      brief: "Check the opening at the floor, middle and top.",
      state: "done",
      result: "90 inches of usable width after fillers. Room depth is 132 inches.",
    },
    {
      ...base,
      id: "cad",
      title: "Return the shop drawing",
      kind: "plan",
      brief:
        "Open the elevation in your CAD tool and export a PNG or JPEG for review. Keep the editable drawing on the workstation.",
      state: "queued",
    },
    {
      ...base,
      id: "shop",
      title: "Label the cabinet parts",
      kind: "build",
      brief: "Group the 27 panels into bays C1, C2 and C3. Check each group against the cut list.",
      state: "queued",
    },
    {
      ...base,
      id: "site",
      title: "Record the installation check",
      kind: "install",
      brief: "Check the three bays against the approved plan. Record any fit issues or outstanding work for the designer.",
      state: "queued",
    },
  ];
  return {
    db: null,
    read: () => structuredClone(tasks),
    write: (items) => {
      tasks = items;
    },
  };
}

// Front elevation in millimetres. Each panel outline is individually editable in a DXF editor.
export function elevation() {
  const lines = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$ACADVER",
    "1",
    "AC1009",
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "ENTITIES",
  ];
  const mm = (inches: number) => String(Math.round(inches * 25400) / 1000);
  for (const p of panels(library)) {
    if (p.section === "other") continue;
    const l = mm(p.x - p.w / 2),
      r = mm(p.x + p.w / 2),
      b = mm(p.y - p.h / 2),
      t = mm(p.y + p.h / 2);
    for (const [x, y, a, z] of [
      [l, b, r, b],
      [r, b, r, t],
      [r, t, l, t],
      [l, t, l, b],
    ]) {
      lines.push("0", "LINE", "8", "0", "10", x, "20", y, "30", "0", "11", a, "21", z, "31", "0");
    }
  }
  return [...lines, "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
}
