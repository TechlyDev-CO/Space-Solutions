import { memo, useCallback, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import type { Choice } from "./piece-table";

/** One box of a spreadsheet. It holds what is being typed and saves it on the way out. */
export interface CellProps {
  id: string;
  row: number;
  column: { key: string; label: string; kind: "text" | "size" | "count" | "choice" | "check" };
  name: string;
  value: string;
  placeholder?: string;
  /** The value comes from the cam rule, not from this piece. */
  byRule?: boolean;
  choices?: Choice[];
  /** Returns what is wrong with the value, or nothing once it is saved. */
  commit: (id: string, key: string, raw: string) => string | undefined;
}

export const Cell = memo(function Cell({ id, row, column, name, value, placeholder, byRule, choices, commit }: CellProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState("");
  const reset = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const clear = () => {
      setTyped(null);
      setError("");
    };
    node.addEventListener("piece-reset", clear);
    return () => node.removeEventListener("piece-reset", clear);
  }, []);
  const common = { "data-key": column.key, "data-row": row, "aria-label": `${column.label}, ${name}`, onKeyDown: move };

  if (column.kind === "check")
    return (
      <label className="pg-check">
        <input
          {...common}
          type="checkbox"
          checked={value === "yes"}
          onChange={(event) => commit(id, column.key, event.target.checked ? "yes" : "")}
        />
      </label>
    );

  if (choices) {
    const listed = choices.some((choice) => choice.value === value);
    return (
      <select {...common} value={value} onChange={(event) => commit(id, column.key, event.target.value)}>
        {!listed ? <option value={value}>{value || "Type"}</option> : null}
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <>
      <input
        {...common}
        ref={reset}
        inputMode={column.kind === "text" ? "text" : column.kind === "count" ? "numeric" : "text"}
        autoComplete="off"
        placeholder={placeholder}
        data-rule={byRule || undefined}
        value={typed ?? value}
        title={error || (column.kind === "text" ? value : undefined)}
        aria-invalid={error ? true : undefined}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => {
          if (typed === null) return;
          const wrong = typed === value ? undefined : commit(id, column.key, typed);
          setError(wrong ?? "");
          if (!wrong) setTyped(null);
        }}
      />
      {error ? (
        <span role="alert" className="pg-error">
          {error}
        </span>
      ) : null}
    </>
  );
});

/** Spreadsheet keys. Left and right leave a cell only from its edge, or when all of it is selected. */
function move(event: KeyboardEvent<HTMLInputElement | HTMLSelectElement>) {
  const el = event.currentTarget;
  const td = el.closest("td");
  const tr = el.closest("tr");
  if (!td || !tr || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const { key } = event;
  if (key === "Escape") {
    el.dispatchEvent(new CustomEvent("piece-reset"));
    return;
  }
  const text = el instanceof HTMLInputElement && el.type !== "checkbox" ? el : null;
  const whole = !text || (text.selectionStart === 0 && text.selectionEnd === text.value.length);
  const list = el instanceof HTMLSelectElement;
  let to: [number, number] | null = null;
  if (key === "Enter") to = [event.shiftKey ? -1 : 1, 0];
  else if (list) return;
  else if (key === "ArrowDown") to = [1, 0];
  else if (key === "ArrowUp") to = [-1, 0];
  else if (key === "ArrowRight" && (whole || text?.selectionStart === text?.value.length)) to = [0, 1];
  else if (key === "ArrowLeft" && (whole || text?.selectionEnd === 0)) to = [0, -1];
  if (!to) return;
  event.preventDefault();
  const adding = tr.hasAttribute("data-new");
  // Leaving the cell saves it. Render that now, because a finished blank row puts a new one below.
  flushSync(() => el.blur());
  if (el.getAttribute("aria-invalid")) return el.focus();
  const line = to[0] === 0 ? tr : to[0] > 0 ? tr.nextElementSibling : tr.previousElementSibling;
  const col = [...tr.children].indexOf(td) + to[1];
  // Enter on a row that was just added starts the next one from its name.
  const target = key === "Enter" && adding && line?.hasAttribute("data-new") ? line.children[1] : line?.children[col];
  const next = target?.querySelector<HTMLElement>("input, select") ?? el;
  next.focus();
  next.scrollIntoView({ block: "nearest", inline: "nearest" });
}
