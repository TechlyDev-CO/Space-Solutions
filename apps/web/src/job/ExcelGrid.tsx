import { useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { Material, Settings } from "@cabinet-studio/settings";
import {
  SHEET_BLOCKS,
  blankRows,
  commitMeasure,
  copyForExcel,
  emptySheetRow,
  formatMeasure,
  parseMeasure,
  partsFromRows,
  pasteSheet,
  rowsFromParts,
  type SheetBlockId,
  type SheetCellKind,
  type SheetRow,
} from "@cabinet-studio/shop";
import type { JobPart } from "@cabinet-studio/shop";
import type { JobDetails, PieceNote } from "../book";
import { usd } from "./money";

const SECTION: Record<SheetBlockId, string> = {
  H: "horizontals",
  V: "verticals",
  F: "doors",
  D: "drawers",
  C: "corners",
  N: "corners",
};

function pad(block: SheetBlockId, rows: SheetRow[]): SheetRow[] {
  const filled = rows.filter(rowUsed);
  return [...filled, ...Array.from({ length: blankRows(block, filled.length) }, emptySheetRow)];
}

function rowUsed(row: SheetRow): boolean {
  return Object.entries(row).some(([key, value]) => value && key !== "kind" && key !== "hinge");
}

function load(parts: JobPart[], details: JobDetails): Record<SheetBlockId, SheetRow[]> {
  const grouped = rowsFromParts(parts.map((part) => ({ part, note: details.pieces[part.id]?.sheet ?? null })));
  return {
    H: pad("H", grouped.H),
    V: pad("V", grouped.V),
    F: pad("F", grouped.F),
    D: pad("D", grouped.D),
    C: pad("C", grouped.C),
    N: pad("N", grouped.N),
  };
}

function shown(row: SheetRow, key: string, kind: SheetCellKind, units: Settings["units"]): string {
  const value = (row as unknown as Record<string, string | number | boolean | null>)[key];
  if (kind === "dim") return formatMeasure(typeof value === "number" ? value : null, units.display, units.fraction);
  if (kind === "int") return value ? String(value) : "";
  return value ? String(value) : "";
}

interface ExcelGridProps {
  parts: JobPart[];
  details: JobDetails;
  materials: Material[];
  units: Settings["units"];
  total: number | null;
  totalLabel: string;
  onParts: (parts: JobPart[]) => void;
  onDetails: (details: JobDetails) => void;
}

/** The Cabinet Quote Excel view: one calculator grid per part family, on the open quote. */
export function ExcelGrid({ parts, details, materials, units, total, totalLabel, onParts, onDetails }: ExcelGridProps) {
  const [rows, setRows] = useState(() => load(parts, details));
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  const colors = materials.flatMap((material) => material.colors.map((color) => ({
    value: `${material.id}:${color.id}`,
    label: `${material.name} — ${color.name}`,
  })));

  function publish(updates: Partial<Record<SheetBlockId, SheetRow[]>>) {
    const pieces: Record<string, PieceNote> = {};
    for (const [id, note] of Object.entries(details.pieces)) {
      if (!note.sheet || !updates[note.sheet.block]) pieces[id] = note;
    }
    const next = parts.filter((part) => {
      const block = details.pieces[part.id]?.sheet?.block;
      return !block || !updates[block];
    });
    for (const block of Object.keys(updates) as SheetBlockId[]) {
      for (const item of partsFromRows(block, updates[block] ?? [])) {
        const [materialId, colorId] = item.note.color.split(":");
        next.push(item.part);
        pieces[item.part.id] = {
          ...details.pieces[item.part.id],
          section: item.note.notes || SECTION[block],
          materialId: materialId || undefined,
          colorId: colorId || undefined,
          sheet: item.note,
        };
      }
    }
    onParts(next);
    onDetails({ ...details, pieces });
  }

  function write(block: SheetBlockId, index: number, key: string, kind: SheetCellKind, raw: string) {
    const next = rows[block].map((row) => ({ ...row }));
    const row = { ...next[index] } as Record<string, string | number | boolean | null>;
    if (kind === "chk") row[key] = raw === "1";
    else if (kind === "dim") {
      const parsed = raw.trim() ? parseMeasure(raw, units.display) : null;
      row[key] = parsed == null ? null : commitMeasure(parsed, units.display, units.fraction);
    }
    else if (kind === "int") {
      const qty = Number(raw);
      row[key] = raw.trim() && !Number.isNaN(qty) ? Math.max(0, Math.round(qty)) : 0;
    } else row[key] = raw;
    next[index] = row as unknown as SheetRow;
    const padded = pad(block, next);
    setRows({ ...rows, [block]: padded });
    publish({ [block]: padded });
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const cell = target.closest("[data-k]");
    const table = target.closest("table[data-block]");
    if (!(cell instanceof HTMLElement) || !(table instanceof HTMLElement)) return;
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text)) return;
    event.preventDefault();
    const block = table.dataset.block as SheetBlockId;
    const index = Number(cell.dataset.i);
    const key = cell.dataset.k ?? "";
    const pasted = pasteSheet(block, rows[block], index, key, text);
    const padded = pad(block, pasted.rows);
    const doorRows = pasted.doors.length ? pad("F", [...rows.F.filter(rowUsed), ...pasted.doors]) : null;
    setRows({ ...rows, [block]: padded, ...(doorRows ? { F: doorRows } : {}) });
    publish(doorRows ? { [block]: padded, F: doorRows } : { [block]: padded });
    setNotice(pasted.doors.length ? `Pasted ${pasted.doors.length} door row${pasted.doors.length === 1 ? "" : "s"} with the verticals.` : "Pasted into the grid.");
  }

  async function copy(block: SheetBlockId) {
    const text = copyForExcel(block, rows[block]);
    if (!text) {
      setNotice("Nothing to copy in these rows.");
      return;
    }
    await navigator.clipboard.writeText(`${text}\r\n`);
    setNotice("Copied. In your Excel, click the matching cell and paste.");
  }

  const counts = SHEET_BLOCKS.map((block) => ({
    title: block.title,
    qty: rows[block.id].reduce((sum, row) => sum + (block.id === "H"
      ? row.fixed_shelf + row.top + row.deck + row.hamper_deck + row.adj_shelf + row.shoe_shelf + row.nailer + row.toekick + row.nosing
      : block.id === "V" ? row.fl + row.fc + row.fr + row.wl + row.wc + row.wr + row.filler : row.qty), 0),
  }));

  return (
    <div className="flex flex-col gap-4" onPaste={onPaste}>
      <div className="flex flex-wrap gap-3">
        <ColorSelect label="Boxes" materials={materials} materialId={details.boxMaterialId} colorId={details.boxColorId} onChange={(materialId, colorId) => onDetails({ ...details, boxMaterialId: materialId, boxColorId: colorId })} />
        <ColorSelect label="Fronts" materials={materials} materialId={details.frontsSame ? details.boxMaterialId : details.frontMaterialId} colorId={details.frontsSame ? details.boxColorId : details.frontColorId} onChange={(materialId, colorId) => onDetails({ ...details, frontsSame: false, frontMaterialId: materialId, frontColorId: colorId })} />
      </div>
      <details className="text-[13px] text-mute">
        <summary className="cursor-pointer">How to type a size</summary>
        <p className="pt-1">2.24 becomes {units.display === "mm" ? "millimeters" : "2 1/4"}. Paste from Excel with Ctrl+V.</p>
      </details>
      {notice ? <p className="text-sm">{notice}</p> : null}
      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-4">
          {SHEET_BLOCKS.map((block) => (
            <section key={block.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">{block.title}</h3>
                <button type="button" className="min-h-11 rounded-full px-3 text-sm" onClick={() => void copy(block.id)}>Copy for Excel</button>
              </div>
              {block.note ? <p className="text-[13px] text-mute">{block.note}</p> : null}
              <div className="sheet-scroll">
                <table className="sheet" data-block={block.id}>
                  <thead>
                    <tr>
                      <th className="rn" />
                      {block.columns.map((column) => <th key={column.key}>{column.label}</th>)}
                      {block.prices.map(([key, label]) => <th key={key}>{label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows[block.id].map((row, index) => (
                      <tr key={`${block.id}-${index}`} className={picked.includes(`${block.id}:${index}`) ? "on" : undefined}>
                        <td className="rn" onClick={() => setPicked((current) => current.includes(`${block.id}:${index}`) ? current.filter((item) => item !== `${block.id}:${index}`) : [...current, `${block.id}:${index}`])}>{index + 1}</td>
                        {block.columns.map((column) => {
                          const id = `${block.id}:${index}:${column.key}`;
                          if (column.kind === "chk") {
                            return (
                              <td key={column.key} className="chk">
                                <input type="checkbox" aria-label={column.label} checked={!!row[column.key as "eng"]} onChange={(event) => write(block.id, index, column.key, column.kind, event.target.checked ? "1" : "")} />
                              </td>
                            );
                          }
                          if (column.kind === "color") {
                            return (
                              <td key={column.key}>
                                <select aria-label={column.label} value={row.color} data-k={column.key} data-i={index} onChange={(event) => write(block.id, index, column.key, column.kind, event.target.value)}>
                                  <option value="">Job color</option>
                                  {colors.map((color) => <option key={color.value} value={color.value}>{color.label}</option>)}
                                </select>
                              </td>
                            );
                          }
                          if (column.kind === "kind") {
                            return (
                              <td key={column.key}>
                                <select aria-label={column.label} value={row.kind} data-k={column.key} data-i={index} onChange={(event) => write(block.id, index, column.key, column.kind, event.target.value)}>
                                  <option value="door">Door</option>
                                  <option value="drawer_front">Drawer front</option>
                                  <option value="panel_4s">Panel / top</option>
                                </select>
                              </td>
                            );
                          }
                          return (
                            <td key={column.key} className={column.kind === "text" ? "txt" : "num"}>
                              <input
                                aria-label={column.label}
                                data-k={column.key}
                                data-i={index}
                                inputMode={column.kind === "text" ? "text" : "decimal"}
                                value={draft[id] ?? shown(row, column.key, column.kind, units)}
                                onChange={(event) => setDraft({ ...draft, [id]: event.target.value })}
                                onBlur={(event) => {
                                  write(block.id, index, column.key, column.kind, event.target.value);
                                  setDraft((current) => {
                                    const rest = { ...current };
                                    delete rest[id];
                                    return rest;
                                  });
                                }}
                                onKeyDown={(event) => move(event)}
                              />
                            </td>
                          );
                        })}
                        {block.prices.map(([key]) => <td key={key} className="price" />)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
        <aside className="rounded-card border border-edge bg-panel p-3">
          <h3 className="mb-2 font-semibold">Summary</h3>
          <table className="w-full text-left text-sm">
            <tbody>
              {counts.map((row) => (
                <tr key={row.title} className="border-b border-line">
                  <td className="py-1 tabular-nums">{row.qty || ""}</td>
                  <th className="py-1 font-medium" scope="row">{row.title}</th>
                </tr>
              ))}
              <tr>
                <td />
                <th className="py-1 font-semibold" scope="row">{totalLabel}</th>
                <td className="py-1 text-right font-semibold tabular-nums">{total == null ? "Price needed" : usd.format(total)}</td>
              </tr>
            </tbody>
          </table>
        </aside>
      </div>
      {picked.length ? (
        <button
          type="button"
          className="min-h-11 self-start rounded-full border border-edge px-4"
          onClick={() => {
            const next = { ...rows };
            const updates: Partial<Record<SheetBlockId, SheetRow[]>> = {};
            for (const block of SHEET_BLOCKS) {
              const drop = new Set(picked.filter((item) => item.startsWith(`${block.id}:`)).map((item) => Number(item.split(":")[1])));
              if (!drop.size) continue;
              const kept = pad(block.id, next[block.id].filter((_, index) => !drop.has(index)));
              next[block.id] = kept;
              updates[block.id] = kept;
            }
            setRows(next);
            setPicked([]);
            publish(updates);
          }}
        >
          Delete {picked.length} row{picked.length === 1 ? "" : "s"}
        </button>
      ) : null}
    </div>
  );
}

function ColorSelect({ label, materials, materialId, colorId, onChange }: { label: string; materials: Material[]; materialId: string; colorId: string; onChange: (materialId: string, colorId: string) => void }) {
  return (
    <label className="flex min-w-48 flex-col gap-1 text-sm">
      <span className="font-semibold">{label}</span>
      <select
        className="min-h-11 rounded-card border border-edge bg-panel px-2"
        value={`${materialId}:${colorId}`}
        aria-label={label}
        onChange={(event) => {
          const [nextMaterial, nextColor] = event.target.value.split(":");
          onChange(nextMaterial ?? "", nextColor ?? "");
        }}
      >
        {materials.flatMap((material) => material.colors.map((color) => (
          <option key={`${material.id}:${color.id}`} value={`${material.id}:${color.id}`}>{material.name} — {color.name}</option>
        )))}
      </select>
    </label>
  );
}

function move(event: KeyboardEvent<HTMLInputElement>) {
  const el = event.currentTarget;
  const cell = el.closest("td");
  const line = el.closest("tr");
  if (!cell || !line) return;
  const col = [...line.children].indexOf(cell);
  let target: Element | null = null;
  if (event.key === "Enter" || event.key === "ArrowDown") target = line.nextElementSibling?.children[col] ?? null;
  else if (event.key === "ArrowUp") target = line.previousElementSibling?.children[col] ?? null;
  else if (event.key === "ArrowRight" && el.selectionStart === el.value.length) target = cell.nextElementSibling;
  else if (event.key === "ArrowLeft" && el.selectionStart === 0) target = cell.previousElementSibling;
  const next = target instanceof HTMLElement ? target.querySelector("input, select") : null;
  if (next instanceof HTMLElement) {
    event.preventDefault();
    el.blur();
    next.focus();
  }
}
