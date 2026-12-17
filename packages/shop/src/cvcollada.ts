/**
 * Cabinet Vision Collada (.dae) import.
 * Reads the Cabinet Vision Collada (.dae) export.
 *
 * CV writes one mesh per render material. Local bbox is width (across the grain)
 * × length (with the grain) × thickness, in inches. Sizes snap to 1/32 in.
 * Banding strips are child nodes. Material names are not in the file.
 */
import type { CatalogMaterial, SavedMapping } from "./cvmap.js";
import type { CvJobPart } from "./cvmap.js";
import type { MaterialHardwareInput } from "./estimate-materials.js";
import { attachReportMaterials, type ReportRow } from "./cvreport.js";

const STEP = 1 / 32;
const SNAP_TOL = 0.0101;
const BAND_TOL = 0.06;

const PART_NAMES: Record<string, string> = {
  BS: "Drawer Box Side",
  BF: "Drawer Box Sub Front",
  BBK: "Drawer Box Back",
  BBT: "Drawer Box Bottom",
  PT: "Partition",
  AS: "Adjustable Shelf",
  FS: "Fixed Shelf",
  DE: "Deck",
  TO: "Top",
  FT: "Front Toe",
  S_DSLAB: "Door Slab",
};

const HARDWARE: Record<string, string> = {
  Rafix: "Rafix Hardware",
  _DGAMEM: "Drawer Guide (assembly member)",
  _DGBMEM: "Drawer Guide (box member)",
  _HRROD: "Hanging Rod",
  _PLGRIP: "Pull",
};

const SKIP = new Set(["BNDEX", "BNDIN", "WALL"]);
const GUIDE_MEMBER = new Set(["_DGAMEM", "_DGBMEM"]);
const NODE_RE = /^N_([^-]+)-Sh([0-9a-f]+)_(.*?)_(\d+)([a-z])$/;

const PRICED_KIND: Record<string, { kind: string; label: string }> = {
  _PLGRIP: { kind: "pull", label: "Pull" },
  _HRROD: { kind: "rod", label: "Hanging rod" },
  Rafix: { kind: "connector", label: "Rafix connector" },
};

export interface ColladaPiece {
  label: string;
  code: string;
  /** CV length: the grain axis. Never swapped with width. */
  lengthIn: number;
  widthIn: number;
  thicknessIn: number;
  qty: number;
  bandLong: number;
  bandShort: number;
  sectionId: string;
  section: string;
  renderMaterials: string[];
  /** False when a size did not land on the 1/32 in grid (shaped part). */
  exact: boolean;
  /** Set when a Report Center row matched this part by name and size. */
  reportMaterial?: string;
}

export interface ColladaHardware {
  sectionId: string;
  section: string;
  item: string;
  code: string;
  qty: number;
}

export interface ColladaSection {
  id: string;
  name: string;
}

export interface ColladaModel {
  pieces: ColladaPiece[];
  hardware: ColladaHardware[];
  sections: ColladaSection[];
  /**
   * Drawer-box bottoms in each section. One bottom is one drawer, so this is
   * the guide-pair count. Guide member meshes are not drawers.
   */
  drawerBottoms: Record<string, number>;
  errors: string[];
  inexact: number;
}

export type PartitionMode = "keep" | "neighbor" | "group";

export interface ColladaOptions {
  /** Depth of the cabinet node in the PA_ chain. CV closets use 3. */
  sectionDepth?: number;
  /** section id → name the user typed. CV does not store these names. */
  sectionNames?: Record<string, string>;
  /**
   * keep: leave each section as the file grouped it.
   * neighbor: a section that is only partitions joins the next section that has other parts.
   * group: every partition goes in one section named "Partitions".
   */
  partitions?: PartitionMode;
  partitionSectionName?: string;
  /** Report Center rows used to borrow CV's material names. */
  reportRows?: ReportRow[];
}

export interface HardwarePrice {
  /** Part code (Rafix, _PLGRIP, _HRROD) or kind (pull, rod, connector, guide). */
  match: string;
  /** Null is PRICE NEEDED. Zero is a real zero. */
  unitPrice: number | null;
}

export interface PricedColladaHardware extends MaterialHardwareInput {
  section: string;
  kind: string;
}

interface RawPart {
  code: string;
  kind: string;
  chain: string[];
  mats: Set<string>;
  dx: number;
  dy: number;
  dz: number;
  bands: number[];
}

