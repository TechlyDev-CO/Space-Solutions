import { memo, useCallback, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import type { Material, Settings } from "@cabinet-studio/settings";
import { checkCommand, parseClipTable, type JobPart } from "@cabinet-studio/shop";
import type { JobDetails } from "../book";
import { btnQuiet } from "../ui/cls";
import {
  DEFAULT_NAME,
  PIECE_COLUMNS,
  SECTION_CHOICES,
  cellValue,
  copyCells,
  draftToPiece,
  duplicateRows,
  materialChoices,
  newDraft,
  pasteCells,
  removeRows,
  writeCell,
  type Choice,
  type DraftRow,
  type PieceColumn,
  type PieceKey,
  type PieceTable,
} from "./piece-table";
import "./excel-grid.css";

interface ExcelGridProps {
  parts: JobPart[];
  details: JobDetails;
  materials: Material[];
  units: Settings["units"];
  onParts: (parts: JobPart[]) => void;
  onDetails: (details: JobDetails) => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The job's pieces as a spreadsheet: one row per saved piece and a blank row to add the next one. */
export function ExcelGrid({ parts, details, materials, units, onParts, onDetails }: ExcelGridProps) {
  const [draft, setDraft] = useState<DraftRow>(() => newDraft());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  // One step back, offered only while nothing else has touched the pieces since.
  const [undo, setUndo] = useState<{ before: PieceTable; after: PieceTable } | null>(null);
  const lastPicked = useRef(-1);

  const table = useMemo<PieceTable>(() => ({ parts, pieces: details.pieces }), [parts, details.pieces]);
  const context = useMemo(() => ({ units, materials }), [units, materials]);
  const live = useRef({ table, context, details, draft, onParts, onDetails });
  live.current = { table, context, details, draft, onParts, onDetails };

  const chosen = useMemo(() => new Set(parts.filter((part) => picked.has(part.id)).map((part) => part.id)), [parts, picked]);
  const canUndo = undo !== null && undo.after.parts === parts && undo.after.pieces === details.pieces;
  const choices = useMemo<Partial<Record<PieceKey, Choice[]>>>(
    () => ({ section: SECTION_CHOICES, material: materialChoices(materials) }),
    [materials],
  );

  const save = useCallback((next: PieceTable) => {
    const { table: now, details: current, onParts: saveParts, onDetails: saveDetails } = live.current;
    if (next.parts !== now.parts) saveParts(next.parts);
    if (next.pieces !== now.pieces) saveDetails({ ...current, pieces: next.pieces });
  }, []);

  const say = (text: string, list: string[] = []) => {
    setNotice(text);
    setProblems(list);
  };

  /** Returns what is wrong with the value, or nothing once it is saved. */
  const commit = useCallback(
    (id: string, key: PieceKey, raw: string): string | undefined => {
      const { table: now, context: how, draft: blank } = live.current;
      if (id === blank.id) {
        const next = { id, cells: { ...blank.cells, [key]: raw } };
        const probe = writeCell(
          { id, label: "", lengthIn: 0, widthIn: 0, qty: 1, grain: false, bandLong: 0, bandShort: 0 },
          undefined,
          key,
          raw,
          how,
        );
        if (raw.trim() && "error" in probe) return probe.error;
        const made = draftToPiece(next, how);
        if (!made || "error" in made) {
          setDraft(next);
          return;
        }
        checkCommand("pieces.add", made.part as unknown as Record<string, unknown>);
        save({ parts: [...now.parts, made.part], pieces: { ...now.pieces, [id]: made.note } });
        setDraft(newDraft());
        return;
      }
      const part = now.parts.find((item) => item.id === id);
      if (!part) return;
      const note = now.pieces[id];
      const written = writeCell(part, note, key, raw, how);
      if ("error" in written) return written.error;
      checkCommand("pieces.update", { partId: id });
      const noteChanged = key === "section" || key === "material";
      save({
        parts: written.part === part ? now.parts : now.parts.map((item) => (item.id === id ? written.part : item)),
        pieces: noteChanged && written.note !== note ? { ...now.pieces, [id]: written.note } : now.pieces,
      });
    },
    [save],
  );

  const pick = useCallback((index: number, range: boolean) => {
    const rows = live.current.table.parts;
    const from = range && lastPicked.current >= 0 ? lastPicked.current : index;
    lastPicked.current = index;
    setPicked((current) => {
      const next = new Set(current);
      if (range) for (let i = Math.min(from, index); i <= Math.max(from, index); i += 1) next.add(rows[i].id);
      else if (!next.delete(rows[index].id)) next.add(rows[index].id);
      return next;
    });
  }, []);

  function change(next: PieceTable, text: string, list: string[] = []) {
    setUndo({ before: table, after: { parts: next.parts, pieces: next.pieces } });
    save(next);
    say(text, list);
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    const cell = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-key]") : null;
    if (!cell) return;
    const text = event.clipboardData.getData("text/plain");
    const cells = parseClipTable(text);
    // One value is an ordinary paste into the box.
    if (cells.length === 1 && cells[0].length === 1) return;
    event.preventDefault();
    const result = pasteCells(table, Number(cell.dataset.row), cell.dataset.key as PieceKey, text, context);
    const done = [result.changed && `${plural(result.changed, "row")} changed`, result.added && `${plural(result.added, "row")} added`]
      .filter(Boolean)
      .join(", ");
    if (!result.added && !result.changed) return say(result.problems.length ? "Nothing was pasted." : "Those values are already here.", result.problems);
    // Drop what the box was holding, so leaving it does not type over the pasted value.
    cell.dispatchEvent(new CustomEvent("piece-reset"));
    change(result, `Pasted. ${done}.`, result.problems);
  }

  function onCopy(event: ClipboardEvent<HTMLDivElement>) {
    if (!chosen.size || event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", copyCells(table, chosen, context));
    say(`Copied ${plural(chosen.size, "row")}.`);
  }

  async function copy() {
    const ids = chosen.size ? chosen : new Set(parts.map((part) => part.id));
    try {
      await navigator.clipboard.writeText(copyCells(table, ids, context));
      say(`Copied ${plural(ids.size, "row")} with headings. Paste into Excel.`);
    } catch {
      say("This browser blocked copying. Select rows and press Ctrl+C.");
    }
  }

  const pieces = parts.reduce((sum, part) => sum + part.qty, 0);
  const all = parts.length > 0 && chosen.size === parts.length;
  const unit = units.display === "mm" ? "mm" : "in";

  return (
    <section className="piece-grid" aria-label="Pieces spreadsheet" onPaste={onPaste} onCopy={onCopy}>
      <div className="pg-bar">
        <p className="m-0 text-sm text-mute" aria-live="polite">
          {chosen.size ? (
            <strong className="text-ink">{plural(chosen.size, "row")} selected</strong>
          ) : (
            <>
              <strong className="text-ink">{plural(parts.length, "row")}</strong> · {plural(pieces, "piece")}
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {chosen.size ? (
            <>
              <button
                type="button"
                className={btnQuiet}
                onClick={() => change(duplicateRows(table, chosen), `Duplicated ${plural(chosen.size, "row")}.`)}
              >
                Duplicate
              </button>
              <button
                type="button"
                className={btnQuiet}
                onClick={() => {
                  checkCommand("pieces.remove", { count: chosen.size });
                  change(removeRows(table, chosen), `Deleted ${plural(chosen.size, "row")}.`);
                  setPicked(new Set());
                }}
              >
                Delete
              </button>
              <button type="button" className={btnQuiet} onClick={() => setPicked(new Set())}>
                Clear selection
              </button>
            </>
          ) : null}
          <button type="button" className={btnQuiet} disabled={!parts.length} onClick={() => void copy()}>
            {chosen.size ? "Copy" : "Copy all for Excel"}
          </button>
        </div>
      </div>
      {notice ? (
        <div role="status" className="pg-notice">
          <span>{notice}</span>
          {canUndo ? (
            <button
              type="button"
              className="min-h-11 rounded-full px-3 font-semibold text-saw-ink underline underline-offset-4"
              onClick={() => {
                save(undo.before);
                setUndo(null);
                say("Undone.");
              }}
            >
              Undo
            </button>
          ) : null}
          {problems.length ? (
            <ul className="m-0 w-full list-none p-0 text-warn">
              {problems.slice(0, 5).map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
              {problems.length > 5 ? <li>And {problems.length - 5} more.</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
      <div className="pg-scroll">
        <table>
          <thead>
            <tr>
              <th className="pg-num" scope="col">
                <button
                  type="button"
                  aria-label={all ? "Clear selection of all rows" : "Select all rows"}
                  aria-pressed={all}
                  disabled={!parts.length}
                  onClick={() => setPicked(all ? new Set() : new Set(parts.map((part) => part.id)))}
                >
                  #
                </button>
              </th>
              {PIECE_COLUMNS.map((column) => (
                <th key={column.key} scope="col" data-col={column.key}>
                  {column.label}
                  {column.kind === "size" ? <small> {unit}</small> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...parts, null].map((part, index) => (
              <Row
                key={part?.id ?? draft.id}
                id={part?.id ?? draft.id}
                index={index}
                part={part}
                note={part ? details.pieces[part.id] : undefined}
                draft={part ? undefined : draft}
                on={!!part && chosen.has(part.id)}
                context={context}
                choices={choices}
                commit={commit}
                pick={pick}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="pg-hint">
        Type in the last row to add a piece. It is saved once it has a length and a width. Enter moves down, Tab moves
        right. Copy cells in Excel and paste them on any cell here. Tap a row number to select it.
      </p>
    </section>
  );
}

interface RowProps {
  id: string;
  index: number;
  part: JobPart | null;
  note: JobDetails["pieces"][string] | undefined;
  draft: DraftRow | undefined;
  on: boolean;
  context: { units: Settings["units"]; materials: Material[] };
  choices: Partial<Record<PieceKey, Choice[]>>;
  commit: (id: string, key: PieceKey, raw: string) => string | undefined;
  pick: (index: number, range: boolean) => void;
}

const Row = memo(function Row({ id, index, part, note, draft, on, context, choices, commit, pick }: RowProps) {
  const name = part ? part.label : "new piece";
  return (
    <tr data-on={on || undefined} data-new={part ? undefined : ""}>
      <th className="pg-num" scope="row">
        {part ? (
          <button
            type="button"
            aria-label={`Select row ${index + 1}, ${name}`}
            aria-pressed={on}
            onClick={(event) => pick(index, event.shiftKey)}
          >
            {index + 1}
          </button>
        ) : (
          <span aria-hidden="true">+</span>
        )}
      </th>
      {PIECE_COLUMNS.map((column) => {
        const value = part ? cellValue(part, note, column.key, context) : (draft?.cells[column.key] ?? "");
        return (
          <td key={column.key} data-col={column.key}>
            <Cell
              id={id}
              row={index}
              column={column}
              name={name}
              value={value}
              placeholder={part ? undefined : placeholder(column.key, draft?.cells.section)}
              choices={choices[column.key]}
              commit={commit}
            />
          </td>
        );
      })}
    </tr>
  );
});

function placeholder(key: PieceKey, section = "other"): string | undefined {
  if (key === "label") return `Add a ${(DEFAULT_NAME[section] ?? "piece").toLowerCase()}`;
  if (key === "qty") return "1";
  if (key === "bandLong" || key === "bandShort") return "0";
}

interface CellProps {
  id: string;
  row: number;
  column: PieceColumn;
  name: string;
  value: string;
  placeholder?: string;
  choices?: Choice[];
  commit: RowProps["commit"];
}

const Cell = memo(function Cell({ id, row, column, name, value, placeholder, choices, commit }: CellProps) {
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
