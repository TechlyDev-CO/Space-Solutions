import type { Settings } from "@cabinet-studio/settings";

interface UnitSystemProps {
  units: Settings["units"];
  onChange: (units: Settings["units"]) => void;
  name?: string;
  displayLocked?: boolean;
  fractionLocked?: boolean;
}

/** Inches or millimeters, and how fine an inch fraction to show. */
export function UnitSystem({ units, onChange, name = "units", displayLocked, fractionLocked }: UnitSystemProps) {
  return (
    <fieldset className="flex flex-col gap-2 rounded-card border border-edge bg-panel p-3">
      <legend className="px-1 text-sm font-semibold">Measurement</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Unit system">
        {([
          ["in", "Inches"],
          ["mm", "Millimeters"],
        ] as const).map(([id, text]) => (
          <label key={id} className="choice min-h-11">
            <input
              type="radio"
              name={`${name}-display`}
              checked={units.display === id}
              disabled={displayLocked}
              onChange={() => onChange({ ...units, display: id })}
            />
            <span className="font-medium">{text}</span>
          </label>
        ))}
      </div>
      {units.display === "in" ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Smallest fraction shown">
          {([8, 16, 32] as const).map((den) => (
            <label key={den} className="choice min-h-11">
              <input
                type="radio"
                name={`${name}-fraction`}
                checked={units.fraction === den}
                disabled={fractionLocked}
                onChange={() => onChange({ ...units, fraction: den })}
              />
              <span>1/{den}</span>
            </label>
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}