export function snapInch(value: number, step = STEP, tol = SNAP_TOL): { value: number; exact: boolean } {
  const snapped = Math.round(value / step) * step;
  if (Math.abs(snapped - value) <= tol) return { value: snapped, exact: true };
  return { value: Math.round(value * 1000) / 1000, exact: false };
}

export function colladaMaterialKey(piece: Pick<ColladaPiece, "code" | "thicknessIn" | "reportMaterial">): string {
  if (piece.reportMaterial) return piece.reportMaterial;
  return `${piece.code}@${thicknessKey(piece.thicknessIn)}`;
}

export function parseCollada(xml: string, sectionDepth = 3): ColladaModel {
  const errors: string[] = [];
  const unitName = readUnit(xml);
  if (unitName !== "inch") {
    errors.push(`Unit is ${unitName || "unknown"}. Sizes are reported as stored in the file.`);
  }

  const geometries = readGeometries(sliceBetween(xml, "<library_geometries", "</library_geometries>"));
  const library = readLibraryNodes(sliceBetween(xml, "<library_nodes", "</library_nodes>"));
  const instances = readInstances(sliceBetween(xml, "<library_visual_scenes", "</library_visual_scenes>"));

  const parts = new Map<string, RawPart>();
  for (const inst of instances) {
    const node = library.get(inst.id);
    if (!node) continue;
    const matched = NODE_RE.exec(node.name);
    const geo = geometries.get(node.gid);
    if (!matched || !geo) continue;
    const code = matched[1] ?? "";
    const kind = matched[3] ?? "";
    const num = matched[4] ?? "";
    const key = `${code}\0${num}`;
    const existing = parts.get(key);
    if (existing) {
      if (node.mat) existing.mats.add(node.mat);
      continue;
    }
    const created: RawPart = {
      code,
      kind,
      chain: inst.chain,
      mats: new Set(node.mat ? [node.mat] : []),
      dx: geo.dx,
      dy: geo.dy,
      dz: geo.dz,
      bands: [],
    };
    parts.set(key, created);
  }

  const owners = new Map<string, string>();
  for (const [key, part] of parts) {
    if (!isSkip(part.code) && part.chain.length > 0) owners.set(part.chain[part.chain.length - 1] ?? "", key);
  }
  for (const part of parts.values()) {
    if (part.code.startsWith("BND") && part.chain.length > 1) {
      const ownerKey = owners.get(part.chain[part.chain.length - 2] ?? "");
      const owner = ownerKey ? parts.get(ownerKey) : undefined;
      if (owner) owner.bands.push(part.dy);
    }
  }

  const sectionNames = new Map<string, string>();
  const pieceOrder: string[] = [];
  const pieceQty = new Map<string, number>();
  const pieceInfo = new Map<string, { mats: string; exact: boolean; sectionId: string; label: string; lengthIn: number; widthIn: number; thicknessIn: number; bandLong: number; bandShort: number; code: string }>();
  const hardwareOrder: string[] = [];
  const hardwareQty = new Map<string, number>();
  const hardwareInfo = new Map<string, ColladaHardware>();
  const drawerBottoms: Record<string, number> = {};

  for (const part of parts.values()) {
    const sectionId = sectionKey(part.chain, sectionDepth);
    if (!sectionNames.has(sectionId)) sectionNames.set(sectionId, `Section ${sectionNames.size + 1}`);
    const section = sectionNames.get(sectionId) ?? "";
    if (isSkip(part.code)) continue;
    const width = snapInch(part.dx);
    const length = snapInch(part.dy);
    const thick = snapInch(part.dz);
    if (part.code === "BBT") drawerBottoms[sectionId] = (drawerBottoms[sectionId] ?? 0) + 1;
    if (part.code in HARDWARE || part.code.startsWith("_")) {
      const item = HARDWARE[part.code] ?? part.code;
      const hKey = `${section}\0${item}\0${part.code}`;
      if (!hardwareQty.has(hKey)) hardwareOrder.push(hKey);
      hardwareQty.set(hKey, (hardwareQty.get(hKey) ?? 0) + 1);
      hardwareInfo.set(hKey, { sectionId, section, item, code: part.code, qty: 0 });
      continue;
    }
    const onLength = part.bands.filter((band) => Math.abs(band - part.dy) < BAND_TOL).length;
    const onWidth = part.bands.filter((band) => Math.abs(band - part.dx) < BAND_TOL).length;
    const bandLong = Math.min(2, length.value >= width.value ? onLength : onWidth);
    const bandShort = Math.min(2, length.value >= width.value ? onWidth : onLength);
    const label = PART_NAMES[part.code] ?? part.code;
    const gKey = [section, label, length.value, width.value, thick.value, bandLong, bandShort, part.code].join("|");
    if (!pieceQty.has(gKey)) pieceOrder.push(gKey);
    pieceQty.set(gKey, (pieceQty.get(gKey) ?? 0) + 1);
    pieceInfo.set(gKey, {
      mats: [...part.mats].sort().join("+"),
      exact: width.exact && length.exact && thick.exact,
      sectionId,
      label,
      lengthIn: length.value,
      widthIn: width.value,
      thicknessIn: thick.value,
      bandLong,
      bandShort,
      code: part.code,
    });
  }

  const pieces: ColladaPiece[] = pieceOrder.map((key) => {
    const info = pieceInfo.get(key)!;
    return {
      label: info.label,
      code: info.code,
      lengthIn: info.lengthIn,
      widthIn: info.widthIn,
      thicknessIn: info.thicknessIn,
      qty: pieceQty.get(key) ?? 0,
      bandLong: info.bandLong,
      bandShort: info.bandShort,
      sectionId: info.sectionId,
      section: sectionNames.get(info.sectionId) ?? "",
      renderMaterials: info.mats ? info.mats.split("+") : [],
      exact: info.exact,
    };
  });
  const hardware: ColladaHardware[] = hardwareOrder.map((key) => {
    const info = hardwareInfo.get(key)!;
    return { ...info, qty: hardwareQty.get(key) ?? 0 };
  });
  const sections = [...sectionNames.entries()].map(([id, name]) => ({ id, name }));
  return {
    pieces,
    hardware,
    sections,
    drawerBottoms,
    errors,
    inexact: pieces.filter((piece) => !piece.exact).length,
  };
}

