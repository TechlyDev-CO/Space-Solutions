import Keyboard from "lucide-react/icons/keyboard";
import { useId, useState, type ReactNode } from "react";
import type { Material, SettingPath, Settings } from "@cabinet-studio/settings";
import { checkCommand, parseShorthand, type JobPart } from "@cabinet-studio/shop";
import type { JobDetails, PieceNote } from "../book";
import {
  SparklesIcon,
  UploadIcon,
  ListChecksIcon,
  ArchiveIcon,
  BoxIcon,
  DoorOpenIcon,
  PinIcon,
  RectangleHorizontalIcon,
  RectangleVerticalIcon,
  SplineIcon,
} from "../lib/icons";
import { Dialog } from "../ui/Dialog";
import { TypeTiles, type TileOption } from "../ui/TypeTiles";
import { displaySize } from "../copy";
import { SizeField } from "../ui/SizeField";
import { UnitSystem } from "../ui/UnitSystem";
import { PIECE_SECTIONS, sectionLabel } from "./catalog";
import { ExcelGrid } from "./ExcelGrid";
import { ImportPanel } from "./ImportPanel";
import { PiecePreview, SECTION_ART } from "./PieceArt";
import { CamSettings } from "./CamSettings";
import { MAX_CAMS, camsByRule } from "./cams";
import { DEFAULT_NAME, MAX_QTY, SECTION_CHOICES, noteForQty } from "./piece-table";
import { pieceType, shownType, withType } from "./piece-type";

const ICONS: Record<string, ReactNode> = {
  horizontals: <RectangleHorizontalIcon />,
  fixed: <PinIcon />,
  verticals: <RectangleVerticalIcon />,
  doors: <DoorOpenIcon />,
  drawers: <ArchiveIcon />,
  corners: <SplineIcon />,
  other: <BoxIcon />,
};

const HINTS: Record<string, string> = {
  horizontals: "Shelves and tops",
  fixed: "Shelves joined to the sides",
  verticals: "Sides and dividers",
  doors: "Doors and drawer fronts",
  drawers: "Boxes that slide",
  corners: "Angled shelves",
  other: "Anything else",
};

function clampQty(value: number): number {
  return Math.min(MAX_QTY, Math.max(1, Math.trunc(value) || 1));
}

/** Big − and + around a number. Each button is 44 px; the number can also be typed. */
function QtyStepper({ value, label, onChange }: { value: number; label: string; onChange: (qty: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const button =
    "grid min-h-11 min-w-11 place-items-center rounded-full border border-edge bg-panel text-lg font-semibold hover:bg-ply focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-saw-ink disabled:opacity-40";
  return (
    <span className="inline-flex items-center gap-1" role="group" aria-label={label}>
      <button
        type="button"
        className={button}
        aria-label={`Decrease ${label.toLowerCase()}`}
        disabled={value <= 1}
        onClick={() => onChange(clampQty(value - 1))}
      >
        −
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        className="min-h-11 w-14 rounded-card border border-edge bg-panel text-center font-medium"
        value={draft ?? String(value)}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          const text = event.target.value.replace(/\D/g, "").slice(0, 4);
          setDraft(text);
          if (text) onChange(clampQty(Number(text)));
        }}
        onBlur={() => setDraft(null)}
      />
      <button
        type="button"
        className={button}
        aria-label={`Increase ${label.toLowerCase()}`}
        disabled={value >= MAX_QTY}
        onClick={() => onChange(clampQty(value + 1))}
      >
        +
      </button>
    </span>
  );
}

interface PiecesStepProps {
  importing: boolean;
  onImported: () => void;
  parts: JobPart[];
  details: JobDetails;
  materials: Material[];
  settings: Settings;
  materialMap: Record<string, { materialId: string; colorId: string }>;
  expert: boolean;
  onParts: (parts: JobPart[]) => void;
  onDetails: (details: JobDetails) => void;
  onMap: (map: Record<string, { materialId: string; colorId: string }>) => void;
  onAsk: () => void;
  onUnits: (units: Settings["units"]) => void;
  /** Change one of this project's own settings. */
  change: (path: SettingPath, value: unknown) => void;
  locked: (path: SettingPath) => boolean;
}

