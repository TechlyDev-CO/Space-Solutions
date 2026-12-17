import { useState } from "react";
import { addSheetSize, priceKey, sheetPrice, validateMaterial, type Material, type Settings } from "@cabinet-studio/settings";
import { checkCommand } from "@cabinet-studio/shop";
import { displaySize } from "../copy";
import { PriceNeeded } from "../ui/PriceNeeded";
import { SizeField } from "../ui/SizeField";
import { UnitSystem } from "../ui/UnitSystem";

const KINDS = ["melamine", "plywood", "mdf", "veneer", "solid_wood", "laminate", "high_gloss", "other"] as const;

interface MaterialsScreenProps {
  readOnly?: boolean;
  materials: Material[];
  units: Settings["units"];
  onUnits: (units: Settings["units"]) => void;
  onChange: (materials: Material[]) => void;
  onBack?: () => void;
  mode?: "book" | "materials";
}

export function MaterialsScreen({ readOnly, materials, units, onUnits, onChange, onBack, mode = "book" }: MaterialsScreenProps) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  function update(id: string, next: Material) {
    onChange(materials.map((item) => (item.id === id ? next : item)));
  }
  return (
    <div className="ss-ui mx-auto flex w-full max-w-3xl flex-col gap-4">
      {onBack ? (
        <button type="button" className="min-h-11 self-start rounded-full border border-edge px-4" onClick={onBack}>Back to the shop</button>
      ) : null}
      <h2 className="text-3xl font-semibold">{mode === "book" ? "Price book" : "Materials"}</h2>
      {readOnly ? <p>Only the owner can edit the shop catalog. Set project rates in Price.</p> : <UnitSystem name="material-units" units={units} onChange={onUnits} />}
      <label className="flex flex-col gap-1 text-sm">
        Search the price book
        <input className="min-h-11 rounded-control border border-edge px-3" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {materials.filter((material) => !needle || material.name.toLowerCase().includes(needle) || material.colors.some((color) => color.name.toLowerCase().includes(needle))).map((material) => {
        const problems = validateMaterial(material);
        return (
          <article key={material.id} className="flex flex-col gap-3 rounded-card border border-edge bg-panel p-4">
            <header>
              <h2 className="text-xl font-semibold">{material.name}</h2>
              <p className="text-sm text-mute">{material.kind}, {material.thicknessIn} in{material.grain ? ", grain" : ""}</p>
            </header>
            {problems.map((problem) => <p key={problem} className="text-sm text-warn">{problem}</p>)}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1">Color</th>
                    {material.sheets.map((size) => <th key={size.id} className="py-1">{displaySize(size.lengthIn, units)} × {displaySize(size.widthIn, units)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {material.colors.filter((color) => !needle || material.name.toLowerCase().includes(needle) || color.name.toLowerCase().includes(needle)).map((color) => (
                    <tr key={color.id}>
                      <th scope="row" className="py-1 font-medium">
                        <span className="mr-2 inline-block size-3 rounded-full border border-edge" style={{ background: color.swatch }} />
                        {color.name}
                      </th>
                      {material.sheets.map((size) => {
                        const price = sheetPrice(material, color.id, size.id);
                        return (
                          <td key={size.id} className="py-1">
                            <input
                              disabled={readOnly}
                              aria-label={`${color.name} ${displaySize(size.lengthIn, units)} by ${displaySize(size.widthIn, units)} price, dollars`}
                              className="min-h-11 w-24 rounded-card border border-edge px-2"
                              placeholder="Price needed"
                              defaultValue={price ?? ""}
                              onBlur={(event) => {
                                const text = event.target.value.trim();
                                const next = text === "" ? null : Number(text);
                                checkCommand("materials.set_price", { materialId: material.id, colorId: color.id, sheetId: size.id, price: next });
                                update(material.id, {
                                  ...material,
                                  prices: { ...material.prices, [priceKey(color.id, size.id)]: Number.isFinite(next) ? next : null },
                                });
                              }}
                            />
                            {price == null ? <PriceNeeded className="ml-2" /> : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {mode === "materials" && !readOnly ? (
            <>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const name = String(data.get("name") ?? "").trim();
                if (!name) return;
                update(material.id, {
                  ...material,
                  colors: [...material.colors, { id: `c-${crypto.randomUUID()}`, name, swatch: String(data.get("swatch") || "#cccccc"), supplierCode: String(data.get("code") || "") }],
                });
                event.currentTarget.reset();
              }}
            >
              <input name="name" placeholder="New color" className="min-h-11 rounded-card border border-edge px-2" />
              <input name="swatch" type="color" aria-label="Swatch" className="size-11" />
              <input name="code" placeholder="Supplier code" className="min-h-11 rounded-card border border-edge px-2" />
              <button type="submit" className="min-h-11 rounded-full border border-edge px-3">Add color</button>
            </form>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const lengthIn = Number(data.get("length"));
                const widthIn = Number(data.get("width"));
                if (lengthIn <= 0 || widthIn <= 0) return;
                update(material.id, addSheetSize(material, { lengthIn, widthIn, trimIn: Number(data.get("trim") || 0) }));
                event.currentTarget.reset();
              }}
            >
              <SizeField label="Length" name="length" units={units} />
              <SizeField label="Width" name="width" units={units} />
              <SizeField label="Trim per side" name="trim" units={units} />
              <button type="submit" className="min-h-11 rounded-full border border-edge px-3">Add sheet size</button>
            </form>
            </>
            ) : null}
          </article>
        );
      })}
      {mode === "materials" && !readOnly ? (
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const name = String(data.get("name") ?? "").trim();
          if (!name) return;
          onChange([...materials, {
            id: `m-${crypto.randomUUID()}`,
            name,
            kind: String(data.get("kind") || "other"),
            thicknessIn: Number(data.get("thickness") || 0.75),
            grain: data.get("grain") === "on",
            band: { name: "Edge band", pricePerFt: null },
            colors: [],
            sheets: [],
            prices: {},
          }]);
          event.currentTarget.reset();
        }}
      >
        <input name="name" required placeholder="New material" className="min-h-11 rounded-card border border-edge px-3" />
        <select name="kind" className="min-h-11 rounded-card border border-edge px-2" aria-label="Kind">
          {KINDS.map((kind) => <option key={kind} value={kind}>{kind.replace("_", " ")}</option>)}
        </select>
        <SizeField label="Thickness" name="thickness" units={units} />
        <label className="flex min-h-11 items-center gap-2"><input name="grain" type="checkbox" /> Grain</label>
        <button type="submit" className="min-h-11 rounded-full bg-saw px-4 font-semibold text-white">New material</button>
      </form>
      ) : null}
    </div>
  );
}
