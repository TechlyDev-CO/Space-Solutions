import { Fragment, useState } from "react";
import { sizes, two } from "./checklist";
import type { OpenCut } from "./SheetBoard";
import type { Guide } from "./useGuide";

/** Every size in the plan, with how many there are and the sheets they are on. */
export function PartsList({ guide: { plan }, onOpen }: { guide: Guide; onOpen: OpenCut }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { f, dim } = sizes(plan);
  const rows = new Map<string, { size: string; label: string; qty: number; turned: number; sheets: Map<number, number> }>();
  let pieces = 0;
  for (const [i, sheet] of plan.sheets.entries())
    for (const p of sheet.parts) {
      if (!rows.has(p.tag))
        rows.set(p.tag, { size: p.rot ? f(p.rect[3]) + " × " + f(p.rect[2]) : dim(p.rect), label: p.label, qty: 0, turned: 0, sheets: new Map() });
      const row = rows.get(p.tag)!;
      row.qty++;
      if (p.rot) row.turned++;
      row.sheets.set(i, (row.sheets.get(i) ?? 0) + 1);
      pieces++;
    }
  return (
    <div className="cut-guide">
      <section className="panel">
        <h3>
          {rows.size} sizes · {pieces} pieces
        </h3>
        <p className="muted">Original dimensions before rotation. Tap a code for its sheet numbers.</p>
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Length × width</th>
              <th>Qty</th>
              <th>90°</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].sort(([a], [b]) => (a < b ? -1 : 1)).map(([tag, row]) => (
              <Fragment key={tag}>
                <tr>
                  <td>
                    <button
                      type="button"
                      aria-expanded={open.has(tag)}
                      onClick={() => {
                        const next = new Set(open);
                        if (!next.delete(tag)) next.add(tag);
                        setOpen(next);
                      }}
                    >
                      {tag} {row.label}
                    </button>
                  </td>
                  <td>{row.size}</td>
                  <td>{row.qty}</td>
                  <td>{row.turned}</td>
                </tr>
                {open.has(tag) ? (
                  <tr>
                    <td colSpan={4}>
                      <div className="onSheets">
                        {[...row.sheets].map(([i, n]) => (
                          <button key={i} type="button" onClick={() => onOpen(i)}>
                            Sheet {two(i + 1)} × {n}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
