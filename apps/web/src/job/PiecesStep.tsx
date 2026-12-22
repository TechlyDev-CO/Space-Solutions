import { useState, type ReactNode } from "react";
import type { Material, Settings } from "@cabinet-studio/settings";
import { checkCommand, parseShorthand, type JobPart } from "@cabinet-studio/shop";
import type { JobDetails } from "../book";
import { ArchiveIcon, BoxIcon, DoorOpenIcon, RectangleHorizontalIcon, RectangleVerticalIcon, SplineIcon } from "../lib/icons";
import { Dialog } from "../ui/Dialog";
import { TypeTiles, type TileOption } from "../ui/TypeTiles";
import { displaySize } from "../copy";
import { SizeField } from "../ui/SizeField";
import { UnitSystem } from "../ui/UnitSystem";
import { PIECE_SECTIONS, sectionLabel } from "./catalog";
import { ExcelGrid } from "./ExcelGrid";
import { ImportPanel } from "./ImportPanel";

const ICONS: Record<string, ReactNode> = {
  horizontals: <RectangleHorizontalIcon />,
  verticals: <RectangleVerticalIcon />,
  doors: <DoorOpenIcon />,
  drawers: <ArchiveIcon />,
  corners: <SplineIcon />,
  other: <BoxIcon />,
};

const HINTS: Record<string, string> = {
  horizontals: "Shelves and tops",
  verticals: "Sides and dividers",
  doors: "Doors and drawer fronts",
  drawers: "Boxes that slide",
  corners: "Angled shelves",
  other: "Anything else",
};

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
  total: number | null;
  totalLabel: string;
}

