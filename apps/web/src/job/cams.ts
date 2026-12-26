import type { Settings } from "@cabinet-studio/settings";
import type { JobPart } from "@cabinet-studio/shop";
import type { JobDetails, PieceNote } from "../book";
import { pieceType } from "./piece-type";

export type CamRule = Settings["cams"];

export const MAX_CAMS = 99;

/** What the hardware line is called in the estimate. */
export const CAMS_LABEL = "Cams";

/** Cams on one piece of this type when nobody typed a number for it. */
export function camsByRule(type: string, rule: CamRule): number {
  if (!rule.types.some((item) => item === type)) return 0;
  return Math.min(MAX_CAMS, Math.max(0, Math.trunc(rule.perPiece)));
}

/** Cams on one of this piece. A number typed on the piece wins over the rule. */
export function camsOn(note: PieceNote | undefined, rule: CamRule): number {
  return note?.cams ?? camsByRule(pieceType(note), rule);
}

export function camTotal(parts: JobPart[], pieces: JobDetails["pieces"], rule: CamRule): number {
  return parts.reduce((sum, part) => sum + camsOn(pieces[part.id], rule) * part.qty, 0);
}
