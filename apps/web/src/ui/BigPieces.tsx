import { useMemo, useState } from "react";
import type { CutSheet } from "@cabinet-studio/cutlist";
import { makePlan } from "../cutting/plan";
import type { SheetPlayerSheet } from "./SheetPlayer";

/** The pieces a sheet's long cuts leave, to size up and pick in the preview. */
export function useBigPieces(sheet: SheetPlayerSheet, kerf: number, fmt: (n: number) => string, goTo: (step: number) => void) {
  const [ref, setRef] = useState("");
  const pieces = useMemo(() => {
    if (sheet.cuts[0]?.kind !== "through") return [];
    try {
      const plan = makePlan({
        version: 1,
        title: "",
        metric: false,
        kerf,
        trim: sheet.trimIn,
        sheets: [sheet as unknown as CutSheet],
      });
      return plan.sheets[0].pieces.filter((piece) => piece.big);
    } catch {
      // The cut sequence is checked before it plays. Without one there is nothing to pick.
      return [];
    }
  }, [sheet, kerf]);
  const picked = pieces.find((piece) => piece.ref === ref);
  const size = (rect: number[]) => fmt(rect[2] / 100) + " × " + fmt(rect[3] / 100);

  const outline = picked && (
    <rect
      data-picked={picked.ref}
      x={picked.rect[1] / 100 + sheet.trimIn}
      y={picked.rect[0] / 100 + sheet.trimIn}
      width={picked.rect[2] / 100}
      height={picked.rect[3] / 100}
      fill="color-mix(in srgb, var(--saw) 16%, transparent)"
      stroke="var(--ink)"
      strokeWidth={0.7}
      pointerEvents="none"
    />
  );
  const list = pieces.length > 0 && (
    <div role="group" aria-label="Big pieces" className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
      <span className="text-sm font-medium">Big pieces</span>
      {pieces.map((piece) => (
        <button
          key={piece.ref}
          type="button"
          aria-pressed={piece === picked}
          className={`min-h-11 rounded-full border px-3 tabular-nums ${piece === picked ? "border-saw bg-saw-soft" : "border-edge bg-panel"}`}
          onClick={() => {
            setRef(piece === picked ? "" : piece.ref);
            if (piece !== picked) goTo(piece.made);
          }}
        >
          <strong>{piece.ref}</strong> · {size(piece.rect)}
        </button>
      ))}
      {picked && (
        <p className="m-0 w-full text-sm" aria-live="polite">
          Cut {picked.made} frees {picked.ref}. {picked.cuts.length} more {picked.cuts.length === 1 ? "cut makes" : "cuts make"}{" "}
          {picked.parts.length} finished {picked.parts.length === 1 ? "piece" : "pieces"}.
        </p>
      )}
    </div>
  );
  return { outline, list };
}