export function prepareCollada(model: ColladaModel, opts: ColladaOptions = {}): ColladaModel {
  const mode = opts.partitions ?? "keep";
  const groupName = opts.partitionSectionName?.trim() || "Partitions";
  let pieces = model.pieces.map((piece) => ({ ...piece }));
  if (mode === "group") {
    pieces = pieces.map((piece) => (piece.code === "PT" ? { ...piece, sectionId: "partitions", section: groupName } : piece));
  } else if (mode === "neighbor") {
    pieces = foldPartitionSections(pieces);
  }
  if (opts.reportRows && opts.reportRows.length > 0) pieces = attachReportMaterials(pieces, opts.reportRows);

  const used = new Set<string>();
  for (const piece of pieces) used.add(piece.sectionId);
  for (const line of model.hardware) used.add(line.sectionId);
  const sections: ColladaSection[] = [];
  for (const section of model.sections) {
    if (used.has(section.id)) sections.push({ ...section });
  }
  if (used.has("partitions") && !sections.some((section) => section.id === "partitions")) {
    sections.push({ id: "partitions", name: groupName });
  }
  const names = new Map(sections.map((section) => [section.id, section.name]));
  for (const [id, name] of Object.entries(opts.sectionNames ?? {})) {
    const trimmed = name.trim();
    if (!trimmed || !names.has(id)) continue;
    names.set(id, trimmed);
  }
  const named = sections.map((section) => ({ ...section, name: names.get(section.id) ?? section.name }));
  const nameOf = new Map(named.map((section) => [section.id, section.name]));
  return {
    ...model,
    pieces: pieces.map((piece) => ({ ...piece, section: nameOf.get(piece.sectionId) ?? piece.section })),
    hardware: model.hardware.map((line) => ({ ...line, section: nameOf.get(line.sectionId) ?? line.section })),
    sections: named,
  };
}

/**
 * Map each piece by its report material name, or by part code and thickness.
 * A saved render-material key (`CVMaterial-1@0.75`) is the fallback.
 * Grain locks rotation only when the chosen catalog material has grain.
 * Length stays CV's grain axis.
 */
export function colladaToJobParts(
  model: ColladaModel,
  map: Record<string, SavedMapping>,
  catalog: Array<CatalogMaterial & { grain?: boolean }> = [],
): { parts: CvJobPart[]; unmapped: string[] } {
  const grainOf = new Map(catalog.map((material) => [material.id, material.grain === true]));
  const parts: CvJobPart[] = [];
  const unmapped: string[] = [];
  model.pieces.forEach((piece, index) => {
    const key = colladaMaterialKey(piece);
    const saved = lookupSaved(piece, map);
    if (!saved) {
      unmapped.push(key);
      return;
    }
    parts.push({
      id: `dae-${index + 1}`,
      label: piece.label,
      lengthIn: piece.lengthIn,
      widthIn: piece.widthIn,
      qty: piece.qty,
      grain: grainOf.get(saved.materialId) === true,
      bandLong: piece.bandLong,
      bandShort: piece.bandShort,
      materialId: saved.materialId,
      colorId: saved.colorId,
      section: piece.section,
      thicknessIn: piece.thicknessIn,
      jobNumber: "",
      cvMaterialName: key,
      bandingCode: "",
      sizeIs: "finished",
    });
  });
  return { parts, unmapped: [...new Set(unmapped)] };
}

