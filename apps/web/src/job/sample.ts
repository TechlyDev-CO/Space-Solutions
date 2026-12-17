import { priceKey, type Material } from "@cabinet-studio/settings";
import type { JobPart } from "@cabinet-studio/shop";
import { emptyDetails, type DocNote, type JobBook, type JobDetails, type PictureJob } from "../book";

/**
 * A made-up sample kitchen so a new shop has something to open. Every size and name here is invented:
 * a sink base, a drawer base and two wall cabinets, white boxes with maple fronts.
 */
export const SAMPLE_CLIENT_ID = "sample";
export const SAMPLE_PROJECT_ID = "sample-kitchen";

function svg(body: string, width = 640, height = 400): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#f4f1ea"/>${body}</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(doc);
}

const FRONT = `
  <rect x="80" y="70" width="200" height="110" fill="#fff" stroke="#333" stroke-width="3"/>
  <rect x="360" y="70" width="200" height="110" fill="#fff" stroke="#333" stroke-width="3"/>
  <rect x="80" y="230" width="240" height="140" fill="#c4894a" stroke="#333" stroke-width="3"/>
  <rect x="320" y="230" width="240" height="140" fill="#c4894a" stroke="#333" stroke-width="3"/>
  <line x1="320" y1="276" x2="560" y2="276" stroke="#333" stroke-width="2"/>
  <line x1="320" y1="322" x2="560" y2="322" stroke="#333" stroke-width="2"/>
  <rect x="60" y="216" width="520" height="14" fill="#555"/>`;

/** Cover for the project card. A drawn front view, not a photo. */
export const sampleCover = svg(FRONT);

const MAPLE = { id: "maple", name: "Maple", swatch: "#c4894a" };

/** Maple fronts for the sample job. No sheet price is invented. */
export function withMaple(materials: Material[]): Material[] {
  const melamine = materials.find((material) => material.id === "melamine-34");
  if (!melamine || melamine.colors.some((color) => color.id === MAPLE.id)) return materials;
  return materials.map((material) => {
    if (material.id !== "melamine-34") return material;
    const prices = { ...material.prices };
    for (const size of material.sheets) {
      const key = priceKey(MAPLE.id, size.id);
      if (!(key in prices)) prices[key] = null;
    }
    return { ...material, colors: [...material.colors, MAPLE], prices };
  });
}

type Row = [label: string, cabinet: string, lengthIn: number, widthIn: number, qty: number, grain: boolean, bandLong: number, bandShort: number, sheet: "box" | "front" | "drawer"];

/** Sizes in inches. Sides 30 1/2 tall by 23 1/4 deep; wall cabinets 30 tall by 12 deep. */
const ROWS: Row[] = [
  ["B1-Side-L", "Sink base 30", 30.5, 23.25, 1, true, 1, 0, "box"],
  ["B1-Side-R", "Sink base 30", 30.5, 23.25, 1, true, 1, 0, "box"],
  ["B1-Bottom", "Sink base 30", 28.5, 23.25, 1, false, 1, 0, "box"],
  ["B1-Back", "Sink base 30", 28.5, 30.5, 1, false, 0, 0, "box"],
  ["B1-Door", "Sink base 30", 30, 14.875, 2, true, 2, 2, "front"],
  ["B2-Side-L", "Drawer base 30", 30.5, 23.25, 1, true, 1, 0, "box"],
  ["B2-Side-R", "Drawer base 30", 30.5, 23.25, 1, true, 1, 0, "box"],
  ["B2-Bottom", "Drawer base 30", 28.5, 23.25, 1, false, 1, 0, "box"],
  ["B2-Back", "Drawer base 30", 28.5, 30.5, 1, false, 0, 0, "box"],
  ["B2-Drawer-Front", "Drawer base 30", 29.875, 9.875, 3, true, 2, 2, "front"],
  ["B2-Drawer-Side", "Drawer base 30", 21, 6, 6, false, 1, 0, "drawer"],
  ["B2-Drawer-Bottom", "Drawer base 30", 26.5, 21, 3, false, 0, 0, "drawer"],
  ["W1-Side", "Wall 30 x 30", 30, 12, 4, true, 1, 0, "box"],
  ["W1-Top-Bottom", "Wall 30 x 30", 28.5, 12, 4, false, 1, 0, "box"],
  ["W1-Shelf", "Wall 30 x 30", 28.375, 11.25, 4, false, 1, 0, "box"],
  ["W1-Door", "Wall 30 x 30", 29.875, 14.875, 4, true, 2, 2, "front"],
];

const SHEETS = {
  box: { materialId: "melamine-34", colorId: "white" },
  front: { materialId: "melamine-34", colorId: "maple" },
  drawer: { materialId: "melamine-14", colorId: "white" },
} as const;

/** Cabinet parts for the sample job. */
export function sampleParts(): { parts: JobPart[]; details: JobDetails } {
  const details = emptyDetails();
  details.quoteName = "Sample kitchen";
  details.boxMaterialId = "melamine-34";
  details.boxColorId = "white";
  details.frontsSame = false;
  details.frontMaterialId = "melamine-34";
  details.frontColorId = "maple";
  const parts: JobPart[] = ROWS.map(([label, cabinet, lengthIn, widthIn, qty, grain, bandLong, bandShort, sheet]) => {
    details.pieces[label] = { section: cabinet, ...SHEETS[sheet] };
    return { id: label, label, lengthIn, widthIn, qty, grain, bandLong, bandShort };
  });
  return { parts, details };
}

const PLAN = svg(`
  <rect x="60" y="60" width="520" height="280" fill="#fff" stroke="#333" stroke-width="6"/>
  <rect x="66" y="66" width="120" height="48" fill="#ddd" stroke="#333"/>
  <rect x="186" y="66" width="120" height="48" fill="#ddd" stroke="#333"/>
  <path d="M480 340 A80 80 0 0 1 560 260" fill="none" stroke="#333" stroke-dasharray="6 4"/>
  <text x="320" y="220" font-family="sans-serif" font-size="22" text-anchor="middle" fill="#333">Sample kitchen 10 ft x 6 ft</text>`);

export function sampleDocuments(): DocNote[] {
  return [{ id: "sample-plan-floor", projectId: SAMPLE_PROJECT_ID, kind: "plan" as const, title: "Floor plan", image: PLAN }];
}

export function samplePictures(): PictureJob[] {
  return [
    { id: "sample-picture-kitchen", projectId: SAMPLE_PROJECT_ID, status: "done", picture: "Kitchen", title: "Kitchen", image: sampleCover },
  ];
}

function sampleOwned(id: string): boolean {
  return id.startsWith("sample-");
}

/** Put the sample parts, plan, and picture on the book when this browser does not have them yet. */
export function ensureSample(book: JobBook, replace = false): JobBook {
  const materials = withMaple(book.materials);
  const hasParts = (book.parts[SAMPLE_PROJECT_ID]?.length ?? 0) > 0;
  if (hasParts && !replace) return materials === book.materials ? book : { ...book, materials };
  const job = sampleParts();
  return {
    ...book,
    materials,
    parts: { ...book.parts, [SAMPLE_PROJECT_ID]: job.parts },
    details: { ...book.details, [SAMPLE_PROJECT_ID]: job.details },
    documents: [...book.documents.filter((note) => !sampleOwned(note.id)), ...sampleDocuments()],
    pictures: [...book.pictures.filter((job) => !sampleOwned(job.id)), ...samplePictures()],
  };
}
