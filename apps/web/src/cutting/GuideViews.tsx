import { useLayoutEffect, useRef, useState } from "react";
import { planNotice, sizes, stockOf } from "./checklist";
import { CutPlayer } from "./CutPlayer";
import { GuideFiles } from "./GuideFiles";
import { PartsList } from "./PartsList";
import { SheetBoard, type OpenCut } from "./SheetBoard";
import { useGuide, type Guide, type GuideSource } from "./useGuide";
import "./cut-guide.css";

export type GuideView = "all" | "guide" | "parts";
const VIEWS: { id: GuideView; label: string }[] = [
  { id: "all", label: "All sheets" },
  { id: "guide", label: "Cut guide" },
  { id: "parts", label: "Parts list" },
];

/** One of the guide's views, inside whatever page holds it. Going back to the sheets returns to the same place. */
export function GuideBody({
  guide,
  view,
  onView,
  screenOnly,
}: {
  guide: Guide;
  view: GuideView | "one";
  onView: (view: GuideView) => void;
  /** The page has its own drawing of the sheets for paper. */
  screenOnly?: boolean;
}) {
  const player = useRef<HTMLDivElement>(null);
  const was = useRef(view);
  const place = useRef(0);
  const shown = useRef(false);
  if (view === "all") shown.current = true;
  const onOpen: OpenCut = (...to) => {
    if (view === "all") place.current = window.scrollY;
    guide.go(...to);
    onView("guide");
  };
  useLayoutEffect(() => {
    if (was.current === view) return;
    if (view === "guide") player.current?.scrollIntoView({ block: "start", behavior: "instant" });
    if (view === "all" && was.current === "guide" && place.current) window.scrollTo({ top: place.current, behavior: "instant" });
    was.current = view;
  }, [view]);
  if (view === "one" && !shown.current) return null;
  return (
    <>
      {/* The sheets stay in place while another view shows, with the lists and lines someone opened on them. */}
      {shown.current ? (
        <div hidden={view !== "all"} className={screenOnly ? "print:hidden" : undefined}>
          <SheetBoard key={guide.version} guide={guide} onOpen={onOpen} />
        </div>
      ) : null}
      {view === "guide" ? (
        <div ref={player} className={"scroll-mt-20" + (screenOnly ? " print:hidden" : "")}>
          <CutPlayer guide={guide} onFinished={() => onView("all")} />
        </div>
      ) : null}
      {view === "parts" ? <PartsList guide={guide} onOpen={onOpen} /> : null}
      {view === "one" ? null : <GuideHelp guide={guide} />}
    </>
  );
}

/** The whole guide on a page of its own, such as a shared link. */
export function GuideViews(source: GuideSource) {
  const guide = useGuide(source);
  const [view, setView] = useState<GuideView>("all");
  if (!guide) return <p role="alert">Couldn’t open this cut guide. Ask for a new link.</p>;
  const { plan, work } = guide;
  const { dim } = sizes(plan);
  const used = (100 * plan.sheets.reduce((n, s) => n + s.util, 0)) / plan.sheets.length;
  const totals = [
    ["Usable sheet", dim(stockOf(plan.sheets[0]))],
    ["Sheets", plan.sheets.length],
    ["Panels", plan.sheets.reduce((n, s) => n + s.parts.length, 0)],
    ["Cuts", work.total],
    ["Yield", Number(used.toFixed(2)) + "%"],
  ];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <dl className="cut-guide totals" aria-label="Plan summary">
        {totals.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <GuideTabs
          views={VIEWS}
          view={view}
          onView={(next) => {
            if (next === "guide" && view !== "guide") guide.resume();
            setView(next);
          }}
        />
        <div className="flex flex-wrap gap-2 print:hidden">
          <GuideFiles snapshot={source.snapshot} />
        </div>
      </div>
      <GuideBody guide={guide} view={view} onView={setView} />
    </div>
  );
}

/** Which view of the sheets to show. */
export function GuideTabs<T extends string>({ views, view, onView }: { views: { id: T; label: string }[]; view: T; onView: (view: T) => void }) {
  return (
    <div className="cut-guide w-full sm:w-auto print:hidden">
      <div className="tabs" role="group" aria-label="Sheet view">
        {views.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={id === view} onClick={() => onView(id)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function GuideHelp({ guide: { plan, work, stored } }: { guide: Guide }) {
  return (
    <footer className="cut-guide help">
      <p className="muted">{planNotice(plan)}</p>
      <p className="muted gStatus">
        {work.done.size} of {work.total} cuts checked. {stored ? "Progress stays in this browser." : "Progress lasts for this session."}
      </p>
      <details>
        <summary>How to read this plan</summary>
        <p>
          Dashed copper lines are ready cuts. A cut becomes ready once you check off the earlier cuts that produce its input. Dark
          green panels are finished. Undo also clears checks for cuts that depend on it.
        </p>
        <p>
          The cut guide shows the whole sheet. The teal area is the piece this cut goes through, plain pieces come free in earlier
          cuts, gray is offcut and the copper line is the blade path. A piece turns green only when you mark its cut done. The dashed
          line and number show the measurement from the edge named under the number. Allow the blade kerf on the far side of the line.
          On tall screens the sheet is drawn a quarter turn round so it fits.
        </p>
        <p>
          Tap Cut done after you make a cut. It records the cut and moves to the next open one. Back and Next go through every cut, one
          at a time, and never mark anything. Use Undo to clear one cut, or Clear done on All sheets to clear a whole sheet. Tap a
          piece to jump to the cut that frees it. Auto-play steps through the cuts every few seconds (1 to 3,600) without marking
          them. Start over clears every check.
        </p>
        <p>
          Big cuts, on All sheets, shows the pieces the long cuts leave, with their sizes. Tap one to see what it makes, or to cut it
          up next. In the guide, a tag names each piece that goes back on the saw. Tap a tag and the guide stays on that piece until
          it is finished, then returns to the cuts you skipped on that sheet.
        </p>
        <p>
          The guide starts with the longest cuts and groups repeated settings when possible. Keep pieces labeled A or B until their
          next step. For example, 1B comes from the second result of step 1 on this sheet. P codes refer to finished sizes. The number
          after the slash identifies the individual piece on that sheet.
        </p>
        <p>
          Dimensions shown on the map reflect rotation. Faint lines running along a sheet show its grain, and no piece on it is turned.
          Without them, some pieces may be turned.
        </p>
        <p>For trims narrower than the blade kerf, verify support and clearance before cutting.</p>
      </details>
    </footer>
  );
}
