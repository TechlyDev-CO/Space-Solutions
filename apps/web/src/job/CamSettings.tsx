import type { SettingPath, Settings } from "@cabinet-studio/settings";
import type { JobPart } from "@cabinet-studio/shop";
import type { JobDetails } from "../book";
import { SetField } from "../ui/SetField";
import { MAX_CAMS, camTotal } from "./cams";
import { PIECE_SECTIONS } from "./catalog";
import { plural } from "./piece-table";

const TYPES = PIECE_SECTIONS.map(({ id, label }) => ({ value: id, label }));

/** Which pieces of this project are joined with cams. Company and client defaults are under Pricing & labor. */
export function CamSettings({
  parts,
  details,
  rule,
  change,
  locked,
}: {
  parts: JobPart[];
  details: JobDetails;
  rule: Settings["cams"];
  change: (path: SettingPath, value: unknown) => void;
  locked: (path: SettingPath) => boolean;
}) {
  const total = camTotal(parts, details.pieces, rule);
  const own = parts.filter((part) => details.pieces[part.id]?.cams !== undefined).length;
  return (
    <section className="flex flex-col gap-3" aria-label="Cams">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="m-0 text-base font-semibold">Cams</h3>
        <span role="status" className="text-sm text-mute">
          {total ? `${plural(total, "cam")} in this project` : "None in this project"}
          {own ? ` · ${plural(own, "row")} with a number of its own` : ""}
        </span>
      </div>
      <SetField
        label={"Pieces joined with cams" + (locked("cams.types") ? " · Locked" : "")}
        help="Leave all of them off if this client does not use cams. To treat one piece differently, type its number in the Cams column of the Excel view or under Edit in the list."
        options={TYPES}
        value={rule.types}
        disabled={locked("cams.types")}
        onChange={(types) => change("cams.types", types)}
      />
      <div className="flex flex-wrap gap-3">
        <CamNumber
          label="Cams on each piece"
          value={rule.perPiece}
          max={MAX_CAMS}
          step={1}
          locked={locked("cams.perPiece")}
          onChange={(value) => change("cams.perPiece", value)}
        />
        <CamNumber
          label="Price per cam ($)"
          value={rule.price}
          step="any"
          placeholder={total ? "Price needed" : "Optional"}
          locked={locked("cams.price")}
          onChange={(value) => change("cams.price", value)}
        />
      </div>
    </section>
  );
}

function CamNumber({
  label,
  value,
  max,
  step,
  placeholder,
  locked,
  onChange,
}: {
  label: string;
  value: number | null;
  max?: number;
  step: number | "any";
  placeholder?: string;
  locked: boolean;
  /** Nothing means the default again. */
  onChange: (value: number | undefined) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {locked ? " · Locked" : ""}
      <input
        key={String(value)}
        type="number"
        min={0}
        max={max}
        step={step}
        disabled={locked}
        placeholder={placeholder}
        defaultValue={value ?? ""}
        className="min-h-11 w-40 rounded-card border border-edge bg-panel px-3 font-normal"
        onBlur={(event) => {
          const input = event.currentTarget;
          if (!input.validity.valid) {
            input.value = String(value ?? "");
            return;
          }
          const next = input.value === "" ? undefined : input.valueAsNumber;
          if (next === (value ?? undefined)) return;
          onChange(next);
          // Clearing a value that already is the default changes nothing, so put it back.
          if (next === undefined) input.value = String(value ?? "");
        }}
      />
    </label>
  );
}
