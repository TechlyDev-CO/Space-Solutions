import { useEffect, useId, useRef, useState, type FocusEvent } from "react";
import type { MaterialEstimate } from "@cabinet-studio/shop";
import { btnPrimary, btnQuiet, focusRing } from "../ui/cls";
import { usd } from "./money";
import { JOIST_URL, REFERENCE_MAX, cleanReference, copyToClipboard, joistLine, typedReference } from "./JoistLine";

interface JoistHandoffProps {
  projectName: string;
  estimate: MaterialEstimate;
  /** Joist estimate number, optional. The parent saves it with the job. */
  reference: string;
  onReference: (value: string) => void;
}

type FieldId = "name" | "description" | "quantity" | "rate";

const field = `w-full rounded-lg border border-edge bg-ply px-3 py-2 text-ink tabular-nums ${focusRing}`;

/** Manual handoff: one customer-facing line to type into a Joist estimate. Nothing is sent. */
export function JoistHandoff({ projectName, estimate, reference, onReference }: JoistHandoffProps) {
  const line = joistLine(projectName, estimate);
  const [copied, setCopied] = useState<FieldId | null>(null);
  const [selected, setSelected] = useState<FieldId | null>(null);
  const inputs = useRef<Partial<Record<FieldId, HTMLInputElement | HTMLTextAreaElement | null>>>({});
  const timer = useRef<number | undefined>(undefined);
  const referenceId = useId();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(id: FieldId, text: string) {
    window.clearTimeout(timer.current);
    if (await copyToClipboard(text)) {
      setSelected(null);
      setCopied(id);
      timer.current = window.setTimeout(() => setCopied(null), 2500);
      return;
    }
    // No clipboard access: select the text so Ctrl/Cmd+C finishes the job.
    setCopied(null);
    setSelected(id);
    const el = inputs.current[id];
    el?.focus();
    el?.select();
  }

  const rows: Array<{ id: FieldId; label: string; value: string; long?: boolean; primary?: boolean }> = line
    ? [
        { id: "name", label: "Item name", value: line.name },
        { id: "description", label: "Description", value: line.description, long: true },
        { id: "quantity", label: "Quantity", value: line.quantity },
        { id: "rate", label: "Rate", value: line.rate, primary: true },
      ]
    : [];

  return (
    <section aria-labelledby={`${referenceId}-title`} className="rounded-card border border-line bg-panel p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={`${referenceId}-title`} className="text-lg font-semibold">
            Joist estimate
          </h3>
          <p className="mt-1 max-w-prose text-sm text-mute">
            Copy the fields into a new or existing Joist estimate. Changes won’t sync automatically.
          </p>
        </div>
        <a
          className={`${btnQuiet} text-saw-ink`}
          href={JOIST_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open Joist
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>

      {line ? (
        <>
          <p className="mt-4 rounded-lg bg-saw-soft px-3 py-2 text-sm text-saw-ink">
            One line · quantity 1 · <strong className="tabular-nums">{usd.format(line.total)}</strong>
            {line.taxIncluded
              ? ". The rate already includes sales tax, so leave tax off this line in Joist."
              : "."}
          </p>
          <ul className="mt-3 grid gap-3">
            {rows.map((row) => {
              const inputId = `${referenceId}-${row.id}`;
              const common = {
                id: inputId,
                readOnly: true,
                value: row.value,
                className: field,
                onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.currentTarget.select(),
                "aria-describedby": selected === row.id ? `${referenceId}-fallback` : undefined,
              };
              return (
                <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[7rem_1fr_auto] sm:gap-3">
                  <label htmlFor={inputId} className="col-span-full pt-2 text-sm font-medium text-mute sm:col-span-1">
                    {row.label}
                  </label>
                  {row.long ? (
                    <textarea
                      {...common}
                      rows={2}
                      ref={(el) => {
                        inputs.current[row.id] = el;
                      }}
                    />
                  ) : (
                    <input
                      {...common}
                      type="text"
                      inputMode={row.id === "rate" ? "decimal" : undefined}
                      ref={(el) => {
                        inputs.current[row.id] = el;
                      }}
                    />
                  )}
                  <button
                    type="button"
                    className={`${row.primary ? btnPrimary : btnQuiet} sm:min-w-24`}
                    onClick={() => copy(row.id, row.value)}
                  >
                    {copied === row.id ? "Copied" : "Copy"}
                    <span className="sr-only"> {row.label.toLowerCase()}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p id={`${referenceId}-fallback`} role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-mute">
            {selected
              ? "Couldn't copy automatically. The text is selected. Use your device’s Copy command."
              : copied
                ? `${rows.find((r) => r.id === copied)?.label} copied.`
                : ""}
          </p>
        </>
      ) : (
        <p className="mt-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn" role="status">
          The price isn't final yet. Complete the project and rates to prepare a Joist line.
        </p>
      )}

      <div className="mt-4 grid gap-1 border-t border-line pt-4 sm:grid-cols-[7rem_1fr] sm:items-center sm:gap-3">
        <label htmlFor={referenceId} className="text-sm font-medium text-mute">
          Joist estimate #
          <span className="font-normal"> (optional)</span>
        </label>
        <div className="grid gap-1">
          <input
            id={referenceId}
            type="text"
            autoComplete="off"
            maxLength={REFERENCE_MAX}
            placeholder="e.g. 1042"
            value={reference}
            className={`${field} sm:max-w-xs`}
            onChange={(e) => onReference(typedReference(e.target.value))}
            onBlur={(e) => {
              const next = cleanReference(e.target.value);
              if (next !== reference) onReference(next);
            }}
          />
          <p className="text-[13px] text-mute">Use this number to search your projects.</p>
        </div>
      </div>
    </section>
  );
}
