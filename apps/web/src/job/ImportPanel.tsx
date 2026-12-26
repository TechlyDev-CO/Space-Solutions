import { useState } from "react";
import type { Material, Settings } from "@cabinet-studio/settings";
import {
  checkCommand,
  colladaMaterialKey,
  colladaToJobParts,
  createImportSource,
  cvRowsToJobParts,
  matchMaterials,
  parseCollada,
  parseParts,
  prepareCollada,
  priceColladaHardware,
  type ColladaModel,
  type CvHardwareRow,
  type CvJobPart,
  type CvRow,
  type HardwarePrice,
  type PartitionMode,
} from "@cabinet-studio/shop";
import type { HardwareLine } from "../book";
import { PriceNeeded } from "../ui/PriceNeeded";

interface ImportPanelProps {
  guided?: boolean;
  materials: Material[];
  settings: Settings;
  savedMap: Record<string, { materialId: string; colorId: string }>;
  onAdd: (
    parts: CvJobPart[],
    hardware: HardwareLine[],
    map: Record<string, { materialId: string; colorId: string }>,
    filename: string,
  ) => void;
}

type Review = {
  filename: string;
  rows: CvRow[];
  hardware: CvHardwareRow[];
  errors: string[];
  map: Record<string, { materialId: string; colorId: string }>;
  names: string[];
};

type DaeReview = {
  filename: string;
  raw: ColladaModel;
  sectionNames: Record<string, string>;
  partitions: PartitionMode;
  map: Record<string, { materialId: string; colorId: string }>;
  prices: Record<string, string>;
};

const CVJ_NOTE = "This importer can’t read a native .cvj job. Export the 3D model as Collada (.dae) or export a CUT file.";

