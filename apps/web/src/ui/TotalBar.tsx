import type { ReactNode } from "react";
import { btnPrimary, btnQuiet } from "./cls";
import { PriceNeeded } from "./PriceNeeded";

interface TotalBarProps {
  /** Already formatted, e.g. "$1,284.50". */
  total: string;
  totalLabel?: string;
  /** Some prices are missing: the total leaves them out, never counts $0. */
  missingPrices?: number;
  backLabel?: string;
  onBack?: () => void;
  nextLabel: string;
  onNext?: () => void;
  nextDisabled?: boolean;
  children?: ReactNode;
  /** Sit in normal flow. The job screen pins this bar itself. */
  inline?: boolean;
}

/** Sticky bottom bar inside a job: Back, the live total, "Next: ...". */
export function TotalBar({ total, totalLabel = "Total", missingPrices = 0, backLabel = "Back", onBack, nextLabel, onNext, nextDisabled, children, inline = false }: TotalBarProps) {
  return (
    <div role="region" aria-label="Job total" className={`${inline ? "" : "sticky inset-x-0 bottom-0 z-20"} border-t border-line bg-panel/95 backdrop-blur`}>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
        {onBack && (
          <button type="button" className={btnQuiet} onClick={onBack}>
            {backLabel}
          </button>
        )}
        <div className="mr-auto flex flex-col leading-tight" aria-live="polite">
          <span className="text-[13px] text-mute">{totalLabel}</span>
          <span className="text-xl font-bold tabular-nums">{total}</span>
        </div>
        {missingPrices > 0 && <PriceNeeded>{missingPrices} left out</PriceNeeded>}
        {children}
        <button type="button" className={btnPrimary} onClick={onNext} disabled={nextDisabled}>
          {nextLabel}
        </button>
      </div>
    </div>
  );
}
