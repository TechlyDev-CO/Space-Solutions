import { useMemo, useState, type ClipboardEvent, type ReactNode } from "react";
import {
  checkCommand,
  copyForExcel,
  emptySheetRow,
  parseClipTable,
  rowPieces,
  type SheetBlock,
  type SheetCellKind,
  type SheetRow,
} from "@cabinet-studio/shop";
import { btnQuiet } from "../ui/cls";
import { filled, pasteRows, saveRows, sheetValue, writeSheet } from "./calculator";
import { Cell, type CellProps } from "./GridCell";
import { materialChoices, plural, type Choice, type PieceContext, type PieceTable } from "./piece-table";

const KIND: Record<SheetCellKind, CellProps["column"]["kind"]> = {
  chk: "check",
  dim: "size",
  int: "count",
  color: "choice",
  kind: "choice",
  text: "text",
};
const FRONTS: Choice[] = [
  { value: "door", label: "Door" },
  { value: "drawer_front", label: "Drawer front" },
  { value: "panel_4s", label: "Panel / top" },
];

interface CalculatorGridProps {
  block: SheetBlock;
  table: PieceTable;
  /** This sheet's rows, read from the saved pieces. */
  rows: SheetRow[];
  context: PieceContext;
  save: (table: PieceTable) => void;
  /** Save with a message and a way back. */
  change: (table: PieceTable, text: string) => void;
  say: (text: string) => void;
  notice: ReactNode;
}

/** One sheet of the shop calculator: a row per size, a column per part. */
export function CalculatorGrid({ block, table, rows: saved, context, save, change, say, notice }: CalculatorGridProps) {
  // Rows that do not make a piece yet. Everything else is read from the saved pieces.
  const [loose, setLoose] = useState<SheetRow[]>([]);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const rows = useMemo(() => [...saved, ...loose, emptySheetRow()], [saved, loose]);
  const last = rows.length - 1;
  const choices = useMemo(() => ({ color: materialChoices(context.materials), kind: FRONTS }), [context.materials]);
  const chosen = [...picked].filter((index) => index < last);

  /** Loose rows after the rows from `index` were saved again. */
  function keep(index: number, count: number, next: SheetRow[]) {
    setLoose([...loose.filter((_, i) => i + saved.length < index || i + saved.length >= index + count), ...next]);
  }

  function commit(id: string, key: string, raw: string): string | undefined {
    const index = Number(id);
    const column = block.columns.find((item) => item.key === key)!;
    const next = writeSheet(rows[index], column, raw, context);
    if ("error" in next && typeof next.error === "string") return next.error;
    if (next === rows[index]) return;
    const result = saveRows(table, block.id, [next as SheetRow]);
    checkCommand("pieces.update", { sheet: block.id });
    if (result.removed) change(result, `Removed ${plural(result.removed, "piece")} from the list.`);
    else if (result.parts.length !== table.parts.length || rowChanged(index)) save(result);
    keep(index, 1, result.loose);
  }

  /** A loose row that is still loose changes nothing that is saved. */
  function rowChanged(index: number) {
    return Object.keys(rowPieces(rows[index])).length > 0;
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    const cell = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-key]") : null;
    const text = event.clipboardData.getData("text/plain");
    const cells = parseClipTable(text);
    if (!cell || (cells.length === 1 && cells[0].length === 1)) return;
    event.preventDefault();
    const index = Number(cell.dataset.row);
    const result = pasteRows(table, block.id, rows, index, cell.dataset.key!, text);
    cell.dispatchEvent(new CustomEvent("piece-reset"));
    keep(index, cells.length, result.loose);
    change(
      result,
      result.doors ? `Pasted, with ${plural(result.doors, "door row")} on the doors sheet.` : `Pasted ${plural(cells.length, "row")}.`,
    );
  }

  async function copy() {
    const list = chosen.length ? rows.filter((_, index) => picked.has(index)) : rows;
    const text = copyForExcel(block.id, list);
    if (!text) return say("Nothing to copy in these rows.");
    try {
      await navigator.clipboard.writeText(`${text}\r\n`);
      say("Copied in the calculator's column order. In your Excel, click the matching cell and paste.");
    } catch {
      say("This browser blocked copying.");
    }
  }

  function remove() {
    const ids = new Set(chosen.flatMap((index) => Object.values(rowPieces(rows[index])).map((part) => part.id)));
    checkCommand("pieces.remove", { count: ids.size });
    setLoose(loose.filter((_, i) => !picked.has(i + saved.length)));
    setPicked(new Set());
    if (!ids.size) return;
    change(
      {
        parts: table.parts.filter((part) => !ids.has(part.id)),
        pieces: Object.fromEntries(Object.entries(table.pieces).filter(([id]) => !ids.has(id))),
      },
      `Deleted ${plural(chosen.length, "row")}.`,
    );
  }

  return (
    <div onPaste={onPaste}>
      <div className="pg-bar">
        <p className="m-0 min-w-0 flex-1 basis-60 text-sm text-mute">
          {chosen.length ? (
            <strong className="text-ink">{plural(chosen.length, "row")} selected</strong>
          ) : (
            block.note || "One row per size."
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {chosen.length ? (
            <>
              <button type="button" className={btnQuiet} onClick={remove}>
                Delete
              </button>
              <button type="button" className={btnQuiet} onClick={() => setPicked(new Set())}>
                Clear selection
              </button>
            </>
          ) : null}
          <button type="button" className={btnQuiet} disabled={!rows.some(filled)} onClick={() => void copy()}>
            Copy for Excel
          </button>
        </div>
      </div>
      {notice}
      <div className="pg-scroll">
        <table className="pg-calc" style={{ minWidth: block.columns.reduce((sum, column) => sum + WIDTH[column.kind], 44) }}>
          <thead>
            <tr>
              <th className="pg-num" scope="col">
                #
              </th>
              {block.columns.map((column) => (
                <th key={column.key} scope="col" data-kind={column.kind} style={{ width: WIDTH[column.kind] }}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} data-on={picked.has(index) || undefined} data-new={index === last ? "" : undefined}>
                <th className="pg-num" scope="row">
                  {index < last ? (
                    <button
                      type="button"
                      aria-label={`Select row ${index + 1}`}
                      aria-pressed={picked.has(index)}
                      onClick={() => {
                        const next = new Set(picked);
                        if (!next.delete(index)) next.add(index);
                        setPicked(next);
                      }}
                    >
                      {index + 1}
                    </button>
                  ) : (
                    <span aria-hidden="true">+</span>
                  )}
                </th>
                {block.columns.map((column) => (
                  <td key={column.key} data-kind={column.kind}>
                    <Cell
                      id={String(index)}
                      row={index}
                      column={{ key: column.key, label: column.label, kind: KIND[column.kind] }}
                      name={index === last ? "new row" : `row ${index + 1}`}
                      value={column.key === "kind" ? row.kind || "door" : sheetValue(row, column, context)}
                      choices={column.kind === "color" || column.kind === "kind" ? choices[column.kind] : undefined}
                      commit={commit}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pg-hint">
        Type in the last row to add a size. Pieces are saved once the row has its sizes and a quantity, and they show on
        the All pieces sheet and in the list. Clear a quantity to remove that piece. Paste from your calculator with Ctrl+V.
        A size like 2.24 becomes {context.units.display === "mm" ? "millimeters" : "2 1/4"}.
      </p>
    </div>
  );
}

const WIDTH: Record<SheetCellKind, number> = { chk: 72, dim: 100, int: 100, color: 210, kind: 140, text: 180 };