/**
 * Pulls, rods and connectors use the price book. Drawer guides are one pair
 * per drawer-box bottom, not one line per guide member mesh.
 * A missing book row is null (PRICE NEEDED), never zero.
 */
export function priceColladaHardware(
  model: ColladaModel,
  book: HardwarePrice[],
): PricedColladaHardware[] {
  const out: PricedColladaHardware[] = [];
  for (const line of model.hardware) {
    if (GUIDE_MEMBER.has(line.code)) continue;
    const known = PRICED_KIND[line.code];
    const kind = known?.kind ?? "other";
    out.push({
      label: known?.label ?? line.item,
      qty: line.qty,
      unitPrice: bookPrice(book, line.code, kind),
      section: line.section,
      kind,
    });
  }
  for (const section of model.sections) {
    const qty = model.drawerBottoms[section.id] ?? 0;
    if (qty <= 0) continue;
    out.push({
      label: "Drawer guide pair",
      qty,
      unitPrice: bookPrice(book, "_GUIDE", "guide"),
      section: section.name,
      kind: "guide",
    });
  }
  return out;
}

export function importCollada(
  xml: string,
  opts: ColladaOptions = {},
): ColladaModel {
  return prepareCollada(parseCollada(xml, opts.sectionDepth ?? 3), opts);
}

function lookupSaved(piece: ColladaPiece, map: Record<string, SavedMapping>): SavedMapping | undefined {
  const keys = [colladaMaterialKey(piece), `${piece.code}@${thicknessKey(piece.thicknessIn)}`];
  for (const mat of piece.renderMaterials) keys.push(`${mat}@${thicknessKey(piece.thicknessIn)}`);
  for (const key of keys) {
    const hit = map[key];
    if (hit?.materialId && hit.colorId) return hit;
  }
  return undefined;
}

function bookPrice(book: HardwarePrice[], code: string, kind: string): number | null {
  const hit = book.find((row) => sameText(row.match, code) || sameText(row.match, kind));
  if (!hit || hit.unitPrice == null || !Number.isFinite(hit.unitPrice)) return null;
  return hit.unitPrice;
}

function foldPartitionSections(pieces: ColladaPiece[]): ColladaPiece[] {
  const order: string[] = [];
  const bySection = new Map<string, ColladaPiece[]>();
  for (const piece of pieces) {
    const list = bySection.get(piece.sectionId);
    if (list) list.push(piece);
    else {
      bySection.set(piece.sectionId, [piece]);
      order.push(piece.sectionId);
    }
  }
  const target = new Map<string, string>();
  for (let i = 0; i < order.length; i += 1) {
    const id = order[i] ?? "";
    const list = bySection.get(id) ?? [];
    if (list.length === 0 || !list.every((piece) => piece.code === "PT")) continue;
    let dest = "";
    for (let j = i + 1; j < order.length; j += 1) {
      const next = bySection.get(order[j] ?? "") ?? [];
      if (next.some((piece) => piece.code !== "PT")) {
        dest = order[j] ?? "";
        break;
      }
    }
    if (!dest) {
      for (let j = i - 1; j >= 0; j -= 1) {
        const prev = bySection.get(order[j] ?? "") ?? [];
        if (prev.some((piece) => piece.code !== "PT")) {
          dest = order[j] ?? "";
          break;
        }
      }
    }
    if (dest) target.set(id, dest);
  }
  if (target.size === 0) return pieces;
  return pieces.map((piece) => {
    const dest = target.get(piece.sectionId);
    if (!dest) return piece;
    const sample = pieces.find((other) => other.sectionId === dest);
    return { ...piece, sectionId: dest, section: sample?.section ?? piece.section };
  });
}

function thicknessKey(value: number): string {
  const snapped = snapInch(value);
  const shown = snapped.exact ? snapped.value : value;
  return String(Math.round(shown * 10000) / 10000);
}

function isSkip(code: string): boolean {
  return SKIP.has(code) || code.startsWith("BND");
}

