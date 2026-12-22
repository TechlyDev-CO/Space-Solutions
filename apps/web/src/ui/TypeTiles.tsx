import type { ReactNode } from "react";
import { cn } from "cn";

export interface TileOption {
  id: string;
  label: string;
  icon: ReactNode;
  hint?: string;
}

interface TypeTilesProps {
  name: string;
  legend: string;
  tiles: TileOption[];
  value: string | null;
  onChange: (id: string) => void;
}

/** Pickable tiles. Native radio inputs, so arrow keys and Tab work without extra code. */
export function TypeTiles({ name, legend, tiles, value, onChange }: TypeTilesProps) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 text-sm font-medium text-mute">{legend}</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <label
            key={t.id}
            className={cn(
              "flex min-h-11 cursor-pointer flex-col items-start gap-1 rounded-card border bg-panel p-4 transition-colors",
              "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-saw-ink",
              value === t.id ? "border-saw bg-saw-soft" : "border-edge hover:bg-ply",
            )}
          >
            <input type="radio" className="sr-only" name={name} value={t.id} checked={value === t.id} onChange={() => onChange(t.id)} />
            <span aria-hidden="true" className="text-saw-ink [&_svg]:size-6">{t.icon}</span>
            <span className="font-semibold">{t.label}</span>
            {t.hint && <span className="text-[13px] text-mute">{t.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
