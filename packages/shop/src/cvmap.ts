import type { CvRow } from "./cvparse.js";
import type { JobPart } from "./parts.js";

/** Local catalog shape on purpose: this file imports nothing from other packages. */
export interface CatalogMaterial {
  id: string;
  name: string;
  colors: Array<{ id: string; name: string }>;
}

export interface SavedMapping {
  materialId: string;
  colorId: string;
}

export interface MaterialMatch {
  cvName: string;
  materialId?: string;
  colorId?: string;
  how: "saved" | "name" | "none";
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 0);
}

/**
 * Saved mappings win. Otherwise a catalog material + color matches when every token of both
 * names appears in the Cabinet Vision name; the pair with the most tokens wins. A tie between
 * different pairs, or no pair, is "none": the UI blocks import until the user picks.
 */
export function matchMaterials(
  cvNames: string[],
  catalog: CatalogMaterial[],
  saved: Record<string, SavedMapping>,
): MaterialMatch[] {
  return cvNames.map((cvName) => {
    const hit = saved[cvName];
    if (hit) return { cvName, materialId: hit.materialId, colorId: hit.colorId, how: "saved" as const };
    const have = new Set(tokens(cvName));
    let bestScore = 0;
    let best: Array<{ materialId: string; colorId: string }> = [];
    for (const material of catalog) {
      const mTokens = tokens(material.name);
      if (mTokens.length === 0 || !mTokens.every((t) => have.has(t))) continue;
      for (const color of material.colors) {
        const cTokens = tokens(color.name);
        if (cTokens.length === 0 || !cTokens.every((t) => have.has(t))) continue;
        const score = new Set([...mTokens, ...cTokens]).size;
        if (score > bestScore) {
          bestScore = score;
          best = [{ materialId: material.id, colorId: color.id }];
        } else if (score === bestScore) best.push({ materialId: material.id, colorId: color.id });
      }
    }
    const only = best.length === 1 ? best[0] : undefined;
    if (!only) return { cvName, how: "none" as const };
    return { cvName, materialId: only.materialId, colorId: only.colorId, how: "name" as const };
  });
}

/** JobPart plus what the quote needs from a Cabinet Vision row. */
export interface CvJobPart extends JobPart {
  materialId: string;
  colorId: string;
  /** "<room name> / <cabinet name>" (numbers when a name is empty). */
  section: string;
  thicknessIn: number;
  jobNumber: string;
  cvMaterialName: string;
  /** Raw CUT banding code (field 31). Not split into sides. */
  bandingCode: string;
  sizeIs: "finished" | "cut";
}

export interface CvConversion {
  parts: CvJobPart[];
  /** Rows whose material has no mapping; not converted. */
  unmapped: CvRow[];
  unmappedNames: string[];
}

export function sectionOf(row: CvRow): string {
  const room = row.roomName || (row.roomNumber ? `Room ${row.roomNumber}` : "Room");
  const cabinet = row.cabinetName || (row.cabinetNumber ? `Cabinet ${row.cabinetNumber}` : "Cabinet");
  return `${room} / ${cabinet}`;
}

/**
 * Field 45 is `[W1,L1,W2,L2]`, each digit 0–3 (Cabinet Vision help). A non-zero digit is a banded edge.
 * Length edges and width edges are then assigned to the long and short sides.
 * Any other code stays unsplit (band counts 0) and the raw text is kept on the row.
 */
export function bandsFromCode(code: string | undefined, lengthIn: number, widthIn: number): { bandLong: number; bandShort: number } {
  const raw = (code ?? "").trim();
  if (!/^[0-3]{4}$/.test(raw)) return { bandLong: 0, bandShort: 0 };
  const onWidth = (raw[0] !== "0" ? 1 : 0) + (raw[2] !== "0" ? 1 : 0);
  const onLength = (raw[1] !== "0" ? 1 : 0) + (raw[3] !== "0" ? 1 : 0);
  if (widthIn > lengthIn) return { bandLong: onWidth, bandShort: onLength };
  return { bandLong: onLength, bandShort: onWidth };
}

/**
 * Grain: JobPart.grain is a lock flag. It is set from the material default (field 17) only;
 * no per-part direction is invented. Length stays the grain axis.
 */
export function cvRowsToJobParts(rows: CvRow[], map: Record<string, SavedMapping>): CvConversion {
  const parts: CvJobPart[] = [];
  const unmapped: CvRow[] = [];
  for (const row of rows) {
    const m = map[row.materialName];
    if (!m || !m.materialId || !m.colorId) {
      unmapped.push(row);
      continue;
    }
    parts.push({
      id: `cv-line-${row.line}`,
      label: row.partName || row.partId || `Part (line ${row.line})`,
      lengthIn: row.lengthIn,
      widthIn: row.widthIn,
      qty: row.qty,
      grain: row.materialGrainDefault === true,
      ...bandsFromCode(row.bandingCodeField, row.lengthIn, row.widthIn),
      materialId: m.materialId,
      colorId: m.colorId,
      section: sectionOf(row),
      thicknessIn: row.thicknessIn,
      jobNumber: row.jobNumber,
      cvMaterialName: row.materialName,
      bandingCode: row.bandingCode,
      sizeIs: row.sizeIs,
    });
  }
  return { parts, unmapped, unmappedNames: [...new Set(unmapped.map((r) => r.materialName))] };
}
