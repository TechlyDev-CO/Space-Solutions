import { useState } from "react";
import type { Material } from "@cabinet-studio/settings";
import type { JobPart } from "@cabinet-studio/shop";
import type { JobDetails } from "../book";
import { btnPrimary, btnQuiet } from "../ui/cls";
import { checkRun, cutParts, panels, suggestLayout, type RunDesign } from "./design";
import { Presentation, sceneFor } from "./Presentation";
import { useAi } from "../ai/context";
import { useRoutedConnection } from "../ai/useConnection";

export function Designer({
  parts,
  details,
  materials,
  onApply,
  exampleBrief,
}: {
  exampleBrief?: string;
  parts: JobPart[];
  details: JobDetails;
  materials: Material[];
  onApply: (parts: JobPart[], details: JobDetails) => void;
}) {
  const box = materials.find((m) => m.id === details.boxMaterialId) ?? materials[0];
  const front = details.frontsSame ? box : materials.find((m) => m.id === details.frontMaterialId);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const saved = details.run;
    return Object.fromEntries(
      ["width", "height", "depth", "roomDepth", "count", "shelves"].map((k) => [
        k,
        String(saved?.[k as keyof RunDesign] ?? (k === "count" ? 1 : k === "shelves" ? 1 : "")),
      ]),
    );
  });
  const [doors, setDoors] = useState(details.run?.doors ?? false);
  const { openConnect } = useAi();
  const connection = useRoutedConnection("layout");
  const [brief, setBrief] = useState(exampleBrief ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<RunDesign>();
  const run = {
    width: +values.width,
    height: +values.height,
    depth: +values.depth,
    roomDepth: +values.roomDepth,
    count: +values.count,
    shelves: +values.shelves,
    doors,
    thickness: box?.thicknessIn,
  };
  const existing = parts.filter((p) => !details.generated || !p.id.startsWith("run-"));
  const visualOnly = !details.generated && existing.length > 0;
  async function review(ai: boolean) {
    setMessage("");
    setPreview(undefined);
    const error = checkRun(run);
    if (error) return setMessage(error);
    if (ai && !connection) return openConnect();
    if (ai && !brief.trim()) return setMessage("Add your design brief, or preview your own layout.");
    setBusy(true);
    try {
      const result = ai ? await suggestLayout(connection!, brief, run) : { run, explanation: "" };
      setMessage(result.explanation);
      setPreview(result.run);
      setValues({ ...values, count: String(result.run.count), shelves: String(result.run.shelves) });
      setDoors(result.run.doors);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The layout could not be generated.");
    } finally {
      setBusy(false);
    }
  }
  function apply(r: RunDesign) {
    if (visualOnly) return onApply(parts, { ...details, run: r, generated: false });
    const generated = cutParts(r);
    const pieces = Object.fromEntries(Object.entries(details.pieces).filter(([id]) => !id.startsWith("run-")));
    panels(r).forEach((panel, i) => {
      pieces[generated[i].id] = { section: panel.section };
      const stock = panel.section === "doors" ? front : box;
      if (stock && details.projectMaterials?.includes(stock)) {
        generated[i].grain = false; // The project stock controls rotation.
        if (stock.band.name === "None") generated[i].bandLong = generated[i].bandShort = 0;
      }
    });
    const hardware = details.hardware.filter((item) => item.id !== "run-hinges");
    if (r.doors)
      hardware.push({
        id: "run-hinges",
        label: "Door hardware set",
        qty: r.count,
        unitPrice: details.hardware.find((h) => h.id === "run-hinges")?.unitPrice ?? null,
      });
    onApply([...existing, ...generated], { ...details, run: r, generated: true, pieces, hardware });
  }
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold">Design a cabinet run</h2>
      <p>
        {visualOnly
          ? "Your parts stay unchanged. Enter the layout separately for the client presentation."
          : "Measure the usable width after fillers. Choose a straight run of equal cabinets with fixed shelves."}
      </p>
      <fieldset
        disabled={busy}
        className="studio-form studio-panel"
        onChange={() => {
          setMessage("");
          setPreview(undefined);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3 grid-cols-2">
          {Object.entries({
            width: "Run width (in)",
            height: "Case height (in)",
            depth: "Case depth (in)",
            roomDepth: "Room depth (in)",
            count: "Cabinets",
            shelves: "Shelves per cabinet",
          }).map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                type="number"
                step="any"
                value={values[field]}
                onChange={(e) => setValues({ ...values, [field]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={doors} onChange={(e) => setDoors(e.target.checked)} />
          One overlay door per cabinet
        </label>
        <p className="text-sm text-mute">
          {box?.name} · {run.thickness}″ stock, full-thickness applied back, flush sides and 1/16″ door reveals. Verify
          joinery, support, anchoring and hardware before cutting. No plinth, fillers or countertop included.
        </p>
        <label>
          What should fit here?
          <textarea
            readOnly={!!exampleBrief}
            rows={2}
            placeholder="Open pantry for tall jars with room for baskets below"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
          />
        </label>
        {!exampleBrief && !connection && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={openConnect}>
              Connect your AI
            </button>
          </div>
        )}
        {!exampleBrief && connection && (
          <p className="text-sm text-mute">
            Suggest layout sends only this brief and your dimensions and layout choices to {connection.label} ({connection.model}), using your connection.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {!exampleBrief && (
            <button className={btnPrimary} onClick={() => void review(true)}>
              {busy ? "Designing…" : "Suggest layout with AI"}
            </button>
          )}
          <button className={exampleBrief ? btnPrimary : btnQuiet} onClick={() => void review(false)}>
            Preview my layout
          </button>
        </div>
      </fieldset>
      {message && <p role="status">{message}</p>}
      {preview && (
        <>
          <Presentation scene={sceneFor(details, materials, preview)!} />
          {preview.doors && front?.thicknessIn !== preview.thickness ? (
            <p role="alert">Use the same thickness for fronts and boxes.</p>
          ) : (
            <button className={btnPrimary} onClick={() => apply(preview)}>
              {visualOnly
                ? "Save presentation layout"
                : (details.generated ? "Replace generated pieces with " : "Create ") + panels(preview).length + " pieces"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