export function ImportPanel({ guided, materials, settings, savedMap, onAdd }: ImportPanelProps) {
  const [kind, setKind] = useState<"csv" | "cut" | "dae" | "cvj">("csv");
  const [units, setUnits] = useState(settings.import.cvUnits);
  const [note, setNote] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [dae, setDae] = useState<DaeReview | null>(null);
  const catalog = materials.map((item) => ({
    id: item.id,
    name: item.name,
    grain: item.grain,
    colors: item.colors.map((color) => ({ id: color.id, name: color.name })),
  }));

  function choose(next: "csv" | "cut" | "dae" | "cvj") {
    setKind(next);
    setReview(null);
    setDae(null);
    setNote(next === "cvj" ? CVJ_NOTE : "");
  }

  async function readFile(file: File) {
    setReview(null);
    setDae(null);
    if (file.size > 20_000_000) return setNote("Choose an export under 20 MB.");
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".cvj") || kind === "cvj") {
      setReview(null);
      setDae(null);
      setNote(CVJ_NOTE);
      return;
    }
    if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
      setReview(null);
      setDae(null);
      setNote(
        "Save the workbook as CSV, then drop that file. The column names are part, length, width, qty, grain, band long, band short.",
      );
      return;
    }
    const text = await file.text();
    if (kind === "dae" || lower.endsWith(".dae")) {
      const raw = parseCollada(text);
      const map = { ...savedMap };
      const sections = raw.sections.filter((section) => raw.pieces.some((piece) => piece.sectionId === section.id)).length;
      setReview(null);
      setDae({ raw, filename: file.name, sectionNames: {}, partitions: "keep", map, prices: {} });
      setNote(
        raw.errors[0] ??
          `${raw.pieces.reduce((sum, piece) => sum + piece.qty, 0)} pieces in ${sections} sections. Length is the grain direction. Pick a material for each part.`,
      );
      return;
    }
    if (kind === "cut" || lower.endsWith(".cut")) {
      if (guided) setKind("cut");
      const parsed = createImportSource("cut", {
        units,
        sizeIs: settings.import.cvSizeIs,
      }).parse(text);
      const names = [...new Set(parsed.rows.map((row) => row.materialName).filter(Boolean))];
      const matches = matchMaterials(names, catalog, savedMap);
      const map = { ...savedMap };
      for (const match of matches) {
        if (match.materialId && match.colorId) map[match.cvName] = { materialId: match.materialId, colorId: match.colorId };
      }
      setDae(null);
      setReview({ filename: file.name, rows: parsed.rows, hardware: parsed.hardware, errors: parsed.errors, map, names });
      setNote(
        parsed.errors[0] ??
          `${parsed.rows.length} part row${parsed.rows.length === 1 ? "" : "s"}, ${parsed.hardware.length} hardware line${parsed.hardware.length === 1 ? "" : "s"}.`,
      );
      return;
    }
    const csv = parseParts(text);
    setReview(null);
    setDae(null);
    setNote(csv.errors[0] ?? "");
    if (csv.parts.length && !csv.errors.length) {
      checkCommand("import.file", { text });
      onAdd(
        csv.parts.map((part) => ({
          ...part,
          materialId: "",
          colorId: "",
          section: "other",
          thicknessIn: 0,
          jobNumber: "",
          cvMaterialName: "",
          bandingCode: "",
          sizeIs: "finished",
        })),
        [],
        savedMap,
        file.name,
      );
    }
  }

  function checkStock(parts: CvJobPart[]) {
    const changes = new Set<string>();
    for (const part of parts) {
      const material = materials.find((item) => item.id === part.materialId);
      if (!material?.colors.some((color) => color.id === part.colorId)) {
        setNote("Choose a current material and finish for " + part.label + ".");
        return false;
      }
      if (part.thicknessIn > 0 && Math.abs(material.thicknessIn - part.thicknessIn) > 0.00001)
        changes.add(part.thicknessIn + "″ in the export → " + material.name + " (" + material.thicknessIn + "″)");
    }
    return (
      !changes.size ||
      window.confirm(
        "Stock thickness differs. Check joinery and dimensions before cutting. Keep the exported sizes?\n" +
          [...changes].join("\n"),
      )
    );
  }

  function addCut() {
    if (!review || review.errors.length || !review.rows.length) return;
    const converted = cvRowsToJobParts(review.rows, review.map);
    if (converted.unmappedNames.length) {
      setNote(`Pick a material for ${converted.unmappedNames.join(", ")} before adding the pieces.`);
      return;
    }
    const hardware: HardwareLine[] = review.hardware.map((line) => ({
      id: `hw-${line.line}`,
      label: line.name || "Hardware",
      qty: line.qty,
      unitPrice: null,
    }));
    if (!checkStock(converted.parts)) return;
    checkCommand("import.cabinet_vision", { rows: review.rows.length });
    onAdd(converted.parts, hardware, review.map, review.filename);
    setReview(null);
    setNote(`Added ${converted.parts.length} pieces.`);
  }

  function addDae() {
    if (!dae) return;
    const prepared = prepareCollada(dae.raw, { sectionNames: dae.sectionNames, partitions: dae.partitions });
    const converted = colladaToJobParts(prepared, dae.map, catalog);
    if (converted.unmapped.length) {
      setNote(`Pick a material for ${converted.unmapped.join(", ")} before adding the pieces.`);
      return;
    }
    const book: HardwarePrice[] = Object.entries(dae.prices).map(([match, raw]) => ({
      match,
      unitPrice: raw.trim() === "" || !Number.isFinite(Number(raw)) || Number(raw) < 0 ? null : Number(raw),
    }));
    const hardware: HardwareLine[] = priceColladaHardware(prepared, book).map((line, index) => ({
      id: `dae-hw-${index + 1}`,
      label: `${line.section}: ${line.label}`,
      qty: line.qty,
      unitPrice: line.unitPrice,
    }));
    if (!checkStock(converted.parts)) return;
    checkCommand("import.cabinet_vision", { filename: "job.dae", pieces: prepared.pieces.length });
    onAdd(converted.parts, hardware, dae.map, dae.filename);
    setDae(null);
    setNote(`Added ${converted.parts.length} pieces.`);
  }

  const prepared = dae ? prepareCollada(dae.raw, { sectionNames: dae.sectionNames, partitions: dae.partitions }) : null;
  const daeKeys = prepared ? materialKeys(prepared) : [];
  const daeHardware = prepared ? priceColladaHardware(prepared, bookFrom(dae?.prices ?? {})) : [];

  return (
    <div className="flex flex-col gap-3 rounded-card border border-edge bg-panel p-4">
      {(!guided || kind==="csv") && <p>
        Export parts from Cabinet Vision as CUT or Collada. For CSV, use inches and the columns part, length, width, qty,
        grain, band long and band short.
      </p>}
      {(!guided || kind==="cut") && <label className="text-sm">
        CUT source units{" "}
        <select
          className="studio-input"
          value={units}
          onChange={(e) => {
            setUnits(e.target.value as typeof units);
            choose(kind);
          }}
        >
          <option value="in">Inches</option>
          <option value="mm">Millimeters</option>
        </select>
      </label>}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["csv", "CSV"],
            ["cut", "Cabinet Vision CUT"],
            ["dae", "Collada (.dae)"],
            ["cvj", "Cabinet Vision job (.cvj)"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`min-h-11 rounded-full border px-3 ${kind === id ? "border-saw bg-saw-soft" : "border-edge"}`}
            onClick={() => choose(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <input
        className="text-sm max-w-full file:mr-3 file:rounded-lg file:bg-saw file:p-3 file:text-white"
        aria-label="Cabinet export"
        type="file"
        accept={
          kind === "cut"
            ? ".cut,.txt,.csv"
            : kind === "dae"
              ? ".dae"
              : kind === "cvj"
                ? ".cvj"
                : ".cut,.dae,.cvj,.csv,.txt,.xlsx,.xls"
        }
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void readFile(file).catch(() => setNote("Could not read the file. Check the export format."));
          event.target.value = "";
        }}
      />
      {note ? <p className="text-sm text-mute">{note}</p> : null}
      {review ? (
        <div className="flex flex-col gap-3">
          {review.names.map((name) => {
            const picked = review.map[name];
            return (
              <label key={name} className="flex flex-col gap-1 text-sm">
                <span>
                  {name}
                  {picked ? "" : " — pick one"}
                </span>
                <MaterialSelect
                  materials={materials}
                  value={picked}
                  onChange={(materialId, colorId) =>
                    setReview({ ...review, map: { ...review.map, [name]: { materialId, colorId } } })
                  }
                />
              </label>
            );
          })}
          {review.hardware.length ? (
            <p className="text-sm">
              Hardware becomes lines with <PriceNeeded /> until you type a price.
            </p>
          ) : null}
          <button
            type="button"
            className="min-h-11 self-start rounded-full bg-saw px-4 font-semibold text-white"
            disabled={!!review.errors.length || !review.rows.length}
            onClick={addCut}
          >
            Add pieces
          </button>
        </div>
      ) : null}
      {dae && prepared ? (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span>Partitions</span>
            <select
              className="min-h-11 rounded-card border border-edge bg-bg px-2"
              value={dae.partitions}
              onChange={(event) => setDae({ ...dae, partitions: event.target.value as PartitionMode })}
            >
              <option value="keep">Keep each section from the file</option>
              <option value="neighbor">Fold a partitions-only section into the next cabinet</option>
              <option value="group">Put every partition in one Partitions section</option>
            </select>
          </label>
          {prepared.sections
            .filter((section) => prepared.pieces.some((piece) => piece.sectionId === section.id))
            .map((section) => (
              <label key={section.id} className="flex flex-col gap-1 text-sm">
                <span>{section.name}</span>
                <input
                  className="min-h-11 rounded-card border border-edge bg-bg px-2"
                  value={dae.sectionNames[section.id] ?? section.name}
                  onChange={(event) =>
                    setDae({ ...dae, sectionNames: { ...dae.sectionNames, [section.id]: event.target.value } })
                  }
                />
              </label>
            ))}
          <p className="text-sm text-mute">Length stays the grain direction. A material with grain locks rotation.</p>
          {daeKeys.map((name) => {
            const picked = dae.map[name];
            return (
              <label key={name} className="flex flex-col gap-1 text-sm">
                <span>
                  {name}
                  {picked ? "" : " — pick one"}
                </span>
                <MaterialSelect
                  materials={materials}
                  value={picked}
                  onChange={(materialId, colorId) =>
                    setDae({ ...dae, map: { ...dae.map, [name]: { materialId, colorId } } })
                  }
                />
              </label>
            );
          })}
          {daeHardware.length ? (
            <p className="text-sm">
              Hardware prices stay <PriceNeeded /> until you type one. Drawer guides are one pair per drawer, not one line
              per guide member.
            </p>
          ) : null}
          {daeHardware.map((line) => (
            <label key={`${line.section}:${line.kind}:${line.label}`} className="flex flex-col gap-1 text-sm">
              <span>
                {line.section}: {line.label} × {line.qty}
              </span>
              <input
                className="min-h-11 rounded-card border border-edge bg-bg px-2"
                inputMode="decimal"
                type="number"
                min="0"
                step="0.01"
                placeholder="Price each"
                aria-label={`${line.label} price`}
                value={dae.prices[line.kind] ?? ""}
                onChange={(event) => setDae({ ...dae, prices: { ...dae.prices, [line.kind]: event.target.value } })}
              />
            </label>
          ))}
          <button
            type="button"
            className="min-h-11 self-start rounded-full bg-saw px-4 font-semibold text-white"
            disabled={!!dae.raw.errors.length || !prepared.pieces.length}
            onClick={addDae}
          >
            Add pieces
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MaterialSelect({
  materials,
  value,
  onChange,
}: {
  materials: Material[];
  value?: { materialId: string; colorId: string };
  onChange: (materialId: string, colorId: string) => void;
}) {
  return (
    <select
      className="min-h-11 rounded-card border border-edge bg-bg px-2"
      value={value ? `${value.materialId}:${value.colorId}` : ""}
      onChange={(event) => {
        const [materialId, colorId] = event.target.value.split(":");
        if (materialId && colorId) onChange(materialId, colorId);
      }}
    >
      <option value="">Pick a material</option>
      {materials.flatMap((item) =>
        item.colors.map((color) => (
          <option key={`${item.id}:${color.id}`} value={`${item.id}:${color.id}`}>
            {item.name}, {color.name}
          </option>
        )),
      )}
    </select>
  );
}

function materialKeys(model: ColladaModel): string[] {
  return [...new Set(model.pieces.map((piece) => colladaMaterialKey(piece)))];
}

function bookFrom(prices: Record<string, string>): HardwarePrice[] {
  return Object.entries(prices).map(([match, raw]) => ({
    match,
    unitPrice: raw.trim() === "" || !Number.isFinite(Number(raw)) || Number(raw) < 0 ? null : Number(raw),
  }));
}
