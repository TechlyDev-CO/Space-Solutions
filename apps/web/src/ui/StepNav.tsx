import type { ReactNode } from "react";
import { cn } from "cn";
import { CheckIcon } from "../lib/icons";
import { focusRing } from "./cls";

export interface Step {
  id: string;
  label: string;
  icon?: ReactNode;
}

interface StepNavProps {
  steps: Step[];
  /** id of the current step. Steps before it are done. */
  current: string;
  onSelect?: (id: string) => void;
  label?: string;
}

/** Numbered steps. Done steps show a check, the current step is saw-orange. */
export function StepNav({ steps, current, onSelect, label = "Steps" }: StepNavProps) {
  const at = steps.findIndex((s) => s.id === current);
  return (
    <nav aria-label={label}>
      <ol className="m-0 flex list-none flex-wrap gap-2 p-0">
        {steps.map((s, i) => {
          const done = i < at;
          const isCurrent = i === at;
          const body = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 place-items-center rounded-full text-[13px] font-bold",
                  isCurrent ? "bg-saw text-white" : done ? "bg-good text-bg" : "bg-ply2 text-mute",
                )}
              >
                {done ? <CheckIcon className="size-3.5" /> : (s.icon ?? i + 1)}
              </span>
              <span>{s.label}</span>
              {done && <span className="sr-only">(done)</span>}
            </>
          );
          const cls = cn(
            "inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-[15px] font-medium",
            isCurrent ? "border-saw bg-saw-soft text-ink" : "border-edge bg-panel text-mute",
            done && "text-ink",
          );
          return (
            <li key={s.id}>
              {onSelect ? (
                <button type="button" className={cn(cls, focusRing)} aria-current={isCurrent ? "step" : undefined} onClick={() => onSelect(s.id)}>
                  {body}
                </button>
              ) : (
                <span className={cls} aria-current={isCurrent ? "step" : undefined}>{body}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
