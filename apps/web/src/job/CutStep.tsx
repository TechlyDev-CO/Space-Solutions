import { playbackCuts, type Snapshot } from "../cutting/plan";
import { PublishButton } from "../access/ManageAccess";
import { GuideButton } from "../cutting/GuideButton";
import { GuideSheets } from "../cutting/GuideSheets";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { GroupResult, GroupSize } from "@cabinet-studio/cutlist";
import type { Material, Settings } from "@cabinet-studio/settings";
import { checkCommand, formatMeasure, layoutCsv, type JobPart } from "@cabinet-studio/shop";
import type { JobDetails, SavedGuide } from "../book";
import { displaySize } from "../copy";
import { btnQuiet } from "../ui/cls";
import { PriceNeeded } from "../ui/PriceNeeded";
import { SizeField } from "../ui/SizeField";
import { UnitSystem } from "../ui/UnitSystem";
import { SheetPlayer } from "../ui/SheetPlayer";
import { SheetGallery } from "../ui/SheetGallery";
import { doneBySheet, planId } from "../cutting/progress";
import { SourceChip } from "../ui/SourceChip";
import { cutQueueCsv, layoutDxf, type ExportSheet } from "../cutting/export";
import { groupPartIds, grainLocked, metricsFor } from "../cutting/metrics";
import { downloadText, usd } from "./money";
import { grainOf } from "./run-job";

interface CutStepProps {
  workbook?: import("../cutting/plan").Snapshot;
  projectId?: string;
  canShare?: boolean;
  guided?: boolean;
  groups: GroupResult[];
  chosen: Record<string, GroupSize | null>;
  materials: Material[];
  details: JobDetails;
  settings: Settings;
  kerfLabel: string;
  /** The job's pieces. With `onParts`, this turns on the grain lock and edge band numbers. */
  parts?: JobPart[];
  onParts?: (parts: JobPart[]) => void;
  onDetails: (details: JobDetails) => void;
  onUnits: (units: Settings["units"]) => void;
}

type SheetView = "all" | "one" | "parts";
const SHEET_VIEWS: { id: SheetView; label: string }[] = [
  { id: "all", label: "All sheets" },
  { id: "one", label: "One sheet" },
  { id: "parts", label: "Parts list" },
];