function sectionKey(chain: string[], depth: number): string {
  if (chain.length > depth) return chain[depth] ?? "";
  return chain[chain.length - 1] ?? "";
}

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function readUnit(xml: string): string {
  const asset = sliceBetween(xml, "<asset", "</asset>");
  const tag = asset.match(/<unit\b([^>]*)\/?>/);
  return tag ? attrValue(tag[1] ?? "", "name") : "";
}

function readGeometries(xml: string): Map<string, { dx: number; dy: number; dz: number }> {
  const out = new Map<string, { dx: number; dy: number; dz: number }>();
  let cursor = 0;
  while (cursor < xml.length) {
    const at = xml.indexOf("<geometry", cursor);
    if (at < 0) break;
    const tagEnd = xml.indexOf(">", at);
    if (tagEnd < 0) break;
    const id = attrValue(xml.slice(at, tagEnd), "id");
    const next = xml.indexOf("<geometry", tagEnd);
    const floatAt = xml.indexOf("<float_array", tagEnd);
    if (floatAt < 0 || (next >= 0 && floatAt > next)) {
      cursor = tagEnd + 1;
      continue;
    }
    const contentStart = xml.indexOf(">", floatAt);
    const contentEnd = xml.indexOf("</float_array>", contentStart + 1);
    if (contentStart < 0 || contentEnd < 0) {
      cursor = tagEnd + 1;
      continue;
    }
    const box = extent(xml.slice(contentStart + 1, contentEnd));
    if (id && box) out.set(id, box);
    cursor = contentEnd + "</float_array>".length;
  }
  return out;
}

function extent(text: string): { dx: number; dy: number; dz: number } | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let count = 0;
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code === 32 || code === 9 || code === 10 || code === 13) {
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < text.length) {
      const next = text.charCodeAt(j);
      if (next === 32 || next === 9 || next === 10 || next === 13) break;
      j += 1;
    }
    const value = Number(text.slice(i, j));
    i = j;
    if (!Number.isFinite(value)) continue;
    const axis = count % 3;
    if (axis === 0) {
      if (value < minX) minX = value;
      if (value > maxX) maxX = value;
    } else if (axis === 1) {
      if (value < minY) minY = value;
      if (value > maxY) maxY = value;
    } else {
      if (value < minZ) minZ = value;
      if (value > maxZ) maxZ = value;
    }
    count += 1;
  }
  if (count < 3) return null;
  return { dx: maxX - minX, dy: maxY - minY, dz: maxZ - minZ };
}

function readLibraryNodes(xml: string): Map<string, { name: string; gid: string; mat: string }> {
  const out = new Map<string, { name: string; gid: string; mat: string }>();
  const re = /<node\b([^>]*)>([\s\S]*?)<\/node>/g;
  for (const match of xml.matchAll(re)) {
    const body = match[2] ?? "";
    const geometry = body.match(/<instance_geometry\b([^>]*)>/);
    if (!geometry) continue;
    const material = body.match(/<instance_material\b([^>]*)\/?>/);
    const id = attrValue(match[1] ?? "", "id");
    if (!id) continue;
    out.set(id, {
      name: attrValue(match[1] ?? "", "name") || id,
      gid: attrValue(geometry[1] ?? "", "url").replace(/^#/, ""),
      mat: material ? attrValue(material[1] ?? "", "target").replace(/^#/, "") : "",
    });
  }
  return out;
}

function readInstances(xml: string): Array<{ id: string; chain: string[] }> {
  const chain: string[] = [];
  const stack: boolean[] = [];
  const out: Array<{ id: string; chain: string[] }> = [];
  const re = /<node\b([^>]*)>|<\/node>|<instance_node\b([^>]*?)\/>/g;
  for (const match of xml.matchAll(re)) {
    const tag = match[0];
    if (tag.startsWith("</node")) {
      if (stack.pop()) chain.pop();
      continue;
    }
    if (tag.startsWith("<instance_node")) {
      const id = attrValue(match[2] ?? "", "url").replace(/^#/, "");
      if (id) out.push({ id, chain: chain.slice() });
      continue;
    }
    const id = attrValue(match[1] ?? "", "id");
    const pa = id.startsWith("PA_");
    stack.push(pa);
    if (pa) chain.push(id);
  }
  return out;
}

function sliceBetween(xml: string, open: string, close: string): string {
  const start = xml.indexOf(open);
  if (start < 0) return "";
  const end = xml.indexOf(close, start);
  if (end < 0) return xml.slice(start);
  return xml.slice(start, end);
}

function attrValue(source: string, name: string): string {
  const found = source.match(new RegExp(`\\b${name}="([^"]*)"`));
  return found?.[1] ?? "";
}
