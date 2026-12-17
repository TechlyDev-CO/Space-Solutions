export type CutMode = "panel_saw" | "cnc" | "subcontract";

export interface CutPart {
  id: string;
  label: string;
  lengthIn: number;
  widthIn: number;
  qty: number;
  /** When true, the part cannot rotate. */
  grain?: boolean;
}

export interface CutStock {
  lengthIn: number;
  widthIn: number;
  /** How many sheets may be opened. */
  quantity: number | "unlimited";
  cost: number | null;
}

export interface CutRequest {
  parts: CutPart[];
  stock: CutStock;
  kerfIn: number;
  trimIn: number;
  mode: CutMode;
  /** When true, no part may rotate. */
  grain?: boolean;
}

export interface Placement {
  id: string;
  label: string;
  xIn: number;
  yIn: number;
  lengthIn: number;
  widthIn: number;
  rotated: boolean;
}

export interface CutStep {
  sheet: number;
  kind: "through" | "part";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}

export interface CutSheet {
  index: number;
  lengthIn: number;
  widthIn: number;
  placements: Placement[];
  cuts: CutStep[];
  partSqIn: number;
  offcutSqIn: number;
}

export interface CutResult {
  mode: CutMode;
  sheets: CutSheet[];
  /** Sheets the search would buy. Subcontract keeps this and draws no layout. */
  sheetCount: number;
  cutCount: number;
  cutLengthIn: number;
  largestOffcutSqIn: number;
  unplaced: Array<{ id: string; label: string; lengthIn: number; widthIn: number; reason: string }>;
  estimateOnly: boolean;
}
