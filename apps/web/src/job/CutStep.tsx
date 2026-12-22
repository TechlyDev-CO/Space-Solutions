import { PublishButton } from "../access/ManageAccess";
import { GuideButton } from "../cutting/GuideButton";
import { useMemo, useState } from "react";
import { playbackCuts } from "../cutting/plan";
import type { GroupResult, GroupSize } from "@cabinet-studio/cutlist";
import type { Material, Settings } from "@cabinet-studio/settings";
import { checkCommand, layoutCsv } from "@cabinet-studio/shop";
import type { JobDetails } from "../book";
import { displaySize } from "../copy";
import { PriceNeeded } from "../ui/PriceNeeded";
import { SizeField } from "../ui/SizeField";
import { UnitSystem } from "../ui/UnitSystem";
import { SheetPlayer } from "../ui/SheetPlayer";
import { SourceChip } from "../ui/SourceChip";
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
  onDetails: (details: JobDetails) => void;
  onUnits: (units: Settings["units"]) => void;
}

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
  onDetails,
  onUnits,
}: CutStepProps) {
  checkCommand("cutlist.run", { groups: groups.length });
  const [key, setKey] = useState(groups[0]?.key ?? "");
  const active = groups.find((group) => group.key === key) ?? groups[0];
  const size = active ? chosen[active.key] : null;
  const [page, setPage] = useState(0);
  const sheets = active?.result.sheets ?? [];
  const sheet = sheets[page] ?? sheets[0];
  const cuts = useMemo(() => {
    if (!sheet || !size) return null;
    // Bound workbook sheets already follow the replayed guide order.
    return workbook ? sheet.cuts : playbackCuts(sheet, settings.stock.kerfIn, size.trimIn);
  }, [sheet, size, workbook, settings.stock.kerfIn]);
  const material = materials.find((item) => item.id === active?.key.split(":")[0]);

  const grain = Boolean(active && grainOf(details, active.key, material));
  const placed = sheets.flatMap((s) => s.placements);
  const turned = placed.filter((p) => p.rotated && p.lengthIn !== p.widthIn).length;

  const metric = settings.units.display === "mm";
  const snapshot = workbook
    ? { ...workbook, metric }
    : { version: 1 as const, title: active?.label ?? "", sheets, trim: size?.trimIn ?? 0, kerf: settings.stock.kerfIn, metric, grain };

  function pick(sizeId: string) {
    if (!active) return;
    setPage(0);
    onDetails({ ...details, sheetPick: { ...details.sheetPick, [active.key]: sizeId } });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold">Cut list</h2>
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
              setKey(group.key);
              setPage(0);
            }}
          >
            {group.label} · {group.sheetCount} sheet{group.sheetCount === 1 ? "" : "s"}
          </button>
        ))}
      </div>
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
          <h3 className="font-semibold">
            {active.label} · {displaySize(sheet.lengthIn, settings.units)} ×{" "}
            {displaySize(sheet.widthIn, settings.units)}
          </h3>
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <label className="font-semibold print:hidden">
              Sheet{" "}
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
            </label>
            <span className="hidden print:block">
              Sheet {sheet.index} of {sheets.length}
            </span>
            <span>
              {sheet.placements.length} pieces ·{" "}
              {((100 * sheet.partSqIn) / (sheet.lengthIn * sheet.widthIn)).toFixed(1)}% used
            </span>
            <span>
              Kerf {displaySize(settings.stock.kerfIn, settings.units)} · Trim{" "}
              {displaySize(size.trimIn, settings.units)}
            </span>
          </div>
          {cuts && active.result.mode === "panel_saw" &&
            !active.unplaced.length &&
            sheets.every((s) => s.cuts.length > 0) && (
              <div className="flex flex-wrap gap-2">
                <GuideButton
                  projectId={projectId}
                  saved={workbook ? details.savedGuide : undefined}
                  snapshot={snapshot}
                />
                {canShare && (
                  <PublishButton
                    pid={projectId}
                    label="Share cut guide"
                    title={"Cut guide · " + active.label}
                    prepare={() => ({
                      kind: "cut",
                      sourceGuide: workbook ? details.savedGuide?.id : undefined,
                      snapshot,
                    })}
                  />
                )}
              </div>
            )}
          {cuts ? (
            <SheetPlayer
              key={active.key + ":" + sheet.index}
              kerf={settings.stock.kerfIn}
              metric={settings.units.display === "mm"}
              name={active?.label}
              grain={grain}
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
      ) : null}
      {active?.result.estimateOnly ? <p>Someone else cuts this job. No sheet drawing.</p> : null}
      {active && sheet && !active.unplaced.length ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() => downloadText("cut-list.csv", layoutCsv(active.result.sheets), "text/csv")}
          >
            CSV
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-edge px-4"
            onClick={() => window.print()}
          >
            Print this sheet / PDF
          </button>
        </div>
      ) : null}
    </div>
  );
}
