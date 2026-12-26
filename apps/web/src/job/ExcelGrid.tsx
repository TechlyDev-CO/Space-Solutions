import { memo, useCallback, useMemo, useRef, useState, type ClipboardEvent } from "react";
import type { Material, Settings } from "@cabinet-studio/settings";
import { SHEET_BLOCKS, checkCommand, parseClipTable, type JobPart, type SheetBlockId } from "@cabinet-studio/shop";
import type { JobDetails } from "../book";
import { camsByRule, type CamRule } from "./cams";
import { btnQuiet } from "../ui/cls";
import { CalculatorGrid } from "./CalculatorGrid";
import { calculatorRows, countOf } from "./calculator";
import { Cell } from "./GridCell";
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
  plural,
  removeRows,
  setSection,
  writeCell,
  type Choice,
  type DraftRow,
  type PieceContext,
  type PieceKey,
  type PieceTable,
} from "./piece-table";
import "./excel-grid.css";

interface ExcelGridProps {
  parts: JobPart[];
  details: JobDetails;
  materials: Material[];
  units: Settings["units"];
  cams: CamRule;
  onParts: (parts: JobPart[]) => void;
  onDetails: (details: JobDetails) => void;
}

const SHEETS: { id: "all" | SheetBlockId; label: string }[] = [
  { id: "all", label: "All pieces" },
  { id: "H", label: "Horizontals" },
  { id: "V", label: "Verticals" },
  { id: "F", label: "Doors, fronts and tops" },
  { id: "D", label: "Drawer boxes" },
  { id: "C", label: "Corner shelves" },
  { id: "N", label: "Corner nailers" },
];

/**
 * The job's pieces as a workbook. The first sheet has one row per saved piece and a blank row to add the next one.
 * The others are the shop calculator's sheets. All of them read and write the same saved pieces.
 */
export function ExcelGrid({ parts, details, materials, units, cams, onParts, onDetails }: ExcelGridProps) {
  const [draft, setDraft] = useState<DraftRow>(() => newDraft());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  // One step back, offered only while nothing else has touched the pieces since.
  const [undo, setUndo] = useState<{ before: PieceTable; after: PieceTable } | null>(null);
  const lastPicked = useRef(-1);
  const [sheet, setSheet] = useState<"all" | SheetBlockId>("all");

  const table = useMemo<PieceTable>(() => ({ parts, pieces: details.pieces }), [parts, details.pieces]);
  const context = useMemo(() => ({ units, materials, cams }), [units, materials, cams]);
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
    (id: string, field: string, raw: string): string | undefined => {
      const key = field as PieceKey;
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
      // A piece with no note stays without one until its type, material or cams are set.
      const noteChanged = !!note || key === "section" || key === "material" || key === "cams";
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

  const rows = useMemo(() => calculatorRows(table), [table]);
  const block = SHEET_BLOCKS.find((item) => item.id === sheet);
  const pieces = parts.reduce((sum, part) => sum + part.qty, 0);
  const all = parts.length > 0 && chosen.size === parts.length;
  const unit = units.display === "mm" ? "mm" : "in";

  const message = notice ? (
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
      ) : null;

  return (
    <section className="piece-grid" aria-label="Pieces spreadsheet">
      <div className="pg-colors">
        <JobMaterial
          label="Boxes"
          materials={materials}
          value={`${details.boxMaterialId}:${details.boxColorId}`}
          onChange={(boxMaterialId, boxColorId) => onDetails({ ...details, boxMaterialId, boxColorId })}
        />
        <JobMaterial
          label="Fronts"
          materials={materials}
          value={
            details.frontsSame
              ? `${details.boxMaterialId}:${details.boxColorId}`
              : `${details.frontMaterialId}:${details.frontColorId}`
          }
          onChange={(frontMaterialId, frontColorId) =>
            onDetails({ ...details, frontsSame: false, frontMaterialId, frontColorId })
          }
        />
      </div>
      <div className="pg-tabs" role="tablist" aria-label="Sheets">
        {SHEETS.map(({ id, label }) => {
          const count = id === "all" ? pieces : countOf(id, rows[id]);
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={sheet === id}
              onClick={() => {
                setSheet(id);
                setPicked(new Set());
                say("");
              }}
            >
              {label}
              {count ? <small> {count}</small> : null}
            </button>
          );
        })}
      </div>
      {block ? (
        <CalculatorGrid
          key={block.id}
          block={block}
          table={table}
          rows={rows[block.id]}
          context={context}
          save={save}
          change={change}
          say={say}
          notice={message}
        />
      ) : (
      <div onPaste={onPaste} onCopy={onCopy}>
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
              <select
                className="studio-input"
                aria-label="Set type of selected rows"
                value=""
                onChange={(event) => {
                  const { value } = event.target;
                  const label = SECTION_CHOICES.find((choice) => choice.value === value)?.label;
                  change(setSection(table, chosen, value), `${plural(chosen.size, "row")} set to ${label}.`);
                }}
              >
                <option value="" disabled>
                  Set type…
                </option>
                {SECTION_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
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
      {message}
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
        right. Copy cells in Excel and paste them on any cell here. Tap a row number to select it. A size like 2.24 becomes{" "}
        {unit === "mm" ? "millimeters" : "2 1/4"}.
        Cams follow the rule under Hardware until you type a number. Clear the cell to follow the rule again.
      </p>
      </div>
      )}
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
  context: PieceContext;
  choices: Partial<Record<PieceKey, Choice[]>>;
  commit: (id: string, key: string, raw: string) => string | undefined;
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
              placeholder={part ? undefined : placeholder(column.key, context.cams, draft?.cells.section)}
              byRule={column.key === "cams" && note?.cams === undefined}
              choices={choices[column.key]}
              commit={commit}
            />
          </td>
        );
      })}
    </tr>
  );
});

function placeholder(key: PieceKey, cams: CamRule, section = "other"): string | undefined {
  if (key === "label") return `Add a ${(DEFAULT_NAME[section] ?? "piece").toLowerCase()}`;
  if (key === "qty") return "1";
  if (key === "cams") return String(camsByRule(section, cams));
  if (key === "bandLong" || key === "bandShort") return "0";
}

function JobMaterial({
  label,
  materials,
  value,
  onChange,
}: {
  label: string;
  materials: Material[];
  value: string;
  onChange: (materialId: string, colorId: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium sm:max-w-72">
      {label}
      <select
        className="studio-input"
        value={value}
        onChange={(event) => {
          const [materialId, colorId] = event.target.value.split(":");
          onChange(materialId, colorId);
        }}
      >
        {materialChoices(materials)
          .filter((choice) => choice.value)
          .map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
      </select>
    </label>
  );
}
