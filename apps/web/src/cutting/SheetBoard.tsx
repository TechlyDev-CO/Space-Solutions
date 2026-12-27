import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import ArrowRight from "lucide-react/icons/arrow-right";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import Maximize from "lucide-react/icons/maximize-2";
import Undo from "lucide-react/icons/undo-2";
import { sizes, stockOf, two } from "./checklist";
import { BigMap, PieceMap, type MapActions } from "./SheetMap";
import type { Guide } from "./useGuide";

type Show = "pieces" | "big";
/** Go to a cut in the guide. */
export type OpenCut = Guide["go"];

/** Every sheet at once, with its pieces, sizes, cuts and checks. */
export function SheetBoard({ guide, onOpen: go }: { guide: Guide; onOpen: OpenCut }) {
  const { plan, work } = guide;
  const [show, setShow] = useState<Show>("pieces");
  const [lines, setLines] = useState<Record<number, number>>({});
  const [bigs, setBigs] = useState<Record<number, string>>({});
  const [zoom, setZoom] = useState<number>();
  const [toast, setToast] = useState<{ sheet: number; step: number; done: boolean }>();
  const cards = useRef<HTMLDivElement>(null);
  const big = show === "big";
  const next = work.nextJob(guide.sheet);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(undefined), 4200);
    return () => clearTimeout(id);
  }, [toast]);

  const onOpen: OpenCut = (...to) => {
    setZoom(undefined);
    go(...to);
  };
  const mark = (sheet: number, step: number, done: boolean) => {
    guide.mark(sheet, step, done);
    setToast({ sheet, step, done });
  };
  // Mobile browsers can hand a tap on a narrow line to the piece beside it. Remember what was under the finger.
  const touched = useRef<Element | null>(null);
  const onTouchStart = ({ touches }: TouchEvent) => {
    const touch = touches[0];
    touched.current =
      touches.length === 1 ? (document.elementFromPoint(touch.clientX, touch.clientY)?.closest("[data-line]") ?? null) : null;
  };
  const measure = (sheet: number, step: number) => {
    touched.current = null;
    setLines((all) => ({ ...all, [sheet]: step }));
  };
  const actions: MapActions = {
    onLine: measure,
    onPart(sheet, step, panel) {
      const line = touched.current;
      touched.current = null;
      if (line?.isConnected) measure(sheet, Number(line.getAttribute("data-line")));
      else onOpen(sheet, step, { panel });
    },
    onBig: (sheet, ref) => setBigs((all) => ({ ...all, [sheet]: all[sheet] === ref ? "" : ref })),
  };
  const map = (i: number) =>
    big ? <BigMap guide={guide} i={i} picked={bigs[i]} actions={actions} /> : <PieceMap guide={guide} i={i} line={lines[i]} actions={actions} />;
  const readout = (i: number) =>
    big ? (
      <BigList guide={guide} i={i} open={bigs[i]} onPick={actions.onBig} onOpen={onOpen} />
    ) : (
      <div className="lineReadout" aria-live="polite">
        {lines[i] === undefined ? null : <LineInfo guide={guide} i={i} j={lines[i]} onOpen={onOpen} />}
      </div>
    );

  return (
    <div className="cut-guide" onTouchStart={onTouchStart} onTouchCancel={() => (touched.current = null)}>
      <div className="bar">
        <div className="tally">
          <span className="overall" aria-live="polite">
            {work.done.size} of {work.total} cuts done
          </span>
          <progress aria-label="Cuts done" max={work.total} value={work.done.size} />
        </div>
        <div className="views" role="group" aria-label="Show on each sheet">
          <button type="button" aria-pressed={!big} onClick={() => setShow("pieces")}>
            Finished pieces
          </button>
          <button type="button" aria-pressed={big} onClick={() => setShow("big")}>
            Big cuts
          </button>
        </div>
        {next ? (
          <button type="button" onClick={() => onOpen(...next)}>
            {work.done.size ? "Next ready" : "Start cutting"}
            <ArrowRight aria-hidden="true" />
          </button>
        ) : (
          <strong className="allCut">
            <Check aria-hidden="true" />
            All cuts done
          </strong>
        )}
      </div>
      <div className="mapKey">
        <p>
          {big
            ? "The pieces left by the long cuts, before any branch. Tap one to see its cuts. Sizes are across × down."
            : "Tap a line to measure it. Tap a piece to open its cut. Sizes are across × down."}
        </p>
        {big ? null : <span className="dashKey">Ready cut</span>}
        <span className="solidKey">Finished {big ? "cutting" : "panel"}</span>
      </div>
      <div className="sheetgrid" ref={cards}>
        {plan.sheets.map((sheet, i) => {
          const count = work.count(i);
          const complete = count === sheet.cuts.length;
          return (
            <article key={i} data-card={i}>
              <button type="button" className="sheetOpen" aria-label={"Open sheet " + sheet.num} onClick={() => onOpen(i)}>
                <b>Sheet {two(sheet.num)}</b>
                {guide.revised.includes(sheet.num) ? <em className="revisedTag">Revised</em> : null}
                <span className={"sheetCount" + (complete ? " allDone" : "")}>
                  {complete ? "Complete" : `${count} / ${sheet.cuts.length} done`}
                </span>
              </button>
              <div className="mapmeta">
                <small>
                  {sheet.parts.length} panels · {(100 * sheet.util).toFixed(1)}% used
                </small>
                {count ? (
                  <button
                    type="button"
                    aria-label={`Clear the ${count} done cut${count === 1 ? "" : "s"} on sheet ${sheet.num}`}
                    onClick={() => {
                      if (confirm(`Mark every cut on sheet ${two(sheet.num)} as not cut? The other sheets keep their progress.`)) guide.clear(i);
                    }}
                  >
                    <Undo aria-hidden="true" />
                    Clear done
                  </button>
                ) : null}
                <button type="button" onClick={() => setZoom(i)}>
                  <Maximize aria-hidden="true" />
                  Zoom
                </button>
              </div>
              <div className="tray">{map(i)}</div>
              {readout(i)}
              {big ? null : (
                <>
                  <ReadyCuts guide={guide} i={i} onOpen={onOpen} onMark={mark} />
                  <SheetLists
                    guide={guide}
                    i={i}
                    line={lines[i]}
                    onMark={mark}
                    onLine={(j) => {
                      measure(i, j);
                      cards.current
                        ?.querySelector(`[data-card="${i}"] .tray`)
                        ?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                    }}
                  />
                </>
              )}
            </article>
          );
        })}
      </div>
      {zoom === undefined ? null : (
        <Zoom title={`Sheet ${two(zoom + 1)} · ${sizes(plan).dim(stockOf(plan.sheets[zoom]))}`} big={big} onClose={() => setZoom(undefined)} map={map(zoom)}>
          {readout(zoom)}
        </Zoom>
      )}
      {toast ? (
        <div className="toast" role="status">
          <span>
            Sheet {two(toast.sheet + 1)} · Cut {two(toast.step + 1)} {toast.done ? "done" : "unchecked"}
          </span>
          {toast.done ? (
            <button type="button" onClick={() => mark(toast.sheet, toast.step, false)}>
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface OnSheet {
  guide: Guide;
  i: number;
}
type Mark = (sheet: number, step: number, done: boolean) => void;

/** What can go on the saw now, and what still waits for it. */
function ReadyCuts({ guide, i, onOpen, onMark }: OnSheet & { onOpen: OpenCut; onMark: Mark }) {
  const { plan, work } = guide;
  const { cuts, num } = plan.sheets[i];
  const { f, dim } = sizes(plan);
  const ready = work.ready(i);
  const count = work.count(i);
  if (count === cuts.length)
    return (
      <div className="finished">
        <Check aria-hidden="true" />
        All {count} cuts complete
      </div>
    );
  return (
    <>
      <div className="readyTitle">
        {ready.length} ready to cut <span>{cuts.length - count - ready.length} waiting</span>
      </div>
      {ready.map((j) => {
        const cut = cuts[j];
        return (
          <div key={j}>
            <div className="quickCut">
              <button type="button" className="openCut" onClick={() => onOpen(i, j)}>
                <small>
                  Cut {two(cut.step)} · {cut.ref === "Stock" ? "Full sheet" : "Piece " + cut.ref} · {dim(cut.rect)}
                </small>
                <b>
                  {f(cut.value)} from {cut.axis === "x" ? "top" : "left"}
                </b>
              </button>
              <button type="button" className="mark" aria-label={`Mark sheet ${num} cut ${cut.step} done`} onClick={() => onMark(i, j, true)}>
                <Check aria-hidden="true" />
                Done
              </button>
            </div>
            {cut.out[1].kind === "trim" ? <p className="trimAlert">Narrow edge trim. Verify clearance and support.</p> : null}
          </div>
        );
      })}
    </>
  );
}

const needs = (guide: Guide, i: number, j: number) => {
  const state = guide.work.state(i, j);
  return state === "Waiting" ? "Needs cut " + two(guide.work.depends(i, j) + 1) : state;
};
const results = (guide: Guide, i: number, j: number) =>
  guide.plan.sheets[i].cuts[j].out.map((o) => (o.rect ? sizes(guide.plan).dim(o.rect) : "Edge trim")).join(" + ");

function LineInfo({ guide, i, j, onOpen }: OnSheet & { j: number; onOpen: OpenCut }) {
  const cut = guide.plan.sheets[i].cuts[j];
  const { dim, line } = sizes(guide.plan);
  const { set, length, way } = line(cut);
  return (
    <div className="lineInfo">
      <div className="row">
        <b>
          Cut {two(cut.step)} · {way}
        </b>
        <span>{needs(guide, i, j)}</span>
      </div>
      <strong>
        {set} · {length} long
      </strong>
      <div>
        {cut.ref === "Stock" ? "Sheet" : "Piece " + cut.ref} · {dim(cut.rect)} → {results(guide, i, j)}
      </div>
      <button type="button" onClick={() => onOpen(i, j)}>
        Show in guide
        <ArrowRight aria-hidden="true" />
      </button>
    </div>
  );
}

function SheetLists({ guide, i, line, onLine, onMark }: OnSheet & { line?: number; onLine: (j: number) => void; onMark: Mark }) {
  const { plan, work } = guide;
  const { parts, cuts } = plan.sheets[i];
  const size = sizes(plan);
  const rows = new Map<string, { qty: number; done: number }>();
  for (const p of parts) {
    const label = size.dim(p.rect);
    const row = rows.get(label) ?? { qty: 0, done: 0 };
    row.qty++;
    if (work.checked(i, p.step - 1)) row.done++;
    rows.set(label, row);
  }
  return (
    <div className="more">
      <details className="sizeDetails">
        <summary>
          Sizes &amp; quantities <span>{rows.size}</span>
        </summary>
        <table>
          <thead>
            <tr>
              <th>On sheet</th>
              <th>Qty</th>
              <th>Done</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].map(([label, { qty, done }]) => (
              <tr key={label}>
                <td>{label}</td>
                <td>{qty}</td>
                <td>{done}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details className="history">
        <summary>
          All cuts <span>{cuts.length}</span>
        </summary>
        <div className="lineList">
          {cuts.map((cut, j) => {
            const { length, set, way } = size.line(cut);
            return (
              <div className="lineRow" key={j}>
                <button type="button" className="readLine" aria-pressed={line === j} onClick={() => onLine(j)}>
                  <span>
                    <b>
                      {two(cut.step)} · {way}
                    </b>{" "}
                    · {length} long
                  </span>
                  <span>
                    {set} · {cut.ref === "Stock" ? "Sheet" : cut.ref} · {size.dim(cut.rect)}
                  </span>
                  <small>
                    {needs(guide, i, j)} · {results(guide, i, j)}
                  </small>
                </button>
                {work.checked(i, j) ? (
                  <button type="button" className="undo" aria-label={"Undo cut " + cut.step} onClick={() => onMark(i, j, false)}>
                    Undo
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}

/** The pieces the long cuts leave on a sheet, and what each one makes. */
function BigList({ guide, i, open, onPick, onOpen }: OnSheet & { open?: string; onPick: MapActions["onBig"]; onOpen: OpenCut }) {
  const { plan, work } = guide;
  const { pieces, parts, cuts } = plan.sheets[i];
  const { f, dim } = sizes(plan);
  const big = pieces.filter((p) => p.big);
  if (!big.length) return <p className="muted">The long cuts on this sheet leave finished pieces only.</p>;
  return (
    <div className="bigList">
      {big.map((p) => {
        const cut = cuts[p.made - 1];
        const makes = new Map<string, number>();
        for (const v of parts) if (p.parts.includes(v.id)) makes.set(dim(v.rect), (makes.get(dim(v.rect)) ?? 0) + 1);
        const first = p.cuts.find((n) => !work.checked(i, n - 1)) ?? p.cuts[0];
        return (
          <div key={p.ref} className={"bigRow" + (open === p.ref ? " open" : "")}>
            <button type="button" aria-expanded={open === p.ref} onClick={() => onPick(i, p.ref)}>
              <b>{p.ref}</b>
              <strong>{dim(p.rect)}</strong>
              <small>
                {work.pieceDone(i, p) ? (
                  <>
                    <Check aria-hidden="true" />
                    Done
                  </>
                ) : (
                  p.parts.length + (p.parts.length === 1 ? " piece" : " pieces")
                )}
              </small>
              <ChevronRight aria-hidden="true" />
            </button>
            {open === p.ref ? (
              <div>
                <p>
                  Cut {two(p.made)} frees it: {f(cut.value)} from {cut.axis === "x" ? "top" : "left"}
                  {cut.ref === "Stock" ? "" : " of " + cut.ref}.
                </p>
                <p>
                  {p.cuts.length} {p.cuts.length === 1 ? "more cut makes:" : "more cuts make:"}
                </p>
                <ul>
                  {[...makes].map(([size, n]) => (
                    <li key={size}>
                      <b>{n}</b> at {size}
                    </li>
                  ))}
                </ul>
                <div className="acts">
                  <button type="button" className="action" onClick={() => onOpen(i, first - 1, { picked: p.ref })}>
                    Cut up {p.ref}
                    <ArrowRight aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => onOpen(i, p.made - 1)}>
                    Show cut {two(p.made)}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Zoom({ title, big, map, onClose, children }: { title: string; big: boolean; map: ReactNode; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // Big pieces carry their size in the middle, so open there.
    const box = drawing.current;
    if (big && box) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
  }, []);
  return (
    <dialog ref={dialog} className="largeMap" aria-label={title} onClose={onClose}>
      <div className="row">
        <h3>{title}</h3>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
      <p className="muted">{big ? "Drag to pan. Tap a piece to see its cuts." : "Drag to pan. Tap a line to measure it or a piece to open its cut."}</p>
      <div className="bigDrawing" ref={drawing}>
        {map}
      </div>
      {children}
    </dialog>
  );
}