export function PiecesStep({
  importing,
  onImported,
  parts,
  details,
  materials,
  settings,
  materialMap,
  expert,
  onParts,
  onDetails,
  onMap,
  onAsk,
  onUnits,
  change,
  locked,
}: PiecesStepProps) {
  const [section, setSection] = useState("horizontals");
  const [shorthand, setShorthand] = useState("");
  const [message, setMessage] = useState("");
  const [qty, setQty] = useState(1);
  const [formKey, resetForm] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [grid, setGrid] = useState(false);
  const unit = settings.units.display === "mm" ? "mm" : "in";
  const [dialog, setDialog] = useState<"type" | "import" | "hardware" | null>(importing ? "import" : null);
  const tiles: TileOption[] = PIECE_SECTIONS.map((item) => ({
    id: item.id,
    label: item.label,
    icon: ICONS[item.id],
    art: SECTION_ART[item.id],
    hint: expert ? HINTS[item.id] : undefined,
  }));

  function addPart(part: JobPart, noteSection: string) {
    checkCommand("pieces.add", { label: part.label, lengthIn: part.lengthIn, widthIn: part.widthIn, qty: part.qty });
    onParts([...parts, part]);
    onDetails({ ...details, pieces: { ...details.pieces, [part.id]: { section: noteSection } } });
  }

  function submitPiece(form: HTMLFormElement) {
    const data = new FormData(form);
    const label = String(data.get("label") ?? "").trim() || DEFAULT_NAME[section] || "Piece";
    const lengthIn = Number(data.get("length"));
    const widthIn = Number(data.get("width"));
    if (!(lengthIn > 0) || !(widthIn > 0) || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      setMessage("Add a length and a width.");
      return;
    }
    addPart(
      { id: `p-${crypto.randomUUID()}`, label, lengthIn, widthIn, qty, grain: false, bandLong: 0, bandShort: 0 },
      section,
    );
    form.reset();
    resetForm((n) => n + 1);
    setQty(1);
    setMessage("");
  }

  function changePart(id: string, change: Partial<JobPart>) {
    const next = parts.find((part) => part.id === id);
    if (!next) return;
    const merged = { ...next, ...change };
    checkCommand("pieces.update", { partId: id, lengthIn: merged.lengthIn, widthIn: merged.widthIn, qty: merged.qty });
    onParts(parts.map((part) => (part.id === id ? merged : part)));
    const note = details.pieces[id];
    const kept = change.qty === undefined ? note : noteForQty(note, merged.qty);
    if (kept && kept !== note) onDetails({ ...details, pieces: { ...details.pieces, [id]: kept } });
  }

  function removePart(id: string) {
    checkCommand("pieces.remove", { partId: id });
    onParts(parts.filter((item) => item.id !== id));
    const pieces = { ...details.pieces };
    delete pieces[id];
    onDetails({ ...details, pieces });
    if (editing === id) setEditing(null);
  }

  function addShorthand() {
    const parsed = parseShorthand(shorthand);
    if ("error" in parsed) {
      setMessage(parsed.error);
      return;
    }
    addPart({ id: `p-${crypto.randomUUID()}`, ...parsed, grain: false, bandLong: 0, bandShort: 0 }, section);
    setShorthand("");
    setMessage("");
    setDialog(null);
  }

  const warnings = parts.filter((part) => {
    const material =
      materials.find((item) => item.id === (details.pieces[part.id]?.materialId || details.boxMaterialId)) ??
      materials[0];
    const sheet = material?.sheets[0];
    if (!sheet) return false;
    const fits = (length: number, width: number) => length <= sheet.lengthIn && width <= sheet.widthIn;
    return !fits(part.lengthIn, part.widthIn) && (part.grain || !fits(part.widthIn, part.lengthIn));
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold">Pieces</h2>
        <div className="flex rounded-full border border-edge p-1" role="group" aria-label="Piece view">
          <button
            type="button"
            className={`min-h-11 rounded-full px-4 ${grid ? "" : "bg-saw text-white"}`}
            aria-pressed={!grid}
            onClick={() => setGrid(false)}
          >
            List
          </button>
          <button
            type="button"
            className={`min-h-11 rounded-full px-4 ${grid ? "bg-saw text-white" : ""}`}
            aria-pressed={grid}
            onClick={() => setGrid(true)}
          >
            Excel view
          </button>
        </div>
      </div>
      <div className="piece-toolbar">
        <button
          type="button"
          className="min-h-11 rounded-full border border-edge px-4"
          onClick={() => setDialog("type")}
        >
          <Keyboard aria-hidden />
          Type them
        </button>
        <button
          type="button"
          className="min-h-11 rounded-full border border-edge px-4"
          onClick={() => setDialog("import")}
        >
          <UploadIcon aria-hidden />
          Import a file
        </button>
        <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={onAsk}>
          <SparklesIcon aria-hidden />
          Describe to AI
        </button>
        <button
          type="button"
          className="min-h-11 rounded-full border border-edge px-4"
          onClick={() => setDialog("hardware")}
        >
          <ListChecksIcon aria-hidden />
          Hardware
        </button>
      </div>
      <details>
        <summary>Units</summary>
        <UnitSystem name="piece-units" units={settings.units} onChange={onUnits} />
      </details>
      {warnings.length ? (
        <p className="rounded-card bg-warn-soft px-3 py-2 text-sm text-warn">
          Please check: {warnings.map((part) => part.label).join(", ")} may be bigger than the first sheet of that
          material.
        </p>
      ) : null}
      {grid ? (
        <ExcelGrid
          parts={parts}
          details={details}
          materials={materials}
          units={settings.units}
          cams={settings.cams}
          onParts={onParts}
          onDetails={onDetails}
        />
      ) : null}
      {grid ? null : (
        <>
          <TypeTiles
            name="piece-type"
            legend="What kind of piece?"
            tiles={tiles}
            value={section}
            onChange={setSection}
          />
          <form
            className="grid grid-cols-2 gap-2 rounded-card border border-edge bg-panel p-3 sm:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,1fr))_auto_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              submitPiece(event.currentTarget);
            }}
          >
            <label className="col-span-2 flex flex-col gap-1 text-sm font-medium sm:col-span-1">
              Name
              <input
                name="label"
                placeholder={DEFAULT_NAME[section]}
                className="min-h-11 rounded-card border border-edge bg-panel px-3 font-normal"
              />
            </label>
            <SizeField label={`Length (${unit})`} name="length" required units={settings.units} />
            <SizeField label={`Width (${unit})`} name="width" required units={settings.units} />
            <div className="col-span-2 flex flex-col gap-1 text-sm font-medium sm:col-span-1">
              Quantity
              <QtyStepper key={formKey} value={qty} label="Quantity" onChange={setQty} />
            </div>
            <button
              type="submit"
              className="col-span-2 min-h-11 rounded-full bg-saw px-5 font-semibold text-on-saw sm:col-span-1"
            >
              Add piece
            </button>
          </form>
          {message && dialog !== "type" ? (
            <p role="alert" className="text-sm text-warn">
              {message}
            </p>
          ) : null}
          {parts.length === 0 ? (
            <p className="text-sm text-mute">No pieces yet.</p>
          ) : (
            <p className="text-sm text-mute">{parts.reduce((n, part) => n + part.qty, 0)} pieces</p>
          )}
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {parts.map((part) => {
              const note = details.pieces[part.id];
              const open = editing === part.id;
              return (
                <li key={part.id} className="rounded-card border border-edge bg-panel px-3 py-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <PiecePreview lengthIn={part.lengthIn} widthIn={part.widthIn} grain={part.grain} />
                    <span className="min-w-0 flex-1 basis-40">
                      <span id={`piece-${part.id}`} className="block font-medium [overflow-wrap:anywhere]">
                        {part.label}
                      </span>
                      <span className="block text-sm text-mute">
                        {displaySize(part.lengthIn, settings.units)} × {displaySize(part.widthIn, settings.units)}
                      </span>
                      <span className="block text-[13px] text-mute">{sectionLabel(shownType(note))}</span>
                    </span>
                    <button
                      type="button"
                      aria-label={part.label + " follows the grain"}
                      aria-pressed={part.grain}
                      className={`ml-auto min-h-11 rounded-full border px-3 text-sm ${part.grain ? "border-saw bg-saw-soft" : "border-edge"}`}
                      onClick={() => changePart(part.id, { grain: !part.grain })}
                    >
                      {part.grain ? "Follows grain" : "Can turn"}
                    </button>
                    <QtyStepper
                      value={part.qty}
                      label={`Quantity of ${part.label}`}
                      onChange={(next) => changePart(part.id, { qty: next })}
                    />
                    <button
                      type="button"
                      className="min-h-11 rounded-full px-3 text-sm font-medium text-saw-ink"
                      aria-expanded={open}
                      aria-controls={`edit-${part.id}`}
                      aria-describedby={`piece-${part.id}`}
                      onClick={() => setEditing(open ? null : part.id)}
                    >
                      {open ? "Done" : "Edit"}
                    </button>
                    <button
                      type="button"
                      className="min-h-11 rounded-full px-3 text-sm"
                      aria-describedby={`piece-${part.id}`}
                      onClick={() => removePart(part.id)}
                    >
                      Remove
                    </button>
                  </div>
                  {open ? (
                    <PartEditor
                      part={part}
                      note={note}
                      cams={settings.cams}
                      units={settings.units}
                      onChange={(change) => changePart(part.id, change)}
                      onNote={(next) => {
                        checkCommand("pieces.update", { partId: part.id });
                        onDetails({ ...details, pieces: { ...details.pieces, [part.id]: next } });
                      }}
                      id={`edit-${part.id}`}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Dialog open={dialog === "type"} title="Type them" onClose={() => setDialog(null)}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Pieces
          <span className="flex gap-2">
            <input
              className="min-h-11 flex-1 rounded-card border border-edge bg-panel px-3"
              placeholder="6 shelves 14 x 36"
              value={shorthand}
              onChange={(event) => setShorthand(event.target.value)}
            />
            <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={addShorthand}>
              Add
            </button>
          </span>
        </label>
        {message && dialog === "type" ? <p className="mt-2 text-sm text-warn">{message}</p> : null}
      </Dialog>
      <Dialog
        open={dialog === "import"}
        title="Import Cabinet Vision"
        onClose={() => {
          setDialog(null);
          onImported();
        }}
      >
        <ImportPanel
          materials={materials}
          settings={settings}
          savedMap={materialMap}
          onAdd={(incoming, lines, map, filename) => {
            const imported = incoming.map((part) => ({ ...part, id: crypto.randomUUID() }));
            const hardware = lines.map((line) => ({ ...line, id: crypto.randomUUID() }));
            onParts([
              ...parts,
              ...imported.map(
                ({
                  materialId: _m,
                  colorId: _c,
                  section: _s,
                  thicknessIn: _t,
                  jobNumber: _j,
                  cvMaterialName: _n,
                  bandingCode: _b,
                  sizeIs: _z,
                  ...part
                }) => part,
              ),
            ]);
            const pieces = { ...details.pieces };
            for (const part of imported) {
              pieces[part.id] = {
                sourceFile: filename,
                section: part.section || "other",
                materialId: part.materialId || undefined,
                colorId: part.colorId || undefined,
              };
            }
            onDetails({ ...details, pieces, hardware: [...details.hardware, ...hardware] });
            onMap(map);
            onImported();
            setDialog(null);
          }}
        />
      </Dialog>
      <Dialog open={dialog === "hardware"} title="Hardware and services" onClose={() => setDialog(null)}>
        <div className="flex flex-col gap-5">
          <CamSettings parts={parts} details={details} rule={settings.cams} change={change} locked={locked} />
          <section className="flex flex-col gap-3 border-t border-line pt-4" aria-label="Other hardware">
            <h3 className="m-0 text-base font-semibold">Other hardware and services</h3>
            <HardwareEditor details={details} onDetails={onDetails} />
          </section>
        </div>
      </Dialog>
    </div>
  );
}

/** Name, type, size, grain, edge band and cams for one piece. Sizes save as you type. */
function PartEditor({
  part,
  note,
  cams,
  units,
  onChange,
  onNote,
  id,
}: {
  part: JobPart;
  note: PieceNote | undefined;
  cams: Settings["cams"];
  units: Settings["units"];
  onChange: (change: Partial<JobPart>) => void;
  onNote: (note: PieceNote) => void;
  id: string;
}) {
  const unit = units.display === "mm" ? "mm" : "in";
  const grain = useId();
  const edges = [0, 1, 2];
  const type = shownType(note);
  const byRule = camsByRule(pieceType(note), cams);
  return (
    <div id={id} className="mt-2 grid grid-cols-2 gap-2 border-t border-line pt-3 sm:grid-cols-4">
      <label className="col-span-2 flex flex-col gap-1 text-sm font-medium">
        Name
        <input
          key={part.label}
          defaultValue={part.label}
          className="min-h-11 rounded-card border border-edge bg-panel px-3 font-normal"
          onBlur={(event) => {
            const label = event.target.value.trim();
            if (label && label !== part.label) onChange({ label });
            else event.target.value = part.label;
          }}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Type
        <select
          className="min-h-11 rounded-card border border-edge bg-panel px-2 font-normal"
          value={type}
          onChange={(event) => onNote(withType(note, event.target.value))}
        >
          {SECTION_CHOICES.some((choice) => choice.value === type) ? null : <option value={type}>{type}</option>}
          {SECTION_CHOICES.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Cams on each
        <input
          key={String(note?.cams)}
          type="number"
          min={0}
          max={MAX_CAMS}
          step={1}
          defaultValue={note?.cams ?? ""}
          placeholder={`${byRule} by type`}
          className="min-h-11 min-w-0 rounded-card border border-edge bg-panel px-3 font-normal"
          onBlur={(event) => {
            const input = event.currentTarget;
            const next = input.value === "" ? undefined : input.valueAsNumber;
            if (!input.validity.valid) input.value = String(note?.cams ?? "");
            else if (next !== note?.cams) {
              const { cams: _own, ...rest } = note ?? { section: "other" };
              onNote(next === undefined ? rest : { ...rest, cams: next });
            }
          }}
        />
      </label>
      <SizeField
        label={`Length (${unit})`}
        units={units}
        valueInches={part.lengthIn}
        onInches={(value) => value && value > 0 && onChange({ lengthIn: value })}
      />
      <SizeField
        label={`Width (${unit})`}
        units={units}
        valueInches={part.widthIn}
        onInches={(value) => value && value > 0 && onChange({ widthIn: value })}
      />
      <label className="flex flex-col gap-1 text-sm font-medium">
        Long edges banded
        <select
          className="min-h-11 rounded-card border border-edge bg-panel px-2 font-normal"
          value={part.bandLong}
          onChange={(event) => onChange({ bandLong: Number(event.target.value) })}
        >
          {edges.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Short edges banded
        <select
          className="min-h-11 rounded-card border border-edge bg-panel px-2 font-normal"
          value={part.bandShort}
          onChange={(event) => onChange({ bandShort: Number(event.target.value) })}
        >
          {edges.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={grain} className="col-span-2 flex min-h-11 items-center gap-2 text-sm font-medium sm:col-span-4">
        <input
          id={grain}
          type="checkbox"
          className="size-5"
          checked={part.grain}
          onChange={(event) => onChange({ grain: event.target.checked })}
        />
        Keep the grain direction (do not turn this piece)
      </label>
    </div>
  );
}

function HardwareEditor({ details, onDetails }: { details: JobDetails; onDetails: (details: JobDetails) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {details.hardware.map((line) => (
        <p key={line.id} className="text-sm">
          {line.qty} × {line.label}
          {line.unitPrice == null ? " — price needed" : ` — $${line.unitPrice}`}
        </p>
      ))}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const label = String(data.get("label") ?? "").trim();
          const qty = Number(data.get("qty") || 1);
          const priceText = String(data.get("price") ?? "").trim();
          if (!label) return;
          onDetails({
            ...details,
            hardware: [
              ...details.hardware,
              { id: `hw-${crypto.randomUUID()}`, label, qty, unitPrice: priceText === "" ? null : Number(priceText) },
            ],
          });
          event.currentTarget.reset();
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Name
          <input name="label" className="min-h-11 rounded-card border border-edge bg-panel px-3" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Quantity
          <input
            name="qty"
            type="number"
            min="1"
            required
            defaultValue={1}
            className="min-h-11 w-20 rounded-card border border-edge bg-panel px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Price each
          <input
            name="price"
            type="number"
            min="0"
            step="0.01"
            className="min-h-11 w-28 rounded-card border border-edge bg-panel px-3"
          />
        </label>
        <button type="submit" className="min-h-11 self-end rounded-full border border-edge px-4">
          Add
        </button>
      </form>
    </div>
  );
}
