import { sheetPrice, type Material } from "@cabinet-studio/settings";
import type { JobDetails } from "../book";
import { PriceNeeded } from "../ui/PriceNeeded";
import { usd } from "./money";

interface CustomerStepProps {
  clientName: string;
  projectName: string;
  materials: Material[];
  details: JobDetails;
  onChange: (details: JobDetails) => void;
}

function Swatches({
  material,
  colorId,
  onPick,
}: {
  material: Material | undefined;
  colorId: string;
  onPick: (colorId: string) => void;
}) {
  if (!material) return <p className="text-sm text-mute">Add a material in the shop first.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {material.colors.map((color) => {
        const price = material.sheets[0] ? sheetPrice(material, color.id, material.sheets[0].id) : null;
        const selected = color.id === colorId;
        return (
          <button
            key={color.id}
            type="button"
            aria-pressed={selected}
            className={`flex min-h-11 items-center gap-2 rounded-full border px-3 ${selected ? "border-saw bg-saw-soft" : "border-edge bg-panel"}`}
            onClick={() => onPick(color.id)}
          >
            <span className="size-4 rounded-full border border-edge" style={{ background: color.swatch }} />
            <span>{color.name}</span>
            {price == null ? <PriceNeeded /> : <span className="text-mute">{usd.format(price)} / sheet</span>}
          </button>
        );
      })}
    </div>
  );
}

export function CustomerStep({ clientName, projectName, materials, details, onChange }: CustomerStepProps) {
  const box = materials.find((item) => item.id === details.boxMaterialId) ?? materials[0];
  const front = materials.find((item) => item.id === details.frontMaterialId) ?? box;
  function set<K extends keyof JobDetails>(key: K, value: JobDetails[K]) {
    onChange({ ...details, [key]: value });
  }
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-2xl font-semibold">Project details</h2>
        <p className="text-mute">{clientName}</p>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Quote name</span>
        <input className="min-h-11 rounded-card border border-edge bg-panel px-3" placeholder={projectName} value={details.quoteName} onChange={(event) => set("quoteName", event.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Phone</span>
        <input className="min-h-11 rounded-card border border-edge bg-panel px-3" value={details.phone} onChange={(event) => set("phone", event.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Address</span>
        <input className="min-h-11 rounded-card border border-edge bg-panel px-3" value={details.address} onChange={(event) => set("address", event.target.value)} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Boxes</legend>
        <select
          className="min-h-11 rounded-card border border-edge bg-panel px-3"
          value={box?.id ?? ""}
          onChange={(event) => {
            const next = materials.find((item) => item.id === event.target.value);
            onChange({
              ...details,
              boxMaterialId: event.target.value,
              boxColorId: next?.colors[0]?.id ?? "",
            });
          }}
        >
          {materials.map((item) => (
            <option key={item.id} value={item.id}>{item.name}{details.projectMaterials?.includes(item) ? " · Project stock" : ""}</option>
          ))}
        </select>
        <Swatches material={box} colorId={details.boxColorId || box?.colors[0]?.id || ""} onPick={(colorId) => set("boxColorId", colorId)} />
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Fronts</legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`min-h-11 rounded-full border px-4 ${details.frontsSame ? "border-saw bg-saw-soft" : "border-edge"}`} onClick={() => set("frontsSame", true)}>Same as the boxes</button>
          <button type="button" className={`min-h-11 rounded-full border px-4 ${details.frontsSame ? "border-edge" : "border-saw bg-saw-soft"}`} onClick={() => set("frontsSame", false)}>Another material or color</button>
        </div>
        {details.frontsSame ? null : (
          <>
            <select
              className="min-h-11 rounded-card border border-edge bg-panel px-3"
              value={front?.id ?? ""}
              onChange={(event) => {
                const next = materials.find((item) => item.id === event.target.value);
                onChange({ ...details, frontMaterialId: event.target.value, frontColorId: next?.colors[0]?.id ?? "" });
              }}
            >
              {materials.map((item) => (
                <option key={item.id} value={item.id}>{item.name}{details.projectMaterials?.includes(item) ? " · Project stock" : ""}</option>
              ))}
            </select>
            <Swatches material={front} colorId={details.frontColorId || front?.colors[0]?.id || ""} onPick={(colorId) => set("frontColorId", colorId)} />
          </>
        )}
      </fieldset>
    </div>
  );
}
