import { importCollada, type ColladaModel, type ColladaOptions } from "./cvcollada.js";
import { parseCvCustomCsv } from "./cvcustom.js";
import { cvRowsToJobParts, type SavedMapping } from "./cvmap.js";
import { parseCutFile, type CutOptions, type CvHardwareRow, type CvRow } from "./cvparse.js";
import { parseParts, type JobPart } from "./parts.js";

export * from "./cvparse.js";
export * from "./cvmap.js";
export * from "./cvcollada.js";
export * from "./cvreport.js";
export * from "./cvcustom.js";

export type ImportKind = "cut" | "csv" | "cvj" | "dae" | "custom";

export interface ImportOutcome {
  kind: ImportKind;
  /** CUT rows (empty for csv and dae). */
  rows: CvRow[];
  hardware: CvHardwareRow[];
  /** Plain parts for csv. For cut and dae, parts exist only after material mapping. */
  parts: JobPart[];
  errors: string[];
  /** Present for a Collada file, before the material step. */
  collada?: ColladaModel;
}

export interface ImportSource {
  kind: ImportKind;
  parse(text: string): ImportOutcome;
}

const CVJ_MESSAGE = "A .cvj holds the parametric job, not the parts. Drop the Collada export (.dae) or a CUT file.";

export function createImportSource(kind: ImportKind, opts?: CutOptions & ColladaOptions): ImportSource {
  if (kind === "cut") {
    if (!opts) throw new Error("A CUT import needs units (in or mm).");
    return {
      kind,
      parse(text) {
        const r = parseCutFile(text, opts);
        return { kind, rows: r.rows, hardware: r.hardware, parts: [], errors: r.errors };
      },
    };
  }
  if (kind === "csv") {
    return {
      kind,
      parse(text) {
        const r = parseParts(text);
        return { kind, rows: [], hardware: [], parts: r.parts, errors: r.errors };
      },
    };
  }
  if (kind === "dae") {
    return {
      kind,
      parse(text) {
        const collada = importCollada(text, opts);
        return { kind, rows: [], hardware: [], parts: [], errors: collada.errors, collada };
      },
    };
  }
  if (kind === "custom") {
    return {
      kind,
      parse(text) {
        const r = parseCvCustomCsv(text);
        return { kind, rows: r.rows, hardware: r.hardware, parts: [], errors: r.errors };
      },
    };
  }
  return {
    kind,
    parse() {
      throw new Error(CVJ_MESSAGE);
    },
  };
}

/** Convenience for the review screen: parse then map in one call. */
export function importCut(text: string, opts: CutOptions, map: Record<string, SavedMapping>) {
  const parsed = parseCutFile(text, opts);
  return { parsed, converted: cvRowsToJobParts(parsed.rows, map) };
}