export function PiecesStep({ importing, onImported, parts, details, materials, settings, materialMap, expert, onParts, onDetails, onMap, onAsk, onUnits, total, totalLabel }: PiecesStepProps) {
  const [section, setSection] = useState("horizontals");
  const [shorthand, setShorthand] = useState("");
  const [message, setMessage] = useState("");
  const [grid, setGrid] = useState(false);
  const [dialog, setDialog] = useState<"type" | "import" | "hardware" | null>(importing ? "import" : null);
  const tiles: TileOption[] = PIECE_SECTIONS.map((item) => ({
    id: item.id,
    label: item.label,
    icon: ICONS[item.id],
    hint: expert ? HINTS[item.id] : undefined,
  }));

  function addPart(part: JobPart, noteSection: string) {
    checkCommand("pieces.add", { label: part.label, lengthIn: part.lengthIn, widthIn: part.widthIn, qty: part.qty });
    onParts([...parts, part]);
    onDetails({ ...details, pieces: { ...details.pieces, [part.id]: { section: noteSection } } });
  }

  function submitPiece(form: HTMLFormElement) {
    const data = new FormData(form);
    const label = String(data.get("label") ?? "").trim();
    const lengthIn = Number(data.get("length"));
    const widthIn = Number(data.get("width"));
    const qty = Number(data.get("qty"));
    if (!label || !(lengthIn > 0) || !(widthIn > 0) || !Number.isInteger(qty) || qty < 1 || qty > 5000) {
      setMessage("Name, length, width, and quantity are required.");
      return;
    }
    addPart(
      { id: `p-${crypto.randomUUID()}`, label, lengthIn, widthIn, qty, grain: false, bandLong: 0, bandShort: 0 },
      section,
    );
    form.reset();
    setMessage("");
  }

  function addShorthand() {
    const parsed = parseShorthand(shorthand);
    if ("error" in parsed) {
      setMessage(parsed.error);
      return;
    }
    addPart(
      { id: `p-${crypto.randomUUID()}`, ...parsed, grain: false, bandLong: 0, bandShort: 0 },
      section,
    );
    setShorthand("");
    setMessage("");
    setDialog(null);
  }

  const warnings = parts.filter((part) => {
    const material = materials.find((item) => item.id === (details.pieces[part.id]?.materialId || details.boxMaterialId)) ?? materials[0];
    const sheet = material?.sheets[0];
    if (!sheet) return false;
    return part.lengthIn > sheet.lengthIn || part.widthIn > sheet.widthIn;
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold">Pieces</h2>
        <div className="flex rounded-full border border-edge p-1" role="group" aria-label="Piece view">
          <button type="button" className={`min-h-11 rounded-full px-4 ${grid ? "" : "bg-saw text-white"}`} aria-pressed={!grid} onClick={() => setGrid(false)}>List</button>
          <button type="button" className={`min-h-11 rounded-full px-4 ${grid ? "bg-saw text-white" : ""}`} aria-pressed={grid} onClick={() => setGrid(true)}>Excel view</button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={() => setDialog("type")}>Type them</button>
        <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={() => setDialog("import")}>Import a file</button>
        <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={onAsk}>Describe to Claude</button>
        <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={() => setDialog("hardware")}>Hardware</button>
      </div>
      <details><summary>Measurement settings</summary><UnitSystem name="piece-units" units={settings.units} onChange={onUnits} /></details>
      {grid ? <ExcelGrid parts={parts} details={details} materials={materials} units={settings.units} total={total} totalLabel={totalLabel} onParts={onParts} onDetails={onDetails} /> : null}
      {grid ? null : (
      <>
      <TypeTiles name="piece-type" legend="What kind of piece?" tiles={tiles} value={section} onChange={setSection} />
      <form
        className="grid gap-2 sm:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          submitPiece(event.currentTarget);
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-4">
          Name
          <input name="label" required className="min-h-11 rounded-card border border-edge bg-panel px-3" />
        </label>
        <SizeField label="Length" name="length" required units={settings.units} />
        <SizeField label="Width" name="width" required units={settings.units} />
        <label className="flex flex-col gap-1 text-sm font-medium">
          Quantity
          <input name="qty" required inputMode="numeric" defaultValue={1} className="min-h-11 rounded-card border border-edge bg-panel px-3" />
        </label>
        <button type="submit" className="min-h-11 rounded-full bg-saw px-4 font-semibold text-white">Add piece</button>
      </form>
      {message && dialog !== "type" ? <p className="text-sm text-warn">{message}</p> : null}
      {warnings.length ? (
        <p className="rounded-card bg-warn-soft px-3 py-2 text-sm text-warn">Please check: {warnings.map((part) => part.label).join(", ")} may be bigger than the first sheet of that material.</p>
      ) : null}
      {parts.length === 0 ? <p className="text-sm text-mute">No pieces yet.</p> : null}
      <ul className="flex flex-col gap-2">
        {parts.map((part) => {
          const note = details.pieces[part.id];
          return (
            <li key={part.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-edge bg-panel px-3 py-2">
              <span>
                <span className="font-medium">{part.label}</span>
                <span className="text-mute"> {displaySize(part.lengthIn, settings.units)} × {displaySize(part.widthIn, settings.units)} × {part.qty}</span>
                <span className="block text-[13px] text-mute">{sectionLabel(note?.section || "other")}</span>
              </span>
              <button
                type="button"
                aria-label={part.label + " follows the grain"}
                aria-pressed={part.grain}
                className={`ml-auto min-h-11 rounded-full border px-3 text-sm ${part.grain ? "border-saw bg-saw-soft" : "border-edge"}`}
                onClick={() => onParts(parts.map((item) => (item.id === part.id ? { ...item, grain: !item.grain } : item)))}
              >
                {part.grain ? "Follows grain" : "Can turn"}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-full px-3 text-sm"
                onClick={() => {
                  checkCommand("pieces.remove", { partId: part.id });
                  onParts(parts.filter((item) => item.id !== part.id));
                  const pieces = { ...details.pieces };
                  delete pieces[part.id];
                  onDetails({ ...details, pieces });
                }}
              >
                Remove
              </button>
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
            <input className="min-h-11 flex-1 rounded-card border border-edge bg-panel px-3" placeholder="6 shelves 14 x 36" value={shorthand} onChange={(event) => setShorthand(event.target.value)} />
            <button type="button" className="min-h-11 rounded-full border border-edge px-4" onClick={addShorthand}>Add</button>
          </span>
        </label>
        {message && dialog === "type" ? <p className="mt-2 text-sm text-warn">{message}</p> : null}
      </Dialog>
      <Dialog open={dialog === "import"} title="Import Cabinet Vision" onClose={() => {setDialog(null); onImported();}}>
        <ImportPanel
          materials={materials}
          settings={settings}
          savedMap={materialMap}
          onAdd={(incoming, lines, map) => {
            const imported=incoming.map(part=>({...part,id:crypto.randomUUID()}));
            const hardware=lines.map(line=>({...line,id:crypto.randomUUID()}));
            onParts([...parts, ...imported.map(({ materialId: _m, colorId: _c, section: _s, thicknessIn: _t, jobNumber: _j, cvMaterialName: _n, bandingCode: _b, sizeIs: _z, ...part }) => part)]);
            const pieces = { ...details.pieces };
            for (const part of imported) {
              pieces[part.id] = { section: part.section || "other", materialId: part.materialId || undefined, colorId: part.colorId || undefined };
            }
            onDetails({ ...details, pieces, hardware: [...details.hardware, ...hardware] });
            onMap(map);
            onImported();
            setDialog(null);
          }}
        />
      </Dialog>
      <Dialog open={dialog === "hardware"} title="Hardware and services" onClose={() => setDialog(null)}>
        <HardwareEditor details={details} onDetails={onDetails} />
      </Dialog>
    </div>
  );
}

function HardwareEditor({ details, onDetails }: { details: JobDetails; onDetails: (details: JobDetails) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {details.hardware.map((line) => (
        <p key={line.id} className="text-sm">{line.qty} × {line.label}{line.unitPrice == null ? " — price needed" : ` — $${line.unitPrice}`}</p>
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
            hardware: [...details.hardware, { id: `hw-${crypto.randomUUID()}`, label, qty, unitPrice: priceText === "" ? null : Number(priceText) }],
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
          <input name="qty" type="number" min="1" required defaultValue={1} className="min-h-11 w-20 rounded-card border border-edge bg-panel px-3" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Price each
          <input name="price" type="number" min="0" step="0.01" className="min-h-11 w-28 rounded-card border border-edge bg-panel px-3" />
        </label>
        <button type="submit" className="min-h-11 self-end rounded-full border border-edge px-4">Add</button>
      </form>
    </div>
  );
}