export function CutStep({
  workbook,
  projectId = "practice",
  canShare,
  guided,
  groups,
  chosen,
  materials,
  details,
  settings,
  kerfLabel,
  parts,
  onParts,
  onDetails,
  onUnits,
}: CutStepProps) {
  checkCommand("cutlist.run", { groups: groups.length });
  const [key, setKey] = useState(groups[0]?.key ?? "");
  const active = groups.find((group) => group.key === key) ?? groups[0];
  const size = active ? chosen[active.key] : null;
  const [page, setPage] = useState(0);
  // Nothing picked: all sheets when there is more than one.
  const [picked, setView] = useState<SheetView>();
  const [allShortcuts, setAllShortcuts] = useState(false);
  const sheets = active?.result.sheets ?? [];
  const sheet = sheets[page] ?? sheets[0];
  const ordered = useMemo(() => {
    if (!size) return null;
    if (workbook) return sheets;
    const verified = [];
    for (const candidate of sheets) {
      const cuts = playbackCuts(candidate, settings.stock.kerfIn, size.trimIn);
      if (!cuts) return null;
      verified.push({ ...candidate, cuts });
    }
    return verified;
  }, [sheets, size, workbook, settings.stock.kerfIn]);
  const cuts = ordered?.[page]?.cuts ?? ordered?.[0]?.cuts;
  const material = materials.find((item) => item.id === active?.key.split(":")[0]);
  const [startSignal, setStartSignal] = useState(0);
  const player = useRef<HTMLDivElement>(null);
  const metric = settings.units.display === "mm";
  const mine = useMemo(() => (active ? metricsFor([active], parts) : null), [active, parts]);
  const job = useMemo(() => metricsFor(groups, parts), [groups, parts]);
  const locked = active ? grainLocked(active, parts) : null;

  function setGrain(on: boolean) {
    if (!active || !parts || !onParts) return;
    const ids = groupPartIds(active);
    setPage(0);
    onParts(parts.map((part) => (ids.has(part.id) ? { ...part, grain: on } : part)));
  }

  const grain = Boolean(active && grainOf(details, active.key, material));
  const placed = sheets.flatMap((s) => s.placements);
  const turned = placed.filter((p) => p.rotated && p.lengthIn !== p.widthIn).length;

  const snapshot = workbook
    ? { ...workbook, metric }
    : {
        version: 1 as const,
        title: active?.label ?? "",
        sheets,
        trim: size?.trimIn ?? 0,
        kerf: settings.stock.kerfIn,
        metric,
        grain,
      };

  function pick(sizeId: string) {
    if (!active) return;
    setPage(0);
    onDetails({ ...details, sheetPick: { ...details.sheetPick, [active.key]: sizeId } });
  }

  const guideReady =
    !!active &&
    active.result.mode === "panel_saw" &&
    !active.unplaced.length &&
    sheets.length > 0 &&
    sheets.every((s) => s.cuts.length > 0);
  const guideSnapshot = guideReady && size && cuts ? snapshot : null;
  // The guide draws the sheets with their cuts. Without one, such as for CNC, only the layouts can be shown.
  const views = SHEET_VIEWS.filter(({ id }) => id === "one" || guideSnapshot || (id === "all" && sheets.length > 1));
  const view = views.some(({ id }) => id === picked) ? picked : sheets.length > 1 ? "all" : "one";
  const gallery = view === "all";
  const done = useDone(projectId, guideSnapshot, workbook ? details.savedGuide : undefined);
  const checked = done?.reduce((sum, n) => sum + n, 0) ?? 0;
  const startable =
    !!guideSnapshot || (active?.result.mode === "cnc" && !!cuts && !active.unplaced.length && !!sheet?.cuts.length);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-semibold">Cut list</h2>
          {groups.length ? (
            <span className="rounded-full bg-good-soft px-3 py-0.5 text-sm font-semibold text-good">
              {job.yieldPct}% yield
            </span>
          ) : null}
        </div>
        <SourceChip source={kerfLabel} />
      </div>
      {groups.length === 0 ? <p className="text-mute">Add pieces to see a cut list.</p> : null}
      <div className="flex flex-wrap gap-2" role="tablist">
        {groups.map((group) => (
          <button
            key={group.key}
            type="button"
            role="tab"
            aria-selected={group.key === active?.key}
            className={`min-h-11 rounded-full border px-3 ${group.key === active?.key ? "border-saw bg-saw-soft" : "border-edge"}`}
            onClick={() => {
              setView(undefined);
              setKey(group.key);
              setPage(0);
            }}
          >
            {group.label} · {group.sheetCount} sheet{group.sheetCount === 1 ? "" : "s"}
          </button>
        ))}
      </div>
      {active && mine ? (
        <>
          <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Material summary">
            <Kpi label="Sheets" value={`${mine.sheets}`} note={sizeNote(size, settings.units)} />
            <Kpi
              label="Parts"
              value={`${mine.parts}`}
              note={active.result.estimateOnly ? "Outsourced" : `${mine.cuts} cuts`}
            />
            {mine.bandIn != null ? (
              <Kpi
                label="Edge banding"
                value={bandText(mine.bandIn, metric)}
                note={mine.bandIn ? "to apply" : "none set"}
              />
            ) : null}
            <Kpi
              label="Unused area"
              value={`${mine.offcutPct}%`}
              note={active.result.estimateOnly ? "Estimated" : `up to ${areaText(mine.largestOffcutSqIn, metric)} per sheet`}
            />
          </dl>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center print:hidden">
            {startable ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap [&>button]:w-full sm:[&>button]:w-auto">
                {guideSnapshot ? (
                  <GuideButton
                    projectId={projectId}
                    saved={workbook ? details.savedGuide : undefined}
                    recalculated={!!details.savedGuide?.materialKey && !workbook}
                    snapshot={guideSnapshot}
                  />
                ) : (
                  <button
                    type="button"
                    className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-saw px-8 text-lg font-semibold text-on-saw hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink"
                    onClick={() => {
                      // The preview has to be on screen before it can be told to play.
                      flushSync(() => setView("one"));
                      setStartSignal((n) => n + 1);
                      player.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor">
                      <path d="M7 4.5v15l12-7.5z" />
                    </svg>
                    Play CNC preview
                  </button>
                )}
              </div>
            ) : null}
            {parts && onParts && active.result.mode !== "subcontract" ? (
              <button
                type="button"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-edge bg-panel px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink disabled:opacity-60"
                disabled={grain || locked === null}
                title={
                  grain
                    ? "Sheet grain already keeps all pieces aligned."
                    : locked ? "Allow all pieces in this material to turn." : "Keep every piece in this material the same way up."
                }
                onClick={() => setGrain(!locked)}
              >
                {grain ? "Locked by sheet grain" : locked ? "Unlock all pieces" : "Lock all pieces to grain"}
              </button>
            ) : null}
          </div>
        </>
      ) : null}
      <details>
        <summary>{guided ? "Measurement settings" : "Sheet size and measurement settings"}</summary>
        <UnitSystem name="cut-units" units={settings.units} onChange={onUnits} />
        {!guided && material && active ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="studio-action" onClick={() => pick("")}>
              Choose automatically
            </button>
            {material.sheets.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`min-h-11 rounded-full border px-3 ${size?.id === item.id ? "border-saw bg-saw-soft" : "border-edge"}`}
                onClick={() => pick(item.id)}
              >
                {displaySize(item.lengthIn, settings.units)} × {displaySize(item.widthIn, settings.units)}
              </button>
            ))}
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const lengthIn = Number(data.get("length"));
                const widthIn = Number(data.get("width"));
                if (lengthIn <= 0 || widthIn <= 0) return;
                const costText = String(data.get("cost") ?? "");
                const trim = Number(data.get("trim") || 0);
                if (trim < 0 || 2 * trim >= Math.min(lengthIn, widthIn)) return;
                const prices = { ...details.prices };
                delete prices[active.key + ":custom"];
                setPage(0);
                onDetails({
                  ...details,
                  prices,
                  customSheets: {
                    ...details.customSheets,
                    [active.key]: {
                      lengthIn,
                      widthIn,
                      trimIn: Number(data.get("trim") || 0),
                      cost: costText === "" ? null : Number(costText),
                    },
                  },
                  sheetPick: { ...details.sheetPick, [active.key]: "custom" },
                });
              }}
            >
              <SizeField label="Your sheet length" name="length" units={settings.units} />
              <SizeField label="Your sheet width" name="width" units={settings.units} />
              <SizeField label="Trim per side" name="trim" units={settings.units} />
              <label className="flex flex-col gap-1 text-sm font-medium">
                Price per sheet ($)
                <input
                  name="cost"
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  placeholder="Blank if not set"
                  className="min-h-11 w-40 rounded-card border border-edge bg-panel px-2 font-normal"
                />
              </label>
              <button type="submit" className="min-h-11 rounded-full border border-edge px-3">
                Your own size
              </button>
            </form>
          </div>
        ) : null}
      </details>
      {!guided && active && size ? (
        <div role="radiogroup" aria-label="Grain direction" className="flex flex-wrap items-center gap-2 print:hidden">
          <span className="font-semibold">Grain direction</span>
          {[false, true].map((has) => (
            <label
              key={String(has)}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 ${has === grain ? "border-saw bg-saw-soft" : "border-edge"}`}
            >
              <input
                type="radio"
                name="grain"
                checked={has === grain}
                onChange={() => {
                  setPage(0);
                  onDetails({ ...details, grain: { ...details.grain, [active.key]: has } });
                }}
              />
              {has ? "Has grain" : "No grain"}
            </label>
          ))}
          <p className="m-0 w-full text-sm text-mute" aria-live="polite">
            {grain
              ? `No piece is turned. The length of every piece runs with the grain, along the ${displaySize(size.lengthIn, settings.units)} side.`
              : turned
                ? `${turned} of ${placed.length} pieces are turned to save material. That is fine on a plain sheet. If yours has lines running one way, like wood, choose Has grain.`
                : "No piece is turned on these sheets."}
          </p>
        </div>
      ) : null}
      {active ? (
        <p className="text-sm text-mute">
          {active.sheetCount} sheet{active.sheetCount === 1 ? "" : "s"}, {active.result.cutCount} cuts,{" "}
          {displaySize(active.result.cutLengthIn, settings.units)} of cutting.
          {!guided && (
            <span className="print:hidden">
              {size?.cost == null ? (
                <>
                  {" "}
                  Sheet price <PriceNeeded />.
                </>
              ) : (
                <> {usd.format(size.cost)} per sheet.</>
              )}
            </span>
          )}
          {active.unplaced.length
            ? ` Does not fit: ${active.unplaced.map((part) => `${part.label} (${part.reason})`).join("; ")}.`
            : ""}
        </p>
      ) : null}
      {sheet && size ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">
                {view === "all" ? "Sheet layouts" : view === "parts" ? "Parts list" : `Sheet ${sheet.index} of ${sheets.length}`}
              </h3>
              <p className="m-0 text-sm text-mute">
                {active.label} · {displaySize(sheet.lengthIn, settings.units)} ×{" "}
                {displaySize(sheet.widthIn, settings.units)} · Kerf {displaySize(settings.stock.kerfIn, settings.units)}
                {size.trimIn ? ` · Trim ${displaySize(size.trimIn, settings.units)}` : ""}
                {gallery && done ? ` · ${checked} of ${active.result.cutCount} cuts done` : ""}
              </p>
            </div>
            {views.length > 1 ? (
              <div className="flex rounded-full border border-edge bg-panel p-1 print:hidden" role="group" aria-label="Sheet view">
                {views.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    className={`min-h-11 rounded-full px-4 ${id === view ? "bg-saw text-white" : ""}`}
                    aria-pressed={id === view}
                    onClick={() => setView(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {view === "one" ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {sheets.length > 1 ? (
                <div className="flex items-center gap-2 print:hidden">
                  <button
                    type="button"
                    className={btnQuiet}
                    disabled={sheet.index === 1}
                    onClick={() => setPage(sheet.index - 2)}
                  >
                    Previous
                  </button>
                  <select
                    className="studio-input"
                    aria-label="Sheet number"
                    value={sheet.index - 1}
                    onChange={(e) => setPage(+e.target.value)}
                  >
                    {sheets.map((_, i) => (
                      <option value={i} key={i}>
                        {i + 1} of {sheets.length}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={btnQuiet}
                    disabled={sheet.index === sheets.length}
                    onClick={() => setPage(sheet.index)}
                  >
                    Next sheet
                  </button>
                </div>
              ) : null}
              {sheets.length > 1 ? (
                <div className="flex flex-wrap gap-1 print:hidden" role="group" aria-label="Sheet shortcuts">
                  {sheets.slice(0, allShortcuts ? sheets.length : 4).map((s, i) => (
                    <button
                      key={s.index}
                      type="button"
                      className="min-h-11 min-w-11 rounded-full border border-line aria-pressed:bg-saw aria-pressed:text-white"
                      aria-pressed={s.index === sheet.index}
                      onClick={() => setPage(i)}
                    >
                      S{s.index}
                    </button>
                  ))}
                  {sheets.length > 4 ? (
                    <button
                      type="button"
                      className="min-h-11 rounded-full border border-line px-3 text-sm font-medium hover:bg-saw-soft"
                      aria-expanded={allShortcuts}
                      onClick={() => setAllShortcuts((all) => !all)}
                    >
                      {allShortcuts ? "Show fewer" : `+${sheets.length - 4} more`}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <span className="text-sm text-mute">
                {sheet.placements.length} pieces ·{" "}
                {((100 * sheet.partSqIn) / (sheet.lengthIn * sheet.widthIn)).toFixed(1)}% used
              </span>
            </div>
          ) : null}
          {guideSnapshot && canShare && (
            <div className="flex flex-wrap gap-2">
              <PublishButton
                pid={projectId}
                label="Share cut guide"
                title={"Cut guide · " + active.label}
                prepare={() => ({
                  kind: "cut",
                  sourceGuide: workbook ? details.savedGuide?.id : undefined,
                  snapshot: guideSnapshot,
                })}
              />
            </div>
          )}
          {guideSnapshot && (view !== "one" || picked) ? (
            <div className={view === "all" ? "print:hidden" : undefined}>
              <GuideSheets
                projectId={projectId}
                snapshot={guideSnapshot}
                saved={workbook ? details.savedGuide : undefined}
                view={view === "parts" ? "parts" : "sheets"}
                hidden={view === "one"}
              />
            </div>
          ) : null}
          {/* On paper the sheets print two across, without buttons. */}
          <div ref={player} className={guideSnapshot && gallery ? "hidden print:block" : "scroll-mt-20"}>
            {gallery ? (
              <SheetGallery
                sheets={ordered ?? sheets}
                done={done}
                grain={grain}
                revised={workbook ? details.savedGuide?.recut : undefined}
                size={(inches) => formatMeasure(inches, settings.units.display, settings.units.fraction).replace(" mm", "")}
                onOpen={(next) => {
                  setPage(next);
                  setView("one");
                }}
              />
            ) : view === "parts" ? null : cuts ? (
              <SheetPlayer
                key={active.key + ":" + sheet.index}
                kerf={settings.stock.kerfIn}
                metric={metric}
                grain={grain}
                startSignal={startSignal}
                name={active?.label}
                sheet={{
                  lengthIn: sheet.lengthIn,
                  widthIn: sheet.widthIn,
                  trimIn: size.trimIn,
                  placements: sheet.placements,
                  cuts,
                }}
              />
            ) : (
              <p role="alert">Couldn’t verify the cut sequence. Check the sheet size, trim and kerf before cutting.</p>
            )}
          </div>
        </div>
      ) : null}
      {active?.result.estimateOnly ? <p>Someone else cuts this job. No sheet drawing.</p> : null}
      {active && sheet && ordered && !active.unplaced.length ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() => downloadText("cut-list.csv", layoutCsv(ordered), "text/csv")}
          >
            CSV
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            aria-label="Cut steps CSV"
            onClick={() =>
              downloadText("cut-steps.csv", cutQueueCsv(ordered as ExportSheet[], size?.trimIn), "text/csv")
            }
          >
            Cut steps
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            aria-label="Download DXF"
            onClick={() =>
              downloadText(
                "cut-layout.dxf",
                layoutDxf(ordered as ExportSheet[], {
                  metric,
                  trimIn: size?.trimIn ?? 0,
                  cuts: active.result.mode !== "subcontract",
                }),
                "image/vnd.dxf",
              )
            }
          >
            DXF
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() => window.print()}
          >
            {gallery ? "Print all sheets / PDF" : view === "parts" ? "Print parts list / PDF" : "Print this sheet / PDF"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Checked cuts per sheet, kept current while the guide is open here or in another tab. */
function useDone(projectId: string, snapshot: Snapshot | null, saved: SavedGuide | undefined): number[] | undefined {
  const [done, setDone] = useState<number[]>();
  useEffect(() => {
    setDone(undefined);
    if (!snapshot) return;
    let id = "";
    let gone = false;
    const read = () => {
      if (!id) return;
      try {
        setDone(doneBySheet(id, saved, snapshot.sheets.length, localStorage));
      } catch {
        // Storage is optional on shared devices.
      }
    };
    void (saved ? Promise.resolve(saved.id) : planId(projectId, snapshot)).then((found) => {
      if (gone) return;
      id = found;
      read();
    });
    window.addEventListener("storage", read);
    return () => {
      gone = true;
      window.removeEventListener("storage", read);
    };
  }, [projectId, snapshot?.sheets, snapshot?.kerf, snapshot?.trim, saved?.id]);
  return done;
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-card border border-edge bg-panel px-3 py-2">
      <dt className="text-[13px] font-medium text-mute">{label}</dt>
      <dd className="m-0 text-xl font-semibold leading-tight">{value}</dd>
      {note ? <dd className="m-0 text-[13px] text-mute">{note}</dd> : null}
    </div>
  );
}

function sizeNote(size: GroupSize | null | undefined, units: Settings["units"]): string {
  return size ? `${displaySize(size.lengthIn, units)} × ${displaySize(size.widthIn, units)}` : "";
}

function bandText(inches: number, metric: boolean): string {
  return metric ? `${(inches * 0.0254).toFixed(1)} m` : `${(inches / 12).toFixed(1)} ft`;
}

function areaText(sqIn: number, metric: boolean): string {
  return metric ? `${(sqIn * 0.00064516).toFixed(2)} m²` : `${(sqIn / 144).toFixed(1)} sq ft`;
}
