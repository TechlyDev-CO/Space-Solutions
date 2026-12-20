import type { JobPart } from "@cabinet-studio/shop";
import type { Snapshot } from "./plan";

/**
 * The panels of a cut plan made elsewhere, as project pieces, so the cut list can be generated from them.
 * Identical panels (same name and size) become one piece with a quantity. A turned panel gets its size back.
 * Grain and edge banding are not in a plan: they start off and must be checked.
 */
export function piecesFromPlan(plan: Snapshot): JobPart[] {
  const pieces = new Map<string, JobPart>();
  for (const sheet of plan.sheets) {
    for (const panel of sheet.placements) {
      const [lengthIn, widthIn] = panel.rotated ? [panel.widthIn, panel.lengthIn] : [panel.lengthIn, panel.widthIn];
      if (!(lengthIn > 0 && widthIn > 0)) continue;
      const label = panel.label.trim() || "Panel";
      const key = [label, lengthIn, widthIn].join("|");
      const piece = pieces.get(key);
      if (piece) piece.qty += 1;
      else pieces.set(key, { id: `p-${crypto.randomUUID()}`, label, lengthIn, widthIn, qty: 1, grain: false, bandLong: 0, bandShort: 0 });
    }
  }
  return [...pieces.values()];
}
